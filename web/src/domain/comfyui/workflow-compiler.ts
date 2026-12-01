import type { ComfyPromptGraph, ComfyWorkflowContract, WorkflowValue } from "@/types/comfy-workflow";
import { inspectComfyWorkflow, parseNodeParamKey } from "./workflow-inspector";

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
    /** 当已接入下游的参考图槽位缺少实际参考图时报错，防止静默回退读取模板残留文件名。 */
    requireBoundImages?: boolean;
};

function isNodeReferencedInGraph(graph: ComfyPromptGraph, targetNodeId: string): boolean {
    for (const [id, node] of Object.entries(graph)) {
        if (id === targetNodeId) continue;
        for (const value of Object.values(node.inputs || {})) {
            if (Array.isArray(value) && value.length >= 2 && String(value[0]) === targetNodeId) {
                return true;
            }
        }
    }
    return false;
}

function defaultRandomSeed() {
    return Math.floor(Math.random() * 900719925474099) + 1;
}

/**
 * 将画布运行时输入（提示词、宽高、已上传参考图文件名、参数面板值）
 * 注入 ComfyUI API 工作流节点图，返回可直接发往 `POST /prompt` 的纯 JSON 图。
 */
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
            targetNode.inputs[binding.inputKey] = input.prompt;
            promptInjected = true;
            promptWrittenSlots.add(`${binding.nodeId}::${binding.inputKey}`);
            continue;
        }
        if (binding.key === "negative" && typeof input.negative === "string") {
            targetNode.inputs[binding.inputKey] = input.negative;
            continue;
        }
        if (field?.media === "image") {
            const idx = field.imageIndex ?? 0;
            const filename = uploadedImages[idx];
            if (filename) {
                targetNode.inputs[binding.inputKey] = filename;
            } else if ((input.requireBoundImages || field.required) && isNodeReferencedInGraph(graph, binding.nodeId)) {
                const slotLabel = binding.label || field.label || `参考图 #${idx + 1}`;
                throw new Error(`工作流「${slotLabel}」需要输入参考图，请先连接或上传参考图后再生成`);
            }
            continue;
        }

        const override = values[binding.key];
        if (override !== undefined && override !== "") {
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

    // 存量工作流自愈：若旧版导入保存的 bindings 缺少 prompt 绑定，运行时自动用最新识别器补绑，无需用户重新导入
    if (!promptInjected && typeof input.prompt === "string" && input.prompt.trim().length > 0) {
        const reinspected = inspectComfyWorkflow(contract.promptGraph);
        const recovered = reinspected.contract.bindings?.find((b) => b.key === "prompt" && b.enabled !== false);
        if (recovered && graph[recovered.nodeId]) {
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
