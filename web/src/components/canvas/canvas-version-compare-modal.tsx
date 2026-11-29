import { useEffect, useState } from "react";
import { Button, Modal, Segmented } from "antd";
import { Check, CheckCheck, ChevronLeft, ChevronRight, Columns2, Maximize2, Music2, Star } from "lucide-react";
import { useTranslation } from "react-i18next";

import { previewUrlFor } from "@/services/image-storage";
import { canvasThemes } from "@/lib/canvas-theme";
import { restoreCanvasFocus } from "@/lib/canvas/canvas-node-focus";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

type CompareViewMode = "grid" | "lightbox";

function resolveMediaSrc(node: CanvasNodeData) {
    const content = node.metadata?.content || node.metadata?.images?.find((image) => image.content)?.content;
    return node.metadata?.storageKey ? previewUrlFor(node.metadata.storageKey) || content : content;
}

export function CanvasVersionCompareModal({
    open,
    versions,
    onClose,
    onSetPrimary,
    onAdoptAndCollapse,
    onFocus,
}: {
    open: boolean;
    versions: CanvasNodeData[];
    onClose: () => void;
    onSetPrimary: (nodeId: string) => void;
    onAdoptAndCollapse?: (nodeId: string) => void;
    onFocus: (nodeId: string) => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [viewMode, setViewMode] = useState<CompareViewMode>("grid");
    const [activeIndex, setActiveIndex] = useState(0);

    useEffect(() => {
        if (!open) return;
        const primaryIdx = versions.findIndex((item) => Boolean(item.metadata?.versionPrimary));
        setActiveIndex(primaryIdx >= 0 ? primaryIdx : 0);
    }, [open, versions]);

    useEffect(() => {
        if (!open || versions.length === 0) return;
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                setActiveIndex((idx) => (idx - 1 + versions.length) % versions.length);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                setActiveIndex((idx) => (idx + 1) % versions.length);
            } else if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
                const target = versions[activeIndex];
                if (target && !target.metadata?.versionPrimary) {
                    event.preventDefault();
                    onSetPrimary(target.id);
                }
            }
        };
        window.addEventListener("keydown", handleKey);
        return () => window.removeEventListener("keydown", handleKey);
    }, [activeIndex, onSetPrimary, open, versions]);

    const safeIndex = versions.length ? Math.min(activeIndex, versions.length - 1) : 0;
    const activeNode = versions[safeIndex];
    const width = viewMode === "lightbox" ? 960 : Math.min(1180, Math.max(560, 112 + versions.length * 340));

    return (
        <Modal
            title={
                <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
                    <div className="flex items-center gap-2">
                        <span>{t("canvas.versionCompare.title")}</span>
                        {versions.length > 0 ? (
                            <span className="text-xs font-normal text-muted-foreground">
                                {safeIndex + 1} / {versions.length} · ← / → · Enter
                            </span>
                        ) : null}
                    </div>
                    {versions.length > 1 ? (
                        <Segmented<CompareViewMode>
                            size="small"
                            value={viewMode}
                            onChange={setViewMode}
                            options={[
                                { value: "grid", icon: <Columns2 className="size-3.5" />, label: t("canvas.versionCompare.sideBySide") },
                                { value: "lightbox", icon: <Maximize2 className="size-3.5" />, label: t("canvas.versionCompare.lightbox") },
                            ]}
                        />
                    ) : null}
                </div>
            }
            open={open}
            onCancel={onClose}
            afterClose={restoreCanvasFocus}
            footer={null}
            width={width}
            centered
            destroyOnHidden
        >
            {versions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
                    {t("canvas.versionCompare.empty")}
                </div>
            ) : viewMode === "lightbox" && activeNode ? (
                <div className="space-y-3">
                    <div className="relative flex h-[54vh] items-center justify-center overflow-hidden rounded-xl border" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                        {(() => {
                            const src = resolveMediaSrc(activeNode);
                            if (activeNode.type === CanvasNodeType.Image && src) {
                                return <img src={src} alt={activeNode.title || t("canvas.versionCompare.imageAlt")} className="max-h-full max-w-full object-contain" />;
                            }
                            if (activeNode.type === CanvasNodeType.Video && src) {
                                return <video src={src} controls preload="metadata" className="max-h-full max-w-full object-contain" />;
                            }
                            if (activeNode.type === CanvasNodeType.Audio && src) {
                                return <audio src={src} controls preload="metadata" className="w-80" />;
                            }
                            return <span className="text-xs text-muted-foreground">{t("canvas.versionCompare.focus")}</span>;
                        })()}
                        {versions.length > 1 ? (
                            <>
                                <button
                                    type="button"
                                    aria-label="Previous"
                                    onClick={() => setActiveIndex((idx) => (idx - 1 + versions.length) % versions.length)}
                                    className="absolute left-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-border/70 bg-background/80 text-foreground backdrop-blur-sm transition hover:bg-[var(--surface-card-hover)]"
                                >
                                    <ChevronLeft aria-hidden className="size-4" />
                                </button>
                                <button
                                    type="button"
                                    aria-label="Next"
                                    onClick={() => setActiveIndex((idx) => (idx + 1) % versions.length)}
                                    className="absolute right-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-border/70 bg-background/80 text-foreground backdrop-blur-sm transition hover:bg-[var(--surface-card-hover)]"
                                >
                                    <ChevronRight aria-hidden className="size-4" />
                                </button>
                            </>
                        ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex-1 text-xs text-muted-foreground">
                            <span className="font-semibold text-foreground">{activeNode.title}</span>
                            {" · "}
                            <span>{activeNode.metadata?.model || "—"}</span>
                            {" · "}
                            <span>{activeNode.metadata?.size || "—"}</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <Button size="small" onClick={() => onFocus(activeNode.id)}>{t("canvas.versionCompare.focus")}</Button>
                            <Button
                                size="small"
                                type={activeNode.metadata?.versionPrimary ? "default" : "primary"}
                                disabled={Boolean(activeNode.metadata?.versionPrimary)}
                                icon={<Star className="size-3.5" />}
                                onClick={() => onSetPrimary(activeNode.id)}
                            >
                                {activeNode.metadata?.versionPrimary ? t("canvas.versionCompare.currentPrimary") : t("canvas.versionCompare.setPrimary")}
                            </Button>
                            {onAdoptAndCollapse && versions.length > 1 ? (
                                <Button
                                    size="small"
                                    type="primary"
                                    icon={<CheckCheck className="size-3.5" />}
                                    onClick={() => onAdoptAndCollapse(activeNode.id)}
                                >
                                    {t("canvas.versionCompare.adoptAndCollapse")}
                                </Button>
                            ) : null}
                        </div>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {versions.map((item, idx) => {
                            const src = resolveMediaSrc(item);
                            const isCurrent = idx === safeIndex;
                            const isPrimary = Boolean(item.metadata?.versionPrimary);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActiveIndex(idx)}
                                    className="relative h-14 w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition"
                                    style={{
                                        borderColor: isCurrent ? theme.node.activeStroke : theme.node.stroke,
                                        background: theme.node.fill,
                                        opacity: isCurrent ? 1 : 0.65,
                                    }}
                                >
                                    {item.type === CanvasNodeType.Image && src ? (
                                        <img src={src} alt="" className="size-full object-cover" />
                                    ) : (
                                        <span className="grid size-full place-items-center text-xs text-muted-foreground">{item.metadata?.versionLabel || `#${idx + 1}`}</span>
                                    )}
                                    {isPrimary ? <span className="absolute right-1 top-1 size-2 rounded-full bg-green-500" /> : null}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ) : (
                <div className="thin-scrollbar flex max-h-[70vh] gap-3 overflow-x-auto pb-2">
                    {versions.map((node, idx) => {
                        const primary = Boolean(node.metadata?.versionPrimary);
                        const isFocused = idx === safeIndex;
                        const src = resolveMediaSrc(node);
                        return (
                            <article
                                key={node.id}
                                onClick={() => setActiveIndex(idx)}
                                className="flex w-[328px] shrink-0 flex-col overflow-hidden rounded-lg border transition-colors"
                                style={{
                                    borderColor: isFocused || primary ? theme.node.activeStroke : theme.node.stroke,
                                    background: theme.node.panel,
                                    boxShadow: isFocused ? `0 0 0 2px ${theme.toolbar.activeBg}` : undefined,
                                }}
                            >
                                <div className="flex h-11 items-center justify-between gap-2 border-b px-3" style={{ borderColor: theme.node.stroke }}>
                                    <div className="flex min-w-0 items-center gap-2">
                                        <span className="grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold" style={{ background: primary ? theme.toolbar.activeBg : theme.toolbar.itemHover, borderColor: primary ? theme.node.activeStroke : theme.node.stroke, color: primary ? theme.node.activeStroke : theme.node.text }}>{node.metadata?.versionLabel || "-"}</span>
                                        <span className="truncate text-xs font-medium" title={node.title} style={{ color: theme.node.text }}>{node.title}</span>
                                    </div>
                                    {primary ? <span className="inline-flex shrink-0 items-center gap-1 text-xs" style={{ color: theme.node.activeStroke }}><Check className="size-3" />{t("canvas.versionCompare.currentPrimary")}</span> : null}
                                </div>
                                {node.type === CanvasNodeType.Audio && src ? (
                                    <div className="flex h-52 w-full flex-col items-center justify-center gap-3 px-4" style={{ background: theme.node.fill }}>
                                        <button type="button" className="grid size-11 place-items-center rounded-full border transition hover:scale-105" style={{ background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.activeStroke }} title={t("canvas.versionCompare.focus")} onClick={() => onFocus(node.id)}>
                                            <Music2 className="size-5" aria-hidden />
                                        </button>
                                        <audio src={src} controls preload="metadata" className="w-full" />
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        className="block h-52 w-full cursor-pointer overflow-hidden"
                                        style={{ background: theme.node.fill }}
                                        title={t("canvas.versionCompare.lightbox")}
                                        onClick={() => {
                                            setActiveIndex(idx);
                                            setViewMode("lightbox");
                                        }}
                                    >
                                        {node.type === CanvasNodeType.Image && src ? <img src={src} alt={node.title || t("canvas.versionCompare.imageAlt")} className="size-full object-contain" /> : node.type === CanvasNodeType.Video && src ? <video src={src} muted controls preload="metadata" className="size-full object-contain" onClick={(event) => event.stopPropagation()} /> : <span className="grid size-full place-items-center px-4 text-center text-xs text-muted-foreground">{t("canvas.versionCompare.focus")}</span>}
                                    </button>
                                )}
                                <div className="space-y-2 p-3 text-xs">
                                    <Info label={t("canvas.versionCompare.model")} value={node.metadata?.model || "—"} />
                                    <Info label={t("canvas.versionCompare.size")} value={node.metadata?.size || "—"} />
                                    <div><div className="opacity-45">{t("canvas.versionCompare.prompt")}</div><div className="mt-1 line-clamp-5 whitespace-pre-wrap break-words leading-5" style={{ color: theme.node.text }}>{node.metadata?.composerContent || node.metadata?.prompt || "—"}</div></div>
                                    <div className="flex items-center gap-1.5">
                                        <Button className="flex-1" size="small" type={primary ? "default" : "primary"} disabled={primary} icon={<Star className="size-3.5" />} onClick={() => onSetPrimary(node.id)}>{primary ? t("canvas.versionCompare.currentPrimary") : t("canvas.versionCompare.setPrimary")}</Button>
                                        {onAdoptAndCollapse && versions.length > 1 ? (
                                            <Button className="flex-1" size="small" type="primary" icon={<CheckCheck className="size-3.5" />} onClick={(event) => { event.stopPropagation(); onAdoptAndCollapse(node.id); }}>{t("canvas.versionCompare.adoptAndCollapse")}</Button>
                                        ) : null}
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </Modal>
    );
}

function Info({ label, value }: { label: string; value: string }) {
    return <div className="flex min-w-0 items-center gap-3"><span className="w-10 shrink-0 opacity-60">{label}</span><span className="min-w-0 flex-1 truncate text-right font-medium" title={value}>{value}</span></div>;
}
