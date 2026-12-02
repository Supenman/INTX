import { beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeError } from "@/domain/task/model";
import {
    cleanupComfyAfterExecution,
    computeComfyReferenceFilename,
    executeDirectComfyAudioWorkflow,
    freeComfyServer,
    prepareComfyWorkflowExecution,
    resetComfyWorkflowTrackerForTest,
    fetchComfyObjectInfo,
    interruptComfyServer,
    normalizeComfyBaseUrl,
    parseComfyBinaryPreviewFrame,
    pollDirectComfyHistory,
    probeComfyServer,
    submitDirectComfyPrompt,
    subscribeComfyExternalExecutions,
    uploadComfyImage,
} from "./comfyui-direct";
import { formatComfyExecutionError } from "./comfyui-direct";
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
            expect(requestMock).toHaveBeenCalledTimes(4);
            expect(requestMock).toHaveBeenLastCalledWith(
                expect.objectContaining({
                    method: "POST",
                    url: "http://127.0.0.1:8188/free",
                    body: JSON.stringify({ unload_models: false, free_memory: true }),
                }),
            );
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

    it("formats detailed node_errors when /prompt rejects a workflow", async () => {
        requestMock.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    error: { message: "Prompt outputs failed validation" },
                    node_errors: {
                        "4": {
                            class_type: "CheckpointLoaderSimple",
                            errors: [{ message: "Value not in list", details: "ckpt_name: 'missing.safetensors' not in []" }],
                        },
                    },
                }),
                { status: 400 },
            ),
        );
        await expect(submitDirectComfyPrompt("http://127.0.0.1:8188", {}, "c1")).rejects.toThrow(/CheckpointLoaderSimple.*missing\.safetensors/);
    });

    it("falls back to HTTP /history polling for external sync when WebSocket is unavailable", async () => {
        vi.useFakeTimers();
        const originalWs = globalThis.WebSocket;
        // @ts-expect-error simulate blocked/missing WebSocket
        globalThis.WebSocket = undefined;
        try {
            // 1. baseline snapshot has old-1 (should NOT be emitted)
            requestMock.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        "old-1": {
                            status: { completed: true, status_str: "success" },
                            outputs: { "9": { images: [{ filename: "old.png", subfolder: "", type: "output" }] } },
                        },
                    }),
                    { status: 200 },
                ),
            );
            // 2. next poll discovers new-2
            requestMock.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        "old-1": {
                            status: { completed: true, status_str: "success" },
                            outputs: { "9": { images: [{ filename: "old.png", subfolder: "", type: "output" }] } },
                        },
                        "new-2": {
                            prompt: [1, "new-2", { "9": { class_type: "SaveImage", inputs: {} } }],
                            status: { completed: true, status_str: "success" },
                            outputs: { "9": { images: [{ filename: "fresh.png", subfolder: "", type: "output" }] } },
                        },
                    }),
                    { status: 200 },
                ),
            );
            blobMock.mockResolvedValueOnce(new Blob(["png"], { type: "image/png" }));

            const completed = vi.fn();
            const unsub = subscribeComfyExternalExecutions("http://127.0.0.1:8188", {
                onCompleted: completed,
            });
            await vi.advanceTimersByTimeAsync(100);
            expect(completed).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(2600);
            expect(completed).toHaveBeenCalledTimes(1);
            expect(completed.mock.calls[0]?.[0]?.promptId).toBe("new-2");
            expect(completed.mock.calls[0]?.[0]?.graph).toEqual({ "9": { class_type: "SaveImage", inputs: {} } });
            unsub();
        } finally {
            globalThis.WebSocket = originalWs;
            vi.useRealTimers();
        }
    });
});

describe("formatComfyExecutionError", () => {
    it("formats node class, id, exception type, and CUDA OOM guidance cleanly", () => {
        expect(
            formatComfyExecutionError({
                node_id: "7",
                node_type: "KSampler",
                exception_type: "OutOfMemoryError",
                exception_message: "CUDA out of memory. Tried to allocate 2.00 GiB",
            }),
        ).toContain("[KSampler #7] OutOfMemoryError: CUDA out of memory");
        expect(
            formatComfyExecutionError({
                node_id: "7",
                node_type: "KSampler",
                exception_type: "OutOfMemoryError",
                exception_message: "CUDA out of memory.",
            }),
        ).toContain("显存不足");
    });
});

describe("ComfyUI resource cleanup and hashed reference upload", () => {
    beforeEach(() => {
        resetComfyWorkflowTrackerForTest();
    });

    it("hashes reference image content into deterministic filenames that differ when content changes", async () => {
        const a1 = new File(["same-image-bytes"], "image.png", { type: "image/png" });
        const a2 = new File(["same-image-bytes"], "paste.png", { type: "image/png" });
        const b = new File(["different-image-bytes"], "image.png", { type: "image/png" });

        const nameA1 = await computeComfyReferenceFilename(a1);
        const nameA2 = await computeComfyReferenceFilename(a2);
        const nameB = await computeComfyReferenceFilename(b);

        expect(nameA1).toMatch(/^intx_ref_[0-9a-f]{12}\.png$/);
        expect(nameA1).toBe(nameA2);
        expect(nameA1).not.toBe(nameB);
    });

    it("calls POST /free with expected flags for cache, unload, none, OOM, and workflow switch", async () => {
        requestMock.mockResolvedValue(new Response("{}", { status: 200 }));

        const ok = await freeComfyServer("http://127.0.0.1:8188", { freeMemory: true, unloadModels: false });
        expect(ok).toBe(true);
        expect(requestMock).toHaveBeenLastCalledWith(
            expect.objectContaining({
                method: "POST",
                url: "http://127.0.0.1:8188/free",
                body: JSON.stringify({ unload_models: false, free_memory: true }),
            }),
        );

        requestMock.mockClear();
        await cleanupComfyAfterExecution("http://127.0.0.1:8188", "none");
        expect(requestMock).not.toHaveBeenCalled();

        await cleanupComfyAfterExecution("http://127.0.0.1:8188", "none", { error: new Error("CUDA out of memory") });
        expect(requestMock).toHaveBeenCalledWith(
            expect.objectContaining({
                url: "http://127.0.0.1:8188/free",
                body: JSON.stringify({ unload_models: true, free_memory: true }),
            }),
        );

        requestMock.mockClear();
        await prepareComfyWorkflowExecution("http://127.0.0.1:8188", "wf-a");
        expect(requestMock).not.toHaveBeenCalled();
        await prepareComfyWorkflowExecution("http://127.0.0.1:8188", "wf-a");
        expect(requestMock).not.toHaveBeenCalled();
        await prepareComfyWorkflowExecution("http://127.0.0.1:8188", "wf-b");
        expect(requestMock).toHaveBeenCalledWith(
            expect.objectContaining({
                url: "http://127.0.0.1:8188/free",
                body: JSON.stringify({ unload_models: true, free_memory: true }),
            }),
        );
    });

    it("classifies ComfyUI 400 node_errors validation failure as invalid_params rather than submission_uncertain", async () => {
        requestMock.mockResolvedValueOnce({
            ok: false,
            status: 400,
            text: async () =>
                JSON.stringify({
                    error: { message: "Prompt outputs failed validation" },
                    node_errors: {
                        "12": { class_type: "ResizeImageMaskNode", errors: [{ details: "input" }] },
                    },
                }),
        });
        let caught: unknown;
        try {
            await submitDirectComfyPrompt("http://127.0.0.1:8188", {}, "client-1");
        } catch (err) {
            caught = err;
        }
        expect(caught).toBeInstanceOf(Error);
        const normalized = normalizeError(caught, "submitting");
        expect(normalized.code).toBe("invalid_params");
        expect(normalized.message).toContain("ResizeImageMaskNode(input)");
    });
});
