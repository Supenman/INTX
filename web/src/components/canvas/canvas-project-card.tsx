import { Check, Copy, Download, Ellipsis, Folder, FolderOpen, ImagePlus, Pencil, RotateCcw, Trash2, Workflow, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { App, Button, Dropdown, Input, Select, type MenuProps } from "antd";
import { useTranslation } from "react-i18next";

import { useSaveNotice } from "@/hooks/use-save-file";
import { useCanvasStore, type CanvasProject } from "@/stores/canvas/use-canvas-store";
import { useCanvasUiStore } from "@/stores/canvas/use-canvas-ui-store";
import { exportCanvasProjects } from "@/lib/canvas/canvas-export";
import { buildDuplicateProjectInput, type LibraryViewMode } from "@/lib/canvas/project-library";
import { hasAgentUrlBootstrap } from "@/lib/agent/agent-url-bootstrap";
import { cn } from "@/lib/utils";
import { ensureImagePreview, getImagePreviewRevision, previewUrlFor, subscribeImagePreviews, uploadImage } from "@/services/image-storage";
import { CanvasNodeType } from "@/types/canvas";

function formatProjectDate(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

export function CanvasProjectPreview({ project, compact = false }: { project: CanvasProject; compact?: boolean }) {
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const nodeCover = project.nodes.find((node) => node.type === CanvasNodeType.Image && (node.metadata?.storageKey || node.metadata?.content))?.metadata;
    const storageKey = project.coverStorageKey || nodeCover?.storageKey;
    useEffect(() => {
        if (storageKey) void ensureImagePreview(storageKey).catch(() => {});
    }, [storageKey]);
    const src = previewUrlFor(storageKey) || (!project.coverStorageKey && nodeCover?.content && !nodeCover.content.startsWith("image:") ? nodeCover.content : undefined);

    return (
        <div
            className={cn(
                "grid place-items-center overflow-hidden bg-[var(--surface-card)] text-muted-foreground/70",
                compact ? "h-12 w-20 shrink-0 rounded-lg border border-border/70" : "aspect-[16/9] w-full",
            )}
        >
            {src ? (
                <img
                    src={src}
                    alt=""
                    loading="lazy"
                    className={cn(
                        "size-full object-cover",
                        !compact && "motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.02]",
                    )}
                />
            ) : (
                <Workflow aria-hidden className={compact ? "size-4" : "size-6"} />
            )}
        </div>
    );
}

export function CanvasProjectCard({
    project,
    folderNames,
    layout = "grid",
    showFolderBadge = true,
}: {
    project: CanvasProject;
    folderNames: string[];
    layout?: LibraryViewMode;
    showFolderBadge?: boolean;
}) {
    const { message } = App.useApp();
    const { i18n, t } = useTranslation();
    const saveNotice = useSaveNotice();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const coverInputRef = useRef<HTMLInputElement>(null);
    const renameProject = useCanvasStore((state) => state.renameProject);
    const setProjectCover = useCanvasStore((state) => state.setProjectCover);
    const importProject = useCanvasStore((state) => state.importProject);
    const moveProjectsToFolder = useCanvasStore((state) => state.moveProjectsToFolder);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const editingId = useCanvasUiStore((state) => state.editingProjectId);
    const editingTitle = useCanvasUiStore((state) => state.editingProjectTitle);
    const startEditing = useCanvasUiStore((state) => state.startEditingProject);
    const setEditingTitle = useCanvasUiStore((state) => state.setEditingProjectTitle);
    const stopEditing = useCanvasUiStore((state) => state.stopEditingProject);
    const toggleSelected = useCanvasUiStore((state) => state.toggleSelectedProjectId);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const editing = editingId === project.id;
    const selected = selectedIds.includes(project.id);
    const hasAnySelection = selectedIds.length > 0;
    const open = () => {
        const agentHash = hasAgentUrlBootstrap(window.location.hash) ? window.location.hash : "";
        navigate(`/canvas/${project.id}${searchParams.toString() ? `?${searchParams.toString()}` : ""}${agentHash}`, { replace: Boolean(agentHash) });
    };
    const saveTitle = () => {
        renameProject(project.id, editingTitle);
        stopEditing();
    };
    const saveFolder = async (folder?: string) => {
        moveProjectsToFolder([project.id], folder);
        try {
            await useCanvasStore.getState().confirmSave();
        } catch {
            message.error(t("canvas.project.folderSaveFailed"));
        }
    };
    const handleCoverUpload = async (file?: File) => {
        if (!file) return;
        try {
            const uploaded = await uploadImage(file);
            setProjectCover(project.id, uploaded.storageKey);
            await useCanvasStore.getState().confirmSave();
            message.success(t("canvas.project.coverUpdated"));
        } catch {
            message.error(t("canvas.project.coverUpdateFailed"));
        } finally {
            if (coverInputRef.current) coverInputRef.current.value = "";
        }
    };
    const resetCover = async () => {
        setProjectCover(project.id, undefined);
        try {
            await useCanvasStore.getState().confirmSave();
            message.success(t("canvas.project.coverReset"));
        } catch {
            message.error(t("canvas.project.coverUpdateFailed"));
        }
    };
    const duplicate = async () => {
        importProject(buildDuplicateProjectInput(project, t("canvas.project.copySuffix")));
        try {
            await useCanvasStore.getState().confirmSave();
            message.success(t("canvas.project.duplicated", { name: project.title }));
        } catch {
            message.error(t("canvas.project.duplicateFailed"));
        }
    };

    const dateText = formatProjectDate(project.updatedAt);
    const updatedDetail = new Date(project.updatedAt).toLocaleString(i18n.resolvedLanguage, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
    });
    const statsTooltip = `${t("canvas.project.stats", { nodes: project.nodes.length, connections: project.connections.length })} · ${t("canvas.project.updated", { date: updatedDetail })}`;

    const folderMenuChildren: NonNullable<MenuProps["items"]> = folderNames.length
        ? [
              ...folderNames.map((folder) => ({
                  key: `folder:${folder}`,
                  icon: project.folder === folder ? <Check className="size-3.5" /> : <Folder className="size-3.5" />,
                  label: folder,
                  onClick: () => void saveFolder(folder),
              })),
              ...(project.folder
                  ? [
                        { type: "divider" as const },
                        {
                            key: "folder:none",
                            icon: <X className="size-3.5" />,
                            label: t("canvas.project.removeFromFolder"),
                            onClick: () => void saveFolder(undefined),
                        },
                    ]
                  : []),
          ]
        : [
              {
                  key: "folder:empty",
                  disabled: true,
                  label: t("canvas.project.noFoldersYet"),
              },
          ];

    const menuItems: NonNullable<MenuProps["items"]> = [
        {
            key: "open",
            icon: <FolderOpen className="size-3.5" />,
            label: t("canvas.project.open"),
            onClick: () => open(),
        },
        {
            key: "rename",
            icon: <Pencil className="size-3.5" />,
            label: t("canvas.project.rename"),
            onClick: () => startEditing(project.id, project.title),
        },
        {
            key: "cover",
            icon: <ImagePlus className="size-3.5" />,
            label: t("canvas.project.changeCover"),
            onClick: () => coverInputRef.current?.click(),
        },
        ...(project.coverStorageKey
            ? [
                  {
                      key: "reset-cover",
                      icon: <RotateCcw className="size-3.5" />,
                      label: t("canvas.project.resetCover"),
                      onClick: () => void resetCover(),
                  },
              ]
            : []),
        {
            key: "duplicate",
            icon: <Copy className="size-3.5" />,
            label: t("canvas.project.duplicate"),
            onClick: () => void duplicate(),
        },
        {
            key: "export",
            icon: <Download className="size-3.5" />,
            label: t("canvas.project.exportProject"),
            onClick: () => void exportCanvasProjects([project], project.title || t("canvas.title")).then(saveNotice).catch((error) => saveNotice({ status: "failed", error })),
        },
        {
            key: "folder",
            icon: <Folder className="size-3.5" />,
            label: t("canvas.project.moveToFolderMenu"),
            children: folderMenuChildren,
        },
        { type: "divider" as const },
        {
            key: "delete",
            danger: true,
            icon: <Trash2 className="size-3.5" />,
            label: t("canvas.project.deleteProject"),
            onClick: () => setDeleteIds([project.id]),
        },
    ];

    const hiddenCoverInput = (
        <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => void handleCoverUpload(event.target.files?.[0])}
        />
    );

    if (layout === "list") {
        return (
            <article
                className={cn(
                    "surface-card-interactive group flex cursor-pointer items-center gap-3 px-3.5 py-2.5 hover:bg-[var(--surface-card-hover)] focus-within:bg-[var(--surface-card-hover)]",
                    selected && "bg-[var(--surface-card-hover)]",
                )}
                onClick={() => !editing && open()}
            >
                {hiddenCoverInput}
                <input
                    type="checkbox"
                    checked={selected}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => toggleSelected(project.id, event.target.checked)}
                    className={cn("size-4 shrink-0 accent-foreground transition-opacity", selected || hasAnySelection ? "opacity-100" : "opacity-60 group-hover:opacity-100 group-focus-within:opacity-100")}
                    aria-label={t("canvas.project.select", { name: project.title })}
                />
                <CanvasProjectPreview project={project} compact />
                <div className="min-w-0 flex-1">
                    {editing ? (
                        <Input className="max-w-sm" value={editingTitle} onClick={(event) => event.stopPropagation()} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => event.key === "Enter" && saveTitle()} autoFocus />
                    ) : (
                        <button
                            type="button"
                            className="focus-ring block max-w-full cursor-pointer rounded-sm text-left"
                            onClick={(event) => {
                                event.stopPropagation();
                                open();
                            }}
                        >
                            <h2 className="typ-body-compact truncate font-medium text-foreground">{project.title}</h2>
                            <p className="typ-caption mt-0.5 truncate text-muted-foreground">{statsTooltip}</p>
                        </button>
                    )}
                </div>
                <div className="hidden shrink-0 sm:block" onClick={(event) => event.stopPropagation()}>
                    <Select
                        aria-label={t("canvas.project.folder")}
                        mode="tags"
                        size="small"
                        className="w-36"
                        maxTagCount={1}
                        allowClear
                        placeholder={t("canvas.project.addFolder")}
                        value={project.folder ? [project.folder] : []}
                        onChange={(folders) => void saveFolder(folders.at(-1))}
                        options={folderNames.map((folder) => ({ value: folder, label: folder }))}
                    />
                </div>
                <div className="flex shrink-0 items-center gap-1" onClick={(event) => event.stopPropagation()}>
                    {editing ? (
                        <>
                            <Button type="text" size="small" shape="circle" icon={<Check className="size-4" />} onClick={saveTitle} aria-label={t("canvas.project.saveName")} />
                            <Button type="text" size="small" shape="circle" icon={<X className="size-4" />} onClick={stopEditing} aria-label={t("canvas.project.cancelRename")} />
                        </>
                    ) : (
                        <Dropdown trigger={["click"]} menu={{ items: menuItems }}>
                            <Button type="text" size="small" shape="circle" icon={<Ellipsis className="size-4" />} aria-label={t("common.more")} />
                        </Dropdown>
                    )}
                </div>
            </article>
        );
    }

    return (
        <article
            className="group flex cursor-pointer flex-col"
            onClick={() => !editing && open()}
        >
            {hiddenCoverInput}
            <div
                className={cn(
                    "relative overflow-hidden rounded-xl border bg-[var(--surface-card)] transition-colors",
                    selected ? "border-foreground/35" : "border-border/60 group-hover:border-border",
                )}
            >
                <CanvasProjectPreview project={project} />
                <div
                    className={cn(
                        "absolute left-2.5 top-2.5 flex items-center transition-opacity",
                        selected || hasAnySelection ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                    )}
                    onClick={(event) => event.stopPropagation()}
                >
                    <label className="grid size-6 cursor-pointer place-items-center rounded-md border border-border/70 bg-background/80 backdrop-blur-sm">
                        <input
                            type="checkbox"
                            checked={selected}
                            onChange={(event) => toggleSelected(project.id, event.target.checked)}
                            className="size-3.5 cursor-pointer accent-foreground"
                            aria-label={t("canvas.project.select", { name: project.title })}
                        />
                    </label>
                </div>
            </div>

            <div className="mt-2.5 flex min-w-0 items-start justify-between gap-2 px-0.5">
                {editing ? (
                    <div className="flex min-w-0 flex-1 items-center gap-1" onClick={(event) => event.stopPropagation()}>
                        <Input
                            size="small"
                            className="min-w-0 flex-1"
                            value={editingTitle}
                            onChange={(event) => setEditingTitle(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === "Enter") saveTitle();
                                if (event.key === "Escape") stopEditing();
                            }}
                            autoFocus
                        />
                        <Button type="text" size="small" shape="circle" icon={<Check className="size-3.5" />} onClick={saveTitle} aria-label={t("canvas.project.saveName")} />
                        <Button type="text" size="small" shape="circle" icon={<X className="size-3.5" />} onClick={stopEditing} aria-label={t("canvas.project.cancelRename")} />
                    </div>
                ) : (
                    <>
                        <div className="min-w-0 flex-1">
                            <h2 className="truncate text-sm font-semibold text-foreground" title={project.title}>
                                {project.title}
                            </h2>
                            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground" title={statsTooltip}>
                                <span className="shrink-0">{dateText}</span>
                                {showFolderBadge && project.folder ? (
                                    <span className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-[var(--surface-card)] px-1.5 py-0.5 text-muted-foreground">
                                        <Folder aria-hidden className="size-3 shrink-0" />
                                        <span className="truncate">{project.folder}</span>
                                    </span>
                                ) : null}
                            </div>
                        </div>
                        <div
                            className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <Dropdown trigger={["click"]} placement="bottomRight" menu={{ items: menuItems }}>
                                <button
                                    type="button"
                                    aria-label={t("common.more")}
                                    className="focus-ring grid size-7 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                >
                                    <Ellipsis aria-hidden className="size-4" />
                                </button>
                            </Dropdown>
                        </div>
                    </>
                )}
            </div>
        </article>
    );
}
