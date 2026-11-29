import { describe, expect, it } from "vitest";

import {
    deleteWorkflowPreset,
    findMatchingWorkflowPreset,
    loadWorkflowPresets,
    saveWorkflowPreset,
} from "./workflow-presets";

function createMemoryStorage() {
    const map = new Map<string, string>();
    return {
        getItem: (key: string) => map.get(key) ?? null,
        setItem: (key: string, value: string) => {
            map.set(key, value);
        },
    };
}

describe("workflow-presets", () => {
    it("saves, loads, overwrites by name, and deletes presets per workflow model", () => {
        const storage = createMemoryStorage();
        const modelA = "local-comfyui:moss_t2i";
        const modelB = "local-comfyui:flux_dev";

        expect(loadWorkflowPresets(modelA, storage)).toEqual([]);

        const afterFirst = saveWorkflowPreset(modelA, "写实精修", { steps: 28, cfg: 3.5, sampler: "dpmpp_2m" }, storage);
        expect(afterFirst).toHaveLength(1);
        expect(afterFirst[0].name).toBe("写实精修");
        expect(afterFirst[0].values).toEqual({ steps: 28, cfg: 3.5, sampler: "dpmpp_2m" });

        // Isolated per workflow model
        expect(loadWorkflowPresets(modelB, storage)).toEqual([]);

        // Overwrite existing preset with the same name (case-insensitive trimmed)
        const afterOverwrite = saveWorkflowPreset(modelA, "  写实精修  ", { steps: 32, cfg: 4 }, storage);
        expect(afterOverwrite).toHaveLength(1);
        expect(afterOverwrite[0].id).toBe(afterFirst[0].id);
        expect(afterOverwrite[0].values).toEqual({ steps: 32, cfg: 4 });

        // Add second preset and delete the first
        const afterSecond = saveWorkflowPreset(modelA, "快速草图", { steps: 8, cfg: 1.5 }, storage);
        expect(afterSecond).toHaveLength(2);

        const afterDelete = deleteWorkflowPreset(modelA, afterFirst[0].id, storage);
        expect(afterDelete).toHaveLength(1);
        expect(afterDelete[0].name).toBe("快速草图");
    });

    it("matches the active preset across configured field keys", () => {
        const storage = createMemoryStorage();
        const model = "local-comfyui:moss_t2i";
        saveWorkflowPreset(model, "快速草图", { steps: 8, cfg: 1.5 }, storage);
        const presets = saveWorkflowPreset(model, "高质量", { steps: 30, cfg: 4 }, storage);

        const matched = findMatchingWorkflowPreset(presets, { steps: 30, cfg: 4 }, ["steps", "cfg", "sampler"]);
        expect(matched?.name).toBe("高质量");

        const unmatched = findMatchingWorkflowPreset(presets, { steps: 30, cfg: 5 }, ["steps", "cfg", "sampler"]);
        expect(unmatched).toBeNull();
    });
});
