import { App, Button } from "antd";
import { Crosshair, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { AgentGenerationSummary } from "@/components/canvas/agent-generation-summary";
import { previewUrlFor } from "@/services/image-storage";
import { useAgentStore } from "@/stores/use-agent-store";

export function AgentGenerationCard({ requestId }: { requestId: string }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const context = useAgentStore((state) => state.canvasContext);
    const card = context?.generationCards?.get(requestId);
    if (!card) return <p className="typ-caption text-muted-foreground">{t("canvas.agentPermission.card.expired")}</p>;

    const nodeId = card.status === "pending" ? card.review.nodeId : card.targetId;
    const node = nodeId ? context?.snapshot.nodes.find((item) => item.id === nodeId) : undefined;
    const progress = card.status === "running" && node?.metadata?.status === "loading" ? node.metadata.generationProgress : undefined;
    const percent = progress && progress.max > 0 ? Math.min(100, Math.max(0, Math.round(progress.percent))) : undefined;
    const title = card.status === "pending" ? card.review.title : card.title;
    const image = card.status === "success" && card.preview ? previewUrlFor(card.preview.storageKey) || card.preview.url : undefined;

    return (
        <section className="surface-card w-full min-w-0 max-w-full space-y-2 px-3 py-2.5">
            <header className="flex items-center justify-between gap-2">
                <p className="typ-body-compact min-w-0 truncate font-medium text-foreground" title={title}>
                    {card.status === "pending" ? `${t(`canvas.agentPermission.kind.${card.review.mode}`)} · ` : ""}{title}
                </p>
                {node ? <Button size="small" type="text" className="shrink-0" icon={<Crosshair size={14} />} onClick={() => context?.focusNode?.(node.id)}>
                    {t("canvas.generationHistory.locate")}
                </Button> : null}
            </header>
            {card.status === "pending" ? (
                <>
                    <AgentGenerationSummary review={card.review} />
                    <p className="typ-caption text-muted-foreground">{t("canvas.agentPermission.card.reviewHint")}</p>
                    <div className="flex flex-wrap justify-end gap-1.5">
                        <Button size="small" type="text" icon={<RefreshCw size={13} />} onClick={() => context?.refreshGenerationCard?.(requestId)}>{t("canvas.agentPermission.card.refresh")}</Button>
                        <Button size="small" onClick={() => context?.cancelGenerationCard?.(requestId)}>{t("canvas.agentPermission.cancel")}</Button>
                        <Button size="small" type="primary" disabled={Boolean(card.review.problem)} onClick={() => {
                            if (!context?.confirmGenerationCard?.(requestId, card.revision)) message.warning(t("canvas.agentPermission.card.changed"));
                        }}>{t("canvas.agentPermission.confirmGeneration")}</Button>
                    </div>
                </>
            ) : (
                <>
                    <p role="status" className="typ-caption flex flex-wrap items-center gap-1.5 break-words text-muted-foreground">
                        {card.status === "running" ? <Loader2 size={14} className="motion-safe:animate-spin" /> : null}
                        {t(`canvas.agentPermission.card.${card.status === "success" && card.partial ? "partial" : card.status}`)}
                        {percent !== undefined ? <span className="tabular-nums">{percent}%</span> : null}
                        {progress?.nodeTitle ? <span className="min-w-0 break-words">{progress.nodeTitle}</span> : null}
                    </p>
                    {card.status === "error" ? <>
                        {card.error ? <p className="typ-caption break-words text-destructive">{card.error}</p> : null}
                        <Link className="typ-caption underline" to="/tasks">{t("navigation.tasks")}</Link>
                    </> : null}
                    {image ? <img src={image} alt={title} loading="lazy" className="max-h-40 w-full rounded-lg object-contain" /> : null}
                </>
            )}
        </section>
    );
}
