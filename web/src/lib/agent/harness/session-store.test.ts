import { beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    const store = new Map<string, string>();
    const mockStorage = {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, String(value)); },
        removeItem: (key: string) => { store.delete(key); },
        clear: () => { store.clear(); },
    };
    Object.defineProperty(globalThis, "localStorage", { value: mockStorage, configurable: true });
    Object.defineProperty(globalThis, "window", { value: { localStorage: mockStorage }, configurable: true });
});

import { deleteProjectSession, loadProjectSessions, sanitizeHistoryForStorage, saveProjectSession } from "./session-store";

describe("native agent session store", () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it("strips base64 image payloads before persisting history", () => {
        const sanitized = sanitizeHistoryForStorage([
            {
                role: "user",
                content: [
                    { type: "text", text: "分析这张图" },
                    { type: "image_url", url: "data:image/png;base64,AAAABBBBCCCC" },
                ],
            },
        ]);
        expect(sanitized[0]).toEqual({ role: "user", content: "分析这张图\n[已附带参考图片]" });
    });

    it("saves, isolates by projectId, and deletes sessions", () => {
        saveProjectSession({
            id: "s1",
            projectId: "proj-a",
            title: "分镜拆解",
            updatedAt: 100,
            uiMessages: [{ id: "m1", role: "user", text: "分镜拆解" }],
            history: [{ role: "user", content: "分镜拆解" }],
        });
        saveProjectSession({
            id: "s2",
            projectId: "proj-b",
            title: "另一个项目",
            updatedAt: 200,
            uiMessages: [],
            history: [],
        });

        expect(loadProjectSessions("proj-a")).toHaveLength(1);
        expect(loadProjectSessions("proj-a")[0].title).toBe("分镜拆解");
        expect(loadProjectSessions("proj-b")).toHaveLength(1);

        const afterDelete = deleteProjectSession("proj-a", "s1");
        expect(afterDelete).toHaveLength(0);
        expect(loadProjectSessions("proj-b")).toHaveLength(1);
    });
});
