import { describe, expect, it, vi } from "vitest";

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

import { applyCanvasAgentOps, type CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { CanvasNodeType } from "@/types/canvas";
import { buildCanvasDigest, compactNativeAgentMessages } from "./canvas-digest";
import { computeSmartNodePlacement, executeNativeCanvasTool, type CanvasBridge } from "./canvas-tools";
import { runNativeAgentTurn } from "./runtime";
import type { AiConfig } from "@/stores/use-config-store";

function createTestSnapshot(): CanvasAgentSnapshot {
    return {
        projectId: "proj-1",
        title: "测试画布",
        viewport: { x: 0, y: 0, k: 1 },
        selectedNodeIds: ["img-1"],
        nodes: [
            {
                id: "img-1",
                type: CanvasNodeType.Image,
                title: "主角设定图",
                position: { x: 100, y: 120 },
                width: 320,
                height: 220,
                metadata: { prompt: "赛博朋克女主" },
            },
        ],
        connections: [],
    };
}

function createMemoryBridge(initial: CanvasAgentSnapshot): { bridge: CanvasBridge; getState: () => CanvasAgentSnapshot } {
    let state = initial;
    return {
        bridge: {
            getSnapshot: () => state,
            applyOps: (ops) => {
                state = applyCanvasAgentOps(state, ops);
                return state;
            },
        },
        getState: () => state,
    };
}

describe("native canvas agent harness", () => {
    it("builds compact canvas digest with viewport center and selected node", () => {
        const digest = buildCanvasDigest(createTestSnapshot());
        expect(digest).toContain("测试画布");
        expect(digest).toContain('id="img-1"');
        expect(digest).toContain("已选中");
        expect(digest).toContain("赛博朋克女主");
    });

    it("compacts old verbose tool messages while keeping recent messages intact", () => {
        const longTool = "x".repeat(600);
        const msgs = [
            { role: "system" as const, content: "sys" },
            { role: "tool" as const, toolCallId: "t1", name: "get_canvas_state", content: longTool },
            { role: "user" as const, content: "hi" },
            { role: "assistant" as const, content: "ok" },
        ];
        const compacted = compactNativeAgentMessages(msgs, 2);
        expect(compacted[1].role).toBe("tool");
        expect((compacted[1] as { content: string }).content.length).toBeLessThan(350);
    });

    it("places new nodes to the right of the selected anchor node without overlapping", () => {
        const snap = createTestSnapshot();
        const positions = computeSmartNodePlacement(snap, [{ width: 320, height: 220 }], "img-1", 1280, 800);
        expect(positions[0].x).toBeGreaterThanOrEqual(100 + 320 + 96);
        expect(positions[0].y).toBe(120);
    });

    it("executes create_nodes with auto-connect and focus cleanly in-process", () => {
        const { bridge, getState } = createMemoryBridge(createTestSnapshot());
        const outcome = executeNativeCanvasTool(
            "create_nodes",
            JSON.stringify({
                nodes: [{ type: "image", title: "分镜1", prompt: "雨夜霓虹街道", connect_from: ["img-1"] }],
            }),
            bridge,
        );
        expect(outcome.ok).toBe(true);
        expect(outcome.mutated).toBe(true);
        expect(getState().nodes).toHaveLength(2);
        expect(getState().connections).toHaveLength(1);
        expect(getState().connections[0].fromNodeId).toBe("img-1");
    });

    it("runs multi-step native ReAct loop and breaks on repeated identical tool failures", async () => {
        const { bridge, getState } = createMemoryBridge(createTestSnapshot());
        let callCount = 0;
        const mockRequest = vi.fn(async () => {
            callCount += 1;
            if (callCount === 1) {
                return {
                    content: "好的，马上为你创建。",
                    toolCalls: [
                        {
                            id: "call_1",
                            name: "create_nodes",
                            arguments: JSON.stringify({ nodes: [{ type: "text", title: "剧本大纲", content: "第一幕" }] }),
                        },
                    ],
                };
            }
            return { content: "已经为你创建好「剧本大纲」节点。", toolCalls: [] };
        });

        const res = await runNativeAgentTurn({
            config: {} as AiConfig,
            modelValue: "ch::gpt-4o",
            history: [],
            userMessage: { role: "user", content: "帮我建一个剧本节点" },
            bridge,
            requestTurn: mockRequest,
        });

        expect(res.mutated).toBe(true);
        expect(res.steps).toBe(2);
        expect(getState().nodes).toHaveLength(2);
        expect(res.finalText).toContain("剧本大纲");

        // Circuit breaker test: repeated identical failing call stops after 2nd failure
        const failingRequest = vi.fn(async () => ({
            content: "",
            toolCalls: [{ id: `f_${Date.now()}`, name: "delete_nodes", arguments: JSON.stringify({ ids: ["not-exist"] }) }],
        }));
        const failRes = await runNativeAgentTurn({
            config: {} as AiConfig,
            modelValue: "ch::gpt-4o",
            history: [],
            userMessage: { role: "user", content: "删掉不存在的节点" },
            bridge,
            requestTurn: failingRequest,
        });
        expect(failRes.steps).toBe(2);
        expect(failRes.finalText).toContain("熔断");
    });
});
