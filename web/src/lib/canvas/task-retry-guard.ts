import { GenerationTaskError } from "@/services/generation";

/**
 * 任务结果已优先处理收单证据。画布只为可修正的参数和鉴权错误开放原节点生成。
 */
export function retryBlockedByError(error: unknown): boolean {
    const outcome = error instanceof GenerationTaskError ? error.outcome : null;
    return outcome?.regenerate === "confirm" && outcome.reason !== "input_rejected" && outcome.reason !== "config_required";
}
