
import i18n from "@/i18n";
import { comfyWorkflowRequest } from "@/lib/comfy-workflow"; import { executeDirectComfyImageWorkflow } from "./comfyui-direct";
import { imageEditFormData } from "./image-request-body";
import { buildApiUrl, modelWorkflowOf, resolveModelRequestConfig, resolveModelScript, type AiConfig, type ModelChannel } from "@/stores/use-config-store";
import { normalizePluginImages, runModelPlugin } from "./model-plugin";
import { executeProtocolImages, executeProtocolText, fetchProtocolModels, normalizeProtocolMessages, resolveActiveProtocolManifest } from "./protocol-executor";
import { nanoid } from "nanoid";
import { dataUrlToFile } from "@/lib/image-utils";
import { buildImageReferencePromptText } from "@/lib/image-reference-prompt";
import { imageToDataUrl } from "@/services/image-storage";
import { imageSizePresets, inferMediaScale } from "@/lib/media-size";
import type { ReferenceImage } from "@/types/image";
import {
    ProviderResultPendingError,
    TaskPersistenceError,
    classifyImagePayload,
    generateModelScopeImages,
    imageTaskParams,
    isModelScopeEndpoint,
    pendingResultFrom,
    pollModelScopeTask,
    readUpstreamTaskId,
    runWithTask,
    type SubmitHooks,
} from "@/services/generation";
import { createModelScopeTransport } from "./modelscope-transport";
import { readApiErrorMessage } from "./provider-errors";
import { assertProviderOk, createProviderTransport, ProviderHttpError, ProviderTransportError, type ProviderResponse } from "./provider-transport";
import { resolveImageCapabilities } from "@/domain/provider/imageCapabilities";
import { isLocalGatewayUrl } from "@/lib/media-blob";

const apiText = (key: string, options?: Record<string, unknown>) => i18n.t(`apiErrors.${key}`, options);

export type AiTextMessage = {
    role: "system" | "user" | "assistant";
    content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
};

type ResponseToolCall = {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
    thoughtSignature?: string;
};

type ResponseInputMessage =
    | AiTextMessage
    | { type: "function_call"; call_id: string; name: string; arguments: string; thoughtSignature?: string }
    | { role: "tool"; tool_call_id: string; content: string };

type ResponseFunctionTool = {
    type: "function";
    function: {
        name: string;
        description?: string;
        parameters: Record<string, unknown>;
        strict?: boolean;
    };
};

type ToolResponseResult = {
    content: string;
    toolCalls: ResponseToolCall[];
};

type ToolChoice = "auto" | "required" | { type: "function"; name: string };
type ResponseMessageContent = AiTextMessage["content"] | string;
type ResponseInputContent = { type: "input_text"; text: string } | { type: "input_image"; image_url: string };
type ResponseInputItem =
    | { role: "system" | "user" | "assistant"; content: string | ResponseInputContent[] }
    | { type: "function_call"; call_id: string; name: string; arguments: string }
    | { type: "function_call_output"; call_id: string; output: string };
type ResponseApiToolDefinition = {
    type: "function";
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
    strict?: boolean;
};
type ResponseApiOutputItem =
    | { type?: "message"; content?: Array<{ type?: string; text?: string }> }
    | { type?: "function_call"; id?: string; call_id?: string; name?: string; arguments?: string };
type ResponseApiPayload = {
    id?: string;
    output?: ResponseApiOutputItem[];
    output_text?: string;
    error?: { message?: string };
    code?: number;
    msg?: string;
};
type ResponseStreamState = { buffer: string; text: string; payload?: ResponseApiPayload; error?: string };

type ImageApiResponse = {
    data?: Array<Record<string, unknown>>;
    error?: { message?: string };
    code?: number;
    msg?: string;
};
type GeminiPart = {
    text?: string;
    inlineData?: { mimeType?: string; data?: string };
    inline_data?: { mime_type?: string; mimeType?: string; data?: string };
    fileData?: { mimeType?: string; fileUri?: string };
    functionCall?: { id?: string; name?: string; args?: Record<string, unknown> };
    functionResponse?: { id?: string; name?: string; response?: Record<string, unknown> };
    thoughtSignature?: string;
    thought_signature?: string;
};
type GeminiContent = { role?: "user" | "model"; parts: GeminiPart[] };
type GeminiPayload = {
    candidates?: Array<{ content?: { parts?: GeminiPart[] }; finishReason?: string }>;
    models?: Array<{ name?: string }>;
    error?: { message?: string };
    promptFeedback?: { blockReason?: string };
};
type GeminiStreamState = { buffer: string; text: string; toolCalls: ResponseToolCall[]; error?: string };
type RequestOptions = { signal?: AbortSignal; onProgress?: (progress: { value: number; max: number; percent: number; nodeTitle?: string; previewUrl?: string }) => void };

type ComfyImageTask = {
    id: string;
    object: "image";
    status: "queued" | "running" | "completed" | "failed" | "cancelled";
    error?: string | null;
    outputs?: { url: string; nodeId?: string }[];
};

export class ComfyImageTaskFailed extends Error {}

export function isLocalComfyImageWorkflow(config: AiConfig) {
    const request = resolveModelRequestConfig(config, config.model || config.imageModel);
    return Boolean(modelWorkflowOf(config, config.model)?.asyncImages && isLocalGatewayUrl(request.baseUrl));
}

export async function submitComfyImageTask(config: AiConfig, id: string, prompt: string, references: ReferenceImage[], signal: AbortSignal) {
    const request = resolveModelRequestConfig(config, config.model || config.imageModel);
    const workflow = comfyWorkflowRequest(config);
    if (!workflow || !isLocalGatewayUrl(request.baseUrl)) throw new Error(apiText("requestFailed"));
    const fields = { model: request.model, prompt: withSystemPrompt(request, references.length ? buildImageReferencePromptText(prompt, references) : prompt), n: 1, async: "true", task_id: id };
    const files = await Promise.all(references.map(async (image) => dataUrlToFile({ ...image, dataUrl: await imageToDataUrl(image) })));
    const response = await createProviderTransport(request.proxyMode).request({
        method: "POST",
        url: aiApiUrl(request, files.length ? "/images/edits" : "/images/generations"),
        headers: aiHeaders(request, files.length ? undefined : "application/json"),
        body: files.length ? imageEditFormData(config, fields, files) : JSON.stringify({ ...fields, ...workflow }),
        timeoutMs: 60_000,
        signal,
    });
    try {
        await assertResponseOk(response, apiText("requestFailed"));
    } catch (error) {
        if ([400, 401, 403, 404, 422].includes(response.status)) throw new ComfyImageTaskFailed(error instanceof Error ? error.message : apiText("requestFailed"));
        throw error;
    }
    const result = await response.json() as Partial<ComfyImageTask>;
    if (result.object !== "image" || result.id !== id) throw new Error(i18n.t("canvas.generationHistory.asyncUnsupported"));
}

export async function waitForComfyImageTask(config: AiConfig, id: string, signal: AbortSignal) {
    const request = resolveModelRequestConfig(config, config.model || config.imageModel);
    if (!isLocalGatewayUrl(request.baseUrl)) throw new Error(apiText("requestFailed"));
    const transport = createProviderTransport(request.proxyMode);
    const url = aiApiUrl(request, `/tasks/${encodeURIComponent(id)}`);
    const deadline = Date.now() + IMAGE_REQUEST_TIMEOUT_MS;
    while (Date.now() < deadline) {
        signal.throwIfAborted();
        const response = await transport.request({ method: "GET", url, headers: aiHeaders(request), timeoutMs: 30_000, signal });
        if (response.status === 404) throw new ComfyImageTaskFailed(i18n.t("canvas.generationHistory.imageTaskMissing"));
        await assertResponseOk(response, apiText("requestFailed"));
        const task = await response.json() as ComfyImageTask;
        if (task.object !== "image" || task.id !== id) throw new Error(apiText("requestFailed"));
        if (task.status === "failed" || task.status === "cancelled") throw new ComfyImageTaskFailed(task.error || apiText("requestFailed"));
        if (task.status === "completed") {
            if (!task.outputs?.length) throw new ComfyImageTaskFailed(apiText("noImageReturned"));
            const outputs = [];
            for (const output of task.outputs) {
                const file = new URL(output.url);
                if (!file.pathname.startsWith("/files/")) throw new Error(apiText("requestFailed"));
                const blob = await transport.blob({ method: "GET", url: new URL(file.pathname, url).href, headers: aiHeaders(request), timeoutMs: 60_000, signal });
                outputs.push({ nodeId: output.nodeId, blob });
            }
            return outputs;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 1200));
    }
    throw new Error(i18n.t("canvas.generationHistory.imageTaskPending"));
}

const IMAGE_QUALITY_VALUES = ["low", "medium", "high", "xhigh", "max"];
const DEFAULT_IMAGE_SHORT_SIDE = 1024;
const IMAGE_SIZE_STEP = 16;
const IMAGE_MIN_PIXELS = 655360;
const IMAGE_MAX_PIXELS = 8294400;
const IMAGE_MAX_EDGE = 3840;
const IMAGE_MAX_RATIO = 3;
const IMAGE_OUTPUT_FORMAT = "png";
// 与 image-storage 的下载超时保持一致，避免接口挂起时节点一直停在生成中。
const IMAGE_REQUEST_TIMEOUT_MS = 10 * 60_000;

const GEMINI_SUPPORTED_RATIOS = ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"];

function normalizeQuality(quality: string) {
    const value = quality.trim().toLowerCase();
    return IMAGE_QUALITY_VALUES.includes(value) ? value : undefined;
}

/** Only "transparent" is forwarded; any other value (incl. empty) means keep the default opaque background. */
function normalizeBackground(background: string | undefined) {
    return background?.trim().toLowerCase() === "transparent" ? "transparent" : undefined;
}

/** Map a bare ratio such as "1:1" to an explicit pixel dimension like "1024x1024". */
function resolveSize(ratio: string): string {
    const parsedRatio = parseImageRatio(ratio);
    const preset = imageSizePresets["1k"][ratio];
    if (preset) return preset;
    const isLandscape = parsedRatio.width >= parsedRatio.height;
    const longRatio = isLandscape ? parsedRatio.width / parsedRatio.height : parsedRatio.height / parsedRatio.width;
    const shortSide = DEFAULT_IMAGE_SHORT_SIDE;
    const longSide = Math.round((shortSide * longRatio) / IMAGE_SIZE_STEP) * IMAGE_SIZE_STEP;
    const width = isLandscape ? longSide : shortSide;
    const height = isLandscape ? shortSide : longSide;
    validateImageSize(width, height);
    return `${width}x${height}`;
}

const invalidParamError = (msg: string) => new Error(`invalid_params: ${msg}`);

function parseRatioValue(value: string) {
    const parts = value.split(":");
    if (parts.length !== 2) throw invalidParamError(apiText("invalidImageSizeFormat"));
    const w = Number(parts[0]);
    const h = Number(parts[1]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw invalidParamError(apiText("positiveImageRatio"));
    return { width: w, height: h };
}

function parseImageRatio(value: string) {
    const ratio = parseRatioValue(value);
    if (Math.max(ratio.width, ratio.height) / Math.min(ratio.width, ratio.height) > IMAGE_MAX_RATIO) throw invalidParamError(apiText("imageRatioLimit"));
    return ratio;
}

function parseImageDimensions(value: string) {
    const match = value.match(/^(\d+)x(\d+)$/i);
    if (!match) return null;
    return { width: Number(match[1]), height: Number(match[2]) };
}

function validateImageSize(width: number, height: number) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw invalidParamError(apiText("positiveImageDimensions"));
    if (width % IMAGE_SIZE_STEP !== 0 || height % IMAGE_SIZE_STEP !== 0) throw invalidParamError(apiText("imageDimensionStep"));
    if (Math.max(width, height) > IMAGE_MAX_EDGE) throw invalidParamError(apiText("imageEdgeLimit"));
    if (Math.max(width, height) / Math.min(width, height) > IMAGE_MAX_RATIO) throw invalidParamError(apiText("imageRatioLimit"));
    const pixels = width * height;
    if (pixels < IMAGE_MIN_PIXELS || pixels > IMAGE_MAX_PIXELS) throw invalidParamError(apiText("imagePixelLimit"));
}

function resolveRequestSize(size: string) {
    const value = size.trim();
    if (!value || value.toLowerCase() === "auto") return undefined;
    const dimensions = parseImageDimensions(value);
    if (dimensions) {
        validateImageSize(dimensions.width, dimensions.height);
        return `${dimensions.width}x${dimensions.height}`;
    }
    if (value.includes(":")) return resolveSize(value);
    throw invalidParamError(apiText("invalidImageSizeFormat"));
}

function resolveGeminiImageConfig(config: AiConfig) {
    const value = config.size.trim();
    const dimensions = parseImageDimensions(value);
    const ratio = dimensions ? `${dimensions.width}:${dimensions.height}` : value;
    const aspectRatio = value && value.toLowerCase() !== "auto" ? closestGeminiAspectRatio(ratio) : undefined;
    const imageSize = resolveGeminiImageSize(dimensions);
    const image = { ...(aspectRatio ? { aspectRatio } : {}), ...(imageSize ? { imageSize } : {}) };
    return Object.keys(image).length ? { imageConfig: image } : {};
}

function closestGeminiAspectRatio(value: string) {
    const ratio = parseImageRatio(value);
    const target = ratio.width / ratio.height;
    return GEMINI_SUPPORTED_RATIOS.reduce((best, item) => {
        const current = parseRatioValue(item);
        const bestRatio = parseRatioValue(best);
        return Math.abs(current.width / current.height - target) < Math.abs(bestRatio.width / bestRatio.height - target) ? item : best;
    });
}

/** Gemini takes the resolution tier and the ratio separately; the tier comes from the size presets. */
function resolveGeminiImageSize(dimensions: { width: number; height: number } | null) {
    if (!dimensions) return undefined;
    const size = `${dimensions.width}x${dimensions.height}`;
    const scale = Object.keys(imageSizePresets).find((key) => Object.values(imageSizePresets[key]).includes(size));
    if (scale) return scale.toUpperCase();
    const edge = Math.max(dimensions.width, dimensions.height);
    if (edge <= 768) return "512";
    if (edge <= 1536) return "1K";
    if (edge <= 3072) return "2K";
    return "4K";
}

function resolveImageSource(item: Record<string, unknown>) {
    if (typeof item.b64_json === "string" && item.b64_json) {
        return `data:image/png;base64,${item.b64_json}`;
    }
    if (typeof item.url === "string" && item.url) {
        return item.url;
    }
    return null;
}

function parseImagePayload(payload: ImageApiResponse) {
    if (typeof payload.code === "number" && payload.code !== 0) {
        throw new Error(payload.msg || apiText("requestFailed"));
    }
    // Support data, images, and results response fields used by different APIs.
    const imageList = payload.data
        || (payload as Record<string, unknown>).images as Array<Record<string, unknown>> | undefined
        || (payload as Record<string, unknown>).results as Array<Record<string, unknown>> | undefined
        || [];
    const images = imageList
        .map(resolveImageSource)
        .filter((value): value is string => Boolean(value))
        .map((dataUrl) => ({ id: nanoid(), dataUrl }));

    if (images.length === 0) {
        // Check whether the response contains data in an unrecognized format.
        const rawKeys = Object.keys(payload).filter((k) => k !== "code" && k !== "msg" && k !== "error");
        throw new Error(rawKeys.length > 0
            ? apiText("unknownImageResponse", { fields: rawKeys.join(", ") })
            : apiText("noImageReturned"));
    }

    return images;
}

function readRequestError(error: unknown, fallback: string) {
    // 传输层只把「没拿到 HTTP 响应」的情况抛到这里；有状态码的走 ProviderHttpError。
    if (error instanceof ProviderTransportError) {
        if (error.kind === "aborted") return apiText("requestCanceled");
        if (error.kind === "timeout") return apiText("imageTimeout");
        return apiText("requestFailed");
    }
    if (error instanceof DOMException && error.name === "AbortError") return apiText("requestCanceled");
    return error instanceof Error ? readApiErrorMessage(error.message) || error.message : fallback;
}

function readStatusError(status: number | undefined, fallback: string) {
    if (status === 401 || status === 403) return apiText("authenticationFailed");
    if (status === 429) return apiText("rateLimited");
    if (status === 404) return apiText("notFound");
    if (status === 502) return apiText("badGateway");
    if (status === 503) return apiText("serviceBusy");
    return status ? apiText("httpFailed", { status }) : fallback;
}

/** 非 2xx 直接抛；正文里的厂商错误优先，和原来 axios 抛错的语义一致。 */
async function assertResponseOk(response: ProviderResponse, fallback: string) {
    await assertProviderOk(response, (text) => {
        let data: unknown = text;
        try {
            data = JSON.parse(text);
        } catch {
            // 纯文本错误页，交给 readApiErrorMessage 截断
        }
        return readApiErrorMessage(data) || readStatusError(response.status, fallback);
    });
}

function withSystemPrompt(config: AiConfig, prompt: string) {
    const systemPrompt = config.systemPrompt.trim();
    return systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt;
}

/** 完整厂商地址；本地代理前缀由 ProviderTransport 按出网方式加，这里不加。 */
function aiApiUrl(config: AiConfig, path: string) {
    return buildApiUrl(config.baseUrl, path, "direct");
}

function aiHeaders(config: AiConfig, contentType?: string) {
    return {
        Authorization: `Bearer ${config.apiKey}`,
        ...(contentType ? { "Content-Type": contentType } : {}),
    };
}

function geminiBaseUrl(config: Pick<AiConfig, "baseUrl">) {
    const normalizedBaseUrl = config.baseUrl.trim().replace(/\/+$/, "");
    const lowerBaseUrl = normalizedBaseUrl.toLowerCase();
    return lowerBaseUrl.endsWith("/v1") || lowerBaseUrl.endsWith("/v1beta") ? normalizedBaseUrl : `${normalizedBaseUrl}/v1beta`;
}

function geminiModelName(model: string) {
    return model.trim().replace(/^models\//, "");
}

function geminiApiUrl(config: Pick<AiConfig, "baseUrl" | "model">, action?: "generateContent" | "streamGenerateContent") {
    const baseUrl = geminiBaseUrl(config);
    if (!action) return `${baseUrl}/models`;
    return `${baseUrl}/models/${encodeURIComponent(geminiModelName(config.model))}:${action}`;
}

function geminiHeaders(config: Pick<AiConfig, "apiKey">) {
    return {
        "x-goog-api-key": config.apiKey,
        "Content-Type": "application/json",
    };
}

function withSystemMessage<T extends ResponseInputMessage>(config: AiConfig, messages: T[]): ResponseInputMessage[] {
    const systemPrompt = config.systemPrompt.trim();
    return systemPrompt ? [{ role: "system" as const, content: systemPrompt }, ...messages] : messages;
}

function toResponseInput(messages: ResponseInputMessage[]): ResponseInputItem[] {
    return messages.flatMap((message): ResponseInputItem[] => {
        if ("type" in message) return [message];
        if (message.role === "tool") return [{ type: "function_call_output", call_id: message.tool_call_id, output: message.content }];
        return [{ role: message.role, content: toResponseContent(message.content || "") }];
    });
}

function toResponseContent(content: ResponseMessageContent): string | ResponseInputContent[] {
    if (!Array.isArray(content)) return String(content || "");
    return content.map((item) => (item.type === "text" ? { type: "input_text" as const, text: item.text } : { type: "input_image" as const, image_url: item.image_url.url }));
}

function toResponseTool(tool: ResponseFunctionTool): ResponseApiToolDefinition {
    return {
        type: "function",
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters,
        strict: tool.function.strict,
    };
}

function parseToolResponse(payload: ResponseApiPayload): ToolResponseResult {
    const output = payload.output || [];
    const content =
        payload.output_text ||
        output
            .flatMap((item) => (item.type === "message" ? item.content || [] : []))
            .map((item) => item.text || "")
            .join("");
    const toolCalls = output
        .filter((item): item is Extract<ResponseApiOutputItem, { type?: "function_call" }> => item.type === "function_call")
        .map((item) => ({
            id: item.call_id || item.id || "",
            type: "function" as const,
            function: { name: item.name || "", arguments: item.arguments || "{}" },
        }))
        .filter((item) => item.id && item.function.name);
    return { content, toolCalls };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function responseErrorMessage(value: unknown) {
    if (!isRecord(value)) return "";
    const error = isRecord(value.error) ? value.error : undefined;
    const response = isRecord(value.response) ? value.response : undefined;
    const responseError = response && isRecord(response.error) ? response.error : undefined;
    return stringValue(value.msg) || stringValue(error?.message) || stringValue(responseError?.message);
}

function stringValue(value: unknown) {
    return typeof value === "string" ? value : "";
}

function validateResponsePayload(payload: ResponseApiPayload) {
    if (typeof payload.code === "number" && payload.code !== 0) throw new Error(payload.msg || apiText("requestFailed"));
    if (payload.error?.message) throw new Error(payload.error.message);
}

function validateGeminiPayload(payload: GeminiPayload) {
    if (payload.error?.message) throw new Error(payload.error.message);
    if (payload.promptFeedback?.blockReason) throw new Error(apiText("geminiRejected", { reason: payload.promptFeedback.blockReason }));
}

async function readFetchError(response: Response, fallback: string) {
    const text = await response.text();
    if (!text) return readStatusError(response.status, fallback);
    try {
        return responseErrorMessage(JSON.parse(text)) || readStatusError(response.status, fallback);
    } catch {
        return text.slice(0, 300) || readStatusError(response.status, fallback);
    }
}

function consumeResponseStreamBlock(block: string, state: ResponseStreamState, onDelta?: (text: string) => void) {
    const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n")
        .trim();
    if (!data || data === "[DONE]") return;
    const event = JSON.parse(data) as Record<string, unknown>;
    const type = stringValue(event.type);
    const errorMessage = responseErrorMessage(event);
    if (errorMessage) state.error = errorMessage;
    if (type === "response.output_text.delta" && typeof event.delta === "string") {
        state.text += event.delta;
        onDelta?.(state.text);
    }
    if (type === "response.output_text.done" && !state.text && typeof event.text === "string") {
        state.text = event.text;
        onDelta?.(state.text);
    }
    if (type === "response.completed" && isRecord(event.response)) {
        state.payload = event.response as ResponseApiPayload;
    } else if (Array.isArray(event.output)) {
        state.payload = event as ResponseApiPayload;
    }
}

function consumeResponseStreamText(state: ResponseStreamState, text: string, onDelta?: (text: string) => void, flush = false) {
    state.buffer += text;
    for (;;) {
        const match = state.buffer.match(/\r?\n\r?\n/);
        if (!match) break;
        const index = match.index ?? 0;
        consumeResponseStreamBlock(state.buffer.slice(0, index), state, onDelta);
        state.buffer = state.buffer.slice(index + match[0].length);
    }
    if (flush && state.buffer.trim()) {
        consumeResponseStreamBlock(state.buffer, state, onDelta);
        state.buffer = "";
    }
}

async function requestStreamingResponse(config: AiConfig, body: Record<string, unknown>, onDelta?: (text: string) => void, options?: RequestOptions): Promise<ToolResponseResult> {
    const response = await createProviderTransport(config.proxyMode).stream({
        method: "POST",
        url: aiApiUrl(config, "/responses"),
        headers: { ...aiHeaders(config, "application/json"), Accept: "text/event-stream" },
        body: JSON.stringify({ ...body, stream: true }),
        signal: options?.signal,
    });
    if (!response.ok) throw new Error(await readFetchError(response, apiText("requestFailed")));
    if (!response.body) {
        const payload = (await response.json()) as ResponseApiPayload;
        validateResponsePayload(payload);
        return parseToolResponse(payload);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const state: ResponseStreamState = { buffer: "", text: "" };
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        consumeResponseStreamText(state, decoder.decode(value, { stream: true }), onDelta);
        if (state.error) throw new Error(state.error);
    }
    consumeResponseStreamText(state, decoder.decode(), onDelta, true);
    if (state.error) throw new Error(state.error);
    if (!state.payload) return { content: state.text, toolCalls: [] };
    validateResponsePayload(state.payload);
    const result = parseToolResponse(state.payload);
    return { ...result, content: state.text || result.content };
}

function toGeminiBody(config: AiConfig, messages: ResponseInputMessage[], extra?: Record<string, unknown>) {
    const systemText = [
        config.systemPrompt.trim(),
        ...messages.flatMap((message) => (!("type" in message) && message.role === "system" ? [geminiTextContent(message.content)] : [])),
    ]
        .filter(Boolean)
        .join("\n\n");
    const contents = toGeminiContents(messages.filter((message) => ("type" in message ? true : message.role !== "system")));
    return {
        contents,
        ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
        ...extra,
    };
}

function toGeminiContents(messages: ResponseInputMessage[]): GeminiContent[] {
    const callNameById = new Map<string, string>();
    return messages.flatMap((message): GeminiContent[] => {
        if ("type" in message) {
            callNameById.set(message.call_id, message.name);
            return [{ role: "model", parts: [{ functionCall: { id: message.call_id, name: message.name, args: jsonObject(message.arguments) }, ...(message.thoughtSignature ? { thoughtSignature: message.thoughtSignature } : {}) }] }];
        }
        if (message.role === "tool") {
            const name = callNameById.get(message.tool_call_id) || "tool_result";
            return [{ role: "user", parts: [{ functionResponse: { id: message.tool_call_id, name, response: { result: jsonValue(message.content) } } }] }];
        }
        return [{ role: message.role === "assistant" ? "model" : "user", parts: toGeminiParts(message.content) }];
    });
}

function toGeminiParts(content: ResponseMessageContent): GeminiPart[] {
    if (!Array.isArray(content)) return [{ text: String(content || "") }];
    return content.map((item) => (item.type === "text" ? { text: item.text } : toGeminiImagePart(item.image_url.url)));
}

function toGeminiImagePart(url: string): GeminiPart {
    const match = url.match(/^data:([^;,]+);base64,(.+)$/);
    if (match) return { inlineData: { mimeType: match[1], data: match[2] } };
    return { fileData: { fileUri: url, mimeType: "image/png" } };
}

function geminiTextContent(content: ResponseMessageContent) {
    if (!Array.isArray(content)) return String(content || "");
    return content.map((item) => (item.type === "text" ? item.text : item.image_url.url)).join("\n");
}

function jsonObject(value: string): Record<string, unknown> {
    const parsed = jsonValue(value);
    return isRecord(parsed) ? parsed : {};
}

function jsonValue(value: string): unknown {
    try {
        return JSON.parse(value);
    } catch {
        return value;
    }
}

function toGeminiToolOptions(tools: ResponseFunctionTool[], toolChoice: ToolChoice) {
    if (!tools.length) return {};
    const functionDeclarations = tools.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: tool.function.parameters,
    }));
    const functionCallingConfig =
        typeof toolChoice === "object"
            ? { mode: "ANY", allowedFunctionNames: [toolChoice.name] }
            : { mode: toolChoice === "required" ? "ANY" : "AUTO" };
    return {
        tools: [{ functionDeclarations }],
        toolConfig: { functionCallingConfig },
    };
}

async function requestGeminiStreamingResponse(config: AiConfig, body: Record<string, unknown>, onDelta?: (text: string) => void, options?: RequestOptions): Promise<ToolResponseResult> {
    const response = await createProviderTransport(config.proxyMode).stream({
        method: "POST",
        url: `${geminiApiUrl(config, "streamGenerateContent")}?alt=sse`,
        headers: geminiHeaders(config),
        body: JSON.stringify(body),
        signal: options?.signal,
    });
    if (!response.ok) throw new Error(await readFetchError(response, apiText("requestFailed")));
    if (!response.body) {
        const payload = (await response.json()) as GeminiPayload;
        return parseGeminiToolResponse(payload);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const state: GeminiStreamState = { buffer: "", text: "", toolCalls: [] };
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        consumeGeminiStreamText(state, decoder.decode(value, { stream: true }), onDelta);
        if (state.error) throw new Error(state.error);
    }
    consumeGeminiStreamText(state, decoder.decode(), onDelta, true);
    if (state.error) throw new Error(state.error);
    return { content: state.text, toolCalls: state.toolCalls };
}

function consumeGeminiStreamText(state: GeminiStreamState, text: string, onDelta?: (text: string) => void, flush = false) {
    state.buffer += text;
    for (;;) {
        const match = state.buffer.match(/\r?\n\r?\n/);
        if (!match) break;
        const index = match.index ?? 0;
        consumeGeminiStreamBlock(state.buffer.slice(0, index), state, onDelta);
        state.buffer = state.buffer.slice(index + match[0].length);
    }
    if (flush && state.buffer.trim()) {
        consumeGeminiStreamBlock(state.buffer, state, onDelta);
        state.buffer = "";
    }
}

function consumeGeminiStreamBlock(block: string, state: GeminiStreamState, onDelta?: (text: string) => void) {
    const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n")
        .trim();
    if (!data || data === "[DONE]") return;
    const result = parseGeminiToolResponse(JSON.parse(data) as GeminiPayload);
    if (result.content) {
        state.text += result.content;
        onDelta?.(state.text);
    }
    state.toolCalls.push(...result.toolCalls);
}

function parseGeminiToolResponse(payload: GeminiPayload): ToolResponseResult {
    validateGeminiPayload(payload);
    const parts = payload.candidates?.flatMap((candidate) => candidate.content?.parts || []) || [];
    const content = parts.map((part) => part.text || "").join("");
    const toolCalls = parts
        .map((part) => part.functionCall)
        .filter((call): call is NonNullable<GeminiPart["functionCall"]> => Boolean(call?.name))
        .map((call) => {
            const part = parts.find((item) => item.functionCall === call);
            const thoughtSignature = part?.thoughtSignature || part?.thought_signature;
            return {
                id: call.id || nanoid(),
                type: "function" as const,
                function: { name: call.name || "", arguments: JSON.stringify(call.args || {}) },
                ...(thoughtSignature ? { thoughtSignature } : {}),
            };
        });
    return { content, toolCalls };
}

async function requestGeminiImages(config: AiConfig, prompt: string, references: ReferenceImage[], count: number, options?: RequestOptions) {
    const requests = Array.from({ length: count }, () => requestGeminiImagesOnce(config, prompt, references, options));
    return (await Promise.all(requests)).flat();
}

async function requestGeminiImagesOnce(config: AiConfig, prompt: string, references: ReferenceImage[], options?: RequestOptions) {
    const parts: GeminiPart[] = [{ text: prompt }];
    for (const image of references) {
        parts.push(toGeminiImagePart(await imageToDataUrl(image)));
    }
    const response = await createProviderTransport(config.proxyMode).request({
        method: "POST",
        url: geminiApiUrl(config, "generateContent"),
        headers: geminiHeaders(config),
        body: JSON.stringify({
            ...toGeminiBody(config, [{ role: "user", content: prompt }], { generationConfig: { responseModalities: ["TEXT", "IMAGE"], ...resolveGeminiImageConfig(config) } }),
            contents: [{ role: "user", parts }],
        }),
        timeoutMs: IMAGE_REQUEST_TIMEOUT_MS,
        signal: options?.signal,
    });
    await assertResponseOk(response, apiText("requestFailed"));
    return parseGeminiImagePayload((await response.json()) as GeminiPayload);
}

function parseGeminiImagePayload(payload: GeminiPayload) {
    validateGeminiPayload(payload);
    const images =
        payload.candidates
            ?.flatMap((candidate) => candidate.content?.parts || [])
            .map((part) => {
                const inlineData = part.inlineData || (part.inline_data ? { mimeType: part.inline_data.mimeType || part.inline_data.mime_type, data: part.inline_data.data } : undefined);
                if (inlineData?.data) return `data:${inlineData.mimeType || "image/png"};base64,${inlineData.data}`;
                return part.fileData?.fileUri || null;
            })
            .filter((value): value is string => Boolean(value))
            .map((dataUrl) => ({ id: nanoid(), dataUrl })) || [];
    if (!images.length) throw new Error(apiText("geminiNoImage"));
    return images;
}

/**
 * 任务层薄壳：所有调用点（project.tsx / use-plugin-host / image 页）自动落任务记录，
 * 失败走 domain 的 normalizeError + readTaskOutcome 三态；已收单但没图一律
 * provider_result_pending + upstreamRef → confirm，绝不退化成「原样重试」。
 */
export async function requestGeneration(config: AiConfig, prompt: string, options?: RequestOptions) {
    return runWithTask({
        params: imageTaskParams(config, prompt, [], { endpoint: taskEndpoint(config) }),
        submit: (hooks) => requestGenerationRaw(config, prompt, options, hooks),
        signal: options?.signal,
        resultIds: (items) => items.map((item) => item.id),
    });
}

/** 台账里记下这次提交走的端点族，重启后才能判断这张单按哪条协议查。 */
function taskEndpoint(config: AiConfig): "modelscope" | undefined {
    return isModelScopeEndpoint(resolveModelRequestConfig(config, config.model || config.imageModel).baseUrl) ? "modelscope" : undefined;
}

/**
 * 单图入口：画布节点、遮罩、角度、重试和工作台槽位都走它。
 *
 * 一次只要一张，所以强制 `count: "1"`——多张由 `runImageSlots` 逐张提交，
 * 不能让某个调用点顺手拿到 N 张再把多余的丢掉（那是白付的钱）。
 * 有参考图就进编辑链路，没有就进生成链路；两条链路内部仍过任务三态。
 */
export async function requestSingleImage(config: AiConfig, prompt: string, references: ReferenceImage[] = [], options?: RequestOptions) {
    const single = { ...config, count: "1" };
    const items = references.length
        ? await requestEdit(single, prompt, references, options)
        : await requestGeneration(single, prompt, options);
    const image = items[0];
    if (!image) throw new Error(apiText("noImageReturned"));
    return image;
}

/**
 * 端点说了算：baseUrl 是 ModelScope API-Inference 官方域名时，无论渠道的
 * 协议下拉框写的是 openai 还是别的，都走异步提交 + 查单（旧 INTX 真机第二次
 * 反馈：用户新建渠道时协议默认 OpenAI，请求落回同步分支，只拿到 task_id）。
 */
function isModelScopeRequest(requestConfig: AiConfig) {
    return isModelScopeEndpoint(requestConfig.baseUrl);
}

async function requestModelScopeImages(requestConfig: AiConfig, prompt: string, referenceCount: number, options: RequestOptions | undefined, hooks: SubmitHooks | undefined) {
    // 出网方式跟渠道走：渠道选「直连」就不套本地代理。
    const size = resolveRequestSize(requestConfig.size || "");
    const images = await generateModelScopeImages(createModelScopeTransport(requestConfig.proxyMode), {
        baseUrl: requestConfig.baseUrl, apiKey: requestConfig.apiKey, model: requestConfig.model, prompt: withSystemPrompt(requestConfig, prompt),
        ...(size ? { size } : {}), referenceCount, signal: options?.signal, onSubmitted: (taskId) => hooks?.onSubmitted(taskId),
    });
    return images.map((image) => ({ id: nanoid(), dataUrl: image.dataUrl }));
}

/**
 * 同步分支兜底：POST 已 2xx 并回了 task_id，这一单已经下了、钱已经算过了。
 * 如果是 ModelScope 端点就地查这一单取图；绝不重新 POST（那会再买一张）。
 */
async function recoverSubmittedModelScope(requestConfig: AiConfig, payload: unknown, options: RequestOptions | undefined, hooks: SubmitHooks | undefined) {
    const taskId = readUpstreamTaskId(payload);
    if (!taskId || !isModelScopeRequest(requestConfig)) throw pendingResultFrom(payload);
    await hooks?.onSubmitted(taskId);
    const images = await pollModelScopeTask(createModelScopeTransport(requestConfig.proxyMode), { baseUrl: requestConfig.baseUrl, apiKey: requestConfig.apiKey, signal: options?.signal }, taskId);
    return images.map((image) => ({ id: nanoid(), dataUrl: image.dataUrl }));
}

async function requestGenerationRaw(config: AiConfig, prompt: string, options?: RequestOptions, hooks?: SubmitHooks) {
    const selectedModel = config.model || config.imageModel, directContract = modelWorkflowOf(config, selectedModel), workflow = comfyWorkflowRequest(config), requestConfig = resolveModelRequestConfig(config, selectedModel);
    if (directContract?.direct && directContract.promptGraph) return (await executeDirectComfyImageWorkflow({ baseUrl: requestConfig.baseUrl, apiKey: requestConfig.apiKey, proxyMode: requestConfig.proxyMode, contract: directContract, workflowId: selectedModel, autoCleanup: config.comfyAutoCleanup, prompt: withSystemPrompt(requestConfig, prompt), values: config.workflowValues?.[selectedModel], signal: options?.signal, onProgress: options?.onProgress, onSubmitted: (id) => hooks?.onSubmitted(id) })).map((dataUrl) => ({ id: nanoid(), dataUrl }));
    if (isModelScopeRequest(requestConfig)) {
        return requestModelScopeImages(requestConfig, prompt, 0, options, hooks);
    }
    const n = Math.max(1, Math.min(15, Math.floor(Math.abs(Number(config.count)) || 1)));
    const script = resolveModelScript(config, config.model || config.imageModel);
    // 参数发不发由能力合同决定，和设置面板读的是同一份事实。
    const capabilities = resolveImageCapabilities({ apiFormat: requestConfig.apiFormat, baseUrl: requestConfig.baseUrl, hasScript: Boolean(script) });
    if (script) {
        const quality = capabilities.quality === "supported" ? normalizeQuality(config.quality) : undefined;
        const requestSize = capabilities.size === "supported" ? resolveRequestSize(config.size) : undefined;
        const background = capabilities.background === "supported" ? normalizeBackground(config.background) : undefined;
        try {
            const result = await runModelPlugin({
                capability: "image",
                script,
                config: requestConfig,
                prompt: withSystemPrompt(requestConfig, prompt),
                images: [],
                params: { size: requestSize, resolution: inferMediaScale(config.size), quality, count: n, ...(background ? { background } : {}) },
                signal: options?.signal,
            });
            return normalizePluginImages(result).map((dataUrl) => ({ id: nanoid(), dataUrl }));
        } catch (error) {
            throw new Error(readRequestError(error, apiText("requestFailed")));
        }
    }
    if (requestConfig.protocolId) return normalizePluginImages(await executeProtocolImages(resolveActiveProtocolManifest(requestConfig.protocolId)!, requestConfig, withSystemPrompt(requestConfig, prompt), [], { size: resolveRequestSize(config.size), ratio: config.size, count: n }, options?.signal)).map((dataUrl) => ({ id: nanoid(), dataUrl }));
    if (requestConfig.apiFormat === "gemini") { try { return await requestGeminiImages(requestConfig, prompt, [], n, options); } catch (error) { throw new Error(readRequestError(error, apiText("requestFailed"))); } }
    const quality = capabilities.quality === "supported" ? normalizeQuality(config.quality) : undefined;
    const requestSize = capabilities.size === "supported" ? resolveRequestSize(config.size) : undefined;
    const background = capabilities.background === "supported" ? normalizeBackground(config.background) : undefined;
    try {
        const response = await createProviderTransport(requestConfig.proxyMode).request({
            method: "POST",
            url: aiApiUrl(requestConfig, "/images/generations"),
            headers: aiHeaders(requestConfig, "application/json"),
            body: JSON.stringify({
                model: requestConfig.model,
                prompt: withSystemPrompt(requestConfig, prompt),
                n: workflow ? 1 : n,
                ...(workflow || {
                    ...(quality ? { quality } : {}),
                    ...(requestSize ? { size: requestSize } : {}),
                    ...(background ? { background } : {}),
                }),
                // gpt-image models reject response_format; they always return b64.
                ...(/gpt-image/.test(requestConfig.model) ? {} : { response_format: "b64_json" }),
                output_format: IMAGE_OUTPUT_FORMAT,
            }),
            timeoutMs: IMAGE_REQUEST_TIMEOUT_MS,
            signal: options?.signal,
        });
        await assertResponseOk(response, apiText("requestFailed"));
        const payload = (await response.json()) as ImageApiResponse;
        // HTTP 2xx 但没有任何图：上游已经收单、可能已计费。ModelScope 端点就地
        // 查这一单取图；其他厂商留任务号判 confirm，绝不落回「空结果 → 原样重试」。
        if (classifyImagePayload(payload) === "pending") {
            return await recoverSubmittedModelScope(requestConfig, payload, options, hooks);
        }
        const images = await parseImagePayload(payload);
        return images;
    } catch (error) {
        if (error instanceof ProviderResultPendingError || error instanceof TaskPersistenceError) throw error;
        const status = error instanceof ProviderHttpError ? error.status : undefined;
        const message = readRequestError(error, apiText("requestFailed"));
        // 保留状态码线索，domain 的 normalizeError 才能识别 401/429/451/5xx
        throw new Error(status ? `HTTP ${status}: ${message}` : message);
    }
}

/** 图片编辑同样过任务层；参考图只落 id/name，不落 dataUrl。 */
export async function requestEdit(config: AiConfig, prompt: string, references: ReferenceImage[], options?: RequestOptions) {
    return runWithTask({
        params: imageTaskParams(config, prompt, references, { isEdit: true, endpoint: taskEndpoint(config) }),
        submit: (hooks) => requestEditRaw(config, prompt, references, options, hooks),
        signal: options?.signal,
        resultIds: (items) => items.map((item) => item.id),
    });
}

async function requestEditRaw(config: AiConfig, prompt: string, references: ReferenceImage[], options?: RequestOptions, hooks?: SubmitHooks) {
    const selectedModel = config.model || config.imageModel, directContract = modelWorkflowOf(config, selectedModel), requestConfig = resolveModelRequestConfig(config, selectedModel);
    if (directContract?.direct && directContract.promptGraph) return (await executeDirectComfyImageWorkflow({ baseUrl: requestConfig.baseUrl, apiKey: requestConfig.apiKey, proxyMode: requestConfig.proxyMode, contract: directContract, workflowId: selectedModel, autoCleanup: config.comfyAutoCleanup, prompt: withSystemPrompt(requestConfig, buildImageReferencePromptText(prompt, references)), referenceFiles: await Promise.all(references.map(async (image) => dataUrlToFile({ ...image, dataUrl: await imageToDataUrl(image) }))), values: config.workflowValues?.[selectedModel], signal: options?.signal, onProgress: options?.onProgress, onSubmitted: (id) => hooks?.onSubmitted(id) })).map((dataUrl) => ({ id: nanoid(), dataUrl }));
    if (isModelScopeRequest(requestConfig)) {
        // 协议未声明参考图字段：带参考图会在提交前明确拒绝（invalid_params），不会误扣费
        return requestModelScopeImages(requestConfig, buildImageReferencePromptText(prompt, references), references.length, options, hooks);
    }
    const n = Math.max(1, Math.min(15, Math.floor(Math.abs(Number(config.count)) || 1)));
    const requestPrompt = buildImageReferencePromptText(prompt, references);
    const script = resolveModelScript(config, config.model || config.imageModel);
    const capabilities = resolveImageCapabilities({ apiFormat: requestConfig.apiFormat, baseUrl: requestConfig.baseUrl, hasScript: Boolean(script) });
    if (script) {
        const quality = capabilities.quality === "supported" ? normalizeQuality(config.quality) : undefined;
        const requestSize = capabilities.size === "supported" ? resolveRequestSize(config.size) : undefined;
        const background = capabilities.background === "supported" ? normalizeBackground(config.background) : undefined;
        const refs = await Promise.all(references.map((image) => imageToDataUrl(image)));
        try {
            const result = await runModelPlugin({
                capability: "image",
                script,
                config: requestConfig,
                prompt: withSystemPrompt(requestConfig, requestPrompt),
                images: refs,
                params: { size: requestSize, resolution: inferMediaScale(config.size), quality, count: n, ...(background ? { background } : {}) },
                signal: options?.signal,
            });
            return normalizePluginImages(result).map((dataUrl) => ({ id: nanoid(), dataUrl }));
        } catch (error) {
            throw new Error(readRequestError(error, apiText("requestFailed")));
        }
    }
    if (requestConfig.protocolId) return normalizePluginImages(await executeProtocolImages(resolveActiveProtocolManifest(requestConfig.protocolId)!, requestConfig, withSystemPrompt(requestConfig, requestPrompt), await Promise.all(references.map((image) => imageToDataUrl(image))), { size: resolveRequestSize(config.size), ratio: config.size, count: n }, options?.signal)).map((dataUrl) => ({ id: nanoid(), dataUrl }));
    if (requestConfig.apiFormat === "gemini") { try { return await requestGeminiImages(requestConfig, requestPrompt, references, n, options); } catch (error) { throw new Error(readRequestError(error, apiText("requestFailed"))); } }

    const quality = capabilities.quality === "supported" ? normalizeQuality(config.quality) : undefined;
    const requestSize = capabilities.size === "supported" ? resolveRequestSize(config.size) : undefined;
    const background = capabilities.background === "supported" ? normalizeBackground(config.background) : undefined;
    const files = await Promise.all(references.map(async (image) => dataUrlToFile({ ...image, dataUrl: await imageToDataUrl(image) })));
    const formData = imageEditFormData(config, {
        model: requestConfig.model, prompt: withSystemPrompt(requestConfig, requestPrompt), n,
        response_format: /gpt-image/.test(requestConfig.model) ? undefined : "b64_json",
        output_format: IMAGE_OUTPUT_FORMAT, quality, size: requestSize || undefined, background,
    }, files);

    try {
        const response = await createProviderTransport(requestConfig.proxyMode).request({
            method: "POST",
            url: aiApiUrl(requestConfig, "/images/edits"),
            headers: aiHeaders(requestConfig),
            body: formData,
            timeoutMs: IMAGE_REQUEST_TIMEOUT_MS,
            signal: options?.signal,
        });
        await assertResponseOk(response, apiText("requestFailed"));
        const payload = (await response.json()) as ImageApiResponse;
        // HTTP 2xx 但没有任何图：上游已经收单、可能已计费。ModelScope 端点就地
        // 查这一单取图；其他厂商留任务号判 confirm，绝不落回「空结果 → 原样重试」。
        if (classifyImagePayload(payload) === "pending") {
            return await recoverSubmittedModelScope(requestConfig, payload, options, hooks);
        }
        const images = await parseImagePayload(payload);
        return images;
    } catch (error) {
        if (error instanceof ProviderResultPendingError || error instanceof TaskPersistenceError) throw error;
        const status = error instanceof ProviderHttpError ? error.status : undefined;
        const message = readRequestError(error, apiText("requestFailed"));
        // 保留状态码线索，domain 的 normalizeError 才能识别 401/429/451/5xx
        throw new Error(status ? `HTTP ${status}: ${message}` : message);
    }
}

export async function requestImageQuestion(config: AiConfig, messages: AiTextMessage[], onDelta: (text: string) => void, options?: RequestOptions) {
    const requestConfig = resolveModelRequestConfig(config, config.model || config.textModel);
    const script = resolveModelScript(config, config.model || config.textModel);
    if (script) {
        try {
            const answer = await runModelPlugin<string>({
                capability: "text",
                script,
                config: requestConfig,
                messages: withSystemMessage(requestConfig, messages),
                signal: options?.signal,
                onDelta,
            });
            const text = String(answer ?? "").trim() || apiText("noContent");
            if (text === apiText("noContent")) onDelta(text);
            return text;
        } catch (error) {
            throw new Error(readRequestError(error, apiText("requestFailed")));
        }
    }
    if (requestConfig.protocolId) { const answer = (await executeProtocolText(resolveActiveProtocolManifest(requestConfig.protocolId)!, requestConfig, normalizeProtocolMessages(withSystemMessage(requestConfig, messages)), onDelta, options?.signal)) || apiText("noContent"); if (answer === apiText("noContent")) onDelta(answer); return answer; }
    try {
        if (requestConfig.apiFormat === "gemini") {
            const answer = (await requestGeminiStreamingResponse(requestConfig, toGeminiBody(requestConfig, messages), onDelta, options)).content || apiText("noContent");
            if (answer === apiText("noContent")) onDelta(answer);
            return answer;
        }
        const answer = (await requestStreamingResponse(requestConfig, {
            model: requestConfig.model,
            input: toResponseInput(withSystemMessage(requestConfig, messages)),
            ...(requestConfig.reasoningEffort === "auto" ? {} : { reasoning: { effort: requestConfig.reasoningEffort } }),
        }, onDelta, options)).content || apiText("noContent");
        if (answer === apiText("noContent")) onDelta(answer);
        return answer;
    } catch (error) {
        throw new Error(readRequestError(error, apiText("requestFailed")));
    }
}

export async function fetchImageModels(config: Pick<AiConfig, "baseUrl" | "apiKey" | "apiFormat" | "proxyMode">) {
    const transport = createProviderTransport(config.proxyMode);
    try {
        if (config.apiFormat === "gemini") {
            const geminiConfig = { ...defaultGeminiConfig, ...config };
            // 读模型列表是幂等的 GET，失败可按传输层的规则重试。
            const response = await transport.request({ method: "GET", url: geminiApiUrl(geminiConfig), headers: geminiHeaders(geminiConfig) });
            await assertResponseOk(response, apiText("modelReadFailed"));
            const payload = (await response.json()) as GeminiPayload;
            validateGeminiPayload(payload);
            return (payload.models || [])
                .map((model) => model.name?.replace(/^models\//, ""))
                .filter((id): id is string => Boolean(id))
                .sort((a, b) => a.localeCompare(b));
        }
        const response = await transport.request({
            method: "GET",
            url: buildApiUrl(config.baseUrl, "/models", "direct"),
            headers: {
                Authorization: `Bearer ${config.apiKey}`,
            },
        });
        await assertResponseOk(response, apiText("modelReadFailed"));
        const payload = (await response.json()) as { data?: Array<{ id?: string }> };
        return (payload.data || [])
            .map((model) => model.id)
            .filter((id): id is string => Boolean(id))
            .sort((a, b) => a.localeCompare(b));
    } catch (error) {
        throw new Error(readRequestError(error, apiText("modelReadFailed")));
    }
}

export async function fetchChannelModels(channel: ModelChannel) {
    return channel.protocolId ? fetchProtocolModels(resolveActiveProtocolManifest(channel.protocolId)!, channel) : fetchImageModels({ baseUrl: channel.baseUrl, apiKey: channel.apiKey, apiFormat: channel.apiFormat, proxyMode: channel.proxyMode });
}

const defaultGeminiConfig: Pick<AiConfig, "baseUrl" | "apiKey" | "apiFormat" | "model" | "systemPrompt"> = {
    baseUrl: "https://generativelanguage.googleapis.com",
    apiKey: "",
    apiFormat: "gemini",
    model: "",
    systemPrompt: "",
};
