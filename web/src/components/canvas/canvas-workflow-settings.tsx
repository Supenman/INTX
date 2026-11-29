import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Input, InputNumber, Select, Tooltip } from "antd";
import { BookmarkPlus, Check, Dices, ExternalLink, RefreshCw, RotateCcw, Settings2, Trash2, X } from "lucide-react";
import { openNativeComfyWindow } from "@/lib/comfyui/native-window";
import {
    deleteWorkflowPreset,
    findMatchingWorkflowPreset,
    loadWorkflowPresets,
    saveWorkflowPreset,
    type WorkflowPreset,
} from "@/lib/comfyui/workflow-presets";
import { useTranslation } from "react-i18next";
import { resolvePopoverPosition } from "@/lib/canvas/popover-position";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { DEFAULT_COMFYUI_BASE_URL } from "@/services/api/comfyui-direct";
import { getCachedComfyObjectInfo, resolveLiveFieldOptions } from "@/services/api/comfyui-object-info-cache";
import { LOCAL_COMFY_CHANNEL_ID, modelWorkflowOf, resolveModelChannel, type AiConfig } from "@/stores/use-config-store";
import type { WorkflowValues, WorkflowValue } from "@/types/comfy-workflow";

function formatDefaultValue(value: WorkflowValue | undefined): string {
    if (value === undefined) return "";
    if (typeof value === "number" && Number.isFinite(value)) return String(Number(value.toPrecision(12)));
    return String(value);
}

export function CanvasWorkflowSettings({ config, onChange, onOpenChange }: { config: AiConfig; onChange: (values: WorkflowValues) => void; onOpenChange?: (open: boolean) => void }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { buttonRef, panelRef, panelProps, open, setOpen, buttonRect, anchorRect, buttonWidth, panelHeight, layer } = useAnchoredPopover({ onOpenChange, label: t("settingsPanels.workflow.title") });
    const workflow = modelWorkflowOf(config, config.model);
    const channel = resolveModelChannel(config, config.model);
    const isDirectComfy = Boolean(workflow?.direct || channel?.id === LOCAL_COMFY_CHANNEL_ID);
    const comfyBaseUrl = (channel?.baseUrl || config.comfyBaseUrl || DEFAULT_COMFYUI_BASE_URL).trim();
    const comfyApiKey = channel?.apiKey || config.comfyApiKey;
    const [objectInfo, setObjectInfo] = useState<Record<string, unknown> | undefined>(undefined);
    const [refreshingInfo, setRefreshingInfo] = useState(false);
    const [presets, setPresets] = useState<WorkflowPreset[]>([]);
    const [savingPreset, setSavingPreset] = useState(false);
    const [presetName, setPresetName] = useState("");

    useEffect(() => {
        if (!open) return;
        setPresets(loadWorkflowPresets(config.model));
        setSavingPreset(false);
        setPresetName("");
    }, [config.model, open]);

    useEffect(() => {
        if (!open || !isDirectComfy) return;
        let cancelled = false;
        void getCachedComfyObjectInfo(comfyBaseUrl, { apiKey: comfyApiKey, proxyMode: channel?.proxyMode ?? "direct" }).then((info) => {
            if (!cancelled && info) setObjectInfo(info);
        });
        return () => {
            cancelled = true;
        };
    }, [channel?.proxyMode, comfyApiKey, comfyBaseUrl, isDirectComfy, open]);

    const handleRefreshObjectInfo = async () => {
        if (!isDirectComfy || refreshingInfo) return;
        setRefreshingInfo(true);
        try {
            const info = await getCachedComfyObjectInfo(comfyBaseUrl, {
                apiKey: comfyApiKey,
                proxyMode: channel?.proxyMode ?? "direct",
                forceRefresh: true,
            });
            if (info) setObjectInfo(info);
        } finally {
            setRefreshingInfo(false);
        }
    };

    const values = config.workflowValues?.[config.model] || {};
    const fields = useMemo(
        () => workflow?.fields.filter((field) => !field.media && field.from !== "prompt" && field.from !== "count") || [],
        [workflow?.fields],
    );
    const fieldKeys = useMemo(() => fields.map((field) => field.key), [fields]);
    const activePreset = useMemo(() => findMatchingWorkflowPreset(presets, values, fieldKeys), [fieldKeys, presets, values]);
    const activeValueCount = fields.filter(
        (field) => values[field.key] !== undefined && !Object.is(values[field.key], field.default),
    ).length;
    const summary = activePreset ? activePreset.name : activeValueCount ? t("settingsPanels.workflow.summary", { count: activeValueCount }) : "";

    const update = (key: string, value: WorkflowValue | null | undefined) => {
        const next = { ...values };
        if (value === null || value === undefined) delete next[key];
        else next[key] = value;
        onChange({ ...config.workflowValues, [config.model]: next });
    };

    const applyPreset = (presetId: string | undefined) => {
        if (!presetId) {
            onChange({ ...config.workflowValues, [config.model]: {} });
            return;
        }
        const target = presets.find((item) => item.id === presetId);
        if (!target) return;
        onChange({ ...config.workflowValues, [config.model]: { ...target.values } });
    };

    const commitSavePreset = () => {
        const trimmed = presetName.trim();
        if (!trimmed) return;
        const next = saveWorkflowPreset(config.model, trimmed, values);
        setPresets(next);
        setSavingPreset(false);
        setPresetName("");
    };

    const removeActivePreset = () => {
        if (!activePreset) return;
        setPresets(deleteWorkflowPreset(config.model, activePreset.id));
    };

    const resetAllFields = () => {
        onChange({ ...config.workflowValues, [config.model]: {} });
    };

    const position = buttonRect ? resolvePopoverPosition({ buttonRect, anchorRect, placement: "topLeft", width: 340, panelHeight, viewport: { width: window.innerWidth, height: window.innerHeight } }) : null;
    const panel = open && position ? createPortal(
        <div
            ref={panelRef}
            {...panelProps}
            data-canvas-no-zoom
            data-node-settings-panel
            className="thin-scrollbar fixed space-y-3 overflow-y-auto rounded-[var(--r-xl)] border p-4 shadow-[var(--shadow-lg)] backdrop-blur-xl"
            style={{ ...position, zIndex: layer, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text, boxShadow: "var(--shadow-lg), var(--hairline)", overscrollBehavior: "contain" }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <div className="flex items-start justify-between gap-2">
                <p className="text-xs leading-relaxed" style={{ color: theme.node.muted }}>{t("settingsPanels.workflow.hint")}</p>
                {isDirectComfy ? (
                    <div className="flex shrink-0 items-center gap-1">
                        <Tooltip title={t("config.comfyuiDirect.openNativeEdit")}>
                            <button
                                type="button"
                                onClick={() => void openNativeComfyWindow(comfyBaseUrl)}
                                aria-label={t("config.comfyuiDirect.openNativeEdit")}
                                className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            >
                                <ExternalLink className="size-3.5" />
                            </button>
                        </Tooltip>
                        <Tooltip title={t("config.comfyui.refresh")}>
                            <button
                                type="button"
                                onClick={() => void handleRefreshObjectInfo()}
                                aria-label={t("config.comfyui.refresh")}
                                className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            >
                                <RefreshCw className={`size-3.5 ${refreshingInfo ? "animate-spin" : ""}`} />
                            </button>
                        </Tooltip>
                    </div>
                ) : null}
            </div>
            {fields.length > 0 ? (
                <div className="space-y-1.5 rounded-lg border p-2" style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}>
                    <div className="flex items-center gap-1.5">
                        <Select
                            size="small"
                            allowClear
                            className="min-w-0 flex-1"
                            styles={{ popup: { root: { zIndex: layer + 20 } } }}
                            placeholder={t("settingsPanels.workflow.presets.placeholder")}
                            notFoundContent={t("settingsPanels.workflow.presets.empty")}
                            value={activePreset?.id}
                            options={presets.map((preset) => ({ value: preset.id, label: preset.name }))}
                            onChange={(val) => applyPreset(val)}
                        />
                        <Tooltip title={t("settingsPanels.workflow.presets.saveTitle")}>
                            <button
                                type="button"
                                onClick={() => {
                                    setPresetName(activePreset?.name || "");
                                    setSavingPreset((prev) => !prev);
                                }}
                                aria-label={t("settingsPanels.workflow.presets.saveTitle")}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md opacity-80 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            >
                                <BookmarkPlus className="size-3.5" />
                            </button>
                        </Tooltip>
                        {activePreset ? (
                            <Tooltip title={t("settingsPanels.workflow.presets.deleteTitle")}>
                                <button
                                    type="button"
                                    onClick={removeActivePreset}
                                    aria-label={t("settingsPanels.workflow.presets.deleteTitle")}
                                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                >
                                    <Trash2 className="size-3.5" />
                                </button>
                            </Tooltip>
                        ) : null}
                        {activeValueCount > 0 ? (
                            <Tooltip title={t("settingsPanels.workflow.presets.resetTitle")}>
                                <button
                                    type="button"
                                    onClick={resetAllFields}
                                    aria-label={t("settingsPanels.workflow.presets.resetTitle")}
                                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                >
                                    <RotateCcw className="size-3.5" />
                                </button>
                            </Tooltip>
                        ) : null}
                    </div>
                    {savingPreset ? (
                        <div className="flex items-center gap-1.5">
                            <Input
                                size="small"
                                autoFocus
                                value={presetName}
                                placeholder={t("settingsPanels.workflow.presets.namePlaceholder")}
                                onChange={(event) => setPresetName(event.target.value)}
                                onPressEnter={commitSavePreset}
                            />
                            <button
                                type="button"
                                onClick={commitSavePreset}
                                disabled={!presetName.trim()}
                                aria-label={t("settingsPanels.workflow.presets.confirmSave")}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                            >
                                <Check className="size-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setSavingPreset(false)}
                                aria-label={t("common.cancel")}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            >
                                <X className="size-3.5" />
                            </button>
                        </div>
                    ) : null}
                </div>
            ) : null}
            {workflow?.fields.filter((field) => field.media).map((field) => {
                const index = field.media === "video" ? field.videoIndex : field.imageIndex;
                const inputName = index === undefined ? field.key : `${index + 1}`;
                const requirement = field.required || (field.array && (field.min ?? 0) > 0)
                    ? "required"
                    : field.array
                        ? "optionalArray"
                        : "optionalDefault";
                return <p key={field.key} className="text-xs" style={{ color: theme.node.muted }}>{t(`settingsPanels.workflow.media.${field.media === "video" ? "video" : field.media === "audio" ? "audio" : "image"}`)} {t("settingsPanels.workflow.input", { name: inputName })}: {t(`settingsPanels.workflow.${requirement}`)}</p>;
            })}
            {fields.map((field) => {
                const liveOptions = isDirectComfy ? resolveLiveFieldOptions(workflow, field.key, objectInfo) : undefined;
                const options = liveOptions?.length ? liveOptions : field.options;
                const isSeedField = /seed/i.test(field.key);
                return (
                    <label key={field.key} className="block space-y-1 text-sm">
                        <span>{t(`settingsPanels.workflow.fieldLabels.${field.key}`, { defaultValue: field.label || field.key })}</span>
                        {options?.length ? (
                            <Select showSearch allowClear className="w-full" styles={{ popup: { root: { zIndex: layer + 20 } } }} placeholder={field.default === undefined ? t("settingsPanels.workflow.defaultValue") : formatDefaultValue(field.default)} value={values[field.key] === undefined ? undefined : String(values[field.key])} options={options.map((opt) => ({ value: opt, label: opt }))} onChange={(value) => update(field.key, value || undefined)} />
                        ) : field.type === "number" || field.type === "integer" ? (
                            <div className="flex items-center gap-1.5">
                                <InputNumber className="!w-full flex-1" min={field.min} max={field.max} precision={field.type === "integer" ? 0 : undefined} value={typeof values[field.key] === "number" ? values[field.key] as number : null} placeholder={field.default === undefined ? t("settingsPanels.workflow.defaultValue") : formatDefaultValue(field.default)} onChange={(value) => update(field.key, value)} />
                                {isSeedField ? (
                                    <button
                                        type="button"
                                        onClick={() => update(field.key, Math.floor(Math.random() * 1_000_000_000_000))}
                                        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border transition hover:bg-[var(--surface-card-hover)]"
                                        style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}
                                        aria-label="Randomize seed"
                                    >
                                        <Dices className="size-3.5" />
                                    </button>
                                ) : null}
                            </div>
                        ) : field.type === "boolean" ? (
                            <Select className="w-full" allowClear styles={{ popup: { root: { zIndex: layer + 20 } } }} placeholder={t("settingsPanels.workflow.defaultValue")} value={values[field.key] === undefined ? undefined : String(values[field.key])} options={[{ value: "true", label: t("settingsPanels.workflow.enabled") }, { value: "false", label: t("settingsPanels.workflow.disabled") }]} onChange={(value) => update(field.key, value === undefined ? undefined : value === "true")} />
                        ) : (
                            <Input allowClear value={String(values[field.key] ?? "")} placeholder={field.default === undefined ? t("settingsPanels.workflow.defaultValue") : formatDefaultValue(field.default)} onChange={(event) => update(field.key, event.target.value || undefined)} />
                        )}
                    </label>
                );
            })}
            {!fields.length && <p className="text-sm">{t("settingsPanels.workflow.noFields")}</p>}
        </div>,
        document.body,
    ) : null;

    return (
        <>
            <span ref={buttonRef} className="inline-flex min-w-0" style={buttonWidth === null ? undefined : { width: buttonWidth }}>
                <Button type="text" aria-expanded={open} aria-label={`${t("settingsPanels.workflow.title")}${summary ? `: ${summary}` : ""}`} title={`${t("settingsPanels.workflow.title")}${summary ? ` · ${summary}` : ""}`} className="!h-[var(--control-h-sm)] !max-w-[170px] !rounded-full !px-2.5" style={{ background: open ? theme.toolbar.activeBg : theme.toolbar.itemHover, color: theme.node.text, width: buttonWidth === null ? undefined : "100%" }} icon={<Settings2 className="size-3.5" />} onClick={() => setOpen(!open)}><span className="truncate">{summary ? `${t("settingsPanels.workflow.title")} · ${summary}` : t("settingsPanels.workflow.title")}</span></Button>
            </span>
            {panel}
        </>
    );
}
