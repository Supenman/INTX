import { useEffect, useRef, useState } from "react";
import { Archive, Download, Ellipsis, Images, Menu, Plus, Redo2, Scissors, Trash2, Undo2, Upload, Workflow } from "lucide-react";
import { Button, Dropdown, Popover, Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { UserStatusActions } from "@/components/layout/user-status-actions";
import { canvasThemes } from "@/lib/canvas-theme";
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
    canUndo,
    canRedo,
    onHome,
    onProjects,
    onCreateProject,
    onDeleteProject,
    onExportProject,
    onImportImage,
    onOpenAssetPicker,
    canSaveWorkflow,
    onSaveWorkflow,
    onInsertWorkflow,
    canPreviewChain,
    onPreviewChain,
    onOpenEditingStudio,
    onArchiveToAssets,
    onOpenPlugins,
    onUndo,
    onRedo,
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
    const isApplePlatform = /Mac|iPhone|iPad/.test(navigator.platform);
    const theme = canvasThemes[colorTheme];
    const titleRef = useRef<HTMLDivElement>(null);
    const menuTriggerRef = useRef<HTMLButtonElement>(null);
    const moreTriggerRef = useRef<HTMLButtonElement>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [moreOpen, setMoreOpen] = useState(false);

    useEffect(() => {
        if (!menuOpen && !moreOpen) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (menuOpen && !menuTriggerRef.current?.contains(target) && !target?.closest(".ant-dropdown,.ant-dropdown-menu-submenu-popup")) {
                setMenuOpen(false);
            }
            if (moreOpen && !moreTriggerRef.current?.contains(target) && !target?.closest(".ant-popover")) {
                setMoreOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setMenuOpen(false);
                setMoreOpen(false);
            }
        };
        document.addEventListener("pointerdown", onPointerDown, true);
        window.addEventListener("keydown", onKeyDown, true);
        return () => {
            document.removeEventListener("pointerdown", onPointerDown, true);
            window.removeEventListener("keydown", onKeyDown, true);
        };
    }, [menuOpen, moreOpen]);
    const workflowItems = [
        { key: "save-workflow", icon: <Download className="size-4" />, label: t("canvas.workflow.save"), disabled: !canSaveWorkflow, onClick: onSaveWorkflow },
        { key: "insert-workflow", icon: <Upload className="size-4" />, label: t("canvas.workflow.insert"), onClick: onInsertWorkflow },
        { key: "preview-chain", label: t("canvas.chain.preview"), disabled: !canPreviewChain, onClick: onPreviewChain },
    ];

    useEffect(() => {
        if (!isTitleEditing) return;
        const close = (event: PointerEvent) => {
            if (!titleRef.current?.contains(event.target as Node)) onFinishTitleEditing();
        };
        document.addEventListener("pointerdown", close, true);
        return () => document.removeEventListener("pointerdown", close, true);
    }, [isTitleEditing, onFinishTitleEditing]);

    return (
        <>
            <div className="pointer-events-none absolute left-0 right-0 top-0 z-50 flex items-start justify-between gap-3 px-4 pt-3.5">
                <div
                    className="pointer-events-auto flex h-11 min-w-0 items-center gap-1.5 rounded-2xl border px-2 shadow-[var(--shadow-lg)] backdrop-blur-xl motion-safe:transition-shadow"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <Tooltip title={t("navigation.home")}>
                        <button type="button" onClick={onHome} aria-label={t("navigation.home")} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-xl transition duration-150 hover:bg-black/5 dark:hover:bg-white/10 motion-safe:active:scale-95" style={{ color: theme.node.text }}>
                            <span className="size-4 bg-current" style={{ mask: "url(/logo.svg) center / contain no-repeat", WebkitMask: "url(/logo.svg) center / contain no-repeat" }} />
                        </button>
                    </Tooltip>
                    <Dropdown
                        trigger={["click"]}
                        open={menuOpen}
                        onOpenChange={setMenuOpen}
                        menu={{
                            onClick: () => setMenuOpen(false),
                            items: [
                                // 分组标题让用户能按用途定位，而不是在一长列里逐条读。
                                {
                                    type: "group",
                                    label: t("canvas.menuGroup.project"),
                                    children: [
                                        { key: "projects", icon: <Images className="size-4" />, label: t("canvas.projects"), onClick: onProjects },
                                        { key: "new", icon: <Plus className="size-4" />, label: t("canvas.create"), onClick: onCreateProject },
                                        { key: "delete", danger: true, icon: <Trash2 className="size-4" />, label: t("canvas.deleteCurrent"), onClick: onDeleteProject },
                                    ],
                                },
                                {
                                    type: "group",
                                    label: t("canvas.menuGroup.file"),
                                    children: [
                                        { key: "import", icon: <Upload className="size-4" />, label: t("canvas.importMedia"), onClick: onImportImage },
                                        { key: "insert-assets", icon: <Images className="size-4" />, label: t("canvas.assetPicker.open"), onClick: onOpenAssetPicker },
                                        { key: "export", icon: <Download className="size-4" />, label: t("canvas.exportCurrent"), onClick: onExportProject },
                                        { key: "workflow-sub", icon: <Workflow className="size-4" />, label: t("canvas.workflow.entry"), children: workflowItems },
                                    ],
                                },
                                {
                                    type: "group",
                                    label: t("canvas.menuGroup.produce"),
                                    children: [
                                        { key: "archive-assets", icon: <Archive className="size-4" />, label: t("canvas.projectPage.archiveToAssets"), onClick: onArchiveToAssets },
                                        { key: "editing-studio", icon: <Scissors className="size-4" />, label: t("editingStudio.title"), onClick: onOpenEditingStudio },
                                    ],
                                },
                                {
                                    type: "group",
                                    label: t("canvas.menuGroup.edit"),
                                    // 撤销/重做保留在此：主工具栏对应按钮可被偏好隐藏，这里是没有可见按钮时的兜底入口。
                                    children: [
                                        { key: "undo", disabled: !canUndo, icon: <Undo2 className="size-4" />, label: <MenuLabel text={t("canvas.undo")} shortcut={isApplePlatform ? "⌘ Z" : "Ctrl+Z"} />, onClick: onUndo },
                                        { key: "redo", disabled: !canRedo, icon: <Redo2 className="size-4" />, label: <MenuLabel text={t("canvas.redo")} shortcut={isApplePlatform ? "⌘ ⇧ Z / ⌘ Y" : "Ctrl+Shift+Z / Ctrl+Y"} />, onClick: onRedo },
                                    ],
                                },
                            ],
                        }}
                    >
                        <button ref={menuTriggerRef} type="button" className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }} aria-label={t("canvas.openMenu")}>
                            <Menu className="size-4" />
                        </button>
                    </Dropdown>

                    <div ref={titleRef} className="flex min-w-0 items-center gap-2">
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
                                className="w-full min-w-0 max-w-[280px] bg-transparent p-0 text-left text-base font-semibold outline-none"
                                style={{ color: theme.node.text }}
                            />
                        ) : (
                            <button
                                type="button"
                                className="min-w-0 max-w-[280px] truncate text-left text-sm font-semibold transition-opacity hover:opacity-75"
                                onClick={onStartTitleEditing}
                                title={t("canvas.renameHint")}
                            >
                                {title}
                            </button>
                        )}
                    </div>
                    <div className="hidden shrink-0 items-center gap-2 @min-[760px]:flex">
                        <SnapshotStorageStatus kind="projects" compact />
                    </div>
                </div>

                <div
                    className="pointer-events-auto flex h-11 shrink-0 items-center gap-1 rounded-2xl border px-1.5 shadow-[var(--shadow-lg)] backdrop-blur-xl motion-safe:transition-shadow"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <Popover
                        trigger="click"
                        placement="bottomRight"
                        open={moreOpen}
                        onOpenChange={setMoreOpen}
                        content={<UserStatusActions variant="canvas" onOpenPlugins={onOpenPlugins} />}
                    >
                        <Button ref={moreTriggerRef} type="text" className="!h-8 !w-8 !min-w-8 !p-0" icon={<Ellipsis className="size-4" />} aria-label={t("canvas.imageTools.more")} title={t("canvas.imageTools.more")} />
                    </Popover>
                </div>
            </div>
            <CanvasAgentCompanion agentOpen={agentOpen} status={compactAgentStatus} onToggle={onToggleAgent} />
        </>
    );
}

function MenuLabel({ text, shortcut }: { text: string; shortcut: string }) {
    return (
        <span className="flex min-w-36 items-center justify-between gap-8">
            <span>{text}</span>
            <span className="text-xs opacity-45">{shortcut}</span>
        </span>
    );
}

function CompactAgentStatus({ status, onClick }: { status: { connected: boolean; enabled: boolean; activity: string }; onClick: () => void }) {
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const { t } = useTranslation();
    const kind = t("agent.kind.opencode");
    const label = status.connected ? t("canvas.agentConnected", { kind }) : status.enabled ? t("canvas.agentConnecting", { kind, activity: status.activity || t("canvas.connecting") }) : t("canvas.agentDisconnected", { kind });
    const dotColor = status.connected ? "#22c55e" : status.enabled ? "#f59e0b" : theme.node.muted;
    return (
        <button type="button" className="flex h-8 items-center gap-1.5 text-xs transition hover:opacity-75" style={{ color: status.connected ? "#16a34a" : status.enabled ? "#d97706" : theme.node.muted }} onClick={onClick} title={t("canvas.openAgent")}>
            <span className="size-2 rounded-full" style={{ background: dotColor }} />
            <span className="max-w-[140px] truncate">{label}</span>
        </button>
    );
}

