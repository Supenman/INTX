import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, FileText, Group, Image as ImageIcon, Lock, Music2, Pencil, Plus, Video } from "lucide-react";
import { getNodeVersionsInfo } from "@/domain/node/node-versions";

import { canvasThemes } from "@/lib/canvas-theme";
import { isNativeMediaControlHit } from "@/lib/canvas/canvas-project-helpers";
import { getNodeDefinition, isBuiltinNodeType } from "@/lib/canvas/node-registry";
import { renderPluginIcon } from "@/lib/canvas/plugin-icon";
import { NODE_DRAG_EXCLUDED_SELECTOR, NODE_EDITABLE_SELECTOR, resolvePluginCaptureDragIntent } from "@/lib/canvas/node-drag-guard";
import { buildNodeContext } from "@/lib/canvas/plugin-node-context";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeErrorBoundary } from "@/components/layout/app-error-boundary";
import { ImageInfoBar, NodeContent } from "./canvas-node-content";
import { CanvasNodeType, type CanvasNodeData, type Position } from "@/types/canvas";
import type { CanvasNodeContext, CanvasPluginHost } from "@/types/canvas-plugin";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { useTranslation } from "react-i18next";

type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
const selectionBlue = "#2f80ff";
const nodeTitleIcons: Partial<Record<CanvasNodeData["type"], typeof ImageIcon>> = { [CanvasNodeType.Image]: ImageIcon, [CanvasNodeType.Video]: Video, [CanvasNodeType.Text]: FileText, [CanvasNodeType.Audio]: Music2, [CanvasNodeType.Group]: Group };

type CanvasNodeProps = {
    data: CanvasNodeData;
    scale: number;
    isSelected: boolean;
    isDragging?: boolean;
    suppressDecorations?: boolean;
    isRelated: boolean;
    isFocusRelated: boolean;
    isConnectionTarget: boolean;
    justConnectedSide?: "left" | "right";
    isConnecting: boolean;
    connectingHandleType?: "source" | "target";
    referenceSelectionState?: "target" | "disabled" | "available";
    showPanel: boolean;
    showImageInfo: boolean;
    mentionReferences?: CanvasResourceReference[];
    pluginHost?: CanvasPluginHost;
    registryVersion?: number;
    renderPanel?: (node: CanvasNodeData) => ReactNode;
    groupChildCount?: number;
    isGroupDropTarget?: boolean;
    batchExpanded?: boolean;
    /** 在时间线视频轨中的镜头序号（从 1 开始）；不在时间线上时为 undefined。 */
    /** 时间线播放头正命中该镜头时，画布上高亮显示。 */
    onOpenVersions?: (node: CanvasNodeData) => void;
    onStepVersion?: (node: CanvasNodeData, delta: -1 | 1) => void;
    onPointerDown: (event: React.PointerEvent, nodeId: string) => void;
    onSelectCapture?: (event: React.PointerEvent, nodeId: string) => void;
    onHoverStart: (nodeId: string) => void;
    onHoverEnd: (nodeId: string) => void;
    onConnectStart: (event: React.PointerEvent, nodeId: string, handleType: "source" | "target") => void;
    onConnectQuickAdd: (nodeId: string, handleType: "source" | "target") => void;
    onResizeStart: (nodeId: string) => void;
    onResize: (nodeId: string, width: number, height: number, position?: Position) => void;
    onResizeEnd: (nodeId: string) => void;
    onContentChange: (nodeId: string, content: string) => void;
    onTitleChange: (nodeId: string, title: string) => void;
    onToggleBatch?: (nodeId: string) => void;
    onSetBatchPrimary?: (nodeId: string, itemId: string) => void;
    onDuplicateBatchImage?: (node: CanvasNodeData, imageId: string) => void;
    onDownloadBatchImage?: (node: CanvasNodeData, imageId: string) => void;
    onRetryBatchImage?: (node: CanvasNodeData, imageId: string) => void;
    onDeleteBatchImage?: (nodeId: string, imageId: string) => void;
    onRetry?: (node: CanvasNodeData) => void;
    onUnlockRetry?: (node: CanvasNodeData) => void;
    onViewImage?: (node: CanvasNodeData, imageId?: string) => void;
    onSelectReference?: (nodeId: string) => void;
    onContextMenu: (event: React.MouseEvent, nodeId: string) => void;
};


export const CanvasNode = React.memo(function CanvasNode({
    data,
    scale,
    isSelected,
    isDragging = false,
    suppressDecorations = false,
    isRelated,
    isFocusRelated,
    isConnectionTarget,
    justConnectedSide,
    isConnecting,
    connectingHandleType,
    referenceSelectionState,
    showPanel,
    showImageInfo,
    mentionReferences = [],
    pluginHost,
    renderPanel,
    groupChildCount = 0,
    isGroupDropTarget = false,
    batchExpanded = false,
    onOpenVersions,
    onStepVersion,
    onPointerDown,
    onSelectCapture,
    onHoverStart,
    onHoverEnd,
    onConnectStart,
    onConnectQuickAdd,
    onResizeStart,
    onResize,
    onResizeEnd,
    onContentChange,
    onTitleChange,
    onToggleBatch,
    onSetBatchPrimary,
    onDuplicateBatchImage,
    onDownloadBatchImage,
    onRetryBatchImage,
    onDeleteBatchImage,
    onRetry,
    onUnlockRetry,
    onViewImage,
    onSelectReference,
    onContextMenu,
}: CanvasNodeProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { t } = useTranslation();
    const [hovered, setHovered] = useState(false);
    const definition = getNodeDefinition(data.type);
    const pluginContext = useMemo<CanvasNodeContext | null>(() => (pluginHost ? buildNodeContext(pluginHost, data, theme, scale, isSelected) : null), [pluginHost, data, theme, scale, isSelected]);
    const [isEditingContent, setIsEditingContent] = useState(false);
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState(data.title || "");
    const hasImageContent = data.type === CanvasNodeType.Image && Boolean(data.metadata?.content);
    const hasVideoContent = data.type === CanvasNodeType.Video && Boolean(data.metadata?.content);
    const hasAudioContent = data.type === CanvasNodeType.Audio && Boolean(data.metadata?.content);
    const isGroup = data.type === CanvasNodeType.Group;
    const batchCount = data.type === CanvasNodeType.Image ? data.metadata?.images?.length || 0 : data.type === CanvasNodeType.Text ? data.metadata?.texts?.length || 0 : 0;
    const isBatchRoot = batchCount > 1;
    // Nodes with the interaction/move toggle ignore content pointer events in move mode and allow interaction in interactive mode.
    // forceInteractive states such as editing stay interactive, as do empty nodes so their upload and generation actions remain usable.
    const supportsInteractionToggle = Boolean(definition?.interactionToggle);
    const forceInteractive = supportsInteractionToggle ? Boolean(definition?.forceInteractive?.(data)) : false;
    const contentInteractive = !supportsInteractionToggle || forceInteractive || !data.metadata?.content ? true : Boolean(data.metadata?.interactive);
    // Transparent nodes such as SVGs blend into the canvas while retaining outlines for selected or related states.
    const transparentBg = Boolean(definition?.transparentBackground) && Boolean(data.metadata?.content);
    const isActive = isConnectionTarget || isSelected || isFocusRelated;
    const TitleIcon = nodeTitleIcons[data.type];
    const hasTitleIcon = Boolean(TitleIcon || definition?.icon);
    const expandedTitle = data.type !== CanvasNodeType.Image && (isActive || hovered || isEditingTitle);
    const hasInlineVersions = (data.metadata?.versions?.length ?? 0) > 1;
    const rawTitleWidth = expandedTitle ? Math.max(160, Math.min(320, data.width * scale)) : Math.min(240, Math.max(112, data.width * scale));
    const titleHeaderWidth = hasInlineVersions ? Math.max(68, rawTitleWidth - 84) : rawTitleWidth;
    const imageBorderColor = isActive ? theme.node.activeStroke : isRelated ? theme.node.muted : "transparent";
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const titleInputRef = useRef<HTMLInputElement>(null);
    const resizeRef = useRef({
        isResizing: false,
        pointerId: -1,
        corner: "bottom-right" as ResizeCorner,
        startX: 0,
        startY: 0,
        startLeft: 0,
        startTop: 0,
        startWidth: 0,
        startHeight: 0,
        scale: 1,
        keepRatio: false,
        ratio: 1,
    });

    useEffect(() => { setTitleDraft(data.title || ""); }, [data.title]);
    useEffect(() => {
        if (!isEditingTitle) return;
        titleInputRef.current?.focus({ preventScroll: true });
        titleInputRef.current?.select();
    }, [isEditingTitle]);

    const finishTitleEditing = useCallback(() => {
        const title = titleDraft.trim() || data.title || t("canvas.node.untitled");
        setTitleDraft(title);
        setIsEditingTitle(false);
        if (title !== data.title) onTitleChange(data.id, title);
    }, [data.id, data.title, onTitleChange, t, titleDraft]);

    useEffect(() => {
        if (!isEditingTitle) return;
        const handleOutsidePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Node && titleInputRef.current?.contains(target)) return;
            finishTitleEditing();
        };
        window.addEventListener("pointerdown", handleOutsidePointerDown, true);
        return () => window.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    }, [finishTitleEditing, isEditingTitle]);

    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;

        const handleWheel = (event: WheelEvent) => event.stopPropagation();
        textarea.addEventListener("wheel", handleWheel, { passive: false });
        return () => textarea.removeEventListener("wheel", handleWheel);
    }, [data.type, isEditingContent]);

    useEffect(() => {
        if (!isEditingContent) return;
        const textarea = textareaRef.current;
        textarea?.focus({ preventScroll: true });
        textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
    }, [isEditingContent]);

    useEffect(() => {
        if (!isEditingContent) return;

        const handleOutsidePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (isEditingContent && textareaRef.current?.contains(target)) return;

            setIsEditingContent(false);
        };

        window.addEventListener("pointerdown", handleOutsidePointerDown, true);
        return () => window.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    }, [isEditingContent]);

    const handleResizeMove = useCallback(
        (event: PointerEvent) => {
            if (!resizeRef.current.isResizing || event.pointerId !== resizeRef.current.pointerId) return;

            const dx = (event.clientX - resizeRef.current.startX) / resizeRef.current.scale;
            const dy = (event.clientY - resizeRef.current.startY) / resizeRef.current.scale;
            const isMediaNode = data.type === CanvasNodeType.Image || data.type === CanvasNodeType.Video;
            const minWidth = isMediaNode ? 420 : 220;
            const minHeight = isMediaNode ? 236 : 160;
            const startRight = resizeRef.current.startLeft + resizeRef.current.startWidth;
            const startBottom = resizeRef.current.startTop + resizeRef.current.startHeight;
            const fromLeft = resizeRef.current.corner.includes("left");
            const fromTop = resizeRef.current.corner.includes("top");
            const rawWidth = Math.max(minWidth, resizeRef.current.startWidth + (fromLeft ? -dx : dx));
            const rawHeight = Math.max(minHeight, resizeRef.current.startHeight + (fromTop ? -dy : dy));
            let width = rawWidth;
            let height = rawHeight;
            if (resizeRef.current.keepRatio) {
                const ratio = resizeRef.current.ratio;
                if (Math.abs(dx) >= Math.abs(dy)) {
                    height = width / ratio;
                } else {
                    width = height * ratio;
                }
                if (height < minHeight) {
                    height = minHeight;
                    width = height * ratio;
                }
                if (width < minWidth) {
                    width = minWidth;
                    height = width / ratio;
                }
            }

            onResize(data.id, width, height, {
                x: fromLeft ? startRight - width : resizeRef.current.startLeft,
                y: fromTop ? startBottom - height : resizeRef.current.startTop,
            });
        },
        [data.id, data.type, onResize],
    );

    const handleResizeUp = useCallback((event?: Event) => {
        if (event instanceof PointerEvent && event.pointerId !== resizeRef.current.pointerId) return;
        if (!resizeRef.current.isResizing) return;
        resizeRef.current.isResizing = false;
        resizeRef.current.pointerId = -1;
        window.removeEventListener("pointermove", handleResizeMove);
        window.removeEventListener("pointerup", handleResizeUp);
        window.removeEventListener("blur", handleResizeUp);
        window.removeEventListener("pointercancel", handleResizeUp);
        onResizeEnd(data.id);
    }, [data.id, handleResizeMove, onResizeEnd]);

    const handleResizePointerDown = (event: React.PointerEvent, corner: ResizeCorner) => {
        event.stopPropagation();
        if (event.button !== 0 || resizeRef.current.isResizing) return;
        event.preventDefault();
        onResizeStart(data.id);
        resizeRef.current = {
            isResizing: true,
            pointerId: event.pointerId,
            corner,
            startX: event.clientX,
            startY: event.clientY,
            startLeft: data.position.x,
            startTop: data.position.y,
            startWidth: data.width,
            startHeight: data.height,
            scale,
            keepRatio: (data.type === CanvasNodeType.Image && !data.metadata?.freeResize) || data.type === CanvasNodeType.Video || Boolean(definition?.keepAspectRatio?.(data)),
            ratio: (data.metadata?.naturalWidth || data.width) / (data.metadata?.naturalHeight || data.height || 1),
        };
        window.addEventListener("pointermove", handleResizeMove);
        window.addEventListener("pointerup", handleResizeUp);
        window.addEventListener("blur", handleResizeUp);
        window.addEventListener("pointercancel", handleResizeUp);
    };

    useEffect(() => () => handleResizeUp(), [handleResizeUp]);

    const currentStatus = data.metadata?.status || "idle";
    const prevStatusRef = useRef(currentStatus);
    const [justCompleted, setJustCompleted] = useState(false);

    useEffect(() => {
        const prev = prevStatusRef.current;
        prevStatusRef.current = currentStatus;
        if (prev === "loading" && currentStatus !== "loading" && currentStatus !== "error") {
            setJustCompleted(true);
            const timer = window.setTimeout(() => setJustCompleted(false), 680);
            return () => window.clearTimeout(timer);
        }
    }, [currentStatus]);

    return (
        <div
            data-node-id={data.id} data-node-status={currentStatus} data-connection-target={isConnectionTarget ? (connectingHandleType === "target" ? "right" : "left") : undefined} data-just-connected={justConnectedSide} data-just-completed={justCompleted ? "true" : undefined} data-resizing={resizeRef.current.isResizing ? "true" : undefined} data-resize-label={`${Math.round(data.width)} × ${Math.round(data.height)}`} role="group" aria-label={data.title || t("canvas.node.untitled")} tabIndex={-1}
            className={`node-element group/node absolute flex select-none flex-col transition-shadow duration-200 ${isGroup ? "z-[5]" : isSelected ? "z-50" : "z-10"} ${isDragging ? "cursor-grabbing" : referenceSelectionState === "available" ? "cursor-pointer" : referenceSelectionState ? "cursor-not-allowed" : ""}`}
            style={{
                transform: `translate3d(${data.position.x}px, ${data.position.y}px, 0)`,
                width: data.width,
                height: data.height,
                contain: "layout style",
                "--node-scale": scale, "--node-accent": theme.node.activeStroke, "--node-resize-bg": theme.toolbar.panel, "--node-resize-border": theme.toolbar.border, "--node-resize-text": theme.node.text,
            } as React.CSSProperties}
            onMouseEnter={() => {
                setHovered(true);
                onHoverStart(data.id);
            }}
            onMouseLeave={() => {
                setHovered(false);
                onHoverEnd(data.id);
            }}
            onPointerDownCapture={(event) => {
                const target = event.target instanceof Element ? event.target : null;
                if (!referenceSelectionState && !target?.closest("[data-canvas-node-control],[data-canvas-node-resize]")) onSelectCapture?.(event, data.id);
            }}
            onContextMenu={(event) => {
                if (referenceSelectionState) event.preventDefault();
                else onContextMenu(event, data.id);
            }}
        >
            {(() => {
                const versionInfo = getNodeVersionsInfo(data);
                if (versionInfo.count > 1 && onOpenVersions) {
                    const showControls = isSelected || hovered;
                    return (
                        <div
                            data-inline-version-pill
                            data-canvas-node-control="true"
                            className="absolute bottom-full right-1 z-[66] mb-1 inline-flex items-center gap-0.5 rounded-md border px-1 py-0.5 text-[length:var(--fs-label)] font-medium tabular-nums transition-all duration-150"
                            style={{
                                transform: `scale(${1 / Math.max(scale, 0.05)})`,
                                transformOrigin: "right bottom",
                                background: showControls ? theme.toolbar.panel : "transparent",
                                borderColor: showControls ? theme.toolbar.border : "transparent",
                                color: showControls ? theme.node.text : theme.node.muted,
                            }}
                            onMouseDown={(event) => event.stopPropagation()}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                        >
                            {showControls && onStepVersion ? (
                                <button
                                    type="button"
                                    aria-label={t("canvas.versionCompare.prevVersion")}
                                    className="grid size-4 cursor-pointer place-items-center rounded opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                    onClick={() => onStepVersion(data, -1)}
                                >
                                    <ChevronLeft className="size-3" />
                                </button>
                            ) : null}
                            <button
                                type="button"
                                title={t("canvas.node.openVersions")}
                                className="cursor-pointer rounded px-1 py-0.5 leading-none transition hover:bg-[var(--surface-card-hover)]"
                                onClick={() => onOpenVersions(data)}
                            >
                                {versionInfo.activeVersion?.label || `v${versionInfo.activeIndex + 1}`}/{versionInfo.count}
                            </button>
                            {showControls && onStepVersion ? (
                                <button
                                    type="button"
                                    aria-label={t("canvas.versionCompare.nextVersion")}
                                    className="grid size-4 cursor-pointer place-items-center rounded opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                    onClick={() => onStepVersion(data, 1)}
                                >
                                    <ChevronRight className="size-3" />
                                </button>
                            ) : null}
                        </div>
                    );
                }
                if (data.type !== CanvasNodeType.Image && data.metadata?.versionLabel && onOpenVersions) {
                    return (
                        <button
                            type="button"
                            data-version-badge={data.metadata.versionLabel}
                            title={`${t("canvas.node.versionBadge", { label: data.metadata.versionLabel })}${data.metadata.versionPrimary ? ` · ${t("canvas.node.versionBadgePrimary")}` : ""} · ${t("canvas.node.openVersions")}`}
                            className="absolute left-2 top-2 z-[66] rounded-full border px-2 py-1 text-xs font-medium shadow-sm"
                            style={{ background: data.metadata.versionPrimary ? theme.toolbar.activeBg : theme.toolbar.panel, borderColor: data.metadata.versionPrimary ? theme.node.activeStroke : theme.toolbar.border, color: data.metadata.versionPrimary ? theme.node.activeStroke : theme.node.text }}
                            onMouseDown={(event) => event.stopPropagation()}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => { event.stopPropagation(); onOpenVersions(data); }}
                        >
                            {data.metadata.versionLabel}
                        </button>
                    );
                }
                return null;
            })()}
            {(!referenceSelectionState || referenceSelectionState === "target") && (hasTitleIcon || isSelected || hovered || isEditingTitle) && (
                <div data-canvas-node-title data-canvas-node-control={isEditingTitle ? "true" : undefined} className={`absolute bottom-full left-1 z-[65] mb-1 ${isEditingTitle ? "" : "cursor-grab active:cursor-grabbing"}`} style={{ width: titleHeaderWidth, transform: `scale(${1 / Math.max(scale, 0.05)})`, transformOrigin: "left bottom" }} onPointerDown={(event) => { if (isEditingTitle || (event.target instanceof Element && event.target.closest(".canvas-node-title-edit-icon"))) { event.stopPropagation(); return; } if (!referenceSelectionState) onPointerDown(event, data.id); }}>
                    {isEditingTitle ? (
                        <input
                            ref={titleInputRef}
                            value={titleDraft}
                            maxLength={64}
                            className="h-6 max-w-full border-0 border-b border-dashed bg-transparent px-0 text-left text-xs font-medium outline-none"
                            style={{ borderColor: theme.node.muted, color: theme.node.text }}
                            onChange={(event) => setTitleDraft(event.target.value)}
                            onBlur={finishTitleEditing}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") finishTitleEditing();
                                if (event.key === "Escape") {
                                    setTitleDraft(data.title || "");
                                    setIsEditingTitle(false);
                                }
                            }}
                        />
                    ) : (
                        <button
                            type="button"
                            className="group/title flex max-w-full items-center gap-1.5 border-b border-dashed border-transparent text-left text-sm leading-5 motion-safe:transition-colors hover:border-current"
                            style={{ color: isActive || hovered ? theme.node.text : theme.node.muted }}
                            title={t("canvas.node.renameHint")}
                            onClick={(event) => {
                                event.stopPropagation();
                                if (event.detail !== 0 && !(event.target instanceof Element && event.target.closest(".canvas-node-title-edit-icon"))) return;
                                setIsEditingTitle(true);
                            }}
                            onDoubleClick={(event) => { event.stopPropagation(); setIsEditingTitle(true); }}
                        >
                            {TitleIcon ? <TitleIcon aria-hidden className="size-3.5 shrink-0" /> : null}
                            {!TitleIcon && definition?.icon ? <span aria-hidden className="grid size-3.5 shrink-0 place-items-center [&_svg]:size-3.5">{typeof definition.icon === "string" ? renderPluginIcon(data.type, definition.title, "size-3.5") : definition.icon}</span> : null}
                            <span className={expandedTitle ? "min-w-0 flex-1 whitespace-normal wrap-break-word" : "min-w-0 flex-1 truncate"}>{data.title || t("canvas.node.untitled")}</span>
                            <Pencil aria-hidden className={`canvas-node-title-edit-icon size-3 shrink-0 ${suppressDecorations ? "opacity-0" : `group-focus-visible/title:opacity-100 group-hover/title:opacity-100 ${isSelected ? "opacity-60" : "opacity-0"}`}`} />
                        </button>
                    )}
                </div>
            )}

            <div
                className={`canvas-node-frame relative h-full w-full overflow-visible rounded-[var(--r-lg)] border motion-safe:transition-[border-color,box-shadow,transform] motion-safe:duration-200 motion-safe:ease-out ${isGroup ? "backdrop-blur-md" : ""}`}
                style={{
                    background: isGroup ? `color-mix(in srgb, ${theme.node.panel} 44%, transparent)` : hasImageContent || hasVideoContent || transparentBg ? "transparent" : theme.node.fill,
                    // 静止/媒体节点用透明描边占位：选中时只换颜色不换宽度，避免边界跳动。
                    borderColor: isGroup ? (isGroupDropTarget ? selectionBlue : isActive ? theme.node.activeStroke : theme.node.stroke) : hasImageContent ? imageBorderColor : isActive ? theme.node.activeStroke : isRelated ? theme.node.muted : transparentBg || (hasTitleIcon && !hovered) ? "transparent" : theme.node.stroke,
                    borderStyle: isGroup || (Boolean(definition?.transparentBackground) && !data.metadata?.content) ? "dashed" : "solid",
                    boxShadow: isGroupDropTarget ? `0 0 0 2px ${selectionBlue}66, inset 0 0 0 999px ${selectionBlue}10` : isActive ? `0 0 0 1.5px ${theme.node.activeStroke}99, ${theme.node.hoverShadow}` : isRelated ? `0 0 0 1px ${theme.node.muted}55, ${theme.node.hoverShadow}` : hasImageContent || transparentBg ? undefined : theme.node.shadow,
                }}
                onPointerDownCapture={(event) => {
                    const target = event.target instanceof Element ? event.target : null;
                    const intent = resolvePluginCaptureDragIntent({
                        button: event.button,
                        target,
                        isBuiltin: isBuiltinNodeType(data.type),
                        hasReferenceSelection: Boolean(referenceSelectionState),
                        supportsInteractionToggle,
                        interactive: Boolean(data.metadata?.interactive),
                        forceInteractive,
                        activeElement: document.activeElement,
                        isMediaControlHit: isNativeMediaControlHit(target, event.clientY),
                    });
                    if (intent.action === "allow-inner") return;
                    if (intent.action === "drag-or-focus") {
                        const startX = event.clientX;
                        const startY = event.clientY;
                        const pointerId = event.pointerId;
                        const { editable } = intent;
                        const onUp = (upEvent: PointerEvent) => {
                            if (upEvent.pointerId !== pointerId) return;
                            window.removeEventListener("pointerup", onUp, true);
                            window.removeEventListener("pointercancel", onUp, true);
                            if (upEvent.type === "pointerup" && Math.hypot(upEvent.clientX - startX, upEvent.clientY - startY) < 4) {
                                editable.focus({ preventScroll: true });
                            }
                        };
                        window.addEventListener("pointerup", onUp, true);
                        window.addEventListener("pointercancel", onUp, true);
                        event.preventDefault();
                    }
                    // 捕获期统一接管插件节点拖拽：即使第三方插件在内部调用 stopPropagation() 或加了 data-canvas-no-zoom 也不会锁死拖拽
                    event.stopPropagation();
                    onPointerDown(event, data.id);
                }}
                onPointerDown={(event) => {
                    const target = event.target instanceof Element ? event.target : null;
                    const explicitInteractive = supportsInteractionToggle && Boolean(data.metadata?.interactive) && !forceInteractive;
                    if (explicitInteractive || target?.closest(`${NODE_DRAG_EXCLUDED_SELECTOR},${NODE_EDITABLE_SELECTOR}`) || isNativeMediaControlHit(target, event.clientY)) {
                        event.stopPropagation();
                        return;
                    }
                    if (!referenceSelectionState) onPointerDown(event, data.id);
                    else if (event.button === 0 && referenceSelectionState === "available") {
                        event.stopPropagation();
                        onSelectReference?.(data.id);
                    }
                }}
                onDoubleClick={(event) => {
                    if (referenceSelectionState) {
                        event.stopPropagation();
                        return;
                    }
                    if (definition?.onDoubleClick && pluginContext) {
                        if (definition.onDoubleClick(pluginContext)) event.stopPropagation();
                        return;
                    }
                    if (!isBuiltinNodeType(data.type) && definition?.forceInteractive && pluginContext && !(data.metadata as Record<string, unknown> | undefined)?.editing) {
                        pluginContext.updateMetadata({ editing: true } as Record<string, unknown>);
                        event.stopPropagation();
                        return;
                    }
                    if (data.type === CanvasNodeType.Image && hasImageContent) {
                        event.stopPropagation();
                        onViewImage?.(data);
                        return;
                    }
                    if (data.type !== CanvasNodeType.Text) return;
                    event.stopPropagation();
                    setIsEditingContent(true);
                }}
            >
                <div
                    className={`relative flex h-full w-full items-center justify-center rounded-[inherit] ${isBatchRoot ? "overflow-visible" : "overflow-clip"}`}
                    style={
                        {
                            background: isGroup ? "transparent" : hasImageContent || hasVideoContent || transparentBg ? "transparent" : theme.node.fill,
                            pointerEvents: contentInteractive ? undefined : "none",
                        } as React.CSSProperties
                    }
                >
                    <CanvasNodeErrorBoundary nodeId={data.id}>
                    <NodeContent
                        node={data}
                        theme={theme}
                        isEditingContent={isEditingContent}
                        textareaRef={textareaRef}
                        isBatchRoot={isBatchRoot}
                        batchCount={batchCount}
                        batchExpanded={batchExpanded}
                        scale={scale}
                        pluginContext={pluginContext}
                        mentionReferences={mentionReferences}
                        onContentChange={onContentChange}
                        onStopEditing={() => setIsEditingContent(false)}
                        onRetry={onRetry}
                        onUnlockRetry={onUnlockRetry}
                        onToggleBatch={() => onToggleBatch?.(data.id)}
                        onSetBatchPrimary={(itemId) => onSetBatchPrimary?.(data.id, itemId)}
                        onDuplicateBatchImage={(imageId) => onDuplicateBatchImage?.(data, imageId)}
                        onDownloadBatchImage={(imageId) => onDownloadBatchImage?.(data, imageId)}
                        onRetryBatchImage={(imageId) => onRetryBatchImage?.(data, imageId)}
                        onDeleteBatchImage={(imageId) => onDeleteBatchImage?.(data.id, imageId)}
                        onViewBatchImage={(imageId) => onViewImage?.(data, imageId)}
                        groupChildCount={groupChildCount}
                    />
                    </CanvasNodeErrorBoundary>
                </div>

                {showImageInfo && hasImageContent ? <ImageInfoBar node={data} /> : null}
                {!isGroup && !hasTitleIcon && !hasImageContent && !hasVideoContent && !hasAudioContent ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12" style={{ background: `linear-gradient(to top, ${theme.canvas.background}66, transparent)` }} /> : null}

                {referenceSelectionState && (referenceSelectionState !== "available" || hovered) ? (
                    <div className="pointer-events-none absolute inset-0 z-[60] grid place-items-center rounded-[inherit]" style={{ background: `color-mix(in srgb, ${theme.canvas.background} ${referenceSelectionState === "target" ? 78 : referenceSelectionState === "disabled" ? 60 : 34}%, transparent)`, boxShadow: referenceSelectionState === "available" ? `inset 0 0 0 2px ${selectionBlue}` : undefined }}>
                        {referenceSelectionState !== "disabled" ? <span className="rounded-lg px-3 py-2 text-sm font-medium shadow-sm" style={{ background: theme.toolbar.panel, color: theme.node.text }}>{t(referenceSelectionState === "target" ? "canvas.references.selecting" : "canvas.references.choose")}</span> : null}
                    </div>
                ) : null}

                {/* 锁定标记：手柄和拖动都没了，得让用户知道为什么，并能从右键解锁。 */}
                {data.metadata?.locked && !isGroup ? (
                    <div className="pointer-events-none absolute right-2 top-2 z-30 grid size-6 place-items-center rounded-[var(--r-sm)]" style={{ background: theme.toolbar.panel, color: theme.node.muted }}>
                        <Lock className="size-3.5" aria-hidden />
                        <span className="sr-only">{t("canvas.contextMenu.locked")}</span>
                    </div>
                ) : null}

                {!referenceSelectionState && !data.metadata?.locked && (isSelected || hovered) ? <>
                    <ResizeHandle corner="top-left" onPointerDown={handleResizePointerDown} />
                    <ResizeHandle corner="top-right" onPointerDown={handleResizePointerDown} />
                    <ResizeHandle corner="bottom-left" onPointerDown={handleResizePointerDown} />
                    <ResizeHandle corner="bottom-right" onPointerDown={handleResizePointerDown} />
                </> : null}
            </div>

            {!referenceSelectionState && !isGroup ? <ConnectionHandleDot side="left" scale={scale} visible={hovered || isSelected || (isConnecting && connectingHandleType === "target") || (isConnectionTarget && connectingHandleType === "source")} onPointerDown={(event) => onConnectStart(event, data.id, "target")} onQuickAdd={() => onConnectQuickAdd(data.id, "target")} /> : null}
            {!referenceSelectionState && (definition?.hasSourceHandle ?? true) ? <ConnectionHandleDot side="right" scale={scale} visible={hovered || isSelected || (isConnecting && connectingHandleType === "source") || (isConnectionTarget && connectingHandleType === "target")} onPointerDown={(event) => onConnectStart(event, data.id, "source")} onQuickAdd={() => onConnectQuickAdd(data.id, "source")} /> : null}

            {/* Counter-scale the panel so its on-screen size stays constant while the canvas zooms. */}
            {showPanel && !isGroup && renderPanel ? (
                <div className="pointer-events-none absolute left-1/2 top-full z-[70] w-[min(920px,calc(100vw-32px))] -translate-x-1/2 pt-4" data-node-panel={data.id}>
                    <div className="pointer-events-auto">{renderPanel(data)}</div>
                </div>
            ) : null}
        </div>
    );
});

function ResizeHandle({ corner, onPointerDown }: { corner: ResizeCorner; onPointerDown: (event: React.PointerEvent, corner: ResizeCorner) => void }) {
    const positionClass = {
        "top-left": "-left-[14px] -top-[14px] cursor-nwse-resize",
        "top-right": "-right-[14px] -top-[14px] cursor-nesw-resize",
        "bottom-left": "-bottom-[14px] -left-[14px] cursor-nesw-resize",
        "bottom-right": "-bottom-[14px] -right-[14px] cursor-nwse-resize",
    }[corner];

    return <div data-canvas-node-resize className={`absolute z-50 size-7 ${positionClass}`} onPointerDown={(event) => onPointerDown(event, corner)} />;
}

function ConnectionHandleDot({ side, scale, visible, onPointerDown, onQuickAdd }: { side: "left" | "right"; scale: number; visible: boolean; onPointerDown: (event: React.PointerEvent) => void; onQuickAdd: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { t } = useTranslation();
    const label = t(side === "left" ? "canvas.createMenu.beforeNode" : "canvas.createMenu.fromNode");
    const handleRef = useRef<HTMLSpanElement>(null);
    const [railHovered, setRailHovered] = useState(false);
    const inverseScale = 1 / Math.max(scale, 0.05);
    const railSize = 80;
    const handleSize = Math.max(20, 8 * inverseScale);
    const restingRailWidth = Math.max(28, Math.ceil(15 + handleSize / 2 + 3));
    const sideOffset = side === "left" ? 25 : -25;
    const resetHandle = () => {
        if (handleRef.current) handleRef.current.style.transform = `translate(${sideOffset}px, 0) scale(1)`;
    };
    const updateHandle = (event: React.MouseEvent<HTMLButtonElement>) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const followLimit = 30;
        const centerX = side === "left" ? bounds.right - railSize * scale / 2 : bounds.left + railSize * scale / 2;
        const deltaX = event.clientX - centerX;
        const deltaY = event.clientY - (bounds.top + bounds.height / 2);
        const limitedX = Math.max(-followLimit, Math.min(followLimit, deltaX));
        const limitedY = Math.max(-followLimit, Math.min(followLimit, deltaY));
        const offsetX = limitedX * inverseScale;
        const offsetY = limitedY * inverseScale;
        const focus = 1 + Math.max(0, 1 - Math.hypot(limitedX, limitedY) / followLimit) * 0.1;
        if (handleRef.current) handleRef.current.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${focus})`;
    };

    return (
        <button
            type="button"
            data-canvas-node-control
            data-canvas-connection-rail={side}
            className={`group/port absolute top-1/2 z-30 flex -translate-y-1/2 items-center justify-center rounded-full border-0 bg-transparent p-0 outline-none motion-safe:transition-[width,opacity] motion-safe:duration-150 ${visible || railHovered ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}
            style={{ width: railHovered ? railSize : restingRailWidth, height: `min(100%, ${railSize}px)`, cursor: "crosshair", ...(side === "left" ? { right: "100%" } : { left: "100%" }) }}
            tabIndex={visible || railHovered ? 0 : -1}
            onMouseEnter={(event) => { setRailHovered(true); updateHandle(event); }}
            onMouseMove={updateHandle}
            onMouseLeave={() => { setRailHovered(false); resetHandle(); }}
            onPointerDown={onPointerDown}
            onClick={(event) => {
                if (event.detail === 0) onQuickAdd();
            }}
            onFocus={() => setRailHovered(true)}
            onBlur={() => { setRailHovered(false); resetHandle(); }}
            aria-label={label}
            title={label}
        >
            <span
                ref={handleRef}
                className="absolute top-1/2 block motion-safe:transition-transform motion-safe:duration-75 group-hover/port:brightness-125 group-focus-visible/port:brightness-125"
                style={{ display: visible || railHovered ? undefined : "none", left: side === "left" ? `calc(100% - ${railSize / 2}px)` : railSize / 2, width: handleSize, height: handleSize, marginLeft: -handleSize / 2, marginTop: -handleSize / 2, transform: `translate(${sideOffset}px, 0) scale(1)` }}
            >
                <span className="grid size-full place-items-center rounded-full border" style={{ background: theme.node.panel, borderColor: theme.node.activeStroke, color: theme.node.activeStroke }}>
                    <Plus aria-hidden className="size-3" />
                </span>
            </span>
        </button>
    );
}

/** 底部浮动工具条（缩放条与工具栏）占用的高度；提示词面板不许压在这个区间里。 */
const PANEL_BOTTOM_CLEARANCE = 88;
const PANEL_VIEWPORT_MARGIN = 12;
/** 输入框默认高度（对应 h-40 / 10rem）与最小高度（3 行文字 + 上下内边距）。 */
const PANEL_COMPOSER_NATURAL = 160;
const PANEL_COMPOSER_MIN = 76;

/**
 * 提示词面板默认挂在节点下方。窗口矮或节点靠下时，底部操作行会落到视口外，
 * 或被底部工具条盖住导致「生成」点不动。优先压输入框高度把面板收进可用区域，
 * 压到最小仍放不下才整块上移；顶到视口上沿就停住，不继续往外出。
 *
 * 高度用 CSS 变量传给输入框，位移量用 margin 加在外层缩放之内：外层已经把 `1 / scale` 抵消掉，
 * 这里 1px 就是屏幕上的 1px。
 */
function PanelViewportShift({ scale, top, children }: { scale: number; top: number; children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const offsetRef = useRef(0);
    const [offset, setOffset] = useState(0);
    const [composerHeight, setComposerHeight] = useState(PANEL_COMPOSER_NATURAL);

    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        const update = () => {
            const panel = element.querySelector("[data-canvas-prompt-panel]");
            const editor = panel?.querySelector('[role="textbox"]');
            if (!panel || !editor) {
                offsetRef.current = 0;
                setOffset(0);
                setComposerHeight(PANEL_COMPOSER_NATURAL);
                return;
            }
            const panelRect = panel.getBoundingClientRect();
            // 量到的是已经位移后的位置，减掉当前 margin 才是自然位置。
            const naturalTop = panelRect.top - offsetRef.current;
            const fixed = panelRect.height - editor.getBoundingClientRect().height;
            const room = window.innerHeight - PANEL_BOTTOM_CLEARANCE - naturalTop;
            const composer = Math.round(Math.max(PANEL_COMPOSER_MIN, Math.min(PANEL_COMPOSER_NATURAL, room - fixed)));
            const overflow = fixed + composer - room;
            const shift = overflow > 0 ? -overflow : 0;
            const next = Math.round(naturalTop + shift < PANEL_VIEWPORT_MARGIN ? PANEL_VIEWPORT_MARGIN - naturalTop : shift);
            offsetRef.current = next;
            setOffset(next);
            setComposerHeight(composer);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(element);
        window.addEventListener("resize", update);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", update);
        };
    }, [scale, top]);

    return (
        <div ref={ref} style={{ "--intx-panel-composer": `${composerHeight}px`, marginTop: offset } as React.CSSProperties}>
            {children}
        </div>
    );
}
