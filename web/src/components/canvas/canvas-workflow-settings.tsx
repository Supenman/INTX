import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button, Input, InputNumber, Select, Tooltip } from "antd";
import { BookmarkPlus, Check, ChevronDown, ChevronRight, Dices, ExternalLink, Lock, Pin, RefreshCw, RotateCcw, Search, Settings2, Trash2, Unlock, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { extractComfyGraphParamGroups, type ComfyGraphParamItem } from "@/domain/comfyui/workflow-inspector";
import { useAnchoredPopover } from "@/hooks/use-anchored-popover";
import { canvasThemes } from "@/lib/canvas-theme";
import { resolvePopoverPosition } from "@/lib/canvas/popover-position";
import { openNativeComfyWindow } from "@/lib/comfyui/native-window";
import {
    deleteWorkflowPreset,
    findMatchingWorkflowPreset,
    loadWorkflowPresets,
    saveWorkflowPreset,
    type WorkflowPreset,
} from "@/lib/comfyui/workflow-presets";
import { DEFAULT_COMFYUI_BASE_URL } from "@/services/api/comfyui-direct";
import { getCachedComfyObjectInfo, resolveLiveFieldSpec } from "@/services/api/comfyui-object-info-cache";
import { findChannelModel, LOCAL_COMFY_CHANNEL_ID, modelWorkflowOf, resolveModelChannel, useConfigStore, type AiConfig } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import type { ComfyWorkflowContract, ComfyWorkflowField, WorkflowValue, WorkflowValues } from "@/types/comfy-workflow";

function formatDefaultValue(value: WorkflowValue | undefined): string {
    if (value === undefined) return "";
    if (typeof value === "number" && Number.isFinite(value)) return String(Number(value.toPrecision(12)));
    return String(value);
}

type FieldControlSpec = {
    key: string;
    type: string;
    default?: WorkflowValue;
    options?: string[];
    min?: number;
    max?: number;
    step?: number;
    multiline?: boolean;
};

export function CanvasWorkflowSettings({ config, onChange, onOpenChange }: { config: AiConfig; onChange: (values: WorkflowValues) => void; onOpenChange?: (open: boolean) => void }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const { buttonRef, panelRef, panelProps, open, setOpen, buttonRect, anchorRect, buttonWidth, panelHeight, layer } = useAnchoredPopover({ onOpenChange, label: t("settingsPanels.workflow.title") });
    const workflow = modelWorkflowOf(config, config.model);
    const channel = resolveModelChannel(config, config.model);
    const isDirectComfy = Boolean(workflow?.direct || channel?.id === LOCAL_COMFY_CHANNEL_ID);
    const hasPromptGraph = Boolean(isDirectComfy && workflow?.promptGraph);
    const comfyBaseUrl = (channel?.baseUrl || config.comfyBaseUrl || DEFAULT_COMFYUI_BASE_URL).trim();
    const comfyApiKey = channel?.apiKey || config.comfyApiKey;

    const [objectInfo, setObjectInfo] = useState<Record<string, unknown> | undefined>(undefined);
    const [refreshingInfo, setRefreshingInfo] = useState(false);
    const [presets, setPresets] = useState<WorkflowPreset[]>([]);
    const [savingPreset, setSavingPreset] = useState(false);
    const [presetName, setPresetName] = useState("");
    const [viewTab, setViewTab] = useState<"pinned" | "all">("pinned");
    const [nodeSearch, setNodeSearch] = useState("");
    const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

    useEffect(() => {
        if (!open) return;
        setPresets(loadWorkflowPresets(config.model));
        setSavingPreset(false);
        setPresetName("");
        setNodeSearch("");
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

    const graphGroups = useMemo(
        () => (hasPromptGraph && workflow?.promptGraph ? extractComfyGraphParamGroups(workflow.promptGraph, workflow, objectInfo) : []),
        [hasPromptGraph, objectInfo, workflow],
    );

    const allParamDefaults = useMemo(() => {
        const map = new Map<string, WorkflowValue | undefined>();
        for (const f of fields) map.set(f.key, f.default);
        for (const g of graphGroups) {
            for (const p of g.params) {
                if (!map.has(p.key)) map.set(p.key, p.default);
            }
        }
        return map;
    }, [fields, graphGroups]);

    const fieldKeys = useMemo(() => {
        const set = new Set(fields.map((field) => field.key));
        for (const key of Object.keys(values)) {
            if (values[key] !== undefined) set.add(key);
        }
        return Array.from(set);
    }, [fields, values]);

    const activePreset = useMemo(() => findMatchingWorkflowPreset(presets, values, fieldKeys), [fieldKeys, presets, values]);
    const activeValueCount = useMemo(
        () =>
            Object.entries(values).filter(([key, val]) => val !== undefined && !Object.is(val, allParamDefaults.get(key))).length,
        [allParamDefaults, values],
    );
    const summary = activePreset ? activePreset.name : activeValueCount ? t("settingsPanels.workflow.summary", { count: activeValueCount }) : "";

    const filteredGroups = useMemo(() => {
        const q = nodeSearch.trim().toLowerCase();
        if (!q) return graphGroups;
        return graphGroups
            .map((group) => {
                const groupMatch = group.title.toLowerCase().includes(q) || group.classType.toLowerCase().includes(q) || group.nodeId === q;
                if (groupMatch) return group;
                const matchedParams = group.params.filter((p) => p.label.toLowerCase().includes(q) || p.inputKey.toLowerCase().includes(q));
                return matchedParams.length ? { ...group, params: matchedParams } : null;
            })
            .filter((item): item is NonNullable<typeof item> => Boolean(item));
    }, [graphGroups, nodeSearch]);

    const update = (key: string, value: WorkflowValue | null | undefined) => {
        const next = { ...values };
        if (value === null || value === undefined) delete next[key];
        else next[key] = value;
        onChange({ ...config.workflowValues, [config.model]: next });
    };

    const togglePinParam = (item: ComfyGraphParamItem) => {
        const matched = findChannelModel(config, config.model);
        if (!matched?.model.workflow) return;
        const currentWorkflow = matched.model.workflow;
        const existingFields = currentWorkflow.fields || [];
        const existingBindings = currentWorkflow.bindings || [];

        let nextFields: ComfyWorkflowField[];
        let nextBindings = existingBindings;

        if (item.pinned) {
            nextFields = existingFields.filter((f) => f.key !== item.key);
            nextBindings = existingBindings.map((b) => (b.key === item.key ? { ...b, enabled: false } : b));
        } else {
            const newField: ComfyWorkflowField = {
                key: item.key,
                from: item.key,
                type: item.type,
                default: item.default,
                label: item.label,
                ...(item.options?.length ? { options: item.options } : {}),
                ...(item.min !== undefined ? { min: item.min } : {}),
                ...(item.max !== undefined ? { max: item.max } : {}),
                ...(item.step !== undefined ? { step: item.step } : {}),
                ...(item.multiline ? { multiline: true } : {}),
                ...(item.tooltip ? { tooltip: item.tooltip } : {}),
            };
            nextFields = [...existingFields.filter((f) => f.key !== item.key), newField];
            const hasBinding = existingBindings.some((b) => b.key === item.key);
            nextBindings = hasBinding
                ? existingBindings.map((b) => (b.key === item.key ? { ...b, enabled: true } : b))
                : [...existingBindings, { key: item.key, nodeId: item.nodeId, inputKey: item.inputKey, label: item.label, enabled: true }];
        }

        const nextWorkflow: ComfyWorkflowContract = { ...currentWorkflow, fields: nextFields, bindings: nextBindings };
        const nextChannels = config.channels.map((ch) =>
            ch.id !== matched.channel.id
                ? ch
                : { ...ch, models: ch.models.map((m) => (m.name === matched.model.name ? { ...m, workflow: nextWorkflow } : m)) },
        );
        updateConfig("channels", nextChannels);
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

    const renderControl = (spec: FieldControlSpec) => {
        const isSeedField = /seed/i.test(spec.key);
        const placeholder = spec.default === undefined ? t("settingsPanels.workflow.defaultValue") : formatDefaultValue(spec.default);
        if (spec.options?.length) {
            return (
                <Select
                    showSearch
                    allowClear
                    className="w-full"
                    styles={{ popup: { root: { zIndex: layer + 20 } } }}
                    placeholder={placeholder}
                    value={values[spec.key] === undefined ? undefined : String(values[spec.key])}
                    options={spec.options.map((opt) => ({ value: opt, label: opt }))}
                    onChange={(value) => update(spec.key, value || undefined)}
                />
            );
        }
        if (spec.type === "number" || spec.type === "integer") {
            const lockedSeed = isSeedField && typeof values[spec.key] === "number" && (values[spec.key] as number) > 0;
            const effectivePlaceholder = isSeedField ? t("settingsPanels.workflow.seedRandomPlaceholder") : placeholder;
            return (
                <div className="flex items-center gap-1.5">
                    <InputNumber
                        className="!w-full flex-1"
                        min={spec.min}
                        max={spec.max}
                        step={spec.step}
                        precision={spec.type === "integer" ? 0 : undefined}
                        value={typeof values[spec.key] === "number" ? (values[spec.key] as number) : null}
                        placeholder={effectivePlaceholder}
                        onChange={(value) => update(spec.key, value)}
                    />
                    {isSeedField ? (
                        <>
                            <Tooltip title={t(lockedSeed ? "settingsPanels.workflow.seedUnlockTitle" : "settingsPanels.workflow.seedLockTitle")}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (lockedSeed) {
                                            update(spec.key, undefined);
                                        } else {
                                            const fallback = typeof spec.default === "number" && spec.default > 0 ? spec.default : Math.floor(Math.random() * 1_000_000_000_000) + 1;
                                            update(spec.key, fallback);
                                        }
                                    }}
                                    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border transition hover:bg-[var(--surface-card-hover)]"
                                    style={{
                                        borderColor: lockedSeed ? theme.node.activeStroke : theme.toolbar.border,
                                        background: lockedSeed ? theme.toolbar.activeBg : theme.node.fill,
                                        color: lockedSeed ? theme.node.activeStroke : theme.node.muted,
                                    }}
                                    aria-label={t(lockedSeed ? "settingsPanels.workflow.seedUnlockTitle" : "settingsPanels.workflow.seedLockTitle")}
                                >
                                    {lockedSeed ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                                </button>
                            </Tooltip>
                            <Tooltip title={t("settingsPanels.workflow.seedRollTitle")}>
                                <button
                                    type="button"
                                    onClick={() => update(spec.key, Math.floor(Math.random() * 1_000_000_000_000) + 1)}
                                    className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border transition hover:bg-[var(--surface-card-hover)]"
                                    style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}
                                    aria-label={t("settingsPanels.workflow.seedRollTitle")}
                                >
                                    <Dices className="size-3.5" />
                                </button>
                            </Tooltip>
                        </>
                    ) : null}
                </div>
            );
        }
        if (spec.type === "boolean") {
            return (
                <Select
                    className="w-full"
                    allowClear
                    styles={{ popup: { root: { zIndex: layer + 20 } } }}
                    placeholder={t("settingsPanels.workflow.defaultValue")}
                    value={values[spec.key] === undefined ? undefined : String(values[spec.key])}
                    options={[
                        { value: "true", label: t("settingsPanels.workflow.enabled") },
                        { value: "false", label: t("settingsPanels.workflow.disabled") },
                    ]}
                    onChange={(value) => update(spec.key, value === undefined ? undefined : value === "true")}
                />
            );
        }
        if (spec.multiline) {
            return (
                <Input.TextArea
                    autoSize={{ minRows: 2, maxRows: 4 }}
                    value={String(values[spec.key] ?? "")}
                    placeholder={placeholder}
                    onChange={(event) => update(spec.key, event.target.value || undefined)}
                />
            );
        }
        return (
            <Input
                allowClear
                value={String(values[spec.key] ?? "")}
                placeholder={placeholder}
                onChange={(event) => update(spec.key, event.target.value || undefined)}
            />
        );
    };

    const position = buttonRect ? resolvePopoverPosition({ buttonRect, anchorRect, placement: "topLeft", width: 356, panelHeight, viewport: { width: window.innerWidth, height: window.innerHeight } }) : null;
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

            {hasPromptGraph && graphGroups.length > 0 ? (
                <div className="grid grid-cols-2 gap-1 rounded-lg p-1 text-xs" style={{ background: theme.toolbar.itemHover }}>
                    <button
                        type="button"
                        onClick={() => setViewTab("pinned")}
                        className="cursor-pointer rounded-md py-1 font-medium transition"
                        style={{
                            background: viewTab === "pinned" ? theme.toolbar.activeBg : "transparent",
                            color: viewTab === "pinned" ? theme.node.text : theme.node.muted,
                        }}
                    >
                        {t("settingsPanels.workflow.tabPinned", { count: fields.length })}
                    </button>
                    <button
                        type="button"
                        onClick={() => setViewTab("all")}
                        className="cursor-pointer rounded-md py-1 font-medium transition"
                        style={{
                            background: viewTab === "all" ? theme.toolbar.activeBg : "transparent",
                            color: viewTab === "all" ? theme.node.text : theme.node.muted,
                        }}
                    >
                        {t("settingsPanels.workflow.tabAllNodes", { count: graphGroups.length })}
                    </button>
                </div>
            ) : null}

            {fields.length > 0 || activeValueCount > 0 ? (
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
                                    className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[length:var(--fs-label)] font-medium transition hover:bg-[var(--surface-card-hover)]"
                                    style={{ borderColor: theme.toolbar.border, color: theme.node.text }}
                                >
                                    <RotateCcw className="size-3" />
                                    <span>{t("settingsPanels.workflow.presets.resetButton", { count: activeValueCount })}</span>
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

            {viewTab === "all" && hasPromptGraph ? (
                <div className="space-y-2.5">
                    <Input
                        size="small"
                        allowClear
                        prefix={<Search className="size-3.5 opacity-55" />}
                        placeholder={t("settingsPanels.workflow.searchNodesPlaceholder")}
                        value={nodeSearch}
                        onChange={(event) => setNodeSearch(event.target.value)}
                    />
                    {filteredGroups.length === 0 ? (
                        <p className="py-4 text-center text-xs" style={{ color: theme.node.muted }}>
                            {t("settingsPanels.workflow.noMatchingNodeParams")}
                        </p>
                    ) : (
                        filteredGroups.map((group) => {
                            const modifiedInGroup = group.params.filter(
                                (p) => values[p.key] !== undefined && !Object.is(values[p.key], p.default),
                            ).length;
                            const isExpanded = Boolean(nodeSearch.trim()) || expandedNodes[group.nodeId] === true || (expandedNodes[group.nodeId] === undefined && modifiedInGroup > 0);
                            return (
                                <div key={group.nodeId} className="overflow-hidden rounded-xl border" style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}>
                                    <button
                                        type="button"
                                        onClick={() => setExpandedNodes((prev) => ({ ...prev, [group.nodeId]: !isExpanded }))}
                                        className="flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-left text-xs transition hover:bg-[var(--surface-card-hover)]"
                                    >
                                        <span className="flex min-w-0 items-center gap-1.5">
                                            {isExpanded ? <ChevronDown className="size-3.5 shrink-0 opacity-65" /> : <ChevronRight className="size-3.5 shrink-0 opacity-65" />}
                                            <span className="truncate font-semibold">{group.title}</span>
                                        </span>
                                        <span className="flex shrink-0 items-center gap-1.5 text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                                            {modifiedInGroup > 0 ? (
                                                <span className="rounded px-1.5 py-0.5 font-medium" style={{ background: theme.toolbar.activeBg, color: theme.node.text }}>
                                                    {t("settingsPanels.workflow.modifiedCount", { count: modifiedInGroup })}
                                                </span>
                                            ) : null}
                                            <span>{t("settingsPanels.workflow.paramCount", { count: group.params.length })}</span>
                                        </span>
                                    </button>
                                    {isExpanded ? (
                                        <div className="space-y-2.5 border-t px-2.5 py-2.5" style={{ borderColor: theme.toolbar.border }}>
                                            {group.params.map((item) => (
                                                <div key={item.key} className="space-y-1">
                                                    <div className="flex items-center justify-between gap-2 text-xs">
                                                        <Tooltip title={item.tooltip || `${group.classType}.${item.inputKey}`}>
                                                            <span className="truncate font-medium">{item.label}</span>
                                                        </Tooltip>
                                                        <Tooltip title={t(item.pinned ? "settingsPanels.workflow.unpinParam" : "settingsPanels.workflow.pinParam")}>
                                                            <button
                                                                type="button"
                                                                onClick={() => togglePinParam(item)}
                                                                aria-label={t(item.pinned ? "settingsPanels.workflow.unpinParamAria" : "settingsPanels.workflow.pinParamAria")}
                                                                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded transition hover:bg-[var(--surface-card-hover)]"
                                                                style={{
                                                                    color: item.pinned ? theme.node.text : theme.node.muted,
                                                                    background: item.pinned ? theme.toolbar.activeBg : "transparent",
                                                                    opacity: item.pinned ? 1 : 0.6,
                                                                }}
                                                            >
                                                                <Pin className="size-3" />
                                                            </button>
                                                        </Tooltip>
                                                    </div>
                                                    {renderControl(item)}
                                                </div>
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                            );
                        })
                    )}
                </div>
            ) : (
                <>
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
                        const liveSpec = isDirectComfy ? resolveLiveFieldSpec(workflow, field.key, objectInfo) : undefined;
                        const mergedSpec: FieldControlSpec = {
                            key: field.key,
                            type: liveSpec?.type ?? field.type,
                            default: field.default,
                            options: liveSpec?.options?.length ? liveSpec.options : field.options,
                            min: liveSpec?.min ?? field.min,
                            max: liveSpec?.max ?? field.max,
                            step: liveSpec?.step ?? field.step,
                            multiline: liveSpec?.multiline ?? field.multiline,
                        };
                        return (
                            <label key={field.key} className="block space-y-1 text-sm">
                                <Tooltip title={liveSpec?.tooltip || field.tooltip}>
                                    <span className="inline-block">{t(`settingsPanels.workflow.fieldLabels.${field.key}`, { defaultValue: field.label || field.key })}</span>
                                </Tooltip>
                                {renderControl(mergedSpec)}
                            </label>
                        );
                    })}
                    {!fields.length && <p className="text-sm">{t("settingsPanels.workflow.noFields")}</p>}
                </>
            )}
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
