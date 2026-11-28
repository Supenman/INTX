import type {
    ProtocolPluginManifest,
    ProtocolRequestSpec,
} from "@/domain/provider/protocol-manifest";
import {
    evaluateTemplate,
    extractProtocolError,
    extractProtocolResult,
    firstByPaths,
    getByPath,
    OMIT,
    renderStringTemplate,
} from "@/domain/provider/protocol-template";
import { audioMimeType } from "@/lib/audio-generation";
import { readLocalBlob } from "@/lib/media-blob";
import { getProtocolPluginById } from "@/stores/use-protocol-plugin-store";
import type { AiConfig } from "@/stores/use-config-store";
import { readApiErrorMessage } from "./provider-errors";
import {
    assertProviderOk,
    createProviderTransport,
    ProviderTransportError,
    type ProviderRequest,
    type ProviderTransport,
} from "./provider-transport";

const DEFAULT_POLL_INTERVAL_MS = 2_500;
const DEFAULT_POLL_TIMEOUT_MS = 180_000;

export type ProtocolExecutionConfig = Pick<AiConfig, "baseUrl" | "apiKey" | "proxyMode" | "model" | "systemPrompt" | "protocolId">;

export function resolveActiveProtocolManifest(protocolId?: string): ProtocolPluginManifest | null {
    if (!protocolId?.trim()) return null;
    const record = getProtocolPluginById(protocolId.trim());
    if (!record) {
        throw new Error(`Protocol plugin "${protocolId}" is not installed.`);
    }
    if (!record.enabled) {
        throw new Error(`Protocol plugin "${record.manifest.name}" is disabled. Enable it in Plugin Center.`);
    }
    return record.manifest;
}

function joinBaseUrl(baseUrl: string, path: string): string {
    const cleanBase = baseUrl.trim().replace(/\/+$/, "");
    if (/^https?:\/\//i.test(path)) return path;
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    // 避免 baseUrl 已经以 /v1 或 /api/v3 结尾时与 path 重复拼接
    const overlap = cleanBase.match(/(\/v\d+|\/api\/v\d+|\/ent\/v\d+|\/compatible-mode\/v\d+)$/i)?.[1];
    if (overlap && cleanPath.toLowerCase().startsWith(`${overlap.toLowerCase()}/`)) {
        return `${cleanBase}${cleanPath.slice(overlap.length)}`;
    }
    return `${cleanBase}${cleanPath}`;
}

export function buildProtocolHttpRequest(
    manifest: ProtocolPluginManifest,
    spec: ProtocolRequestSpec,
    config: Pick<AiConfig, "baseUrl" | "apiKey">,
    context: Record<string, unknown>,
    signal?: AbortSignal,
): ProviderRequest {
    const method = spec.method ?? "POST";
    const resolvedPath = renderStringTemplate(spec.path, context, true);
    const urlObj = new URL(joinBaseUrl(config.baseUrl || manifest.defaultBaseUrl, resolvedPath));

    const headers: Record<string, string> = {};
    if (manifest.auth.extraHeaders) {
        Object.assign(headers, manifest.auth.extraHeaders);
    }
    const apiKey = config.apiKey.trim();
    if (apiKey) {
        if (manifest.auth.type === "bearer") {
            const headerName = manifest.auth.headerName || "Authorization";
            const prefix = manifest.auth.prefix ?? "Bearer ";
            headers[headerName] = `${prefix}${apiKey}`;
        } else if (manifest.auth.type === "header") {
            const prefix = manifest.auth.prefix ?? "";
            headers[manifest.auth.headerName] = `${prefix}${apiKey}`;
        } else if (manifest.auth.type === "query") {
            urlObj.searchParams.set(manifest.auth.queryParam, apiKey);
        }
    }

    if (spec.query) {
        for (const [key, rawValue] of Object.entries(spec.query)) {
            const val = evaluateTemplate(rawValue, context);
            if (val !== undefined && val !== null && val !== OMIT && String(val).length > 0) {
                urlObj.searchParams.set(key, String(val));
            }
        }
    }

    if (spec.headers) {
        for (const [key, rawValue] of Object.entries(spec.headers)) {
            const val = evaluateTemplate(rawValue, context);
            if (val !== undefined && val !== null && val !== OMIT && String(val).length > 0) {
                headers[key] = String(val);
            }
        }
    }

    let body: string | undefined;
    if (method === "POST" && spec.body !== undefined) {
        const evaluatedBody = evaluateTemplate(spec.body, context);
        if (evaluatedBody !== undefined && evaluatedBody !== OMIT) {
            body = typeof evaluatedBody === "string" ? evaluatedBody : JSON.stringify(evaluatedBody);
            if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type")) {
                headers["Content-Type"] = "application/json";
            }
        }
    }

    return { method, url: urlObj.toString(), headers, body, signal };
}

function sleep(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new ProviderTransportError("aborted", "request aborted"));
        const timer = setTimeout(() => {
            signal?.removeEventListener("abort", onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new ProviderTransportError("aborted", "request aborted"));
        };
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

async function sendJsonRequest(
    transport: ProviderTransport,
    request: ProviderRequest,
    manifest: ProtocolPluginManifest,
): Promise<unknown> {
    const response = await transport.request(request);
    await assertProviderOk(response, (text) => readApiErrorMessage(text) || `HTTP ${response.status}`);
    const payload = await response.json();
    const businessError = extractProtocolError(payload, manifest.response);
    if (businessError) throw new Error(businessError);
    return payload;
}

export function normalizeProtocolMessages(messages: unknown[]): Array<{ role: string; content: string }> {
    const out: Array<{ role: string; content: string }> = [];
    for (const item of messages) {
        if (!item || typeof item !== "object" || !("role" in item) || !("content" in item)) continue;
        const role = String((item as { role: unknown }).role ?? "user");
        const raw = (item as { content: unknown }).content;
        const content = typeof raw === "string"
            ? raw
            : Array.isArray(raw)
              ? raw.map((part) => (part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text ?? "") : "")).filter(Boolean).join("\n")
              : "";
        if (content) out.push({ role, content });
    }
    return out;
}

export async function executeProtocolText(
    manifest: ProtocolPluginManifest,
    config: ProtocolExecutionConfig,
    messages: Array<{ role: string; content: string }>,
    onDelta?: (text: string) => void,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<string> {
    const context = {
        model: config.model,
        request: {
            model: config.model,
            systemPrompt: config.systemPrompt,
            messages,
        },
    };
    const req = buildProtocolHttpRequest(manifest, manifest.create, config, context, signal);
    const payload = await sendJsonRequest(transport, req, manifest);
    const { text } = extractProtocolResult(payload, "text", manifest.response);
    const finalText = text?.trim() || "";
    if (finalText && onDelta) onDelta(finalText);
    return finalText;
}

export async function executeProtocolImages(
    manifest: ProtocolPluginManifest,
    config: ProtocolExecutionConfig,
    prompt: string,
    images: string[],
    params: Record<string, unknown>,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<string[]> {
    const context = {
        model: config.model,
        request: {
            model: config.model,
            prompt,
            images,
            params,
        },
    };
    const req = buildProtocolHttpRequest(manifest, manifest.create, config, context, signal);
    const created = await sendJsonRequest(transport, req, manifest);

    const direct = extractProtocolResult(created, "image", manifest.response).images ?? [];
    if (direct.length > 0 || !manifest.poll) {
        return direct;
    }

    const rawTaskId = firstByPaths(created, manifest.response.taskIdPath);
    if (typeof rawTaskId !== "string" || !rawTaskId.trim()) {
        throw new Error(`${manifest.name}: missing task ID in response.`);
    }
    const taskId = rawTaskId.trim();
    const poll = manifest.poll;
    const intervalMs = poll.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const deadline = Date.now() + (poll.timeoutMs ?? DEFAULT_POLL_TIMEOUT_MS);

    while (Date.now() < deadline) {
        await sleep(intervalMs, signal);
        const pollReq = buildProtocolHttpRequest(
            manifest,
            {
                method: poll.method ?? "GET",
                path: poll.path,
                headers: poll.headers,
                query: poll.query,
                body: poll.body,
            },
            config,
            { ...context, taskId },
            signal,
        );
        const polled = await sendJsonRequest(transport, pollReq, manifest);
        const status = String(firstByPaths(polled, poll.statusPath) ?? "");
        if (poll.succeededValues.some((v) => v.toLowerCase() === status.toLowerCase())) {
            return extractProtocolResult(polled, "image", manifest.response).images ?? [];
        }
        if (poll.failedValues.some((v) => v.toLowerCase() === status.toLowerCase())) {
            const errMsg = firstByPaths(polled, manifest.response.errorMessagePath);
            throw new Error(typeof errMsg === "string" && errMsg.trim() ? errMsg.trim() : `${manifest.name}: image task failed (${status})`);
        }
    }

    throw new Error(`${manifest.name}: image generation timed out.`);
}

export async function submitProtocolVideoTask(
    manifest: ProtocolPluginManifest,
    config: ProtocolExecutionConfig,
    prompt: string,
    images: string[],
    params: Record<string, unknown>,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<{ taskId: string; immediateUrl?: string }> {
    const hasImages = images.length > 0;
    const context = {
        model: config.model,
        videoEndpoint: hasImages ? "image2video" : "text2video",
        viduEndpoint: hasImages ? "img2video" : "text2video",
        request: {
            model: config.model,
            prompt,
            images,
            params,
        },
    };
    const req = buildProtocolHttpRequest(manifest, manifest.create, config, context, signal);
    const created = await sendJsonRequest(transport, req, manifest);

    const immediateUrl = extractProtocolResult(created, "video", manifest.response).videoUrl;
    const rawTaskId = firstByPaths(created, manifest.response.taskIdPath);
    if (immediateUrl) {
        return { taskId: typeof rawTaskId === "string" && rawTaskId.trim() ? rawTaskId.trim() : `sync-${Date.now()}`, immediateUrl };
    }
    if (typeof rawTaskId !== "string" || !rawTaskId.trim()) {
        throw new Error(`${manifest.name}: missing video task ID in response.`);
    }
    return { taskId: rawTaskId.trim() };
}

export async function pollProtocolVideoTask(
    manifest: ProtocolPluginManifest,
    config: ProtocolExecutionConfig,
    taskId: string,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<{ status: "pending" } | { status: "failed"; error: string } | { status: "completed"; videoUrl: string }> {
    const poll = manifest.poll;
    if (!poll) {
        return { status: "failed", error: `${manifest.name}: protocol has no poll endpoint.` };
    }
    const pollReq = buildProtocolHttpRequest(
        manifest,
        {
            method: poll.method ?? "GET",
            path: poll.path,
            headers: poll.headers,
            query: poll.query,
            body: poll.body,
        },
        config,
        { model: config.model, taskId },
        signal,
    );
    const polled = await sendJsonRequest(transport, pollReq, manifest);
    const status = String(firstByPaths(polled, poll.statusPath) ?? "");
    if (poll.succeededValues.some((v) => v.toLowerCase() === status.toLowerCase())) {
        const { videoUrl } = extractProtocolResult(polled, "video", manifest.response);
        if (!videoUrl) return { status: "failed", error: `${manifest.name}: no playable video URL in response.` };
        return { status: "completed", videoUrl };
    }
    if (poll.failedValues.some((v) => v.toLowerCase() === status.toLowerCase())) {
        const errMsg = firstByPaths(polled, manifest.response.errorMessagePath);
        return {
            status: "failed",
            error: typeof errMsg === "string" && errMsg.trim() ? errMsg.trim() : `${manifest.name}: video task failed (${status})`,
        };
    }
    return { status: "pending" };
}

export async function executeProtocolAudio(
    manifest: ProtocolPluginManifest,
    config: ProtocolExecutionConfig,
    prompt: string,
    params: Record<string, unknown>,
    format: string,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<Blob> {
    const context = {
        model: config.model,
        request: {
            model: config.model,
            prompt,
            params: { ...params, format },
        },
    };
    const req = buildProtocolHttpRequest(manifest, manifest.create, config, context, signal);
    if (manifest.response.binaryAudio || manifest.create.contentType === "binary") {
        const blob = await transport.blob(req);
        return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
    }
    const payload = await sendJsonRequest(transport, req, manifest);
    const { audioUrl, audioBase64 } = extractProtocolResult(payload, "audio", manifest.response);
    const source = audioUrl || audioBase64;
    if (!source) throw new Error(`${manifest.name}: no audio result in response.`);
    const resolvedUrl = source.startsWith("data:") || /^https?:/i.test(source) ? source : `data:${audioMimeType(format)};base64,${source}`;
    const blob = resolvedUrl.startsWith("data:")
        ? await readLocalBlob(resolvedUrl)
        : await transport.blob({ method: "GET", url: resolvedUrl, signal });
    return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
}

export async function fetchProtocolModels(
    manifest: ProtocolPluginManifest,
    config: Pick<AiConfig, "baseUrl" | "apiKey" | "proxyMode">,
    signal?: AbortSignal,
    transport: ProviderTransport = createProviderTransport(config.proxyMode),
): Promise<string[]> {
    if (!manifest.models) {
        return (manifest.defaultModels ?? []).map((item) => item.name);
    }
    const req = buildProtocolHttpRequest(manifest, { method: "GET", path: manifest.models.path }, config, {}, signal);
    const response = await transport.request(req);
    await assertProviderOk(response, (text) => readApiErrorMessage(text) || `HTTP ${response.status}`);
    const payload = await response.json();
    const rawItems = manifest.models.itemsPath ? getByPath(payload, manifest.models.itemsPath) : payload;
    const list = Array.isArray(rawItems) ? rawItems : [];
    const idField = manifest.models.idField || "id";
    return list
        .map((item) => (typeof item === "string" ? item : item && typeof item === "object" ? String((item as Record<string, unknown>)[idField] ?? "") : ""))
        .filter(Boolean);
}
