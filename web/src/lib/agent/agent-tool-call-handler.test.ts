import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const map = new Map<string, string>();
        (globalThis as unknown as { localStorage: Storage }).localStorage = {
            getItem: (k: string) => map.get(k) ?? null,
            setItem: (k: string, v: string) => { map.set(k, v); },
            removeItem: (k: string) => { map.delete(k); },
            clear: () => { map.clear(); },
            key: () => null,
            length: 0,
        };
    }
});

const postToolResultMock = vi.fn().mockResolvedValue(undefined);
const postStateMock = vi.fn().mockResolvedValue(true);

vi.mock("@/services/api/canvas-agent", () => ({
    postToolResult: (...args: unknown[]) => postToolResultMock(...args),
    postState: (...args: unknown[]) => postStateMock(...args),
    resolveAgentMessageAssetUrl: (_e: string, _t: string, v: string) => v,
}));

import { executeAgentToolCall } from "./agent-tool-call-handler";

describe("executeAgentToolCall", () => {
    it("applies canvas_apply_ops and posts result back to canvas-agent", async () => {
        postToolResultMock.mockClear();
        postStateMock.mockClear();
        const nextSnapshot = {
            projectId: "p1",
            title: "Demo",
            nodes: [{ id: "n1", type: "image", title: "角色", position: { x: 0, y: 0 }, width: 320, height: 320 }],
            connections: [],
            selectedNodeIds: ["n1"],
            viewport: { x: 0, y: 0, k: 1 },
        };
        const applyOps = vi.fn().mockReturnValue(nextSnapshot);

        await executeAgentToolCall({
            endpoint: "http://127.0.0.1:4318",
            token: "tok",
            clientId: "client-1",
            payload: {
                requestId: "req-1",
                name: "canvas_apply_ops",
                input: { ops: [{ type: "add_node", nodeType: "image", title: "角色" }] },
            },
            getCanvasContext: () => ({ snapshot: nextSnapshot, applyOps, undoOps: () => null, canUndo: false }),
            navigate: vi.fn(),
        });

        expect(applyOps).toHaveBeenCalledTimes(1);
        expect(postStateMock).toHaveBeenCalledWith("http://127.0.0.1:4318", "tok", "client-1", nextSnapshot);
        expect(postToolResultMock).toHaveBeenCalledWith("http://127.0.0.1:4318", "tok", "client-1", {
            requestId: "req-1",
            result: nextSnapshot,
        });
    });

    it("reports an error back via postToolResult when no canvas is open", async () => {
        postToolResultMock.mockClear();

        await executeAgentToolCall({
            endpoint: "http://127.0.0.1:4318",
            token: "tok",
            clientId: "client-1",
            payload: { requestId: "req-2", name: "canvas_apply_ops", input: { ops: [] } },
            getCanvasContext: () => null,
            navigate: vi.fn(),
        });

        expect(postToolResultMock).toHaveBeenCalledWith("http://127.0.0.1:4318", "tok", "client-1", {
            requestId: "req-2",
            error: expect.any(String),
        });
    });
});
