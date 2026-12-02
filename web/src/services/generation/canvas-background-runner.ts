import type { Dispatch, SetStateAction } from "react";

import type { AgentGenerationCardState } from "@/lib/canvas/agent-generation-card";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import type { CanvasNodeData } from "@/types/canvas";

export type BackgroundGenerationRequest = {
    targetNodeId: string;
    originNodeId: string;
    runningNodeId: string;
    controller: AbortController;
};

type ProjectRuntime = {
    requests: Map<string, BackgroundGenerationRequest>;
    stoppedNodeIds: Set<string>;
    generationCards: Map<string, AgentGenerationCardState>;
    mountedSetNodes: Dispatch<SetStateAction<CanvasNodeData[]>> | null;
    mountedSetCards: Dispatch<SetStateAction<ReadonlyMap<string, AgentGenerationCardState>>> | null;
};

const runtimes = new Map<string, ProjectRuntime>();
let unloadListenerAttached = false;

function getOrCreateRuntime(projectId: string): ProjectRuntime {
    let rt = runtimes.get(projectId);
    if (!rt) {
        rt = {
            requests: new Map(),
            stoppedNodeIds: new Set(),
            generationCards: new Map(),
            mountedSetNodes: null,
            mountedSetCards: null,
        };
        runtimes.set(projectId, rt);
    }
    return rt;
}

export function ensureBackgroundUnloadGuard(): void {
    if (unloadListenerAttached || typeof window === "undefined") return;
    unloadListenerAttached = true;
    window.addEventListener("beforeunload", (event) => {
        if (!hasActiveBackgroundGenerations()) return;
        event.preventDefault();
        event.returnValue = "";
    });
}

export function getProjectGenerationRequests(projectId: string): Map<string, BackgroundGenerationRequest> {
    return getOrCreateRuntime(projectId).requests;
}

export function getProjectStoppedNodeIds(projectId: string): Set<string> {
    return getOrCreateRuntime(projectId).stoppedNodeIds;
}

export function getActiveProjectNodeIds(projectId: string): Set<string> {
    const rt = runtimes.get(projectId);
    if (!rt) return new Set();
    const ids = new Set<string>();
    rt.requests.forEach((req, key) => {
        ids.add(key);
        ids.add(req.targetNodeId);
        ids.add(req.originNodeId);
        ids.add(req.runningNodeId);
    });
    return ids;
}

export function hasActiveBackgroundGenerations(): boolean {
    for (const rt of runtimes.values()) {
        if (rt.requests.size > 0) return true;
    }
    return false;
}

export function registerMountedProjectNodeSetter(
    projectId: string,
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>,
): () => void {
    ensureBackgroundUnloadGuard();
    const rt = getOrCreateRuntime(projectId);
    rt.mountedSetNodes = setNodes;
    return () => {
        if (rt.mountedSetNodes === setNodes) rt.mountedSetNodes = null;
    };
}

/**
 * 统一更新指定项目的节点列表：
 * - 项目正打开在画布上时，直接触发 React `setNodes` 实时刷新；
 * - 用户已切回主页或其他项目时，直接写回 `useCanvasStore` 并持久化到本地存储，后台生成不中断。
 */
export function updateProjectNodes(
    projectId: string,
    updater: SetStateAction<CanvasNodeData[]>,
): void {
    const rt = runtimes.get(projectId);
    if (rt?.mountedSetNodes) {
        rt.mountedSetNodes(updater);
        return;
    }
    const store = useCanvasStore.getState();
    const project = store.openProject(projectId);
    if (!project) return;
    const nextNodes = typeof updater === "function" ? updater(project.nodes) : updater;
    if (nextNodes === project.nodes) return;
    store.updateProject(projectId, { nodes: nextNodes });
}

export function getProjectGenerationCardsSnapshot(projectId: string): ReadonlyMap<string, AgentGenerationCardState> {
    return new Map(getOrCreateRuntime(projectId).generationCards);
}

export function registerMountedProjectCardsSetter(
    projectId: string,
    setCards: Dispatch<SetStateAction<ReadonlyMap<string, AgentGenerationCardState>>>,
): () => void {
    const rt = getOrCreateRuntime(projectId);
    rt.mountedSetCards = setCards;
    return () => {
        if (rt.mountedSetCards === setCards) rt.mountedSetCards = null;
    };
}

export function publishProjectGenerationCard(projectId: string, id: string, card: AgentGenerationCardState): void {
    const rt = getOrCreateRuntime(projectId);
    rt.generationCards.set(id, card);
    if (rt.mountedSetCards) {
        rt.mountedSetCards(new Map(rt.generationCards));
    }
}

export function resetBackgroundRunnerForTest(): void {
    runtimes.clear();
}
