import { describe, expect, it } from "vitest";

import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import { buildAgentReferencesFromNodes } from "./canvas-reference-handoff";

describe("buildAgentReferencesFromNodes", () => {
    const nodes: CanvasNodeData[] = [
        { id: "g1", type: CanvasNodeType.Group, title: "Group", position: { x: 0, y: 0 }, width: 400, height: 300 },
        { id: "n1", type: CanvasNodeType.Image, title: "Hero", position: { x: 0, y: 0 }, width: 200, height: 200 },
        { id: "n2", type: CanvasNodeType.Text, title: "Script", position: { x: 240, y: 0 }, width: 200, height: 120 },
    ];

    it("skips group nodes, deduplicates existing references, and appends @mentions", () => {
        const result = buildAgentReferencesFromNodes(
            nodes,
            [{ id: "n1", nodeId: "n1", label: "Hero", title: "Hero", kind: "image", active: true }],
            "润色一下",
        );
        expect(result.addedCount).toBe(1);
        expect(result.canvasReferences.map((item) => item.nodeId)).toEqual(["n1", "n2"]);
        expect(result.prompt).toBe("润色一下 @Script ");
    });
});
