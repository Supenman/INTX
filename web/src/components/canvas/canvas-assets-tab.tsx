import { memo, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { App, Empty } from "antd";
import { FileText, Plus, Search, Upload, Video } from "lucide-react";
import { useTranslation } from "react-i18next";

import { SnapshotStorageStatus } from "@/components/layout/snapshot-storage-status";
import type { CanvasTheme } from "@/lib/canvas-theme";
import { uploadMediaFile } from "@/services/file-storage";
import { getImagePreviewRevision, subscribeImagePreviews, uploadImage } from "@/services/image-storage";
import { assetCoverUrl, useAssetStore, type Asset } from "@/stores/use-asset-store";

import type { InsertAssetPayload } from "./asset-picker-modal";

function buildInsertPayload(asset: Asset): InsertAssetPayload {
    if (asset.kind === "text") return { kind: "text", content: asset.data.content, title: asset.title };
    if (asset.kind === "video") return { kind: "video", url: asset.data.url, storageKey: asset.data.storageKey, title: asset.title, width: asset.data.width, height: asset.data.height };
    return { kind: "image", dataUrl: asset.data.dataUrl, storageKey: asset.data.storageKey, title: asset.title };
}

export const CanvasAssetsTab = memo(function CanvasAssetsTab({ onInsert, theme }: { onInsert: (payload: InsertAssetPayload) => void; theme: CanvasTheme }) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const hydrated = useAssetStore((state) => state.hydrated);
    const assets = useAssetStore((state) => state.assets);
    const addAsset = useAssetStore((state) => state.addAsset);
    const [keyword, setKeyword] = useState("");
    const [uploading, setUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const filtered = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        return assets.filter((asset) => !query || [asset.title, ...(asset.tags || [])].join(" ").toLowerCase().includes(query));
    }, [assets, keyword]);

    const handleFiles = async (fileList: FileList | null) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        setUploading(true);
        const hide = message.loading(t("canvas.sidePanel.addingAssets"), 0);
        let added = 0;
        try {
            for (const file of files) {
                if (file.type.startsWith("image/")) {
                    const image = await uploadImage(file);
                    addAsset({ kind: "image", title: file.name || t("assets.kinds.image"), coverUrl: image.url, tags: [], data: { dataUrl: image.url, storageKey: image.storageKey, width: image.width, height: image.height, bytes: image.bytes, mimeType: image.mimeType } });
                    added += 1;
                } else if (file.type.startsWith("video/")) {
                    const media = await uploadMediaFile(file, "video");
                    addAsset({ kind: "video", title: file.name || t("assets.kinds.video"), coverUrl: "", tags: [], data: { url: media.url, storageKey: media.storageKey, width: media.width || 0, height: media.height || 0, bytes: media.bytes, mimeType: media.mimeType } });
                    added += 1;
                }
            }
            if (added) {
                await useAssetStore.getState().confirmSave();
                message.success(t("canvas.sidePanel.addedAssets", { count: added }));
            } else message.warning(t("canvas.sidePanel.mediaOnly"));
        } catch (error) {
            console.error(error);
            message.error(t(added ? "canvas.sidePanel.addSaveFailed" : "canvas.sidePanel.addFailed"));
        } finally {
            hide();
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    if (!hydrated) return <div className="px-2 py-4"><SnapshotStorageStatus kind="assets" /></div>;

    return (
        <div className="flex h-full flex-col gap-2.5">
            <div className="flex items-center gap-1.5">
                <label
                    className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-xl border px-2.5 text-xs"
                    style={{ background: theme.node.fill, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <Search className="size-3.5 shrink-0 opacity-55" aria-hidden />
                    <input
                        type="text"
                        value={keyword}
                        onChange={(e) => setKeyword(e.target.value)}
                        placeholder={t("canvas.sidePanel.searchAssets")}
                        className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                    />
                </label>
                <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    title={t("canvas.sidePanel.add")}
                    aria-label={t("canvas.sidePanel.add")}
                    className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl border transition hover:bg-[var(--surface-card-hover)] disabled:opacity-50"
                    style={{ background: theme.node.fill, borderColor: theme.toolbar.border, color: theme.node.text }}
                >
                    <Upload className="size-3.5" />
                </button>
                <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
            </div>

            <div className="thin-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {filtered.length ? (
                    filtered.map((asset) => (
                        <div
                            key={asset.id}
                            draggable
                            onDragStart={(e) => {
                                e.dataTransfer.setData("application/x-intx-asset", JSON.stringify(buildInsertPayload(asset)));
                                e.dataTransfer.effectAllowed = "copy";
                            }}
                            className="group flex shrink-0 cursor-grab items-center gap-2.5 rounded-xl border px-2.5 py-2.5 transition hover:bg-[var(--surface-card-hover)] active:cursor-grabbing"
                            style={{ background: theme.node.fill, borderColor: theme.toolbar.border }}
                        >
                            <AssetThumb asset={asset} theme={theme} />
                            <span className="min-w-0 flex-1 truncate text-xs font-semibold" style={{ color: theme.node.text }} title={asset.title}>
                                {asset.title}
                            </span>
                            <button
                                type="button"
                                onClick={() => onInsert(buildInsertPayload(asset))}
                                aria-label={t("canvas.sidePanel.inserted")}
                                title={t("canvas.sidePanel.inserted")}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full transition hover:scale-105"
                                style={{ background: theme.toolbar.activeBg, color: theme.node.text }}
                            >
                                <Plus className="size-3.5" />
                            </button>
                        </div>
                    ))
                ) : (
                    <div className="flex h-full min-h-40 items-center justify-center">
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("canvas.sidePanel.noAssets")} />
                    </div>
                )}
            </div>
        </div>
    );
});

function AssetThumb({ asset, theme }: { asset: Asset; theme: CanvasTheme }) {
    const cover = assetCoverUrl(asset);
    return (
        <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
            {cover ? (
                <img src={cover} alt="" className="size-full object-cover" />
            ) : asset.kind === "video" ? (
                <Video className="size-4 opacity-60" />
            ) : (
                <FileText className="size-4 opacity-60" />
            )}
        </div>
    );
}
