import { useEffect, useRef, useState } from "react";
import { Button, Popover, Tooltip } from "antd";
import { Focus, Grid3X3, Images, LayoutGrid, Link2, Map as MapIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { CanvasAssetsTab } from "@/components/canvas/canvas-assets-tab";
import { canvasThemes } from "@/lib/canvas-theme";
import { requestCanvasAutoArrange } from "@/lib/canvas/canvas-auto-arrange";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { useThemeStore } from "@/stores/use-theme-store";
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
    const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
    const [percentDraft, setPercentDraft] = useState(() => String(Math.round(scale * 100)));
    const inputRef = useRef<HTMLInputElement>(null);

    const activeStyle = {
        background: theme.toolbar.activeBg,
        color: theme.toolbar.activeText,
        border: `1px solid ${theme.toolbar.border}`,
    };

    const percent = Math.round(scale * 100);

    useEffect(() => {
        if (!zoomMenuOpen) setPercentDraft(String(percent));
    }, [percent, zoomMenuOpen]);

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
                style={{ color: theme.toolbar.item }}
            >
                {/* 1. 资产管理 */}
                <Popover
                    trigger="click"
                    placement="topLeft"
                    open={assetsOpen}
                    onOpenChange={setAssetsOpen}
                    destroyOnHidden
                    content={
                        <div className="flex h-[min(52dvh,390px)] w-[min(320px,calc(100vw-56px))] flex-col">
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <div className="inline-flex rounded-lg border border-border bg-[var(--surface-sunken)] p-0.5 text-xs">
                                    <button
                                        type="button"
                                        className={`cursor-pointer rounded-md px-2 py-1 ${!showCanvasImages ? "bg-[var(--surface-card)] font-medium text-foreground" : "text-muted-foreground"}`}
                                        onClick={() => setShowCanvasImages(false)}
                                    >
                                        {t("canvas.sidePanel.assets")}
                                    </button>
                                    <button
                                        type="button"
                                        className={`cursor-pointer rounded-md px-2 py-1 ${showCanvasImages ? "bg-[var(--surface-card)] font-medium text-foreground" : "text-muted-foreground"}`}
                                        onClick={() => setShowCanvasImages(true)}
                                    >
                                        {t("canvas.sidePanel.canvasImages")} ({canvasImages.length})
                                    </button>
                                </div>
                                {onOpenAssets ? (
                                    <Button
                                        size="small"
                                        type="link"
                                        onClick={() => {
                                            setAssetsOpen(false);
                                            onOpenAssets();
                                        }}
                                    >
                                        {t("canvas.assetPicker.open")}
                                    </Button>
                                ) : null}
                            </div>
                            <div className="min-h-0 flex-1">
                                {showCanvasImages ? (
                                    <div className="thin-scrollbar h-full overflow-auto">
                                        {canvasImages.map((node) => (
                                            <button
                                                key={node.id}
                                                type="button"
                                                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-[var(--surface-card-hover)]"
                                                onClick={() => {
                                                    setAssetsOpen(false);
                                                    onFocusImage(node.id);
                                                }}
                                            >
                                                <Focus aria-hidden className="size-4 shrink-0" />
                                                <span className="truncate">{node.title || t("canvas.node.untitled")}</span>
                                            </button>
                                        ))}
                                        {!canvasImages.length && <p className="px-2 py-4 text-sm text-muted-foreground">{t("canvas.projectPage.noImageToSave")}</p>}
                                    </div>
                                ) : (
                                    <CanvasAssetsTab theme={theme} onInsert={onInsertAsset} />
                                )}
                            </div>
                        </div>
                    }
                >
                    <Button
                        type="text"
                        className="!mr-1 !h-8 !rounded-xl !px-2 text-xs font-medium"
                        style={assetsOpen ? activeStyle : { color: theme.toolbar.item }}
                        icon={
                            <span className="relative inline-flex">
                                <Images className="size-4" />
                                {canvasImages.length > 0 ? (
                                    <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-foreground px-1 text-center text-[length:var(--fs-micro)] font-semibold leading-4 text-background">
                                        {canvasImages.length}
                                    </span>
                                ) : null}
                            </span>
                        }
                        aria-expanded={assetsOpen}
                        aria-label={t("canvas.assetManager")}
                    >
                        <span className="hidden sm:inline">{t("canvas.assetManager")}</span>
                    </Button>
                </Popover>

                {/* 2. 隐藏 / 显示节点连线 */}
                {onToggleConnections ? (
                    <Tooltip title={t(showConnections ? "canvas.hideConnections" : "canvas.showConnections")}>
                        <Button
                            type="text"
                            className="!h-8 !w-8 !min-w-8 !rounded-lg !p-0"
                            style={showConnections ? activeStyle : { color: theme.toolbar.item, opacity: 0.6 }}
                            icon={<Link2 className="size-4" />}
                            onClick={onToggleConnections}
                            aria-pressed={showConnections}
                            aria-label={t(showConnections ? "canvas.hideConnections" : "canvas.showConnections")}
                        />
                    </Tooltip>
                ) : null}

                {/* 3. 切换小地图 */}
                <Tooltip title={t("canvas.toggleMiniMap")}>
                    <Button
                        type="text"
                        className="!h-8 !w-8 !min-w-8 !rounded-lg !p-0"
                        style={isMiniMapOpen ? activeStyle : { color: theme.toolbar.item }}
                        icon={<MapIcon className="size-4" />}
                        onClick={onToggleMiniMap}
                        aria-pressed={isMiniMapOpen}
                        aria-label={t("canvas.toggleMiniMap")}
                    />
                </Tooltip>

                {/* 4. 网格吸附 */}
                {onSnapToGridChange ? (
                    <Tooltip title={t("canvas.snapShort")}>
                        <Button
                            type="text"
                            className="!h-8 !w-8 !min-w-8 !rounded-lg !p-0"
                            style={snapToGrid ? activeStyle : { color: theme.toolbar.item }}
                            icon={<Grid3X3 className="size-4" />}
                            onClick={() => onSnapToGridChange(!snapToGrid)}
                            aria-pressed={Boolean(snapToGrid)}
                            aria-label={t("canvas.snapShort")}
                        />
                    </Tooltip>
                ) : null}

                {/* 5. 适合屏幕 */}
                <Tooltip title={t("canvas.fitScreen")}>
                    <Button
                        type="text"
                        className="!h-8 !w-8 !min-w-8 !rounded-lg !p-0"
                        style={{ color: theme.toolbar.item }}
                        icon={<Focus className="size-4" />}
                        onClick={onFitCanvas ?? onReset}
                        aria-label={t("canvas.fitScreen")}
                    />
                </Tooltip>

                {/* 6. 自动整理节点 */}
                <Tooltip title={t("canvas.autoArrangeShort")}>
                    <Button
                        type="text"
                        className="!h-8 !w-8 !min-w-8 !rounded-lg !p-0"
                        style={{ color: theme.toolbar.item }}
                        icon={<LayoutGrid className="size-4" />}
                        onClick={onAutoArrange ?? requestCanvasAutoArrange}
                        aria-label={t("canvas.autoArrangeShort")}
                    />
                </Tooltip>

                {/* 7. 缩放百分比 + 竖排缩放菜单 */}
                <Popover
                    trigger="click"
                    placement="topLeft"
                    open={zoomMenuOpen}
                    onOpenChange={setZoomMenuOpen}
                    destroyOnHidden
                    content={
                        <div className="flex w-44 flex-col gap-1" data-canvas-no-zoom>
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
                                    className="flex h-8 cursor-pointer items-center justify-between rounded-lg px-2.5 text-left text-xs font-medium tabular-nums transition hover:bg-[var(--surface-card-hover)]"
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
                    }
                >
                    <Tooltip title={t("canvas.zoomCanvas")}>
                        <button
                            type="button"
                            className="focus-ring ml-0.5 inline-flex h-8 min-w-11 cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-semibold tabular-nums transition hover:bg-[var(--surface-card-hover)]"
                            style={zoomMenuOpen ? activeStyle : { color: theme.node.text }}
                            aria-expanded={zoomMenuOpen}
                            aria-label={t("canvas.zoomCanvas")}
                        >
                            <span>{percent}</span>
                            <span className="ml-0.5 text-[length:var(--fs-label)] opacity-60">%</span>
                        </button>
                    </Tooltip>
                </Popover>
            </div>
        </div>
    );
}
