import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { App, Button, Dropdown, Input, Modal, Select, Tooltip } from "antd";
import { ArrowLeft, ArrowUpDown, Check, Download, Ellipsis, FileUp, Folder, FolderPlus, LayoutGrid, List, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useSaveNotice } from "@/hooks/use-save-file";
import { readZip } from "@/lib/zip";
import { setMediaBlob } from "@/services/file-storage";
import { setImageBlob } from "@/services/image-storage";
import { CanvasDeleteProjectsDialog } from "@/components/canvas/canvas-delete-projects-dialog";
import { CanvasProjectCard } from "@/components/canvas/canvas-project-card";
import { PageShell } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import type { CanvasExportFile } from "@/types/canvas-export";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useAssetStore } from "@/stores/use-asset-store";
import { useCanvasUiStore } from "@/stores/canvas/use-canvas-ui-store";
import { exportCanvasProjects } from "@/lib/canvas/canvas-export";
import { filterAndSortProjects, PROJECT_SORT_OPTIONS, readViewMode, writeViewMode, type LibraryViewMode, type ProjectSortOrder } from "@/lib/canvas/project-library";
import { hasAgentUrlBootstrap } from "@/lib/agent/agent-url-bootstrap";
import { SnapshotStorageStatus } from "@/components/layout/snapshot-storage-status";

const VIEW_MODE_KEY = "intx.canvas.viewMode";

export default function CanvasPage() {
    const { message, modal } = App.useApp();
    const { t, i18n } = useTranslation();
    const saveNotice = useSaveNotice();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const inputRef = useRef<HTMLInputElement>(null);
    const autoOpenRef = useRef(false);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const deletedProjects = useCanvasStore((state) => state.deletedProjects);
    const createProject = useCanvasStore((state) => state.createProject);
    const importProject = useCanvasStore((state) => state.importProject);
    const moveProjectsToFolder = useCanvasStore((state) => state.moveProjectsToFolder);
    const restoreDeletedProjects = useCanvasStore((state) => state.restoreDeletedProjects);
    const permanentlyDeleteProjects = useCanvasStore((state) => state.permanentlyDeleteProjects);
    const cleanupImages = useAssetStore((state) => state.cleanupImages);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const setSelectedIds = useCanvasUiStore((state) => state.setSelectedProjectIds);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const [folderFilter, setFolderFilter] = useState<string>();
    const [keyword, setKeyword] = useState("");
    const [searchExpanded, setSearchExpanded] = useState(false);
    const [sortOrder, setSortOrder] = useState<ProjectSortOrder>("recent");
    const [viewMode, setViewMode] = useState<LibraryViewMode>(() => readViewMode(VIEW_MODE_KEY, "grid"));
    const [batchFolder, setBatchFolder] = useState<string[]>([]);
    const [showTrash, setShowTrash] = useState(false);
    const [customFolders, setCustomFolders] = useState<string[]>([]);
    const [folderModalOpen, setFolderModalOpen] = useState(false);
    const [newFolderName, setNewFolderName] = useState("");
    const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
    const [renameFolderValue, setRenameFolderValue] = useState("");

    const folderNames = useMemo(() => [...new Set([...customFolders, ...projects.map((project) => project.folder?.trim()).filter((folder): folder is string => Boolean(folder))])].sort((a, b) => a.localeCompare(b)), [customFolders, projects]);
    const folderCards = useMemo(
        () =>
            folderNames.map((name) => {
                const items = projects.filter((project) => project.folder === name);
                return { name, count: items.length, latestUpdatedAt: items[0]?.updatedAt || "" };
            }),
        [folderNames, projects],
    );
    const renameFolder = async () => {
        const oldName = renamingFolder;
        const nextName = renameFolderValue.trim();
        if (!oldName || !nextName || oldName === nextName) {
            setRenamingFolder(null);
            return;
        }
        const ids = projects.filter((project) => project.folder === oldName).map((project) => project.id);
        setCustomFolders((prev) => prev.map((name) => (name === oldName ? nextName : name)));
        if (folderFilter === oldName) setFolderFilter(nextName);
        if (ids.length) {
            moveProjectsToFolder(ids, nextName);
            try {
                await useCanvasStore.getState().confirmSave();
            } catch {
                message.error(t("canvas.project.folderSaveFailed"));
            }
        }
        setRenamingFolder(null);
        message.success(t("canvas.folderRenamed", { name: nextName }));
    };
    const dissolveFolder = (name: string) => {
        const ids = projects.filter((project) => project.folder === name).map((project) => project.id);
        modal.confirm({
            title: t("canvas.dissolveFolderTitle"),
            content: t("canvas.dissolveFolderDescription", { name, count: ids.length }),
            okText: t("canvas.dissolveFolder"),
            okButtonProps: { danger: true },
            cancelText: t("common.cancel"),
            onOk: async () => {
                setCustomFolders((prev) => prev.filter((item) => item !== name));
                if (folderFilter === name) setFolderFilter(undefined);
                if (ids.length) {
                    moveProjectsToFolder(ids, undefined);
                    try {
                        await useCanvasStore.getState().confirmSave();
                    } catch {
                        message.error(t("canvas.project.folderSaveFailed"));
                    }
                }
                message.success(t("canvas.folderDissolved", { name }));
            },
        });
    };
    const createFolder = () => {
        const trimmed = newFolderName.trim();
        if (!trimmed) return;
        setCustomFolders((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
        setFolderFilter(trimmed);
        setNewFolderName("");
        setFolderModalOpen(false);
        message.success(t("canvas.folderCreated", { name: trimmed }));
    };
    const trashProjects = useMemo(() => deletedProjects.filter((item) => item.project), [deletedProjects]);
    const unavailableTrashCount = deletedProjects.length - trashProjects.length;
    const visibleProjects = useMemo(
        () => filterAndSortProjects(projects, { keyword, folderFilter, sortOrder, locale: i18n.resolvedLanguage }),
        [folderFilter, i18n.resolvedLanguage, keyword, projects, sortOrder],
    );
    const visibleSelectedIds = selectedIds.filter((id) => visibleProjects.some((project) => project.id === id));
    const allVisibleSelected = visibleProjects.length > 0 && visibleSelectedIds.length === visibleProjects.length;
    const toggleSelectAllVisible = (checked: boolean) => {
        if (checked) {
            setSelectedIds([...selectedIds, ...visibleProjects.map((project) => project.id)]);
        } else {
            const visibleSet = new Set(visibleProjects.map((project) => project.id));
            setSelectedIds(selectedIds.filter((id) => !visibleSet.has(id)));
        }
    };
    const moveSelectedToFolder = async (folder?: string) => {
        if (!visibleSelectedIds.length) return;
        moveProjectsToFolder(visibleSelectedIds, folder);
        setBatchFolder([]);
        try {
            await useCanvasStore.getState().confirmSave();
        } catch {
            message.error(t("canvas.project.folderSaveFailed"));
        }
    };
    const restoreProject = async (id: string) => {
        restoreDeletedProjects([id]);
        try {
            await useCanvasStore.getState().confirmSave();
            message.success(t("canvas.trash.restored"));
        } catch {
            message.error(t("canvas.project.folderSaveFailed"));
        }
    };
    const permanentlyDeleteProject = (id: string, title: string) => modal.confirm({
        title: t("canvas.trash.permanentTitle"),
        content: t("canvas.trash.permanentDescription", { name: title }),
        okText: t("canvas.trash.permanentDelete"),
        okButtonProps: { danger: true },
        cancelText: t("common.cancel"),
        onOk: async () => {
            permanentlyDeleteProjects([id]);
            try {
                await useCanvasStore.getState().confirmSave();
                cleanupImages();
                message.success(t("canvas.trash.permanentlyDeleted"));
            } catch {
                message.error(t("canvas.project.deleteSaveFailed"));
            }
        },
    });
    const emptyTrash = () => {
        if (!trashProjects.length) return;
        modal.confirm({
            title: t("canvas.trash.emptyTrashTitle"),
            content: t("canvas.trash.emptyTrashDescription", { count: trashProjects.length }),
            okText: t("canvas.trash.emptyTrash"),
            okButtonProps: { danger: true },
            cancelText: t("common.cancel"),
            onOk: async () => {
                permanentlyDeleteProjects(trashProjects.map((item) => item.id));
                try {
                    await useCanvasStore.getState().confirmSave();
                    cleanupImages();
                    message.success(t("canvas.trash.emptied"));
                } catch {
                    message.error(t("canvas.project.deleteSaveFailed"));
                }
            },
        });
    };

    const mode = searchParams.get("mode");
    const agentMode = mode === "new" || mode === "recent" || mode === "choose";
    const agentQuery = agentMode ? `?${searchParams.toString()}` : "";
    const enterProject = (id: string) => {
        const agentHash = hasAgentUrlBootstrap(window.location.hash) ? window.location.hash : "";
        navigate(`/canvas/${id}${agentQuery}${agentHash}`, { replace: Boolean(agentHash) });
    };
    const createAndEnter = () => enterProject(createProject(t("canvas.defaultTitle", { count: projects.length + 1 })));
    const importCanvas = async (file?: File) => {
        if (!file) return;
        try {
            const zip = await readZip(file);
            const projectFile = zip.get("projects.json");
            if (!projectFile) throw new Error("missing projects.json");
            const data = JSON.parse(await projectFile.text()) as CanvasExportFile;
            await Promise.all(
                data.projects.flatMap((project) =>
                    project.files.map(async (item) => {
                        const blob = zip.get(item.path);
                        if (!blob) return;
                        const typedBlob = blob.type ? blob : blob.slice(0, blob.size, item.mimeType);
                        await (item.storageKey.startsWith("image:") ? setImageBlob(item.storageKey, typedBlob) : setMediaBlob(item.storageKey, typedBlob));
                    }),
                ),
            );
            data.projects.forEach((item) => importProject(item.project));
            try {
                await useCanvasStore.getState().confirmSave();
                message.success(t("canvas.imported", { count: data.projects.length }));
            } catch {
                message.error(t("canvas.importSaveFailed"));
            }
        } catch {
            message.error(t("canvas.importFailed"));
        } finally {
            if (inputRef.current) inputRef.current.value = "";
        }
    };

    useEffect(() => {
        if (!hydrated || autoOpenRef.current || (mode !== "new" && mode !== "recent")) return;
        autoOpenRef.current = true;
        enterProject(mode === "new" ? createProject(t("canvas.defaultTitle", { count: projects.length + 1 })) : projects[0]?.id || createProject(t("canvas.defaultTitle", { count: projects.length + 1 })));
    }, [createProject, hydrated, mode, projects, t]);

    if (hydrated && (mode === "new" || mode === "recent")) return <main className="flex h-full items-center justify-center bg-background typ-caption text-muted-foreground">{t("canvas.opening")}</main>;

    const headerPillClass =
        "inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-border/70 bg-[var(--surface-card)] px-3 text-xs font-medium text-foreground transition-colors hover:bg-[var(--surface-card-hover)] disabled:cursor-not-allowed disabled:opacity-50";
    const headerIconClass =
        "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--surface-card-hover)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50";

    const nextViewMode: LibraryViewMode = viewMode === "grid" ? "list" : "grid";
    const showCreateCard = !showTrash && !keyword.trim() && viewMode === "grid";

    return (
        <PageShell wide>
            <main className="min-h-0 flex-1 overflow-y-auto">
                <div className="pb-8">
                    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-5">
                        <div className="flex min-w-0 items-center gap-2.5">
                            {showTrash ? (
                                <h1 className="typ-heading text-foreground">{t("canvas.trash.title")}</h1>
                            ) : folderFilter ? (
                                <div className="flex min-w-0 items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setFolderFilter(undefined)}
                                        className="cursor-pointer text-base font-semibold text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        {t("canvas.allProjects")}
                                    </button>
                                    <span className="text-muted-foreground">/</span>
                                    <h1 className="inline-flex min-w-0 items-center gap-1.5 truncate text-base font-semibold text-foreground">
                                        <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                                        <span className="truncate">{folderFilter}</span>
                                    </h1>
                                </div>
                            ) : (
                                <h1 className="text-base font-semibold text-foreground">{t("canvas.allProjects")}</h1>
                            )}
                            <div className="hidden sm:block">
                                <SnapshotStorageStatus kind="projects" />
                            </div>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            {!showTrash ? (
                                <>
                                    {searchExpanded || keyword ? (
                                        <Input
                                            autoFocus
                                            allowClear
                                            size="small"
                                            aria-label={t("canvas.projectSearch")}
                                            placeholder={t("canvas.projectSearch")}
                                            className="!h-8 !w-48"
                                            prefix={<Search className="size-3.5 text-muted-foreground" />}
                                            value={keyword}
                                            onChange={(event) => setKeyword(event.target.value)}
                                            onBlur={() => {
                                                if (!keyword.trim()) setSearchExpanded(false);
                                            }}
                                            onKeyDown={(event) => {
                                                if (event.key === "Escape") {
                                                    setKeyword("");
                                                    setSearchExpanded(false);
                                                }
                                            }}
                                        />
                                    ) : (
                                        <Tooltip title={t("canvas.projectSearch")} mouseEnterDelay={0.2}>
                                            <button
                                                type="button"
                                                disabled={!hydrated}
                                                className={headerIconClass}
                                                onClick={() => setSearchExpanded(true)}
                                                aria-label={t("canvas.projectSearch")}
                                            >
                                                <Search aria-hidden className="size-4" />
                                            </button>
                                        </Tooltip>
                                    )}

                                    {projects.length > 0 ? (
                                        <>
                                            <Dropdown
                                                trigger={["click"]}
                                                placement="bottomRight"
                                                menu={{
                                                    items: PROJECT_SORT_OPTIONS.map((value) => ({
                                                        key: value,
                                                        icon: sortOrder === value ? <Check className="size-3.5" /> : <span className="inline-block size-3.5" />,
                                                        label: t(`canvas.sort.${value}`),
                                                        onClick: () => setSortOrder(value),
                                                    })),
                                                }}
                                            >
                                                <Tooltip title={t("canvas.sortLabel")} mouseEnterDelay={0.2}>
                                                    <button
                                                        type="button"
                                                        disabled={!hydrated}
                                                        className={headerIconClass}
                                                        aria-label={t("canvas.sortLabel")}
                                                    >
                                                        <ArrowUpDown aria-hidden className="size-4" />
                                                    </button>
                                                </Tooltip>
                                            </Dropdown>
                                            <Tooltip title={t(`canvas.viewMode.${nextViewMode}`)} mouseEnterDelay={0.2}>
                                                <button
                                                    type="button"
                                                    disabled={!hydrated}
                                                    className={headerIconClass}
                                                    onClick={() => {
                                                        setViewMode(nextViewMode);
                                                        writeViewMode(VIEW_MODE_KEY, nextViewMode);
                                                    }}
                                                    aria-label={t(`canvas.viewMode.${nextViewMode}`)}
                                                >
                                                    {viewMode === "grid" ? <List aria-hidden className="size-4" /> : <LayoutGrid aria-hidden className="size-4" />}
                                                </button>
                                            </Tooltip>
                                        </>
                                    ) : null}

                                    {viewMode === "list" ? (
                                        <button type="button" disabled={!hydrated} className={headerPillClass} onClick={createAndEnter}>
                                            <Plus aria-hidden className="size-3.5" />
                                            <span>{t("canvas.create")}</span>
                                        </button>
                                    ) : null}
                                    <button type="button" disabled={!hydrated} className={headerPillClass} onClick={() => inputRef.current?.click()}>
                                        <FileUp aria-hidden className="size-3.5" />
                                        <span>{t("canvas.import")}</span>
                                    </button>
                                    <button type="button" disabled={!hydrated} className={headerPillClass} onClick={() => setShowTrash(true)}>
                                        <Trash2 aria-hidden className="size-3.5" />
                                        <span>{trashProjects.length > 0 ? t("canvas.trash.entry", { count: trashProjects.length }) : t("canvas.trash.title")}</span>
                                    </button>
                                    <button type="button" disabled={!hydrated} className={headerPillClass} onClick={() => setFolderModalOpen(true)}>
                                        <FolderPlus aria-hidden className="size-3.5" />
                                        <span>{t("canvas.newFolder")}</span>
                                    </button>
                                </>
                            ) : (
                                <>
                                    {trashProjects.length ? (
                                        <Button danger size="small" disabled={!hydrated} icon={<Trash2 className="size-3.5" />} onClick={emptyTrash}>
                                            {t("canvas.trash.emptyTrash")}
                                        </Button>
                                    ) : null}
                                    <button type="button" disabled={!hydrated} className={headerPillClass} onClick={() => setShowTrash(false)}>
                                        <ArrowLeft aria-hidden className="size-3.5" />
                                        <span>{t("canvas.trash.backToLibrary")}</span>
                                    </button>
                                </>
                            )}
                        </div>
                    </header>

                    {!showTrash && visibleSelectedIds.length > 0 ? (
                        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/50 bg-[var(--surface-card)] px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-3">
                                <span className="text-sm font-medium text-foreground">{t("canvas.selectedCount", { count: visibleSelectedIds.length })}</span>
                                <button
                                    type="button"
                                    className="cursor-pointer text-xs text-muted-foreground transition hover:text-foreground"
                                    onClick={() => toggleSelectAllVisible(!allVisibleSelected)}
                                >
                                    {t(allVisibleSelected ? "canvas.clearSelection" : "canvas.selectAllVisible")}
                                </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                {folderNames.length > 0 ? (
                                    <Select
                                        mode="tags"
                                        size="small"
                                        aria-label={t("canvas.moveToFolder")}
                                        className="min-w-36"
                                        maxTagCount={1}
                                        placeholder={t("canvas.moveToFolder")}
                                        value={batchFolder}
                                        onChange={(folders) => {
                                            setBatchFolder(folders.slice(-1));
                                            if (folders.length) void moveSelectedToFolder(folders.at(-1));
                                            else void moveSelectedToFolder();
                                        }}
                                        options={folderNames.map((folder) => ({ value: folder, label: folder }))}
                                        suffixIcon={<Folder className="size-3.5" />}
                                    />
                                ) : null}
                                <button
                                    type="button"
                                    disabled={!hydrated}
                                    className="focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-[var(--surface-card-hover)] disabled:opacity-50"
                                    onClick={() => {
                                        void exportCanvasProjects(projects.filter((project) => visibleSelectedIds.includes(project.id)), `${t("canvas.title")}-${visibleSelectedIds.length}`)
                                            .then(saveNotice)
                                            .catch((error) => saveNotice({ status: "failed", error }));
                                    }}
                                >
                                    <Download className="size-3.5" />
                                    <span>{t("canvas.project.export")}</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={!hydrated}
                                    className="focus-ring inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-destructive/15 px-3 py-1.5 text-xs font-medium text-destructive transition hover:bg-destructive/25 disabled:opacity-50"
                                    onClick={() => setDeleteIds(visibleSelectedIds)}
                                >
                                    <span>{t("canvas.project.delete")}</span>
                                </button>
                            </div>
                        </div>
                    ) : null}

                    {!hydrated ? (
                        <section className="surface-card flex min-h-64 items-center justify-center">
                            <SnapshotStorageStatus kind="projects" />
                        </section>
                    ) : showTrash ? (
                        <>
                            {unavailableTrashCount ? <p className="mb-3 text-xs text-muted-foreground">{t("canvas.trash.unavailable", { count: unavailableTrashCount })}</p> : null}
                            {trashProjects.length ? (
                                <div className="grid grid-cols-1 gap-4 @min-[480px]/workspace:grid-cols-2 @min-[760px]/workspace:grid-cols-3 @min-[1120px]/workspace:grid-cols-4">
                                    {trashProjects.map((item) => (
                                        <article key={item.id} className="surface-card-interactive flex min-h-40 flex-col justify-between p-4">
                                            <div>
                                                <h2 className="typ-heading line-clamp-1">{item.project!.title}</h2>
                                                <p className="typ-caption mt-2 text-muted-foreground">{t("canvas.project.stats", { nodes: item.project!.nodes.length, connections: item.project!.connections.length })}</p>
                                                <p className="typ-caption mt-1 text-muted-foreground">{t("canvas.trash.deletedAt", { date: new Date(item.deletedAt).toLocaleString() })}</p>
                                            </div>
                                            <div className="mt-5 flex flex-wrap justify-end gap-2">
                                                <Button size="small" icon={<RotateCcw className="size-3.5" />} onClick={() => void restoreProject(item.id)}>{t("canvas.trash.restore")}</Button>
                                                <Button size="small" danger icon={<Trash2 className="size-3.5" />} onClick={() => permanentlyDeleteProject(item.id, item.project!.title)}>{t("canvas.trash.permanentDelete")}</Button>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            ) : (
                                <EmptyState icon={Trash2} title={t("canvas.trash.empty")} />
                            )}
                        </>
                    ) : (
                        <>
                            {!folderFilter && !keyword.trim() && folderCards.length > 0 ? (
                                <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                                    {folderCards.map((folder) => (
                                        <div
                                            key={folder.name}
                                            className="surface-card-interactive group flex items-center gap-2 rounded-xl border border-border/70 px-3 py-2.5 transition hover:bg-[var(--surface-card-hover)]"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => setFolderFilter(folder.name)}
                                                className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-md text-left"
                                            >
                                                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-muted-foreground">
                                                    <Folder className="size-4" />
                                                </span>
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-sm font-medium text-foreground">{folder.name}</span>
                                                    <span className="block text-xs text-muted-foreground">{t("canvas.folderProjectCount", { count: folder.count })}</span>
                                                </span>
                                            </button>
                                            <Dropdown
                                                trigger={["click"]}
                                                menu={{
                                                    items: [
                                                        {
                                                            key: "rename",
                                                            icon: <Pencil className="size-3.5" />,
                                                            label: t("canvas.renameFolder"),
                                                            onClick: () => {
                                                                setRenamingFolder(folder.name);
                                                                setRenameFolderValue(folder.name);
                                                            },
                                                        },
                                                        {
                                                            key: "dissolve",
                                                            danger: true,
                                                            icon: <Trash2 className="size-3.5" />,
                                                            label: t("canvas.dissolveFolder"),
                                                            onClick: () => dissolveFolder(folder.name),
                                                        },
                                                    ],
                                                }}
                                            >
                                                <Button type="text" size="small" shape="circle" icon={<Ellipsis className="size-4" />} aria-label={t("common.more")} />
                                            </Dropdown>
                                        </div>
                                    ))}
                                </div>
                            ) : null}

                            {visibleProjects.length > 0 || showCreateCard ? (
                                viewMode === "list" ? (
                                    <div className="space-y-2">
                                        {visibleProjects.map((project) => (
                                            <CanvasProjectCard key={project.id} project={project} folderNames={folderNames} layout="list" />
                                        ))}
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 gap-x-5 gap-y-7 @min-[480px]/workspace:grid-cols-2 @min-[760px]/workspace:grid-cols-3 @min-[1120px]/workspace:grid-cols-4">
                                        {showCreateCard ? (
                                            <button
                                                type="button"
                                                onClick={createAndEnter}
                                                className="group flex cursor-pointer flex-col text-left"
                                            >
                                                <div className="flex aspect-[16/9] w-full flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-[var(--surface-card)] text-foreground transition-colors group-hover:border-border group-hover:bg-[var(--surface-card-hover)]">
                                                    <Plus aria-hidden className="size-5 text-muted-foreground transition-transform group-hover:scale-110 group-hover:text-foreground" />
                                                    <span className="text-sm font-medium">{t("canvas.startCreating")}</span>
                                                </div>
                                                <span className="mt-2.5 px-0.5 text-xs text-muted-foreground">{t("canvas.startCreatingHint")}</span>
                                            </button>
                                        ) : null}
                                        {visibleProjects.map((project) => (
                                            <CanvasProjectCard
                                                key={project.id}
                                                project={project}
                                                folderNames={folderNames}
                                                layout="grid"
                                                showFolderBadge={!folderFilter}
                                            />
                                        ))}
                                    </div>
                                )
                            ) : (
                                <EmptyState
                                    icon={keyword.trim() ? Search : Folder}
                                    title={t(keyword.trim() ? "canvas.projectNoResults" : "canvas.emptyFolder")}
                                    action={
                                        <Button
                                            onClick={() => {
                                                setKeyword("");
                                                setSearchExpanded(false);
                                                setFolderFilter(undefined);
                                            }}
                                        >
                                            {t("assets.clearFilters")}
                                        </Button>
                                    }
                                />
                            )}
                        </>
                    )}
                </div>

                <Modal
                    title={t("canvas.newFolder")}
                    open={folderModalOpen}
                    okText={t("common.confirm")}
                    cancelText={t("common.cancel")}
                    okButtonProps={{ disabled: !newFolderName.trim() }}
                    onOk={createFolder}
                    onCancel={() => { setFolderModalOpen(false); setNewFolderName(""); }}
                    destroyOnHidden
                >
                    <Input
                        autoFocus
                        maxLength={40}
                        value={newFolderName}
                        placeholder={t("canvas.newFolderPlaceholder")}
                        onChange={(event) => setNewFolderName(event.target.value)}
                        onPressEnter={createFolder}
                    />
                </Modal>
                <Modal
                    title={t("canvas.renameFolder")}
                    open={Boolean(renamingFolder)}
                    okText={t("common.confirm")}
                    cancelText={t("common.cancel")}
                    okButtonProps={{ disabled: !renameFolderValue.trim() }}
                    onOk={() => void renameFolder()}
                    onCancel={() => setRenamingFolder(null)}
                    destroyOnHidden
                >
                    <Input
                        autoFocus
                        maxLength={40}
                        value={renameFolderValue}
                        placeholder={t("canvas.newFolderPlaceholder")}
                        onChange={(event) => setRenameFolderValue(event.target.value)}
                        onPressEnter={() => void renameFolder()}
                    />
                </Modal>
                <input ref={inputRef} type="file" accept="application/zip,.zip" className="hidden" onChange={(event) => void importCanvas(event.target.files?.[0])} />
                <CanvasDeleteProjectsDialog />
            </main>
        </PageShell>
    );
}
