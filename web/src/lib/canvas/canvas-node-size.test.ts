import { describe, expect, it } from "vitest";

import type { ComfyWorkflowContract } from "@/types/comfy-workflow";
import { changedWorkflowAspectRatio } from "./canvas-node-size";

const workflow: ComfyWorkflowContract = {
    fields: [{ key: "framing", from: "framing", type: "string", default: "4:3" }],
    bindings: [{ key: "framing", nodeId: "res:12", inputKey: "aspect_ratio" }],
    outputNodes: [],
    promptGraph: { "res:12": { class_type: "ResolutionSelector", inputs: { aspect_ratio: "4:3 (Standard)", steps: 20 } } },
};

describe("changedWorkflowAspectRatio", () => {
    it("reads a bound ratio option with a label", () => {
        expect(changedWorkflowAspectRatio(workflow, {}, { framing: "Portrait (9:16)" })).toBe("9:16");
    });

    it("recognizes an unpinned parameter in a subgraph", () => {
        expect(changedWorkflowAspectRatio(workflow, {}, { "node:res:12:aspect_ratio": "16:9 (Wide)" })).toBe("16:9");
    });

    it("restores the workflow ratio when clearing an override", () => {
        expect(changedWorkflowAspectRatio(workflow, { framing: "9:16" }, {})).toBe("4:3");
    });

    it("ignores other fields and ratio options without fixed dimensions", () => {
        expect(changedWorkflowAspectRatio(workflow, { framing: "4:3" }, { framing: "4:3", "node:res:12:steps": 30 })).toBeUndefined();
        expect(changedWorkflowAspectRatio(workflow, { framing: "4:3" }, { framing: "Automatic" })).toBeUndefined();
    });
});
