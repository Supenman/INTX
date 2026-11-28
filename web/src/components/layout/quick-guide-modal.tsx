import { Button, Modal } from "antd";
import { Bot, Command, Layers, SlidersHorizontal } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

type QuickGuideModalProps = {
    open: boolean;
    onClose: () => void;
};

export function QuickGuideModal({ open, onClose }: QuickGuideModalProps) {
    const { t } = useTranslation();
    const navigate = useNavigate();

    const steps = [
        {
            icon: SlidersHorizontal,
            title: t("quickGuide.steps.modelsTitle"),
            description: t("quickGuide.steps.modelsDesc"),
            actionLabel: t("quickGuide.steps.modelsAction"),
            onAction: () => {
                onClose();
                navigate("/config?tab=models");
            },
        },
        {
            icon: Layers,
            title: t("quickGuide.steps.canvasTitle"),
            description: t("quickGuide.steps.canvasDesc"),
            actionLabel: t("quickGuide.steps.canvasAction"),
            onAction: () => {
                onClose();
                navigate("/canvas?mode=new");
            },
        },
        {
            icon: Bot,
            title: t("quickGuide.steps.agentTitle"),
            description: t("quickGuide.steps.agentDesc"),
        },
        {
            icon: Command,
            title: t("quickGuide.steps.shortcutsTitle"),
            description: t("quickGuide.steps.shortcutsDesc"),
        },
    ];

    return (
        <Modal
            title={t("quickGuide.title")}
            open={open}
            onCancel={onClose}
            footer={
                <Button type="primary" onClick={onClose}>
                    {t("quickGuide.gotIt")}
                </Button>
            }
            width={560}
            centered
            destroyOnHidden
        >
            <p className="typ-caption mb-4 text-muted-foreground">{t("quickGuide.subtitle")}</p>
            <div className="space-y-3">
                {steps.map((step, index) => {
                    const Icon = step.icon;
                    return (
                        <div
                            key={step.title}
                            className="flex items-start gap-3 rounded-xl border border-border/70 bg-[var(--surface-card)] p-3.5"
                        >
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                                <Icon aria-hidden className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-medium text-foreground">
                                        {index + 1}. {step.title}
                                    </h3>
                                    {step.actionLabel && step.onAction ? (
                                        <Button size="small" type="text" onClick={step.onAction}>
                                            {step.actionLabel}
                                        </Button>
                                    ) : null}
                                </div>
                                <p className="typ-caption mt-1 text-muted-foreground">{step.description}</p>
                            </div>
                        </div>
                    );
                })}
            </div>
        </Modal>
    );
}
