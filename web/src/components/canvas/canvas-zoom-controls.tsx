import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, Focus, Grid3X3, Images, LayoutGrid, Link2, Map as MapIcon, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

import { CanvasAssetsTab } from "@/components/canvas/canvas-assets-tab";
import { canvasThemes } from "@/lib/canvas-theme";
import { requestCanvasAutoArrange } from "@/lib/canvas/canvas-auto-arrange";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { useThemeStore } from "@/stores/use-theme-store";
import { useAssetStore } from "@/stores/use-asset-store";
import { getImagePreviewRevision, previewUrlFor, subscribeImagePreviews } from "@/services/image-storage";
import type { CanvasNodeData } from "@/types/canvas";

const IS_MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);
const MIN_SCALE = 0.05;
const MAX_SCALE = 8;
const ZOOM_PRESET_ROWS = [0.5, 1, 8];

export function CanvasZoomControls({
    canvasImages,
    onFocusImage,
    scale,
    onScaleChange,
    onReset,
    onFitCanvas,
    onAutoArrange,
    snapToGrid,
    onSnapToGridChange,
    showConnections = true,
    onToggleConnections,
    isMiniMapOpen,
    onToggleMiniMap,
    onInsertAsset,
    onOpenAssets,
}: {
    canvasImages: CanvasNodeData[];
    onFocusImage: (nodeId: string) => void;
    scale: number;
    onScaleChange: (scale: number) => void;
    onReset: () => void;
    onFitCanvas?: () => void;
    onAutoArrange?: () => void;
    snapToGrid?: boolean;
    onSnapToGridChange?: (enabled: boolean) => void;
    showConnections?: boolean;
    onToggleConnections?: () => void;
    onOpenNodeSearch?: () => void;
    onEnterFocusMode?: () => void;
    isMiniMapOpen: boolean;
    onToggleMiniMap: () => void;
    onInsertAsset: (payload: InsertAssetPayload) => void;
    onOpenAssets?: () => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [assetsOpen, setAssetsOpen] = useState(false);
    const [showCanvasImages, setShowCanvasImages] = useState(false);
    const [canvasKeyword, setCanvasKeyword] = useState("");
    const drawerRootRef = useRef<HTMLDivElement>(null);
    const drawerPanelRef = useRef<HTMLDivElement>(null);
    const [drawerHeight, setDrawerHeight] = useState<number | null>(() => {
        try {
            const raw = window.localStorage.getItem("canvas:assets-drawer-height");
            const n = raw ? Number(raw) : NaN;
            return Number.isFinite(n) && n >= 260 && n <= 820 ? n : null;
        } catch {
            return null;
        }
    });

    const handleDrawerResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const startY = event.clientY;
        const startH = drawerPanelRef.current?.getBoundingClientRect().height || drawerHeight || 420;
        const maxH = Math.max(320, Math.min(780, window.innerHeight - 110));
        let latest = startH;
        const onMove = (moveEvent: PointerEvent) => {
            latest = Math.round(Math.min(maxH, Math.max(260, startH + (startY - moveEvent.clientY))));
            setDrawerHeight(latest);
        };
        const onUp = () => {
            window.removeEventListener("pointermove", onMove, true);
            window.removeEventListener("pointerup", onUp, true);
            window.removeEventListener("pointercancel", onUp, true);
            try {
                window.localStorage.setItem("canvas:assets-drawer-height", String(latest));
            } catch {}
        };
        window.addEventListener("pointermove", onMove, true);
        window.addEventListener("pointerup", onUp, true);
        window.addEventListener("pointercancel", onUp, true);
    };
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const personalAssetCount = useAssetStore((state) => state.assets.length);
    const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
    const [percentDraft, setPercentDraft] = useState(() => String(Math.round(scale * 100)));
    const inputRef = useRef<HTMLInputElement>(null);
    const zoomRootRef = useRef<HTMLDivElement>(null);
    const [hoveredDockIndex, setHoveredDockIndex] = useState<number | null>(null);

    const dockItemStyle = (index: number, base: React.CSSProperties, active?: boolean): React.CSSProperties => {
        const isSelf = hoveredDockIndex === index;
        const isNeighbor = hoveredDockIndex !== null && Math.abs(hoveredDockIndex - index) === 1;
        return {
            ...base,
            transform: isSelf ? "translateY(-3px) scale(1.18)" : isNeighbor ? "translateY(-1px) scale(1.06)" : "translateY(0) scale(1)",
            ...(isSelf && !active ? { background: theme.toolbar.panel, borderColor: theme.toolbar.border, boxShadow: theme.node.shadow } : {}),
            ...(isSelf ? { zIndex: 5 } : {}),
        };
    };

    const renderDockTip = (index: number, label: string, hidden = false) =>
        hoveredDockIndex === index && !hidden ? (
            <span
                role="tooltip"
                className="pointer-events-none absolute bottom-full left-1/2 z-[80] mb-3 -translate-x-1/2 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-medium shadow-xl backdrop-blur-xl"
                style={{
                    background: `color-mix(in srgb, ${theme.toolbar.panel} 96%, transparent)`,
                    borderColor: theme.toolbar.border,
                    color: theme.node.text,
                }}
            >
                {label}
            </span>
        ) : null;

    const activeStyle = {
        background: theme.toolbar.activeBg,
        color: theme.toolbar.activeText,
        borderColor: theme.toolbar.border,
    };

    const percent = Math.round(scale * 100);

    useEffect(() => {
        if (!zoomMenuOpen) {
            setPercentDraft(String(percent));
            return;
        }
        const onPointerDown = (event: PointerEvent) => {
            if (zoomRootRef.current && !zoomRootRef.current.contains(event.target as Node)) {
                setZoomMenuOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setZoomMenuOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [percent, zoomMenuOpen]);

    useEffect(() => {
        if (!assetsOpen) return;
        const onPointerDown = (event: PointerEvent) => {
            if (drawerRootRef.current && !drawerRootRef.current.contains(event.target as Node)) {
                setAssetsOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setAssetsOpen(false);
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [assetsOpen]);

    const commitScale = (next: number) => {
        const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(next * 100) / 100));
        onScaleChange(clamped);
        setPercentDraft(String(Math.round(clamped * 100)));
    };

    const stepZoom = (delta: number) => commitScale(scale + delta);

    const commitDraft = () => {
        const parsed = Number.parseFloat(percentDraft.replace("%", "").trim());
        if (!Number.isFinite(parsed) || parsed <= 0) {
            setPercentDraft(String(percent));
            return;
        }
        commitScale(parsed / 100);
    };

    return (
        <div className="pointer-events-none absolute bottom-4 left-4 z-50">
            <div
                className="pointer-events-auto flex h-10 items-center gap-1"
                data-canvas-no-zoom
                onPointerLeave={() => setHoveredDockIndex(null)}
                style={{ color: theme.toolbar.item }}
            >
                {/* 1. 资产管理（上方悬浮暗色玻璃抽屉） */}
                <div ref={drawerRootRef} className="relative">
                    {assetsOpen ? (
                        <div
                            ref={drawerPanelRef}
                            className="absolute bottom-14 left-0 z-[70] flex h-[min(58dvh,470px)] w-[min(304px,calc(100vw-32px))] flex-col rounded-2xl border p-3.5 shadow-2xl backdrop-blur-xl"
                            style={{
                                ...(drawerHeight ? { height: `${drawerHeight}px` } : {}),
                                background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`,
                                borderColor: theme.toolbar.border,
                                color: theme.node.text,
                            }}
                        >
                            {/* Top grab handle + collapse chevron */}
                            <div
                                className="group/grab relative mb-2.5 flex h-7 shrink-0 cursor-ns-resize touch-none select-none items-center justify-center"
                                onPointerDown={handleDrawerResizeStart}
                            >
                                <span aria-hidden className="h-1 w-10 rounded-full opacity-30 transition-opacity group-hover/grab:opacity-65" style={{ background: theme.node.text }} />
                                <button
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={() => setAssetsOpen(false)}
                                    aria-label={t("common.close")}
                                    className="absolute right-0 top-1/2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full transition hover:bg-[var(--surface-card-hover)]"
                                    style={{ background: theme.node.fill, color: theme.node.muted }}
                                >
                                    <ChevronDown className="size-3.5" />
                                </button>
                            </div>

                            {/* 2-Tab Segmented Bar: 个人资产库 N | 当前画布 M */}
                            <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: theme.node.fill }}>
                                <button
                                    type="button"
                                    className="h-8 cursor-pointer rounded-lg text-xs font-semibold transition"
                                    style={!showCanvasImages ? { background: theme.toolbar.activeBg, color: theme.node.text } : { color: theme.node.muted }}
                                    onClick={() => setShowCanvasImages(false)}
                                >
                                    {t("canvas.personalAssets")} {personalAssetCount}
                                </button>
                                <button
                                    type="button"
                                    className="h-8 cursor-pointer rounded-lg text-xs font-semibold transition"
                                    style={showCanvasImages ? { background: theme.toolbar.activeBg, color: theme.node.text } : { color: theme.node.muted }}
                                    onClick={() => setShowCanvasImages(true)}
                                >
                                    {t("canvas.currentCanvasAssets")} {canvasImages.length}
                                </button>
                            </div>

                            <div className="min-h-0 flex-1">
                                {showCanvasImages ? (
                                    <div className="flex h-full flex-col gap-2.5">
                                        <label
                                            className="flex h-9 items-center gap-2 rounded-xl border px-2.5 text-xs"
                                            style={{ background: theme.node.fill, borderColor: theme.toolbar.border, color: theme.node.text }}
                                        >
                                            <Search className="size-3.5 shrink-0 opacity-55" aria-hidden />
                                            <input
                                                type="text"
                                                value={canvasKeyword}
                                                onChange={(e) => setCanvasKeyword(e.target.value)}
                                                placeholder={t("canvas.sidePanel.searchAssets")}
                                                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                            />
                                        </label>
                                        <div className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
                                            {canvasImages
                                                .filter((node) => !canvasKeyword.trim() || (node.title || "").toLowerCase().includes(canvasKeyword.trim().toLowerCase()))
                                                .map((node, index) => {
                                                    const thumb = previewUrlFor(node.metadata?.storageKey) || (node.metadata?.content && !node.metadata.content.startsWith("image:") ? node.metadata.content : undefined);
                                                    return (
                                                        <button
                                                            key={node.id}
                                                            type="button"
                                                            className="flex w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border px-2.5 py-2.5 text-left transition hover:bg-[var(--surface-card-hover)]"
                                                            style={{ background: theme.node.fill, borderColor: theme.toolbar.border }}
                                                            onClick={() => {
                                                                setAssetsOpen(false);
                                                                onFocusImage(node.id);
                                                            }}
                                                        >
                                                            <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                                                                {thumb ? <img src={thumb} alt="" className="size-full object-cover" /> : <Images className="size-4 opacity-55" />}
                                                            </div>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate text-xs font-semibold" style={{ color: theme.node.text }}>
                                                                    {node.title || t("canvas.node.untitled")}
                                                                </span>
                                                                <span className="block truncate text-xs opacity-55" style={{ color: theme.node.muted }}>
                                                                    #{index + 1}{node.metadata?.naturalWidth && node.metadata?.naturalHeight ? ` · ${node.metadata.naturalWidth}×${node.metadata.naturalHeight}` : ""}
                                                                </span>
                                                            </span>
                                                            <Focus aria-hidden className="size-3.5 shrink-0 opacity-60" />
                                                        </button>
                                                    );
                                                })}
                                            {!canvasImages.length ? (
                                                <div className="flex h-full min-h-40 items-center justify-center px-2 text-center text-xs text-muted-foreground">
                                                    {t("canvas.projectPage.noImageToSave")}
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>
                                ) : (
                                    <CanvasAssetsTab theme={theme} onInsert={onInsertAsset} />
                                )}
                            </div>
                        </div>
                    ) : null}

                    <button
                        type="button"
                        className="focus-ring relative mr-1 inline-flex h-8 origin-bottom cursor-pointer items-center gap-2 rounded-xl border border-transparent px-2.5 text-xs font-medium motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out"
                        style={dockItemStyle(0, assetsOpen ? activeStyle : { color: theme.toolbar.item }, assetsOpen)}
                        onPointerEnter={() => setHoveredDockIndex(0)}
                        onClick={() => setAssetsOpen((prev) => !prev)}
                        aria-expanded={assetsOpen}
                        aria-label={t("canvas.assetManager")}
                    >
                        <span className="relative inline-flex">
                            <Images className="size-4" />
                            {personalAssetCount + canvasImages.length > 0 ? (
                                <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-foreground px-1 text-center text-[length:var(--fs-micro)] font-semibold leading-4 text-background">
                                    {personalAssetCount + canvasImages.length}
                                </span>
                            ) : null}
                        </span>
                        <span className="hidden sm:inline">{t("canvas.assetManager")}</span>
                    </button>
                </div>

                {/* 2. 隐藏 / 显示节点连线 */}
                {onToggleConnections ? (
                    <div className="relative" onPointerEnter={() => setHoveredDockIndex(1)}>
                        {renderDockTip(1, t(showConnections ? "canvas.hideConnections" : "canvas.showConnections"))}
                        <button
                            type="button"
                            className="focus-ring grid size-8 shrink-0 origin-bottom cursor-pointer place-items-center rounded-xl border border-transparent hover:opacity-100 motion-safe:transition-[transform,background-color,border-color,box-shadow,opacity] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                            style={dockItemStyle(1, showConnections ? activeStyle : { color: theme.toolbar.item, opacity: 0.6 }, showConnections)}
                            onClick={onToggleConnections}
                            aria-pressed={showConnections}
                            aria-label={t(showConnections ? "canvas.hideConnections" : "canvas.showConnections")}
                        >
                            <Link2 className="size-4" />
                        </button>
                    </div>
                ) : null}

                {/* 3. 切换小地图 */}
                <div className="relative" onPointerEnter={() => setHoveredDockIndex(2)}>
                    {renderDockTip(2, t("canvas.toggleMiniMap"))}
                    <button
                        type="button"
                        className="focus-ring grid size-8 shrink-0 origin-bottom cursor-pointer place-items-center rounded-xl border border-transparent motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                        style={dockItemStyle(2, isMiniMapOpen ? activeStyle : { color: theme.toolbar.item }, isMiniMapOpen)}
                        onClick={onToggleMiniMap}
                        aria-pressed={isMiniMapOpen}
                        aria-label={t("canvas.toggleMiniMap")}
                    >
                        <MapIcon className="size-4" />
                    </button>
                </div>

                {/* 4. 网格吸附 */}
                {onSnapToGridChange ? (
                    <div className="relative" onPointerEnter={() => setHoveredDockIndex(3)}>
                        {renderDockTip(3, t("canvas.snapShort"))}
                        <button
                            type="button"
                            className="focus-ring grid size-8 shrink-0 origin-bottom cursor-pointer place-items-center rounded-xl border border-transparent motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                            style={dockItemStyle(3, snapToGrid ? activeStyle : { color: theme.toolbar.item }, Boolean(snapToGrid))}
                            onClick={() => onSnapToGridChange(!snapToGrid)}
                            aria-pressed={Boolean(snapToGrid)}
                            aria-label={t("canvas.snapShort")}
                        >
                            <Grid3X3 className="size-4" />
                        </button>
                    </div>
                ) : null}

                {/* 5. 适合屏幕 */}
                <div className="relative" onPointerEnter={() => setHoveredDockIndex(4)}>
                    {renderDockTip(4, t("canvas.fitScreen"))}
                    <button
                        type="button"
                        className="focus-ring grid size-8 shrink-0 origin-bottom cursor-pointer place-items-center rounded-xl border border-transparent motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                        style={dockItemStyle(4, { color: theme.toolbar.item })}
                        onClick={onFitCanvas ?? onReset}
                        aria-label={t("canvas.fitScreen")}
                    >
                        <Focus className="size-4" />
                    </button>
                </div>

                {/* 6. 自动整理节点 */}
                <div className="relative" onPointerEnter={() => setHoveredDockIndex(5)}>
                    {renderDockTip(5, t("canvas.autoArrangeShort"))}
                    <button
                        type="button"
                        className="focus-ring grid size-8 shrink-0 origin-bottom cursor-pointer place-items-center rounded-xl border border-transparent motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                        style={dockItemStyle(5, { color: theme.toolbar.item })}
                        onClick={onAutoArrange ?? requestCanvasAutoArrange}
                        aria-label={t("canvas.autoArrangeShort")}
                    >
                        <LayoutGrid className="size-4" />
                    </button>
                </div>

                {/* 7. 缩放百分比 + 固定锚点竖排缩放菜单（零抖动） */}
                <div ref={zoomRootRef} className="relative">
                    {zoomMenuOpen ? (
                        <div
                            className="absolute bottom-14 left-0 z-[70] flex w-48 flex-col gap-1 rounded-2xl border p-2 shadow-2xl backdrop-blur-xl"
                            data-canvas-no-zoom
                            style={{
                                background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`,
                                borderColor: theme.toolbar.border,
                                color: theme.node.text,
                            }}
                        >
                            <label
                                className="mb-1 flex h-8 items-center justify-between rounded-lg px-2.5 text-xs"
                                style={{ background: theme.node.fill, color: theme.node.text }}
                            >
                                <input
                                    ref={inputRef}
                                    type="text"
                                    inputMode="decimal"
                                    value={percentDraft}
                                    aria-label={t("canvas.zoomCanvas")}
                                    className="min-w-0 flex-1 bg-transparent font-semibold tabular-nums outline-none"
                                    onFocus={(event) => event.currentTarget.select()}
                                    onChange={(event) => setPercentDraft(event.target.value)}
                                    onBlur={commitDraft}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") {
                                            event.preventDefault();
                                            commitDraft();
                                            setZoomMenuOpen(false);
                                        } else if (event.key === "Escape") {
                                            event.preventDefault();
                                            setPercentDraft(String(percent));
                                            setZoomMenuOpen(false);
                                        }
                                    }}
                                />
                                <span className="opacity-55" aria-hidden>
                                    %
                                </span>
                            </label>
                            <button
                                type="button"
                                className="flex h-8 cursor-pointer items-center justify-between rounded-lg px-2.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                                style={{ color: theme.node.text }}
                                onClick={() => stepZoom(0.1)}
                            >
                                <span>{t("canvas.editors.zoomIn")}</span>
                                <span className="font-mono text-[length:var(--fs-label)] opacity-55">{IS_MAC ? "⌘ +" : "Ctrl +"}</span>
                            </button>
                            <button
                                type="button"
                                className="flex h-8 cursor-pointer items-center justify-between rounded-lg px-2.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                                style={{ color: theme.node.text }}
                                onClick={() => stepZoom(-0.1)}
                            >
                                <span>{t("canvas.editors.zoomOut")}</span>
                                <span className="font-mono text-[length:var(--fs-label)] opacity-55">{IS_MAC ? "⌘ −" : "Ctrl −"}</span>
                            </button>
                            <button
                                type="button"
                                className="flex h-8 cursor-pointer items-center justify-between rounded-lg px-2.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                                style={{ color: theme.node.text }}
                                onClick={() => {
                                    (onFitCanvas ?? onReset)();
                                    setZoomMenuOpen(false);
                                }}
                            >
                                <span>{t("canvas.fitScreen")}</span>
                                <span className="font-mono text-[length:var(--fs-label)] opacity-55">{IS_MAC ? "⌘ 0" : "Ctrl 0"}</span>
                            </button>
                            <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                            {ZOOM_PRESET_ROWS.map((preset) => (
                                <button
                                    key={preset}
                                    type="button"
                                    className="flex h-8 cursor-pointer items-center justify-between rounded-lg border border-transparent px-2.5 text-left text-xs font-medium tabular-nums transition hover:bg-[var(--surface-card-hover)]"
                                    style={Math.abs(scale - preset) < 0.01 ? activeStyle : { color: theme.node.text }}
                                    onClick={() => {
                                        commitScale(preset);
                                        setZoomMenuOpen(false);
                                    }}
                                >
                                    <span>{t("canvas.zoomToPercent", { percent: Math.round(preset * 100) })}</span>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    <div className="relative" onPointerEnter={() => setHoveredDockIndex(6)}>
                        {renderDockTip(6, t("canvas.zoomCanvas"), zoomMenuOpen)}
                        <button
                            type="button"
                            className="focus-ring ml-0.5 inline-flex h-8 min-w-11 origin-bottom cursor-pointer items-center justify-center rounded-xl border border-transparent px-2 text-xs font-semibold tabular-nums motion-safe:transition-[transform,background-color,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out motion-safe:active:scale-95"
                            style={dockItemStyle(6, zoomMenuOpen ? activeStyle : { color: theme.node.text }, zoomMenuOpen)}
                            onClick={() => setZoomMenuOpen((prev) => !prev)}
                            aria-expanded={zoomMenuOpen}
                            aria-label={t("canvas.zoomCanvas")}
                        >
                            <span>{percent}</span>
                            <span className="ml-0.5 text-[length:var(--fs-label)] opacity-60">%</span>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
