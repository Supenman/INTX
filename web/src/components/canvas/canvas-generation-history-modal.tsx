import { App, Button, Input, Modal } from "antd";
import { Archive, Copy, Crosshair, Eye, History, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/layout/empty-state";
import { previewUrlFor } from "@/services/image-storage";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

type Props = {
    nodes: CanvasNodeData[];
    onClose: () => void;
    onLocate: (node: CanvasNodeData) => void;
    onPreview: (node: CanvasNodeData, imageId?: string) => void;
    onInsert: (node: CanvasNodeData, imageId?: string) => void;
    onArchive: (node: CanvasNodeData, imageId?: string) => void;
};

type KindFilter = "all" | CanvasNodeType.Image | CanvasNodeType.Video | CanvasNodeType.Text | CanvasNodeType.Audio;

export function CanvasGenerationHistoryModal({ nodes, onClose, onLocate, onPreview, onInsert, onArchive }: Props) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const [kindFilter, setKindFilter] = useState<KindFilter>("all");
    const [keyword, setKeyword] = useState("");

    const allHistory = useMemo(
        () =>
            nodes
                .filter(({ metadata }) => metadata && (metadata.inputPrompt !== undefined || metadata.retrySourceId || metadata.generationType || metadata.videoTaskId))
                .reverse(),
        [nodes],
    );

    const filtered = useMemo(() => {
        const q = keyword.trim().toLowerCase();
        return allHistory.filter((node) => {
            if (kindFilter !== "all" && node.type !== kindFilter) return false;
            if (!q) return true;
            return `${node.title} ${node.metadata?.prompt || ""} ${node.metadata?.model || ""}`.toLowerCase().includes(q);
        });
    }, [allHistory, keyword, kindFilter]);

    const filterTabs: Array<{ value: KindFilter; label: string }> = [
        { value: "all", label: t("common.all") },
        { value: CanvasNodeType.Image, label: t("assets.kinds.image") },
        { value: CanvasNodeType.Video, label: t("assets.kinds.video") },
        { value: CanvasNodeType.Text, label: t("assets.kinds.text") },
        { value: CanvasNodeType.Audio, label: t("config.channelEditor.capabilities.audio") },
    ];

    const copyPrompt = async (prompt: string) => {
        if (!prompt.trim()) return;
        try {
            await navigator.clipboard.writeText(prompt);
            message.success(t("agent.message.copied"));
        } catch {
            // Clipboard unavailable
        }
    };

    return (
        <Modal
            open
            onCancel={onClose}
            footer={null}
            width={840}
            centered
            destroyOnHidden
            styles={{
                container: { padding: 0, overflow: "hidden", borderRadius: "var(--r-xl)" },
                body: { padding: 0 },
            }}
        >
            <div className="flex h-[560px] flex-col bg-[var(--surface-card)] text-foreground">
                {/* Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5 pr-12">
                    <div>
                        <div className="text-sm font-semibold text-foreground">{t("canvas.generationHistory.title")}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{t("canvas.generationHistory.description")}</div>
                    </div>
                    <Input
                        className="w-56"
                        size="small"
                        allowClear
                        prefix={<Search className="size-3.5 text-muted-foreground" />}
                        placeholder={t("canvas.sidePanel.searchAssets")}
                        value={keyword}
                        onChange={(event) => setKeyword(event.target.value)}
                    />
                </div>

                {/* Filter bar */}
                <div className="flex items-center gap-1.5 border-b border-border/50 px-5 py-2.5">
                    {filterTabs.map((tab) => {
                        const active = kindFilter === tab.value;
                        return (
                            <button
                                key={tab.value}
                                type="button"
                                onClick={() => setKindFilter(tab.value)}
                                className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                                    active ? "bg-[var(--surface-card-hover)] text-foreground" : "text-muted-foreground hover:bg-[var(--surface-sunken)] hover:text-foreground"
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                    <span className="ml-auto text-xs text-muted-foreground">{filtered.length}</span>
                </div>

                {/* History Feed */}
                <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto p-5">
                    {!filtered.length ? (
                        <div className="flex h-full items-center justify-center">
                            <EmptyState icon={History} title={t("canvas.generationHistory.empty")} description={t("canvas.generationHistory.emptyHint")} />
                        </div>
                    ) : (
                        <div className="space-y-3">
                            {filtered.map((node) => {
                                const images = node.type === CanvasNodeType.Image ? node.metadata?.images?.filter((image) => image.status === "success" && image.content) ?? [] : [];
                                const results = images.length
                                    ? images.map((image) => ({ id: image.id, src: previewUrlFor(image.storageKey) || image.content, outputNodeId: image.outputNodeId }))
                                    : node.metadata?.content && node.metadata.status !== "loading"
                                      ? [{ id: undefined, src: previewUrlFor(node.metadata.storageKey) || node.metadata.content, outputNodeId: undefined }]
                                      : [];
                                const media = node.type === CanvasNodeType.Image || node.type === CanvasNodeType.Video;
                                const status = node.metadata?.status === "success" ? "succeeded" : node.metadata?.status === "loading" ? "running" : "failed";
                                const promptText = node.metadata?.prompt || node.title;
                                return (
                                    <section key={node.id} className="space-y-2.5 rounded-xl border border-border/60 bg-[var(--surface-sunken)] p-3.5">
                                        <div className="flex flex-wrap items-center gap-2 text-xs">
                                            <span className="rounded-md bg-[var(--surface-card)] px-2 py-0.5 font-medium text-foreground">
                                                {t(`canvas.nodeTypes.${node.type}`, { defaultValue: node.type })}
                                            </span>
                                            {node.metadata?.status && node.metadata.status !== "idle" ? (
                                                <span className={status === "succeeded" ? "text-[var(--status-success)]" : status === "running" ? "text-[var(--status-warning)]" : "text-destructive"}>
                                                    • {t(`tasks.status.${status}`)}
                                                </span>
                                            ) : null}
                                            <span className="min-w-0 flex-1 truncate text-muted-foreground">{node.metadata?.model}</span>
                                            {promptText ? (
                                                <Button size="small" type="text" icon={<Copy className="size-3.5" />} onClick={() => void copyPrompt(promptText)} />
                                            ) : null}
                                            <Button size="small" type="text" icon={<Crosshair className="size-3.5" />} onClick={() => onLocate(node)}>
                                                {t("canvas.generationHistory.locate")}
                                            </Button>
                                        </div>
                                        <p className="line-clamp-2 text-xs leading-relaxed text-foreground/90">{promptText}</p>
                                        {node.metadata?.errorDetails ? <p className="line-clamp-2 text-xs text-destructive">{node.metadata.errorDetails}</p> : null}
                                        {media && results.length > 0 ? (
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                {results.map(({ id, src, outputNodeId }) => (
                                                    <div key={id ?? node.id} className="flex items-center gap-2.5 rounded-lg border border-border/50 bg-[var(--surface-card)] p-2 transition hover:bg-[var(--surface-card-hover)]">
                                                        {node.type === CanvasNodeType.Image ? (
                                                            <img src={src} alt="" className="size-12 shrink-0 rounded-md object-cover" />
                                                        ) : (
                                                            <video src={src} preload="metadata" muted className="size-12 shrink-0 rounded-md object-cover" />
                                                        )}
                                                        <div className="flex flex-wrap gap-1">
                                                            {outputNodeId ? <span className="w-full px-1 text-[length:var(--fs-label)] text-muted-foreground">{t("canvas.generationHistory.outputNode", { id: outputNodeId })}</span> : null}
                                                            <Button size="small" type="text" icon={<Eye className="size-3.5" />} onClick={() => onPreview(node, id)}>
                                                                {t("common.view")}
                                                            </Button>
                                                            <Button size="small" type="text" icon={<Plus className="size-3.5" />} onClick={() => onInsert(node, id)}>
                                                                {t("canvas.generationHistory.insert")}
                                                            </Button>
                                                            <Button size="small" type="text" icon={<Archive className="size-3.5" />} onClick={() => onArchive(node, id)}>
                                                                {t("canvas.nodeToolbar.saveAsset")}
                                                            </Button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                    </section>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </Modal>
    );
}
