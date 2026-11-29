import {
    blobToDataUrl,
    DEFAULT_COMFYUI_BASE_URL,
    fetchComfyViewBlob,
    pollDirectComfyHistory,
    submitDirectComfyPrompt,
    uploadComfyImage,
} from "@/services/api/comfyui-direct";
import { LOCAL_COMFY_CHANNEL_ID, modelWorkflowOf, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";
type ProxyMode = NonNullable<AiConfig["channels"][number]["proxyMode"]>;
import { imageToDataUrl } from "@/services/image-storage";

export type ComfyUpscaleTarget = "native" | "2k" | "4k";
export type SuperResolveFidelity = "faithful" | "balanced" | "detailed";
export type SuperResolveEngine = "comfy-native" | "ai-redraw";

export type SuperResolvePayload =
    | {
          engine: "comfy-native";
          comfyModel: string;
          target: ComfyUpscaleTarget;
      }
    | {
          engine: "ai-redraw";
          aiModel: string;
          fidelity: SuperResolveFidelity;
      };

const TARGET_LONG_EDGE: Record<Exclude<ComfyUpscaleTarget, "native">, number> = {
    "2k": 2048,
    "4k": 3840,
};

/**
 * Check whether a configured image model supports reference-image input.
 * Local ComfyUI workflows without an `image` media field are pure T2I and must not run img2img tools.
 */
export function supportsReferenceImageModel(config: AiConfig, modelValue: string): boolean {
    if (!modelValue) return false;
    const workflow = modelWorkflowOf(config, modelValue);
    if (!workflow) return true;
    return workflow.fields.some((field) => field.media === "image");
}

/**
 * Resolve the local ComfyUI connection parameters from the current AI config.
 */
export function resolveLocalComfyConnection(config: AiConfig): { baseUrl: string; apiKey?: string; proxyMode: ProxyMode } {
    const channel = config.channels?.find((ch) => ch.id === LOCAL_COMFY_CHANNEL_ID) ?? resolveModelChannel(config, config.model);
    const rawUrl = (channel?.baseUrl || config.comfyBaseUrl || DEFAULT_COMFYUI_BASE_URL).trim();
    return {
        baseUrl: rawUrl || DEFAULT_COMFYUI_BASE_URL,
        apiKey: channel?.apiKey || config.comfyApiKey,
        proxyMode: channel?.proxyMode ?? "direct",
    };
}

/**
 * Extract installed upscale model filenames from ComfyUI `/object_info` (`UpscaleModelLoader`).
 * Supports both classic `[["model.pth", ...]]` and ComfyUI v3 `["COMBO", { options: [...] }]` formats.
 */
export function extractComfyUpscaleModels(objectInfo: Record<string, unknown> | undefined): string[] {
    if (!objectInfo) return [];
    const loader = objectInfo.UpscaleModelLoader as { input?: { required?: Record<string, unknown> } } | undefined;
    const spec = loader?.input?.required?.model_name;
    if (!Array.isArray(spec) || spec.length === 0) return [];
    if (Array.isArray(spec[0])) {
        return spec[0].filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    }
    if (spec[0] === "COMBO" && spec[1] && typeof spec[1] === "object") {
        const options = (spec[1] as { options?: unknown }).options;
        if (Array.isArray(options)) {
            return options.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
        }
    }
    return [];
}

function roundEven(value: number): number {
    return Math.max(64, Math.round(value / 2) * 2);
}

/**
 * Build a minimal native ComfyUI API graph using built-in nodes only:
 * LoadImage -> UpscaleModelLoader -> ImageUpscaleWithModel -> (optional ImageScale) -> SaveImage.
 */
export function buildComfyUpscaleGraph(params: {
    imageName: string;
    modelName: string;
    target?: ComfyUpscaleTarget;
    sourceWidth?: number;
    sourceHeight?: number;
}): { prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>; outputNodeId: string } {
    const prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }> = {
        "1": {
            class_type: "LoadImage",
            inputs: { image: params.imageName },
        },
        "2": {
            class_type: "UpscaleModelLoader",
            inputs: { model_name: params.modelName },
        },
        "3": {
            class_type: "ImageUpscaleWithModel",
            inputs: {
                upscale_model: ["2", 0],
                image: ["1", 0],
            },
        },
    };

    let finalImageRef: [string, number] = ["3", 0];
    const target = params.target ?? "native";
    if (target !== "native" && params.sourceWidth && params.sourceHeight && params.sourceWidth > 0 && params.sourceHeight > 0) {
        const longEdge = TARGET_LONG_EDGE[target];
        const scale = longEdge / Math.max(params.sourceWidth, params.sourceHeight);
        const width = roundEven(params.sourceWidth * scale);
        const height = roundEven(params.sourceHeight * scale);
        prompt["4"] = {
            class_type: "ImageScale",
            inputs: {
                image: ["3", 0],
                upscale_method: "lanczos",
                width,
                height,
                crop: "disabled",
            },
        };
        finalImageRef = ["4", 0];
    }

    prompt["5"] = {
        class_type: "SaveImage",
        inputs: {
            filename_prefix: "intx_upscale",
            images: finalImageRef,
        },
    };

    return { prompt, outputNodeId: "5" };
}

async function imageSrcToFile(src: string, filename = "source.png"): Promise<File> {
    const dataUrl = src.startsWith("data:") ? src : await imageToDataUrl({ url: src });
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(dataUrl);
    if (!match) throw new Error("无法解析待超分的原图数据");
    const mime = match[1] || "image/png";
    const binary = match[2] ? atob(match[3]) : decodeURIComponent(match[3]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], filename, { type: mime });
}

export async function executeDirectComfyUpscale(params: {
    baseUrl: string;
    apiKey?: string;
    proxyMode?: ProxyMode;
    sourceUrl: string;
    modelName: string;
    target: ComfyUpscaleTarget;
    sourceWidth?: number;
    sourceHeight?: number;
    signal?: AbortSignal;
}): Promise<{ dataUrl: string }> {
    const reqOpts = { apiKey: params.apiKey, proxyMode: params.proxyMode ?? "direct", signal: params.signal };
    const file = await imageSrcToFile(params.sourceUrl, "intx_upscale_input.png");
    const uploadedName = await uploadComfyImage(params.baseUrl, file, reqOpts);
    const { prompt, outputNodeId } = buildComfyUpscaleGraph({
        imageName: uploadedName,
        modelName: params.modelName,
        target: params.target,
        sourceWidth: params.sourceWidth,
        sourceHeight: params.sourceHeight,
    });
    const clientId = `intx-upscale-${Date.now().toString(36)}`;
    const { promptId } = await submitDirectComfyPrompt(params.baseUrl, prompt, clientId, reqOpts);
    const deadline = Date.now() + 5 * 60 * 1000;
    let finalOutputs: Awaited<ReturnType<typeof pollDirectComfyHistory>>["outputs"] = [];
    while (Date.now() < deadline) {
        if (params.signal?.aborted) {
            throw new DOMException("Aborted", "AbortError");
        }
        const poll = await pollDirectComfyHistory(params.baseUrl, promptId, [outputNodeId], reqOpts);
        if (poll.status === "failed") {
            throw new Error(poll.error || "ComfyUI 超分执行失败");
        }
        if (poll.status === "completed") {
            finalOutputs = poll.outputs;
            break;
        }
        await new Promise((resolve) => setTimeout(resolve, 900));
    }
    if (!finalOutputs.length) {
        throw new Error("ComfyUI 超分未返回输出图片或执行超时");
    }
    const blob = await fetchComfyViewBlob(params.baseUrl, finalOutputs[0], reqOpts);
    const dataUrl = await blobToDataUrl(blob);
    return { dataUrl };
}
