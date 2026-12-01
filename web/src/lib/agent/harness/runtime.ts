import {
    requestNativeAgentTurn,
    type NativeAgentMessage,
    type NativeAgentToolCall,
    type NativeAgentTurnResult,
} from "@/services/api/agent-chat";
import type { AiConfig } from "@/stores/use-config-store";
import { buildNativeAgentSystemPrompt, compactNativeAgentMessages } from "./canvas-digest";
import { executeNativeCanvasTool, NATIVE_CANVAS_TOOLS, type CanvasBridge, type ToolExecutionOutcome } from "./canvas-tools";

export type NativeAgentToolTrace = {
    id: string;
    name: string;
    args: string;
    status: "running" | "done" | "error";
    summary: string;
};

export type NativeAgentRunResult = {
    finalText: string;
    mutated: boolean;
    steps: number;
    usage?: { input: number; cached: number; output: number };
    updatedHistory: NativeAgentMessage[];
    inlineGenerationRequestIds: string[];
};

const MAX_HARNESS_STEPS = 8;

export async function runNativeAgentTurn({
    config,
    modelValue,
    history,
    userMessage,
    bridge,
    contextScope = "canvas",
    signal,
    onTextDelta,
    onToolUpdate,
    requestTurn = requestNativeAgentTurn,
}: {
    config: AiConfig;
    modelValue: string;
    history: NativeAgentMessage[];
    userMessage: Extract<NativeAgentMessage, { role: "user" }>;
    bridge: CanvasBridge;
    contextScope?: "canvas" | "selection";
    signal?: AbortSignal;
    onTextDelta?: (fullText: string) => void;
    onToolUpdate?: (trace: NativeAgentToolTrace) => void;
    requestTurn?: typeof requestNativeAgentTurn;
}): Promise<NativeAgentRunResult> {
    const conversation: NativeAgentMessage[] = [...history, userMessage];
    let finalText = "";
    let mutated = false;
    let steps = 0;
    let latestUsage: NativeAgentTurnResult["usage"];
    let lastFailedSignature = "";
    let repeatedFailureCount = 0;
    const inlineGenerationRequestIds = new Set<string>();

    while (steps < MAX_HARNESS_STEPS) {
        if (signal?.aborted) break;
        steps += 1;

        const rawSnapshot = bridge.getSnapshot();
        const scopedSnapshot =
            rawSnapshot && contextScope === "selection" && rawSnapshot.selectedNodeIds.length > 0
                ? {
                      ...rawSnapshot,
                      nodes: rawSnapshot.nodes.filter((n) => rawSnapshot.selectedNodeIds.includes(n.id)),
                      connections: rawSnapshot.connections.filter(
                          (c) => rawSnapshot.selectedNodeIds.includes(c.fromNodeId) || rawSnapshot.selectedNodeIds.includes(c.toNodeId),
                      ),
                  }
                : rawSnapshot;
        const systemPrompt = buildNativeAgentSystemPrompt(scopedSnapshot);
        const turnMessages = compactNativeAgentMessages([{ role: "system", content: systemPrompt }, ...conversation]);

        let stepText = "";
        const turnResult = await requestTurn(config, modelValue, turnMessages, NATIVE_CANVAS_TOOLS, {
            signal,
            onDelta: (delta) => {
                stepText += delta;
                onTextDelta?.(finalText ? `${finalText}\n\n${stepText}` : stepText);
            },
        });

        if (turnResult.usage) latestUsage = turnResult.usage;
        const assistantText = (turnResult.content || stepText).trim();
        if (assistantText) {
            finalText = finalText ? `${finalText}\n\n${assistantText}` : assistantText;
            onTextDelta?.(finalText);
        }

        const toolCalls: NativeAgentToolCall[] = turnResult.toolCalls || [];
        conversation.push({
            role: "assistant",
            content: assistantText,
            ...(toolCalls.length ? { toolCalls } : {}),
        });

        if (!toolCalls.length) break;

        let circuitBroken = false;
        let awaitingConfirmation = false;
        for (const call of toolCalls) {
            if (signal?.aborted) break;
            onToolUpdate?.({
                id: call.id,
                name: call.name,
                args: call.arguments,
                status: "running",
                summary: `正在执行 ${call.name}…`,
            });

            const outcome: ToolExecutionOutcome = executeNativeCanvasTool(call.name, call.arguments, bridge);
            if (outcome.mutated) mutated = true;
            if (outcome.awaitingConfirmation) awaitingConfirmation = true;
            outcome.inlineGenerationRequestIds?.forEach((id) => inlineGenerationRequestIds.add(id));

            onToolUpdate?.({
                id: call.id,
                name: call.name,
                args: call.arguments,
                status: outcome.ok ? "done" : "error",
                summary: outcome.summary,
            });

            conversation.push({
                role: "tool",
                toolCallId: call.id,
                name: call.name,
                content: JSON.stringify(outcome.result),
            });

            // 重复错误熔断：同一工具+同参数连续失败 2 次立即中止循环，避免空转烧 Token
            if (!outcome.ok) {
                const sig = `${call.name}:${call.arguments}`;
                if (sig === lastFailedSignature) {
                    repeatedFailureCount += 1;
                    if (repeatedFailureCount >= 1) {
                        circuitBroken = true;
                        break;
                    }
                } else {
                    lastFailedSignature = sig;
                    repeatedFailureCount = 0;
                }
            } else {
                lastFailedSignature = "";
                repeatedFailureCount = 0;
            }
        }

        if (awaitingConfirmation) {
            const notice = inlineGenerationRequestIds.size
                ? "生成参数已准备好。请在对话卡片或画布弹窗确认，确认后才会提交。"
                : "生成参数已准备好。请在画布弹窗或已有的对话卡片确认，确认后才会提交。";
            finalText = notice;
            conversation.push({ role: "assistant", content: notice });
            onTextDelta?.(notice);
            break;
        }
        if (circuitBroken) {
            const notice = "工具连续执行失败，已自动触发熔断停止重试。";
            finalText = finalText ? `${finalText}\n\n${notice}` : notice;
            onTextDelta?.(finalText);
            break;
        }
    }

    return {
        finalText,
        mutated,
        steps,
        usage: latestUsage,
        updatedHistory: conversation,
        inlineGenerationRequestIds: [...inlineGenerationRequestIds],
    };
}
