import type { ComfyFieldBinding, ComfyPromptGraph, ComfyWorkflowContract, WorkflowValue } from "@/types/comfy-workflow";

export type ComfyCapability = "image" | "video" | "audio";

export type ComfyInspectionResult = {
    capability: ComfyCapability;
    contract: ComfyWorkflowContract;
    requiredNodes: string[];
    missingNodes: string[];
    missingModels: Array<{ nodeId: string; inputKey: string; modelName: string }>;
};

const VIDEO_OUTPUT_CLASSES = new Set(["VHS_VideoCombine", "SaveVideo", "SaveAnimatedWEBP", "SaveAnimatedPNG", "SaveWEBM"]);
const AUDIO_OUTPUT_CLASSES = new Set(["SaveAudio", "SaveAudioMP3", "SaveAudioFLAC", "SaveAudioOpus"]);
const IMAGE_OUTPUT_CLASSES = new Set(["SaveImage", "PreviewImage"]);
const SAMPLER_CLASSES = new Set(["KSampler", "KSamplerAdvanced", "SamplerCustom", "SamplerCustomAdvanced", "ClownsharKSampler_Beta"]);
const LATENT_CLASSES = new Set([
    "EmptyLatentImage",
    "EmptySD3LatentImage",
    "EmptyFlux2LatentImage",
    "EmptyHunyuanLatentVideo",
    "EmptyMochiLatentVideo",
    "EmptyLTXVLatentVideo",
    "EmptyWanLatentVideo",
    "ModelSamplingAuraFlow",
]);
const TEXT_NODE_CLASSES = new Set(["CLIPTextEncode", "CLIPTextEncodeFlux", "CLIPTextEncodeSDXL", "T5TextEncode", "PrimitiveString", "PrimitiveStringMultiline", "StringLiteral"]);
const LOAD_IMAGE_CLASSES = new Set(["LoadImage", "LoadImageMask"]);

function isNodeLink(value: unknown): value is [string, number] {
    return Array.isArray(value) && value.length >= 2 && (typeof value[0] === "string" || typeof value[0] === "number") && typeof value[1] === "number";
}

function linkedNodeId(value: unknown): string | null {
    if (!isNodeLink(value)) return null;
    return String(value[0]);
}

function extractObjectInfoOptions(objectInfo: Record<string, unknown> | undefined, classType: string, inputKey: string): string[] | undefined {
    if (!objectInfo) return undefined;
    const nodeDef = objectInfo[classType] as { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } } | undefined;
    const spec = nodeDef?.input?.required?.[inputKey] ?? nodeDef?.input?.optional?.[inputKey];
    if (Array.isArray(spec) && Array.isArray(spec[0]) && spec[0].every((item) => typeof item === "string")) {
        return spec[0] as string[];
    }
    return undefined;
}

function detectCapabilityAndOutputs(graph: ComfyPromptGraph): { capability: ComfyCapability; outputNodes: string[] } {
    const videoNodes: string[] = [];
    const audioNodes: string[] = [];
    const imageNodes: string[] = [];
    for (const [nodeId, node] of Object.entries(graph)) {
        if (VIDEO_OUTPUT_CLASSES.has(node.class_type)) videoNodes.push(nodeId);
        else if (AUDIO_OUTPUT_CLASSES.has(node.class_type)) audioNodes.push(nodeId);
        else if (IMAGE_OUTPUT_CLASSES.has(node.class_type)) imageNodes.push(nodeId);
    }
    if (videoNodes.length > 0) return { capability: "video", outputNodes: videoNodes };
    if (audioNodes.length > 0) return { capability: "audio", outputNodes: audioNodes };
    return { capability: "image", outputNodes: imageNodes };
}

function findTextInputKey(inputs: Record<string, unknown>): string | null {
    for (const candidate of ["text", "prompt", "clip_l", "t5xxl", "string", "value"]) {
        if (typeof inputs[candidate] === "string") return candidate;
    }
    return null;
}

/**
 * 扫描 ComfyUI API 工作流节点图，自动推导能力类型、参数契约、参考图槽位、
 * 以及相对 `objectInfo` 的缺失节点与缺失模型清单。
 */
export function inspectComfyWorkflow(
    graph: ComfyPromptGraph,
    options?: { objectInfo?: Record<string, unknown> },
): ComfyInspectionResult {
    const { capability, outputNodes } = detectCapabilityAndOutputs(graph);
    const fields: ComfyWorkflowContract["fields"] = [];
    const bindings: ComfyFieldBinding[] = [];
    const usedKeys = new Set<string>();
    const objectInfo = options?.objectInfo;

    const addField = (
        field: ComfyWorkflowContract["fields"][number],
        nodeId: string,
        inputKey: string,
        label?: string,
    ) => {
        if (usedKeys.has(field.key)) return;
        usedKeys.add(field.key);
        fields.push(label ? { ...field, label } : field);
        bindings.push({ key: field.key, nodeId, inputKey, label: label || field.label, enabled: true });
    };

    const entries = Object.entries(graph);

    // 1. 优先从 KSampler 链路反推正/负提示词节点
    let positiveId: string | null = null;
    let negativeId: string | null = null;
    for (const [, node] of entries) {
        if (!SAMPLER_CLASSES.has(node.class_type)) continue;
        if (!positiveId) positiveId = linkedNodeId(node.inputs.positive);
        if (!negativeId) negativeId = linkedNodeId(node.inputs.negative);
    }

    const resolvePromptTarget = (startId: string | null): { nodeId: string; inputKey: string; defaultText: string } | null => {
        if (!startId || !graph[startId]) return null;
        const node = graph[startId];
        const key = findTextInputKey(node.inputs);
        if (key) return { nodeId: startId, inputKey: key, defaultText: String(node.inputs[key] ?? "") };
        // 若 text 输入连到了上游 PrimitiveString 节点，追踪一层
        const upstream = linkedNodeId(node.inputs.text ?? node.inputs.conditioning);
        if (upstream && graph[upstream]) {
            const upKey = findTextInputKey(graph[upstream].inputs);
            if (upKey) return { nodeId: upstream, inputKey: upKey, defaultText: String(graph[upstream].inputs[upKey] ?? "") };
        }
        return null;
    };

    const posTarget = resolvePromptTarget(positiveId);
    const negTarget = resolvePromptTarget(negativeId);

    if (posTarget) {
        addField({ key: "prompt", from: "prompt", required: true, type: "string", default: posTarget.defaultText }, posTarget.nodeId, posTarget.inputKey, "提示词");
    }
    if (negTarget && negTarget.nodeId !== posTarget?.nodeId) {
        addField({ key: "negative", from: "negative", type: "string", default: negTarget.defaultText }, negTarget.nodeId, negTarget.inputKey, "负面提示词");
    }

    // 兜底：若没通过 KSampler 连线找到提示词节点，则按节点顺序拾取文本节点
    if (!usedKeys.has("prompt")) {
        for (const [nodeId, node] of entries) {
            if (!TEXT_NODE_CLASSES.has(node.class_type)) continue;
            const key = findTextInputKey(node.inputs);
            if (!key) continue;
            const title = (node._meta?.title || "").toLowerCase();
            if (title.includes("negative") || title.includes("反向") || title.includes("负面")) {
                if (!usedKeys.has("negative")) {
                    addField({ key: "negative", from: "negative", type: "string", default: String(node.inputs[key] ?? "") }, nodeId, key, "负面提示词");
                }
                continue;
            }
            if (!usedKeys.has("prompt")) {
                addField({ key: "prompt", from: "prompt", required: true, type: "string", default: String(node.inputs[key] ?? "") }, nodeId, key, "提示词");
            } else if (!usedKeys.has("negative")) {
                addField({ key: "negative", from: "negative", type: "string", default: String(node.inputs[key] ?? "") }, nodeId, key, "负面提示词");
            }
        }
    }

    // 2. 参考图输入槽位（LoadImage）
    let imageIndex = 0;
    for (const [nodeId, node] of entries) {
        if (!LOAD_IMAGE_CLASSES.has(node.class_type)) continue;
        if (typeof node.inputs.image !== "string") continue;
        const key = imageIndex === 0 ? "image" : `image_${imageIndex + 1}`;
        const label = node._meta?.title || (imageIndex === 0 ? "参考图" : `参考图 ${imageIndex + 1}`);
        addField({ key, from: key, media: "image", imageIndex, type: "string", default: node.inputs.image }, nodeId, "image", label);
        imageIndex += 1;
    }

    // 3. 宽高 / 视频时长
    for (const [nodeId, node] of entries) {
        if (!LATENT_CLASSES.has(node.class_type)) continue;
        if (typeof node.inputs.width === "number") {
            addField({ key: "width", from: "width", type: "integer", min: 256, max: 4096, default: node.inputs.width }, nodeId, "width", "宽度");
        }
        if (typeof node.inputs.height === "number") {
            addField({ key: "height", from: "height", type: "integer", min: 256, max: 4096, default: node.inputs.height }, nodeId, "height", "高度");
        }
        if (typeof node.inputs.length === "number") {
            addField({ key: "length", from: "length", type: "integer", min: 1, max: 241, default: node.inputs.length }, nodeId, "length", "帧数");
        }
    }

    // 4. 采样器参数（steps / cfg / seed / denoise / sampler / scheduler）
    for (const [nodeId, node] of entries) {
        if (!SAMPLER_CLASSES.has(node.class_type)) continue;
        if (typeof node.inputs.steps === "number") {
            addField({ key: "steps", from: "steps", type: "integer", min: 1, max: 150, default: node.inputs.steps }, nodeId, "steps", "步数");
        }
        if (typeof node.inputs.cfg === "number") {
            addField({ key: "cfg", from: "cfg", type: "number", min: 0, max: 30, default: node.inputs.cfg }, nodeId, "cfg", "引导系数");
        }
        if (typeof node.inputs.seed === "number") {
            addField({ key: "seed", from: "seed", type: "integer", default: node.inputs.seed }, nodeId, "seed", "种子");
        } else if (typeof node.inputs.noise_seed === "number") {
            addField({ key: "seed", from: "seed", type: "integer", default: node.inputs.noise_seed }, nodeId, "noise_seed", "种子");
        }
        if (typeof node.inputs.denoise === "number") {
            addField({ key: "denoise", from: "denoise", type: "number", min: 0, max: 1, default: node.inputs.denoise }, nodeId, "denoise", "降噪强度");
        }
        if (typeof node.inputs.sampler_name === "string") {
            const opts = extractObjectInfoOptions(objectInfo, node.class_type, "sampler_name");
            addField({ key: "sampler", from: "sampler", type: "string", default: node.inputs.sampler_name, ...(opts ? { options: opts } : {}) }, nodeId, "sampler_name", "采样器");
        }
        if (typeof node.inputs.scheduler === "string") {
            const opts = extractObjectInfoOptions(objectInfo, node.class_type, "scheduler");
            addField({ key: "scheduler", from: "scheduler", type: "string", default: node.inputs.scheduler, ...(opts ? { options: opts } : {}) }, nodeId, "scheduler", "调度器");
        }
    }

    // 5. 模型与 LoRA 槽位
    let loraCount = 0;
    for (const [nodeId, node] of entries) {
        if (node.class_type === "CheckpointLoaderSimple" && typeof node.inputs.ckpt_name === "string") {
            const opts = extractObjectInfoOptions(objectInfo, node.class_type, "ckpt_name");
            addField({ key: "checkpoint", from: "checkpoint", type: "string", default: node.inputs.ckpt_name, ...(opts ? { options: opts } : {}) }, nodeId, "ckpt_name", "基础模型");
        } else if (node.class_type === "UNETLoader" && typeof node.inputs.unet_name === "string") {
            const opts = extractObjectInfoOptions(objectInfo, node.class_type, "unet_name");
            addField({ key: "unet", from: "unet", type: "string", default: node.inputs.unet_name, ...(opts ? { options: opts } : {}) }, nodeId, "unet_name", "UNET 模型");
        } else if ((node.class_type === "LoraLoader" || node.class_type === "LoraLoaderModelOnly") && typeof node.inputs.lora_name === "string") {
            loraCount += 1;
            const suffix = loraCount === 1 ? "" : `_${loraCount}`;
            const opts = extractObjectInfoOptions(objectInfo, node.class_type, "lora_name");
            addField({ key: `lora${suffix}`, from: `lora${suffix}`, type: "string", default: node.inputs.lora_name, ...(opts ? { options: opts } : {}) }, nodeId, "lora_name", loraCount === 1 ? "LoRA 模型" : `LoRA ${loraCount}`);
            if (typeof node.inputs.strength_model === "number") {
                addField({ key: `lora_strength${suffix}`, from: `lora_strength${suffix}`, type: "number", min: -2, max: 2, default: node.inputs.strength_model as WorkflowValue }, nodeId, "strength_model", loraCount === 1 ? "LoRA 权重" : `LoRA ${loraCount} 权重`);
            }
        }
    }

    // 6. 依赖体检：检查缺失自定义节点与缺失模型文件
    const requiredNodes = Array.from(new Set(entries.map(([, node]) => node.class_type)));
    const missingNodes = objectInfo ? requiredNodes.filter((cls) => !(cls in objectInfo)) : [];
    const missingModels: Array<{ nodeId: string; inputKey: string; modelName: string }> = [];
    if (objectInfo) {
        const modelInputKeys = ["ckpt_name", "unet_name", "lora_name", "vae_name", "clip_name", "control_net_name"];
        for (const [nodeId, node] of entries) {
            if (!(node.class_type in objectInfo)) continue;
            for (const inputKey of modelInputKeys) {
                const value = node.inputs[inputKey];
                if (typeof value !== "string" || !value.trim()) continue;
                const available = extractObjectInfoOptions(objectInfo, node.class_type, inputKey);
                if (available && available.length > 0 && !available.includes(value)) {
                    missingModels.push({ nodeId, inputKey, modelName: value });
                }
            }
        }
    }

    return {
        capability,
        contract: {
            fields,
            outputNodes,
            direct: true,
            promptGraph: graph,
            bindings,
        },
        requiredNodes,
        missingNodes,
        missingModels,
    };
}
