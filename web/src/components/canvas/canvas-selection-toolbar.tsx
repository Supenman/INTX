import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Bot, ChevronDown, Copy, Download, FileDown, Group, LayoutGrid, Lock, LockOpen, Trash2, Ungroup } from "lucide-react";
import { Tooltip } from "antd";
import { requestCanvasAutoArrange } from "@/lib/canvas/canvas-auto-arrange";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { nodeBounds } from "@/lib/canvas/canvas-node-geometry";
import { buildToolContext, toolView } from "@/lib/canvas/tool-wiring";
import { isBatchExportable } from "@/domain/asset/batch-export";
import { useBatchExport } from "@/hooks/use-batch-export";
import { useToolbarPrefs } from "@/hooks/use-toolbar-prefs";
import type { AlignAxis, DistributeAxis } from "@/lib/canvas/canvas-align";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasNodeData, ViewportTransform } from "@/types/canvas";

const SELECTION_PAD = 14;

/** 图标选型说明：左右的「线」在图标的哪一侧决定读法，和 CSS 里 left/right 一致。 */
const ALIGN_ITEMS: ReadonlyArray<{ axis: AlignAxis; icon: ReactNode; labelKey: string }> = [
    { axis: "left", icon: <AlignStartVertical className="size-4" />, labelKey: "canvas.nodeToolbar.alignLeft" },
    { axis: "center-x", icon: <AlignCenterVertical className="size-4" />, labelKey: "canvas.nodeToolbar.alignCenterX" },
    { axis: "right", icon: <AlignEndVertical className="size-4" />, labelKey: "canvas.nodeToolbar.alignRight" },
    { axis: "top", icon: <AlignStartHorizontal className="size-4" />, labelKey: "canvas.nodeToolbar.alignTop" },
    { axis: "center-y", icon: <AlignCenterHorizontal className="size-4" />, labelKey: "canvas.nodeToolbar.alignCenterY" },
    { axis: "bottom", icon: <AlignEndHorizontal className="size-4" />, labelKey: "canvas.nodeToolbar.alignBottom" },
];

const DISTRIBUTE_ITEMS: ReadonlyArray<{ axis: DistributeAxis; icon: ReactNode; labelKey: string }> = [
    { axis: "horizontal", icon: <AlignHorizontalSpaceAround className="size-4" />, labelKey: "canvas.nodeToolbar.distributeHorizontal" },
    { axis: "vertical", icon: <AlignVerticalSpaceAround className="size-4" />, labelKey: "canvas.nodeToolbar.distributeVertical" },
];

export function CanvasSelectionToolbar({
    nodes,
    viewport,
    showToolbar,
    canGroup,
    canUngroup,
    allLocked = false,
    onGroup,
    onUngroup,
    onAlign,
    onDistribute,
    onAutoArrange,
    onSaveWorkflow,
    onReferenceToAgent,
    onCopySelection,
    onToggleLock,
    onDeleteSelection,
}: {
    nodes: CanvasNodeData[];
    viewport: ViewportTransform;
    showToolbar: boolean;
    canGroup: boolean;
    canUngroup: boolean;
    allLocked?: boolean;
    onGroup: () => void;
    onUngroup: () => void;
    onAlign: (axis: AlignAxis) => void;
    onDistribute: (axis: DistributeAxis) => void;
    onAutoArrange?: () => void;
    onSaveWorkflow: () => void;
    onReferenceToAgent?: () => void;
    onCopySelection?: () => void;
    onToggleLock?: () => void;
    onDeleteSelection?: () => void;
}) {
    const { t } = useTranslation();
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const toolbarRef = useRef<HTMLDivElement>(null);
    const alignMenuRef = useRef<HTMLDivElement>(null);
    const [alignMenuOpen, setAlignMenuOpen] = useState(false);

    // 分布按钮的「至少 3 个节点」判定改由注册表给出；节点数仍是唯一真源。
    const toolCtx = useMemo(
        () => buildToolContext({ toolMode: "select", selectedCount: nodes.length, nodeCount: nodes.length, clipboardCount: 0, canUndo: false, canRedo: false, demoMode: false }),
        [nodes.length],
    );
    const { prefs } = useToolbarPrefs("selection");
    const distributeView = toolView("selection", "distribute-horizontal", toolCtx, prefs);
    const downloadView = toolView("selection", "download-selection", toolCtx, prefs);
    const batchExport = useBatchExport();

    useEffect(() => {
        if (!showToolbar || nodes.length < 2) setAlignMenuOpen(false);
    }, [nodes.length, showToolbar]);

    useEffect(() => {
        if (!alignMenuOpen) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!alignMenuRef.current?.contains(event.target as Node)) {
                setAlignMenuOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setAlignMenuOpen(false);
        };
        window.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [alignMenuOpen]);

    if (nodes.length < 2) return null;

    const bounds = nodeBounds(nodes);
    const left = viewport.x + bounds.left * viewport.k - SELECTION_PAD;
    const top = viewport.y + bounds.top * viewport.k - SELECTION_PAD;
    const width = (bounds.right - bounds.left) * viewport.k + SELECTION_PAD * 2;
    const height = (bounds.bottom - bounds.top) * viewport.k + SELECTION_PAD * 2;
    const showActions = showToolbar;
    const canDistribute = nodes.length >= 3 && distributeView.visible && !distributeView.disabled;
    const mediaCount = nodes.filter(isBatchExportable).length;
    const hasMedia = mediaCount > 0;
    useLayoutEffect(() => {
        const toolbar = toolbarRef.current;
        const container = toolbar?.parentElement;
        if (!showActions || !toolbar || !container) return;
        const place = () => {
            const cw = container.clientWidth;
            const ch = container.clientHeight;
            const tw = toolbar.offsetWidth;
            const th = toolbar.offsetHeight;
            const preferredX = left + width / 2;
            const x = tw <= cw - 16 ? Math.min(Math.max(preferredX, tw / 2 + 8), cw - tw / 2 - 8) : cw / 2;
            const above = top - 8;
            const below = top + height + th + 8;
            const y = above >= th + 8 ? Math.min(above, ch - 8) : below <= ch - 8 ? below : Math.max(th + 8, Math.min(above, ch - 8));
            toolbar.style.left = `${x}px`;
            toolbar.style.top = `${y}px`;
        };
        place();
        const observer = new ResizeObserver(place);
        observer.observe(toolbar);
        observer.observe(container);
        window.addEventListener("resize", place);
        return () => { observer.disconnect(); window.removeEventListener("resize", place); };
    }, [showActions, left, top, width, height]);
    const tooltipStyles = { root: { color: theme.node.text, boxShadow: colorTheme === "dark" ? "0 8px 24px rgba(0,0,0,.38)" : "0 8px 24px rgba(15,23,42,.16)", fontSize: 13, fontWeight: 500 } };

    return (
        <>
            <svg className="pointer-events-none absolute z-[65] overflow-visible" style={{ left, top, width, height }}>
                <rect
                    x={1}
                    y={1}
                    width={Math.max(width - 2, 0)}
                    height={Math.max(height - 2, 0)}
                    rx={16}
                    ry={16}
                    fill={theme.canvas.selectionFill}
                    stroke={theme.canvas.selectionStroke}
                    strokeOpacity={0.55}
                    strokeWidth={1.5}
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                />
            </svg>
            {showActions ? (
                <div
                    ref={toolbarRef}
                    data-canvas-no-zoom
                    className="canvas-pop-in absolute z-[70] flex h-11 -translate-x-1/2 -translate-y-full items-center overflow-visible rounded-2xl border px-1.5 text-sm shadow-[var(--shadow-lg)] backdrop-blur-xl"
                    style={{ left: left + width / 2, top: top - 8, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text, "--selection-toolbar-hover": theme.toolbar.itemHover, "--selection-toolbar-active": theme.toolbar.activeBg } as CSSProperties}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onWheel={(event) => event.stopPropagation()}
                >
                    <span
                        className="mx-1 inline-flex h-6 shrink-0 items-center rounded-lg px-2 text-xs font-medium tabular-nums"
                        style={{ background: theme.toolbar.itemHover, color: theme.node.muted }}
                    >
                        {t("canvas.nodeToolbar.selectedCount", { count: nodes.length })}
                    </span>
                    <Divider color={theme.toolbar.border} />

                    <div ref={alignMenuRef} className="relative">
                        <Tooltip title={t("canvas.nodeToolbar.alignGroupTitle")} placement="top" arrow={false} color={theme.toolbar.panel} styles={tooltipStyles}>
                            <button
                                type="button"
                                aria-expanded={alignMenuOpen}
                                aria-label={t("canvas.nodeToolbar.alignGroupTitle")}
                                className={`focus-ring flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2 text-sm font-medium transition active:scale-95 ${alignMenuOpen ? "bg-[var(--selection-toolbar-active)]" : "hover:bg-[var(--selection-toolbar-hover)]"}`}
                                onClick={() => setAlignMenuOpen((open) => !open)}
                            >
                                <AlignStartVertical className="size-4" />
                                <ChevronDown className={`size-3 opacity-70 transition-transform ${alignMenuOpen ? "rotate-180" : ""}`} />
                            </button>
                        </Tooltip>
                        {alignMenuOpen ? (
                            <div
                                data-canvas-no-zoom
                                className="canvas-pop-in absolute left-0 top-full z-[80] mt-2 w-[236px] space-y-2.5 rounded-2xl border p-2.5 shadow-xl backdrop-blur-xl"
                                style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                onMouseDown={(event) => event.stopPropagation()}
                                onPointerDown={(event) => event.stopPropagation()}
                                onWheel={(event) => event.stopPropagation()}
                            >
                                <div className="space-y-1.5">
                                    <div className="px-1 text-xs font-medium" style={{ color: theme.node.muted }}>
                                        {t("canvas.nodeToolbar.alignSection")}
                                    </div>
                                    <div className="grid grid-cols-3 gap-1">
                                        {ALIGN_ITEMS.map((item) => (
                                            <button
                                                key={item.axis}
                                                type="button"
                                                title={t(item.labelKey)}
                                                onClick={() => {
                                                    onAlign(item.axis);
                                                    setAlignMenuOpen(false);
                                                }}
                                                className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-xs transition hover:bg-[var(--selection-toolbar-hover)] active:scale-95"
                                            >
                                                {item.icon}
                                                <span className="truncate">{t(item.labelKey)}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div className="border-t pt-2 space-y-1.5" style={{ borderColor: theme.toolbar.border }}>
                                    <div className="flex items-center justify-between px-1 text-xs font-medium" style={{ color: theme.node.muted }}>
                                        <span>{t("canvas.nodeToolbar.distributeSection")}</span>
                                        {!canDistribute ? <span className="opacity-70">{t("canvas.nodeToolbar.distributeNeedThree")}</span> : null}
                                    </div>
                                    <div className="grid grid-cols-2 gap-1">
                                        {DISTRIBUTE_ITEMS.map((item) => (
                                            <button
                                                key={item.axis}
                                                type="button"
                                                disabled={!canDistribute}
                                                title={t(item.labelKey)}
                                                onClick={() => {
                                                    onDistribute(item.axis);
                                                    setAlignMenuOpen(false);
                                                }}
                                                className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs transition ${canDistribute ? "cursor-pointer hover:bg-[var(--selection-toolbar-hover)] active:scale-95" : "cursor-not-allowed opacity-35"}`}
                                            >
                                                {item.icon}
                                                <span className="truncate">{t(item.labelKey)}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        ) : null}
                    </div>

                    <SelectionIconAction title={t("canvas.nodeToolbar.autoArrange")} icon={<LayoutGrid className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onAutoArrange ?? requestCanvasAutoArrange} />
                    {canGroup || canUngroup ? <Divider color={theme.toolbar.border} /> : null}
                    {canGroup ? <SelectionAction title={t("canvas.nodeToolbar.groupTitle")} label={t("canvas.nodeToolbar.group")} icon={<Group className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onGroup} /> : null}
                    {canUngroup ? <SelectionAction title={t("canvas.nodeToolbar.ungroupTitle")} label={t("canvas.nodeToolbar.ungroup")} icon={<Ungroup className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onUngroup} /> : null}
                    <Divider color={theme.toolbar.border} />
                    {onReferenceToAgent ? (
                        <SelectionIconAction title={t("canvas.contextMenu.referenceToAgent")} icon={<Bot className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onReferenceToAgent} />
                    ) : null}
                    {downloadView.visible ? (
                        <SelectionIconAction
                            title={t("canvas.batchExport.title", { count: hasMedia ? mediaCount : 0 })}
                            icon={<Download className="size-4" />}
                            disabled={batchExport.busy || !hasMedia}
                            tooltipBg={theme.toolbar.panel}
                            tooltipStyles={tooltipStyles}
                            onClick={() => void batchExport.run(nodes)}
                        />
                    ) : null}
                    <SelectionIconAction title={t("canvas.workflow.save")} icon={<FileDown className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onSaveWorkflow} />
                    {onCopySelection || onToggleLock ? <Divider color={theme.toolbar.border} /> : null}
                    {onCopySelection ? (
                        <SelectionIconAction title={t("canvas.contextMenu.copySelection")} icon={<Copy className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onCopySelection} />
                    ) : null}
                    {onToggleLock ? (
                        <SelectionIconAction title={t(allLocked ? "canvas.contextMenu.unlock" : "canvas.contextMenu.lock")} icon={allLocked ? <LockOpen className="size-4" /> : <Lock className="size-4" />} tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onToggleLock} />
                    ) : null}
                    {onDeleteSelection ? (
                        <>
                            <Divider color={theme.toolbar.border} />
                            <SelectionIconAction title={t("canvas.contextMenu.deleteSelection")} icon={<Trash2 className="size-4" />} danger tooltipBg={theme.toolbar.panel} tooltipStyles={tooltipStyles} onClick={onDeleteSelection} />
                        </>
                    ) : null}
                </div>
            ) : null}
        </>
    );
}

function Divider({ color }: { color: string }) {
    return <span className="mx-1 h-5 w-px shrink-0" style={{ background: color }} />;
}

function SelectionIconAction({ title, icon, onClick, disabled = false, danger = false, tooltipBg, tooltipStyles }: { title: string; icon: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; tooltipBg: string; tooltipStyles: { root: CSSProperties } }) {
    return (
        <Tooltip title={title} placement="top" arrow={false} color={tooltipBg} styles={tooltipStyles}>
            <button
                type="button"
                aria-label={title}
                disabled={disabled}
                className={`focus-ring grid size-9 shrink-0 place-items-center rounded-xl transition ${disabled ? "cursor-not-allowed opacity-35" : danger ? "cursor-pointer text-destructive hover:bg-[var(--selection-toolbar-hover)] active:scale-95" : "cursor-pointer hover:bg-[var(--selection-toolbar-hover)] active:scale-95"}`}
                onClick={onClick}
            >
                {icon}
            </button>
        </Tooltip>
    );
}

function SelectionAction({ title, label, icon, onClick, tooltipBg, tooltipStyles }: { title: string; label: string; icon: ReactNode; onClick: () => void; tooltipBg: string; tooltipStyles: { root: CSSProperties } }) {
    return (
        <Tooltip title={title} placement="top" arrow={false} color={tooltipBg} styles={tooltipStyles}>
            <button
                type="button"
                aria-label={title}
                className="focus-ring flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium transition hover:bg-[var(--selection-toolbar-hover)] active:scale-95"
                onClick={onClick}
            >
                {icon}
                <span>{label}</span>
            </button>
        </Tooltip>
    );
}
