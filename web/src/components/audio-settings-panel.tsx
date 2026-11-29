import { type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ImageSettingsTheme, SettingsFooter } from "@/components/image-settings-panel";
import { audioFormatOptions, audioSpeedLabel, audioVoiceOptions, normalizeAudioFormatValue, normalizeAudioSpeedValue, normalizeAudioVoiceValue } from "@/lib/audio-generation";
import { type CanvasTheme } from "@/lib/canvas-theme";
import type { AiConfig } from "@/stores/use-config-store";

const speedOptions = ["0.75", "1", "1.25", "1.5"];

type AudioSettingKey = "audioVoice" | "audioFormat" | "audioSpeed" | "audioInstructions";

type AudioSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: AudioSettingKey, value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function AudioSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "space-y-3.5" }: AudioSettingsPanelProps) {
    const { t } = useTranslation();
    const voice = normalizeAudioVoiceValue(config.audioVoice);
    const format = normalizeAudioFormatValue(config.audioFormat);
    const speed = normalizeAudioSpeedValue(config.audioSpeed);

    const resetDefaults = () => {
        onConfigChange("audioVoice", "alloy");
        onConfigChange("audioFormat", "mp3");
        onConfigChange("audioSpeed", "1");
        onConfigChange("audioInstructions", "");
    };

    return (
        <ImageSettingsTheme theme={theme}>
            <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
                {showTitle ? <div className="text-sm font-semibold">{t("settingsPanels.audio.title")}</div> : null}

                <SettingGroup title={t("settingsPanels.audio.voice")} color={theme.node.muted}>
                    <div className="grid grid-cols-3 gap-1.5">
                        {audioVoiceOptions.map((item) => {
                            const active = voice === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-8 cursor-pointer rounded-lg border px-2 text-xs font-medium transition hover:opacity-90"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : theme.node.fill,
                                        borderColor: active ? theme.node.activeStroke : "transparent",
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("audioVoice", item.value)}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                    </div>
                </SettingGroup>

                <SettingGroup title={t("settingsPanels.audio.format")} color={theme.node.muted}>
                    <div className="grid grid-cols-3 gap-1 rounded-full p-1" style={{ background: theme.node.fill }}>
                        {audioFormatOptions.map((item) => {
                            const active = format === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-7 cursor-pointer rounded-full px-2 text-xs font-medium transition"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("audioFormat", item.value)}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                    </div>
                </SettingGroup>

                <SettingGroup title={t("settingsPanels.audio.speed")} color={theme.node.muted}>
                    <div className="grid grid-cols-4 gap-1 rounded-full p-1" style={{ background: theme.node.fill }}>
                        {speedOptions.map((value) => {
                            const active = speed === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-7 cursor-pointer rounded-full px-2 text-xs font-medium transition"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("audioSpeed", value)}
                                >
                                    {audioSpeedLabel(value)}
                                </button>
                            );
                        })}
                    </div>
                    <input
                        type="number"
                        aria-label={t("settingsPanels.audio.speed")}
                        min={0.25}
                        max={4}
                        step={0.05}
                        className="h-8 w-full rounded-lg border bg-transparent px-3 text-center text-xs outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        style={{ borderColor: theme.toolbar.border, background: theme.node.fill, color: theme.node.text, WebkitTextFillColor: theme.node.text }}
                        value={config.audioSpeed || "1"}
                        onChange={(event) => onConfigChange("audioSpeed", event.target.value)}
                        onBlur={(event) => onConfigChange("audioSpeed", normalizeAudioSpeedValue(event.target.value))}
                        onMouseDown={(event) => event.stopPropagation()}
                    />
                </SettingGroup>

                <SettingGroup title={t("settingsPanels.audio.instructions")} color={theme.node.muted}>
                    <textarea
                        value={config.audioInstructions || ""}
                        placeholder={t("settingsPanels.audio.instructionsPlaceholder")}
                        className="thin-scrollbar h-16 w-full resize-none rounded-xl border px-3 py-2 text-xs leading-5 outline-none"
                        style={{ borderColor: theme.toolbar.border, background: theme.node.fill, color: theme.node.text }}
                        onChange={(event) => onConfigChange("audioInstructions", event.target.value)}
                        onMouseDown={(event) => event.stopPropagation()}
                    />
                </SettingGroup>

                <SettingsFooter theme={theme} onReset={resetDefaults} />
            </div>
        </ImageSettingsTheme>
    );
}

function SettingGroup({ title, color, children }: { title: string; color: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-1.5">
            <div className="text-xs font-medium" style={{ color }}>
                {title}
            </div>
            {children}
        </div>
    );
}
