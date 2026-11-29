import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    executeDirectComfyAudioWorkflow,
    fetchComfyObjectInfo,
    interruptComfyServer,
    normalizeComfyBaseUrl,
    parseComfyBinaryPreviewFrame,
    pollDirectComfyHistory,
    probeComfyServer,
    submitDirectComfyPrompt,
    uploadComfyImage,
} from "./comfyui-direct";
import { resolveLiveFieldOptions } from "./comfyui-object-info-cache";

const requestMock = vi.fn();
const blobMock = vi.fn();

vi.mock("./provider-transport", () => ({
    createProviderTransport: () => ({
        request: requestMock,
        blob: blobMock,
    }),
}));

describe("services/api/comfyui-direct", () => {
    beforeEach(() => {
        requestMock.mockReset();
        blobMock.mockReset();
    });

    it("normalizes base urls and strips trailing /v1 or slashes", () => {
        expect(normalizeComfyBaseUrl("")).toBe("http://127.0.0.1:8188");
        expect(normalizeComfyBaseUrl("http://192.168.1.20:8188/v1/")).toBe("http://192.168.1.20:8188");
    });

    it("probes ComfyUI /system_stats and parses GPU devices", async () => {
        requestMock.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    system: { comfyui_version: "0.3.26" },
                    devices: [{ name: "RTX 4090", type: "cuda", vram_total: 25769803776, vram_free: 20000000000 }],
                }),
                { status: 200 },
            ),
        );
        const res = await probeComfyServer("http://127.0.0.1:8188");
        expect(res.ok).toBe(true);
        expect(res.comfyVersion).toBe("0.3.26");
        expect(res.devices[0]?.name).toBe("RTX 4090");
    });

    it("uploads reference images, submits prompt, polls history, and interrupts cleanly", async () => {
        requestMock.mockResolvedValueOnce(new Response(JSON.stringify({ name: "ref_1.png", subfolder: "" }), { status: 200 }));
        const uploaded = await uploadComfyImage("http://127.0.0.1:8188", new File(["x"], "ref.png", { type: "image/png" }));
        expect(uploaded).toBe("ref_1.png");

        requestMock.mockResolvedValueOnce(new Response(JSON.stringify({ prompt_id: "pid-123" }), { status: 200 }));
        const submitted = await submitDirectComfyPrompt("http://127.0.0.1:8188", { "1": { class_type: "SaveImage", inputs: {} } }, "intx-1");
        expect(submitted.promptId).toBe("pid-123");

        requestMock.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    "pid-123": {
                        status: { completed: true, status_str: "success" },
                        outputs: { "7": { images: [{ filename: "out_001.png", subfolder: "", type: "output" }] } },
                    },
                }),
                { status: 200 },
            ),
        );
        const polled = await pollDirectComfyHistory("http://127.0.0.1:8188", "pid-123", ["7"]);
        expect(polled.status).toBe("completed");
        expect(polled.outputs).toEqual([{ filename: "out_001.png", subfolder: "", type: "output", mediaType: "image" }]);

        requestMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
        await interruptComfyServer("http://127.0.0.1:8188");
        expect(requestMock.mock.calls.at(-1)?.[0]?.url).toBe("http://127.0.0.1:8188/interrupt");

        requestMock.mockResolvedValueOnce(new Response(JSON.stringify({ KSampler: {} }), { status: 200 }));
        const info = await fetchComfyObjectInfo("http://127.0.0.1:8188");
        expect(info).toHaveProperty("KSampler");
    });

    it("retries transient /history poll errors before succeeding", async () => {
        vi.useFakeTimers();
        try {
            requestMock
                .mockResolvedValueOnce(new Response(JSON.stringify({ prompt_id: "pid-retry" }), { status: 200 }))
                .mockRejectedValueOnce(new Error("transient network hiccup"))
                .mockResolvedValueOnce(
                    new Response(
                        JSON.stringify({
                            "pid-retry": {
                                status: { completed: true, status_str: "success" },
                                outputs: { "9": { audio: [{ filename: "out.wav", subfolder: "", type: "output" }] } },
                            },
                        }),
                        { status: 200 },
                    ),
                );
            blobMock.mockResolvedValueOnce(new Blob(["wav"], { type: "audio/wav" }));

            const promise = executeDirectComfyAudioWorkflow({
                baseUrl: "http://127.0.0.1:8188",
                contract: {
                    promptGraph: { "9": { class_type: "SaveAudio", inputs: {} } },
                    outputNodes: ["9"],
                    fields: [],
                    bindings: [],
                },
                prompt: "calm piano",
            });
            await vi.runAllTimersAsync();
            const blob = await promise;
            expect(blob.size).toBe(3);
            expect(requestMock).toHaveBeenCalledTimes(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it("parses ComfyUI binary b_preview WebSocket frames and rejects non-preview packets", () => {
        const buf = new ArrayBuffer(12);
        const view = new DataView(buf);
        view.setUint32(0, 1, false); // PREVIEW_IMAGE
        view.setUint32(4, 2, false); // PNG
        new Uint8Array(buf, 8).set([0x89, 0x50, 0x4e, 0x47]);
        const parsed = parseComfyBinaryPreviewFrame(buf);
        expect(parsed?.mime).toBe("image/png");
        expect(Array.from(parsed?.bytes || [])).toEqual([0x89, 0x50, 0x4e, 0x47]);

        view.setUint32(0, 99, false);
        expect(parseComfyBinaryPreviewFrame(buf)).toBeNull();
    });

    it("resolves live dropdown options from /object_info by binding node class_type", () => {
        const options = resolveLiveFieldOptions(
            {
                promptGraph: { "4": { class_type: "CheckpointLoaderSimple", inputs: {} } },
                outputNodes: ["9"],
                fields: [{ key: "ckpt", from: "ckpt", label: "Checkpoint", type: "string" }],
                bindings: [{ key: "ckpt", nodeId: "4", inputKey: "ckpt_name", enabled: true }],
            },
            "ckpt",
            {
                CheckpointLoaderSimple: {
                    input: { required: { ckpt_name: [["flux1-dev.safetensors", "sdxl.safetensors"]] } },
                },
            },
        );
        expect(options).toEqual(["flux1-dev.safetensors", "sdxl.safetensors"]);
    });
});
