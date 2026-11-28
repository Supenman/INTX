import { LayoutGrid, List, Plus, Search, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Checkbox, Form, Input, Modal, Pagination, Segmented, Select, Space, Tag, Typography } from "antd";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { AssetCard, AssetDrawer } from "@/components/assets/asset-card";
import { AssetListRow } from "@/components/assets/asset-list-row";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { useCopyText } from "@/hooks/use-copy-text";
import { useSaveFile, useSaveNotice } from "@/hooks/use-save-file";
import { buildCanvasNodeFromAsset, collectAssetTagCounts } from "@/lib/assets/asset-library";
import { readViewMode, writeViewMode, type LibraryViewMode } from "@/lib/canvas/project-library";
import { formatBytes, readFileAsDataUrl } from "@/lib/image-utils";
import { getMediaBlob, uploadMediaFile } from "@/services/file-storage";
import { getImageBlob, uploadImage } from "@/services/image-storage";
import { cn } from "@/lib/utils";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useAssetStore, type Asset, type AssetKind, type ImageAsset } from "@/stores/use-asset-store";
import { exportAssets, readAssetPackage } from "./asset-transfer";
import { SnapshotStorageStatus } from "@/components/layout/snapshot-storage-status";

type AssetFormValues = {
    kind: AssetKind;
    title: string;
    coverUrl: string;
    tags: string[];
    source?: string;
    note?: string;
    content?: string;
};

type ImageDraft = ImageAsset["data"] | null;

const kindOptions = ["all", "text", "image", "video"] as const;
const sortOptions = ["recent", "oldest", "name"] as const;
const VIEW_MODE_KEY = "intx.assets.viewMode";

export default function AssetsPage() {
    const { message } = App.useApp();
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const copyText = useCopyText();
    const saveFileWithNotice = useSaveFile();
    const saveNotice = useSaveNotice();
    const [form] = Form.useForm<AssetFormValues>();
    const coverInputRef = useRef<HTMLInputElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const assetInputRef = useRef<HTMLInputElement>(null);
    const hydrated = useAssetStore((state) => state.hydrated);
    const assets = useAssetStore((state) => state.assets);
    const addAsset = useAssetStore((state) => state.addAsset);
    const updateAsset = useAssetStore((state) => state.updateAsset);
    const removeAsset = useAssetStore((state) => state.removeAsset);
    const [keyword, setKeyword] = useState("");
    const [kindFilter, setKindFilter] = useState<AssetKind | "all">("all");
    const [tagFilter, setTagFilter] = useState<string | null>(null);
    const [sortOrder, setSortOrder] = useState<(typeof sortOptions)[number]>("recent");
    const [viewMode, setViewMode] = useState<LibraryViewMode>(() => readViewMode(VIEW_MODE_KEY, "grid"));
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(16);
    const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
    const [isAssetOpen, setIsAssetOpen] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const previewAsset = assets.find((asset) => asset.id === searchParams.get("asset")) ?? null;
    const [closingPreviewAsset, setClosingPreviewAsset] = useState<Asset | null>(null);
    const previewTriggerRef = useRef<HTMLElement | null>(null);
    const setPreviewAsset = (asset: Asset | null) => {
        const next = new URLSearchParams(searchParams);
        if (asset) next.set("asset", asset.id);
        else next.delete("asset");
        setSearchParams(next, { replace: true });
    };
    const [deletingAssets, setDeletingAssets] = useState<Asset[]>([]);
    const deleteInFlight = useRef(false);
    const [deletePending, setDeletePending] = useState(false);
    const [exportPending, setExportPending] = useState(false);
    const [draggingFiles, setDraggingFiles] = useState(false);
    const [formKind, setFormKind] = useState<AssetKind>("text");
    const [imageDraft, setImageDraft] = useState<ImageDraft>(null);
    const coverUrl = Form.useWatch("coverUrl", form) || "";
    const title = Form.useWatch("title", form) || "";
    const tags = Form.useWatch("tags", form) || [];
    const content = Form.useWatch("content", form) || "";
    const validAssets = useMemo(() => assets.filter((asset) => asset.kind === "text" || asset.kind === "image" || asset.kind === "video"), [assets]);
    const kindCounts = useMemo(() => {
        const counts = { all: validAssets.length, text: 0, image: 0, video: 0 };
        for (const asset of validAssets) counts[asset.kind]++;
        return counts;
    }, [validAssets]);
    const availableTags = useMemo(() => collectAssetTagCounts(validAssets, kindFilter), [validAssets, kindFilter]);
    useEffect(() => {
        if (tagFilter && !availableTags.some((item) => item.tag === tagFilter)) {
            setTagFilter(null);
        }
    }, [availableTags, tagFilter]);
    const filteredAssets = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        return validAssets.filter((asset) => {
            if (kindFilter !== "all" && asset.kind !== kindFilter) return false;
            if (tagFilter && !(asset.tags || []).some((tag) => tag.trim() === tagFilter)) return false;
            if (!query) return true;
            return assetSearchText(asset).includes(query);
        }).sort((a, b) => {
            if (sortOrder === "name") return a.title.localeCompare(b.title, i18n.resolvedLanguage);
            const byDate = Date.parse(b.createdAt) - Date.parse(a.createdAt);
            return sortOrder === "oldest" ? -byDate : byDate;
        });
    }, [validAssets, keyword, kindFilter, tagFilter, sortOrder, i18n.resolvedLanguage]);

    const selectedAssets = useMemo(() => filteredAssets.filter((asset) => selectedIds.has(asset.id)), [filteredAssets, selectedIds]);

    const visibleAssets = useMemo(() => {
        const start = (page - 1) * pageSize;
        return filteredAssets.slice(start, start + pageSize);
    }, [filteredAssets, page, pageSize]);

    const hasFilter = Boolean(keyword.trim()) || kindFilter !== "all" || Boolean(tagFilter);
    const allVisibleSelected = visibleAssets.length > 0 && visibleAssets.every((asset) => selectedIds.has(asset.id));
    const setAssetsSelected = (items: Asset[], checked: boolean) => {
        setSelectedIds((current) => {
            const next = new Set(current);
            for (const asset of items) {
                if (checked) next.add(asset.id);
                else next.delete(asset.id);
            }
            return next;
        });
    };

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(filteredAssets.length / pageSize));
        setPage((value) => Math.min(value, maxPage));
    }, [filteredAssets.length, pageSize]);

    const openAssetInNewCanvas = async (asset: Asset) => {
        try {
            const canvasStore = useCanvasStore.getState();
            if (!canvasStore.hydrated) await canvasStore.load();
            const node = buildCanvasNodeFromAsset(asset);
            const projectId = useCanvasStore.getState().importProject({
                title: asset.title || t("assets.untitled"),
                nodes: [node],
                connections: [],
            });
            await useCanvasStore.getState().confirmSave();
            navigate(`/canvas/${projectId}`);
        } catch {
            message.error(t("assets.saveFailed"));
        }
    };

    const openCreate = () => {
        setEditingAsset(null);
        setImageDraft(null);
        setFormKind("text");
        form.setFieldsValue({ kind: "text", title: "", coverUrl: "", tags: [], source: t("assets.manual"), note: "", content: "" });
        setIsAssetOpen(true);
    };

    const openEdit = (asset: Asset) => {
        setEditingAsset(asset);
        setFormKind(asset.kind);
        setImageDraft(asset.kind === "image" ? asset.data : null);
        form.setFieldsValue({
            kind: asset.kind,
            title: asset.title,
            coverUrl: asset.coverUrl,
            tags: asset.tags || [],
            source: asset.source,
            note: asset.note,
            content: asset.kind === "text" ? asset.data.content : "",
        });
        setIsAssetOpen(true);
    };

    const saveAsset = async () => {
        const values = await form.validateFields();
        const base = {
            title: values.title.trim(),
            coverUrl: values.coverUrl?.trim() || (values.kind === "image" && imageDraft ? imageDraft.dataUrl : ""),
            tags: values.tags || [],
            source: values.source?.trim(),
            note: values.note?.trim(),
            metadata: editingAsset?.metadata || { source: "manual" },
        };

        if (values.kind === "text") {
            const asset = { ...base, kind: "text" as const, data: { content: (values.content || "").trim() } };
            editingAsset ? updateAsset(editingAsset.id, asset) : addAsset(asset);
        } else {
            if (!imageDraft) {
                message.error(t("assets.selectImage"));
                return;
            }
            const asset = { ...base, kind: "image" as const, data: imageDraft };
            editingAsset ? updateAsset(editingAsset.id, asset) : addAsset(asset);
        }

        try {
            await useAssetStore.getState().confirmSave();
            message.success(editingAsset ? t("assets.updated") : t("assets.saved"));
            setIsAssetOpen(false);
        } catch {
            message.error(t("assets.saveFailed"));
        }
    };

    const readCoverFile = async (file?: File) => {
        if (!file) return;
        const dataUrl = await readFileAsDataUrl(file);
        form.setFieldValue("coverUrl", dataUrl);
    };

    const readImageFile = async (file?: File) => {
        if (!file || !file.type.startsWith("image/")) return;
        const image = await uploadImage(file);
        const draft = { dataUrl: image.url, storageKey: image.storageKey, width: image.width, height: image.height, bytes: image.bytes, mimeType: image.mimeType };
        setImageDraft(draft);
        if (!form.getFieldValue("coverUrl")) form.setFieldValue("coverUrl", draft.dataUrl);
        if (!form.getFieldValue("title")) form.setFieldValue("title", file.name);
    };

    const copyAssetText = async (asset: Asset) => {
        if (asset.kind !== "text") return;
        copyText(asset.data.content, t("assets.textCopied"));
    };

    const downloadImage = async (asset: Asset) => {
        if (asset.kind !== "image" && asset.kind !== "video") return;
        try {
            const blob = await readAssetMediaBlob(asset);
            if (!blob) {
                message.error(t("assets.downloadFailed"));
                return;
            }
            const ext = asset.data.mimeType?.split("/")[1]?.split("+")[0] || (asset.kind === "video" ? "mp4" : "png");
            await saveFileWithNotice(blob, `${asset.title || "asset"}.${ext}`);
        } catch {
            message.error(t("assets.downloadFailed"));
        }
    };

    const exportAssetSelection = async (items: Asset[]) => {
        if (exportPending) return;
        if (!items.length) {
            message.warning(t("assets.noneToExport"));
            return;
        }
        setExportPending(true);
        try {
            saveNotice(await exportAssets(items, t("assets.packageName")));
        } catch (error) {
            console.error(error);
            message.error(t("common.saveFailed"));
        } finally {
            setExportPending(false);
        }
    };

    const importAssetZip = async (file?: File) => {
        if (!file) return;
        try {
            const importedAssets = await readAssetPackage(file);
            importedAssets.forEach((asset) => {
                const payload = { ...asset } as Record<string, unknown>;
                delete payload.id;
                delete payload.createdAt;
                delete payload.updatedAt;
                addAsset(payload as Parameters<typeof addAsset>[0]);
            });
            try {
                await useAssetStore.getState().confirmSave();
                message.success(t("assets.imported", { count: importedAssets.length }));
            } catch {
                message.error(t("assets.importSaveFailed"));
            }
        } catch {
            message.error(t("assets.importFailed"));
        } finally {
            if (assetInputRef.current) assetInputRef.current.value = "";
        }
    };

    const confirmDelete = async () => {
        if (!deletingAssets.length || deleteInFlight.current) return;
        deleteInFlight.current = true;
        setDeletePending(true);
        try {
            const existingIds = new Set(useAssetStore.getState().assets.map((asset) => asset.id));
            for (const asset of deletingAssets) {
                if (existingIds.has(asset.id)) removeAsset(asset.id);
            }
            await useAssetStore.getState().confirmSave();
            message.success(deletingAssets.length === 1 ? t("assets.deleted") : t("assets.batchDeleted", { count: deletingAssets.length }));
            setAssetsSelected(deletingAssets, false);
            setDeletingAssets([]);
        } catch {
            message.error(t("assets.deleteSaveFailed"));
        } finally {
            deleteInFlight.current = false;
            setDeletePending(false);
        }
    };

    const handleDropFiles = async (fileList: FileList | null) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        const zipFile = files.find((file) => file.name.toLowerCase().endsWith(".zip"));
        if (zipFile && files.length === 1) {
            await importAssetZip(zipFile);
            return;
        }
        const hide = message.loading(t("assets.dropUploading"), 0);
        let added = 0;
        try {
            for (const file of files) {
                const baseTitle = file.name.replace(/\.[^.]+$/, "") || file.name;
                if (file.type.startsWith("image/")) {
                    const image = await uploadImage(file);
                    addAsset({
                        kind: "image",
                        title: baseTitle,
                        coverUrl: image.url,
                        tags: [],
                        source: t("assets.manual"),
                        metadata: { source: "manual" },
                        data: { dataUrl: image.url, storageKey: image.storageKey, width: image.width, height: image.height, bytes: image.bytes, mimeType: image.mimeType },
                    });
                    added += 1;
                } else if (file.type.startsWith("video/")) {
                    const media = await uploadMediaFile(file, "video");
                    addAsset({
                        kind: "video",
                        title: baseTitle,
                        coverUrl: "",
                        tags: [],
                        source: t("assets.manual"),
                        metadata: { source: "manual" },
                        data: { url: media.url, storageKey: media.storageKey, width: media.width || 0, height: media.height || 0, bytes: media.bytes, mimeType: media.mimeType },
                    });
                    added += 1;
                }
            }
            if (added > 0) {
                await useAssetStore.getState().confirmSave();
                message.success(t("assets.dropAdded", { count: added }));
            } else {
                message.warning(t("assets.dropUnsupported"));
            }
        } catch {
            message.error(t(added > 0 ? "assets.importSaveFailed" : "assets.importFailed"));
        } finally {
            hide();
        }
    };

    const toggleTagFilter = (tag: string) => {
        setPage(1);
        setTagFilter((current) => (current === tag ? null : tag));
    };

    if (!hydrated) return <main className="flex h-full items-center justify-center bg-background text-foreground"><SnapshotStorageStatus kind="assets" /></main>;

    return (
        <PageShell wide>
            <main
                className="relative min-h-0 flex-1 overflow-y-auto"
                onDragOver={(event) => {
                    if (event.dataTransfer.types.includes("Files")) {
                        event.preventDefault();
                        if (!draggingFiles) setDraggingFiles(true);
                    }
                }}
                onDragLeave={(event) => {
                    if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setDraggingFiles(false);
                    }
                }}
                onDrop={(event) => {
                    if (!event.dataTransfer.files?.length) return;
                    event.preventDefault();
                    setDraggingFiles(false);
                    void handleDropFiles(event.dataTransfer.files);
                }}
            >
                {draggingFiles ? (
                    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/70 backdrop-blur-md">
                        <div className="rounded-2xl border border-dashed border-border/80 bg-[var(--surface-card)]/90 px-10 py-8 text-center shadow-2xl">
                            <Upload className="mx-auto size-7 text-foreground/80" />
                            <p className="mt-2.5 text-sm font-medium text-foreground">{t("assets.dropHint")}</p>
                        </div>
                    </div>
                ) : null}
                <div>
                    <PageHeader
                        title={t("assets.title")}
                        description={t("assets.description")}
                        actions={
                            <>
                                {validAssets.length > 0 ? (
                                    <Button type="text" loading={exportPending} onClick={() => void exportAssetSelection(validAssets)}>
                                        {t("assets.export")}
                                    </Button>
                                ) : null}
                                <Button type="text" onClick={() => assetInputRef.current?.click()}>
                                    {t("assets.import")}
                                </Button>
                                <Button type="primary" icon={<Plus className="size-4" />} onClick={openCreate}>
                                    {t("assets.add")}
                                </Button>
                            </>
                        }
                    />

                    <div className="workspace-toolbar" role="group" aria-label={t("assets.type")}>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="typ-overline mr-1 text-muted-foreground">{t("assets.type")}</span>
                            {kindOptions.map((option) => (
                                <button
                                    key={option}
                                    type="button"
                                    aria-pressed={kindFilter === option}
                                    className={cn("focus-ring flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm motion-safe:transition-colors", kindFilter === option ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-[var(--surface-card-hover)] hover:text-foreground")}
                                    onClick={() => {
                                        setPage(1);
                                        setKindFilter(option);
                                    }}
                                >
                                    {option === "all" ? t("common.all") : t(`assets.kinds.${option}`)}
                                    <span className="text-xs tabular-nums text-muted-foreground">{kindCounts[option]}</span>
                                </button>
                            ))}
                        </div>

                        <div className="flex w-full flex-wrap items-center gap-2 @min-[760px]/workspace:w-auto">
                            <Input
                                allowClear
                                className="!w-auto min-w-36 flex-1 sm:!w-52"
                                aria-label={t("assets.search")}
                                prefix={<Search className="size-3.5 text-muted-foreground" />}
                                value={keyword}
                                placeholder={t("assets.search")}
                                onChange={(event) => {
                                    setPage(1);
                                    setKeyword(event.target.value);
                                }}
                            />
                            <Select
                                aria-label={t("assets.sortLabel")}
                                className="w-32"
                                value={sortOrder}
                                options={sortOptions.map((value) => ({ value, label: t(`assets.sort.${value}`) }))}
                                onChange={(value) => {
                                    setSortOrder(value);
                                    setPage(1);
                                }}
                            />
                            <Segmented<LibraryViewMode>
                                aria-label={t("assets.viewMode.label")}
                                value={viewMode}
                                onChange={(next) => {
                                    setViewMode(next);
                                    writeViewMode(VIEW_MODE_KEY, next);
                                }}
                                options={[
                                    { value: "grid", icon: <LayoutGrid className="size-3.5" />, title: t("assets.viewMode.grid") },
                                    { value: "list", icon: <List className="size-3.5" />, title: t("assets.viewMode.list") },
                                ]}
                            />
                        </div>
                    </div>

                    {availableTags.length > 0 ? (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("assets.tagFilter")}>
                            <span className="typ-overline mr-1 text-muted-foreground">{t("assets.tagFilter")}</span>
                            <button
                                type="button"
                                aria-pressed={tagFilter === null}
                                onClick={() => {
                                    setPage(1);
                                    setTagFilter(null);
                                }}
                                className={cn(
                                    "focus-ring rounded-md px-2 py-1 text-xs motion-safe:transition-colors",
                                    tagFilter === null ? "bg-accent font-medium text-accent-foreground" : "bg-[var(--surface-sunken)] text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {t("assets.allTags")}
                            </button>
                            {availableTags.slice(0, 16).map((item) => (
                                <button
                                    key={item.tag}
                                    type="button"
                                    aria-pressed={tagFilter === item.tag}
                                    onClick={() => toggleTagFilter(item.tag)}
                                    className={cn(
                                        "focus-ring flex items-center gap-1 rounded-md px-2 py-1 text-xs motion-safe:transition-colors",
                                        tagFilter === item.tag ? "bg-accent font-medium text-accent-foreground" : "bg-[var(--surface-sunken)] text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    <span>{item.tag}</span>
                                    <span className="tabular-nums opacity-70">{item.count}</span>
                                </button>
                            ))}
                        </div>
                    ) : null}

                    {filteredAssets.length > 0 ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                                <Checkbox
                                    checked={allVisibleSelected}
                                    indeterminate={!allVisibleSelected && visibleAssets.some((asset) => selectedIds.has(asset.id))}
                                    disabled={!visibleAssets.length}
                                    onChange={(event) => setAssetsSelected(visibleAssets, event.target.checked)}
                                >
                                    {t("assets.selectPage")}
                                </Checkbox>
                                <span className="text-xs text-muted-foreground">{t("assets.resultCount", { count: filteredAssets.length })}</span>
                            </div>
                            <SnapshotStorageStatus kind="assets" />
                        </div>
                    ) : null}

                    {selectedAssets.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-[var(--surface-card)]/85 px-3.5 py-2 backdrop-blur-sm">
                            <span className="mr-auto text-xs font-medium text-foreground" aria-live="polite">{t("assets.selectedCount", { count: selectedAssets.length })}</span>
                            <Button size="small" type="text" onClick={() => setSelectedIds(new Set())}>{t("assets.clearSelection")}</Button>
                            <Button size="small" loading={exportPending} onClick={() => void exportAssetSelection(selectedAssets)}>{t("assets.exportSelected")}</Button>
                            <Button size="small" danger onClick={() => setDeletingAssets(selectedAssets)}>{t("assets.deleteSelected")}</Button>
                        </div>
                    )}

                    {visibleAssets.length > 0 && (
                        viewMode === "list" ? (
                            <div className="mt-4 space-y-2">
                                {visibleAssets.map((asset) => (
                                    <AssetListRow
                                        key={asset.id}
                                        asset={asset}
                                        selected={selectedIds.has(asset.id)}
                                        onSelect={(checked) => setAssetsSelected([asset], checked)}
                                        onOpen={(trigger) => {
                                            previewTriggerRef.current = trigger;
                                            setPreviewAsset(asset);
                                        }}
                                        onEdit={() => openEdit(asset)}
                                        onCopy={copyAssetText}
                                        onDownload={downloadImage}
                                        onOpenInCanvas={(item) => void openAssetInNewCanvas(item)}
                                        onTagClick={toggleTagFilter}
                                        onDelete={() => setDeletingAssets([asset])}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-4">
                                {visibleAssets.map((asset) => (
                                    <AssetCard
                                        key={asset.id}
                                        asset={asset}
                                        selected={selectedIds.has(asset.id)}
                                        onSelect={(checked) => setAssetsSelected([asset], checked)}
                                        onOpen={(trigger) => {
                                            previewTriggerRef.current = trigger;
                                            setPreviewAsset(asset);
                                        }}
                                        onEdit={() => openEdit(asset)}
                                        onCopy={copyAssetText}
                                        onDownload={downloadImage}
                                        onOpenInCanvas={(item) => void openAssetInNewCanvas(item)}
                                        onTagClick={toggleTagFilter}
                                        onDelete={() => setDeletingAssets([asset])}
                                    />
                                ))}
                            </div>
                        )
                    )}

                    {!visibleAssets.length ? (
                        <EmptyState
                            icon={Search}
                            title={hasFilter ? t("assets.empty") : t("assets.emptyAll")}
                            description={hasFilter ? t("assets.emptyHint") : t("assets.emptyAllHint")}
                            action={hasFilter ? <Button onClick={() => {
                                setKeyword("");
                                setKindFilter("all");
                                setTagFilter(null);
                                setPage(1);
                            }}>{t("assets.clearFilters")}</Button> : <Button type="primary" onClick={openCreate}>{t("assets.add")}</Button>}
                            className="mt-4"
                        />
                    ) : null}

                    {filteredAssets.length > 16 ? (
                        <div className="mt-5 flex justify-center">
                            <Pagination
                                current={page}
                                pageSize={pageSize}
                                total={filteredAssets.length}
                                showSizeChanger
                                pageSizeOptions={[16, 32, 48, 96]}
                                onChange={(nextPage, nextPageSize) => {
                                    setPage(nextPage);
                                    setPageSize(nextPageSize);
                                }}
                            />
                        </div>
                    ) : null}
                </div>
            </main>

            <Modal title={editingAsset ? t("assets.edit") : t("assets.add")} open={isAssetOpen} width={980} onCancel={() => setIsAssetOpen(false)} onOk={() => void saveAsset()} okText={t("common.save")} cancelText={t("common.cancel")} destroyOnHidden>
                <div className="grid gap-6 pt-1 lg:grid-cols-[minmax(0,1fr)_320px]">
                    <Form form={form} layout="vertical" requiredMark={false} initialValues={{ kind: "text", tags: [] }}>
                        <Form.Item name="kind" label={t("assets.type")}>
                            <Select
                                options={[
                                    { label: t("assets.kinds.text"), value: "text" },
                                    { label: t("assets.kinds.image"), value: "image" },
                                ]}
                                onChange={(value) => setFormKind(value)}
                            />
                        </Form.Item>
                        <Form.Item name="title" label={t("assets.fields.title")} rules={[{ required: true, message: t("assets.fields.titleRequired") }]}>
                            <Input size="large" placeholder={t("assets.fields.titlePlaceholder")} />
                        </Form.Item>
                        <Form.Item name="coverUrl" label={t("assets.fields.coverUrl")}>
                            <Space.Compact className="w-full">
                                <Input placeholder={t("assets.fields.coverPlaceholder")} />
                                <Button icon={<Upload className="size-3.5" />} onClick={() => coverInputRef.current?.click()}>
                                    {t("common.upload")}
                                </Button>
                            </Space.Compact>
                        </Form.Item>
                        <Form.Item name="tags" label={t("assets.fields.tags")}>
                            <Select mode="tags" tokenSeparators={[",", "，"]} placeholder={t("assets.fields.tagsPlaceholder")} />
                        </Form.Item>
                        <div className="grid grid-cols-2 gap-4">
                            <Form.Item name="source" label={t("assets.fields.source")}>
                                <Input placeholder={t("assets.fields.sourcePlaceholder")} />
                            </Form.Item>
                            <Form.Item name="note" label={t("assets.fields.note")}>
                                <Input placeholder={t("assets.fields.optional")} />
                            </Form.Item>
                        </div>
                        {formKind === "text" ? (
                            <Form.Item name="content" label={t("assets.fields.textContent")} rules={[{ required: true, message: t("assets.fields.textRequired") }]}>
                                <Input.TextArea rows={8} placeholder={t("assets.fields.textPlaceholder")} />
                            </Form.Item>
                        ) : (
                            <Form.Item label={t("assets.fields.imageContent")} required>
                                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-3.5">
                                    <Button icon={<Upload className="size-4" />} onClick={() => imageInputRef.current?.click()}>
                                        {t("assets.selectImageFile")}
                                    </Button>
                                    {imageDraft ? (
                                        <span className="typ-caption text-muted-foreground">
                                            {imageDraft.width}x{imageDraft.height} · {formatBytes(imageDraft.bytes)}
                                        </span>
                                    ) : (
                                        <span className="typ-caption text-muted-foreground">
                                            {t("assets.noImageSelected")}
                                        </span>
                                    )}
                                </div>
                            </Form.Item>
                        )}
                    </Form>
                    <div className="rounded-xl bg-[var(--surface-sunken)] p-4">
                        <Typography.Text strong>{t("assets.preview")}</Typography.Text>
                        <div className="mt-3 overflow-hidden rounded-lg bg-[var(--surface-card)]">
                            {coverUrl || imageDraft?.dataUrl ? (
                                <img src={coverUrl || imageDraft?.dataUrl} alt="" className="aspect-[4/3] w-full object-cover motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:scale-[1.025] motion-safe:group-focus-visible:scale-[1.025]" />
                            ) : (
                                <div className="line-clamp-6 flex aspect-[4/3] items-center justify-center overflow-hidden bg-[var(--surface-sunken)] p-4 text-center text-xs leading-5 break-words whitespace-pre-wrap text-muted-foreground">{content || t("assets.noCover")}</div>
                            )}
                            <div className="p-4">
                                <Typography.Text strong ellipsis className="block">
                                    {title || t("assets.untitled")}
                                </Typography.Text>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {tags.length ? (
                                        tags.map((tag) => (
                                            <Tag key={tag} className="m-0">
                                                {tag}
                                            </Tag>
                                        ))
                                    ) : (
                                        <Tag className="m-0">{t("assets.untagged")}</Tag>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <input
                    ref={coverInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                        void readCoverFile(event.target.files?.[0]);
                        event.target.value = "";
                    }}
                />
                <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                        void readImageFile(event.target.files?.[0]);
                        event.target.value = "";
                    }}
                />
            </Modal>

            <AssetDrawer asset={previewAsset ?? closingPreviewAsset} open={Boolean(previewAsset)} onClose={() => {
                setClosingPreviewAsset(previewAsset);
                setPreviewAsset(null);
            }} onClosed={() => {
                setClosingPreviewAsset(null);
                const trigger = previewTriggerRef.current;
                previewTriggerRef.current = null;
                if (trigger?.isConnected) trigger.focus({ preventScroll: true });
            }} onCopy={copyAssetText} onDownload={downloadImage} onOpenInCanvas={(item) => void openAssetInNewCanvas(item)} />

            <input ref={assetInputRef} type="file" accept="application/zip,.zip" className="hidden" onChange={(event) => void importAssetZip(event.target.files?.[0])} />

            <Modal destroyOnHidden title={t("assets.deleteTitle")} open={deletingAssets.length > 0} onCancel={() => { if (!deleteInFlight.current) setDeletingAssets([]); }} onOk={confirmDelete} confirmLoading={deletePending} okText={t("common.delete")} okButtonProps={{ danger: true }} cancelText={t("common.cancel")}>
                {deletingAssets.length > 1 ? t("assets.batchDeleteConfirm", { count: deletingAssets.length }) : t("assets.deleteConfirm", { name: deletingAssets[0]?.title })}
            </Modal>
        </PageShell>
    );
}

async function readAssetMediaBlob(asset: Extract<Asset, { kind: "image" | "video" }>) {
    const storageKey = asset.data.storageKey;
    if (storageKey) {
        const stored = asset.kind === "image" ? await getImageBlob(storageKey) : await getMediaBlob(storageKey);
        if (stored) return stored;
    }
    const url = asset.kind === "video" ? asset.data.url : asset.data.dataUrl || asset.coverUrl;
    if (!url) return null;
    const response = await fetch(url);
    return response.ok ? response.blob() : null;
}

function assetSearchText(asset: Asset) {
    return [asset.title, asset.source || "", asset.note || "", (asset.tags || []).join(" "), asset.kind === "text" ? asset.data.content : asset.data.mimeType].join(" ").toLowerCase();
}
