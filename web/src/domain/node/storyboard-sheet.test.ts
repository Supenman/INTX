import { describe, expect, it } from "vitest";
import {
    createDefaultStoryboardSheet,
    exportStoryboardMarkdown,
    parseAiStoryboardResponse,
    parseStoryboardSheet,
    serializeStoryboardSheet,
    totalStoryboardDuration,
} from "./storyboard-sheet";

describe("domain/node/storyboard-sheet", () => {
    it("serializes and deserializes storyboard sheet state cleanly", () => {
        const initial = createDefaultStoryboardSheet();
        expect(initial.shots).toHaveLength(3);
        expect(totalStoryboardDuration(initial.shots)).toBe(18);

        initial.shots[0].videoPrompt = "慢推镜头，雨夜霓虹街道";
        initial.shots[0].narration = "她终于回来了。";
        const roundtrip = parseStoryboardSheet(serializeStoryboardSheet(initial));
        expect(roundtrip.shots[0].videoPrompt).toBe("慢推镜头，雨夜霓虹街道");
        expect(roundtrip.shots[0].narration).toBe("她终于回来了。");
    });

    it("parses fenced AI JSON array and falls back to line splitting for plain text", () => {
        const fenced = '```json\n[{"durationSec":5,"imagePrompt":"特写镜头","videoPrompt":"镜头缓慢上摇","narration":"别回头"}]\n```';
        const shots = parseAiStoryboardResponse(fenced, 6);
        expect(shots).toHaveLength(1);
        expect(shots[0].durationSec).toBe(5);
        expect(shots[0].imagePrompt).toBe("特写镜头");
        expect(shots[0].videoPrompt).toBe("镜头缓慢上摇");
        expect(shots[0].narration).toBe("别回头");

        const plain = "1. 城市全景航拍\n2. 主角推门而入";
        const fallback = parseAiStoryboardResponse(plain, 4);
        expect(fallback).toHaveLength(2);
        expect(fallback[0].durationSec).toBe(4);
        expect(fallback[0].videoPrompt).toBe("城市全景航拍");
    });

    it("exports readable markdown storyboard table", () => {
        const sheet = createDefaultStoryboardSheet();
        sheet.shots[0].videoPrompt = "推镜头";
        const md = exportStoryboardMarkdown("第一集", sheet.shots);
        expect(md).toContain("# 第一集（3 镜 · 18s）");
        expect(md).toContain("| 1 | 6s |");
    });
});
