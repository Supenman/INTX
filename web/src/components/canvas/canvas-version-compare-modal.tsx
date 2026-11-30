import { useEffect, useMemo, useState } from "react";
import { Button, Modal, Segmented } from "antd";
import { Check, CheckCheck, ChevronLeft, ChevronRight, Columns2, ExternalLink, Maximize2, Music2, Star, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getNodeVersionsInfo } from "@/domain/node/node-versions";
import { canvasThemes } from "@/lib/canvas-theme";
import { restoreCanvasFocus } from "@/lib/canvas/canvas-node-focus";
import { previewUrlFor } from "@/services/image-storage";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeVersion } from "@/types/canvas";

type CompareViewMode = "grid" | "lightbox";

function resolveMediaSrc(node: CanvasNodeData) {
    const content = node.metadata?.content || node.metadata?.images?.find((image) => image.content)?.content;
    return node.metadata?.storageKey ? previewUrlFor(node.metadata.storageKey) || content : content;
}

function resolveVersionSrc(version: CanvasNodeVersion) {
    const content = version.content || version.images?.find((image) => image.content)?.content;
    return version.storageKey ? previewUrlFor(version.storageKey) || content : content;
}

function formatVersionParams(version: CanvasNodeVersion): Array<{ key: string; value: string }> {
    const items: Array<{ key: string; value: string }> = [];
    if (version.seed !== undefined) items.push({ key: "seed", value: String(version.seed) });
    if (version.workflowParams) {
        for (const [k, v] of Object.entries(version.workflowParams)) {
            items.push({ key: k, value: String(v) });
        }
    }
    return items;
}

export function CanvasVersionCompareModal({
    open,
    versions,
    versionNode,
    onClose,
    onSetPrimary,
    onAdoptAndCollapse,
    onFocus,
    onSelectNodeVersion,
    onDeleteNodeVersion,
    onKeepOnlyNodeVersion,
    onExtractNodeVersion,
}: {
    open: boolean;
    versions: CanvasNodeData[];
    /** 节点内多版本栈模式：传入目标节点即可在单节点内进行并排对比、切换、删废稿与拆出。 */
    versionNode?: CanvasNodeData;
    onClose: () => void;
    onSetPrimary: (nodeId: string) => void;
    onAdoptAndCollapse?: (nodeId: string) => void;
    onFocus: (nodeId: string) => void;
    onSelectNodeVersion?: (nodeId: string, versionId: string) => void;
    onDeleteNodeVersion?: (nodeId: string, versionId: string) => void;
    onKeepOnlyNodeVersion?: (nodeId: string, versionId: string) => void;
    onExtractNodeVersion?: (nodeId: string, versionId: string) => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [viewMode, setViewMode] = useState<CompareViewMode>("grid");
    const [activeIndex, setActiveIndex] = useState(0);

    const inlineInfo = useMemo(() => getNodeVersionsInfo(versionNode), [versionNode]);
    const isInlineMode = Boolean(versionNode && inlineInfo.count > 0);
    const totalCount = isInlineMode ? inlineInfo.count : versions.length;

    useEffect(() => {
        if (!open) return;
        if (isInlineMode) {
            setActiveIndex(inlineInfo.activeIndex >= 0 ? inlineInfo.activeIndex : 0);
            return;
        }
        const primaryIdx = versions.findIndex((item) => Boolean(item.metadata?.versionPrimary));
        setActiveIndex(primaryIdx >= 0 ? primaryIdx : 0);
    }, [inlineInfo.activeIndex, isInlineMode, open, versions]);

    useEffect(() => {
        if (!open || totalCount === 0) return;
        const handleKey = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                setActiveIndex((idx) => (idx - 1 + totalCount) % totalCount);
            } else if (event.key === "ArrowRight") {
                event.preventDefault();
                setActiveIndex((idx) => (idx + 1) % totalCount);
            } else if (event.key === "Enter" && !event.shiftKey && !event.metaKey && !event.ctrlKey) {
                if (isInlineMode && versionNode && onSelectNodeVersion) {
                    const target = inlineInfo.versions[activeIndex];
                    if (target && target.id !== inlineInfo.activeVersion?.id) {
                        event.preventDefault();
                        onSelectNodeVersion(versionNode.id, target.id);
                    }
                } else {
                    const target = versions[activeIndex];
                    if (target && !target.metadata?.versionPrimary) {
                        event.preventDefault();
                        onSetPrimary(target.id);
                    }
                }
            }
        };
        window.addEventListener("keydown", handleKey);
        return () => window.removeEventListener("keydown", handleKey);
    }, [activeIndex, inlineInfo.activeVersion?.id, inlineInfo.versions, isInlineMode, onSelectNodeVersion, onSetPrimary, open, totalCount, versionNode, versions]);

    const safeIndex = totalCount ? Math.min(activeIndex, totalCount - 1) : 0;
    const activeNode = !isInlineMode ? versions[safeIndex] : undefined;
    const activeInlineVersion = isInlineMode ? inlineInfo.versions[safeIndex] : undefined;
    const width = viewMode === "lightbox" ? 960 : Math.min(1180, Math.max(560, 112 + totalCount * 340));

    const renderInlineMedia = (nodeType: CanvasNodeData["type"], version: CanvasNodeVersion, large = false) => {
        const src = resolveVersionSrc(version);
        if (nodeType === CanvasNodeType.Image && src) {
            return <img src={src} alt={version.label} className={large ? "max-h-full max-w-full object-contain" : "size-full object-contain"} />;
        }
        if (nodeType === CanvasNodeType.Video && src) {
            return <video src={src} muted={!large} controls preload="metadata" className={large ? "max-h-full max-w-full object-contain" : "size-full object-contain"} onClick={(event) => event.stopPropagation()} />;
        }
        if (nodeType === CanvasNodeType.Audio && src) {
            return (
                <div className="flex flex-col items-center gap-2 px-4">
                    <Music2 className="size-8 opacity-70" />
                    <audio src={src} controls preload="metadata" className={large ? "w-80" : "w-full"} onClick={(event) => event.stopPropagation()} />
                </div>
            );
        }
        if (nodeType === CanvasNodeType.Text) {
            return (
                <div className={`thin-scrollbar overflow-y-auto whitespace-pre-wrap break-words text-left text-xs leading-relaxed ${large ? "max-h-full w-full p-5" : "size-full p-3"}`} style={{ color: theme.node.text }}>
                    {version.content || "—"}
                </div>
            );
        }
        return <span className="grid size-full place-items-center px-4 text-center text-xs text-muted-foreground">{version.label}</span>;
    };

    return (
        <Modal
            title={
                <div className="flex flex-wrap items-center justify-between gap-3 pr-8">
                    <div className="flex items-center gap-2">
                        <span>{t("canvas.versionCompare.title")}</span>
                        {totalCount > 0 ? (
                            <span className="text-xs font-normal text-muted-foreground">
                                {safeIndex + 1} / {totalCount} · ← / → · Enter
                            </span>
                        ) : null}
                    </div>
                    {totalCount > 1 ? (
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
            {totalCount === 0 ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-12 text-center text-sm text-muted-foreground">
                    {t("canvas.versionCompare.empty")}
                </div>
            ) : isInlineMode && versionNode ? (
                viewMode === "lightbox" && activeInlineVersion ? (
                    <div className="space-y-3">
                        <div className="relative flex h-[54vh] items-center justify-center overflow-hidden rounded-xl border" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                            {renderInlineMedia(versionNode.type, activeInlineVersion, true)}
                            {totalCount > 1 ? (
                                <>
                                    <button
                                        type="button"
                                        aria-label="Previous version"
                                        className="absolute left-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border shadow-sm transition hover:scale-105"
                                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                        onClick={() => setActiveIndex((idx) => (idx - 1 + totalCount) % totalCount)}
                                    >
                                        <ChevronLeft className="size-4" />
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Next version"
                                        className="absolute right-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border shadow-sm transition hover:scale-105"
                                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                        onClick={() => setActiveIndex((idx) => (idx + 1) % totalCount)}
                                    >
                                        <ChevronRight className="size-4" />
                                    </button>
                                </>
                            ) : null}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="rounded-full border px-2 py-0.5 font-semibold" style={{ borderColor: activeInlineVersion.id === inlineInfo.activeVersion?.id ? theme.node.activeStroke : theme.node.stroke, color: activeInlineVersion.id === inlineInfo.activeVersion?.id ? theme.node.activeStroke : theme.node.text }}>
                                    {activeInlineVersion.label}
                                </span>
                                <span className="text-muted-foreground">{activeInlineVersion.model || "—"}</span>
                                {activeInlineVersion.size ? <span className="text-muted-foreground">· {activeInlineVersion.size}</span> : null}
                                {activeInlineVersion.seed !== undefined ? <span className="text-muted-foreground">· seed {activeInlineVersion.seed}</span> : null}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                                {onExtractNodeVersion ? (
                                    <Button size="small" icon={<ExternalLink className="size-3.5" />} onClick={() => onExtractNodeVersion(versionNode.id, activeInlineVersion.id)}>
                                        {t("canvas.versionCompare.extractNode")}
                                    </Button>
                                ) : null}
                                {onSelectNodeVersion ? (
                                    <Button
                                        size="small"
                                        type={activeInlineVersion.id === inlineInfo.activeVersion?.id ? "default" : "primary"}
                                        disabled={activeInlineVersion.id === inlineInfo.activeVersion?.id}
                                        icon={<Star className="size-3.5" />}
                                        onClick={() => onSelectNodeVersion(versionNode.id, activeInlineVersion.id)}
                                    >
                                        {activeInlineVersion.id === inlineInfo.activeVersion?.id ? t("canvas.versionCompare.currentPrimary") : t("canvas.versionCompare.setPrimary")}
                                    </Button>
                                ) : null}
                                {onKeepOnlyNodeVersion && totalCount > 1 ? (
                                    <Button size="small" type="primary" icon={<CheckCheck className="size-3.5" />} onClick={() => onKeepOnlyNodeVersion(versionNode.id, activeInlineVersion.id)}>
                                        {t("canvas.versionCompare.keepOnlyCurrent")}
                                    </Button>
                                ) : null}
                            </div>
                        </div>
                        <div className="thin-scrollbar flex gap-2 overflow-x-auto pb-1">
                            {inlineInfo.versions.map((item, idx) => {
                                const src = resolveVersionSrc(item);
                                const isCurrent = idx === safeIndex;
                                const isPrimary = item.id === inlineInfo.activeVersion?.id;
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setActiveIndex(idx)}
                                        className="relative h-16 w-24 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition"
                                        style={{ borderColor: isCurrent ? theme.node.activeStroke : theme.node.stroke, background: theme.node.fill, opacity: isCurrent ? 1 : 0.72 }}
                                    >
                                        {versionNode.type === CanvasNodeType.Image && src ? (
                                            <img src={src} alt={item.label} className="size-full object-cover" />
                                        ) : (
                                            <span className="grid size-full place-items-center text-xs text-muted-foreground">{item.label}</span>
                                        )}
                                        <span className="absolute left-1 top-1 rounded px-1 text-[length:var(--fs-label)] font-semibold" style={{ background: isPrimary ? theme.toolbar.activeBg : theme.toolbar.panel, color: isPrimary ? theme.node.activeStroke : theme.node.text }}>
                                            {item.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <div className="space-y-3">
                        <div className="thin-scrollbar flex gap-4 overflow-x-auto pb-2">
                            {inlineInfo.versions.map((item, idx) => {
                                const isPrimary = item.id === inlineInfo.activeVersion?.id;
                                const paramTags = formatVersionParams(item);
                                return (
                                    <article
                                        key={item.id}
                                        className="flex w-[320px] shrink-0 flex-col gap-3 rounded-xl border p-3"
                                        style={{ background: theme.node.panel, borderColor: isPrimary ? theme.node.activeStroke : theme.node.stroke }}
                                    >
                                        <header className="flex items-center justify-between gap-2">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <span
                                                    className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full border px-1.5 text-xs font-semibold"
                                                    style={{
                                                        background: isPrimary ? theme.toolbar.activeBg : theme.toolbar.itemHover,
                                                        borderColor: isPrimary ? theme.node.activeStroke : theme.node.stroke,
                                                        color: isPrimary ? theme.node.activeStroke : theme.node.text,
                                                    }}
                                                >
                                                    {item.label}
                                                </span>
                                                <span className="truncate text-xs text-muted-foreground">{item.model || "—"}</span>
                                            </div>
                                            {isPrimary ? (
                                                <span className="inline-flex shrink-0 items-center gap-1 text-xs" style={{ color: theme.node.activeStroke }}>
                                                    <Check className="size-3" />
                                                    {t("canvas.versionCompare.currentPrimary")}
                                                </span>
                                            ) : null}
                                        </header>

                                        <div
                                            role="button"
                                            tabIndex={0}
                                            title={t("canvas.versionCompare.lightbox")}
                                            onClick={() => {
                                                setActiveIndex(idx);
                                                setViewMode("lightbox");
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key === "Enter" || event.key === " ") {
                                                    event.preventDefault();
                                                    setActiveIndex(idx);
                                                    setViewMode("lightbox");
                                                }
                                            }}
                                            className="flex h-48 w-full cursor-pointer items-center justify-center overflow-hidden rounded-lg border"
                                            style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                                        >
                                            {renderInlineMedia(versionNode.type, item)}
                                        </div>

                                        <div className="space-y-2 text-xs">
                                            <Info label={t("canvas.versionCompare.size")} value={item.size || (item.naturalWidth && item.naturalHeight ? `${item.naturalWidth}×${item.naturalHeight}` : "—")} />
                                            {paramTags.length > 0 ? (
                                                <div className="flex flex-wrap gap-1">
                                                    {paramTags.map((tag) => (
                                                        <span
                                                            key={tag.key}
                                                            className="rounded-md border px-1.5 py-0.5 text-[length:var(--fs-label)]"
                                                            style={{ borderColor: theme.node.stroke, background: theme.node.fill, color: theme.node.text }}
                                                        >
                                                            {tag.key}: {tag.value}
                                                        </span>
                                                    ))}
                                                </div>
                                            ) : null}
                                            <div>
                                                <div className="opacity-45">{t("canvas.versionCompare.prompt")}</div>
                                                <div className="mt-1 line-clamp-4 whitespace-pre-wrap break-words leading-5" style={{ color: theme.node.text }}>
                                                    {item.inputPrompt || item.prompt || "—"}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="mt-auto flex flex-wrap gap-1.5">
                                            {onSelectNodeVersion ? (
                                                <Button className="flex-1" size="small" type={isPrimary ? "default" : "primary"} disabled={isPrimary} icon={<Star className="size-3.5" />} onClick={() => onSelectNodeVersion(versionNode.id, item.id)}>
                                                    {isPrimary ? t("canvas.versionCompare.currentPrimary") : t("canvas.versionCompare.setPrimary")}
                                                </Button>
                                            ) : null}
                                            {onExtractNodeVersion ? (
                                                <Button size="small" icon={<ExternalLink className="size-3.5" />} title={t("canvas.versionCompare.extractNode")} onClick={() => onExtractNodeVersion(versionNode.id, item.id)}>
                                                    {t("canvas.versionCompare.extractShort")}
                                                </Button>
                                            ) : null}
                                            {onDeleteNodeVersion && totalCount > 1 ? (
                                                <Button size="small" danger icon={<Trash2 className="size-3.5" />} title={t("canvas.versionCompare.deleteVersion")} onClick={() => onDeleteNodeVersion(versionNode.id, item.id)} />
                                            ) : null}
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                        {onKeepOnlyNodeVersion && inlineInfo.activeVersion && totalCount > 1 ? (
                            <div className="flex justify-end border-t pt-2.5" style={{ borderColor: theme.node.stroke }}>
                                <Button size="small" icon={<CheckCheck className="size-3.5" />} onClick={() => onKeepOnlyNodeVersion(versionNode.id, inlineInfo.activeVersion!.id)}>
                                    {t("canvas.versionCompare.keepOnlyCurrent")}
                                </Button>
                            </div>
                        ) : null}
                    </div>
                )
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
                                    aria-label="Previous version"
                                    className="absolute left-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border shadow-sm transition hover:scale-105"
                                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                    onClick={() => setActiveIndex((idx) => (idx - 1 + versions.length) % versions.length)}
                                >
                                    <ChevronLeft className="size-4" />
                                </button>
                                <button
                                    type="button"
                                    aria-label="Next version"
                                    className="absolute right-3 top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full border shadow-sm transition hover:scale-105"
                                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                                    onClick={() => setActiveIndex((idx) => (idx + 1) % versions.length)}
                                >
                                    <ChevronRight className="size-4" />
                                </button>
                            </>
                        ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="rounded-full border px-2 py-0.5 font-semibold" style={{ borderColor: activeNode.metadata?.versionPrimary ? theme.node.activeStroke : theme.node.stroke, color: activeNode.metadata?.versionPrimary ? theme.node.activeStroke : theme.node.text }}>
                                {activeNode.metadata?.versionLabel || `#${safeIndex + 1}`}
                            </span>
                            <span className="truncate font-medium" style={{ color: theme.node.text }}>{activeNode.title}</span>
                            <span className="text-muted-foreground">· {activeNode.metadata?.model || "—"}</span>
                            {activeNode.metadata?.size ? <span className="text-muted-foreground">· {activeNode.metadata.size}</span> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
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
                    <div className="thin-scrollbar flex gap-2 overflow-x-auto pb-1">
                        {versions.map((item, idx) => {
                            const src = resolveMediaSrc(item);
                            const isCurrent = idx === safeIndex;
                            const isPrimary = Boolean(item.metadata?.versionPrimary);
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setActiveIndex(idx)}
                                    className="relative h-16 w-24 shrink-0 cursor-pointer overflow-hidden rounded-lg border transition"
                                    style={{
                                        borderColor: isCurrent ? theme.node.activeStroke : theme.node.stroke,
                                        background: theme.node.fill,
                                        opacity: isCurrent ? 1 : 0.72,
                                    }}
                                >
                                    {item.type === CanvasNodeType.Image && src ? (
                                        <img src={src} alt={item.title} className="size-full object-cover" />
                                    ) : (
                                        <span className="grid size-full place-items-center text-xs text-muted-foreground">{item.metadata?.versionLabel || `#${idx + 1}`}</span>
                                    )}
                                    <span className="absolute left-1 top-1 rounded px-1 text-[length:var(--fs-label)] font-semibold" style={{ background: isPrimary ? theme.toolbar.activeBg : theme.toolbar.panel, color: isPrimary ? theme.node.activeStroke : theme.node.text }}>
                                        {item.metadata?.versionLabel || `#${idx + 1}`}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ) : (
                <div className="thin-scrollbar flex gap-4 overflow-x-auto pb-2">
                    {versions.map((node, idx) => {
                        const primary = Boolean(node.metadata?.versionPrimary);
                        const src = resolveMediaSrc(node);
                        return (
                            <article
                                key={node.id}
                                className="flex w-[320px] shrink-0 flex-col gap-3 rounded-xl border p-3"
                                style={{
                                    background: theme.node.panel,
                                    borderColor: primary ? theme.node.activeStroke : theme.node.stroke,
                                }}
                            >
                                <header className="flex items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <span className="grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold" style={{ background: primary ? theme.toolbar.activeBg : theme.toolbar.itemHover, borderColor: primary ? theme.node.activeStroke : theme.node.stroke, color: primary ? theme.node.activeStroke : theme.node.text }}>{node.metadata?.versionLabel || "-"}</span>
                                        <span className="truncate text-sm font-medium" style={{ color: theme.node.text }}>{node.title}</span>
                                    </div>
                                    {primary ? <span className="inline-flex shrink-0 items-center gap-1 text-xs" style={{ color: theme.node.activeStroke }}><Check className="size-3" />{t("canvas.versionCompare.currentPrimary")}</span> : null}
                                </header>
                                {node.type === CanvasNodeType.Audio ? (
                                    <div className="flex h-48 w-full flex-col items-center justify-center gap-3 rounded-lg border px-4" style={{ background: theme.node.fill, borderColor: theme.node.stroke }}>
                                        <button type="button" className="grid size-11 place-items-center rounded-full border transition hover:scale-105" style={{ background: theme.node.panel, borderColor: theme.node.stroke, color: theme.node.activeStroke }} title={t("canvas.versionCompare.focus")} onClick={() => onFocus(node.id)}>
                                            <Music2 className="size-5" />
                                        </button>
                                        {src ? <audio src={src} controls preload="metadata" className="w-full" /> : <span className="text-xs text-muted-foreground">{t("canvas.versionCompare.focus")}</span>}
                                    </div>
                                ) : (
                                    <div
                                        role="button"
                                        tabIndex={0}
                                        className="h-48 w-full cursor-pointer overflow-hidden rounded-lg border"
                                        style={{ background: theme.node.fill, borderColor: theme.node.stroke }}
                                        title={t("canvas.versionCompare.lightbox")}
                                        onClick={() => {
                                            setActiveIndex(idx);
                                            setViewMode("lightbox");
                                        }}
                                        onKeyDown={(event) => {
                                            if (event.key === "Enter" || event.key === " ") {
                                                event.preventDefault();
                                                setActiveIndex(idx);
                                                setViewMode("lightbox");
                                            }
                                        }}
                                    >
                                        {node.type === CanvasNodeType.Image && src ? <img src={src} alt={node.title || t("canvas.versionCompare.imageAlt")} className="size-full object-contain" /> : node.type === CanvasNodeType.Video && src ? <video src={src} muted controls preload="metadata" className="size-full object-contain" onClick={(event) => event.stopPropagation()} /> : <span className="grid size-full place-items-center px-4 text-center text-xs text-muted-foreground">{t("canvas.versionCompare.focus")}</span>}
                                    </div>
                                )}
                                <div className="space-y-2 text-xs">
                                    <Info label={t("canvas.versionCompare.model")} value={node.metadata?.model || "—"} />
                                    <Info label={t("canvas.versionCompare.size")} value={node.metadata?.size || "—"} />
                                    <div><div className="opacity-45">{t("canvas.versionCompare.prompt")}</div><div className="mt-1 line-clamp-5 whitespace-pre-wrap break-words leading-5" style={{ color: theme.node.text }}>{node.metadata?.composerContent || node.metadata?.prompt || "—"}</div></div>
                                </div>
                                <div className="mt-auto flex flex-wrap gap-2">
                                    <Button className="flex-1" size="small" type={primary ? "default" : "primary"} disabled={primary} icon={<Star className="size-3.5" />} onClick={() => onSetPrimary(node.id)}>{primary ? t("canvas.versionCompare.currentPrimary") : t("canvas.versionCompare.setPrimary")}</Button>
                                    {onAdoptAndCollapse && versions.length > 1 ? (
                                        <Button className="flex-1" size="small" type="primary" icon={<CheckCheck className="size-3.5" />} onClick={(event) => { event.stopPropagation(); onAdoptAndCollapse(node.id); }}>{t("canvas.versionCompare.adoptAndCollapse")}</Button>
                                    ) : null}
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
    return <div className="flex items-center justify-between gap-2"><span className="opacity-45">{label}</span><span className="truncate font-medium">{value}</span></div>;
}
