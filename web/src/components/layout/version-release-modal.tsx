import type { CSSProperties, ReactNode } from "react";
import { Modal, Progress, Tag, Timeline, App as AntApp, Button } from "antd";
import type { TFunction } from "i18next";
import { Download, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useVersionCheck } from "@/hooks/use-version-check";
import { runtime } from "@/lib/runtime/capabilities";
import { supportsInAppUpdateManifest } from "@/lib/updater";
import { cn } from "@/lib/utils";

function getTagColor(type: string) {
    if (type === "新增" || type === "Added") return "green";
    if (type === "修复" || type === "Fixed") return "red";
    if (type === "调整" || type === "Changed") return "blue";
    if (type === "文档" || type === "Docs") return "purple";
    return "default";
}

function releaseTypeLabel(type: string, t: TFunction) {
    const key = ({ 新增: "added", 修复: "fixed", 调整: "changed", 优化: "optimized", 文档: "docs" } as Record<string, string>)[type];
    return key ? t(`version.types.${key}`) : type;
}

function renderInlineMarkdown(text: string): ReactNode {
    const parts = text.split(/(`[^`]+`)/g);
    if (parts.length === 1) return text;
    return parts.map((part, idx) =>
        part.startsWith("`") && part.endsWith("`") && part.length > 2 ? (
            <code key={idx} className="rounded bg-[var(--surface-sunken)] px-1 py-0.5 font-mono text-xs text-foreground">
                {part.slice(1, -1)}
            </code>
        ) : (
            part
        ),
    );
}

export type VersionTriggerContext = {
    openReleaseModal: () => void;
    currentVersion: string;
    hasNewVersion: boolean;
    updatable: boolean;
};

type VersionReleaseModalProps = {
    className?: string;
    style?: CSSProperties;
    renderTrigger?: (ctx: VersionTriggerContext) => ReactNode;
};

export function VersionReleaseModal({ className, style, renderTrigger }: VersionReleaseModalProps) {
    const { t } = useTranslation();
    const { message, modal } = AntApp.useApp();
    const {
        open,
        setOpen,
        openReleaseModal,
        currentVersion,
        latestVersion,
        releases,
        checking,
        hasNewVersion,
        checkLatestRelease,
        updatable,
        updatableVersion,
        updateError,
        installing,
        installingTargetVersion,
        progress,
        installUpdate,
        installSpecificVersion,
    } = useVersionCheck();

    const handleInstall = () => {
        modal.confirm({
            title: t("version.installTitle"),
            content: t("version.installContent", { version: updatableVersion }),
            okText: t("version.installConfirm"),
            cancelText: t("version.cancel"),
            onOk: async () => {
                const res = await installUpdate();
                if (res.ok) {
                    message.success(t("version.installDone"));
                } else {
                    message.error(res.reason ? `${t("version.installFailed")} (${res.reason})` : t("version.installFailed"));
                }
            },
        });
    };

    const handleInstallVersion = (targetVersion: string) => {
        const clean = targetVersion.replace(/^v/i, "");
        modal.confirm({
            title: t("version.installTitle"),
            content: t("version.installContent", { version: clean }),
            okText: t("version.installConfirm"),
            cancelText: t("version.cancel"),
            onOk: async () => {
                const res = await installSpecificVersion(targetVersion);
                if (res.ok) {
                    message.success(t("version.installDone"));
                } else {
                    message.error(res.reason ? `${t("version.installFailed")} (${res.reason})` : t("version.installFailed"));
                }
            },
        });
    };

    return (
        <>
            {renderTrigger ? (
                renderTrigger({ openReleaseModal, currentVersion, hasNewVersion, updatable })
            ) : (
                <button
                    type="button"
                    className={cn("shrink-0 cursor-pointer text-xs font-medium text-muted-foreground transition duration-150 hover:text-foreground", className)}
                    style={style}
                    onClick={openReleaseModal}
                    title={t("version.viewUpdates")}
                >
                    <span className="relative inline-flex">
                        {currentVersion}
                        {hasNewVersion ? <span className="absolute -right-1.5 -top-1 size-1.5 rounded-full bg-green-500" /> : null}
                    </span>
                </button>
            )}
            <Modal destroyOnHidden title={t("version.title")} open={open} width={680} centered footer={null} onCancel={() => setOpen(false)}>
                <div className="mb-5 grid grid-cols-2 gap-3">
                    <div className="rounded-[var(--r-lg)] border border-border p-3">
                        <div className="text-xs text-muted-foreground">{t("version.currentVersion")}</div>
                        <div className="mt-1 text-base font-semibold text-foreground">{currentVersion}</div>
                    </div>
                    <div className="rounded-[var(--r-lg)] border border-border p-3">
                        <div className="flex items-center justify-between gap-3">
                            <div className="text-xs text-muted-foreground">{t("version.latestVersion")}</div>
                            <button
                                type="button"
                                className="cursor-pointer bg-transparent p-0 typ-label font-normal text-muted-foreground underline-offset-2 transition duration-150 hover:text-foreground hover:underline"
                                onClick={() => void checkLatestRelease(true)}
                            >
                                {t(checking ? "version.checking" : "version.checkUpdates")}
                            </button>
                        </div>
                        <div className="mt-1 text-base font-semibold text-foreground">{latestVersion}</div>
                    </div>
                </div>
                {updatable ? (
                    <div className="mb-4 rounded-[var(--r-lg)] border border-primary/30 bg-primary/5 p-3">
                        <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                                <div className="text-sm font-medium text-foreground">{t("version.updateAvailable", { version: updatableVersion })}</div>
                                <div className="mt-0.5 text-xs text-muted-foreground">{t("version.installHint")}</div>
                            </div>
                            <Button type="primary" size="small" loading={installing} disabled={installing} onClick={handleInstall}>
                                {installing ? t("version.installing") : t("version.downloadUpdate")}
                            </Button>
                        </div>
                        {installing ? <Progress percent={progress} size="small" className="mt-2" /> : null}
                    </div>
                ) : hasNewVersion ? (
                    <div className="mb-4 flex items-center justify-between gap-3 rounded-[var(--r-lg)] border border-border bg-[var(--surface-sunken)] p-3 text-xs text-muted-foreground">
                        <span className="min-w-0 flex-1">{t("version.packagePending", { version: latestVersion, detail: updateError ? ` (${updateError})` : "" })}</span>
                        <a
                            href="https://github.com/Supenman/INTX/releases"
                            target="_blank"
                            rel="noreferrer"
                            className="shrink-0 font-medium text-foreground underline underline-offset-2"
                        >
                            {t("version.openReleases")}
                        </a>
                    </div>
                ) : null}
                {installing && !updatable && installingTargetVersion ? (
                    <div className="mb-4 rounded-[var(--r-lg)] border border-primary/30 bg-primary/5 p-3">
                        <div className="flex items-center justify-between text-xs font-medium text-foreground">
                            <span>{t("version.installing")} ({installingTargetVersion})</span>
                            <span>{progress}%</span>
                        </div>
                        <Progress percent={progress} size="small" className="mt-2" />
                    </div>
                ) : null}
                <div className="max-h-[56vh] overflow-y-auto pr-2">
                    <Timeline
                        items={releases.map((release) => {
                            const isPublished = release.version !== "Unreleased" && release.version !== currentVersion;
                            const canInstallThisRelease = runtime === "desktop" && isPublished && supportsInAppUpdateManifest(release.version);
                            const isLegacyRelease = runtime === "desktop" && isPublished && !supportsInAppUpdateManifest(release.version);
                            return {
                                content: (
                                    <div>
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="text-sm font-semibold text-foreground">{release.version === "Unreleased" ? t("version.unreleased") : release.version}</span>
                                                <span className="text-xs text-muted-foreground">{release.date}</span>
                                                <div className="flex min-w-0 items-center gap-1.5">
                                                    {release.version === latestVersion ? <Tag color="green">{t("version.latest")}</Tag> : null}
                                                    {release.version === currentVersion ? <Tag>{t("version.current")}</Tag> : null}
                                                </div>
                                            </div>
                                            {canInstallThisRelease ? (
                                                <button
                                                    type="button"
                                                    disabled={installing}
                                                    onClick={() => handleInstallVersion(release.version)}
                                                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                                                >
                                                    <Download className="size-3" />
                                                    <span>{t("version.downloadInstall")}</span>
                                                </button>
                                            ) : isLegacyRelease ? (
                                                <a
                                                    href={`https://github.com/Supenman/INTX/releases/tag/${release.version}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                                >
                                                    <ExternalLink className="size-3" />
                                                    <span>Releases</span>
                                                </a>
                                            ) : null}
                                        </div>
                                        <div className="mt-2 space-y-1.5">
                                            {release.items.map((item, index) => (
                                                <div key={`${release.version}-${index}`} className="flex items-start gap-2 text-sm leading-6 text-foreground/85">
                                                    <Tag color={getTagColor(item.type)} className="m-0 mt-0.5 shrink-0 whitespace-nowrap">
                                                        {releaseTypeLabel(item.type, t)}
                                                    </Tag>
                                                    <span className="min-w-0 flex-1">{renderInlineMarkdown(item.content)}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ),
                            };
                        })}
                    />
                </div>
            </Modal>
        </>
    );
}
