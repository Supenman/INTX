import { useTranslation } from "react-i18next";

import i18n from "@/i18n";
import { ImageSettingsTheme, SettingsFooter } from "@/components/image-settings-panel";
import { type CanvasTheme } from "@/lib/canvas-theme";
import type { AiConfig, ReasoningEffort } from "@/stores/use-config-store";

const reasoningEffortOptions: ReasoningEffort[] = ["auto", "low", "medium", "high", "xhigh"];

type TextSettingsPanelProps = {
    config: AiConfig;
    onConfigChange: (key: "reasoningEffort", value: ReasoningEffort) => void;
    theme: CanvasTheme;
    showTitle?: boolean;
    className?: string;
};

export function TextSettingsPanel({ config, onConfigChange, theme, showTitle = true, className = "space-y-3.5" }: TextSettingsPanelProps) {
    const { t } = useTranslation();
    return (
        <ImageSettingsTheme theme={theme}>
            <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
                {showTitle ? <div className="text-sm font-semibold">{t("settingsPanels.text.title")}</div> : null}
                <div className="flex flex-col gap-1.5">
                    <div className="text-xs font-medium" style={{ color: theme.node.muted }}>
                        {t("settingsPanels.text.reasoning")}
                    </div>
                    <div className="grid grid-cols-5 gap-1 rounded-full p-1" style={{ background: theme.node.fill }}>
                        {reasoningEffortOptions.map((value) => {
                            const active = config.reasoningEffort === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    aria-pressed={active}
                                    className="focus-ring h-7 cursor-pointer rounded-full px-1 text-xs font-medium transition"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                    onMouseDown={(event) => event.stopPropagation()}
                                    onClick={() => onConfigChange("reasoningEffort", value)}
                                >
                                    {t(`settingsPanels.common.${value}`)}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <SettingsFooter theme={theme} onReset={() => onConfigChange("reasoningEffort", "auto")} />
            </div>
        </ImageSettingsTheme>
    );
}

export function reasoningEffortLabel(value: ReasoningEffort) {
    return reasoningEffortOptions.includes(value) ? i18n.t(`settingsPanels.common.${value}`) : value;
}
