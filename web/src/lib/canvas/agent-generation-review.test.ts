import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    if (typeof globalThis.localStorage === "undefined") {
        Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null }, configurable: true });
    }
});
vi.mock("@/i18n", () => ({ default: { t: (key: string) => key } }));

import { createModelChannel, defaultConfig, encodeChannelModel } from "@/stores/use-config-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import type { CanvasAgentSnapshot } from "./canvas-agent-ops";
import { matchesAgentGenerationReview, reviewAgentGeneration } from "./agent-generation-review";

const model = encodeChannelModel("test", "image-fixture");
const config = { ...defaultConfig, imageModel: model, channels: [createModelChannel({ id: "test", name: "Test", baseUrl: "https://example.invalid", apiKey: "fixture-key", models: [{ name: "image-fixture", capability: "image" }] })] };
const node: CanvasNodeData = { id: "output", type: CanvasNodeType.Image, title: "肖像", position: { x: 500, y: 0 }, width: 270, height: 360, metadata: { size: "3:4", count: 2, prompt: "人物肖像" } };
const reference: CanvasNodeData = { ...node, id: "ref", title: "构图参考", metadata: { content: "data:image/png;base64,YQ==" } };
const snapshot: CanvasAgentSnapshot = { projectId: "project", title: "项目", nodes: [node, reference], connections: [{ id: "edge", fromNodeId: "ref", toNodeId: "output" }], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } };
const op = { type: "run_generation", nodeId: "output" } as const;

describe("Agent generation review", () => {
    it("uses node overrides, the resolved model and actual references", () => {
        const review = reviewAgentGeneration(op, snapshot, config);
        expect(review).toMatchObject({ mode: "image", count: 2, parameters: { size: "3:4" }, references: ["构图参考.png"], problem: "" });
        expect(review?.model).toContain("image-fixture");
    });

    it("rejects a changed image or count while allowing viewport movement", () => {
        const review = reviewAgentGeneration(op, snapshot, config)!;
        const moved = { ...snapshot, viewport: { x: 20, y: 40, k: 2 } };
        const changedRef = { ...snapshot, nodes: [node, { ...reference, metadata: { content: "data:image/png;base64,Yg==" } }] };
        const changedCount = { ...snapshot, nodes: [{ ...node, metadata: { ...node.metadata, count: 3 } }, reference] };
        expect(matchesAgentGenerationReview(review, reviewAgentGeneration(op, moved, config))).toBe(true);
        expect(matchesAgentGenerationReview(review, reviewAgentGeneration(op, changedRef, config))).toBe(false);
        expect(matchesAgentGenerationReview(review, reviewAgentGeneration(op, changedCount, config))).toBe(false);
    });

    it("does not prepare an order for a running or retry-protected node", () => {
        for (const metadata of [{ status: "loading" as const }, { retryBlocked: true }, { imageTaskId: "upstream" }]) {
            expect(reviewAgentGeneration(op, { ...snapshot, nodes: [{ ...node, metadata }, reference] }, config)).toBeNull();
        }
    });
});
