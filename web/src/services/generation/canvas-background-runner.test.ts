import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const store = new Map<string, string>();
        Object.defineProperty(globalThis, "localStorage", {
            value: {
                getItem: (key: string) => store.get(key) ?? null,
                setItem: (key: string, value: string) => { store.set(key, String(value)); },
                removeItem: (key: string) => { store.delete(key); },
                clear: () => { store.clear(); },
            },
            configurable: true,
        });
    }
});

import { resetInterruptedGeneration } from "@/lib/canvas/canvas-generation-helpers";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import {
    getActiveProjectNodeIds,
    getProjectGenerationCardsSnapshot,
    getProjectGenerationRequests,
    hasActiveBackgroundGenerations,
    publishProjectGenerationCard,
    registerMountedProjectCardsSetter,
    registerMountedProjectNodeSetter,
    resetBackgroundRunnerForTest,
    updateProjectNodes,
} from "./canvas-background-runner";

function makeLoadingNode(id: string): CanvasNodeData {
    return {
        id,
        type: CanvasNodeType.Image,
        title: `Node ${id}`,
        position: { x: 0, y: 0 },
        width: 320,
        height: 320,
        metadata: { status: "loading", prompt: "test" },
    };
}

describe("canvas-background-runner", () => {
    beforeEach(() => {
        resetBackgroundRunnerForTest();
    });

    it("routes node updates to mounted setter while open and directly to canvas store after unmount", () => {
        const projectId = "proj-bg-1";
        const initialNode = makeLoadingNode("n1");
        const updateProjectSpy = vi.spyOn(useCanvasStore.getState(), "updateProject").mockImplementation(() => {});
        const openProjectSpy = vi.spyOn(useCanvasStore.getState(), "openProject").mockReturnValue({
            id: projectId,
            title: "P1",
            createdAt: "2026-01-01",
            updatedAt: "2026-01-01",
            nodes: [initialNode],
            connections: [],
            chatSessions: [],
            activeChatId: null,
            backgroundMode: "dots",
            showImageInfo: false,
            viewport: { x: 0, y: 0, k: 1 },
        });

        const mountedUpdates: CanvasNodeData[][] = [];
        const unregister = registerMountedProjectNodeSetter(projectId, (updater) => {
            const next = typeof updater === "function" ? updater([initialNode]) : updater;
            mountedUpdates.push(next);
        });

        // While mounted: updates go to React setNodes
        updateProjectNodes(projectId, (prev) => prev.map((n) => ({ ...n, title: "Updated Mounted" })));
        expect(mountedUpdates).toHaveLength(1);
        expect(mountedUpdates[0][0].title).toBe("Updated Mounted");
        expect(updateProjectSpy).not.toHaveBeenCalled();

        // After navigating away (unmounted): updates persist directly into useCanvasStore
        unregister();
        updateProjectNodes(projectId, (prev) =>
            prev.map((n) => ({ ...n, metadata: { ...n.metadata, status: "success", content: "https://img/done.png" } })),
        );
        expect(updateProjectSpy).toHaveBeenCalledWith(
            projectId,
            expect.objectContaining({
                nodes: [expect.objectContaining({ id: "n1", metadata: expect.objectContaining({ status: "success", content: "https://img/done.png" }) })],
            }),
        );

        openProjectSpy.mockRestore();
        updateProjectSpy.mockRestore();
    });

    it("preserves actively running background loading nodes across reload/re-entry while resetting orphaned loading nodes", () => {
        const projectId = "proj-bg-2";
        const reqs = getProjectGenerationRequests(projectId);
        reqs.set("active-node", {
            targetNodeId: "active-node",
            originNodeId: "active-node",
            runningNodeId: "active-node",
            controller: new AbortController(),
        });
        expect(hasActiveBackgroundGenerations()).toBe(true);

        const nodes = [makeLoadingNode("active-node"), makeLoadingNode("orphan-node")];
        const restored = resetInterruptedGeneration(nodes, getActiveProjectNodeIds(projectId));
        expect(restored[0].metadata?.status).toBe("loading");
        expect(restored[1].metadata?.status).toBe("error");
    });

    it("retains in-chat generation cards across unmount and remount", () => {
        const projectId = "proj-bg-3";
        const seen: number[] = [];
        const unregister = registerMountedProjectCardsSetter(projectId, (next) => {
            if (next instanceof Map) seen.push(next.size);
        });
        publishProjectGenerationCard(projectId, "req-1", { status: "running", title: "Portrait", targetId: "n1" });
        expect(seen).toEqual([1]);

        unregister();
        publishProjectGenerationCard(projectId, "req-1", {
            status: "success",
            title: "Portrait",
            targetId: "n1",
            preview: { url: "https://img/1.png" },
        });
        const snap = getProjectGenerationCardsSnapshot(projectId);
        expect(snap.get("req-1")).toMatchObject({ status: "success", targetId: "n1" });
    });
});
