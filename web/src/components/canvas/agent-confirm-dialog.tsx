import type { ReactNode } from "react";
import { Modal } from "antd";
import { AlertTriangle, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AgentPlanVerdict } from "@/lib/canvas/agent-permissions";
import type { AgentGenerationReview } from "@/lib/canvas/agent-generation-review";
import { AgentGenerationSummary } from "./agent-generation-summary";

export function AgentConfirmDialog({ plan, open, generations, onCancel, onConfirm }: { plan: AgentPlanVerdict | null; open: boolean; generations: AgentGenerationReview[]; onCancel: () => void; onConfirm: () => void }) {
    const { t } = useTranslation();
    if (!plan) return null;

    const destroy = plan.pending.filter((verdict) => verdict.reason === "destructive");
    // request 模式下普通改动的 reason 是 any_change，不能只认 reversible，
    // 否则那种模式下弹出来的卡一行内容都没有。
    const others = plan.pending.filter((verdict) => verdict.reason !== "costs_money" && verdict.reason !== "destructive");

    const generating = generations.length > 0;
    return (
        <Modal destroyOnHidden title={t(generating ? "canvas.agentPermission.generationTitle" : "canvas.agentPermission.title")} open={open} onCancel={onCancel} centered width={520} okText={t(generating ? "canvas.agentPermission.confirmGeneration" : "canvas.agentPermission.confirmRun")} cancelText={t("canvas.agentPermission.cancel")} onOk={onConfirm} okButtonProps={{ danger: destroy.length > 0, disabled: generations.some((generation) => Boolean(generation.problem)) }}>
            <div className="max-h-[58vh] space-y-3 overflow-y-auto">
                {generating ? <p className="typ-caption text-muted-foreground">{t("canvas.agentPermission.spendWarning")}</p> : null}
                {generations.map((generation) => (
                    <div key={generation.nodeId} className="surface-card min-w-0 space-y-2 px-3 py-2.5">
                        <p className="typ-body-compact break-words font-medium text-foreground">{t(`canvas.agentPermission.kind.${generation.mode}`)} · {generation.title}</p>
                        <AgentGenerationSummary review={generation} />
                    </div>
                ))}

                <div className="space-y-2">
                    {destroy.length ? <Row icon={<Trash2 className="size-4" />} title={t("canvas.agentPermission.destroyTitle", { count: destroy.length })} detail={t("canvas.agentPermission.destroyDetail")} /> : null}
                    {others.length ? <Row icon={<AlertTriangle className="size-4" />} title={t("canvas.agentPermission.changeTitle", { count: others.length })} detail={t("canvas.agentPermission.changeDetail")} /> : null}
                </div>
            </div>
        </Modal>
    );
}

function Row({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
    return (
        <div className="surface-card flex items-start gap-3 px-3 py-2.5">
            <span className="mt-0.5 shrink-0 text-muted-foreground">{icon}</span>
            <div className="min-w-0">
                <p className="typ-body-compact text-foreground">{title}</p>
                <p className="typ-caption mt-0.5 text-muted-foreground">{detail}</p>
            </div>
        </div>
    );
}
