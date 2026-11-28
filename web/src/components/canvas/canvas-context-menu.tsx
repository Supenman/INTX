import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { BetweenHorizontalStart, Bot, ChevronRight, ClipboardPaste, Copy, Folder, GalleryHorizontal, GalleryHorizontalEnd, Group, Lock, LockOpen, Music2, Plus, Redo2, Trash2, Undo2, Ungroup, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { ContextMenuState } from "@/types/canvas";
import type { VideoFramePosition } from "@/lib/canvas/canvas-video-frame";
import { buildToolContext } from "@/lib/canvas/tool-wiring";
import { resolveCanvasContextMenu, resolveNodeContextMenu } from "@/domain/tool/registry";

const IS_MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);

/**
 * 节点右键菜单。显示哪些条目、什么顺序、谁该红，全部由声明式工具注册表解析，
 * 组件只保留「id → 图标 / 点击行为」的渲染映射（图标是 ReactNode，不能进 domain）。
 */
export function CanvasNodeContextMenu({ menu, selectedCount, canCaptureVideoFrame, canExtractAudio, canGroup, canUngroup, nodeLocked, onClose, onCaptureVideoFrame, onExtractAudio, onDuplicate, onCopySelection, onReferenceToAgent, onGroup, onUngroup, onToggleLock, onDelete }: { menu: Exclude<ContextMenuState, { type: "canvas" }>; selectedCount: number; canCaptureVideoFrame: boolean; canExtractAudio?: boolean; canGroup?: boolean; canUngroup?: boolean; nodeLocked?: boolean; onClose: () => void; onCaptureVideoFrame: (position: VideoFramePosition) => void; onExtractAudio?: () => void; onDuplicate: () => void; onCopySelection: () => void; onReferenceToAgent?: () => void; onGroup?: () => void; onUngroup?: () => void; onToggleLock?: () => void; onDelete: () => void }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const multiple = menu.type === "node" && selectedCount > 1;

    const ctx = buildToolContext({
        toolMode: "select",
        selectedCount: menu.type === "node" ? selectedCount : 0,
        nodeCount: 0,
        clipboardCount: 0,
        canUndo: false,
        canRedo: false,
        demoMode: false,
        contextNodeId: menu.type === "node" ? menu.nodeId : null,
        canCaptureVideoFrame: !multiple && canCaptureVideoFrame,
        canExtractAudio: !multiple && Boolean(canExtractAudio),
        canGroup: Boolean(canGroup),
        canUngroup: Boolean(canUngroup),
        nodeLocked: Boolean(nodeLocked),
    });
    const commands = resolveNodeContextMenu(ctx);

    const iconOf: Record<string, ReactNode> = {
        "ctx-capture-first": <BetweenHorizontalStart className="size-3.5" />,
        "ctx-capture-last": <GalleryHorizontalEnd className="size-3.5" />,
        "ctx-capture-current": <GalleryHorizontal className="size-3.5" />,
        "ctx-extract-audio": <Music2 className="size-3.5" />,
        "ctx-group": <Group className="size-3.5" />,
        "ctx-ungroup": <Ungroup className="size-3.5" />,
        "ctx-lock": <Lock className="size-3.5" />,
        "ctx-unlock": <LockOpen className="size-3.5" />,
        "ctx-duplicate": <Plus className="size-3.5" />,
        "ctx-delete": <Trash2 className="size-3.5" />,
    };
    const runOf: Record<string, () => void> = {
        "ctx-capture-first": () => onCaptureVideoFrame("first"),
        "ctx-capture-last": () => onCaptureVideoFrame("last"),
        "ctx-capture-current": () => onCaptureVideoFrame("current"),
        "ctx-extract-audio": () => onExtractAudio?.(),
        "ctx-group": () => onGroup?.(),
        "ctx-ungroup": () => onUngroup?.(),
        "ctx-lock": () => onToggleLock?.(),
        "ctx-unlock": () => onToggleLock?.(),
        "ctx-duplicate": () => onDuplicate(),
        "ctx-delete": () => onDelete(),
    };

    // 截帧三连之后插一条分隔线，其余相邻条目不分隔——与旧版视觉一致。
    let renderedCapture = false;
    let separatorPlaced = false;

    return (
        <CanvasContextMenuSurface menu={menu} onClose={onClose}>
            {multiple && <div className="px-2 pt-1 pb-1.5 text-xs font-medium" style={{ color: theme.node.muted }}>{t("canvas.node.nodeCount", { count: selectedCount })}</div>}
            {menu.type === "node" && onReferenceToAgent ? <MenuButton icon={<Bot className="size-3.5" />} label={t("canvas.contextMenu.referenceToAgent")} onClick={() => { onClose(); onReferenceToAgent(); }} /> : null}
            {commands.map((command) => {
                if (multiple && command.id === "ctx-duplicate") {
                    return <MenuButton key={command.id} icon={<Copy className="size-3.5" />} label={t("canvas.contextMenu.copySelection")} onClick={() => { onClose(); onCopySelection(); }} />;
                }
                const run = runOf[command.id];
                const icon = iconOf[command.id];
                if (!run || !icon) return null;
                const isCapture = command.id.startsWith("ctx-capture-");
                if (isCapture) renderedCapture = true;
                const needsSeparator = renderedCapture && !separatorPlaced && !isCapture;
                if (needsSeparator) separatorPlaced = true;
                return (
                    <div key={command.id}>
                        {needsSeparator ? <div className="my-1.5 border-t" style={{ borderColor: theme.toolbar.border }} /> : null}
                        <MenuButton icon={icon} label={multiple && command.id === "ctx-delete" ? t("canvas.contextMenu.deleteSelection") : t(command.labelKey ?? command.label)} onClick={() => { onClose(); run(); }} danger={command.danger} />
                    </div>
                );
            })}
        </CanvasContextMenuSurface>
    );
}

export function CanvasBackgroundContextMenu({ menu, canPaste, canUndo, canRedo, onClose, onAdd, onOpenAssets, onUpload, onUndo, onRedo, onPaste }: {
    menu: Extract<ContextMenuState, { type: "canvas" }>;
    canPaste: boolean;
    canUndo: boolean;
    canRedo: boolean;
    onClose: () => void;
    onAdd: () => void;
    onOpenAssets: () => void;
    onUpload: () => void;
    onUndo: () => void;
    onRedo: () => void;
    onPaste: () => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const ctx = buildToolContext({
        toolMode: "select",
        selectedCount: 0,
        nodeCount: 0,
        clipboardCount: canPaste ? 1 : 0,
        canUndo,
        canRedo,
        demoMode: false,
        node: null,
    });
    const commands = resolveCanvasContextMenu(ctx);
    const iconOf: Record<string, ReactNode> = {
        "canvas-add-node": <Plus className="size-3.5" />,
        "canvas-upload-here": <Upload className="size-3.5" />,
        "canvas-open-assets": <Folder className="size-3.5" />,
        "canvas-undo": <Undo2 className="size-3.5" />,
        "canvas-redo": <Redo2 className="size-3.5" />,
        "canvas-paste": <ClipboardPaste className="size-3.5" />,
    };
    const trailingOf: Record<string, ReactNode> = {
        "canvas-add-node": <ChevronRight className="size-3.5 opacity-60" aria-hidden />,
        "canvas-undo": <span className="font-mono text-[length:var(--fs-label)] opacity-60">{IS_MAC ? "⌘Z" : "Ctrl+Z"}</span>,
        "canvas-redo": <span className="font-mono text-[length:var(--fs-label)] opacity-60">{IS_MAC ? "⇧⌘Z" : "Ctrl+Y"}</span>,
        "canvas-paste": <span className="font-mono text-[length:var(--fs-label)] opacity-60">{IS_MAC ? "⌘V" : "Ctrl+V"}</span>,
    };
    const runOf: Record<string, () => void> = {
        "canvas-add-node": onAdd,
        "canvas-upload-here": onUpload,
        "canvas-open-assets": onOpenAssets,
        "canvas-undo": onUndo,
        "canvas-redo": onRedo,
        "canvas-paste": onPaste,
    };
    let sectionPlaced = false;
    return (
        <CanvasContextMenuSurface menu={menu} onClose={onClose}>
            <div className="px-2 pt-1 pb-1.5 text-xs font-semibold tracking-tight" style={{ color: theme.node.text }}>
                {t("canvas.contextMenu.canvasCommands")}
            </div>
            {commands.map((command) => {
                const icon = iconOf[command.id];
                const run = runOf[command.id];
                if (!icon || !run) return null;
                const startsHistory = command.id === "canvas-undo" && !sectionPlaced;
                if (startsHistory) sectionPlaced = true;
                return (
                    <div key={command.id}>
                        {startsHistory ? (
                            <div
                                role="presentation"
                                className="mt-2 border-t px-2 pt-2.5 pb-1.5 text-[length:var(--fs-label)]"
                                style={{ borderColor: theme.toolbar.border, color: theme.node.muted }}
                            >
                                {t("canvas.contextMenu.historyClipboard")}
                            </div>
                        ) : null}
                        <MenuButton
                            icon={icon}
                            label={command.labelKey ? t(command.labelKey) : command.label}
                            trailing={trailingOf[command.id]}
                            onClick={() => { onClose(); run(); }}
                            disabled={command.disabled}
                            danger={command.danger}
                        />
                    </div>
                );
            })}
        </CanvasContextMenuSurface>
    );
}

function CanvasContextMenuSurface({ menu, onClose, children }: { menu: ContextMenuState; onClose: () => void; children: ReactNode }) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const ref = useRef<HTMLDivElement>(null);
    const previousFocus = useRef<HTMLElement | null>(null);
    const reduceMotion = useReducedMotion();
    const restoreFocus = () => {
        const previous = previousFocus.current;
        const target = previous?.isConnected && previous !== document.body
            ? previous
            : document.querySelector<HTMLElement>("[data-canvas-root]");
        target?.focus({ preventScroll: true });
    };
    useLayoutEffect(() => {
        previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const firstEnabled = ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:enabled');
        (firstEnabled ?? ref.current)?.focus({ preventScroll: true });
    }, []);
    useLayoutEffect(() => {
        const place = () => {
            const element = ref.current;
            if (!element) return;
            element.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - element.offsetWidth - 8))}px`;
            element.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - element.offsetHeight - 8))}px`;
        };
        place();
        window.addEventListener("resize", place);
        return () => window.removeEventListener("resize", place);
    }, [menu.x, menu.y, children]);

    useEffect(() => {
        const closeOutside = (event: PointerEvent) => {
            if (event.target instanceof Node && !ref.current?.contains(event.target)) onClose();
        };
        window.addEventListener("pointerdown", closeOutside);
        return () => window.removeEventListener("pointerdown", closeOutside);
    }, [onClose]);
    return createPortal(
        <motion.div
            ref={ref}
            role="menu"
            aria-label={t("canvas.contextMenu.label")}
            tabIndex={-1}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.14 }}
            data-canvas-no-zoom
            className="fixed z-[80] max-h-[calc(100dvh-1rem)] w-56 origin-top-left overflow-y-auto rounded-2xl border p-2 shadow-2xl backdrop-blur-xl"
            style={{ background: `color-mix(in srgb, ${theme.toolbar.panel} 94%, transparent)`, borderColor: theme.toolbar.border, color: theme.node.text }}
            onKeyDown={(event) => {
                if (event.key === "Escape" || event.key === "Tab") {
                    event.preventDefault();
                    event.stopPropagation();
                    onClose();
                    restoreFocus();
                    return;
                }
                if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
                event.preventDefault();
                event.stopPropagation();
                const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled'));
                if (!items.length) return;
                const current = items.findIndex((item) => item === document.activeElement);
                let next = 0;
                if (event.key === "End") next = items.length - 1;
                if (event.key === "ArrowDown") next = (current + 1) % items.length;
                if (event.key === "ArrowUp") next = current <= 0 ? items.length - 1 : current - 1;
                items[next]?.focus();
            }}
            onClickCapture={(event) => {
                if (event.target instanceof Element && event.target.closest('[role="menuitem"]:enabled')) restoreFocus();
            }}
            onPointerDown={(event) => event.stopPropagation()}
        >
            {children}
        </motion.div>,
        document.body,
    );
}

function MenuButton({ icon, label, trailing, onClick, danger = false, disabled = false }: { icon: ReactNode; label: string; trailing?: ReactNode; onClick?: () => void; danger?: boolean; disabled?: boolean }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    return (
        <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={disabled}
            className="focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-1.5 py-1.5 text-left text-xs font-medium enabled:hover:border-border/60 enabled:hover:bg-[var(--surface-card-hover)] focus-visible:border-border/60 focus-visible:bg-[var(--surface-card-hover)] disabled:cursor-default disabled:opacity-40 motion-safe:transition-colors"
            style={{ color: danger ? "var(--destructive)" : theme.node.text }}
            onClick={onClick}
        >
            <span
                className="grid size-7 shrink-0 place-items-center rounded-lg border"
                style={{
                    background: theme.node.panel,
                    borderColor: theme.toolbar.border,
                    color: danger ? "var(--destructive)" : theme.node.text,
                }}
            >
                {icon}
            </span>
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {trailing ? <span className="shrink-0 pr-1">{trailing}</span> : null}
        </button>
    );
}
