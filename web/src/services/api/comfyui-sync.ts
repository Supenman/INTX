import { createProviderTransport } from "./provider-transport";
import type { AiConfig } from "@/stores/use-config-store";
import type { ComfyPromptGraph } from "@/types/comfy-workflow";
import {
    authHeaders,
    blobToDataUrl,
    collectOutputsFromHistoryEntry,
    fetchComfyViewBlob,
    hasCustomAuthToken,
    isIntxSubmittedComfyPrompt,
    normalizeComfyBaseUrl,
    type ComfyOutputFile,
} from "./comfyui-direct";

type ComfyRequestOpts = {
    apiKey?: string;
    proxyMode?: AiConfig["proxyMode"];
    signal?: AbortSignal;
    timeoutMs?: number;
};

function makeSyncClientId(): string {
    return `intx-sync-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export type ComfyExternalExecutionResult = {
    promptId: string;
    graph?: ComfyPromptGraph;
    outputs: Array<{ file: ComfyOutputFile; dataUrl: string; blob?: Blob }>;
};

/**
 * 监听原生 ComfyUI 窗口触发的外部生成任务（忽略 INTX 自身提交的任务），完成后拉取节点图与成品。
 * 优先走 WebSocket `/ws` 实时推送；若桌面端 WebView2 因 ComfyUI 未开 `--enable-cors-header` 被 403 拒绝，
 * 自动无缝降级为基于 `tauri-plugin-http` 的 `/history?max_items=5` 轻量轮询（不依赖 CORS 参数）。
 */
export function subscribeComfyExternalExecutions(
    baseUrl: string,
    opts: ComfyRequestOpts & {
        onCompleted: (result: ComfyExternalExecutionResult) => void;
        onStatusChange?: (connected: boolean) => void;
    },
): () => void {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const clientId = makeSyncClientId();
    const seenPrompts = new Set<string>();
    let ws: WebSocket | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let pollingBusy = false;
    let baselineReady = false;
    let closed = false;

    const emitFromHistoryEntry = async (
        promptId: string,
        entry: { prompt?: unknown[]; outputs?: Record<string, unknown>; status?: { completed?: boolean; status_str?: string } },
    ) => {
        if (closed || !promptId || isIntxSubmittedComfyPrompt(promptId) || seenPrompts.has(promptId)) return;
        const rawOutputs = collectOutputsFromHistoryEntry(entry as Record<string, unknown>, []);
        const mediaOutputs = rawOutputs.filter((o) => o.mediaType === "image" || o.mediaType === "video");
        if (!mediaOutputs.length) return;
        seenPrompts.add(promptId);

        const graphCandidate = Array.isArray(entry.prompt) ? entry.prompt[2] : undefined;
        const graph = graphCandidate && typeof graphCandidate === "object" ? (graphCandidate as ComfyPromptGraph) : undefined;
        const outputs: Array<{ file: ComfyOutputFile; dataUrl: string; blob?: Blob }> = [];
        for (const file of mediaOutputs.slice(0, 4)) {
            const blob = await fetchComfyViewBlob(origin, file, opts);
            const dataUrl = file.mediaType === "video" ? "" : await blobToDataUrl(blob);
            outputs.push({ file, dataUrl, blob });
        }
        if (!closed && outputs.length > 0) {
            opts.onCompleted({ promptId, graph, outputs });
        }
    };

    const handlePromptFinished = async (promptId: string) => {
        if (closed || !promptId || isIntxSubmittedComfyPrompt(promptId) || seenPrompts.has(promptId)) return;
        try {
            const transport = createProviderTransport(opts.proxyMode ?? "direct");
            const response = await transport.request({
                method: "GET",
                url: `${origin}/history/${encodeURIComponent(promptId)}`,
                headers: authHeaders(opts.apiKey, undefined, origin),
                timeoutMs: 15_000,
            });
            if (!response.ok) return;
            const history = (await response.json()) as Record<string, { prompt?: unknown[]; outputs?: Record<string, unknown>; status?: { completed?: boolean; status_str?: string } }>;
            const entry = history[promptId];
            if (!entry) return;
            await emitFromHistoryEntry(promptId, entry);
        } catch {
            // ignore transient sync fetch error
        }
    };

    const pollRecentHistory = async (seedOnly: boolean) => {
        if (closed || pollingBusy) return;
        pollingBusy = true;
        try {
            const transport = createProviderTransport(opts.proxyMode ?? "direct");
            const response = await transport.request({
                method: "GET",
                url: `${origin}/history?max_items=5`,
                headers: authHeaders(opts.apiKey, undefined, origin),
                timeoutMs: 10_000,
            });
            if (!response.ok) {
                opts.onStatusChange?.(false);
                return;
            }
            opts.onStatusChange?.(true);
            const history = (await response.json()) as Record<string, { prompt?: unknown[]; outputs?: Record<string, unknown>; status?: { completed?: boolean; status_str?: string } }>;
            const entries = Object.entries(history || {});
            if (seedOnly || !baselineReady) {
                for (const [pid] of entries) seenPrompts.add(pid);
                baselineReady = true;
                return;
            }
            for (const [pid, entry] of entries) {
                if (closed || seenPrompts.has(pid) || isIntxSubmittedComfyPrompt(pid)) continue;
                if (entry?.status?.status_str === "error") {
                    seenPrompts.add(pid);
                    continue;
                }
                const outputs = collectOutputsFromHistoryEntry(entry as Record<string, unknown>, []);
                if (outputs.length > 0 || entry?.status?.completed === true) {
                    await emitFromHistoryEntry(pid, entry);
                }
            }
        } catch {
            // ignore transient poll failure
        } finally {
            pollingBusy = false;
        }
    };

    const startHttpPollingFallback = () => {
        if (closed || pollTimer) return;
        void pollRecentHistory(!baselineReady);
        pollTimer = setInterval(() => {
            void pollRecentHistory(false);
        }, 2500);
    };

    // 启动时先记录当前历史快照，避免把开启同步前就已经存在的旧图重复推入画布
    void pollRecentHistory(true);

    if (typeof WebSocket === "undefined" || hasCustomAuthToken(opts.apiKey)) {
        startHttpPollingFallback();
    } else {
        try {
            const wsUrl = `${origin.replace(/^http/i, "ws")}/ws?clientId=${encodeURIComponent(clientId)}`;
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                opts.onStatusChange?.(true);
                if (pollTimer) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                }
            };
            ws.onclose = () => {
                if (!closed) startHttpPollingFallback();
            };
            ws.onerror = () => {
                if (!closed) startHttpPollingFallback();
            };
            ws.onmessage = (event) => {
                if (typeof event.data !== "string") return;
                try {
                    const msg = JSON.parse(event.data) as { type?: string; data?: Record<string, unknown> };
                    const data = msg.data || {};
                    const promptId = typeof data.prompt_id === "string" ? data.prompt_id : "";
                    if (!promptId) return;
                    if (msg.type === "executed" || (msg.type === "executing" && data.node === null) || msg.type === "execution_success") {
                        void handlePromptFinished(promptId);
                    }
                } catch {
                    // ignore malformed WS frames
                }
            };
        } catch {
            startHttpPollingFallback();
        }
    }

    return () => {
        closed = true;
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (!ws) return;
        try {
            ws.onopen = null;
            ws.onclose = null;
            ws.onerror = null;
            ws.onmessage = null;
            ws.close();
        } catch {
            // ignore
        }
        ws = null;
    };
}
