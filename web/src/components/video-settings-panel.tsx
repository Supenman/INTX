import { type ReactNode, useState } from "react";
import { Slider } from "antd";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import i18n from "@/i18n";
import { ImageSettingsTheme, SettingsFooter } from "@/components/image-settings-panel";
import { type CanvasTheme } from "@/lib/canvas-theme";
import { clampVideoSeconds, computeVideoSize, inferVideoRatio, parseVideoResolution, readVideoDimensions, telaVideoSpec, VIDEO_SECONDS_MAX, VIDEO_SECONDS_MIN, videoRatioOptions } from "@/lib/media-size";
import { telaProfileFor, TELA_VIDEO_MODEL, type AiConfig } from "@/stores/use-config-store";

const resolutionOptions = [
    { value: "480", label: "480p" },
    { value: "720", label: "720p" },
    { value: "1080", label: "1080p" },
];
const videoModeOptions = [
    { value: "frames", labelKey: "frames" },
    { value: "reference", labelKey: "reference" },
];

export const videoResolutionOptions = resolutionOptions.map((item) => ({ value: item.value, label: item.label }));
export const videoSizeOptions = videoRatioOptions.map((item) => ({ value: item.value, get label() { return item.value === "auto" ? i18n.t("settingsPanels.common.auto") : item.value; } }));
export const videoSecondsRange = { min: VIDEO_SECONDS_MIN, max: VIDEO_SECONDS_MAX };

type VideoSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "vquality" | "size" | "videoSeconds" | "videoGenerateAudio" | "videoWatermark" | "videoMode", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function VideoSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "space-y-3.5" }: VideoSettingsPanelProps) {
    const { t } = useTranslation();
    const [exactSizeOpen, setExactSizeOpen] = useState(false);
    const seconds = Number(clampVideoSeconds(config.videoSeconds || "6"));
    const telaProfile = telaProfileFor(config, config.model);
    const isTela = config.model === TELA_VIDEO_MODEL || Boolean(telaProfile);
    const videoMode = isTela ? telaProfile?.mode ?? "frames" : normalizeVideoModeValue(config.videoMode);
    const resolution = parseVideoResolution(config.vquality);
    const selectedRatio = inferVideoRatio(config.size || "16:9");
    const dimensions = readVideoDimensions(config.size || "16:9", resolution, selectedRatio);
    const telaOutput = isTela ? telaVideoSpec(selectedRatio === "auto" ? null : `${dimensions.width}x${dimensions.height}`, String(seconds)) : null;
    const ratioTiles = videoRatioOptions.filter((item) => item.value !== "auto");

    const applySize = (nextResolution: string, ratio: string) => {
        onConfigChange("vquality", nextResolution);
        onConfigChange("size", computeVideoSize(nextResolution, ratio));
    };
    const selectResolution = (nextResolution: string) => {
        if (selectedRatio === "auto") onConfigChange("vquality", nextResolution);
        else applySize(nextResolution, selectedRatio);
    };
    const resetDefaults = () => {
        onConfigChange("vquality", "720");
        onConfigChange("size", "16:9");
        onConfigChange("videoSeconds", "6");
        onConfigChange("videoMode", "frames");
    };

    return (
        <ImageSettingsTheme theme={theme}>
            <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
                {showTitle ? <div className="text-sm font-semibold">{t("settingsPanels.video.title")}</div> : null}

                {/* 清晰度 */}
                <SettingGroup title={t("settingsPanels.video.quality")} color={theme.node.muted}>
                    <div className="grid grid-cols-4 gap-1.5">
                        {resolutionOptions.map((item) => {
                            const active = resolution === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-8 cursor-pointer rounded-lg border text-xs font-medium transition hover:opacity-90"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : theme.node.fill,
                                        borderColor: active ? theme.node.activeStroke : "transparent",
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => selectResolution(item.value)}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                        <ResolutionInput value={resolution} theme={theme} onChange={selectResolution} />
                    </div>
                </SettingGroup>

                {/* 宽高比 */}
                <SettingGroup title={t("settingsPanels.video.ratio")} color={theme.node.muted}>
                    <div className="grid grid-cols-3 gap-1.5">
                        {ratioTiles.map((item) => {
                            const active = selectedRatio === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border text-[length:var(--fs-label)] font-medium transition hover:opacity-90"
                                    style={{
                                        borderColor: active ? theme.node.activeStroke : "transparent",
                                        background: active ? theme.toolbar.activeBg : theme.node.fill,
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => applySize(resolution, item.value)}
                                >
                                    <SizePreview width={item.width} height={item.height} color={active ? theme.node.text : theme.node.muted} />
                                    <span>{item.value}</span>
                                </button>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        aria-pressed={selectedRatio === "auto"}
                        className="focus-ring h-8 w-full cursor-pointer rounded-lg border text-xs font-medium transition hover:opacity-90"
                        style={{
                            background: selectedRatio === "auto" ? theme.toolbar.activeBg : theme.node.fill,
                            borderColor: selectedRatio === "auto" ? theme.node.activeStroke : "transparent",
                            color: theme.node.text,
                        }}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={() => applySize(resolution, "auto")}
                    >
                        {t("settingsPanels.image.autoSize")}
                    </button>

                    <div className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs tabular-nums" style={{ background: theme.node.fill, color: theme.node.muted }}>
                        <span>{selectedRatio === "auto" ? t("settingsPanels.common.auto") : selectedRatio} · {dimensions.width} × {dimensions.height} px</span>
                    </div>

                    <button
                        type="button"
                        className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-1 py-1 text-xs transition hover:opacity-90"
                        style={{ color: theme.node.muted }}
                        aria-expanded={exactSizeOpen}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={() => setExactSizeOpen((value) => !value)}
                    >
                        <ChevronRight className={`size-3.5 transition-transform ${exactSizeOpen ? "rotate-90" : ""}`} />
                        <span>{t("settingsPanels.image.customSizeToggle")}</span>
                    </button>

                    {exactSizeOpen ? (
                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-xl p-2.5" style={{ background: theme.node.fill }}>
                            <DimensionInput prefix="W" value={dimensions.width} disabled={selectedRatio === "auto"} theme={theme} onChange={(value) => updateDimension("width", value, dimensions, onConfigChange)} />
                            <span className="text-xs opacity-50">×</span>
                            <DimensionInput prefix="H" value={dimensions.height} disabled={selectedRatio === "auto"} theme={theme} onChange={(value) => updateDimension("height", value, dimensions, onConfigChange)} />
                        </div>
                    ) : null}
                </SettingGroup>

                {/* 时长 */}
                <SettingGroup title={t("settingsPanels.video.seconds")} color={theme.node.muted}>
                    <div className="flex items-center gap-3" onMouseDown={(event) => event.stopPropagation()}>
                        <Slider ariaLabelForHandle={t("settingsPanels.video.seconds")} className="min-w-0 flex-1" min={VIDEO_SECONDS_MIN} max={VIDEO_SECONDS_MAX} step={1} value={seconds} onChange={(value) => onConfigChange("videoSeconds", String(Array.isArray(value) ? value[0] : value))} />
                        <SecondsInput value={seconds} label={t("settingsPanels.video.seconds")} theme={theme} onCommit={(value) => onConfigChange("videoSeconds", String(value))} />
                        <span className="shrink-0 text-xs" style={{ color: theme.node.muted }}>s</span>
                    </div>
                </SettingGroup>

                {!isTela && <SettingGroup title={t("settingsPanels.video.mode")} color={theme.node.muted}>
                    <div className="grid grid-cols-2 gap-1 rounded-full p-1" style={{ background: theme.node.fill }}>
                        {videoModeOptions.map((item) => {
                            const active = videoMode === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-7 cursor-pointer rounded-full text-xs font-medium transition"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("videoMode", item.value)}
                                >
                                    {t(`settingsPanels.video.modes.${item.labelKey}`)}
                                </button>
                            );
                        })}
                    </div>
                </SettingGroup>}

                {telaOutput && (
                    <p className="text-xs" style={{ color: theme.node.muted }}>
                        {videoMode === "frames" ? "Tela FL2VA 支持文生视频、单首帧和首尾帧。" : "Tela Ref2VA 支持多张图片，以及各一条参考视频和音频。"} 实际输出 {telaOutput.width} × {telaOutput.height}，约 {(telaOutput.frames / 24).toFixed(2)} 秒。
                    </p>
                )}
                <SettingsFooter theme={theme} onReset={resetDefaults} />
            </div>
        </ImageSettingsTheme>
    );
}

export function videoResolutionLabel(value: string) {
    return `${parseVideoResolution(value)}p`;
}

export function videoSizeLabel(value: string) {
    const ratio = inferVideoRatio(value);
    return ratio === "auto" ? i18n.t("settingsPanels.video.adaptive") : ratio;
}

export function videoSecondsLabel(value: string) {
    if (String(value).trim() === "-1") return i18n.t("settingsPanels.video.smart");
    return `${value || "6"}s`;
}

export function videoModeLabel(value: string) {
    return i18n.t(`settingsPanels.video.modes.${normalizeVideoModeValue(value)}`);
}

export function normalizeVideoModeValue(value: string | undefined) {
    return value === "reference" ? "reference" : "frames";
}

export function normalizeVideoSizeValue(value: string, resolution = "720") {
    if (value === "auto") return "auto";
    if (/^\d+x\d+$/.test(value || "")) return value;
    const ratio = inferVideoRatio(value);
    return ratio === "auto" ? "auto" : computeVideoSize(resolution, ratio);
}

export function normalizeVideoResolutionValue(value: string) {
    return parseVideoResolution(value);
}

function updateDimension(key: "width" | "height", value: number | null, dimensions: { width: number; height: number }, onConfigChange: VideoSettingsPanelProps["onConfigChange"]) {
    const next = Math.max(1, Math.floor(value || dimensions[key] || 720));
    onConfigChange("size", `${key === "width" ? next : dimensions.width}x${key === "height" ? next : dimensions.height}`);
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

function ResolutionInput({ value, theme, onChange }: { value: string; theme: CanvasTheme; onChange: (value: string) => void }) {
    const { t } = useTranslation();
    return (
        <label className="flex h-8 w-full overflow-hidden rounded-lg border border-dashed text-xs" title={t("settingsPanels.video.customQuality")} aria-label={t("settingsPanels.video.customQuality")} style={{ borderColor: theme.toolbar.border, background: theme.node.fill, color: theme.node.text }}>
            <input type="number" min={1} className="min-w-0 flex-1 bg-transparent px-2 text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" value={value} onChange={(event) => onChange(event.target.value)} onMouseDown={(event) => event.stopPropagation()} />
            <span className="grid w-5 place-items-center pr-1 text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                p
            </span>
        </label>
    );
}

function SecondsInput({ value, label, theme, onCommit }: { value: number; label: string; theme: CanvasTheme; onCommit: (value: number) => void }) {
    const commit = (input: HTMLInputElement) => {
        const next = Number(clampVideoSeconds(input.value));
        input.value = String(next);
        onCommit(next);
    };

    return (
        <label className="flex h-8 w-14 shrink-0 overflow-hidden rounded-full border text-xs" style={{ borderColor: theme.toolbar.border, background: theme.node.fill, color: theme.node.text }}>
            <input
                type="number"
                aria-label={label}
                min={VIDEO_SECONDS_MIN}
                max={VIDEO_SECONDS_MAX}
                className="min-w-0 flex-1 bg-transparent px-2 text-center outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={value}
                key={value}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function DimensionInput({ prefix, value, disabled, theme, onChange }: { prefix: string; value: number; disabled: boolean; theme: CanvasTheme; onChange: (value: number | null) => void }) {
    return (
        <label className="flex h-8 overflow-hidden rounded-lg border text-xs" style={{ borderColor: theme.toolbar.border, background: theme.toolbar.panel, color: theme.node.text, opacity: disabled ? 0.5 : 1 }}>
            <span className="grid w-7 place-items-center text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                {prefix}
            </span>
            <input type="number" min={1} disabled={disabled} className="min-w-0 flex-1 bg-transparent px-1.5 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" value={value || ""} onChange={(event) => onChange(Number(event.target.value) || null)} onMouseDown={(event) => event.stopPropagation()} />
        </label>
    );
}

function SizePreview({ width, height, color }: { width: number; height: number; color: string }) {
    if (!width || !height) return null;
    const scale = 15 / Math.max(width, height);
    return <span className="block rounded-xs border" style={{ width: Math.max(6, Math.round(width * scale)), height: Math.max(6, Math.round(height * scale)), borderColor: color }} />;
}
