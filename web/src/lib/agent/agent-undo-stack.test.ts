import { describe, expect, it } from "vitest";

import type { CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { popAgentUndoSnapshot, pushAgentUndoSnapshot } from "./agent-undo-stack";

function snap(id: string): CanvasAgentSnapshot {
    return {
        projectId: "proj-1",
        title: id,
        nodes: [],
        connections: [],
        selectedNodeIds: [],
        viewport: { x: 0, y: 0, k: 1 },
    };
}

describe("agent-undo-stack", () => {
    it("supports multi-step LIFO undo and deduplicates same-batch origin snapshots", () => {
        const s1 = snap("step-1");
        const s2 = snap("step-2");

        let stack = pushAgentUndoSnapshot([], s1);
        // Same batch confirmation reuses s1 reference -> must not duplicate
        stack = pushAgentUndoSnapshot(stack, s1);
        expect(stack).toHaveLength(1);

        stack = pushAgentUndoSnapshot(stack, s2);
        expect(stack).toHaveLength(2);

        const pop1 = popAgentUndoSnapshot(stack);
        expect(pop1.snapshot).toBe(s2);
        expect(pop1.rest).toHaveLength(1);

        const pop2 = popAgentUndoSnapshot(pop1.rest);
        expect(pop2.snapshot).toBe(s1);
        expect(pop2.rest).toHaveLength(0);

        const popEmpty = popAgentUndoSnapshot(pop2.rest);
        expect(popEmpty.snapshot).toBeNull();
    });

    it("caps stack length to maxDepth", () => {
        let stack: CanvasAgentSnapshot[] = [];
        for (let i = 0; i < 6; i += 1) {
            stack = pushAgentUndoSnapshot(stack, snap(`s-${i}`), 3);
        }
        expect(stack.map((item) => item.title)).toEqual(["s-3", "s-4", "s-5"]);
    });
});
