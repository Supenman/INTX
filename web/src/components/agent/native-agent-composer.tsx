import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Button, Dropdown, Popover, Select, Tooltip } from "antd";
import { ArrowUp, BookOpen, Check, FileText, Image as ImageIcon, Layers, Music2, Paperclip, Square, Video, X } from "lucide-react";

import type { NativeAgentSkill } from "@/lib/agent/harness/native-skill-store";
import type { CanvasTheme } from "@/lib/canvas-theme";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { isImeComposing } from "@/lib/keyboard-event";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

type SlashTrigger = { kind: "@" | "/"; start: number; query: string };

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
    onSelectModel: (value: string) => void;
    onOpenConfig: () => void;
    onContextScopeChange: (scope: "canvas" | "selection") => void;
    onSend: () => void;
    onStop: () => void;
}) {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [trigger, setTrigger] = useState<SlashTrigger | null>(null);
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

    const assetPopover = (
        <div className="w-64 space-y-2 text-xs" style={{ color: theme.node.text }}>
            <div className="flex items-center justify-between font-medium" style={{ color: theme.node.muted }}>
                <span>选择画布素材（{canvasNodes.length}）</span>
                {canvasReferences.length > 0 ? (
                    <button type="button" className="cursor-pointer hover:underline" onClick={onClearCanvasRefs}>
                        清空已选
                    </button>
                ) : null}
            </div>
            {canvasNodes.length === 0 ? (
                <div className="py-6 text-center" style={{ color: theme.node.muted }}>
                    当前画布还没有素材节点
                </div>
            ) : (
                <div className="thin-scrollbar max-h-60 space-y-1 overflow-y-auto pr-0.5">
                    {canvasNodes.map((node) => {
                        const attached = canvasReferences.some((r) => r.nodeId === node.id);
                        const NodeIcon = nodeIconFor(node.type);
                        const thumb = node.type === CanvasNodeType.Image ? node.metadata?.content : undefined;
                        return (
                            <button
                                key={node.id}
                                type="button"
                                onClick={() => onToggleCanvasNodeRef(node)}
                                className="flex w-full cursor-pointer items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition"
                                style={{
                                    borderColor: attached ? theme.node.activeStroke : "transparent",
                                    background: attached ? theme.toolbar.activeBg : theme.toolbar.itemHover,
                                }}
                            >
                                {thumb ? (
                                    <img src={thumb} alt="" className="size-6 shrink-0 rounded object-cover" />
                                ) : (
                                    <span className="grid size-6 shrink-0 place-items-center rounded" style={{ background: theme.node.fill }}>
                                        <NodeIcon className="size-3.5 opacity-75" />
                                    </span>
                                )}
                                <span className="min-w-0 flex-1 truncate font-medium">{node.title || node.id}</span>
                                {attached ? <Check className="size-3.5 shrink-0" style={{ color: theme.node.activeStroke }} /> : null}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );

    return (
        <div className="relative shrink-0 border-t p-3" style={{ borderColor: theme.node.stroke }}>
            {trigger && activeTriggerCount > 0 ? (
                <div
                    className="absolute inset-x-3 bottom-full z-40 mb-2 max-h-56 overflow-y-auto rounded-2xl border p-1.5 shadow-2xl backdrop-blur-xl"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <div className="px-2 py-1 text-xs font-medium" style={{ color: theme.node.muted }}>
                        {trigger.kind === "@" ? "引用画布节点（↑↓ 选择，Enter 确认）" : "调用创作技能（↑↓ 选择，Enter 确认）"}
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
                                      className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition"
                                      style={{ background: idx === triggerIndex ? theme.toolbar.activeBg : "transparent" }}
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
                                  className="flex w-full cursor-pointer flex-col rounded-lg px-2 py-1.5 text-left text-xs transition"
                                  style={{ background: idx === triggerIndex ? theme.toolbar.activeBg : "transparent" }}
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
                            <button type="button" className="cursor-pointer opacity-60 hover:opacity-100" aria-label="移除图片" onClick={() => onRemoveLocalImage(img.id)}>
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
                                <button type="button" className="cursor-pointer opacity-60 hover:opacity-100" aria-label="移除引用" onClick={() => onRemoveCanvasRef(ref.nodeId)}>
                                    <X className="size-3" />
                                </button>
                            </span>
                        );
                    })}
                </div>
            ) : null}

            <div className="rounded-2xl border p-2.5" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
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
                <textarea
                    ref={textareaRef}
                    rows={3}
                    value={prompt}
                    disabled={running}
                    placeholder="描述你的想法，输入 @ 引用画布素材，输入 / 调用技能，或 Ctrl+V 粘贴截图…"
                    className="thin-scrollbar w-full resize-none bg-transparent text-xs leading-5 outline-none"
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

                <div className="mt-1.5 flex items-center gap-1 border-t pt-2" style={{ borderColor: theme.node.stroke }}>
                    <Tooltip title="上传本地参考图（支持 Ctrl+V 粘贴截图）">
                        <Button type="text" size="small" disabled={running || localImages.length >= 4} icon={<Paperclip className="size-3.5" />} onClick={() => fileInputRef.current?.click()} />
                    </Tooltip>
                    <Popover trigger="click" placement="topLeft" open={assetPickerOpen} onOpenChange={setAssetPickerOpen} content={assetPopover}>
                        <Button type="text" size="small" disabled={running} icon={<Layers className="size-3.5" />}>
                            画布素材{canvasReferences.length > 0 ? ` (${canvasReferences.length})` : ""}
                        </Button>
                    </Popover>
                    <Dropdown
                        trigger={["click"]}
                        menu={{ items: skills.map((skill) => ({ key: skill.id, label: skill.name, onClick: () => onPickSkill(skill) })) }}
                    >
                        <Tooltip title="快速调用创作技能（或输入 /）">
                            <Button type="text" size="small" disabled={running} icon={<BookOpen className="size-3.5" />} />
                        </Tooltip>
                    </Dropdown>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-1.5">
                    {textModels.length > 0 ? (
                        <Select
                            size="small"
                            className="min-w-0 flex-1"
                            value={selectedModel || undefined}
                            options={textModels}
                            showSearch
                            optionFilterProp="label"
                            onChange={onSelectModel}
                        />
                    ) : (
                        <Button size="small" className="flex-1" onClick={onOpenConfig}>
                            暂无可用模型，去配置
                        </Button>
                    )}
                    <Select
                        size="small"
                        className="w-24 shrink-0"
                        value={contextScope}
                        onChange={onContextScopeChange}
                        options={[
                            { value: "canvas", label: "当前画布" },
                            { value: "selection", label: "仅选中" },
                        ]}
                    />
                    {running ? (
                        <Tooltip title="立即停止">
                            <button type="button" onClick={onStop} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-destructive text-destructive-foreground transition active:scale-95" aria-label="停止">
                                <Square className="size-3 fill-current" />
                            </button>
                        </Tooltip>
                    ) : (
                        <Tooltip title="发送 (Enter)">
                            <button
                                type="button"
                                disabled={!prompt.trim() && localImages.length === 0 && canvasReferences.length === 0}
                                onClick={() => {
                                    setTrigger(null);
                                    onSend();
                                }}
                                className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                                style={{ background: theme.node.activeStroke, color: theme.canvas.background }}
                                aria-label="发送"
                            >
                                <ArrowUp className="size-3.5" strokeWidth={2.4} />
                            </button>
                        </Tooltip>
                    )}
                </div>
            </div>
        </div>
    );
}
