
import i18n from "@/i18n";
import { readLocalBlob } from "@/lib/media-blob";
import { audioMimeType, normalizeAudioFormatValue, normalizeAudioSpeedValue, normalizeAudioVoiceValue } from "@/lib/audio-generation";
import { uploadMediaFile, type UploadedFile } from "@/services/file-storage";
import { buildApiUrl, modelWorkflowOf, resolveModelRequestConfig, resolveModelScript, type AiConfig, type ChannelProxyMode } from "@/stores/use-config-store";
import { executeDirectComfyAudioWorkflow } from "./comfyui-direct";
import { runModelPlugin } from "./model-plugin";
import { executeProtocolAudio, resolveActiveProtocolManifest } from "./protocol-executor";
import { readApiErrorMessage } from "./provider-errors";
import { createProviderTransport, ProviderTransportError } from "./provider-transport";

type RequestOptions = { signal?: AbortSignal };
const apiText = (key: string, options?: Record<string, unknown>) => i18n.t(`apiErrors.${key}`, options);

/** 完整厂商地址；本地代理前缀由 ProviderTransport 按出网方式加，这里不加。 */
function aiApiUrl(config: AiConfig, path: string) {
    return buildApiUrl(config.baseUrl, path, "direct");
}

function aiHeaders(config: AiConfig) {
    return {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
    };
}

export async function requestAudioGeneration(config: AiConfig, prompt: string, options?: RequestOptions): Promise<Blob> {
    const selectedModel = config.model || config.audioModel;
    const requestConfig = resolveModelRequestConfig(config, selectedModel);
    const directContract = modelWorkflowOf(config, selectedModel);
    if (directContract?.direct && directContract.promptGraph) {
        return executeDirectComfyAudioWorkflow({ baseUrl: requestConfig.baseUrl, apiKey: requestConfig.apiKey, proxyMode: requestConfig.proxyMode, contract: directContract, workflowId: selectedModel, autoCleanup: config.comfyAutoCleanup, prompt, values: config.workflowValues?.[selectedModel], signal: options?.signal });
    }
    const model = requestConfig.model.trim();
    const format = normalizeAudioFormatValue(config.audioFormat);
    const script = resolveModelScript(config, config.model || config.audioModel);
    if (script) {
        if (!model) throw new Error(apiText("audioModelRequired"));
        if (!requestConfig.baseUrl.trim()) throw new Error(apiText("baseUrlRequired"));
        if (!requestConfig.apiKey.trim()) throw new Error(apiText("apiKeyRequired"));
        try {
            const result = await runModelPlugin({
                capability: "audio",
                script,
                config: requestConfig,
                prompt,
                params: { voice: normalizeAudioVoiceValue(config.audioVoice), format, speed: normalizeAudioSpeedValue(config.audioSpeed), instructions: config.audioInstructions.trim() },
                signal: options?.signal,
            });
            return await audioPluginBlob(result, format, requestConfig.proxyMode);
        } catch (error) {
            throw new Error(readRequestError(error, apiText("audioGenerationFailed")));
        }
    }
    const protocol = resolveActiveProtocolManifest(requestConfig.protocolId);
    if (protocol) {
        if (!model) throw new Error(apiText("audioModelRequired"));
        if (!requestConfig.baseUrl.trim()) throw new Error(apiText("baseUrlRequired"));
        if (!requestConfig.apiKey.trim()) throw new Error(apiText("apiKeyRequired"));
        try {
            return await executeProtocolAudio(protocol, requestConfig, prompt, { voice: normalizeAudioVoiceValue(config.audioVoice), speed: normalizeAudioSpeedValue(config.audioSpeed), instructions: config.audioInstructions.trim() }, format, options?.signal);
        } catch (error) {
            throw new Error(readRequestError(error, apiText("audioGenerationFailed")));
        }
    }
    assertAudioConfig(requestConfig, model);
    const instructions = config.audioInstructions.trim();

    try {
        const blob = await createProviderTransport(requestConfig.proxyMode).blob({
            method: "POST",
            url: aiApiUrl(requestConfig, "/audio/speech"),
            headers: aiHeaders(requestConfig),
            body: JSON.stringify({
                model,
                input: prompt,
                voice: normalizeAudioVoiceValue(config.audioVoice),
                response_format: format,
                speed: Number(normalizeAudioSpeedValue(config.audioSpeed)),
                ...(instructions ? { instructions } : {}),
            }),
            signal: options?.signal,
        });
        await assertAudioBlob(blob);
        return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
    } catch (error) {
        throw new Error(readRequestError(error, apiText("audioGenerationFailed")));
    }
}

async function audioPluginBlob(result: unknown, format: string, proxyMode: ChannelProxyMode): Promise<Blob> {
    if (result instanceof Blob) return result.type.startsWith("audio/") ? result : new Blob([result], { type: audioMimeType(format) });
    let source = "";
    if (typeof result === "string") source = result;
    else if (result && typeof result === "object") {
        const record = result as Record<string, unknown>;
        source = typeof record.b64_json === "string" ? record.b64_json : typeof record.data === "string" ? record.data : typeof record.url === "string" ? record.url : "";
    }
    if (!source) throw new Error(apiText("scriptNoAudio"));
    const url = source.startsWith("data:") || /^https?:/i.test(source) ? source : `data:${audioMimeType(format)};base64,${source}`;
    // data URL 不是网络请求，桌面端也不能丢给 Rust 侧，直接用浏览器 fetch。
    const blob = url.startsWith("data:") ? await readLocalBlob(url) : await createProviderTransport(proxyMode).blob({ method: "GET", url });
    return blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
}

export async function storeGeneratedAudio(blob: Blob, format = "mp3"): Promise<UploadedFile> {
    const audio = blob.type.startsWith("audio/") ? blob : new Blob([blob], { type: audioMimeType(format) });
    return uploadMediaFile(audio, "audio");
}

function assertAudioConfig(config: AiConfig, model: string) {
    if (!model) throw new Error(apiText("audioModelRequired"));
    if (!config.baseUrl.trim()) throw new Error(apiText("baseUrlRequired"));
    if (!config.apiKey.trim()) throw new Error(apiText("apiKeyRequired"));
    if (config.apiFormat === "gemini") throw new Error(apiText("geminiAudioUnsupported"));
}

async function assertAudioBlob(blob: Blob) {
    if (!blob.type.includes("json")) return;
    let payload: { code?: number; msg?: string; error?: { message?: string } };
    try {
        payload = JSON.parse(await blob.text()) as { code?: number; msg?: string; error?: { message?: string } };
    } catch {
        return;
    }
    if (typeof payload.code === "number" && payload.code !== 0) throw new Error(payload.msg || apiText("audioGenerationFailed"));
    if (payload.error?.message) throw new Error(payload.error.message);
}


function readRequestError(error: unknown, fallback: string) {
    if (error instanceof ProviderTransportError) {
        if (error.kind === "aborted") return apiText("requestCanceled");
        if (error.kind === "http") return readApiErrorMessage(error.message) || statusMessage(error.status, fallback);
        return apiText("requestFailed");
    }
    if (error instanceof DOMException && error.name === "AbortError") return apiText("requestCanceled");
    return error instanceof Error ? readApiErrorMessage(error.message) || error.message : fallback;
}

function statusMessage(status: number | undefined, fallback: string) {
    if (status === 401 || status === 403) return apiText("authenticationFailed");
    if (status === 429) return apiText("rateLimited");
    if (status === 404) return apiText("notFound");
    if (status === 502) return apiText("badGateway");
    if (status === 503) return apiText("serviceBusy");
    return status ? apiText("httpFailed", { status }) : fallback;
}
