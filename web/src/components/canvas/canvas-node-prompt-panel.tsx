import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowUp, AudioLines, FileText, Film, Image as ImageIcon, Link2, LoaderCircle, Maximize2, RefreshCw, Square } from "lucide-react";
import { App, Button, Modal, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { ModelPicker } from "@/components/model-picker";
import { isWorkflowImageFieldRequired } from "@/domain/comfyui/workflow-compiler";
import { modelWorkflowOf, telaVideoModelFor, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { missingWorkflowFields } from "@/lib/canvas/canvas-workflow";
import { changedWorkflowAspectRatio } from "@/lib/canvas/canvas-node-size";
import { CanvasWorkflowSettings } from "./canvas-workflow-settings";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasImageSettingsPopover } from "./canvas-image-settings-popover";
import { CanvasAudioSettingsPopover, type CanvasAudioSettingKey } from "./canvas-audio-settings-popover";
import { CanvasPromptChipInput } from "./canvas-prompt-chip-input";
import { CanvasVideoSettingsPopover } from "./canvas-video-settings-popover";
import { CanvasTextSettingsPopover } from "./canvas-text-settings-popover";
import { CanvasPromptFontControl, CanvasPromptResizeHandle } from "./canvas-prompt-controls";
import { CanvasNodeType, type CanvasConnection, type CanvasGenerationMode, type CanvasNodeData } from "@/types/canvas";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { buildNodeGenerationContext, nodeGenerationMode } from "./canvas-node-generation";
import { CanvasNodeReferenceBar } from "./canvas-node-reference-bar";
import { buildGenerationConfig, hasResumableImageTask, hasResumableVideoTask } from "@/lib/canvas/canvas-generation-helpers";

export type CanvasNodeGenerationMode = CanvasGenerationMode;

type CanvasNodePromptPanelProps = {
    node: CanvasNodeData;
    isRunning: boolean;
    onPromptChange: (nodeId: string, prompt: string) => void;
    onConfigChange: (nodeId: string, patch: Partial<CanvasNodeData["metadata"]>, previewRatio?: string) => void;
    onGenerate: (nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => void;
    onStop: (nodeId: string) => void;
    onQueryTask: (node: CanvasNodeData) => void;
    mentionReferences?: CanvasResourceReference[];
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    selectingReferences?: boolean;
    referencePromptUpdateId?: string;
    onFinishReferenceSelection?: () => void;
    connectedNodes?: CanvasNodeData[];
    onDisconnectReference?: (fromNodeId: string, toNodeId: string) => void;
    onMoveReference?: (sourceId: string, targetId: string, delta: -1 | 1) => void;
    onReplaceReference?: (sourceId: string, targetId: string, replacementId: string) => void;
    onStartReferenceSelection?: (nodeId: string) => void;
    onNodePointerDown?: (event: ReactPointerEvent, nodeId: string) => void;
    onSettingsOpenChange?: (open: boolean) => void;
    modeOverride?: CanvasNodeGenerationMode; // Plugin nodes set their generation type through useBuiltinPanel.mode.
};

const COMPOSER_MODE_META: Record<CanvasGenerationMode, { labelKey: string; icon: typeof ImageIcon }> = {
    image: { labelKey: "canvas.nodeTypes.image", icon: ImageIcon },
    video: { labelKey: "canvas.nodeTypes.video", icon: Film },
    audio: { labelKey: "canvas.nodeTypes.audio", icon: AudioLines },
    text: { labelKey: "canvas.nodeTypes.text", icon: FileText },
};

export function CanvasNodePromptPanel({
    node,
    nodes,
    connections,
    selectingReferences = false,
    referencePromptUpdateId,
    onFinishReferenceSelection,
    isRunning,
    onPromptChange,
    onConfigChange,
    onGenerate,
    onStop,
    onQueryTask,
    mentionReferences = [],
    connectedNodes = [],
    onDisconnectReference,
    onMoveReference,
    onReplaceReference,
    onStartReferenceSelection,
    onNodePointerDown,
    onSettingsOpenChange,
    modeOverride,
}: CanvasNodePromptPanelProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const globalConfig = useEffectiveConfig();
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const mode = modeOverride ?? nodeGenerationMode(node.type);
    const config = buildGenerationConfig(globalConfig, node, mode);
    const hasTextContent = node.type === CanvasNodeType.Text && Boolean(node.metadata?.content?.trim());
    const hasImageContent = node.type === CanvasNodeType.Image && Boolean(node.metadata?.content);
    const canQueryImage = hasResumableImageTask(node);
    const canQuery = canQueryImage || hasResumableVideoTask(node);
    const retryBlocked = Boolean(node.metadata?.retryBlocked && !canQuery);
    const waiting = isRunning || node.metadata?.status === "loading";
    const isEditingExistingContent = hasTextContent || hasImageContent;
    const [prompt, setPrompt] = useState(node.metadata?.composerContent ?? node.metadata?.prompt ?? "");
    const [expanded, setExpanded] = useState(false);
    const [promptHeight, setPromptHeight] = useState(112);
    const [expandedPromptHeight, setExpandedPromptHeight] = useState(420);
    const [promptFontSize, setPromptFontSize] = useState(() => {
        const stored = typeof window === "undefined" ? Number.NaN : Number(window.localStorage.getItem("intx-canvas-prompt-font-size"));
        return Number.isFinite(stored) && stored >= 12 && stored <= 28 ? stored : 14;
    });

    useEffect(() => {
        setPrompt(node.metadata?.composerContent ?? node.metadata?.prompt ?? "");
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [node.id, referencePromptUpdateId]);

    const updatePrompt = (value: string) => {
        setPrompt(value);
        if (isEditingExistingContent) onConfigChange(node.id, { composerContent: value });
        else onPromptChange(node.id, value);
    };

    const hasUpstreamText = connectedNodes.some((item) => item.type === CanvasNodeType.Text && Boolean(item.metadata?.content?.trim()));
    const workflow = modelWorkflowOf(config, config.model);
    const telaModel = mode === "video" ? telaVideoModelFor(config, config.model) : undefined;
    const videoMode = telaModel?.mode ?? config.videoMode;
    const frameRoles = new Map<number, "firstFrame" | "lastFrame">();
    if (mode === "video") for (const field of workflow?.fields ?? []) {
        if (field.frameRole && field.media === "image") frameRoles.set(field.imageIndex ?? 0, field.frameRole);
    }
    const enabledImageFields = workflow?.fields.filter((field) => {
        if (field.media !== "image") return false;
        if (!workflow.direct) return true;
        const binding = workflow.bindings?.find((b) => b.key === field.key);
        return binding ? binding.enabled !== false : true;
    }) ?? [];
    const requiredImageCount = enabledImageFields.reduce((max, field) => {
        const req = (field.array && (field.min ?? 0) > 0)
            || ((mode === "image" || mode === "video") ? isWorkflowImageFieldRequired(workflow, field.key) : Boolean(field.required));
        if (!req) return max;
        const needed = field.array ? Math.max(field.min ?? 0, field.required ? 1 : 0) : (field.imageIndex ?? 0) + 1;
        return Math.max(max, needed);
    }, 0);
    const maxImageCount = enabledImageFields.reduce((max, field) => {
        const cap = field.array ? Math.max(field.min ?? 1, 1) : (field.imageIndex ?? 0) + 1;
        return Math.max(max, cap);
    }, 0);
    const requiredOtherMedia = workflow?.fields.filter((field) => {
        if (!field.media || field.media === "image") return false;
        if (field.array && (field.min ?? 0) > 0) return true;
        return Boolean(field.required);
    }) ?? [];
    const hasMediaSlots = Boolean(telaModel) || maxImageCount > 0 || requiredOtherMedia.length > 0;
    const context = hasMediaSlots ? buildNodeGenerationContext(node.id, nodes, connections, "") : undefined;
    const imageIds = new Set(context?.referenceImages.map((image) => image.id));
    if (mode === "image" && hasImageContent && globalConfig.nodeRegenerateBehavior !== "overwrite" && (!workflow || !imageIds.size)) imageIds.add(node.id);
    const inputStatus: Array<{ id: string; kind: "image" | "video" | "audio"; actual: number; needed: number; max?: number; optional?: boolean }> = [];
    if (maxImageCount > 0) {
        inputStatus.push({
            id: "images",
            kind: "image",
            actual: imageIds.size,
            needed: requiredImageCount,
            max: maxImageCount,
            optional: requiredImageCount === 0,
        });
    }
    for (const field of requiredOtherMedia) {
        const actual = field.media === "video" ? context?.videoCount ?? 0 : context?.audioCount ?? 0;
        const needed = field.array ? Math.max(field.min ?? 0, field.required ? 1 : 0) : (field.media === "video" ? field.videoIndex ?? 0 : 0) + 1;
        inputStatus.push({ id: field.key, kind: field.media === "video" ? "video" : "audio", actual, needed });
    }
    const telaInputHint = telaModel?.imageCount === 0 ? "只需填写提示词"
        : telaModel?.imageCount === 1 ? "连接一张图片作为首帧"
        : telaModel?.imageCount === 2 ? "按顺序连接两张图片作为首尾帧"
        : telaModel?.mode === "reference" ? "连接至少一种参考素材，支持多张图片和各一条视频、音频"
        : undefined;
    const missingTelaMedia = telaModel?.mode === "reference"
        ? !imageIds.size && !context?.videoCount && !context?.audioCount
        : (telaModel?.imageCount ?? 0) > imageIds.size;
    const missingMedia = missingTelaMedia || inputStatus.some(({ actual, needed }) => needed > 0 && actual < needed);
    const missingFields = missingWorkflowFields(workflow, config.workflowValues?.[config.model]);
    const canSubmit = !selectingReferences && !retryBlocked && !canQuery && !waiting && !missingMedia && (Boolean(prompt.trim()) || (mode === "image" || mode === "video" ? connectedNodes.length > 0 || (Boolean(workflow) && imageIds.size > 0) : hasUpstreamText));
    const actionLabel = t(isRunning ? "canvas.promptPanel.stopGeneration" : waiting ? "canvas.node.generating" : canQuery ? "canvas.nodeToolbar.queryVideoTask" : "canvas.promptPanel.generate");
    const submitDisabled = !isRunning && (waiting || (canQuery ? selectingReferences : !canSubmit));
    const submitTooltip = submitDisabled
        ? selectingReferences
            ? t("canvas.promptPanel.disabledSelecting")
            : retryBlocked
              ? t("canvas.node.retryBlockedHint")
              : missingMedia
                ? t("canvas.promptPanel.missingMedia")
                : waiting
                  ? t("canvas.node.generating")
                  : t("canvas.promptPanel.disabledEmpty")
        : actionLabel;
    const submit = () => {
        if (!canSubmit) return;
        if (missingFields.length) return void message.warning(t("settingsPanels.workflow.requiredField", { field: missingFields.map((key) => t(`settingsPanels.workflow.fieldLabels.${key}`, { defaultValue: key })).join("、") }));
        onGenerate(node.id, mode, prompt.trim());
    };
    const submitFromExpanded = () => {
        if (!canSubmit) return;
        if (missingFields.length) return void message.warning(t("settingsPanels.workflow.requiredField", { field: missingFields.map((key) => t(`settingsPanels.workflow.fieldLabels.${key}`, { defaultValue: key })).join("、") }));
        setExpanded(false);
        onGenerate(node.id, mode, prompt.trim());
    };

    const ModeIcon = COMPOSER_MODE_META[mode].icon;

    return (
        <div
            data-canvas-no-zoom
            data-canvas-prompt-panel
            className="rounded-[var(--r-xl)] border px-3 pb-2.5 pt-2 backdrop-blur-xl"
            style={{ background: theme.node.panel, borderColor: theme.toolbar.border, color: theme.node.text, boxShadow: theme.node.shadow }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            {/* 顶部轻盈模式头栏（参考 BeefTV）：支持直接拖拽移动所属节点，右侧收口字号与放大编辑 */}
            <div
                className="mb-1 flex h-7 cursor-grab select-none items-center justify-between gap-2 active:cursor-grabbing"
                data-canvas-node-drag-handle
                onPointerDown={(event) => {
                    const target = event.target instanceof Element ? event.target : null;
                    if (!target?.closest("button,input,textarea,select,a,[contenteditable='true']")) {
                        onNodePointerDown?.(event, node.id);
                    }
                }}
            >
                <div className="flex min-w-0 items-center gap-1.5 text-[length:var(--fs-caption)]">
                    <span className="grid size-3.5 shrink-0 place-items-center" style={{ color: theme.node.activeStroke }} aria-hidden>
                        <ModeIcon className="size-3.5" />
                    </span>
                    <span className="truncate font-medium" style={{ color: theme.node.text }}>
                        {t(COMPOSER_MODE_META[mode].labelKey)}
                    </span>
                    {connectedNodes.length > 0 ? (
                        <span className="truncate text-[length:var(--fs-label)] tabular-nums" style={{ color: theme.node.muted }}>
                            · @{connectedNodes.length}
                        </span>
                    ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    {onStartReferenceSelection ? (
                        <button
                            type="button"
                            className={`focus-ring inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors hover:bg-[var(--surface-card-hover)] ${selectingReferences ? "border-primary/50 bg-primary/10" : "border-transparent"}`}
                            style={{ color: theme.node.text }}
                            aria-pressed={Boolean(selectingReferences)}
                            onClick={selectingReferences ? onFinishReferenceSelection : () => onStartReferenceSelection(node.id)}
                        >
                            <Link2 className="size-3.5" />
                            <span>{t(selectingReferences ? "canvas.references.finish" : "canvas.references.add")}</span>
                        </button>
                    ) : null}
                    <CanvasPromptFontControl value={promptFontSize} onChange={setPromptFontSize} />
                    <Tooltip title={t("canvas.promptPanel.expandEditor")}>
                        <button
                            type="button"
                            className="focus-ring grid size-6 cursor-pointer place-items-center rounded-[var(--r-sm)] transition hover:bg-[var(--surface-card-hover)]"
                            style={{ color: theme.node.muted }}
                            onClick={() => setExpanded(true)}
                            aria-label={t("canvas.promptPanel.expandEditor")}
                        >
                            <Maximize2 className="size-3.5" />
                        </button>
                    </Tooltip>
                </div>
            </div>

            <CanvasNodeReferenceBar
                nodeId={node.id}
                nodes={nodes}
                connectedNodes={connectedNodes}
                selecting={selectingReferences}
                hideActionRow
                onFinishSelection={onFinishReferenceSelection}
                onDisconnect={onDisconnectReference}
                onMove={onMoveReference}
                onReplace={onReplaceReference}
                videoFrames={mode === "video" && !workflow && videoMode !== "reference"}
                frameRoles={frameRoles}
                onStartSelection={onStartReferenceSelection}
            />

            {telaInputHint && <p className="mb-1.5 text-xs" style={{ color: theme.node.muted }}>{telaInputHint}</p>}

            {(inputStatus.length > 0 || missingFields.length > 0) && (
                <div className="mb-1.5 space-y-1" role="status">
                    <div className="flex flex-wrap gap-1.5">
                        {inputStatus.map(({ id, kind, actual, needed, max, optional }, index) => {
                            const short = needed > 0 && actual < needed;
                            const label = kind === "image" && optional && max
                                ? t("canvas.promptPanel.optionalMedia.image", { actual: Math.min(actual, max), max })
                                : kind === "image" && max && max > needed
                                  ? t("canvas.promptPanel.requiredMedia.imageRange", { actual: Math.min(actual, max), max, min: needed })
                                  : t(`canvas.promptPanel.requiredMedia.${kind}`, { actual: Math.min(actual, needed), needed });
                            return (
                                <span key={`${id}:${index}`} className="inline-flex h-5 items-center gap-1 rounded-[var(--r-sm)] px-2 tabular-nums text-[length:var(--fs-label)]" style={{ background: theme.toolbar.itemHover, color: short ? "var(--destructive)" : theme.node.muted }}>
                                    {label}
                                </span>
                            );
                        })}
                    </div>
                    {missingMedia && !canQuery && <p className="text-[length:var(--fs-caption)]" style={{ color: theme.node.muted }}>{t("canvas.promptPanel.missingMedia")}</p>}
                    {missingFields.length > 0 && <p className="text-[length:var(--fs-caption)]" style={{ color: theme.node.muted }}>{t("settingsPanels.workflow.requiredField", { field: missingFields.map((key) => t(`settingsPanels.workflow.fieldLabels.${key}`, { defaultValue: key })).join("、") })}</p>}
                </div>
            )}

            {/* 一体化无缝输入区（参考 BeefTV）：去掉嵌套重边框与厚底块，直接铺在面板表面 */}
            <div className="relative overflow-hidden" style={{ height: promptHeight }}>
                <CanvasPromptChipInput
                    value={prompt}
                    references={mentionReferences}
                    onChange={updatePrompt}
                    onSubmit={submit}
                    className="thin-scrollbar h-full w-full cursor-text overflow-y-auto overscroll-contain resize-none bg-transparent px-0.5 py-1 pb-5 leading-6 outline-none"
                    style={{ background: "transparent", color: theme.node.text, fontSize: promptFontSize }}
                    placeholder={t(`canvas.promptPanel.${mode === "image" && hasImageContent ? "editImage" : mode === "text" && hasTextContent ? "editText" : mode}`)}
                />
                <CanvasPromptResizeHandle height={promptHeight} min={72} max={360} onResize={setPromptHeight} />
            </div>

            {/* 底部轻盈操作尾栏（参考 BeefTV）：左侧模型选择，右侧无描边参数胶囊 + 圆形单色高亮提交按钮 */}
            <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 pt-1">
                <ModelPicker
                    config={config}
                    value={config.model}
                    onChange={(model) => onConfigChange(node.id, { model })}
                    capability={mode}
                    onMissingConfig={() => openConfigDialog(true)}
                    className="min-w-0 max-w-[210px] grow basis-28"
                />
                <div className="ml-auto flex min-w-0 items-center justify-end gap-1.5">
                    <div className="min-w-0">
                        {workflow ? (
                            <CanvasWorkflowSettings
                                config={config}
                                onChange={(workflowValues) => onConfigChange(node.id, { workflowValues }, changedWorkflowAspectRatio(workflow, config.workflowValues?.[config.model], workflowValues[config.model]))}
                                onOpenChange={onSettingsOpenChange}
                            />
                        ) : mode === "image" ? (
                            <CanvasImageSettingsPopover
                                config={config}
                                placement="topLeft"
                                onConfigChange={(key, value) => onConfigChange(node.id, key === "count" ? { count: Number(value) || 1 } : { [key]: value })}
                                onMissingConfig={() => openConfigDialog(true)}
                                onOpenChange={onSettingsOpenChange}
                            />
                        ) : mode === "video" ? (
                            <CanvasVideoSettingsPopover
                                config={config}
                                onConfigChange={(key, value) => onConfigChange(node.id, videoConfigPatch(key, value))}
                                onOpenChange={onSettingsOpenChange}
                            />
                        ) : mode === "audio" ? (
                            <CanvasAudioSettingsPopover
                                config={config}
                                onConfigChange={(key, value) => onConfigChange(node.id, audioConfigPatch(key, value))}
                                onOpenChange={onSettingsOpenChange}
                            />
                        ) : (
                            <CanvasTextSettingsPopover
                                config={config}
                                count={node.metadata?.textCount || 1}
                                onConfigChange={(_, value) => onConfigChange(node.id, { reasoningEffort: value })}
                                onCountChange={(textCount) => onConfigChange(node.id, { textCount })}
                                onOpenChange={onSettingsOpenChange}
                            />
                        )}
                    </div>
                    <Tooltip title={submitTooltip}>
                        <span className="inline-flex">
                            <button
                                type="button"
                                disabled={submitDisabled}
                                onClick={() => (isRunning ? onStop(node.id) : canQuery ? onQueryTask(node) : submit())}
                                aria-label={submitTooltip}
                                className={`focus-ring inline-flex h-7 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full text-[length:var(--fs-caption)] font-medium transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-45 ${isRunning || canQuery ? "px-2.5" : "w-7 p-0"}`}
                                style={
                                    isRunning
                                        ? { background: "var(--destructive)", color: "var(--destructive-foreground)" }
                                        : submitDisabled
                                            ? { background: theme.toolbar.itemHover, color: theme.node.muted }
                                            : { background: theme.node.activeStroke, color: theme.canvas.background }
                                }
                            >
                                {isRunning ? (
                                    <>
                                        <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
                                        <Square className="size-2.5 fill-current" />
                                    </>
                                ) : waiting ? (
                                    <LoaderCircle aria-hidden className="size-3.5 motion-safe:animate-spin" />
                                ) : canQuery ? (
                                    <>
                                        <RefreshCw className="size-3.5" />
                                        <span>{actionLabel}</span>
                                    </>
                                ) : (
                                    <ArrowUp className="size-3.5" strokeWidth={2.2} />
                                )}
                            </button>
                        </span>
                    </Tooltip>
                </div>
            </div>

            {!waiting && canQuery && (
                <div role="status" className="mt-2 space-y-1 rounded-[var(--r-md)] border border-border bg-[var(--surface-sunken)] px-2.5 py-2 text-[length:var(--fs-caption)]" style={{ color: theme.node.muted }}>
                    <p className="font-medium">{t(canQueryImage ? "canvas.generationHistory.imageTaskPending" : "canvas.promptPanel.resumeVideo")}</p>
                </div>
            )}

            <Modal title={t("canvas.promptPanel.editorTitle")} open={expanded} centered width={760} footer={null} onCancel={() => setExpanded(false)} destroyOnHidden>
                <div data-canvas-no-zoom className="pt-2" onWheelCapture={(event) => event.stopPropagation()}>
                    <CanvasNodeReferenceBar nodeId={node.id} nodes={nodes} connectedNodes={connectedNodes} actions={<CanvasPromptFontControl value={promptFontSize} onChange={setPromptFontSize} />} onDisconnect={onDisconnectReference} onMove={onMoveReference} onReplace={onReplaceReference} videoFrames={mode === "video" && !workflow && videoMode !== "reference"} frameRoles={frameRoles} onStartSelection={(nodeId) => { setExpanded(false); onStartReferenceSelection?.(nodeId); }} />
                    <div className="relative overflow-hidden rounded-xl border" style={{ height: expandedPromptHeight, borderColor: theme.toolbar.border, background: theme.node.fill }}>
                        <CanvasPromptChipInput
                            value={prompt}
                            references={mentionReferences}
                            onChange={updatePrompt}
                            onSubmit={submitFromExpanded}
                            className="thin-scrollbar h-full w-full cursor-text overflow-y-auto rounded-xl p-4 pb-7 leading-6 outline-none"
                            style={{ background: "transparent", color: theme.node.text, fontSize: promptFontSize }}
                            placeholder={t(`canvas.promptPanel.${mode === "image" && hasImageContent ? "editImage" : mode === "text" && hasTextContent ? "editText" : mode}`)}
                        />
                        <CanvasPromptResizeHandle height={expandedPromptHeight} min={240} max={Math.max(320, Math.min(760, window.innerHeight - 220))} onResize={setExpandedPromptHeight} />
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                        <span className="typ-caption tabular-nums text-muted-foreground">
                            {prompt.trim().length} · Ctrl+Enter
                        </span>
                        <div className="flex items-center gap-2">
                            <Button onClick={() => setExpanded(false)}>{t("common.cancel")}</Button>
                            <Tooltip title={submitTooltip}>
                                <span className="inline-flex">
                                    <Button type="primary" disabled={!canSubmit} icon={<ArrowUp className="size-3.5" />} onClick={submitFromExpanded}>
                                        {t("canvas.promptPanel.generate")}
                                    </Button>
                                </span>
                            </Tooltip>
                        </div>
                    </div>
                </div>
            </Modal>
        </div>
    );
}

function videoConfigPatch(key: keyof AiConfig, value: string) {
    if (key === "videoSeconds") return { seconds: value };
    if (key === "videoGenerateAudio") return { generateAudio: value };
    if (key === "videoWatermark") return { watermark: value };
    if (key === "videoMode") return { videoMode: value };
    return { [key]: value };
}

function audioConfigPatch(key: CanvasAudioSettingKey, value: string) {
    if (key === "audioVoice") return { audioVoice: value };
    if (key === "audioFormat") return { audioFormat: value };
    if (key === "audioSpeed") return { audioSpeed: value };
    return { audioInstructions: value };
}
