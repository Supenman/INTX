import { App, Button, Select } from "antd";
import { Crosshair, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { previewUrlFor } from "@/services/image-storage";
import { useAgentStore } from "@/stores/use-agent-store";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";
import { CanvasNodeType } from "@/types/canvas";

const IMAGE_RATIO_OPTIONS = ["auto", "1:1", "3:4", "4:3", "16:9", "9:16", "2:3", "3:2", "21:9"];
const VIDEO_RATIO_OPTIONS = ["auto", "16:9", "9:16", "1:1", "3:4", "4:3", "21:9"];
const COUNT_OPTIONS = [1, 2, 3, 4];

export function AgentGenerationCard({ requestId }: { requestId: string }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const context = useAgentStore((state) => state.canvasContext);
    const config = useConfigStore((state) => state.config);
    const card = context?.generationCards?.get(requestId);
    if (!card) return <p className="typ-caption text-muted-foreground">{t("canvas.agentPermission.card.expired")}</p>;

    const nodeId = card.status === "pending" ? card.review.nodeId : card.targetId;
    const node = nodeId ? context?.snapshot.nodes.find((item) => item.id === nodeId) : undefined;
    const progress = card.status === "running" && node?.metadata?.status === "loading" ? node.metadata.generationProgress : undefined;
    const percent = progress && progress.max > 0 ? Math.min(100, Math.max(0, Math.round(progress.percent))) : undefined;
    const title = card.status === "pending" ? card.review.title : card.title;
    const image = card.status === "success" && card.preview ? previewUrlFor(card.preview.storageKey) || card.preview.url : undefined;

    const renderPendingBody = () => {
        if (card.status !== "pending") return null;
        const { review } = card;
        const modelOptions = selectableModelsByCapability(config, review.mode).map((value) => ({
            value,
            label: modelOptionLabel(config, value),
        }));
        const currentModelValue = node?.metadata?.model || (
            review.mode === "video"
                ? config.videoModel
                : review.mode === "audio"
                  ? config.audioModel
                  : review.mode === "text"
                    ? config.textModel
                    : config.imageModel
        ) || config.model;
        const ratioOptions = (review.mode === "video" ? VIDEO_RATIO_OPTIONS : IMAGE_RATIO_OPTIONS).map((value) => ({
            value,
            label: value === "auto" ? t("settingsPanels.common.auto") : value,
        }));
        const rawSize = typeof review.parameters.size === "string" && review.parameters.size ? review.parameters.size : "auto";
        const ratioValue = ratioOptions.some((o) => o.value === rawSize) ? rawSize : undefined;

        const referenceCandidates = (context?.snapshot.nodes || []).filter(
            (n) => n.id !== review.nodeId && n.type !== CanvasNodeType.Group && Boolean(n.metadata?.content || n.metadata?.prompt),
        );
        const connectedRefIds = (context?.snapshot.connections || [])
            .filter((c) => c.toNodeId === review.nodeId)
            .map((c) => c.fromNodeId);

        const extraParams = Object.entries(review.parameters).filter(([k, v]) => k !== "size" && v !== "");

        return (
            <>
                <div className="space-y-1.5">
                    <div className="space-y-1">
                        <span className="typ-caption text-muted-foreground">{t("canvas.agentPermission.field.model")}</span>
                        {modelOptions.length > 0 ? (
                            <Select
                                size="small"
                                className="w-full"
                                showSearch
                                optionFilterProp="label"
                                value={modelOptions.some((o) => o.value === currentModelValue) ? currentModelValue : undefined}
                                placeholder={review.model}
                                options={modelOptions}
                                onChange={(value) => context?.updateGenerationCard?.(requestId, { model: value })}
                            />
                        ) : (
                            <p className="typ-caption truncate text-foreground">{review.model}</p>
                        )}
                    </div>

                    {review.mode === "image" || review.mode === "video" || review.mode === "text" ? (
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
                            {review.mode === "image" || review.mode === "video" ? (
                                <div className="space-y-1">
                                    <span className="typ-caption text-muted-foreground">{t("canvas.agentPermission.field.size")}</span>
                                    <Select
                                        size="small"
                                        className="w-full"
                                        value={ratioValue}
                                        placeholder={rawSize}
                                        options={ratioOptions}
                                        onChange={(value) => context?.updateGenerationCard?.(requestId, { size: value })}
                                    />
                                </div>
                            ) : null}
                            {review.mode === "image" || review.mode === "text" ? (
                                <div className="w-20 space-y-1">
                                    <span className="typ-caption text-muted-foreground">{t("canvas.agentPermission.field.count")}</span>
                                    <Select
                                        size="small"
                                        className="w-full"
                                        value={review.count}
                                        options={COUNT_OPTIONS.map((n) => ({ value: n, label: `${n}` }))}
                                        onChange={(value) => context?.updateGenerationCard?.(requestId, { count: value })}
                                    />
                                </div>
                            ) : null}
                        </div>
                    ) : null}

                    {referenceCandidates.length > 0 ? (
                        <div className="space-y-1">
                            <span className="typ-caption text-muted-foreground">{t("canvas.agentPermission.field.references")}</span>
                            <Select
                                size="small"
                                mode="multiple"
                                allowClear
                                maxTagCount="responsive"
                                className="w-full"
                                placeholder={t("canvas.references.add")}
                                value={connectedRefIds}
                                options={referenceCandidates.map((n) => ({ value: n.id, label: n.title || n.id }))}
                                onChange={(value) => context?.updateGenerationCard?.(requestId, { referenceNodeIds: value })}
                            />
                        </div>
                    ) : null}
                </div>

                {extraParams.length > 0 ? (
                    <dl className="typ-caption grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-muted-foreground">
                        {extraParams.map(([key, value]) => (
                            <div key={key} className="contents">
                                <dt>{t(`canvas.agentPermission.field.${key}`)}</dt>
                                <dd className="break-words text-foreground">
                                    {value === "true" || value === "false" ? t(`canvas.agentPermission.${value === "true" ? "enabled" : "disabled"}`) : value}
                                </dd>
                            </div>
                        ))}
                    </dl>
                ) : null}

                {review.prompt ? (
                    <details className="typ-caption text-muted-foreground">
                        <summary className="cursor-pointer text-foreground">{t("canvas.agentPermission.prompt")}</summary>
                        <p className="mt-1 whitespace-pre-wrap break-words">{review.prompt}</p>
                    </details>
                ) : null}

                <p className="typ-caption text-muted-foreground">
                    {review.cost
                        ? t("canvas.agentPermission.estimatedCost", {
                              cost: `${review.cost.currency} ${review.cost.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}`,
                          })
                        : t("canvas.agentPermission.costUnknown")}
                </p>

                {review.problem ? <p className="typ-caption break-words text-destructive">{review.problem}</p> : null}

                <div className="flex flex-wrap justify-end gap-1.5">
                    <Button size="small" type="text" icon={<RefreshCw size={13} />} onClick={() => context?.refreshGenerationCard?.(requestId)}>
                        {t("canvas.agentPermission.card.refresh")}
                    </Button>
                    <Button size="small" onClick={() => context?.cancelGenerationCard?.(requestId)}>
                        {t("canvas.agentPermission.cancel")}
                    </Button>
                    <Button
                        size="small"
                        type="primary"
                        disabled={Boolean(review.problem)}
                        onClick={() => {
                            if (!context?.confirmGenerationCard?.(requestId, card.revision)) message.warning(t("canvas.agentPermission.card.changed"));
                        }}
                    >
                        {t("canvas.agentPermission.confirmGeneration")}
                    </Button>
                </div>
            </>
        );
    };

    return (
        <section className="surface-card w-full min-w-0 max-w-full space-y-2 px-3 py-2.5">
            <header className="flex items-center justify-between gap-2">
                <p className="typ-body-compact min-w-0 truncate font-medium text-foreground" title={title}>
                    {card.status === "pending" ? `${t(`canvas.agentPermission.kind.${card.review.mode}`)} · ` : ""}{title}
                </p>
                {node ? (
                    <Button size="small" type="text" className="shrink-0" icon={<Crosshair size={14} />} onClick={() => context?.focusNode?.(node.id)}>
                        {t("canvas.generationHistory.locate")}
                    </Button>
                ) : null}
            </header>
            {card.status === "pending" ? (
                renderPendingBody()
            ) : (
                <>
                    <p role="status" className="typ-caption flex flex-wrap items-center gap-1.5 break-words text-muted-foreground">
                        {card.status === "running" ? <Loader2 size={14} className="motion-safe:animate-spin" /> : null}
                        {t(`canvas.agentPermission.card.${card.status === "success" && card.partial ? "partial" : card.status}`)}
                        {percent !== undefined ? <span className="tabular-nums">{percent}%</span> : null}
                        {progress?.nodeTitle ? <span className="min-w-0 break-words">{progress.nodeTitle}</span> : null}
                    </p>
                    {card.status === "error" ? (
                        <>
                            {card.error ? <p className="typ-caption break-words text-destructive">{card.error}</p> : null}
                            <Link className="typ-caption underline" to="/tasks">{t("navigation.tasks")}</Link>
                        </>
                    ) : null}
                    {image ? <img src={image} alt={title} loading="lazy" className="max-h-40 w-full rounded-lg object-contain" /> : null}
                </>
            )}
        </section>
    );
}
