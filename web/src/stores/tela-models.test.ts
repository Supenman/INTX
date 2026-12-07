import { expect, it, vi } from "vitest";

it("restores all built-in Tela generation types from beta.11 settings without a preset", async () => {
    vi.stubGlobal("isTauri", true);
    const localStorage = {
        getItem: (key: string) => key === "infinite-canvas:ai_config_store"
            ? JSON.stringify({ state: { config: { telaModelsDir: "F:/models", videoModel: "local-tela::h3-fl2va" } }, version: 0 })
            : null,
        setItem: vi.fn(),
    };
    vi.stubGlobal("localStorage", localStorage);
    vi.stubGlobal("window", { localStorage });
    try {
        const { selectableModelsByCapability, telaVideoModelFor, useConfigStore } = await import("./use-config-store");
        const { config, configureTela } = useConfigStore.getState();
        const models = selectableModelsByCapability(config, "video").filter((model) => model.startsWith("local-tela::"));
        expect(models.map((model) => telaVideoModelFor(config, model))).toEqual([
            expect.objectContaining({ mode: "frames", imageCount: 0 }),
            expect.objectContaining({ mode: "frames", imageCount: 1 }),
            expect.objectContaining({ mode: "frames", imageCount: 2 }),
            expect.objectContaining({ mode: "reference" }),
        ]);
        expect(config.videoModel).toBe("local-tela::h3-fl2va");
        expect(useConfigStore.getState().isAiConfigReady(config, config.videoModel)).toBe(true);
        configureTela("F:/models", { frames: true, reference: false }, {});
        const channel = useConfigStore.getState().config.channels.find(({ id }) => id === "local-tela");
        expect(channel?.models.map(({ label }) => label)).toEqual([
            "H3 · 文生视频", "H3 · 单首帧", "H3 · 首尾帧", "H3 · 多参考（待配置）",
        ]);
    } finally {
        vi.unstubAllGlobals();
    }
});
