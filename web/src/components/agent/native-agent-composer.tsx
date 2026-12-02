import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Dropdown, Popover, Tooltip, type MenuProps } from "antd";
import { ArrowUp, Box, Check, ChevronDown, FileText, Image as ImageIcon, Layers, Music2, Paperclip, Plus, Puzzle, Settings2, Square, Video, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { NativeAgentSkill } from "@/lib/agent/harness/native-skill-store";
import type { CanvasTheme } from "@/lib/canvas-theme";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { isImeComposing } from "@/lib/keyboard-event";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

type SlashTrigger = { kind: "@" | "/"; start: number; query: string };

// These menus move with the button even when the side panel changes width without a window resize.
const getPopupAnchor = (trigger: HTMLElement) => trigger.parentElement ?? document.body;

function detectComposerTrigger(value: string, cursor: number): SlashTrigger | null {
    const before = value.slice(0, cursor);
    const match = before.match(/(?:^|\s)([@/])([^\s@/]*)$/);
    if (!match) return null;
    const kind = match[1] as "@" | "/";
    const query = match[2] || "";
    return { kind, start: cursor - query.length - 1, query };
}

function nodeIconFor(type: string) {
    if (type === CanvasNodeType.Image) return ImageIcon;
    if (type === CanvasNodeType.Video) return Video;
    if (type === CanvasNodeType.Audio) return Music2;
    return FileText;
}

function compactModelName(label: string): string {
    const cleaned = label.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim();
    return cleaned.length > 14 ? `${cleaned.slice(0, 13)}…` : cleaned;
}

export function NativeAgentComposer({
    theme,
    textareaRef,
    prompt,
    running,
    canvasNodes,
    canvasReferences,
    localImages,
    skills,
    textModels,
    selectedModel,
    contextScope,
    onPromptChange,
    onPickMention,
    onToggleCanvasNodeRef,
    onClearCanvasRefs,
    onRemoveCanvasRef,
    onAppendLocalImages,
    onRemoveLocalImage,
    onPickSkill,
    onOpenSkillsManager,
    onSelectModel,
    onOpenConfig,
    onContextScopeChange,
    onSend,
    onStop,
}: {
    theme: CanvasTheme;
    textareaRef: RefObject<HTMLTextAreaElement | null>;
    prompt: string;
    running: boolean;
    canvasNodes: CanvasNodeData[];
    canvasReferences: CanvasResourceReference[];
    localImages: Array<{ id: string; name: string; dataUrl: string }>;
    skills: NativeAgentSkill[];
    textModels: Array<{ value: string; label: string }>;
    selectedModel: string;
    contextScope: "canvas" | "selection";
    onPromptChange: (value: string) => void;
    onPickMention: (node: CanvasNodeData, replaceStart: number, replaceLen: number) => void;
    onToggleCanvasNodeRef: (node: CanvasNodeData) => void;
    onClearCanvasRefs: () => void;
    onRemoveCanvasRef: (nodeId: string) => void;
    onAppendLocalImages: (files: FileList | File[]) => void;
    onRemoveLocalImage: (id: string) => void;
    onPickSkill: (skill: NativeAgentSkill, replaceStart?: number, replaceLen?: number) => void;
    onOpenSkillsManager?: () => void;
    onSelectModel: (value: string) => void;
    onOpenConfig: () => void;
    onContextScopeChange: (scope: "canvas" | "selection") => void;
    onSend: () => void;
    onStop: () => void;
}) {
    const { t } = useTranslation();
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [attachPopoverOpen, setAttachPopoverOpen] = useState(false);
    const [trigger, setTrigger] = useState<SlashTrigger | null>(null);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(224, Math.max(96, el.scrollHeight))}px`;
    }, [prompt, textareaRef]);
    const [triggerIndex, setTriggerIndex] = useState(0);

    const nodesById = useMemo(() => new Map(canvasNodes.map((n) => [n.id, n])), [canvasNodes]);

    const mentionCandidates = useMemo(() => {
        if (!trigger || trigger.kind !== "@") return [];
        const q = trigger.query.trim().toLowerCase();
        return canvasNodes
            .filter((node) => !q || (node.title || "").toLowerCase().includes(q) || node.type.toLowerCase().includes(q))
            .slice(0, 8);
    }, [canvasNodes, trigger]);

    const skillCandidates = useMemo(() => {
        if (!trigger || trigger.kind !== "/") return [];
        const q = trigger.query.trim().toLowerCase();
        return skills
            .filter((s) => !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q))
            .slice(0, 8);
    }, [skills, trigger]);

    const activeTriggerCount = trigger?.kind === "@" ? mentionCandidates.length : trigger?.kind === "/" ? skillCandidates.length : 0;

    useEffect(() => {
        setTriggerIndex(0);
    }, [trigger?.kind, trigger?.query]);

    const selectedModelEntry = textModels.find((m) => m.value === selectedModel);
    const modelLabel = selectedModelEntry ? compactModelName(selectedModelEntry.label) : t("agent.nativeComposer.modelFallback");
    const canSend = Boolean(prompt.trim() || localImages.length > 0 || canvasReferences.length > 0);

    const modelMenuItems: NonNullable<MenuProps["items"]> = textModels.length
        ? [
              ...textModels.map((item) => ({
                  key: item.value,
                  label: (
                      <span title={item.label} className={`block max-w-56 truncate text-xs ${item.value === selectedModel ? "font-semibold" : "opacity-75"}`}>
                          {item.label}
                      </span>
                  ),
                  onClick: () => onSelectModel(item.value),
              })),
              { type: "divider" as const },
              {
                  key: "__config__",
                  icon: <Settings2 className="size-3.5" />,
                  label: t("agent.nativeComposer.modelConfig"),
                  onClick: onOpenConfig,
              },
          ]
        : [
              {
                  key: "__config__",
                  icon: <Settings2 className="size-3.5" />,
                  label: t("agent.nativeComposer.noModelConfig"),
                  onClick: onOpenConfig,
              },
          ];

    const skillMenuItems: NonNullable<MenuProps["items"]> = [
        ...skills.map((skill) => ({
            key: skill.id,
            label: (
                <div className="max-w-44 py-0.5">
                    <div className="truncate text-xs font-medium" title={skill.name}>{skill.name}</div>
                    {skill.description ? <div className="truncate text-xs opacity-60">{skill.description}</div> : null}
                </div>
            ),
            onClick: () => onPickSkill(skill),
        })),
        ...(onOpenSkillsManager
            ? [
                  { type: "divider" as const },
                  {
                      key: "__manage_skills__",
                      icon: <Settings2 className="size-3.5" />,
                      label: t("agent.nativeComposer.manageSkills"),
                      onClick: onOpenSkillsManager,
                  },
              ]
            : []),
    ];

    const scopeMenuItems: NonNullable<MenuProps["items"]> = [
        { key: "canvas", label: t("agent.nativeComposer.scopeCanvas"), onClick: () => onContextScopeChange("canvas") },
        { key: "selection", label: t("agent.nativeComposer.scopeSelection"), onClick: () => onContextScopeChange("selection") },
    ];

    const attachPopover = (
        <div className="flex w-64 flex-col gap-2 text-xs" style={{ color: theme.node.text }}>
            <button
                type="button"
                disabled={running || localImages.length >= 4}
                onClick={() => {
                    setAttachPopoverOpen(false);
                    fileInputRef.current?.click();
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left font-medium transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}
            >
                <Paperclip className="size-3.5 shrink-0 opacity-75" />
                <span className="flex-1">{t("agent.nativeComposer.uploadLocalImage")}</span>
                <span className="text-xs opacity-50">Ctrl+V</span>
            </button>

            <div className="flex items-center justify-between pt-1 font-medium" style={{ color: theme.node.muted }}>
                <span className="inline-flex items-center gap-1.5">
                    <Layers className="size-3.5" />
                    {t("agent.nativeComposer.canvasAssets", { count: canvasNodes.length })}
                </span>
                {canvasReferences.length > 0 ? (
                    <button type="button" className="cursor-pointer hover:underline" onClick={onClearCanvasRefs}>
                        {t("agent.nativeComposer.clearSelected")}
                    </button>
                ) : null}
            </div>
            {canvasNodes.length === 0 ? (
                <div className="py-4 text-center" style={{ color: theme.node.muted }}>
                    {t("agent.nativeComposer.emptyCanvasAssets")}
                </div>
            ) : (
                <div className="thin-scrollbar flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
                    {canvasNodes.map((node) => {
                        const attached = canvasReferences.some((r) => r.nodeId === node.id);
                        const NodeIcon = nodeIconFor(node.type);
                        const thumb = node.type === CanvasNodeType.Image ? node.metadata?.content : undefined;
                        return (
                            <button
                                key={node.id}
                                type="button"
                                onClick={() => onToggleCanvasNodeRef(node)}
                                className="flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition hover:bg-[var(--surface-card-hover)]"
                                style={{
                                    borderColor: attached ? theme.node.activeStroke : "transparent",
                                    background: attached ? theme.toolbar.activeBg : undefined,
                                }}
                            >
                                {thumb ? (
                                    <img src={thumb} alt="" className="size-6 shrink-0 rounded object-cover" />
                                ) : (
                                    <span className="grid size-6 shrink-0 place-items-center rounded" style={{ background: theme.node.fill }}>
                                        <NodeIcon className="size-3.5 opacity-75" />
                                    </span>
                                )}
                                <span className="min-w-0 flex-1 truncate font-medium" title={node.title || node.id}>{node.title || node.id}</span>
                                {attached ? <Check className="size-3.5 shrink-0" style={{ color: theme.node.activeStroke }} /> : null}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );

    return (
        <div className="relative shrink-0 px-3 pb-3 pt-1">
            {trigger && activeTriggerCount > 0 ? (
                <div
                    className="absolute inset-x-3 bottom-full z-40 mb-2 flex max-h-56 flex-col gap-1.5 overflow-y-auto rounded-2xl border p-1.5 shadow-2xl backdrop-blur-xl"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <div className="px-2 py-1 text-xs font-medium" style={{ color: theme.node.muted }}>
                        {t(trigger.kind === "@" ? "agent.nativeComposer.mentionHint" : "agent.nativeComposer.skillHint")}
                    </div>
                    {trigger.kind === "@"
                        ? mentionCandidates.map((node, idx) => {
                              const NodeIcon = nodeIconFor(node.type);
                              const thumb = node.type === CanvasNodeType.Image ? node.metadata?.content : undefined;
                              return (
                                  <button
                                      key={node.id}
                                      type="button"
                                      onMouseDown={(e) => {
                                          e.preventDefault();
                                          onPickMention(node, trigger.start, 1 + trigger.query.length);
                                          setTrigger(null);
                                      }}
                                      className="flex w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-[var(--surface-card-hover)]"
                                      style={{ background: idx === triggerIndex ? theme.toolbar.activeBg : undefined }}
                                  >
                                      {thumb ? (
                                          <img src={thumb} alt="" className="size-5 shrink-0 rounded object-cover" />
                                      ) : (
                                          <NodeIcon className="size-3.5 shrink-0 opacity-75" />
                                      )}
                                      <span className="min-w-0 flex-1 truncate font-medium">{node.title || node.id}</span>
                                      <span className="shrink-0 text-xs opacity-55">{node.type}</span>
                                  </button>
                              );
                          })
                        : skillCandidates.map((skill, idx) => (
                              <button
                                  key={skill.id}
                                  type="button"
                                  onMouseDown={(e) => {
                                      e.preventDefault();
                                      onPickSkill(skill, trigger.start, 1 + trigger.query.length);
                                      setTrigger(null);
                                  }}
                                  className="flex w-full shrink-0 cursor-pointer flex-col rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-[var(--surface-card-hover)]"
                                  style={{ background: idx === triggerIndex ? theme.toolbar.activeBg : undefined }}
                              >
                                  <span className="font-medium">{skill.name}</span>
                                  {skill.description ? <span className="truncate text-xs opacity-60">{skill.description}</span> : null}
                              </button>
                          ))}
                </div>
            ) : null}

            {canvasReferences.length > 0 || localImages.length > 0 ? (
                <div className="mb-2 flex flex-wrap gap-1.5">
                    {localImages.map((img) => (
                        <span
                            key={img.id}
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border py-0.5 pl-1 pr-1.5 text-xs"
                            style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}
                        >
                            <img src={img.dataUrl} alt="" className="size-5 rounded object-cover" />
                            <span className="max-w-32 truncate">{img.name}</span>
                            <button type="button" className="cursor-pointer opacity-60 hover:opacity-100" aria-label={t("agent.nativeComposer.removeImage")} onClick={() => onRemoveLocalImage(img.id)}>
                                <X className="size-3" />
                            </button>
                        </span>
                    ))}
                    {canvasReferences.map((ref) => {
                        const node = nodesById.get(ref.nodeId);
                        const imgUrl = node?.type === CanvasNodeType.Image ? node.metadata?.content : undefined;
                        const RefIcon = nodeIconFor(ref.kind);
                        return (
                            <span
                                key={ref.nodeId}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border py-0.5 pl-1 pr-1.5 text-xs"
                                style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}
                            >
                                {imgUrl ? <img src={imgUrl} alt="" className="size-5 rounded object-cover" /> : <RefIcon className="size-3.5 shrink-0 opacity-70" />}
                                <span className="max-w-32 truncate">{ref.label}</span>
                                <button type="button" className="cursor-pointer opacity-60 hover:opacity-100" aria-label={t("agent.nativeComposer.removeRef")} onClick={() => onRemoveCanvasRef(ref.nodeId)}>
                                    <X className="size-3" />
                                </button>
                            </span>
                        );
                    })}
                </div>
            ) : null}

            <div className="rounded-2xl border border-border/80 px-3.5 pt-3 pb-2.5 transition-colors focus-within:border-foreground/35" style={{ background: theme.node.fill }}>
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                        if (event.target.files?.length) onAppendLocalImages(event.target.files);
                        event.target.value = "";
                    }}
                />

                <div className="relative">
                    {!prompt ? (
                        <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center gap-1 text-xs leading-5 select-none"
                            style={{ color: theme.node.placeholder }}
                        >
                            <span>{t("agent.nativeComposer.placeholderAgent")}</span>
                            <kbd className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border px-1 font-mono text-[length:var(--fs-micro)]" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                                @
                            </kbd>
                            <span>{t("agent.nativeComposer.hintAssets")}</span>
                            <span className="opacity-50">·</span>
                            <kbd className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border px-1 font-mono text-[length:var(--fs-micro)]" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                                /
                            </kbd>
                            <span>{t("agent.nativeComposer.hintSkill")}</span>
                        </div>
                    ) : null}

                    <textarea
                        ref={textareaRef}
                        rows={4}
                        value={prompt}
                        disabled={running}
                        className="thin-scrollbar block max-h-56 min-h-24 w-full resize-none bg-transparent text-xs leading-5 outline-none"
                        style={{ color: theme.node.text }}
                        onChange={(event) => {
                            const val = event.target.value;
                            onPromptChange(val);
                            setTrigger(detectComposerTrigger(val, event.target.selectionStart ?? val.length));
                        }}
                        onClick={(event) => setTrigger(detectComposerTrigger(prompt, event.currentTarget.selectionStart ?? prompt.length))}
                        onPaste={(event) => {
                            const files = Array.from(event.clipboardData?.items || [])
                                .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
                                .map((item) => item.getAsFile())
                                .filter((file): file is File => Boolean(file));
                            if (files.length) {
                                event.preventDefault();
                                onAppendLocalImages(files);
                            }
                        }}
                        onKeyDown={(event) => {
                            if (trigger && activeTriggerCount > 0) {
                                if (event.key === "ArrowDown") {
                                    event.preventDefault();
                                    setTriggerIndex((i) => (i + 1) % activeTriggerCount);
                                    return;
                                }
                                if (event.key === "ArrowUp") {
                                    event.preventDefault();
                                    setTriggerIndex((i) => (i - 1 + activeTriggerCount) % activeTriggerCount);
                                    return;
                                }
                                if ((event.key === "Enter" || event.key === "Tab") && !isImeComposing(event)) {
                                    event.preventDefault();
                                    if (trigger.kind === "@" && mentionCandidates[triggerIndex]) {
                                        onPickMention(mentionCandidates[triggerIndex], trigger.start, 1 + trigger.query.length);
                                    } else if (trigger.kind === "/" && skillCandidates[triggerIndex]) {
                                        onPickSkill(skillCandidates[triggerIndex], trigger.start, 1 + trigger.query.length);
                                    }
                                    setTrigger(null);
                                    return;
                                }
                                if (event.key === "Escape") {
                                    event.preventDefault();
                                    setTrigger(null);
                                    return;
                                }
                            }
                            if (event.key === "Enter" && !event.shiftKey && !isImeComposing(event)) {
                                event.preventDefault();
                                setTrigger(null);
                                onSend();
                            }
                        }}
                    />
                </div>

                {/* 单行极简底栏：左（+ | 模型 | 技能） · 右（范围 ∨ + 圆形发送） */}
                <div className="mt-2.5 flex items-center justify-between gap-1.5">
                    <div className="relative flex min-w-0 flex-1 items-center gap-1">
                        <Popover trigger="click" placement="topLeft" getPopupContainer={getPopupAnchor} open={attachPopoverOpen} onOpenChange={setAttachPopoverOpen} content={attachPopover}>
                            <Tooltip title={t("agent.nativeComposer.attachTooltip")} getPopupContainer={getPopupAnchor} open={attachPopoverOpen ? false : undefined}>
                                <button
                                    type="button"
                                    disabled={running}
                                    aria-label={t("agent.nativeComposer.attachAria")}
                                    className="relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                                    style={{ background: theme.toolbar.itemHover, color: theme.node.text }}
                                >
                                    <Plus className="size-3.5" />
                                    {canvasReferences.length + localImages.length > 0 ? (
                                        <span className="absolute -right-1 -top-1 grid size-3.5 place-items-center rounded-full bg-foreground text-[length:var(--fs-micro)] font-semibold text-background">
                                            {canvasReferences.length + localImages.length}
                                        </span>
                                    ) : null}
                                </button>
                            </Tooltip>
                        </Popover>

                        <Dropdown trigger={["click"]} placement="topLeft" getPopupContainer={getPopupAnchor} menu={{ items: modelMenuItems, selectedKeys: selectedModel ? [selectedModel] : [] }}>
                            <button
                                type="button"
                                disabled={running}
                                title={selectedModelEntry?.label || t("agent.nativeComposer.selectModel")}
                                className="inline-flex h-7 min-w-0 max-w-28 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-xs font-medium transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                                style={{ color: theme.node.muted }}
                            >
                                <Box className="size-3.5 shrink-0 opacity-80" />
                                <span className="truncate">{modelLabel}</span>
                            </button>
                        </Dropdown>

                        <span aria-hidden className="h-3 w-px shrink-0 opacity-25" style={{ background: theme.node.text }} />

                        <div className="relative shrink-0">
                            <Dropdown trigger={["click"]} placement="topCenter" getPopupContainer={getPopupAnchor} menu={{ items: skillMenuItems }}>
                                <button
                                    type="button"
                                    disabled={running}
                                    className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-xs font-medium transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                                    style={{ color: theme.node.muted }}
                                >
                                    <Puzzle className="size-3.5 shrink-0 opacity-80" />
                                    <span>{t("agent.nativeComposer.skills")}</span>
                                </button>
                            </Dropdown>
                        </div>
                    </div>

                    <div className="relative flex shrink-0 items-center gap-1">
                        <Dropdown trigger={["click"]} placement="topRight" getPopupContainer={getPopupAnchor} menu={{ items: scopeMenuItems, selectedKeys: [contextScope] }}>
                            <button
                                type="button"
                                disabled={running}
                                className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 rounded-lg px-2 text-xs font-medium transition hover:bg-[var(--surface-card-hover)] disabled:opacity-40"
                                style={{ color: theme.node.muted }}
                            >
                                <span>{t(contextScope === "canvas" ? "agent.nativeComposer.scopeCanvas" : "agent.nativeComposer.scopeSelection")}</span>
                                <ChevronDown className="size-3 opacity-65" />
                            </button>
                        </Dropdown>

                        {running ? (
                            <Tooltip title={t("agent.nativeComposer.stop")}>
                                <button type="button" onClick={onStop} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-destructive text-destructive-foreground transition active:scale-95" aria-label={t("agent.nativeComposer.stop")}>
                                    <Square className="size-3 fill-current" />
                                </button>
                            </Tooltip>
                        ) : (
                            <Tooltip title={t("agent.nativeComposer.sendTooltip")}>
                                <button
                                    type="button"
                                    disabled={!canSend}
                                    onClick={() => {
                                        setTrigger(null);
                                        onSend();
                                    }}
                                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-95 disabled:cursor-not-allowed"
                                    style={
                                        !canSend
                                            ? { background: theme.toolbar.itemHover, color: theme.node.muted }
                                            : { background: theme.node.activeStroke, color: theme.canvas.background }
                                    }
                                    aria-label={t("agent.nativeComposer.sendAria")}
                                >
                                    <ArrowUp className="size-3.5" strokeWidth={2.2} />
                                </button>
                            </Tooltip>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
