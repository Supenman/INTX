import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import i18n from "@/i18n";
import { useAgentStore } from "@/stores/use-agent-store";
import { useConfigStore } from "@/stores/use-config-store";
import { matchesAgentGenerationReview, reviewAgentGeneration, type AgentGenerationReview } from "@/lib/canvas/agent-generation-review";
import { popAgentUndoSnapshot, pushAgentUndoSnapshot } from "@/lib/agent/agent-undo-stack";
import { applyCanvasAgentOps, type CanvasAgentOp, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { confirmedOps, executableOps, planAgentOps, type AgentPermissionMode, type AgentPlanVerdict } from "@/lib/canvas/agent-permissions";
import type { CanvasNodeGenerationMode } from "@/components/canvas/canvas-node-prompt-panel";
import { nodeGenerationMode } from "@/components/canvas/canvas-node-generation";
import type { CanvasConnection, CanvasNodeData, ContextMenuState, ViewportTransform } from "@/types/canvas";

type GenerateNodeRef = MutableRefObject<((nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => Promise<void>) | null>;

export type PendingAgentPlan = {
    plan: AgentPlanVerdict;
    generations: AgentGenerationReview[];
    proceed: () => boolean;
    cancel: () => void;
};

type AgentBridgeParams = {
    projectId: string;
    title: string | undefined;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    selectedNodeIds: Set<string>;
    viewport: ViewportTransform;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    connectionsRef: MutableRefObject<CanvasConnection[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    viewportRef: MutableRefObject<ViewportTransform>;
    generateNodeRef: GenerateNodeRef;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setConnections: Dispatch<SetStateAction<CanvasConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setViewport: Dispatch<SetStateAction<ViewportTransform>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    agentPermission: AgentPermissionMode;
    onAgentPlanPending: (pending: PendingAgentPlan) => void;
};

/**
 * Bridge between the canvas and local Agent: publish the current snapshot and apply/undo capabilities
 * to the Agent store for the local Agent panel. All members except applyAgentOps are internal.
 */
export function useAgentBridge(params: AgentBridgeParams) {
    const {
        projectId,
        title,
        nodes,
        connections,
        selectedNodeIds,
        viewport,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        viewportRef,
        generateNodeRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setViewport,
        setContextMenu,
        agentPermission,
        onAgentPlanPending,
    } = params;
    const setAgentCanvasContext = useAgentStore((state) => state.setCanvasContext);
    const [agentUndoStack, setAgentUndoStack] = useState<CanvasAgentSnapshot[]>([]);
    const pendingGenerationIds = useRef(new Set<string>());
    const runningGenerationIds = useRef(new Set<string>());
    const projectTitle = title || i18n.t("canvas.project.untitled");

    const agentSnapshot = useMemo<CanvasAgentSnapshot>(() => ({ projectId, title: projectTitle, nodes, connections, selectedNodeIds: Array.from(selectedNodeIds), viewport }), [connections, projectTitle, nodes, projectId, selectedNodeIds, viewport]);

    const currentSnapshot = useCallback(
        (): CanvasAgentSnapshot => ({ projectId, title: projectTitle, nodes: nodesRef.current, connections: connectionsRef.current, selectedNodeIds: Array.from(selectedNodeIdsRef.current), viewport: viewportRef.current }),
        [projectId, projectTitle],
    );

    /**
     * 真正把 op 落到画布上。权限已经在 applyAgentOps 里筛过，这里只管执行。
     *
     * `origin` 是撤销快照。一批 op 可能分两次进来（先跑能跑的，确认后再跑剩下的），
     * 两次都得记同一份「批次开始前」的快照，否则撤销只能收回后半截。
     */
    const commitAgentOps = useCallback(
        (safeOps: CanvasAgentOp[], origin?: CanvasAgentSnapshot) => {
            const current = currentSnapshot();
            const before = origin ?? current;
            const generationOps = safeOps.filter((op): op is Extract<CanvasAgentOp, { type: "run_generation" }> => op.type === "run_generation" && Boolean(op.nodeId));
            const next = applyCanvasAgentOps(
                current,
                safeOps.filter((op) => op.type !== "run_generation"),
            );
            nodesRef.current = next.nodes;
            connectionsRef.current = next.connections;
            selectedNodeIdsRef.current = new Set(next.selectedNodeIds);
            viewportRef.current = next.viewport;
            if (safeOps.some((op) => op.type !== "run_generation")) setAgentUndoStack((prev) => pushAgentUndoSnapshot(prev, before));
            setNodes(next.nodes);
            setConnections(next.connections);
            setSelectedNodeIds(new Set(next.selectedNodeIds));
            setSelectedConnectionId(null);
            setViewport(next.viewport);
            setContextMenu(null);
            if (generationOps.length) {
                queueMicrotask(() =>
                    generationOps.forEach((op) => {
                        const target = nodesRef.current.find((node) => node.id === op.nodeId);
                        const generate = generateNodeRef.current;
                        if (!target || !generate || runningGenerationIds.current.has(op.nodeId)) return;
                        const prompt = op.prompt?.trim() ? op.prompt : (target.metadata?.composerContent ?? target.metadata?.prompt ?? "");
                        runningGenerationIds.current.add(op.nodeId);
                        void generate(op.nodeId, op.mode || target.metadata?.generationMode || nodeGenerationMode(target.type), prompt).finally(() => runningGenerationIds.current.delete(op.nodeId));
                    }),
                );
            }
            return { ...next, projectId, title: projectTitle };
        },
        [currentSnapshot, projectTitle, projectId],
    );

    /**
     * Agent 操作入口。**任何 op 都要先过权限表**：花钱和删除不点确认就不执行。
     * 待确认的部分交给上层弹卡，用户点「确认」后只重放**那一部分**。
     */
    const applyAgentOps = useCallback(
        (ops?: CanvasAgentOp[]) => {
            const safeOps = Array.isArray(ops) ? ops.filter((op) => op?.type) : [];
            const permission = planAgentOps(safeOps, agentPermission);
            const runnable = executableOps(permission);
            // 批次开始前的画面，两次提交共用，撤销时能一次收回整批。
            const origin = currentSnapshot();
            // 先把可直接跑的做掉：用户已经等着了，不该因为另一条要确认就全部卡住。
            const result = runnable.length ? commitAgentOps(runnable, origin) : origin;
            const draftOps = confirmedOps(permission).filter((op) => op.type !== "run_generation");
            const draft = draftOps.length ? applyCanvasAgentOps(result, draftOps) : result;
            const config = useConfigStore.getState().config;
            const generations: AgentGenerationReview[] = [];
            const pendingIds = new Set<string>();
            const pending = permission.pending.filter(({ op }) => {
                if (op.type !== "run_generation") return true;
                if (pendingIds.has(op.nodeId) || runningGenerationIds.current.has(op.nodeId)) return false;
                if (pendingGenerationIds.current.has(op.nodeId)) {
                    pendingIds.add(op.nodeId);
                    return false;
                }
                const review = reviewAgentGeneration(op, draft, config);
                if (!review) return false;
                generations.push(review);
                pendingIds.add(op.nodeId);
                pendingGenerationIds.current.add(op.nodeId);
                return true;
            });
            if (pending.length) {
                const plan = { ...permission, pending };
                const opsToConfirm = confirmedOps(plan);
                let settled = false;
                const cancel = () => {
                    settled = true;
                    generations.forEach(({ nodeId }) => pendingGenerationIds.current.delete(nodeId));
                };
                onAgentPlanPending({ plan, generations, cancel, proceed: () => {
                    if (settled) return true;
                    cancel();
                    if (generations.length) {
                        const current = useConfigStore.getState().config;
                        const preview = applyCanvasAgentOps(currentSnapshot(), draftOps);
                        const updated = opsToConfirm.flatMap((op) => op.type === "run_generation" ? [reviewAgentGeneration(op, preview, current)] : []);
                        if (current !== config || !generations.every((review, index) => matchesAgentGenerationReview(review, updated[index]))) return false;
                    }
                    commitAgentOps(opsToConfirm, origin);
                    return true;
                } });
            }
            return { ...result, ...(pendingIds.size ? { pendingGenerationNodeIds: [...pendingIds] } : {}) };
        },
        [agentPermission, commitAgentOps, currentSnapshot, onAgentPlanPending],
    );
    const undoAgentOps = useCallback(() => {
        const { snapshot, rest } = popAgentUndoSnapshot(agentUndoStack);
        if (!snapshot) return null;
        nodesRef.current = snapshot.nodes;
        connectionsRef.current = snapshot.connections;
        selectedNodeIdsRef.current = new Set(snapshot.selectedNodeIds);
        viewportRef.current = snapshot.viewport;
        setNodes(snapshot.nodes);
        setConnections(snapshot.connections);
        setSelectedNodeIds(new Set(snapshot.selectedNodeIds));
        setSelectedConnectionId(null);
        setViewport(snapshot.viewport);
        setContextMenu(null);
        setAgentUndoStack(rest);
        return { ...snapshot, projectId, title: projectTitle };
    }, [agentUndoStack, projectTitle, projectId]);

    useEffect(() => {
        setAgentCanvasContext({ snapshot: agentSnapshot, applyOps: applyAgentOps, isGenerationPending: (nodeId) => pendingGenerationIds.current.has(nodeId), undoOps: undoAgentOps, canUndo: agentUndoStack.length > 0 });
        return () => setAgentCanvasContext(null);
    }, [agentSnapshot, applyAgentOps, agentUndoStack.length, setAgentCanvasContext, undoAgentOps]);

    return { applyAgentOps };
}
