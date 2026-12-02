/**
 * ComfyUI 原生直连客户端（走 provider-transport.ts 唯一出口）。
 *
 * 支持本机默认端口（127.0.0.1:8188）、自定义端口、局域网 GPU 机与云端反代地址；
 * 无需常驻 8190 Node 网关，支持一键测活、`/object_info` 节点与模型体检、
 * 参考图上传、`/prompt` 提交、WebSocket `/ws` 实时步数进度（自动降级轮询）以及 `/interrupt` 显存中断。
 */
import { runtime } from "@/lib/runtime/capabilities";
import { createProviderTransport } from "./provider-transport";
import type { AiConfig } from "@/stores/use-config-store";
type ProxyMode = AiConfig["proxyMode"];
import { compileComfyPromptGraph } from "@/domain/comfyui/workflow-compiler";
import type { ComfyPromptGraph, ComfyWorkflowContract, WorkflowValue } from "@/types/comfy-workflow";

export const DEFAULT_COMFYUI_BASE_URL = "http://127.0.0.1:8188";

export type ComfyServerDevice = {
    name: string;
    type?: string;
    vramTotal?: number;
    vramFree?: number;
};

export type ComfyServerProbeResult = {
    ok: boolean;
    baseUrl: string;
    comfyVersion?: string;
    devices: ComfyServerDevice[];
    error?: string;
};

export type ComfyOutputFile = {
    filename: string;
    subfolder: string;
    type: string;
    mediaType: "image" | "video" | "audio";
};

export type ComfyDirectProgress = {
    nodeId?: string;
    nodeTitle?: string;
    value: number;
    max: number;
    percent: number;
    previewUrl?: string;
};

/** 解析 ComfyUI WebSocket 二进制 `b_preview` 采样预览帧（4B 类型 + 4B 格式 + 图像字节）。 */
export function parseComfyBinaryPreviewFrame(buffer: ArrayBuffer): { mime: string; bytes: Uint8Array } | null {
    if (buffer.byteLength <= 8) return null;
    const view = new DataView(buffer);
    const eventType = view.getUint32(0, false);
    if (eventType !== 1) return null;
    const format = view.getUint32(4, false);
    const mime = format === 2 ? "image/png" : "image/jpeg";
    return { mime, bytes: new Uint8Array(buffer, 8) };
}

type ComfyRequestOpts = {
    apiKey?: string;
    proxyMode?: ProxyMode;
    signal?: AbortSignal;
    timeoutMs?: number;
};

export function normalizeComfyBaseUrl(raw?: string): string {
    const trimmed = (raw || "").trim().replace(/\/+$/, "");
    if (!trimmed) return DEFAULT_COMFYUI_BASE_URL;
    return trimmed.replace(/\/v1$/i, "");
}

export function authHeaders(apiKey?: string, contentType?: string, _origin?: string): Record<string, string> {
    const headers: Record<string, string> = {};
    if (contentType) headers["Content-Type"] = contentType;
    // 桌面端 tauri-plugin-http 默认会注入 WebView 的 Origin (http://tauri.localhost)，触发新版 ComfyUI origin_only_middleware 返回 403；
    // 开启 unsafe-headers 后传空字符串 `Origin: ""` 会让插件彻底剥离 Origin 头，与 curl/原生客户端行为一致。
    if (runtime === "desktop") headers.Origin = "";
    const key = (apiKey || "").trim();
    if (key && key !== "local" && key !== "none") {
        headers.Authorization = key.toLowerCase().startsWith("bearer ") ? key : `Bearer ${key}`;
    }
    return headers;
}


const intxPromptIds = new Set<string>();
function trackIntxPromptId(promptId: string) {
    intxPromptIds.add(promptId);
    if (intxPromptIds.size > 200) {
        const first = intxPromptIds.values().next().value;
        if (first) intxPromptIds.delete(first);
    }
}
export function isIntxSubmittedComfyPrompt(promptId: string): boolean {
    return intxPromptIds.has(promptId);
}

function makeClientId(): string {
    return `intx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 一键测活：调用 `GET /system_stats` 检查 ComfyUI 连通性并读取 GPU 信息。 */
export async function probeComfyServer(baseUrl: string, opts?: ComfyRequestOpts): Promise<ComfyServerProbeResult> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    try {
        const response = await transport.request({
            method: "GET",
            url: `${origin}/system_stats`,
            headers: authHeaders(opts?.apiKey, undefined, origin),
            timeoutMs: opts?.timeoutMs ?? 6000,
            signal: opts?.signal,
        });
        if (!response.ok) {
            const rawText = (await response.text().catch(() => "")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
            const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?/i.test(origin);
            const hint = response.status === 403 && isLoopback ? "（本机地址可能被系统代理拦截，请将 127.0.0.1/localhost 加入代理绕过列表，或更新桌面端）" : "";
            return { ok: false, baseUrl: origin, devices: [], error: `HTTP ${response.status}${rawText ? `: ${rawText}` : ""}${hint}` };
        }
        const data = (await response.json()) as {
            system?: { comfyui_version?: string };
            devices?: Array<{ name?: string; type?: string; vram_total?: number; vram_free?: number }>;
        };
        const devices: ComfyServerDevice[] = Array.isArray(data.devices)
            ? data.devices.map((d) => ({
                  name: d.name || "GPU",
                  type: d.type,
                  vramTotal: typeof d.vram_total === "number" ? d.vram_total : undefined,
                  vramFree: typeof d.vram_free === "number" ? d.vram_free : undefined,
              }))
            : [];
        return {
            ok: true,
            baseUrl: origin,
            comfyVersion: data.system?.comfyui_version,
            devices,
        };
    } catch (error) {
        return {
            ok: false,
            baseUrl: origin,
            devices: [],
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

/** 拉取 ComfyUI `/object_info` 节点与已装模型注册表，用于缺失节点/模型体检与下拉选项填充。 */
export async function fetchComfyObjectInfo(baseUrl: string, opts?: ComfyRequestOpts): Promise<Record<string, unknown>> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    const response = await transport.request({
        method: "GET",
        url: `${origin}/object_info`,
        headers: authHeaders(opts?.apiKey, undefined, origin),
        timeoutMs: opts?.timeoutMs ?? 15_000,
        signal: opts?.signal,
    });
    if (!response.ok) throw new Error(`ComfyUI /object_info failed (${response.status})`);
    return (await response.json()) as Record<string, unknown>;
}

export type ComfyCleanupMode = "none" | "cache" | "unload";

const lastWorkflowByOrigin = new Map<string, string>();

/** 测试辅助：重置同源最近一次执行的工作流记录。 */
export function resetComfyWorkflowTrackerForTest(): void {
    lastWorkflowByOrigin.clear();
}

export function isComfyOomError(error: unknown): boolean {
    const msg = error instanceof Error ? error.message : String(error ?? "");
    return /out of memory|cuda error|oom|cublas_status_alloc_failed|alloc_failed/i.test(msg);
}

/** 按文件内容生成稳定的短哈希文件名（`intx_ref_<12位哈希>.<ext>`），换图必换名防旧缓存、同图自动覆盖复用。 */
export async function computeComfyReferenceFilename(file: File): Promise<string> {
    const rawExt = (file.name || "").split(".").pop()?.toLowerCase() || "";
    const ext = /^[a-z0-9]{2,5}$/.test(rawExt) ? rawExt : file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
    let hex = "";
    try {
        const buffer = await file.arrayBuffer();
        if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
            const digest = await crypto.subtle.digest("SHA-256", buffer);
            hex = Array.from(new Uint8Array(digest).slice(0, 6))
                .map((b) => b.toString(16).padStart(2, "0"))
                .join("");
        } else {
            const bytes = new Uint8Array(buffer);
            let h = 0x811c9dc5;
            for (let i = 0; i < bytes.length; i += 1) {
                h ^= bytes[i];
                h = Math.imul(h, 0x01000193) >>> 0;
            }
            hex = `${h.toString(16).padStart(8, "0")}${bytes.length.toString(16).padStart(4, "0")}`.slice(0, 12);
        }
    } catch {
        hex = `${file.size.toString(16)}${Math.abs(file.lastModified || 0).toString(16)}`.slice(0, 12) || Date.now().toString(16);
    }
    return `intx_ref_${hex}.${ext}`;
}

/** 上传参考图到 ComfyUI `input/` 目录，按内容哈希命名并返回服务端文件名。 */
export async function uploadComfyImage(baseUrl: string, file: File, opts?: ComfyRequestOpts): Promise<string> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    const hashedName = await computeComfyReferenceFilename(file);
    const form = new FormData();
    form.append("image", file, hashedName);
    form.append("overwrite", "true");
    form.append("type", "input");
    const response = await transport.request({
        method: "POST",
        url: `${origin}/upload/image`,
        headers: authHeaders(opts?.apiKey, undefined, origin),
        body: form,
        timeoutMs: opts?.timeoutMs ?? 30_000,
        signal: opts?.signal,
    });
    if (!response.ok) {
        const prefix = response.status >= 400 && response.status < 500 ? "invalid_params: " : "";
        throw Object.assign(new Error(`${prefix}ComfyUI /upload/image failed (${response.status})`), { status: response.status });
    }
    const payload = (await response.json()) as { name?: string; subfolder?: string };
    if (!payload.name) throw new Error("ComfyUI /upload/image returned no filename");
    return payload.subfolder ? `${payload.subfolder}/${payload.name}` : payload.name;
}

/** 调用 ComfyUI `POST /free` 清理执行缓存与/或卸载显存模型，静默容错。 */
export async function freeComfyServer(
    baseUrl: string,
    opts?: ComfyRequestOpts & { unloadModels?: boolean; freeMemory?: boolean },
): Promise<boolean> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    try {
        const response = await transport.request({
            method: "POST",
            url: `${origin}/free`,
            headers: authHeaders(opts?.apiKey, "application/json", origin),
            body: JSON.stringify({
                unload_models: Boolean(opts?.unloadModels),
                free_memory: opts?.freeMemory ?? true,
            }),
            timeoutMs: opts?.timeoutMs ?? 6000,
        });
        return response.ok;
    } catch {
        return false;
    }
}

/** 若切换到与上次不同的工作流，先卸载旧模型防止切换时直接 OOM。 */
export async function prepareComfyWorkflowExecution(
    baseUrl: string,
    workflowId: string | undefined,
    opts?: ComfyRequestOpts,
): Promise<void> {
    if (!workflowId) return;
    const origin = normalizeComfyBaseUrl(baseUrl);
    const prev = lastWorkflowByOrigin.get(origin);
    lastWorkflowByOrigin.set(origin, workflowId);
    if (prev && prev !== workflowId) {
        await freeComfyServer(baseUrl, { ...opts, unloadModels: true, freeMemory: true });
    }
}

/** 任务结束后按策略清理 ComfyUI 执行缓存或卸载显存模型（命中 OOM 时强制卸载）。 */
export async function cleanupComfyAfterExecution(
    baseUrl: string,
    mode: ComfyCleanupMode | undefined,
    opts?: ComfyRequestOpts & { error?: unknown },
): Promise<void> {
    const effectiveMode: ComfyCleanupMode = mode ?? "cache";
    if (opts?.error && isComfyOomError(opts.error)) {
        await freeComfyServer(baseUrl, { ...opts, unloadModels: true, freeMemory: true });
        return;
    }
    if (effectiveMode === "none") return;
    await freeComfyServer(baseUrl, {
        ...opts,
        unloadModels: effectiveMode === "unload",
        freeMemory: true,
    });
}

/** 中断 ComfyUI 当前正在执行的队列任务，释放显存。 */
export async function interruptComfyServer(baseUrl: string, opts?: ComfyRequestOpts): Promise<void> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    try {
        await transport.request({
            method: "POST",
            url: `${origin}/interrupt`,
            headers: authHeaders(opts?.apiKey, "application/json", origin),
            body: "{}",
            timeoutMs: 4000,
        });
    } catch {
        // 中断失败不阻塞前端取消流程
    }
}

/** 提交编译后的 ComfyUI API 工作流图，返回 `prompt_id`。 */
export async function submitDirectComfyPrompt(
    baseUrl: string,
    graph: ComfyPromptGraph,
    clientId: string,
    opts?: ComfyRequestOpts,
): Promise<{ promptId: string }> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    const response = await transport.request({
        method: "POST",
        url: `${origin}/prompt`,
        headers: authHeaders(opts?.apiKey, "application/json", origin),
        body: JSON.stringify({ prompt: graph, client_id: clientId }),
        timeoutMs: opts?.timeoutMs ?? 30_000,
        signal: opts?.signal,
    });
    const text = await response.text();
    let payload: { prompt_id?: string; error?: { message?: string; details?: string } | string; node_errors?: Record<string, unknown> } = {};
    try {
        payload = JSON.parse(text) as typeof payload;
    } catch {
        // non-JSON error body
    }
    if (!response.ok || !payload.prompt_id) {
        const errObj = payload.error;
        let nodeErrDetail = "";
        if (payload.node_errors && Object.keys(payload.node_errors).length) {
            const parts: string[] = [];
            for (const [nid, info] of Object.entries(payload.node_errors)) {
                const rec = info as { class_type?: string; errors?: Array<{ message?: string; details?: string }> };
                const first = rec?.errors?.[0];
                const detail = first?.details || first?.message || "";
                parts.push(`${rec?.class_type || `#${nid}`}${detail ? `(${detail})` : ""}`);
            }
            nodeErrDetail = `节点校验失败：${parts.slice(0, 3).join("; ")}`;
        }
        const rawMsg = typeof errObj === "string"
            ? errObj
            : [errObj?.message, errObj?.details, nodeErrDetail].filter(Boolean).join(" · ") || `ComfyUI /prompt failed (${response.status})`;
        const isValidationReject = Boolean(nodeErrDetail) || response.status === 400 || response.status === 422;
        const msg = isValidationReject && !/^invalid_params:/i.test(rawMsg) ? `invalid_params: ${rawMsg}` : rawMsg;
        throw Object.assign(new Error(msg), { status: response.status });
    }
    trackIntxPromptId(payload.prompt_id);
    return { promptId: payload.prompt_id };
}

export function collectOutputsFromHistoryEntry(entry: Record<string, unknown>, outputNodes: string[]): ComfyOutputFile[] {
    const outputs = (entry.outputs || {}) as Record<string, Record<string, Array<{ filename?: string; subfolder?: string; type?: string }>>>;
    const nodeIds = outputNodes.length > 0 ? outputNodes.filter((id) => id in outputs) : Object.keys(outputs);
    const scanIds = nodeIds.length > 0 ? nodeIds : Object.keys(outputs);
    const result: ComfyOutputFile[] = [];

    for (const nodeId of scanIds) {
        const bucket = outputs[nodeId];
        if (!bucket) continue;
        for (const [key, list] of Object.entries(bucket)) {
            if (!Array.isArray(list)) continue;
            const mediaType: "image" | "video" | "audio" =
                key === "gifs" || key === "videos" ? "video" : key === "audio" ? "audio" : "image";
            for (const item of list) {
                if (!item?.filename) continue;
                const lower = item.filename.toLowerCase();
                const inferred: "image" | "video" | "audio" =
                    /\.(mp4|webm|mov|mkv|gif)$/i.test(lower)
                        ? "video"
                        : /\.(mp3|wav|flac|ogg|m4a)$/i.test(lower)
                          ? "audio"
                          : mediaType;
                result.push({
                    filename: item.filename,
                    subfolder: item.subfolder || "",
                    type: item.type || "output",
                    mediaType: inferred,
                });
            }
        }
    }
    return result;
}

/** 将 ComfyUI `execution_error` 载荷整理为可读的节点级报错（含显存 OOM 提示）。 */
export function formatComfyExecutionError(data: Record<string, unknown> | undefined): string {
    if (!data) return "ComfyUI 工作流执行失败";
    const nodeType = typeof data.node_type === "string" ? data.node_type.trim() : "";
    const nodeId = typeof data.node_id === "string" || typeof data.node_id === "number" ? String(data.node_id).trim() : "";
    const excType = typeof data.exception_type === "string" ? data.exception_type.trim() : "";
    const excMsg = typeof data.exception_message === "string" ? data.exception_message.trim() : "";

    const prefix = nodeType && nodeId ? `[${nodeType} #${nodeId}] ` : nodeType ? `[${nodeType}] ` : nodeId ? `[#${nodeId}] ` : "";
    const body = excType && excMsg && !excMsg.startsWith(excType) ? `${excType}: ${excMsg}` : excMsg || excType || "ComfyUI 工作流执行失败";
    const combined = `${prefix}${body}`.trim();
    if (/out of memory|OutOfMemoryError|Allocation on device/i.test(combined)) {
        return `${combined}（显存不足，可尝试降低分辨率、开启 VAE 分块解码或先释放显存）`;
    }
    return combined;
}

/** 轮询 `GET /history/{promptId}` 获取任务状态与生成输出文件清单。 */
export async function pollDirectComfyHistory(
    baseUrl: string,
    promptId: string,
    outputNodes: string[] = [],
    opts?: ComfyRequestOpts,
): Promise<{ status: "running" | "completed" | "failed"; outputs: ComfyOutputFile[]; error?: string }> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    const response = await transport.request({
        method: "GET",
        url: `${origin}/history/${encodeURIComponent(promptId)}`,
        headers: authHeaders(opts?.apiKey, undefined, origin),
        timeoutMs: opts?.timeoutMs ?? 15_000,
        signal: opts?.signal,
    });
    if (!response.ok) {
        throw new Error(`ComfyUI /history failed (${response.status})`);
    }
    const history = (await response.json()) as Record<string, Record<string, unknown>>;
    const entry = history[promptId];
    if (!entry) return { status: "running", outputs: [] };

    const statusObj = entry.status as { status_str?: string; completed?: boolean; messages?: Array<[string, Record<string, unknown>]> } | undefined;
    if (statusObj?.status_str === "error") {
        const errPayload = statusObj.messages?.find(([kind]) => kind === "execution_error")?.[1];
        return { status: "failed", outputs: [], error: formatComfyExecutionError(errPayload) };
    }
    const outputs = collectOutputsFromHistoryEntry(entry, outputNodes);
    if (outputs.length > 0 || statusObj?.completed === true) {
        return { status: "completed", outputs };
    }
    return { status: "running", outputs: [] };
}

/** 通过 `GET /view` 下载 ComfyUI 输出媒体 Blob。 */
export async function fetchComfyViewBlob(baseUrl: string, output: ComfyOutputFile, opts?: ComfyRequestOpts): Promise<Blob> {
    const origin = normalizeComfyBaseUrl(baseUrl);
    const transport = createProviderTransport(opts?.proxyMode ?? "direct");
    const params = new URLSearchParams({
        filename: output.filename,
        subfolder: output.subfolder || "",
        type: output.type || "output",
    });
    return transport.blob({
        method: "GET",
        url: `${origin}/view?${params.toString()}`,
        headers: authHeaders(opts?.apiKey, undefined, origin),
        timeoutMs: opts?.timeoutMs ?? 60_000,
        signal: opts?.signal,
    });
}

export function hasCustomAuthToken(apiKey?: string): boolean {
    const key = (apiKey || "").trim().toLowerCase();
    return Boolean(key && key !== "local" && key !== "none");
}

function attachComfyProgressWebSocket(
    baseUrl: string,
    clientId: string,
    promptIdRef: { current: string },
    compiledGraph: ComfyPromptGraph,
    onProgress?: (progress: ComfyDirectProgress) => void,
    onDone?: () => void,
    skipForAuth = false,
): () => void {
    // 浏览器原生 WebSocket 无法附带 Authorization 头，带远程鉴权 Token 时跳过 WS 直接走带鉴权的 HTTP 轮询
    if (skipForAuth || typeof WebSocket === "undefined") return () => {};
    let ws: WebSocket | null = null;
    let lastPreviewUrl: string | undefined;
    let lastProgress: ComfyDirectProgress = { value: 0, max: 0, percent: 0 };

    const revokePreview = () => {
        if (lastPreviewUrl) {
            URL.revokeObjectURL(lastPreviewUrl);
            lastPreviewUrl = undefined;
        }
    };

    try {
        const wsUrl = `${normalizeComfyBaseUrl(baseUrl).replace(/^http/i, "ws")}/ws?clientId=${encodeURIComponent(clientId)}`;
        ws = new WebSocket(wsUrl);
        ws.binaryType = "arraybuffer";
        ws.onerror = () => {};
        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                const parsed = parseComfyBinaryPreviewFrame(event.data);
                if (!parsed || typeof URL.createObjectURL !== "function") return;
                revokePreview();
                const previewCopy = new Uint8Array(parsed.bytes.byteLength);
                previewCopy.set(parsed.bytes);
                lastPreviewUrl = URL.createObjectURL(new Blob([previewCopy], { type: parsed.mime }));
                lastProgress = { ...lastProgress, previewUrl: lastPreviewUrl };
                onProgress?.(lastProgress);
                return;
            }
            if (typeof event.data !== "string") return;
            try {
                const msg = JSON.parse(event.data) as { type?: string; data?: Record<string, unknown> };
                const data = msg.data || {};
                if (msg.type === "progress" && typeof data.value === "number" && typeof data.max === "number" && data.max > 0) {
                    if (!promptIdRef.current || !data.prompt_id || data.prompt_id === promptIdRef.current) {
                        const nodeId = typeof data.node === "string" ? data.node : lastProgress.nodeId;
                        const nodeTitle = nodeId ? compiledGraph[nodeId]?.class_type || lastProgress.nodeTitle : lastProgress.nodeTitle;
                        lastProgress = {
                            nodeId,
                            nodeTitle,
                            value: data.value,
                            max: data.max,
                            percent: Math.min(100, Math.round((data.value / data.max) * 100)),
                            ...(lastPreviewUrl ? { previewUrl: lastPreviewUrl } : {}),
                        };
                        onProgress?.(lastProgress);
                    }
                } else if (msg.type === "executing" && (!promptIdRef.current || data.prompt_id === promptIdRef.current)) {
                    if (data.node === null) {
                        onDone?.();
                    } else if (typeof data.node === "string") {
                        const nodeTitle = compiledGraph[data.node]?.class_type;
                        if (nodeTitle) {
                            lastProgress = { ...lastProgress, nodeId: data.node, nodeTitle, ...(lastPreviewUrl ? { previewUrl: lastPreviewUrl } : {}) };
                            onProgress?.(lastProgress);
                        }
                    }
                }
            } catch {
                // ignore malformed WS frames
            }
        };
    } catch {
        // WebSocket 不可用时静默回退到纯轮询
    }
    return () => {
        revokePreview();
        if (!ws) return;
        try {
            ws.onmessage = null;
            ws.onerror = null;
            ws.close();
        } catch {
            // ignore
        }
        ws = null;
    };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
    if (typeof FileReader !== "undefined") {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(reader.error || new Error("Failed to read ComfyUI output blob"));
            reader.readAsDataURL(blob);
        });
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return `data:${blob.type || "application/octet-stream"};base64,${btoa(binary)}`;
}

/**
 * 端到端执行原生直连 ComfyUI 图片工作流：
 * 上传参考图 → 编译节点图 → 建立 WS 进度监听 → 提交 `/prompt` → 轮询兜底 → 拉取 `/view` 结果；
 * 若外部触发 `signal.abort()`，自动调用 `/interrupt` 中断 ComfyUI 队列释放显存。
 */
export async function executeDirectComfyImageWorkflow(params: {
    baseUrl: string;
    apiKey?: string;
    proxyMode?: ProxyMode;
    contract: ComfyWorkflowContract;
    workflowId?: string;
    autoCleanup?: ComfyCleanupMode;
    prompt: string;
    width?: number;
    height?: number;
    referenceFiles?: File[];
    values?: Record<string, WorkflowValue>;
    signal?: AbortSignal;
    onSubmitted?: (promptId: string) => void;
    onProgress?: (progress: ComfyDirectProgress) => void;
}): Promise<string[]> {
    const reqOpts: ComfyRequestOpts = { apiKey: params.apiKey, proxyMode: params.proxyMode, signal: params.signal };
    const uploadedImages: string[] = [];
    for (const file of params.referenceFiles || []) {
        params.signal?.throwIfAborted();
        uploadedImages.push(await uploadComfyImage(params.baseUrl, file, reqOpts));
    }

    const compiled = compileComfyPromptGraph(params.contract, {
        prompt: params.prompt,
        width: params.width,
        height: params.height,
        uploadedImages,
        values: params.values,
        requireBoundImages: true,
    });

    await prepareComfyWorkflowExecution(params.baseUrl, params.workflowId, { apiKey: params.apiKey, proxyMode: params.proxyMode });

    const clientId = makeClientId();
    const promptIdRef = { current: "" };
    let wsSignaledDone = false;
    const closeWs = attachComfyProgressWebSocket(
        params.baseUrl,
        clientId,
        promptIdRef,
        compiled,
        params.onProgress,
        () => {
            wsSignaledDone = true;
        },
        hasCustomAuthToken(params.apiKey),
    );

    const onAbort = () => {
        void interruptComfyServer(params.baseUrl, { apiKey: params.apiKey, proxyMode: params.proxyMode });
    };
    params.signal?.addEventListener("abort", onAbort, { once: true });
    let runError: unknown;

    try {
        params.onProgress?.({ value: 0, max: 0, percent: 0, nodeTitle: "正在提交到 ComfyUI..." });
        const { promptId } = await submitDirectComfyPrompt(params.baseUrl, compiled, clientId, reqOpts);
        promptIdRef.current = promptId;
        params.onSubmitted?.(promptId);
        params.onProgress?.({ value: 0, max: 0, percent: 0, nodeTitle: "已入队，等待执行..." });

        const deadline = Date.now() + 15 * 60_000;
        let consecutivePollErrors = 0;
        while (Date.now() < deadline) {
            params.signal?.throwIfAborted();
            let polled: Awaited<ReturnType<typeof pollDirectComfyHistory>>;
            try {
                polled = await pollDirectComfyHistory(params.baseUrl, promptId, params.contract.outputNodes, reqOpts);
                consecutivePollErrors = 0;
            } catch (pollErr) {
                if (params.signal?.aborted) throw pollErr;
                consecutivePollErrors += 1;
                if (consecutivePollErrors > 3) throw pollErr;
                await sleep(1500 * consecutivePollErrors, params.signal);
                continue;
            }
            if (polled.status === "failed") throw new Error(polled.error || "ComfyUI 工作流执行失败");
            if (polled.status === "completed") {
                const imageOutputs = polled.outputs.filter((o) => o.mediaType === "image");
                const targets = imageOutputs.length > 0 ? imageOutputs : polled.outputs;
                if (targets.length === 0) throw new Error("ComfyUI 工作流已完成，但未返回图片输出");
                const urls: string[] = [];
                for (const out of targets) {
                    const blob = await fetchComfyViewBlob(params.baseUrl, out, reqOpts);
                    urls.push(await blobToDataUrl(blob));
                }
                return urls;
            }
            await sleep(wsSignaledDone ? 350 : 1200, params.signal);
        }
        throw new Error("ComfyUI 生成超时");
    } catch (err) {
        runError = err;
        throw err;
    } finally {
        params.signal?.removeEventListener("abort", onAbort);
        closeWs();
        void cleanupComfyAfterExecution(params.baseUrl, params.autoCleanup, {
            apiKey: params.apiKey,
            proxyMode: params.proxyMode,
            error: runError,
        });
    }
}

export function parseComfyPixelSize(size?: string): { width?: number; height?: number } {
    const match = (size || "").trim().match(/^(\d{3,4})[x×](\d{3,4})$/i);
    if (!match) return {};
    return { width: Number(match[1]), height: Number(match[2]) };
}

/** 原生直连提交 ComfyUI 视频工作流，返回 `prompt_id` 供任务台账轮询与断点续查。 */
export async function submitDirectComfyVideoWorkflow(params: {
    baseUrl: string;
    apiKey?: string;
    proxyMode?: ProxyMode;
    contract: ComfyWorkflowContract;
    workflowId?: string;
    prompt: string;
    size?: string;
    referenceFiles?: File[];
    values?: Record<string, WorkflowValue>;
    signal?: AbortSignal;
}): Promise<{ promptId: string }> {
    const reqOpts: ComfyRequestOpts = { apiKey: params.apiKey, proxyMode: params.proxyMode, signal: params.signal };
    const uploadedImages: string[] = [];
    for (const file of params.referenceFiles || []) {
        params.signal?.throwIfAborted();
        uploadedImages.push(await uploadComfyImage(params.baseUrl, file, reqOpts));
    }
    const { width, height } = parseComfyPixelSize(params.size);
    const compiled = compileComfyPromptGraph(params.contract, {
        prompt: params.prompt,
        width,
        height,
        uploadedImages,
        values: params.values,
        requireBoundImages: true,
    });
    await prepareComfyWorkflowExecution(params.baseUrl, params.workflowId, { apiKey: params.apiKey, proxyMode: params.proxyMode });
    return submitDirectComfyPrompt(params.baseUrl, compiled, makeClientId(), reqOpts);
}

/** 端到端执行原生直连 ComfyUI 音频工作流，返回音频 Blob。 */
export async function executeDirectComfyAudioWorkflow(params: {
    baseUrl: string;
    apiKey?: string;
    proxyMode?: ProxyMode;
    contract: ComfyWorkflowContract;
    workflowId?: string;
    autoCleanup?: ComfyCleanupMode;
    prompt: string;
    values?: Record<string, WorkflowValue>;
    signal?: AbortSignal;
}): Promise<Blob> {
    const reqOpts: ComfyRequestOpts = { apiKey: params.apiKey, proxyMode: params.proxyMode, signal: params.signal };
    const compiled = compileComfyPromptGraph(params.contract, { prompt: params.prompt, values: params.values });
    await prepareComfyWorkflowExecution(params.baseUrl, params.workflowId, { apiKey: params.apiKey, proxyMode: params.proxyMode });
    const clientId = makeClientId();
    const onAbort = () => { void interruptComfyServer(params.baseUrl, { apiKey: params.apiKey, proxyMode: params.proxyMode }); };
    params.signal?.addEventListener("abort", onAbort, { once: true });
    let runError: unknown;
    try {
        const { promptId } = await submitDirectComfyPrompt(params.baseUrl, compiled, clientId, reqOpts);
        const deadline = Date.now() + 15 * 60_000;
        let consecutivePollErrors = 0;
        while (Date.now() < deadline) {
            params.signal?.throwIfAborted();
            let polled: Awaited<ReturnType<typeof pollDirectComfyHistory>>;
            try {
                polled = await pollDirectComfyHistory(params.baseUrl, promptId, params.contract.outputNodes, reqOpts);
                consecutivePollErrors = 0;
            } catch (pollErr) {
                if (params.signal?.aborted) throw pollErr;
                consecutivePollErrors += 1;
                if (consecutivePollErrors > 3) throw pollErr;
                await sleep(1500 * consecutivePollErrors, params.signal);
                continue;
            }
            if (polled.status === "failed") throw new Error(polled.error || "ComfyUI 音频工作流执行失败");
            if (polled.status === "completed") {
                const target = polled.outputs.find((o) => o.mediaType === "audio") || polled.outputs[0];
                if (!target) throw new Error("ComfyUI 音频工作流已完成，但未返回音频输出");
                return await fetchComfyViewBlob(params.baseUrl, target, reqOpts);
            }
            await sleep(1000, params.signal);
        }
        throw new Error("ComfyUI 音频生成超时");
    } catch (err) {
        runError = err;
        throw err;
    } finally {
        params.signal?.removeEventListener("abort", onAbort);
        void cleanupComfyAfterExecution(params.baseUrl, params.autoCleanup, {
            apiKey: params.apiKey,
            proxyMode: params.proxyMode,
            error: runError,
        });
    }
}

export { subscribeComfyExternalExecutions, type ComfyExternalExecutionResult } from "./comfyui-sync";
