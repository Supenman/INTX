import { beforeEach, describe, expect, it, vi } from "vitest";

const _storage = vi.hoisted(() => {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, String(value)),
        removeItem: (key: string) => void store.delete(key),
        clear: () => store.clear(),
        key: (index: number) => [...store.keys()][index] ?? null,
        get length() {
            return store.size;
        },
    };
    return { store };
});

import { validateProtocolManifest } from "@/domain/provider/protocol-manifest";
import { BUILTIN_PROTOCOL_PLUGINS } from "@/lib/plugins/builtin-protocols";
import { useProtocolPluginStore } from "@/stores/use-protocol-plugin-store";
import type { ProviderRequest, ProviderResponse, ProviderTransport } from "./provider-transport";
import {
    executeProtocolAudio,
    executeProtocolImages,
    executeProtocolText,
    pollProtocolVideoTask,
    resolveActiveProtocolManifest,
    submitProtocolVideoTask,
} from "./protocol-executor";

function jsonResponse(body: unknown, status = 200): ProviderResponse {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
        text: async () => JSON.stringify(body),
    };
}

function mockTransport(handler: (req: ProviderRequest) => ProviderResponse, blobHandler?: (req: ProviderRequest) => Blob): ProviderTransport {
    return {
        request: vi.fn(async (req) => handler(req)),
        stream: vi.fn(async () => new Response()),
        blob: vi.fn(async (req) => (blobHandler ? blobHandler(req) : new Blob(["audio-bytes"], { type: "audio/mpeg" }))),
    };
}

describe("builtin declarative protocol plugins", () => {
    beforeEach(() => {
        useProtocolPluginStore.setState({ disabledIds: [], customProtocols: [], remoteProtocols: [], remoteRegistryUrl: "", lastSyncedAt: null });
    });

    it("validates every single built-in protocol manifest against schema", () => {
        expect(BUILTIN_PROTOCOL_PLUGINS.length).toBeGreaterThanOrEqual(16);
        for (const manifest of BUILTIN_PROTOCOL_PLUGINS) {
            const checked = validateProtocolManifest(manifest);
            expect(checked.ok, `${manifest.id}: ${checked.ok ? "" : checked.errors.join("; ")}`).toBe(true);
        }
    });

    it("executes Anthropic Messages text protocol with header auth and system filtering", async () => {
        const manifest = resolveActiveProtocolManifest("anthropic-messages")!;
        const requests: ProviderRequest[] = [];
        const transport = mockTransport((req) => {
            requests.push(req);
            return jsonResponse({ content: [{ type: "text", text: "Hello from Claude" }] });
        });

        const deltas: string[] = [];
        const text = await executeProtocolText(
            manifest,
            { baseUrl: "https://api.anthropic.com", apiKey: "sk-ant-test", proxyMode: "direct", model: "claude-sonnet-4-20250514", systemPrompt: "Be brief" },
            [
                { role: "system", content: "Be brief" },
                { role: "user", content: "Ping" },
            ],
            (d) => deltas.push(d),
            undefined,
            transport,
        );

        expect(text).toBe("Hello from Claude");
        expect(deltas).toEqual(["Hello from Claude"]);
        expect(requests[0].url).toBe("https://api.anthropic.com/v1/messages");
        expect(requests[0].headers?.["x-api-key"]).toBe("sk-ant-test");
        expect(requests[0].headers?.["anthropic-version"]).toBe("2023-06-01");
        const sent = JSON.parse(requests[0].body as string);
        expect(sent.system).toBe("Be brief");
        expect(sent.messages).toEqual([{ role: "user", content: "Ping" }]);
    });

    it("executes Kling async image protocol with raw base64 strip and polling", async () => {
        const manifest = { ...resolveActiveProtocolManifest("kling-image")! };
        manifest.poll = { ...manifest.poll!, intervalMs: 1 };
        let call = 0;
        const requests: ProviderRequest[] = [];
        const transport = mockTransport((req) => {
            requests.push(req);
            call += 1;
            if (call === 1) return jsonResponse({ code: 0, data: { task_id: "kling-img-1" } });
            return jsonResponse({ code: 0, data: { task_status: "succeed", task_result: { images: [{ url: "https://cdn.kling.test/out.png" }] } } });
        });

        const images = await executeProtocolImages(
            manifest,
            { baseUrl: "https://api.klingai.com", apiKey: "kling-key", proxyMode: "direct", model: "kling-v2", systemPrompt: "" },
            "A neon cat",
            ["data:image/png;base64,RAWB64"],
            { count: 1, ratio: "16:9" },
            undefined,
            transport,
        );

        expect(images).toEqual(["https://cdn.kling.test/out.png"]);
        expect(JSON.parse(requests[0].body as string).image).toBe("RAWB64");
        expect(requests[1].url).toBe("https://api.klingai.com/v1/images/generations/kling-img-1");
    });

    it("submits and polls Volcengine Seedance async video protocol", async () => {
        const manifest = resolveActiveProtocolManifest("volcengine-ark-seedance")!;
        const requests: ProviderRequest[] = [];
        const transport = mockTransport((req) => {
            requests.push(req);
            if (req.method === "POST") return jsonResponse({ id: "cgt-123" });
            return jsonResponse({ id: "cgt-123", status: "succeeded", content: { video_url: "https://cdn.ark.test/v.mp4" } });
        });

        const cfg = { baseUrl: "https://ark.cn-beijing.volces.com", apiKey: "ark-key", proxyMode: "direct" as const, model: "doubao-seedance-1-0-pro-250528", systemPrompt: "" };
        const submitted = await submitProtocolVideoTask(manifest, cfg, "Ocean waves", ["https://img.test/first.png"], { seconds: "5" }, undefined, transport);
        expect(submitted.taskId).toBe("cgt-123");

        const polled = await pollProtocolVideoTask(manifest, cfg, "cgt-123", undefined, transport);
        expect(polled).toEqual({ status: "completed", videoUrl: "https://cdn.ark.test/v.mp4" });
        expect(requests[1].url).toBe("https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/cgt-123");
    });

    it("executes OpenAI binary audio speech protocol", async () => {
        const manifest = resolveActiveProtocolManifest("openai-audio-speech")!;
        const transport = mockTransport(
            () => jsonResponse({}),
            () => new Blob(["mp3-data"], { type: "audio/mpeg" }),
        );
        const blob = await executeProtocolAudio(
            manifest,
            { baseUrl: "https://api.openai.com", apiKey: "sk-test", proxyMode: "direct", model: "gpt-4o-mini-tts", systemPrompt: "" },
            "Hello world",
            { voice: "alloy", speed: "1" },
            "mp3",
            undefined,
            transport,
        );
        expect(blob.type).toBe("audio/mpeg");
    });

    it("throws a clear error when a protocol plugin is disabled", () => {
        useProtocolPluginStore.getState().setProtocolEnabled("kling-video", false);
        expect(() => resolveActiveProtocolManifest("kling-video")).toThrow(/disabled/i);
    });
});
