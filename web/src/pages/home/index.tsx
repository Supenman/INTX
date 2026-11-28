import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
    ArrowRight,
    ArrowUp,
    AudioLines,
    Clapperboard,
    FolderKanban,
    Image as ImageIcon,
    Maximize2,
    Plus,
    Settings2,
    Sparkles,
    Video,
    type LucideIcon,
} from "lucide-react";

import { CanvasProjectPreview } from "@/components/canvas/canvas-project-card";
import { isImeComposing } from "@/lib/keyboard-event";
import { useCanvasStore, type CanvasProject } from "@/stores/canvas/use-canvas-store";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { CanvasNodeType } from "@/types/canvas";
import "./home-page.css";

type CapabilityItem = {
    id: string;
    label: string;
    detail: string;
    icon: LucideIcon;
    action: () => void;
};

function formatProjectDate(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export default function HomePage() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const createProject = useCanvasStore((state) => state.createProject);
    const [agentPrompt, setAgentPrompt] = useState("");
    const [targetProjectId, setTargetProjectId] = useState("");
    const effectiveConfig = useEffectiveConfig();
    const needsModelSetup = !effectiveConfig.imageModel?.trim() && !effectiveConfig.videoModel?.trim() && !effectiveConfig.textModel?.trim();

    const sortedProjects = useMemo(
        () => [...projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
        [projects],
    );
    const recentProjects = sortedProjects.slice(0, 4);
    const targetAvailable = !targetProjectId || projects.some((project) => project.id === targetProjectId);
    const canSubmit = hydrated && Boolean(agentPrompt.trim()) && targetAvailable;

    const newProject = () => createProject(t("canvas.defaultTitle", { count: projects.length + 1 }));
    const launchCanvas = (initialNodeType?: CanvasNodeType) => {
        if (!hydrated) return;
        const id = newProject();
        navigate(`/canvas/${id}`, initialNodeType ? { state: { homeInitialNodeType: initialNodeType } } : undefined);
    };

    const startCreation = () => {
        const prompt = agentPrompt.trim();
        if (!hydrated || !prompt || !targetAvailable) return;
        const projectId = targetProjectId || newProject();
        navigate(`/canvas/${projectId}`, { state: { homeAgentPrompt: prompt } });
    };

    const starterPrompts = [
        t("home.starters.productAd"),
        t("home.starters.characterSheet"),
        t("home.starters.videoStoryboard"),
    ];

    const capabilities: CapabilityItem[] = [
        { id: "canvas", label: t("home.shortcuts.canvas"), detail: t("home.capabilityHints.canvas"), icon: Maximize2, action: () => launchCanvas() },
        { id: "image", label: t("home.shortcuts.image"), detail: t("home.capabilityHints.image"), icon: ImageIcon, action: () => launchCanvas(CanvasNodeType.Image) },
        { id: "video", label: t("home.shortcuts.video"), detail: t("home.capabilityHints.video"), icon: Video, action: () => launchCanvas(CanvasNodeType.Video) },
        { id: "audio", label: t("home.shortcuts.audio"), detail: t("home.capabilityHints.audio"), icon: AudioLines, action: () => launchCanvas(CanvasNodeType.Audio) },
        { id: "studio", label: t("home.shortcuts.editingStudio"), detail: t("home.capabilityHints.editingStudio"), icon: Clapperboard, action: () => navigate("/editing-studio") },
    ];

    return (
        <div className="@container/workspace flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
            <main className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-8 sm:px-8 lg:px-12 lg:py-10">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-10">
                    {/* 顶部无边框开放式点阵主舞台 */}
                    <section
                        className="intx-home-stage relative flex flex-col items-center pt-4 pb-2 sm:pt-8"
                        aria-labelledby="home-hero-title"
                    >
                        <span className="intx-home-dot-grid" aria-hidden />
                        <span className="intx-home-dot-glow" aria-hidden />

                        <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center">
                            <div className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-[var(--surface-card)] px-3 py-1 text-xs font-medium text-muted-foreground">
                                <Sparkles className="size-3.5 text-foreground" aria-hidden />
                                <span>INTX Agent</span>
                            </div>
                            <h1 id="home-hero-title" className="mt-3.5 text-center text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                                {t("home.agentHeading")}
                            </h1>
                            <p className="mt-2 text-center text-xs text-muted-foreground sm:text-sm">
                                {t("home.description")}
                            </p>

                            <form
                                className="mt-7 w-full"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    startCreation();
                                }}
                            >
                                <div className="rounded-2xl border border-border/80 bg-[var(--surface-card)] p-3 shadow-[var(--shadow-lg)] transition-colors focus-within:border-ring">
                                    <textarea
                                        aria-labelledby="home-hero-title"
                                        className="focus-ring block w-full resize-none rounded-xl bg-transparent px-2.5 py-1.5 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground"
                                        rows={3}
                                        value={agentPrompt}
                                        placeholder={t("home.agentPlaceholder")}
                                        onChange={(event) => setAgentPrompt(event.target.value)}
                                        onKeyDown={(event) => {
                                            if (!isImeComposing(event) && (event.metaKey || event.ctrlKey) && event.key === "Enter") {
                                                event.preventDefault();
                                                startCreation();
                                            }
                                        }}
                                    />
                                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-1 pt-2.5">
                                        <div className="flex min-w-0 items-center gap-2">
                                            <label className="flex min-w-0 max-w-full items-center gap-1.5 text-xs text-muted-foreground">
                                                <FolderKanban aria-hidden className="size-3.5 shrink-0" />
                                                <select
                                                    aria-label={t("home.targetProject")}
                                                    className="focus-ring min-w-0 max-w-44 cursor-pointer rounded-lg border border-border/70 bg-[var(--surface-sunken)] px-2.5 py-1 text-xs text-foreground"
                                                    value={targetProjectId}
                                                    disabled={!hydrated}
                                                    onChange={(event) => setTargetProjectId(event.target.value)}
                                                >
                                                    <option value="">{t("home.newCanvasShort")}</option>
                                                    {!targetAvailable && (
                                                        <option value={targetProjectId} disabled>
                                                            {t("home.projectUnavailable")}
                                                        </option>
                                                    )}
                                                    {sortedProjects.map((project) => (
                                                        <option key={project.id} value={project.id}>
                                                            {project.title || t("canvas.project.untitled")}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                            <span className="hidden text-xs text-muted-foreground/70 sm:inline">Ctrl + Enter</span>
                                        </div>

                                        <button
                                            type="submit"
                                            disabled={!canSubmit}
                                            className={`focus-ring inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium motion-safe:transition motion-safe:enabled:active:scale-95 ${
                                                canSubmit
                                                    ? "bg-foreground text-background hover:opacity-90"
                                                    : "cursor-not-allowed bg-[var(--surface-sunken)] text-muted-foreground"
                                            }`}
                                        >
                                            <span>{t("home.continueWithAgent")}</span>
                                            <ArrowUp aria-hidden className="size-3.5" strokeWidth={2.2} />
                                        </button>
                                    </div>
                                </div>

                                {needsModelSetup ? (
                                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-[var(--surface-card)] px-3.5 py-2 text-xs">
                                        <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                                            <Settings2 className="size-3.5 shrink-0 text-foreground" aria-hidden />
                                            <span className="truncate">{t("home.setupModelsHint")}</span>
                                        </span>
                                        <Link to="/plugins" className="focus-ring shrink-0 rounded-md font-medium text-foreground underline underline-offset-2">
                                            {t("home.goToModelConfig")}
                                        </Link>
                                    </div>
                                ) : null}

                                <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                                    {starterPrompts.map((promptText) => (
                                        <button
                                            key={promptText}
                                            type="button"
                                            title={promptText}
                                            onClick={() => setAgentPrompt(promptText)}
                                            className="focus-ring cursor-pointer truncate rounded-xl border border-border/70 bg-[var(--surface-card)] px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-border hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                        >
                                            {promptText}
                                        </button>
                                    ))}
                                </div>
                            </form>
                        </div>
                    </section>

                    {/* 5 项纯净创作入口：不与左侧导航重复 */}
                    <nav aria-label={t("home.quickActions")}>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 @min-[820px]/workspace:grid-cols-5">
                            {capabilities.map(({ id, label, detail, icon: Icon, action }) => (
                                <button
                                    key={id}
                                    type="button"
                                    title={detail}
                                    onClick={action}
                                    className="group focus-ring flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-border/70 bg-[var(--surface-card)] px-3.5 py-3 text-left transition-colors hover:border-border hover:bg-[var(--surface-card-hover)] motion-safe:active:scale-[0.99]"
                                >
                                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground/85 transition-colors group-hover:text-foreground">
                                        <Icon aria-hidden className="size-4.5" strokeWidth={1.8} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-foreground">{label}</span>
                                        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{detail}</span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    </nav>

                    {/* 最近项目：与项目库保持一致的 16:9 无外框极简画廊卡片 */}
                    <section aria-labelledby="home-recent-title">
                        <div className="mb-4 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <h2 id="home-recent-title" className="text-base font-semibold tracking-tight text-foreground">
                                    {t("home.recentProjects")}
                                </h2>
                                {hydrated && projects.length > 0 ? (
                                    <span className="rounded-full bg-[var(--surface-card)] px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                                        {projects.length}
                                    </span>
                                ) : null}
                            </div>
                            <Link
                                to="/canvas"
                                className="focus-ring inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
                            >
                                <span>{t("home.viewAllProjects")}</span>
                                <ArrowRight className="size-3.5" aria-hidden />
                            </Link>
                        </div>

                        <div className="grid grid-cols-1 gap-x-5 gap-y-6 @min-[480px]/workspace:grid-cols-2 @min-[760px]/workspace:grid-cols-3 @min-[1080px]/workspace:grid-cols-4">
                            {!hydrated ? (
                                Array.from({ length: 4 }, (_, index) => (
                                    <div key={index} aria-busy="true" className="flex flex-col gap-2.5">
                                        <div className="intx-home-skeleton aspect-[16/9] w-full rounded-xl border border-border/70" />
                                        <div className="intx-home-skeleton h-4 w-2/3 rounded-md" />
                                    </div>
                                ))
                            ) : recentProjects.length > 0 ? (
                                recentProjects.map((project) => (
                                    <RecentProjectCard key={project.id} project={project} />
                                ))
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => launchCanvas()}
                                    className="group focus-ring flex cursor-pointer flex-col text-left"
                                >
                                    <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-[var(--surface-card)] text-foreground transition-colors group-hover:border-border group-hover:bg-[var(--surface-card-hover)]">
                                        <Plus aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:scale-110 group-hover:text-foreground" />
                                        <span className="text-sm font-medium">{t("canvas.startCreating")}</span>
                                    </div>
                                    <span className="mt-2.5 px-0.5 text-xs text-muted-foreground">{t("canvas.startCreatingHint")}</span>
                                </button>
                            )}
                        </div>
                    </section>
                </div>
            </main>
        </div>
    );
}

function RecentProjectCard({ project }: { project: CanvasProject }) {
    const { t } = useTranslation();
    const dateLabel = formatProjectDate(project.updatedAt) || t("home.justUpdated");

    return (
        <Link to={`/canvas/${project.id}`} className="group focus-ring flex flex-col">
            <div className="overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-card)] transition-colors group-hover:border-border">
                <CanvasProjectPreview project={project} />
            </div>
            <div className="mt-2.5 min-w-0 px-0.5">
                <h3 className="truncate text-sm font-semibold text-foreground">
                    {project.title || t("canvas.project.untitled")}
                </h3>
                <p className="mt-1 truncate text-xs tabular-nums text-muted-foreground">
                    {dateLabel} · {t("home.nodeCountShort", { count: project.nodes.length })}
                </p>
            </div>
        </Link>
    );
}
