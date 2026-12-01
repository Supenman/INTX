import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { nanoid } from "nanoid";

import { redactErrorDetail } from "@/domain/task/model";
import i18n from "@/i18n";
import { useAgentStore } from "@/stores/use-agent-store";
import { useConfigStore, type AiConfig } from "@/stores/use-config-store";
import type { AgentGenerationCardState, CanvasGenerateNode } from "@/lib/canvas/agent-generation-card";
import { matchesAgentGenerationReview, reviewAgentGeneration, type AgentGenerationReview } from "@/lib/canvas/agent-generation-review";
import { popAgentUndoSnapshot, pushAgentUndoSnapshot } from "@/lib/agent/agent-undo-stack";
import { applyCanvasAgentOps, type CanvasAgentOp, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { confirmedOps, executableOps, planAgentOps, type AgentPermissionMode, type AgentPlanVerdict } from "@/lib/canvas/agent-permissions";
import { nodeGenerationMode } from "@/components/canvas/canvas-node-generation";
import type { CanvasConnection, CanvasNodeData, ContextMenuState, ViewportTransform } from "@/types/canvas";

type GenerationOp = Extract<CanvasAgentOp, { type: "run_generation" }>;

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
    generateNodeRef: MutableRefObject<CanvasGenerateNode | null>;
    focusNode: (nodeId: string) => void;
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
        focusNode,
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
    const chatPlans = useRef(new Map<string, { op: GenerationOp; config: AiConfig; revision: number; review: AgentGenerationReview }>());
    const [generationCards, setGenerationCards] = useState<ReadonlyMap<string, AgentGenerationCardState>>(() => new Map());
    const projectTitle = title || i18n.t("canvas.project.untitled");

    useEffect(() => {
        setGenerationCards(new Map());
        return () => {
            chatPlans.current.clear();
            pendingGenerationIds.current = new Set<string>();
            runningGenerationIds.current = new Set<string>();
        };
    }, [projectId]);

    const publishCard = useCallback((id: string, card: AgentGenerationCardState) => {
        setGenerationCards((previous) => new Map(previous).set(id, card));
    }, []);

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
        (safeOps: CanvasAgentOp[], origin?: CanvasAgentSnapshot, observer?: Parameters<CanvasGenerateNode>[3]) => {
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
                const runningIds = runningGenerationIds.current;
                queueMicrotask(() =>
                    generationOps.forEach((op) => {
                        const target = nodesRef.current.find((node) => node.id === op.nodeId);
                        const generate = generateNodeRef.current;
                        if (runningIds !== runningGenerationIds.current || !target || !generate || runningIds.has(op.nodeId)) {
                            observer?.onSettled({ status: "error", error: "" });
                            return;
                        }
                        const prompt = op.prompt?.trim() ? op.prompt : (target.metadata?.composerContent ?? target.metadata?.prompt ?? "");
                        runningIds.add(op.nodeId);
                        let reported = false;
                        const report: NonNullable<Parameters<CanvasGenerateNode>[3]>["onSettled"] = (outcome) => {
                            if (reported) return;
                            reported = true;
                            observer?.onSettled(outcome);
                        };
                        void generate(op.nodeId, op.mode || target.metadata?.generationMode || nodeGenerationMode(target.type), prompt,
                            observer && { onTarget: observer.onTarget, onSettled: report },
                        ).then(() => report({ status: "error", error: "" }), (error: unknown) => report({ status: "error", error: error instanceof Error ? error.message : "" }))
                            .finally(() => runningIds.delete(op.nodeId));
                    }),
                );
            }
            return { ...next, projectId, title: projectTitle };
        },
        [currentSnapshot, projectTitle, projectId],
    );

    const cancelGenerationCard = useCallback((id: string) => {
        const entry = chatPlans.current.get(id);
        if (!entry) return;
        chatPlans.current.delete(id);
        pendingGenerationIds.current.delete(entry.op.nodeId);
        publishCard(id, { status: "canceled", title: entry.review.title });
    }, [publishCard]);

    const refreshGenerationCard = useCallback((id: string) => {
        const entry = chatPlans.current.get(id);
        if (!entry) return;
        const config = useConfigStore.getState().config;
        const review = reviewAgentGeneration(entry.op, currentSnapshot(), config);
        if (!review) {
            chatPlans.current.delete(id);
            pendingGenerationIds.current.delete(entry.op.nodeId);
            publishCard(id, { status: "expired", title: entry.review.title });
            return;
        }
        const next = { ...entry, config, review, revision: entry.revision + 1 };
        chatPlans.current.set(id, next);
        publishCard(id, { status: "pending", review, revision: next.revision });
    }, [currentSnapshot, publishCard]);

    const confirmGenerationCard = useCallback((id: string, revision: number) => {
        const entry = chatPlans.current.get(id);
        if (!entry || entry.revision !== revision) return false;
        const config = useConfigStore.getState().config;
        if (entry.config !== config || !matchesAgentGenerationReview(entry.review, reviewAgentGeneration(entry.op, currentSnapshot(), config))) {
            refreshGenerationCard(id);
            return false;
        }
        chatPlans.current.delete(id);
        pendingGenerationIds.current.delete(entry.op.nodeId);
        const { title } = entry.review;
        let targetId: string | undefined;
        publishCard(id, { status: "running", title });
        const updateCard = (card: AgentGenerationCardState) => {
            if (useAgentStore.getState().canvasContext?.snapshot.projectId === projectId) publishCard(id, card);
        };
        commitAgentOps([entry.op], undefined, {
            onTarget: (nodeId) => {
                targetId = nodeId;
                updateCard({ status: "running", title, targetId });
            },
            onSettled: (outcome) => updateCard({ ...outcome, ...(outcome.status === "error" ? { error: redactErrorDetail(outcome.error, 300) } : {}), title, targetId }),
        });
        return true;
    }, [commitAgentOps, currentSnapshot, projectId, publishCard, refreshGenerationCard]);

    /**
     * Agent 操作入口。**任何 op 都要先过权限表**：花钱和删除不点确认就不执行。
     * 待确认的部分交给上层弹卡，用户点「确认」后只重放**那一部分**。
     */
    const applyAgentOps = useCallback(
        (ops?: CanvasAgentOp[], source: "canvas" | "chat" = "canvas") => {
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
            const inlineGenerationRequestIds: string[] = [];
            const inline = source === "chat" && draftOps.length === 0;
            const pending = permission.pending.filter(({ op }) => {
                if (op.type !== "run_generation") return true;
                if (pendingIds.has(op.nodeId) || runningGenerationIds.current.has(op.nodeId)) return false;
                if (pendingGenerationIds.current.has(op.nodeId)) {
                    pendingIds.add(op.nodeId);
                    return false;
                }
                const review = reviewAgentGeneration(op, draft, config);
                if (!review) return false;
                pendingIds.add(op.nodeId);
                pendingGenerationIds.current.add(op.nodeId);
                if (inline) {
                    const id = nanoid();
                    chatPlans.current.set(id, { op, review, config, revision: 1 });
                    publishCard(id, { status: "pending", review, revision: 1 });
                    inlineGenerationRequestIds.push(id);
                    return false;
                }
                generations.push(review);
                return true;
            });
            if (pending.length) {
                const plan = { ...permission, pending };
                const opsToConfirm = confirmedOps(plan);
                const reservedIds = pendingGenerationIds.current;
                let settled = false;
                const cancel = () => {
                    settled = true;
                    generations.forEach(({ nodeId }) => reservedIds.delete(nodeId));
                };
                onAgentPlanPending({ plan, generations, cancel, proceed: () => {
                    if (settled) return true;
                    cancel();
                    if (reservedIds !== pendingGenerationIds.current) return false;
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
            return { ...result, ...(pendingIds.size ? { pendingGenerationNodeIds: [...pendingIds] } : {}), ...(inlineGenerationRequestIds.length ? { inlineGenerationRequestIds } : {}) };
        },
        [agentPermission, commitAgentOps, currentSnapshot, onAgentPlanPending, publishCard],
    );
    const applyChatOps = useCallback((ops: CanvasAgentOp[]) => applyAgentOps(ops, "chat"), [applyAgentOps]);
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
        setAgentCanvasContext({ snapshot: agentSnapshot, applyOps: applyAgentOps, applyChatOps, generationCards, confirmGenerationCard, refreshGenerationCard, cancelGenerationCard, focusNode, isGenerationPending: (nodeId) => pendingGenerationIds.current.has(nodeId), undoOps: undoAgentOps, canUndo: agentUndoStack.length > 0 });
        return () => setAgentCanvasContext(null);
    }, [agentSnapshot, applyAgentOps, applyChatOps, generationCards, confirmGenerationCard, refreshGenerationCard, cancelGenerationCard, focusNode, agentUndoStack.length, setAgentCanvasContext, undoAgentOps]);

    return { applyAgentOps };
}
