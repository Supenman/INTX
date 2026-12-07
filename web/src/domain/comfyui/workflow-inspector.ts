import type { ComfyFieldBinding, ComfyPromptGraph, ComfyWorkflowContract, ComfyWorkflowField, WorkflowValue } from "@/types/comfy-workflow";

export type ComfyCapability = "image" | "video" | "audio";

export type ComfyInspectionResult = {
    capability: ComfyCapability;
    contract: ComfyWorkflowContract;
    requiredNodes: string[];
    missingNodes: string[];
    missingModels: Array<{ nodeId: string; inputKey: string; modelName: string }>;
};

export type ComfyObjectInfoInputSpec = {
    type?: "string" | "integer" | "number" | "boolean";
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
    multiline?: boolean;
    tooltip?: string;
};

export type ComfyGraphParamItem = {
    key: string;
    nodeId: string;
    inputKey: string;
    label: string;
    type: "string" | "integer" | "number" | "boolean";
    default: WorkflowValue;
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
    multiline?: boolean;
    tooltip?: string;
    pinned: boolean;
};

export type ComfyGraphParamGroup = {
    nodeId: string;
    title: string;
    classType: string;
    params: ComfyGraphParamItem[];
};

const NODE_PARAM_PREFIX = "node:";

export function makeNodeParamKey(nodeId: string, inputKey: string): string {
    return `${NODE_PARAM_PREFIX}${nodeId}:${inputKey}`;
}

export function parseNodeParamKey(key: string): { nodeId: string; inputKey: string } | null {
    if (!key.startsWith(NODE_PARAM_PREFIX)) return null;
    const rest = key.slice(NODE_PARAM_PREFIX.length);
    const sep = rest.lastIndexOf(":");
    if (sep <= 0 || sep === rest.length - 1) return null;
    return { nodeId: rest.slice(0, sep), inputKey: rest.slice(sep + 1) };
}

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
const PRIMITIVE_TEXT_CLASSES = new Set(["PrimitiveString", "PrimitiveStringMultiline", "StringLiteral", "StringConstant", "Text Multiline", "CR Text"]);
const TEXT_NODE_CLASSES = new Set(["CLIPTextEncode", "CLIPTextEncodeFlux", "CLIPTextEncodeSDXL", "T5TextEncode", ...PRIMITIVE_TEXT_CLASSES]);
const PURE_IMAGE_PREPROCESSOR_RE = /^(ImageScale|ImageResize|ImageCrop|ImagePad|VAEEncode$|GetImageSize|ImageInvert|ImageBlur|ImageBatch|ImageStitch|ResizeImage)/i;
const LOAD_IMAGE_CLASSES = new Set(["LoadImage", "LoadImageMask"]);
/** 空白/清零条件节点：其 conditioning 连线通常指向正向条件，绝不能反推为负面提示词。 */
const ZERO_CONDITIONING_CLASSES = new Set(["ConditioningZeroOut"]);
const PASSTHROUGH_LINK_KEYS = [
    "user_prompt",
    "prompt",
    "text",
    "string",
    "value",
    "on_true",
    "on_false",
    "conditioning",
    "cond",
    "positive",
    "anything",
    "input",
    "input_1",
    "input_2",
    "query",
    "text_a",
    "text_b",
    "clip_l",
    "t5xxl",
];
const IGNORED_PROMPT_LINK_KEYS = new Set(["model", "clip", "vae", "latent_image", "samples", "noise", "sigmas", "sampler", "image", "images", "mask", "system_prompt"]);
const RESOLUTION_LABELS: Record<string, string> = {
    aspect_ratio: "画幅比例",
    ratio: "画幅比例",
    megapixels: "像素量 (MP)",
    multiple: "倍数对齐",
    width: "宽度",
    height: "高度",
    resolution: "分辨率",
    custom_width: "自定义宽度",
    custom_height: "自定义高度",
};

function isNodeLink(value: unknown): value is [string, number] {
    return Array.isArray(value) && value.length >= 2 && (typeof value[0] === "string" || typeof value[0] === "number") && typeof value[1] === "number";
}

function linkedNodeId(value: unknown): string | null {
    if (!isNodeLink(value)) return null;
    return String(value[0]);
}

function isScalarWorkflowValue(value: unknown): value is WorkflowValue {
    return typeof value === "string" || (typeof value === "number" && Number.isFinite(value)) || typeof value === "boolean";
}

function inferValueType(value: WorkflowValue): "string" | "integer" | "number" | "boolean" {
    if (typeof value === "boolean") return "boolean";
    if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
    return "string";
}

export function extractObjectInfoSpec(
    objectInfo: Record<string, unknown> | undefined,
    classType: string,
    inputKey: string,
): ComfyObjectInfoInputSpec | undefined {
    if (!objectInfo) return undefined;
    const nodeDef = objectInfo[classType] as { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } } | undefined;
    const raw = nodeDef?.input?.required?.[inputKey] ?? nodeDef?.input?.optional?.[inputKey];
    if (!Array.isArray(raw) || raw.length === 0) return undefined;

    const first = raw[0];
    const meta = (raw[1] && typeof raw[1] === "object" && !Array.isArray(raw[1]) ? raw[1] : undefined) as Record<string, unknown> | undefined;
    const spec: ComfyObjectInfoInputSpec = {};

    if (Array.isArray(first)) {
        const list = first.filter((item): item is string => typeof item === "string" && item.length > 0);
        spec.options = list;
        spec.type = "string";
    } else if (typeof first === "string") {
        const upper = first.toUpperCase();
        if (upper === "INT") spec.type = "integer";
        else if (upper === "FLOAT") spec.type = "number";
        else if (upper === "BOOLEAN") spec.type = "boolean";
        else if (upper === "STRING") spec.type = "string";
        else if (upper === "COMBO") {
            spec.type = "string";
            if (Array.isArray(meta?.options)) {
                const list = meta.options.filter((item): item is string => typeof item === "string" && item.length > 0);
                spec.options = list;
            }
        }
    }

    if (meta) {
        if (typeof meta.min === "number" && Number.isFinite(meta.min)) spec.min = meta.min;
        if (typeof meta.max === "number" && Number.isFinite(meta.max)) spec.max = meta.max;
        if (typeof meta.step === "number" && Number.isFinite(meta.step) && meta.step > 0) spec.step = meta.step;
        if (meta.multiline === true) spec.multiline = true;
        if (typeof meta.tooltip === "string" && meta.tooltip.trim()) spec.tooltip = meta.tooltip.trim();
    }

    return Object.keys(spec).length > 0 ? spec : undefined;
}

function extractObjectInfoOptions(objectInfo: Record<string, unknown> | undefined, classType: string, inputKey: string): string[] | undefined {
    return extractObjectInfoSpec(objectInfo, classType, inputKey)?.options;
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

const SYSTEM_LINK_KEY_RE = /^(system_prompt|sys_prompt|system_message|system)$/i;
const USER_PROMPT_LINK_KEY_RE = /^(user_prompt|positive_prompt|main_prompt)$/i;
const SYSTEM_PROMPT_CONTENT_RE = /^\s*(you are an?\b|as an ai\b|你是一个|你是.{0,12}(?:助手|专家|系统))/i;

/** 识别被连入 system_prompt 端口或文本/标题明显为系统提示词的节点，避免被误绑为正/负提示词。 */
export function collectSystemPromptNodeIds(graph: ComfyPromptGraph): Set<string> {
    const ids = new Set<string>();
    for (const node of Object.values(graph)) {
        if (!node || typeof node.inputs !== "object" || !node.inputs) continue;
        for (const [k, v] of Object.entries(node.inputs)) {
            if (!SYSTEM_LINK_KEY_RE.test(k)) continue;
            const src = linkedNodeId(v);
            if (src) ids.add(src);
        }
    }
    return ids;
}

export function isLikelySystemPromptNode(
    graph: ComfyPromptGraph,
    nodeId: string,
    systemPromptNodeIds?: ReadonlySet<string>,
): boolean {
    const node = graph[nodeId];
    if (!node) return false;
    const sysSet = systemPromptNodeIds ?? collectSystemPromptNodeIds(graph);
    if (sysSet.has(nodeId)) return true;
    const title = node._meta?.title || "";
    if (/system|系统提示/i.test(title)) return true;
    const key = findTextInputKey(node.inputs || {});
    if (key && SYSTEM_PROMPT_CONTENT_RE.test(String(node.inputs[key] ?? ""))) return true;
    return false;
}

function isLoadImageStrictlyRequired(
    graph: ComfyPromptGraph,
    loadImageNodeId: string,
    objectInfo?: Record<string, unknown>,
): boolean {
    if (!objectInfo) return false;
    const queue: Array<{ id: string; hop: number }> = [{ id: loadImageNodeId, hop: 0 }];
    const visited = new Set<string>([loadImageNodeId]);
    while (queue.length > 0) {
        const { id, hop } = queue.shift()!;
        if (hop > 4) continue;
        for (const [downId, downNode] of Object.entries(graph)) {
            if (!downNode || typeof downNode.inputs !== "object" || !downNode.inputs) continue;
            const nodeDef = objectInfo[downNode.class_type] as { input?: { required?: Record<string, unknown>; optional?: Record<string, unknown> } } | undefined;
            for (const [k, v] of Object.entries(downNode.inputs)) {
                if (linkedNodeId(v) !== id) continue;
                if (nodeDef?.input?.optional && k in nodeDef.input.optional) continue;
                if (PURE_IMAGE_PREPROCESSOR_RE.test(downNode.class_type) && !visited.has(downId)) {
                    visited.add(downId);
                    queue.push({ id: downId, hop: hop + 1 });
                    continue;
                }
                if (nodeDef?.input?.required && k in nodeDef.input.required) {
                    return true;
                }
            }
        }
    }
    return false;
}

function compareNodeIds(a: string, b: string): number {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
}

/**
 * 扫描工作流图中的全部节点标量参数，并结合 `/object_info` 还原每个参数的真实原生元信息。
 * 供画布「全部节点」原生参数树与导入/编辑弹窗复用。
 */
export function extractComfyGraphParamGroups(
    graph: ComfyPromptGraph,
    contract?: Pick<ComfyWorkflowContract, "fields" | "bindings">,
    objectInfo?: Record<string, unknown>,
): ComfyGraphParamGroup[] {
    const fieldByKey = new Map((contract?.fields || []).map((f) => [f.key, f]));
    const bindingBySlot = new Map<string, ComfyFieldBinding>();
    for (const b of contract?.bindings || []) {
        bindingBySlot.set(`${b.nodeId}::${b.inputKey}`, b);
    }

    const groups: ComfyGraphParamGroup[] = [];
    const sortedEntries = Object.entries(graph).sort(([a], [b]) => compareNodeIds(a, b));

    for (const [nodeId, node] of sortedEntries) {
        if (!node || typeof node.inputs !== "object" || !node.inputs) continue;
        const params: ComfyGraphParamItem[] = [];

        for (const [inputKey, rawValue] of Object.entries(node.inputs)) {
            if (isNodeLink(rawValue) || !isScalarWorkflowValue(rawValue)) continue;

            const existingBinding = bindingBySlot.get(`${nodeId}::${inputKey}`);
            const existingField = existingBinding ? fieldByKey.get(existingBinding.key) : undefined;
            // 主提示词与参考图槽位由画布主输入框与连线接管，不重复暴露为普通节点参数
            if (existingField?.from === "prompt" || existingField?.media) continue;

            const spec = extractObjectInfoSpec(objectInfo, node.class_type, inputKey);
            const inferredType = spec?.type ?? (existingField?.type as ComfyGraphParamItem["type"] | undefined) ?? inferValueType(rawValue);
            const key = existingBinding?.key || makeNodeParamKey(nodeId, inputKey);
            const pinned = Boolean(existingField && existingBinding?.enabled !== false);
            const label = existingField?.label || existingBinding?.label || RESOLUTION_LABELS[inputKey] || inputKey;

            params.push({
                key,
                nodeId,
                inputKey,
                label,
                type: inferredType,
                default: rawValue,
                ...(spec?.options?.length ? { options: spec.options } : existingField?.options?.length ? { options: existingField.options } : {}),
                ...(spec?.min !== undefined ? { min: spec.min } : existingField?.min !== undefined ? { min: existingField.min } : {}),
                ...(spec?.max !== undefined ? { max: spec.max } : existingField?.max !== undefined ? { max: existingField.max } : {}),
                ...(spec?.step !== undefined ? { step: spec.step } : existingField?.step !== undefined ? { step: existingField.step } : {}),
                ...(spec?.multiline ? { multiline: true } : existingField?.multiline ? { multiline: true } : {}),
                ...(spec?.tooltip ? { tooltip: spec.tooltip } : existingField?.tooltip ? { tooltip: existingField.tooltip } : {}),
                pinned,
            });
        }

        if (params.length > 0) {
            groups.push({
                nodeId,
                title: node._meta?.title?.trim() || node.class_type,
                classType: node.class_type,
                params,
            });
        }
    }

    return groups;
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
    const fields: ComfyWorkflowField[] = [];
    const bindings: ComfyFieldBinding[] = [];
    const usedKeys = new Set<string>();
    const usedSlots = new Set<string>();
    const objectInfo = options?.objectInfo;

    const addField = (
        field: ComfyWorkflowField,
        nodeId: string,
        inputKey: string,
        label?: string,
    ) => {
        const slot = `${nodeId}::${inputKey}`;
        if (usedKeys.has(field.key) || usedSlots.has(slot)) return;
        usedKeys.add(field.key);
        usedSlots.add(slot);
        fields.push(label ? { ...field, label } : field);
        bindings.push({ key: field.key, nodeId, inputKey, label: label || field.label, enabled: true });
    };

    const entries = Object.entries(graph);

    // 1. 优先从 KSampler / SamplerCustomAdvanced(+Guider) 链路广度反推正/负提示词节点
    // 支持穿透子图、Switch(on_true/on_false)、LLM 润色节点(Co-Rewriter)、Reroute 与 PurgeVRAM 等中转节点
    let positiveId: string | null = null;
    let negativeId: string | null = null;
    for (const [, node] of entries) {
        if (!SAMPLER_CLASSES.has(node.class_type)) continue;
        if (!positiveId) positiveId = linkedNodeId(node.inputs.positive);
        if (!negativeId) negativeId = linkedNodeId(node.inputs.negative);
        const guiderId = linkedNodeId(node.inputs.guider);
        if (guiderId && graph[guiderId]) {
            const guiderInputs = graph[guiderId].inputs;
            if (!positiveId) positiveId = linkedNodeId(guiderInputs.positive) || linkedNodeId(guiderInputs.conditioning) || linkedNodeId(guiderInputs.cond1);
            if (!negativeId) negativeId = linkedNodeId(guiderInputs.negative) || linkedNodeId(guiderInputs.cond2);
        }
    }

    const systemPromptNodeIds = collectSystemPromptNodeIds(graph);
    const userPromptLinkedNodeIds = new Set<string>();
    for (const [, node] of entries) {
        for (const [k, v] of Object.entries(node.inputs || {})) {
            if (!USER_PROMPT_LINK_KEY_RE.test(k)) continue;
            const src = linkedNodeId(v);
            if (src && !systemPromptNodeIds.has(src)) userPromptLinkedNodeIds.add(src);
        }
    }

    const isNegativeTitle = (title: string) => /negative|反向|负面/i.test(title);
    const isExplicitUserPromptTitle = (title: string) =>
        /user[_\s-]*prompt|正面|正向|主提示词|提示词|\bprompt\b/i.test(title) && !isNegativeTitle(title) && !/system|系统提示/i.test(title);

    const resolvePromptTarget = (startId: string | null, allowNegativeTitle = false, maxHops = 20): { nodeId: string; inputKey: string; defaultText: string } | null => {
        if (!startId) return null;
        const queue: Array<{ id: string; hop: number }> = [{ id: startId, hop: 0 }];
        const visited = new Set<string>();
        let bestCandidate: { nodeId: string; inputKey: string; defaultText: string; score: number } | null = null;

        while (queue.length > 0) {
            const { id: currentId, hop } = queue.shift()!;
            if (hop > maxHops || visited.has(currentId)) continue;
            visited.add(currentId);
            const node = graph[currentId];
            if (!node) continue;
            if (ZERO_CONDITIONING_CLASSES.has(node.class_type)) continue;
            if (isLikelySystemPromptNode(graph, currentId, systemPromptNodeIds)) continue;

            const title = node._meta?.title || "";
            const key = findTextInputKey(node.inputs);
            if (key && (allowNegativeTitle || !isNegativeTitle(title))) {
                const defaultText = String(node.inputs[key] ?? "");
                let score = defaultText.trim().length > 0 ? 1 : 0;
                if (PRIMITIVE_TEXT_CLASSES.has(node.class_type)) score = Math.max(score, 2);
                if (!allowNegativeTitle && isExplicitUserPromptTitle(title)) score = Math.max(score, 3);
                if (allowNegativeTitle && isNegativeTitle(title)) score = Math.max(score, 3);
                if (!allowNegativeTitle && userPromptLinkedNodeIds.has(currentId)) score = 4;

                if (score === 4) return { nodeId: currentId, inputKey: key, defaultText };
                if (!bestCandidate || score > bestCandidate.score) {
                    bestCandidate = { nodeId: currentId, inputKey: key, defaultText, score };
                }
            }

            // 沿着已知提示词/开关透传键优先扩展，再补扫其余非模型/潜空间连线
            const nextIds: string[] = [];
            for (const linkKey of PASSTHROUGH_LINK_KEYS) {
                const targetId = linkedNodeId(node.inputs[linkKey]);
                if (targetId && !visited.has(targetId) && !systemPromptNodeIds.has(targetId)) nextIds.push(targetId);
            }
            for (const [k, v] of Object.entries(node.inputs)) {
                if (IGNORED_PROMPT_LINK_KEYS.has(k) || SYSTEM_LINK_KEY_RE.test(k) || PASSTHROUGH_LINK_KEYS.includes(k)) continue;
                const targetId = linkedNodeId(v);
                if (targetId && !visited.has(targetId) && !systemPromptNodeIds.has(targetId)) nextIds.push(targetId);
            }
            for (const nextId of nextIds) {
                queue.push({ id: nextId, hop: hop + 1 });
            }
        }
        return bestCandidate ? { nodeId: bestCandidate.nodeId, inputKey: bestCandidate.inputKey, defaultText: bestCandidate.defaultText } : null;
    };

    const posTarget = resolvePromptTarget(positiveId, false);
    const negTarget = resolvePromptTarget(negativeId, true);

    if (posTarget) {
        addField({ key: "prompt", from: "prompt", required: true, type: "string", default: posTarget.defaultText }, posTarget.nodeId, posTarget.inputKey, "提示词");
    }
    if (negTarget && negTarget.nodeId !== posTarget?.nodeId) {
        addField({ key: "negative", from: "negative", type: "string", default: negTarget.defaultText }, negTarget.nodeId, negTarget.inputKey, "负面提示词");
    }

    // 兜底：若没通过采样器连线找到提示词节点，优先匹配连入 user_prompt 端口或标题含 user_prompt/提示词 的节点，再按文本节点顺序拾取
    if (!usedKeys.has("prompt")) {
        for (const nodeId of userPromptLinkedNodeIds) {
            const node = graph[nodeId];
            if (!node || negTarget?.nodeId === nodeId || isLikelySystemPromptNode(graph, nodeId, systemPromptNodeIds)) continue;
            const key = findTextInputKey(node.inputs);
            if (!key) continue;
            addField({ key: "prompt", from: "prompt", required: true, type: "string", default: String(node.inputs[key] ?? "") }, nodeId, key, "提示词");
            break;
        }
    }
    if (!usedKeys.has("prompt")) {
        for (const [nodeId, node] of entries) {
            if (negTarget?.nodeId === nodeId || isLikelySystemPromptNode(graph, nodeId, systemPromptNodeIds)) continue;
            const title = node._meta?.title || "";
            if (!isExplicitUserPromptTitle(title)) continue;
            const key = findTextInputKey(node.inputs);
            if (!key) continue;
            addField({ key: "prompt", from: "prompt", required: true, type: "string", default: String(node.inputs[key] ?? "") }, nodeId, key, "提示词");
            break;
        }
    }
    if (!usedKeys.has("prompt")) {
        for (const [nodeId, node] of entries) {
            if (!TEXT_NODE_CLASSES.has(node.class_type)) continue;
            if (negTarget?.nodeId === nodeId || isLikelySystemPromptNode(graph, nodeId, systemPromptNodeIds)) continue;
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

    // 2. 参考图输入槽位（LoadImage）：仅当 objectInfo 确认下游端口为必填时才标 required，其余默认可选且未填时编译期自动停用
    let imageIndex = 0;
    for (const [nodeId, node] of entries) {
        if (!LOAD_IMAGE_CLASSES.has(node.class_type)) continue;
        if (typeof node.inputs.image !== "string") continue;
        const key = imageIndex === 0 ? "image" : `image_${imageIndex + 1}`;
        const label = node._meta?.title || (imageIndex === 0 ? "参考图" : `参考图 ${imageIndex + 1}`);
        const required = isLoadImageStrictlyRequired(graph, nodeId, objectInfo);
        addField({ key, from: key, media: "image", imageIndex, type: "string", ...(required ? { required: true } : {}), default: node.inputs.image }, nodeId, "image", label);
        imageIndex += 1;
    }

    // 3. 宽高 / 上游自定义分辨率选择器 / 视频时长
    const upstreamResolutionNodeIds = new Set<string>();
    for (const [nodeId, node] of entries) {
        if (!LATENT_CLASSES.has(node.class_type)) continue;
        if (typeof node.inputs.width === "number") {
            addField({ key: "width", from: "width", type: "integer", min: 256, max: 4096, default: node.inputs.width }, nodeId, "width", "宽度");
        } else {
            const up = linkedNodeId(node.inputs.width);
            if (up) upstreamResolutionNodeIds.add(up);
        }
        if (typeof node.inputs.height === "number") {
            addField({ key: "height", from: "height", type: "integer", min: 256, max: 4096, default: node.inputs.height }, nodeId, "height", "高度");
        } else {
            const up = linkedNodeId(node.inputs.height);
            if (up) upstreamResolutionNodeIds.add(up);
        }
        if (typeof node.inputs.length === "number") {
            addField({ key: "length", from: "length", type: "integer", min: 1, max: 241, default: node.inputs.length }, nodeId, "length", "帧数");
        }
    }

    for (const resNodeId of upstreamResolutionNodeIds) {
        const resNode = graph[resNodeId];
        if (!resNode || typeof resNode.inputs !== "object" || !resNode.inputs) continue;
        for (const [inputKey, val] of Object.entries(resNode.inputs)) {
            if (isNodeLink(val) || !isScalarWorkflowValue(val)) continue;
            const spec = extractObjectInfoSpec(objectInfo, resNode.class_type, inputKey);
            const paramKey = makeNodeParamKey(resNodeId, inputKey);
            addField(
                {
                    key: paramKey,
                    from: paramKey,
                    type: spec?.type ?? inferValueType(val),
                    default: val,
                    ...(spec?.options?.length ? { options: spec.options } : {}),
                    ...(spec?.min !== undefined ? { min: spec.min } : {}),
                    ...(spec?.max !== undefined ? { max: spec.max } : {}),
                    ...(spec?.step !== undefined ? { step: spec.step } : {}),
                    ...(spec?.tooltip ? { tooltip: spec.tooltip } : {}),
                },
                resNodeId,
                inputKey,
                RESOLUTION_LABELS[inputKey] || inputKey,
            );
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
        const modelInputKey = /^(?:(?:ckpt|checkpoint|unet|diffusion_model|lora|(?:audio_|video_)?vae|clip|control_net|text_encoder|model)_name(?:_?\d+)?|model_file)$/i;
        for (const [nodeId, node] of entries) {
            if (!(node.class_type in objectInfo)) continue;
            for (const inputKey of Object.keys(node.inputs).filter((key) => modelInputKey.test(key))) {
                const value = node.inputs[inputKey];
                if (typeof value !== "string" || !value.trim()) continue;
                const available = extractObjectInfoOptions(objectInfo, node.class_type, inputKey);
                if (available && !available.includes(value)) {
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
