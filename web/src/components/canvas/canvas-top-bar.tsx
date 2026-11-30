import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, ChevronDown, Clapperboard, Download, FolderKanban, Home, Plus, Puzzle, Settings2, Trash2, Upload, Workflow } from "lucide-react";
import { useTranslation } from "react-i18next";

import { canvasThemes } from "@/lib/canvas-theme";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useConfigStore } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { SnapshotStorageStatus } from "@/components/layout/snapshot-storage-status";
import { CanvasAgentCompanion } from "./canvas-agent-companion";

export function CanvasTopBar({
    title,
    titleDraft,
    isTitleEditing,
    onTitleDraftChange,
    onStartTitleEditing,
    onFinishTitleEditing,
    onCancelTitleEditing,
    onHome,
    onProjects,
    onCreateProject,
    onDeleteProject,
    onExportProject,
    onImportImage,
    canSaveWorkflow,
    onSaveWorkflow,
    onInsertWorkflow,
    onOpenEditingStudio,
    onOpenPlugins,
    agentOpen,
    compactAgentStatus,
    onToggleAgent,
}: {
    title: string;
    titleDraft: string;
    isTitleEditing: boolean;
    onTitleDraftChange: (value: string) => void;
    onStartTitleEditing: () => void;
    onFinishTitleEditing: () => void;
    onCancelTitleEditing: () => void;
    canUndo: boolean;
    canRedo: boolean;
    onHome: () => void;
    onProjects: () => void;
    onCreateProject: () => void;
    onDeleteProject: () => void;
    onExportProject: () => void;
    onImportImage: () => void;
    onOpenAssetPicker: () => void;
    canSaveWorkflow: boolean;
    onSaveWorkflow: () => void;
    onInsertWorkflow: () => void;
    canPreviewChain: boolean;
    onPreviewChain: () => void;
    onOpenGenerationHistory?: () => void;
    onOpenStoryboard?: () => void;
    onOpenEditingStudio: () => void;
    onArchiveToAssets: () => void;
    onOpenPlugins: () => void;
    onUndo: () => void;
    onRedo: () => void;
    agentOpen: boolean;
    compactAgentStatus: { connected: boolean; enabled: boolean; activity: string };
    onToggleAgent: () => void;
}) {
    const colorTheme = useThemeStore((state) => state.theme);
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { projectId } = useParams<{ projectId: string }>();
    const theme = canvasThemes[colorTheme];
    const projects = useCanvasStore((state) => state.projects);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);

    const capsuleRef = useRef<HTMLDivElement>(null);
    const titleRef = useRef<HTMLDivElement>(null);
    const [activePopover, setActivePopover] = useState<"menu" | "switcher" | null>(null);

    const sortedProjects = useMemo(
        () => [...projects].sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()),
        [projects],
    );
    const currentIndex = Math.max(0, sortedProjects.findIndex((p) => p.id === projectId));

    useEffect(() => {
        if (!activePopover) return;
        const onPointerDown = (event: PointerEvent) => {
            if (!capsuleRef.current?.contains(event.target as Node)) setActivePopover(null);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setActivePopover(null);
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [activePopover]);

    useEffect(() => {
        if (!isTitleEditing) return;
        const close = (event: PointerEvent) => {
            if (!titleRef.current?.contains(event.target as Node)) onFinishTitleEditing();
        };
        document.addEventListener("pointerdown", close, true);
        return () => document.removeEventListener("pointerdown", close, true);
    }, [isTitleEditing, onFinishTitleEditing]);

    const popoverStyle: React.CSSProperties = {
        background: `color-mix(in srgb, ${theme.toolbar.panel} 96%, transparent)`,
        borderColor: theme.toolbar.border,
        color: theme.node.text,
    };

    const runAction = (fn: () => void) => {
        setActivePopover(null);
        fn();
    };

    return (
        <>
            <div className="pointer-events-none absolute left-0 right-0 top-0 z-50 flex items-start justify-between gap-3 px-4 pt-3.5">
                <div ref={capsuleRef} className="pointer-events-auto relative" data-canvas-no-zoom>
                    <div
                        className="flex h-11 min-w-0 items-center gap-1 rounded-2xl border px-2 shadow-[var(--shadow-lg)] backdrop-blur-xl motion-safe:transition-shadow"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                    >
                        {/* 1. INTX Logo + 下拉主菜单 */}
                        <button
                            type="button"
                            onClick={() => setActivePopover((prev) => (prev === "menu" ? null : "menu"))}
                            aria-expanded={activePopover === "menu"}
                            aria-label={t("canvas.openMenu")}
                            className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2 transition duration-150 hover:bg-[var(--surface-card-hover)] motion-safe:active:scale-95"
                            style={{ color: theme.node.text }}
                        >
                            <span
                                className="size-4 bg-current"
                                style={{ mask: "url(/logo.svg) center / contain no-repeat", WebkitMask: "url(/logo.svg) center / contain no-repeat" }}
                            />
                            <ChevronDown className={`size-3.5 opacity-60 transition-transform duration-150 ${activePopover === "menu" ? "rotate-180" : ""}`} />
                        </button>

                        {/* 2. 当前项目名称（单击内联编辑） */}
                        <div ref={titleRef} className="flex min-w-0 items-center">
                            {isTitleEditing ? (
                                <input
                                    autoFocus
                                    maxLength={64}
                                    value={titleDraft}
                                    onFocus={(event) => event.currentTarget.select()}
                                    onChange={(event) => onTitleDraftChange(event.target.value)}
                                    onBlur={onFinishTitleEditing}
                                    onKeyDown={(event) => {
                                        if (event.key === "Enter") { event.stopPropagation(); onFinishTitleEditing(); }
                                        if (event.key === "Escape") { event.stopPropagation(); onCancelTitleEditing(); }
                                    }}
                                    className="h-7 w-40 min-w-0 max-w-[240px] rounded-lg border bg-transparent px-1.5 text-left text-sm font-semibold outline-none"
                                    style={{ color: theme.node.text, borderColor: theme.toolbar.border }}
                                />
                            ) : (
                                <button
                                    type="button"
                                    className="h-8 max-w-[200px] cursor-pointer truncate rounded-xl px-2 text-left text-sm font-semibold transition hover:bg-[var(--surface-card-hover)]"
                                    onClick={() => {
                                        setActivePopover(null);
                                        onStartTitleEditing();
                                    }}
                                    title={t("canvas.renameHint")}
                                >
                                    {title}
                                </button>
                            )}
                        </div>

                        {/* 3. 快速画布切换器 */}
                        <button
                            type="button"
                            onClick={() => setActivePopover((prev) => (prev === "switcher" ? null : "switcher"))}
                            aria-expanded={activePopover === "switcher"}
                            className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-xl px-2 text-xs font-medium transition hover:bg-[var(--surface-card-hover)]"
                            style={{ color: theme.node.muted }}
                        >
                            <span>{t("navigation.canvas")} {currentIndex + 1}</span>
                            <ChevronDown className={`size-3.5 opacity-65 transition-transform duration-150 ${activePopover === "switcher" ? "rotate-180" : ""}`} />
                        </button>

                        {/* 4. 极简保存状态图标 */}
                        <div className="flex shrink-0 items-center pl-0.5 pr-1">
                            <SnapshotStorageStatus kind="projects" compact />
                        </div>
                    </div>

                    {/* 主菜单暗色毛玻璃浮层 */}
                    {activePopover === "menu" ? (
                        <div
                            role="menu"
                            className="absolute left-0 top-13 z-[80] flex w-52 flex-col gap-0.5 rounded-2xl border p-1.5 shadow-2xl backdrop-blur-xl"
                            style={popoverStyle}
                        >
                            <MenuItem icon={<Home className="size-3.5" />} label={t("navigation.home")} onClick={() => runAction(onHome)} />
                            <MenuItem icon={<FolderKanban className="size-3.5" />} label={t("canvas.projects")} onClick={() => runAction(onProjects)} />
                            <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                            <MenuItem icon={<Plus className="size-3.5" />} label={t("canvas.create")} onClick={() => runAction(onCreateProject)} />
                            <MenuItem icon={<Upload className="size-3.5" />} label={t("canvas.importMedia")} onClick={() => runAction(onImportImage)} />
                            <MenuItem icon={<Download className="size-3.5" />} label={t("canvas.exportCurrent")} onClick={() => runAction(onExportProject)} />
                            <MenuItem icon={<Trash2 className="size-3.5" />} label={t("canvas.deleteCurrent")} danger onClick={() => runAction(onDeleteProject)} />
                            <div className="my-1 border-t" style={{ borderColor: theme.toolbar.border }} />
                            {canSaveWorkflow ? <MenuItem icon={<Workflow className="size-3.5" />} label={t("canvas.workflow.save")} onClick={() => runAction(onSaveWorkflow)} /> : null}
                            <MenuItem icon={<Workflow className="size-3.5" />} label={t("canvas.workflow.insert")} onClick={() => runAction(onInsertWorkflow)} />
                            <MenuItem icon={<Clapperboard className="size-3.5" />} label={t("editingStudio.title")} onClick={() => runAction(onOpenEditingStudio)} />
                            <MenuItem icon={<Puzzle className="size-3.5" />} label={t("topNav.plugins")} onClick={() => runAction(onOpenPlugins)} />
                            <MenuItem icon={<Settings2 className="size-3.5" />} label={t("navigation.config")} onClick={() => runAction(() => openConfigDialog(false))} />
                        </div>
                    ) : null}

                    {/* 画布/项目快速切换浮层 */}
                    {activePopover === "switcher" ? (
                        <div
                            role="menu"
                            className="absolute right-0 top-13 z-[80] flex w-60 flex-col rounded-2xl border p-2 shadow-2xl backdrop-blur-xl"
                            style={popoverStyle}
                        >
                            <div className="mb-1.5 flex items-center justify-between px-2 py-1">
                                <span className="text-xs font-semibold" style={{ color: theme.node.text }}>
                                    {t("navigation.canvas")}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => runAction(onCreateProject)}
                                    aria-label={t("canvas.create")}
                                    title={t("canvas.create")}
                                    className="grid size-6 cursor-pointer place-items-center rounded-lg transition hover:bg-[var(--surface-card-hover)]"
                                    style={{ color: theme.node.text }}
                                >
                                    <Plus className="size-4" />
                                </button>
                            </div>
                            <div className="thin-scrollbar flex max-h-64 flex-col gap-0.5 overflow-y-auto">
                                {sortedProjects.map((proj, idx) => {
                                    const active = proj.id === projectId;
                                    return (
                                        <button
                                            key={proj.id}
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setActivePopover(null);
                                                if (!active) navigate(`/canvas/${proj.id}`);
                                            }}
                                            className="flex h-9 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 text-left text-xs transition hover:bg-[var(--surface-card-hover)]"
                                            style={active ? { background: theme.toolbar.activeBg, color: theme.node.text, fontWeight: 600 } : { color: theme.node.muted }}
                                        >
                                            <span className="min-w-0 flex-1 truncate">
                                                {proj.title || `${t("navigation.canvas")} ${idx + 1}`}
                                            </span>
                                            {active ? <Check className="size-3.5 shrink-0" /> : null}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ) : null}
                </div>
            </div>
            <CanvasAgentCompanion agentOpen={agentOpen} status={compactAgentStatus} onToggle={onToggleAgent} />
        </>
    );
}

function MenuItem({
    icon,
    label,
    danger,
    onClick,
}: {
    icon: React.ReactNode;
    label: string;
    danger?: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            onClick={onClick}
            className={`flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-xs font-medium transition hover:bg-[var(--surface-card-hover)] ${danger ? "text-destructive" : ""}`}
        >
            <span className="shrink-0 opacity-75">{icon}</span>
            <span className="min-w-0 flex-1 truncate">{label}</span>
        </button>
    );
}
