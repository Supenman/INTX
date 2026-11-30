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

import { translateOpencutText } from "./i18n";

describe("opencut i18n", () => {
    it("translates common editor labels to Chinese when language is zh-CN", () => {
        expect(translateOpencutText("Project info", "zh-CN")).toBe("项目信息");
        expect(translateOpencutText("Frame rate", "zh-CN")).toBe("帧率");
        expect(translateOpencutText("Blend Mode", "zh-CN")).toBe("混合模式");
        expect(translateOpencutText("Delete track", "zh-CN")).toBe("删除轨道");
        expect(translateOpencutText("Replace media", "zh-CN")).toBe("替换素材");
    });

    it("preserves original English strings when language is en-US", () => {
        expect(translateOpencutText("Project info", "en-US")).toBe("Project info");
        expect(translateOpencutText("Frame rate", "en-US")).toBe("Frame rate");
        expect(translateOpencutText("Split", "en-US")).toBe("Split");
    });

    it("falls back cleanly for unknown or already-localized text", () => {
        expect(translateOpencutText("Custom Plugin Label", "zh-CN")).toBe("Custom Plugin Label");
        expect(translateOpencutText("素材", "zh-CN")).toBe("素材");
    });
});
