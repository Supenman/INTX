import { type ReactNode, useState } from "react";
import { ConfigProvider, Switch } from "antd";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import i18n from "@/i18n";
import { type CanvasTheme } from "@/lib/canvas-theme";
import { computeMediaSize, inferMediaRatio, inferMediaScale, mediaRatioOptions, mediaScaleOptions, readMediaDimensions } from "@/lib/media-size";
import { resolveImageCapabilities, unsupportedImageFields } from "@/domain/provider/imageCapabilities";
import { resolveModelRequestConfig, resolveModelScript, type AiConfig } from "@/stores/use-config-store";

const qualityOptions = [
    { value: "auto", labelKey: "auto" },
    { value: "low", labelKey: "low" },
    { value: "medium", labelKey: "medium" },
    { value: "high", labelKey: "high" },
];
const scaleButtons = ["1k", "2k", "4k"] as const;
const quickCountButtons = [1, 2, 3] as const;
const DIMENSION_STEP = 16;

export const imageQualityOptions = qualityOptions.map((item) => ({ value: item.value, get label() { return i18n.t(`settingsPanels.common.${item.labelKey}`); } }));
export const imageAspectOptions = mediaRatioOptions.map((item) => ({ value: item.value, label: item.value === "auto" ? i18n.t("settingsPanels.common.auto") : item.value }));
export const imageScaleOptions = mediaScaleOptions.map((value) => ({ value, label: value === "auto" ? i18n.t("settingsPanels.common.auto") : value }));

type ImageSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "quality" | "size" | "count" | "background", value: string) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
    maxCount?: number;
    quickCount?: number;
};

export function ImageSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "space-y-3.5", maxCount = 15 }: ImageSettingsPanelProps) {
    const { t } = useTranslation();
    const [snapDimensionToStep, setSnapDimensionToStep] = useState(true);
    const [exactSizeOpen, setExactSizeOpen] = useState(false);
    const quality = qualityOptions.some((o) => o.value === config.quality) ? config.quality : "auto";
    const count = Math.max(1, Math.min(maxCount, Math.floor(Math.abs(Number(config.count)) || 1)));
    const activeSize = config.size || "16:9";
    const transparentBackground = config.background === "transparent";
    const selectedScale = inferMediaScale(activeSize);
    const selectedRatio = inferMediaRatio(activeSize, "16:9");
    const isAutoSize = activeSize === "auto" || (selectedScale === "auto" && selectedRatio === "auto");
    const dimensions = readMediaDimensions(activeSize, selectedScale, selectedRatio);
    const ratioTiles = mediaRatioOptions.filter((item) => item.value !== "auto");

    const requestConfig = resolveModelRequestConfig(config, config.model || config.imageModel);
    const capabilities = resolveImageCapabilities({
        apiFormat: requestConfig.apiFormat,
        baseUrl: requestConfig.baseUrl,
        hasScript: Boolean(resolveModelScript(config, config.model || config.imageModel)),
    });
    const qualityEnabled = capabilities.quality === "supported";
    const sizeEnabled = capabilities.size === "supported";
    const backgroundEnabled = capabilities.background === "supported";
    const unsupportedFields = unsupportedImageFields(capabilities).map((field) => t(`settingsPanels.image.capabilityFields.${field}`));

    const applySize = (scale: string, ratio: string) => onConfigChange("size", computeMediaSize(scale, ratio));
    const selectScale = (scale: string) => applySize(scale, selectedRatio === "auto" ? "16:9" : selectedRatio);
    const selectRatio = (ratio: string) => applySize(selectedScale, ratio);
    const updateDimension = (key: "width" | "height", value: number | null) => {
        const next = Math.max(1, Math.floor(value || dimensions[key] || 1024));
        const width = key === "width" ? next : dimensions.width;
        const height = key === "height" ? next : dimensions.height;
        onConfigChange("size", `${alignDimension(width, snapDimensionToStep)}x${alignDimension(height, snapDimensionToStep)}`);
    };
    const resetDefaults = () => {
        onConfigChange("quality", "auto");
        onConfigChange("background", "");
        onConfigChange("size", "16:9");
        onConfigChange("count", "1");
    };

    return (
        <ImageSettingsTheme theme={theme}>
            <div
                className={className}
                style={{ color: theme.node.text }}
                onMouseDown={(event) => {
                    event.stopPropagation();
                    if (event.target instanceof HTMLInputElement) return;
                    if (document.activeElement instanceof HTMLInputElement && event.currentTarget.contains(document.activeElement)) document.activeElement.blur();
                }}
            >
                {showTitle ? <div className="text-sm font-semibold">{t("settingsPanels.image.title")}</div> : null}
                {unsupportedFields.length ? (
                    <div className="rounded-lg px-2.5 py-1.5 text-[length:var(--fs-label)] leading-relaxed" style={{ background: theme.node.fill, color: theme.node.muted }}>
                        {t("settingsPanels.image.capabilityHint", { fields: unsupportedFields.join(t("imageReferences.separator")) })}
                    </div>
                ) : null}

                {/* 质量 */}
                <div className="flex flex-col gap-1.5">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.quality")}</SettingTitle>
                    <div className="grid grid-cols-4 gap-1 rounded-full p-1" style={{ background: theme.node.fill }}>
                        {qualityOptions.map((item) => {
                            const active = quality === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    disabled={!qualityEnabled}
                                    aria-pressed={active}
                                    className={`focus-ring h-7 rounded-full text-xs font-medium transition ${qualityEnabled ? "cursor-pointer" : "cursor-not-allowed opacity-45"}`}
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("quality", item.value)}
                                >
                                    {t(`settingsPanels.common.${item.labelKey}`)}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 透明背景 */}
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-xs font-medium" style={{ color: theme.node.text }}>{t("settingsPanels.image.transparent")}</div>
                        <div className="mt-0.5 text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                            {t("settingsPanels.image.transparentHint")}
                        </div>
                    </div>
                    <span className="shrink-0" onMouseDown={(event) => event.stopPropagation()}>
                        <Switch size="small" aria-label={t("settingsPanels.image.transparent")} checked={transparentBackground} disabled={!backgroundEnabled} onChange={(checked) => onConfigChange("background", checked ? "transparent" : "")} />
                    </span>
                </div>

                {/* 分辨率 */}
                <div className="flex flex-col gap-1.5">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.resolution")}</SettingTitle>
                    <div className="grid grid-cols-3 gap-1.5">
                        {scaleButtons.map((value) => {
                            const active = !isAutoSize && selectedScale === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    disabled={!sizeEnabled}
                                    aria-pressed={active}
                                    className={`focus-ring h-8 rounded-lg border text-xs font-medium uppercase transition ${sizeEnabled ? "cursor-pointer hover:opacity-90" : "cursor-not-allowed opacity-45"}`}
                                    style={{
                                        background: active ? theme.toolbar.activeBg : theme.node.fill,
                                        borderColor: active ? theme.node.activeStroke : "transparent",
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => selectScale(value)}
                                >
                                    {value.toUpperCase()}
                                </button>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        disabled={!sizeEnabled}
                        aria-pressed={selectedScale === "auto"}
                        className={`focus-ring h-8 w-full rounded-lg border text-xs font-medium transition ${sizeEnabled ? "cursor-pointer hover:opacity-90" : "cursor-not-allowed opacity-45"}`}
                        style={{
                            background: selectedScale === "auto" ? theme.toolbar.activeBg : theme.node.fill,
                            borderColor: selectedScale === "auto" ? theme.node.activeStroke : "transparent",
                            color: theme.node.text,
                        }}
                        onMouseDown={(event) => event.stopPropagation()}
                        onClick={() => applySize("auto", selectedRatio === "auto" ? "auto" : selectedRatio)}
                    >
                        {t("settingsPanels.image.autoSize")}
                    </button>
                </div>

                {/* 宽高比 */}
                <div className="space-y-2">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.aspectRatio")}</SettingTitle>
                    <div className="grid grid-cols-5 gap-1.5">
                        {ratioTiles.map((item) => {
                            const active = selectedRatio === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    disabled={!sizeEnabled}
                                    aria-pressed={active}
                                    className={`focus-ring flex h-12 flex-col items-center justify-center gap-1 rounded-xl border text-[length:var(--fs-label)] font-medium transition ${sizeEnabled ? "cursor-pointer hover:opacity-90" : "cursor-not-allowed opacity-45"}`}
                                    style={{
                                        borderColor: active ? theme.node.activeStroke : "transparent",
                                        background: active ? theme.toolbar.activeBg : theme.node.fill,
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => selectRatio(item.value)}
                                >
                                    <AspectIcon width={item.width} height={item.height} color={active ? theme.node.text : theme.node.muted} />
                                    <span>{item.value}</span>
                                </button>
                            );
                        })}
                    </div>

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
                        <div className="space-y-2 rounded-xl p-2.5" style={{ background: theme.node.fill }}>
                            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                                <DimensionInput prefix="W" value={dimensions.width} disabled={!sizeEnabled || selectedRatio === "auto"} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("width", value)} />
                                <span className="text-xs opacity-50">×</span>
                                <DimensionInput prefix="H" value={dimensions.height} disabled={!sizeEnabled || selectedRatio === "auto"} theme={theme} alignToStep={snapDimensionToStep} onChange={(value) => updateDimension("height", value)} />
                            </div>
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span className="text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                                    {t("settingsPanels.image.align16")}
                                </span>
                                <span title={t("settingsPanels.image.align16Hint")} onMouseDown={(event) => event.stopPropagation()}>
                                    <Switch size="small" aria-label={t("settingsPanels.image.align16")} checked={snapDimensionToStep} disabled={!sizeEnabled} onChange={setSnapDimensionToStep} />
                                </span>
                            </div>
                        </div>
                    ) : null}
                </div>

                {/* 生成张数：单行 1 / 2 / 3 / 输入 */}
                <div className="flex flex-col gap-1.5">
                    <SettingTitle color={theme.node.muted}>{t("settingsPanels.image.count")}</SettingTitle>
                    <div className="grid grid-cols-4 gap-1.5">
                        {quickCountButtons.map((value) => {
                            const active = count === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-8 cursor-pointer rounded-full border text-xs font-medium transition hover:opacity-90"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        borderColor: active ? theme.node.activeStroke : theme.toolbar.border,
                                        color: theme.node.text,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("count", String(value))}
                                >
                                    {value}
                                </button>
                            );
                        })}
                        <CountInput value={count} max={maxCount} label={t("settingsPanels.image.count")} theme={theme} onChange={(value) => onConfigChange("count", String(value || 1))} />
                    </div>
                    {capabilities.separateRequestsForCount ? (
                        <div className="text-[length:var(--fs-label)] leading-relaxed" style={{ color: theme.node.muted }}>
                            {t("settingsPanels.image.capabilityCountHint")}
                        </div>
                    ) : null}
                </div>

                <SettingsFooter theme={theme} onReset={resetDefaults} />
            </div>
        </ImageSettingsTheme>
    );
}

export function SettingsFooter({ theme, onReset }: { theme: CanvasTheme; onReset: () => void }) {
    const { t } = useTranslation();
    return (
        <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: theme.toolbar.border }}>
            <span style={{ color: theme.node.muted }}>{t("settingsPanels.common.autoSavedDefault")}</span>
            <button
                type="button"
                className="cursor-pointer font-medium transition hover:opacity-80"
                style={{ color: theme.node.text }}
                onMouseDown={(event) => event.stopPropagation()}
                onClick={onReset}
            >
                {t("settingsPanels.common.resetDefaults")}
            </button>
        </div>
    );
}

export function ImageSettingsTheme({ theme, children }: { theme: CanvasTheme; children: ReactNode }) {
    return (
        <ConfigProvider
            theme={{
                token: { colorBgContainer: theme.toolbar.panel, colorBgElevated: theme.toolbar.panel, colorBorder: theme.node.stroke, colorPrimary: theme.node.activeStroke, colorText: theme.node.text, colorTextLightSolid: theme.node.panel },
                components: {
                    Button: { defaultBg: theme.toolbar.panel, defaultBorderColor: theme.node.stroke, defaultColor: theme.node.text },
                    Slider: { railBg: theme.node.stroke, railHoverBg: theme.node.stroke, trackBg: theme.node.activeStroke, handleColor: theme.node.text, handleActiveColor: theme.node.text },
                },
            }}
        >
            {children}
        </ConfigProvider>
    );
}

export function imageQualityLabel(value: string) {
    return qualityOptions.some((item) => item.value === value) ? i18n.t(`settingsPanels.common.${value}`) : value;
}

export function imageSizeLabel(size: string) {
    const scale = inferMediaScale(size);
    const ratio = inferMediaRatio(size, "16:9");
    if (ratio === "auto" || size === "auto") return i18n.t("settingsPanels.common.auto");
    if (scale === "auto") return ratio;
    return `${scale.toUpperCase()} · ${ratio}`;
}

function DimensionInput({ prefix, value, disabled, theme, alignToStep, onChange }: { prefix: string; value: number; disabled: boolean; theme: CanvasTheme; alignToStep: boolean; onChange: (value: number | null) => void }) {
    const commit = (input: HTMLInputElement) => {
        const next = alignDimension(Math.max(1, Math.floor(Number(input.value) || value || 1024)), alignToStep);
        input.value = String(next);
        onChange(next);
    };

    return (
        <label className="flex h-8 overflow-hidden rounded-lg border text-xs" style={{ borderColor: theme.toolbar.border, background: theme.toolbar.panel, color: theme.node.text, opacity: disabled ? 0.5 : 1 }}>
            <span className="grid w-7 place-items-center text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                {prefix}
            </span>
            <input
                type="number"
                min={1}
                disabled={disabled}
                className="min-w-0 flex-1 bg-transparent px-1.5 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={value || ""}
                key={`${prefix}-${value}`}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function CountInput({ value, max, label, theme, onChange }: { value: number; max: number; label: string; theme: CanvasTheme; onChange: (value: number | null) => void }) {
    const { t } = useTranslation();
    const isCustom = value > 3;
    const commit = (input: HTMLInputElement) => {
        const parsed = Math.floor(Number(input.value));
        if (!parsed) return;
        const next = Math.max(1, Math.min(max, parsed));
        input.value = String(next);
        onChange(next);
    };

    return (
        <label
            className="flex h-8 w-full overflow-hidden rounded-full border text-xs"
            style={{
                background: isCustom ? theme.toolbar.activeBg : theme.node.fill,
                borderColor: isCustom ? theme.node.activeStroke : "transparent",
                color: theme.node.text,
            }}
        >
            <input
                type="number"
                aria-label={label}
                min={1}
                max={max}
                placeholder={t("settingsPanels.common.inputPlaceholder")}
                className="min-w-0 flex-1 bg-transparent px-2 text-center text-xs outline-none placeholder:text-muted-foreground [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                defaultValue={isCustom ? value : ""}
                key={isCustom ? value : "custom"}
                onBlur={(event) => commit(event.currentTarget)}
                onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                }}
                onMouseDown={(event) => event.stopPropagation()}
            />
        </label>
    );
}

function SettingTitle({ color, children }: { color: string; children: ReactNode }) {
    return (
        <div className="text-xs font-medium" style={{ color }}>
            {children}
        </div>
    );
}

function AspectIcon({ width, height, color }: { width: number; height: number; color: string }) {
    if (!width || !height) return null;
    const scale = 15 / Math.max(width, height);
    return <span className="block rounded-xs border" style={{ width: Math.max(6, Math.round(width * scale)), height: Math.max(6, Math.round(height * scale)), borderColor: color }} />;
}

function alignDimension(value: number, enabled: boolean) {
    if (!enabled) return Math.max(1, Math.floor(value));
    return Math.max(DIMENSION_STEP, Math.round(value / DIMENSION_STEP) * DIMENSION_STEP);
}
