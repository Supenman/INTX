import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { Button, Modal, Switch } from "antd";
import {
    Cable,
    Check,
    CircleDot,
    Clock,
    Eraser,
    Grid2x2,
    Group,
    Hand,
    Info,
    Keyboard,
    LocateFixed,
    Moon,
    MousePointer2,
    Palette,
    Plus,
    Puzzle,
    SlidersHorizontal,
    Square,
    Sun,
    Trash2,
} from "lucide-react";

import { canvasThemes, type CanvasBackgroundMode, type CanvasColorTheme, type CanvasTheme } from "@/lib/canvas-theme";
import { useToolbarPrefs } from "@/hooks/use-toolbar-prefs";
import { ToolbarPrefsModal } from "@/components/canvas/toolbar-prefs-modal";
import { getNodePluginId, listNodeDefinitions, useNodeRegistryVersion } from "@/lib/canvas/node-registry";
import { getNodeSpec } from "@/constant/canvas";
import { useThemeStore } from "@/stores/use-theme-store";
import { AnimatedThemeToggler } from "@/components/ui/animated-theme-toggler";
import { useTranslation } from "react-i18next";

const CANVAS_TOOL_OPTIONS = [
    { value: "select", labelKey: "canvas.toolbar.select", shortcut: "V" },
    { value: "pan", labelKey: "canvas.toolbar.pan", shortcut: "H" },
] as const;

export function CanvasToolbar({
    selectedCount,
    canvasTool,
    backgroundMode,
    snapToGrid,
    showImageInfo,
    addMenuActive,
    onOpenCreateMenu,
    onOpenAssets,
    onOpenHistory,
    onAddGroup,
    onAddExtensionNode,
    onDelete,
    onClear,
    onCanvasToolChange,
    onBackgroundModeChange,
    onSnapToGridChange,
    onShowImageInfoChange,
    onFitCanvas,
}: {
    selectedCount: number;
    canvasTool: "select" | "pan";
    canUndo?: boolean;
    canRedo?: boolean;
    backgroundMode: CanvasBackgroundMode;
    snapToGrid: boolean;
    showImageInfo: boolean;
    addMenuActive: boolean;
    onOpenCreateMenu: (event: ReactMouseEvent<HTMLElement>) => void;
    onOpenAssets?: () => void;
    onOpenHistory?: () => void;
    onAddGroup: () => void;
    onAddExtensionNode: (type: string) => void;
    onUndo?: () => void;
    onRedo?: () => void;
    onDelete: () => void;
    onClear: () => void;
    onCanvasToolChange: (tool: "select" | "pan") => void;
    onBackgroundModeChange: (mode: CanvasBackgroundMode) => void;
    onSnapToGridChange: (enabled: boolean) => void;
    onShowImageInfoChange: (show: boolean) => void;
    onFocusSelected?: () => void;
    onFitCanvas: () => void;
}) {
    const wrapRef = useRef<HTMLDivElement>(null);
    const { t } = useTranslation();
    const rootRef = useRef<HTMLDivElement>(null);
    const colorTheme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const theme = canvasThemes[colorTheme];
    const [hovered, setHovered] = useState<string | null>(null);
    const [tipX, setTipX] = useState(0);
    const [appearanceOpen, setAppearanceOpen] = useState(false);
    const [prefsOpen, setPrefsOpen] = useState(false);
    const [shortcutsOpen, setShortcutsOpen] = useState(false);
    const [panelX, setPanelX] = useState(0);
    const [extensionsOpen, setExtensionsOpen] = useState(false);
    const [extPanelX, setExtPanelX] = useState(0);
    const [toolMenuOpen, setToolMenuOpen] = useState(false);
    const [toolMenuX, setToolMenuX] = useState(0);
    const { prefs } = useToolbarPrefs("main");
    const hiddenSet = new Set(prefs.hidden);

    useNodeRegistryVersion();
    const extensionDefs = listNodeDefinitions().filter((def) => def.showInCreateMenu !== false && getNodePluginId(def.type) !== "builtin");
    const dockStyle = {
        background: `color-mix(in srgb, ${theme.toolbar.panel} 92%, transparent)`,
        borderColor: theme.toolbar.border,
        color: theme.toolbar.item,
        boxShadow: "var(--shadow-lg)",
    };
    const hoverStyle = { background: theme.toolbar.itemHover, color: theme.toolbar.activeText };
    const activeStyle = { background: theme.toolbar.activeBg, color: theme.toolbar.activeText };
    const tip = hovered ? toolLabel(hovered, t) : "";

    useEffect(() => {
        if (!extensionsOpen && !appearanceOpen && !toolMenuOpen) return;
        const handlePointerDown = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setExtensionsOpen(false);
                setAppearanceOpen(false);
                setToolMenuOpen(false);
            }
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    }, [extensionsOpen, appearanceOpen, toolMenuOpen]);

    useEffect(() => {
        if (!toolMenuOpen && !extensionsOpen && !appearanceOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            if (toolMenuOpen) {
                setToolMenuOpen(false);
                rootRef.current?.querySelector<HTMLButtonElement>('[data-toolbar-id="tool-mode"]')?.focus({ preventScroll: true });
            }
            setExtensionsOpen(false);
            setAppearanceOpen(false);
        };
        window.addEventListener("keydown", handleKeyDown, true);
        return () => window.removeEventListener("keydown", handleKeyDown, true);
    }, [toolMenuOpen, extensionsOpen, appearanceOpen]);

    useEffect(() => {
        const handleToolShortcut = (event: KeyboardEvent) => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (target?.isContentEditable || target?.closest("input, textarea, select, [contenteditable='true']")) return;
            const key = event.key.toLowerCase();
            if (key !== "v" && key !== "h") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            onCanvasToolChange(key === "h" ? "pan" : "select");
            setToolMenuOpen(false);
        };
        window.addEventListener("keydown", handleToolShortcut);
        return () => window.removeEventListener("keydown", handleToolShortcut);
    }, [onCanvasToolChange]);

    return (
        <div
            ref={rootRef}
            className="pointer-events-none absolute bottom-4 left-1/2 z-50 flex max-w-[calc(100%-2rem)] -translate-x-1/2 justify-center @max-[1040px]:bottom-20"
            data-canvas-bottom-toolbar
        >
            {tip ? <DockTip label={tip} x={tipX} theme={theme} /> : null}

            {/* 6-Slot Floating Capsule Dock */}
            <div
                ref={wrapRef}
                className="thin-scrollbar pointer-events-auto flex h-12 max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl border px-1.5 backdrop-blur-xl [&>*]:shrink-0"
                style={dockStyle}
            >
                <ToolbarButton
                    id="tool-add-node"
                    label={t("canvas.toolbar.addNode")}
                    active={addMenuActive}
                    hovered={hovered}
                    activeStyle={activeStyle}
                    hoverStyle={hoverStyle}
                    wrapRef={wrapRef}
                    onTipX={setTipX}
                    onHover={setHovered}
                    onClick={(event) => {
                        setToolMenuOpen(false);
                        setExtensionsOpen(false);
                        setAppearanceOpen(false);
                        onOpenCreateMenu(event);
                    }}
                >
                    <Plus className="size-4.5" />
                </ToolbarButton>

                <Divider theme={theme} />

                <ToolbarButton
                    id="tool-mode"
                    label={t(canvasTool === "select" ? "canvas.toolbar.select" : "canvas.toolbar.pan")}
                    menu={toolMenuOpen}
                    hovered={hovered}
                    activeStyle={activeStyle}
                    hoverStyle={hoverStyle}
                    wrapRef={wrapRef}
                    onTipX={setTipX}
                    onHover={setHovered}
                    onClick={(event) => {
                        setToolMenuX(getTipX(wrapRef.current, event.currentTarget));
                        setExtensionsOpen(false);
                        setAppearanceOpen(false);
                        setToolMenuOpen((value) => !value);
                    }}
                >
                    {canvasTool === "select" ? <MousePointer2 className="size-4" /> : <Hand className="size-4" />}
                </ToolbarButton>

                {onOpenAssets ? (
                    <>
                        <Divider theme={theme} />
                        <ToolbarButton
                            id="tool-assets"
                            label={t("canvas.assetManager")}
                            hovered={hovered}
                            hoverStyle={hoverStyle}
                            wrapRef={wrapRef}
                            onTipX={setTipX}
                            onHover={setHovered}
                            onClick={() => {
                                setToolMenuOpen(false);
                                setAppearanceOpen(false);
                                setExtensionsOpen(false);
                                onOpenAssets();
                            }}
                        >
                            <Cable className="size-4" />
                        </ToolbarButton>
                    </>
                ) : null}

                <Divider theme={theme} />

                <ToolbarButton
                    id="tool-style"
                    label={t("canvas.toolbar.appearance")}
                    active={appearanceOpen}
                    hovered={hovered}
                    activeStyle={activeStyle}
                    hoverStyle={hoverStyle}
                    wrapRef={wrapRef}
                    onTipX={setTipX}
                    onHover={setHovered}
                    onClick={(event) => {
                        setPanelX(getTipX(wrapRef.current, event.currentTarget));
                        setToolMenuOpen(false);
                        setExtensionsOpen(false);
                        setAppearanceOpen((value) => !value);
                    }}
                >
                    <Palette className="size-4" />
                </ToolbarButton>

                {onOpenHistory ? (
                    <>
                        <Divider theme={theme} />
                        <ToolbarButton
                            id="tool-history"
                            label={t("canvas.generationHistory.entry")}
                            hovered={hovered}
                            hoverStyle={hoverStyle}
                            wrapRef={wrapRef}
                            onTipX={setTipX}
                            onHover={setHovered}
                            onClick={() => {
                                setToolMenuOpen(false);
                                setAppearanceOpen(false);
                                setExtensionsOpen(false);
                                onOpenHistory();
                            }}
                        >
                            <Clock className="size-4" />
                        </ToolbarButton>
                    </>
                ) : null}

                <Divider theme={theme} />

                <ToolbarButton
                    id="tool-shortcuts"
                    label={t("canvas.shortcuts")}
                    active={shortcutsOpen}
                    hovered={hovered}
                    activeStyle={activeStyle}
                    hoverStyle={hoverStyle}
                    wrapRef={wrapRef}
                    onTipX={setTipX}
                    onHover={setHovered}
                    onClick={() => {
                        setToolMenuOpen(false);
                        setAppearanceOpen(false);
                        setExtensionsOpen(false);
                        setShortcutsOpen(true);
                    }}
                >
                    <Keyboard className="size-4" />
                </ToolbarButton>

                {selectedCount > 0 ? (
                    <>
                        <Divider theme={theme} />
                        {!hiddenSet.has("tool-group") ? (
                            <ToolbarButton
                                id="tool-group"
                                label={t("canvas.toolbar.group")}
                                hovered={hovered}
                                hoverStyle={hoverStyle}
                                wrapRef={wrapRef}
                                onTipX={setTipX}
                                onHover={setHovered}
                                onClick={onAddGroup}
                            >
                                <Group className="size-4" />
                            </ToolbarButton>
                        ) : null}
                        <ToolbarButton
                            id="tool-delete"
                            label={t("canvas.deleteSelected")}
                            hovered={hovered}
                            hoverStyle={hoverStyle}
                            wrapRef={wrapRef}
                            onTipX={setTipX}
                            onHover={setHovered}
                            onClick={onDelete}
                            danger
                        >
                            <Trash2 className="size-4" />
                        </ToolbarButton>
                    </>
                ) : null}

                {extensionDefs.length > 0 && !hiddenSet.has("tool-extensions") ? (
                    <>
                        <Divider theme={theme} />
                        <ToolbarButton
                            id="tool-extensions"
                            label={t("canvas.toolbar.extensions")}
                            active={extensionsOpen}
                            hovered={hovered}
                            activeStyle={activeStyle}
                            hoverStyle={hoverStyle}
                            wrapRef={wrapRef}
                            onTipX={setTipX}
                            onHover={setHovered}
                            onClick={(event) => {
                                setExtPanelX(getTipX(wrapRef.current, event.currentTarget));
                                setAppearanceOpen(false);
                                setToolMenuOpen(false);
                                setExtensionsOpen((value) => !value);
                            }}
                        >
                            <Puzzle className="size-4" />
                        </ToolbarButton>
                    </>
                ) : null}
            </div>

            {/* Tool Mode Popover (Move V / Hand H) */}
            {toolMenuOpen ? (
                <div
                    className="pointer-events-auto absolute bottom-[62px] z-30 w-44 -translate-x-1/2 rounded-2xl border p-1.5 shadow-2xl backdrop-blur-xl"
                    style={{ left: toolMenuX || "50%", background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                    role="dialog"
                    aria-label={t("canvas.toolbar.toolMode")}
                >
                    <div className="space-y-0.5">
                        {CANVAS_TOOL_OPTIONS.map((option) => {
                            const selected = canvasTool === option.value;
                            return (
                                <button
                                    key={option.value}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={selected}
                                    className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                                    style={selected ? { background: theme.toolbar.activeBg, color: theme.toolbar.activeText } : { color: theme.toolbar.item }}
                                    onClick={() => {
                                        onCanvasToolChange(option.value);
                                        setToolMenuOpen(false);
                                    }}
                                >
                                    <span className="grid size-4 shrink-0 place-items-center">
                                        {option.value === "select" ? <MousePointer2 className="size-4" /> : <Hand className="size-4" />}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{t(option.labelKey)}</span>
                                    <kbd className="font-mono text-[length:var(--fs-label)] opacity-55">{option.shortcut}</kbd>
                                    {selected ? <Check className="size-3.5 shrink-0 opacity-80" /> : null}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ) : null}

            {/* Canvas Appearance Popover */}
            {appearanceOpen ? (
                <div
                    className="pointer-events-auto absolute bottom-[62px] z-30 w-72 -translate-x-1/2 rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl"
                    style={{ left: panelX || "50%", background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`, borderColor: theme.toolbar.border, color: theme.node.text }}
                    onKeyDown={(event) => {
                        if (event.key !== "Escape") return;
                        event.preventDefault();
                        event.stopPropagation();
                        setAppearanceOpen(false);
                        rootRef.current?.querySelector<HTMLButtonElement>('[data-toolbar-id="tool-style"]')?.focus({ preventScroll: true });
                    }}
                >
                    <div className="mb-3 text-xs font-semibold tracking-tight">{t("canvas.toolbar.appearance")}</div>

                    <div className="mb-1.5 text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                        {t("canvas.toolbar.themeMode")}
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: theme.node.fill }}>
                        <CanvasThemeButton colorTheme={colorTheme} targetTheme="light" onThemeChange={setTheme}>
                            <Sun className="size-3.5" />
                            <span>{t("canvas.toolbar.light")}</span>
                        </CanvasThemeButton>
                        <CanvasThemeButton colorTheme={colorTheme} targetTheme="dark" onThemeChange={setTheme}>
                            <Moon className="size-3.5" />
                            <span>{t("canvas.toolbar.dark")}</span>
                        </CanvasThemeButton>
                    </div>

                    <div className="mt-3.5 mb-1.5 text-[length:var(--fs-label)]" style={{ color: theme.node.muted }}>
                        {t("canvas.toolbar.gridStyle")}
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-xl p-1" style={{ background: theme.node.fill }}>
                        {(
                            [
                                { value: "dots", label: t("canvas.toolbar.dots"), icon: <CircleDot className="size-3.5" /> },
                                { value: "lines", label: t("canvas.toolbar.lines"), icon: <Grid2x2 className="size-3.5" /> },
                                { value: "blank", label: t("canvas.toolbar.blank"), icon: <Square className="size-3.5" /> },
                            ] as const
                        ).map((item) => {
                            const active = backgroundMode === item.value;
                            return (
                                <button
                                    key={item.value}
                                    type="button"
                                    onClick={() => onBackgroundModeChange(item.value)}
                                    className="flex h-7 cursor-pointer items-center justify-center gap-1 rounded-lg text-xs font-medium transition"
                                    style={{
                                        background: active ? theme.toolbar.activeBg : "transparent",
                                        color: active ? theme.node.text : theme.node.muted,
                                    }}
                                >
                                    {item.icon}
                                    <span>{item.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="mt-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-3 rounded-xl px-3 py-2" style={{ background: theme.node.fill }}>
                            <span className="text-xs font-medium">{t("canvas.toolbar.snapToGrid", { size: 16 })}</span>
                            <Switch size="small" checked={snapToGrid} onChange={onSnapToGridChange} aria-label={t("canvas.toolbar.snapToGrid", { size: 16 })} />
                        </div>
                        <div className="flex items-center justify-between gap-3 rounded-xl px-3 py-2" style={{ background: theme.node.fill }}>
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium">
                                <Info className="size-3.5 opacity-70" />
                                <span className="truncate">{t("canvas.toolbar.imageInfo")}</span>
                            </span>
                            <Switch size="small" checked={showImageInfo} onChange={onShowImageInfoChange} />
                        </div>
                    </div>

                    <div className="mt-2.5 flex items-center gap-1 border-t pt-2" style={{ borderColor: theme.toolbar.border }}>
                        <button
                            type="button"
                            className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition hover:bg-[var(--surface-card-hover)]"
                            style={{ color: theme.node.muted }}
                            onClick={() => {
                                setAppearanceOpen(false);
                                onFitCanvas();
                            }}
                        >
                            <LocateFixed className="size-3.5 shrink-0" />
                            <span>{t("canvas.toolbar.fitAll")}</span>
                        </button>
                        <button
                            type="button"
                            className="flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition hover:bg-[var(--surface-card-hover)]"
                            style={{ color: theme.node.muted }}
                            onClick={() => {
                                setAppearanceOpen(false);
                                setPrefsOpen(true);
                            }}
                        >
                            <SlidersHorizontal className="size-3.5 shrink-0" />
                            <span>{t("toolbarPrefs.title")}</span>
                        </button>
                        <button
                            type="button"
                            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-xs text-destructive/80 transition hover:bg-destructive/15 hover:text-destructive"
                            title={t("canvas.toolbar.clear")}
                            onClick={() => {
                                setAppearanceOpen(false);
                                onClear();
                            }}
                        >
                            <Eraser className="size-3.5" />
                        </button>
                    </div>
                </div>
            ) : null}

            {/* Extensions Popover */}
            {extensionsOpen && extensionDefs.length ? (
                <div
                    className="thin-scrollbar pointer-events-auto absolute bottom-[62px] z-30 max-h-[50vh] w-56 -translate-x-1/2 overflow-y-auto rounded-2xl border p-2 shadow-2xl backdrop-blur-xl"
                    style={{ left: extPanelX || "50%", background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                >
                    <div className="px-2 pb-1.5 text-[length:var(--fs-label)] font-medium opacity-55">{t("canvas.toolbar.extensions")}</div>
                    <div className="grid gap-0.5">
                        {extensionDefs.map((def) => (
                            <button
                                key={def.type}
                                type="button"
                                className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                                style={{ color: theme.toolbar.item }}
                                onClick={() => {
                                    onAddExtensionNode(def.type);
                                    setExtensionsOpen(false);
                                }}
                            >
                                <span className="grid size-6 shrink-0 place-items-center rounded-md" style={{ background: theme.toolbar.itemHover }}>
                                    <Puzzle className="size-3.5" />
                                </span>
                                <span className="min-w-0 flex-1 truncate">{getNodeSpec(def.type).title}</span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}

            <ToolbarPrefsModal open={prefsOpen} onClose={() => setPrefsOpen(false)} />

            <Modal destroyOnHidden title={t("canvas.shortcuts")} open={shortcutsOpen} onCancel={() => setShortcutsOpen(false)} footer={null} centered>
                <div className="space-y-2.5 pt-2 text-sm">
                    <ShortcutRow label="V / H" value={`${t("canvas.toolbar.select")} / ${t("canvas.toolbar.pan")}`} />
                    <ShortcutRow label="Ctrl / Cmd + J" value="Agent" />
                    <ShortcutRow label={`Space + ${t("canvas.shortcut.drag")}`} value={t("canvas.shortcut.toggleTool")} />
                    <ShortcutRow label={t("canvas.shortcut.wheel")} value={t("canvas.shortcut.zoom")} />
                    <ShortcutRow label={t("canvas.shortcut.drag")} value={t("canvas.shortcut.boxSelect")} />
                    <ShortcutRow label="Ctrl / Cmd + C / V" value={t("canvas.shortcut.copyPasteNodes")} />
                    <ShortcutRow label="Ctrl / Cmd + Z / Y" value={`${t("canvas.undo")} / ${t("canvas.redo")}`} />
                    <ShortcutRow label="Ctrl / Cmd + G" value={t("canvas.shortcut.group")} />
                    <ShortcutRow label="Ctrl / Cmd + F" value={t("canvas.shortcut.searchNodes")} />
                    <ShortcutRow label="Delete / Backspace" value={t("canvas.shortcut.delete")} />
                </div>
            </Modal>
        </div>
    );
}

function ShortcutRow({ label, value }: { label: ReactNode; value: string }) {
    return (
        <div className="flex items-center justify-between gap-4 border-b border-border/50 pb-2 last:border-b-0 last:pb-0">
            <span className="text-muted-foreground">{value}</span>
            <kbd className="rounded-md bg-[var(--surface-sunken)] px-2 py-0.5 font-mono text-xs text-foreground">{label}</kbd>
        </div>
    );
}

function ToolbarButton({
    id,
    label,
    active,
    menu = false,
    hovered,
    activeStyle,
    hoverStyle,
    wrapRef,
    onTipX,
    onHover,
    onClick,
    disabled = false,
    danger = false,
    children,
}: {
    id: string;
    label: string;
    active?: boolean;
    menu?: boolean;
    hovered: string | null;
    activeStyle?: CSSProperties;
    hoverStyle: CSSProperties;
    wrapRef: RefObject<HTMLDivElement | null>;
    onTipX: (x: number) => void;
    onHover: (id: string | null) => void;
    onClick?: (event: ReactMouseEvent<HTMLElement>) => void;
    disabled?: boolean;
    danger?: boolean;
    children: ReactNode;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const expanded = id === "tool-add-node" || id === "tool-mode" || id === "tool-style";

    return (
        <Button
            type="text"
            aria-label={label}
            data-toolbar-id={id}
            aria-expanded={expanded ? Boolean(id === "tool-mode" ? menu : active) : undefined}
            aria-haspopup={expanded ? "dialog" : undefined}
            className="focus-ring !h-9 !w-9 !min-w-9 !rounded-xl !p-0 motion-safe:transition motion-safe:enabled:active:scale-95"
            disabled={disabled}
            style={
                id === "tool-add-node"
                    ? { background: theme.node.text, color: theme.node.panel }
                    : menu || active
                      ? activeStyle
                      : hovered === id && !disabled
                        ? hoverStyle
                        : { color: danger ? "var(--destructive)" : theme.toolbar.item, opacity: disabled ? 0.35 : 1 }
            }
            icon={children}
            onMouseEnter={(event) => {
                onHover(id);
                onTipX(getTipX(wrapRef.current, event.currentTarget));
            }}
            onMouseLeave={() => onHover(null)}
            onClick={onClick}
        />
    );
}

function Divider({ theme }: { theme: CanvasTheme }) {
    return <div className="mx-1 h-5 w-px opacity-70" style={{ background: theme.toolbar.border }} />;
}

function CanvasThemeButton({ colorTheme, targetTheme, onThemeChange, children }: { colorTheme: CanvasColorTheme; targetTheme: CanvasColorTheme; onThemeChange: (theme: CanvasColorTheme) => void; children: ReactNode }) {
    const theme = canvasThemes[colorTheme];
    const active = colorTheme === targetTheme;
    const activeStyle = { background: theme.node.text, color: theme.node.panel };
    const { t } = useTranslation();
    const label = targetTheme === "dark" ? t("topNav.darkTheme") : t("topNav.lightTheme");

    return (
        <AnimatedThemeToggler
            theme={colorTheme}
            targetTheme={targetTheme}
            onThemeChange={onThemeChange}
            className="inline-flex h-7 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition"
            style={active ? activeStyle : { color: theme.node.muted }}
            aria-label={label}
            title={label}
        >
            {children}
        </AnimatedThemeToggler>
    );
}

function DockTip({ label, x, theme }: { label: string; x: number; theme: CanvasTheme }) {
    return (
        <span
            className="pointer-events-none absolute bottom-[calc(100%+8px)] -translate-x-1/2 whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-medium shadow-xl backdrop-blur-md"
            style={{ left: x, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
        >
            {label}
        </span>
    );
}

function toolLabel(id: string, t: (key: string) => string) {
    if (id === "tool-add-node") return t("canvas.toolbar.addNode");
    if (id === "tool-mode") return t("canvas.toolbar.select");
    if (id === "tool-assets") return t("canvas.assetManager");
    if (id === "tool-style") return t("canvas.toolbar.appearance");
    if (id === "tool-history") return t("canvas.generationHistory.entry");
    if (id === "tool-shortcuts") return t("canvas.shortcuts");
    if (id === "tool-group") return t("canvas.toolbar.group");
    if (id === "tool-extensions") return t("canvas.toolbar.extensions");
    if (id === "tool-delete") return t("canvas.deleteSelected");
    return "";
}

function getTipX(wrap: HTMLDivElement | null, target: HTMLElement) {
    if (!wrap) return 0;
    const wrapBox = wrap.parentElement?.getBoundingClientRect() || wrap.getBoundingClientRect();
    const box = target.getBoundingClientRect();
    return box.left - wrapBox.left + box.width / 2;
}
