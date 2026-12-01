import { useTranslation } from "react-i18next";
import type { AgentGenerationReview } from "@/lib/canvas/agent-generation-review";

export function AgentGenerationSummary({ review }: { review: AgentGenerationReview }) {
    const { t } = useTranslation();
    const fields = { model: review.model, count: review.count, ...review.parameters, references: review.references.join(" · ") };
    return (
        <>
            <dl className="typ-caption grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-muted-foreground">
                {Object.entries(fields).filter(([, value]) => value !== "").map(([key, value]) => (
                    <div key={key} className="contents">
                        <dt>{t(`canvas.agentPermission.field.${key}`)}</dt>
                        <dd className="break-words text-foreground">{value === "true" || value === "false" ? t(`canvas.agentPermission.${value === "true" ? "enabled" : "disabled"}`) : value}</dd>
                    </div>
                ))}
            </dl>
            {review.prompt ? <details className="typ-caption text-muted-foreground">
                <summary className="cursor-pointer text-foreground">{t("canvas.agentPermission.prompt")}</summary>
                <p className="mt-1 whitespace-pre-wrap break-words">{review.prompt}</p>
            </details> : null}
            <p className="typ-caption text-muted-foreground">{review.cost ? t("canvas.agentPermission.estimatedCost", { cost: `${review.cost.currency} ${review.cost.amount.toLocaleString(undefined, { maximumFractionDigits: 6 })}` }) : t("canvas.agentPermission.costUnknown")}</p>
            {review.problem ? <p className="typ-caption break-words text-destructive">{review.problem}</p> : null}
        </>
    );
}
