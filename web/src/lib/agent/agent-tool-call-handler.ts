import type { NavigateFunction } from "react-router-dom";

import i18n from "@/i18n";
import { isSiteTool, runSiteTool } from "@/lib/agent/agent-site-tools";
import type { CanvasAgentOp, CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { postState, postToolResult, resolveAgentMessageAssetUrl } from "@/services/api/canvas-agent";
import type { AgentCanvasContext } from "@/stores/use-agent-store";

export type AgentToolCallPayload = { requestId: string; name: string; input?: Record<string, unknown> };

type AttachmentNodeInput = {
    id?: string;
    attachmentId?: string;
    title?: string;
    name?: string;
    url?: string;
    dataUrl?: string;
    assetRef?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
};

function buildAttachmentOps(endpoint: string, token: string, rawNodes: unknown): CanvasAgentOp[] {
    if (!Array.isArray(rawNodes)) return [];
    const ops: CanvasAgentOp[] = [];
    rawNodes.forEach((item, index) => {
        if (!item || typeof item !== "object") return;
        const entry = item as AttachmentNodeInput;
        const rawSrc = entry.dataUrl || entry.url || (entry.assetRef ? resolveAgentMessageAssetUrl(endpoint, token, entry.assetRef) : "");
        if (!rawSrc) return;
        ops.push({
            type: "add_node",
            id: entry.id,
            nodeType: "image",
            title: entry.title || entry.name || `Image ${index + 1}`,
            x: typeof entry.x === "number" ? entry.x : 160 + index * 380,
            y: typeof entry.y === "number" ? entry.y : 160,
            width: typeof entry.width === "number" ? entry.width : 320,
            height: typeof entry.height === "number" ? entry.height : 320,
            metadata: { content: rawSrc, status: "success" },
        });
    });
    return ops;
}

/**
 * Execute a canvas/site `tool_call` pushed by the local canvas-agent sidecar over SSE
 * and report the result or error back via `/canvas/result` so MCP tool calls never time out.
 */
export async function executeAgentToolCall(params: {
    endpoint: string;
    token: string;
    clientId: string;
    payload: AgentToolCallPayload;
    getCanvasContext: () => AgentCanvasContext | null;
    navigate: NavigateFunction;
    onLog?: (label: string, detail?: unknown) => void;
}): Promise<void> {
    const { endpoint, token, clientId, payload, getCanvasContext, navigate, onLog } = params;
    const requestId = payload.requestId;
    if (!requestId) return;

    if (isSiteTool(payload.name)) {
        try {
            onLog?.(payload.name, payload);
            const result = await runSiteTool(payload.name, payload.input || {}, navigate, {
                canvasContext: getCanvasContext(),
            });
            await postToolResult(endpoint, token, clientId, { requestId, result });
        } catch (error) {
            const msg = error instanceof Error ? error.message : i18n.t("agent.runtime.toolExecutionFailed", { defaultValue: "工具执行失败" });
            await postToolResult(endpoint, token, clientId, { requestId, error: msg });
        }
        return;
    }

    try {
        const input = (payload.input || {}) as { ops?: CanvasAgentOp[]; path?: string; nodes?: unknown };
        onLog?.(payload.name, payload);
        let result: unknown;

        if (payload.name === "site_navigate") {
            const path = typeof input.path === "string" && input.path.trim() ? input.path : "/";
            navigate(path);
            result = { ok: true, path };
        } else if (payload.name === "canvas_apply_ops") {
            const context = getCanvasContext();
            if (!context) throw new Error(i18n.t("agent.runtime.openCanvasFirst", { defaultValue: "请先打开一个画布" }));
            const ops = Array.isArray(input.ops) ? input.ops : [];
            const { pendingGenerationNodeIds = [], ...snapshot } = context.applyOps(ops);
            const generationIds = ops.flatMap((op) => op?.type === "run_generation" ? [op.nodeId] : []);
            result = generationIds.length ? {
                ...snapshot,
                started: false,
                awaitingConfirmation: pendingGenerationNodeIds.length > 0,
                pendingGenerationNodeIds,
                skippedGenerationNodeIds: [...new Set(generationIds.filter((id) => !pendingGenerationNodeIds.includes(id)))],
            } : snapshot;
            void postState(endpoint, token, clientId, snapshot);
        } else if (payload.name === "canvas_create_attachment_nodes") {
            const context = getCanvasContext();
            if (!context) throw new Error(i18n.t("agent.runtime.openCanvasFirst", { defaultValue: "请先打开一个画布" }));
            const ops = buildAttachmentOps(endpoint, token, input.nodes);
            result = context.applyOps(ops);
            await postState(endpoint, token, clientId, result as CanvasAgentSnapshot);
        } else {
            const snapshot = getCanvasContext()?.snapshot;
            if (!snapshot) throw new Error(i18n.t("agent.runtime.openCanvasFirst", { defaultValue: "请先打开一个画布" }));
            result = snapshot;
        }

        await postToolResult(endpoint, token, clientId, { requestId, result });
    } catch (error) {
        const msg = error instanceof Error ? error.message : i18n.t("agent.runtime.canvasOperationFailed", { defaultValue: "画布操作失败" });
        await postToolResult(endpoint, token, clientId, { requestId, error: msg });
    }
}
