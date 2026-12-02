import type { ComfyFieldBinding, ComfyPromptGraph, ComfyWorkflowContract, ComfyWorkflowField, WorkflowValue } from "@/types/comfy-workflow";
import { collectSystemPromptNodeIds, inspectComfyWorkflow, isLikelySystemPromptNode, parseNodeParamKey } from "./workflow-inspector";

export type ComfyCompileInput = {
    prompt?: string;
    negative?: string;
    width?: number;
    height?: number;
    /** 按顺序上传到 ComfyUI `input/` 后的服务端文件名列表。 */
    uploadedImages?: string[];
    /** 画布节点设置面板里用户调整的参数（workflowValues[model]）。 */
    values?: Record<string, WorkflowValue>;
    /** 可注入随机数生成器，便于单测确定性校验。 */
    randomSeed?: () => number;
    /** 仅当工作流显式将某参考图槽位标为必填时拦截；其余未填槽位在编译期自动断开停用。 */
    requireBoundImages?: boolean;
};

const PURE_IMAGE_PREPROCESSOR_RE = /^(ImageScale|ImageResize|ImageCrop|ImagePad|VAEEncode$|GetImageSize|ImageInvert|ImageBlur|ImageBatch|ImageStitch|ResizeImage)/i;
const CONDITIONING_PASSTHROUGH_RE = /^(ReferenceLatent|ControlNetApply|ApplyControlNet)/i;

function isNodeLinkValue(value: unknown): value is [string | number, number] {
    return Array.isArray(value) && value.length >= 2 && (typeof value[0] === "string" || typeof value[0] === "number") && typeof value[1] === "number";
}

function isNodeReferencedInGraph(graph: ComfyPromptGraph, targetNodeId: string): boolean {
    for (const [id, node] of Object.entries(graph)) {
        if (id === targetNodeId) continue;
        for (const value of Object.values(node.inputs || {})) {
            if (isNodeLinkValue(value) && String(value[0]) === targetNodeId) {
                return true;
            }
        }
    }
    return false;
}

/** 停用未填参考图的 LoadImage 节点：移除其节点及下游引用，并级联清理纯图片预处理节点或旁路条件透传节点。 */
function pruneUnusedLoadImageNode(graph: ComfyPromptGraph, loadImageNodeId: string): void {
    if (!graph[loadImageNodeId]) return;
    delete graph[loadImageNodeId];
    const queue: string[] = [loadImageNodeId];

    while (queue.length > 0) {
        const removedId = queue.shift()!;
        for (const [otherId, otherNode] of Object.entries(graph)) {
            if (!otherNode?.inputs) continue;
            const removedKeys: string[] = [];
            for (const [k, v] of Object.entries(otherNode.inputs)) {
                if (isNodeLinkValue(v) && String(v[0]) === removedId) {
                    delete otherNode.inputs[k];
                    removedKeys.push(k);
                }
            }
            if (!removedKeys.length) continue;

            // 条件透传节点（如 ReferenceLatent）失去参考图后，将其上游 conditioning 旁路接回下游，避免断链
            if (CONDITIONING_PASSTHROUGH_RE.test(otherNode.class_type) && isNodeLinkValue(otherNode.inputs.conditioning)) {
                const upstreamCond = otherNode.inputs.conditioning;
                for (const downstream of Object.values(graph)) {
                    if (!downstream?.inputs) continue;
                    for (const [dk, dv] of Object.entries(downstream.inputs)) {
                        if (isNodeLinkValue(dv) && String(dv[0]) === otherId) {
                            downstream.inputs[dk] = upstreamCond;
                        }
                    }
                }
                delete graph[otherId];
                continue;
            }

            // 纯图片/潜空间预处理节点失去主输入后一并停用并级联断开
            if (PURE_IMAGE_PREPROCESSOR_RE.test(otherNode.class_type) && removedKeys.some((k) => /^(image|image1|pixels|input|img)$/i.test(k))) {
                delete graph[otherId];
                queue.push(otherId);
            }
        }
    }
}

function defaultRandomSeed() {
    return Math.floor(Math.random() * 900719925474099) + 1;
}

function requiresReferenceImage(graph: ComfyPromptGraph, binding: ComfyFieldBinding, field: ComfyWorkflowField | undefined) {
    return binding.enabled !== false && field?.media === "image" && field.required === true
        && Boolean(graph[binding.nodeId]) && isNodeReferencedInGraph(graph, binding.nodeId);
}

/** 参数面板与提交入口按工作流实际必填的参考图绑定判断（未标必填的槽位允许留空并在编译期停用）。 */
export function isWorkflowImageFieldRequired(
    contract: ComfyWorkflowContract | undefined,
    fieldKey: string,
): boolean {
    if (!contract) return false;
    const field = contract.fields.find((f) => f.key === fieldKey);
    if (!field || field.media !== "image") return false;
    const graph = contract.promptGraph;
    if (!contract.direct || !graph) return field.required === true;
    return contract.bindings?.some((binding) => binding.key === fieldKey && requiresReferenceImage(graph, binding, field)) ?? false;
}

/** 返回直连工作流中尚未提供的必填参考图槽位。 */
export function missingWorkflowImageSlots(
    contract: ComfyWorkflowContract | undefined,
    providedImageCount: number,
): string[] {
    if (!contract?.direct || !contract.promptGraph) return [];
    const graph = contract.promptGraph;
    const fieldByKey = new Map(contract.fields.map((f) => [f.key, f]));
    const missing: string[] = [];
    for (const binding of contract.bindings || []) {
        const field = fieldByKey.get(binding.key);
        if (!field || !requiresReferenceImage(graph, binding, field)) continue;
        const idx = field.imageIndex ?? 0;
        if (idx >= providedImageCount) {
            missing.push(binding.label || field.label || `参考图 #${idx + 1}`);
        }
    }
    return missing;
}

/** 把画布输入注入 ComfyUI 可直接提交的工作流图。 */
export function compileComfyPromptGraph(
    contract: ComfyWorkflowContract,
    input: ComfyCompileInput,
): ComfyPromptGraph {
    if (!contract.promptGraph) {
        throw new Error("ComfyUI direct workflow contract is missing promptGraph");
    }
    const graph: ComfyPromptGraph = {};
    for (const [nodeId, node] of Object.entries(contract.promptGraph)) {
        graph[nodeId] = {
            class_type: node.class_type,
            inputs: { ...node.inputs },
            ...(node._meta ? { _meta: { ...node._meta } } : {}),
        };
    }

    const fieldByKey = new Map(contract.fields.map((field) => [field.key, field]));
    const bindings = contract.bindings || [];
    const values = input.values || {};
    const uploadedImages = input.uploadedImages || [];
    const seedFn = input.randomSeed || defaultRandomSeed;
    const systemPromptNodeIds = collectSystemPromptNodeIds(contract.promptGraph);

    let seedInjected = false;
    let promptInjected = false;
    const handledValueKeys = new Set<string>();
    const promptWrittenSlots = new Set<string>();

    for (const binding of bindings) {
        if (binding.enabled === false) continue;
        const targetNode = graph[binding.nodeId];
        if (!targetNode) continue;
        const field = fieldByKey.get(binding.key);

        if (binding.key === "prompt" && typeof input.prompt === "string" && input.prompt.trim().length > 0) {
            const origVal = contract.promptGraph[binding.nodeId]?.inputs?.[binding.inputKey];
            // 若存量绑定指向了连线数组或系统提示词节点，跳过并交给下方自愈重新定位真实 user_prompt 节点
            if (typeof origVal === "string" && !isLikelySystemPromptNode(contract.promptGraph, binding.nodeId, systemPromptNodeIds)) {
                targetNode.inputs[binding.inputKey] = input.prompt;
                promptInjected = true;
                promptWrittenSlots.add(`${binding.nodeId}::${binding.inputKey}`);
            }
            continue;
        }
        if (binding.key === "negative" && typeof input.negative === "string") {
            if (!isLikelySystemPromptNode(contract.promptGraph, binding.nodeId, systemPromptNodeIds)) {
                targetNode.inputs[binding.inputKey] = input.negative;
            }
            continue;
        }
        if (field?.media === "image") {
            const idx = field.imageIndex ?? 0;
            const filename = uploadedImages[idx];
            if (filename) {
                targetNode.inputs[binding.inputKey] = filename;
            } else if (requiresReferenceImage(contract.promptGraph, binding, field)) {
                const slotLabel = binding.label || field.label || `参考图 #${idx + 1}`;
                throw new Error(`invalid_params: 工作流「${slotLabel}」需要输入参考图，请先连接或上传参考图后再生成`);
            } else if (input.requireBoundImages === true) {
                // 可选参考图未填时停用该 LoadImage 节点并断开下游引用，既不强迫填满，也不泄露模板残留文件名
                pruneUnusedLoadImageNode(graph, binding.nodeId);
            }
            continue;
        }

        const override = values[binding.key];
        if (override !== undefined && override !== "") {
            if (binding.key === "negative" && isLikelySystemPromptNode(contract.promptGraph, binding.nodeId, systemPromptNodeIds)) {
                continue;
            }
            handledValueKeys.add(binding.key);
            if (binding.key === "seed" || /seed/i.test(binding.inputKey)) {
                const numeric = Number(override);
                targetNode.inputs[binding.inputKey] = Number.isFinite(numeric) && numeric > 0 ? numeric : seedFn();
                seedInjected = true;
            } else {
                targetNode.inputs[binding.inputKey] = override;
            }
            continue;
        }

        if (binding.key === "width" && typeof input.width === "number" && input.width > 0) {
            targetNode.inputs[binding.inputKey] = input.width;
        } else if (binding.key === "height" && typeof input.height === "number" && input.height > 0) {
            targetNode.inputs[binding.inputKey] = input.height;
        } else if (binding.key === "seed") {
            // 未指定固定种子时自动随机，避免连点生成反复出完全一样的图
            targetNode.inputs[binding.inputKey] = seedFn();
            seedInjected = true;
        }
    }

    // 存量工作流自愈：若旧版导入保存的 bindings 缺少 prompt 绑定或绑到了错误/系统节点，运行时自动用最新识别器定位真实提示词节点
    if (typeof input.prompt === "string" && input.prompt.trim().length > 0) {
        const reinspected = inspectComfyWorkflow(contract.promptGraph);
        const recovered = reinspected.contract.bindings?.find((b) => b.key === "prompt" && b.enabled !== false);
        const savedPromptBinding = bindings.find((b) => b.key === "prompt" && b.enabled !== false);
        const shouldHeal =
            !promptInjected ||
            (recovered &&
                savedPromptBinding &&
                (recovered.nodeId !== savedPromptBinding.nodeId || recovered.inputKey !== savedPromptBinding.inputKey) &&
                Boolean(graph[recovered.nodeId]));
        if (shouldHeal && recovered && graph[recovered.nodeId]) {
            graph[recovered.nodeId].inputs[recovered.inputKey] = input.prompt;
            promptWrittenSlots.add(`${recovered.nodeId}::${recovered.inputKey}`);
        }
    }

    // 通用节点参数直写：支持在画布「全部节点」中修改任意未置顶参数，即改即生效
    for (const [key, override] of Object.entries(values)) {
        if (handledValueKeys.has(key) || override === undefined || override === "") continue;
        const parsed = parseNodeParamKey(key);
        if (!parsed || promptWrittenSlots.has(`${parsed.nodeId}::${parsed.inputKey}`)) continue;
        const targetNode = graph[parsed.nodeId];
        if (!targetNode || !(parsed.inputKey in targetNode.inputs)) continue;
        if (/seed/i.test(parsed.inputKey)) {
            const numeric = Number(override);
            targetNode.inputs[parsed.inputKey] = Number.isFinite(numeric) && numeric > 0 ? numeric : seedFn();
            seedInjected = true;
        } else {
            targetNode.inputs[parsed.inputKey] = override;
        }
    }

    // 兜底：若工作流里有未绑定到 seed 字段的 KSampler，也在未显式固定种子时刷新随机种子
    if (!seedInjected) {
        for (const node of Object.values(graph)) {
            if (typeof node.inputs.seed === "number") node.inputs.seed = seedFn();
            else if (typeof node.inputs.noise_seed === "number") node.inputs.noise_seed = seedFn();
        }
    }

    return graph;
}
