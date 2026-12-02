import { parseNodeParamKey } from "@/domain/comfyui/workflow-inspector";
import type { ComfyWorkflowContract, WorkflowValue } from "@/types/comfy-workflow";

export function fitNodeSize(width: number, height: number, maxWidth = 640, maxHeight = 640) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const scale = Math.min(1, maxWidth / w, maxHeight / h);
    return { width: w * scale, height: h * scale };
}

export function nodeSizeFromRatio(size: string, baseWidth: number, baseHeight: number) {
    const match = size?.match(/^(\d+)(?:x|:)(\d+)/);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    const ratio = width / Math.max(1, height);
    if (ratio < 0.25 || ratio > 4) return { width: baseWidth, height: baseHeight };
    return ratio >= baseWidth / baseHeight ? { width: baseWidth, height: baseWidth / ratio } : { width: baseHeight * ratio, height: baseHeight };
}

export function changedWorkflowAspectRatio(
    workflow: ComfyWorkflowContract,
    before: Record<string, WorkflowValue> = {},
    after: Record<string, WorkflowValue> = {},
): string | undefined {
    for (const key of new Set([...Object.keys(after), ...Object.keys(before)])) {
        if (Object.is(before[key], after[key])) continue;
        const binding = workflow.bindings?.find((item) => item.key === key && item.enabled !== false) ?? parseNodeParamKey(key);
        const inputKey = (binding?.inputKey ?? key).replace(/[\s_-]/g, "").toLowerCase();
        if (inputKey !== "aspectratio" && inputKey !== "ratio") continue;

        const graphValue = binding ? workflow.promptGraph?.[binding.nodeId]?.inputs[binding.inputKey] : undefined;
        const fallback = typeof graphValue === "string" ? graphValue : workflow.fields.find((field) => field.key === key)?.default;
        const value = after[key] === "" ? fallback : after[key] ?? fallback;
        const ratio = typeof value === "string" ? value.match(/(?:^|[^\d.])(\d+)\s*[:：x×]\s*(\d+)(?![\d.])/i) : null;
        if (ratio && Number(ratio[1]) > 0 && Number(ratio[2]) > 0) return `${ratio[1]}:${ratio[2]}`;
    }
}
