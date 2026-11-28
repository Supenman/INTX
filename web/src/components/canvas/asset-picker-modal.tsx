import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, Empty, Input, Modal, Pagination } from "antd";
import { Check, Search } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";
import { getImagePreviewRevision, subscribeImagePreviews } from "@/services/image-storage";
import { assetCoverUrl, useAssetStore, type Asset } from "@/stores/use-asset-store";

export type InsertAssetPayload =
    | { kind: "text"; content: string; title: string }
    | { kind: "image"; dataUrl: string; title: string; storageKey?: string }
    | { kind: "video"; url: string; title: string; storageKey?: string; width?: number; height?: number };

type Props = {
    open: boolean;
    onInsert: (payloads: InsertAssetPayload[]) => Promise<void>;
    onClose: () => void;
};

const PAGE_SIZE = 8;
const kindOptions = ["all", "image", "video", "text"] as const;

export function AssetPickerModal({ open, onInsert, onClose }: Props) {
    const [inserting, setInserting] = useState(false);
    return (
        <Modal
            open={open}
            onCancel={() => {
                if (!inserting) onClose();
            }}
            closable={!inserting}
            footer={null}
            width={880}
            centered
            destroyOnHidden
            styles={{
                container: { padding: 0, overflow: "hidden", borderRadius: "var(--r-xl)" },
                body: { padding: 0 },
            }}
        >
            {open && (
                <MyAssetsTab
                    inserting={inserting}
                    onClose={onClose}
                    onInsert={async (payloads) => {
                        setInserting(true);
                        try {
                            await onInsert(payloads);
                        } finally {
                            setInserting(false);
                        }
                    }}
                />
            )}
        </Modal>
    );
}

function PickerCard({ title, kind, cover, selected, onClick }: { title: string; kind: string; cover: string; selected: boolean; onClick: () => void }) {
    const { t } = useTranslation();
    return (
        <button
            type="button"
            className={cn(
                "group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--surface-sunken)] text-left transition",
                selected ? "border-foreground/60 ring-1 ring-foreground/40" : "border-border/50 hover:border-border",
            )}
            onClick={onClick}
            aria-pressed={selected}
        >
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-[var(--surface-card)]">
                {cover ? (
                    <img src={cover} alt={title} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                ) : (
                    <div className="flex size-full items-center justify-center p-3 text-center text-xs leading-5 text-muted-foreground">{title}</div>
                )}
                <span className="absolute left-2 top-2 rounded-md bg-background/75 px-1.5 py-0.5 text-[length:var(--fs-label)] font-medium text-foreground backdrop-blur-sm">
                    {t(`assets.kinds.${kind}`)}
                </span>
                {selected ? (
                    <span aria-hidden className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-foreground text-background shadow-sm">
                        <Check className="size-3.5" />
                    </span>
                ) : null}
            </div>
            <div className="px-2.5 py-2">
                <div className="truncate text-xs font-semibold text-foreground" title={title}>
                    {title}
                </div>
            </div>
        </button>
    );
}

function MyAssetsTab({ inserting, onInsert, onClose }: Pick<Props, "onInsert" | "onClose"> & { inserting: boolean }) {
    const { t } = useTranslation();
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision);
    const assets = useAssetStore((state) => state.assets);
    const [keyword, setKeyword] = useState("");
    const [kindFilter, setKindFilter] = useState<string>("all");
    const [page, setPage] = useState(1);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [insertFailed, setInsertFailed] = useState(false);
    const selectedAssets = [...selectedIds].flatMap((id) => assets.find((asset) => asset.id === id) ?? []);

    const filtered = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        return assets
            .filter((a) => a.kind === "text" || a.kind === "image" || a.kind === "video")
            .filter((a) => kindFilter === "all" || a.kind === kindFilter)
            .filter((a) => !query || [a.title, ...(a.tags || [])].join(" ").toLowerCase().includes(query));
    }, [assets, keyword, kindFilter]);

    const visible = useMemo(() => filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [filtered, page]);

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
        setPage((v) => Math.min(v, maxPage));
    }, [filtered.length]);

    const handleInsert = async () => {
        if (inserting || !selectedAssets.length) return;
        setInsertFailed(false);
        try {
            await onInsert(selectedAssets.map(toInsertPayload));
        } catch {
            setInsertFailed(true);
        }
    };

    const startIdx = filtered.length ? (page - 1) * PAGE_SIZE + 1 : 0;
    const endIdx = Math.min(filtered.length, page * PAGE_SIZE);

    return (
        <div className="flex h-[540px] flex-col bg-[var(--surface-card)] text-foreground">
            {/* Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-5 py-3.5 pr-12">
                <div className="flex items-center gap-2.5">
                    <span className="text-sm font-semibold text-foreground">{t("canvas.assetPicker.title")}</span>
                </div>
                <Input
                    className="w-64"
                    prefix={<Search className="size-3.5 text-muted-foreground" />}
                    placeholder={t("canvas.assetPicker.search")}
                    value={keyword}
                    allowClear
                    onChange={(e) => {
                        setPage(1);
                        setKeyword(e.target.value);
                    }}
                />
                <span className="text-xs text-muted-foreground" aria-live="polite">
                    {t("canvas.assetPicker.selected", { count: selectedAssets.length })}
                </span>
            </div>

            {/* Two-column Content */}
            <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[164px_minmax(0,1fr)]">
                {/* Left Filter Sidebar */}
                <aside className="border-b border-border/50 p-3 sm:border-r sm:border-b-0">
                    <div className="px-2 pb-1.5 text-[length:var(--fs-label)] text-muted-foreground">{t("assets.kindFilter")}</div>
                    <div className="flex flex-row gap-1 sm:flex-col">
                        {kindOptions.map((option) => {
                            const active = kindFilter === option;
                            const count = option === "all" ? assets.length : assets.filter((a) => a.kind === option).length;
                            return (
                                <button
                                    key={option}
                                    type="button"
                                    onClick={() => {
                                        setPage(1);
                                        setKindFilter(option);
                                    }}
                                    className={cn(
                                        "flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition",
                                        active ? "bg-[var(--surface-card-hover)] text-foreground" : "text-muted-foreground hover:bg-[var(--surface-sunken)] hover:text-foreground",
                                    )}
                                >
                                    <span>{option === "all" ? t("common.all") : t(`assets.kinds.${option}`)}</span>
                                    <span className="text-[length:var(--fs-label)] opacity-60">{count}</span>
                                </button>
                            );
                        })}
                    </div>
                </aside>

                {/* Right Asset Grid */}
                <div className="flex min-h-0 flex-col justify-between overflow-y-auto p-4">
                    {visible.length ? (
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            {visible.map((asset) => (
                                <PickerCard
                                    key={asset.id}
                                    title={asset.title}
                                    kind={asset.kind}
                                    cover={assetCoverUrl(asset)}
                                    selected={selectedIds.has(asset.id)}
                                    onClick={() => {
                                        if (inserting) return;
                                        setSelectedIds((current) => {
                                            const next = new Set(current);
                                            if (next.has(asset.id)) next.delete(asset.id);
                                            else next.add(asset.id);
                                            return next;
                                        });
                                    }}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="flex flex-1 items-center justify-center">
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t("canvas.assetPicker.empty")} />
                        </div>
                    )}

                    {filtered.length > PAGE_SIZE ? (
                        <div className="mt-4 flex items-center justify-end gap-3 text-xs text-muted-foreground">
                            <span>
                                {startIdx}-{endIdx} / {filtered.length}
                            </span>
                            <Pagination size="small" current={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} showSizeChanger={false} />
                        </div>
                    ) : null}
                </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-border/60 bg-[var(--surface-sunken)]/40 px-5 py-3">
                {insertFailed && (
                    <p role="alert" className="mr-auto text-xs text-destructive">
                        {t("canvas.assetPicker.insertFailed")}
                    </p>
                )}
                <Button onClick={onClose} disabled={inserting}>
                    {t("common.cancel")}
                </Button>
                <Button type="primary" icon={<Check className="size-3.5" />} disabled={!selectedAssets.length} loading={inserting} onClick={() => void handleInsert()}>
                    {t("canvas.assetPicker.insertSelected")}
                </Button>
            </div>
        </div>
    );
}

function toInsertPayload(asset: Asset): InsertAssetPayload {
    if (asset.kind === "text") return { kind: "text", content: asset.data.content, title: asset.title };
    if (asset.kind === "video") return { kind: "video", url: asset.data.url, storageKey: asset.data.storageKey, title: asset.title, width: asset.data.width, height: asset.data.height };
    return { kind: "image", dataUrl: asset.data.dataUrl, storageKey: asset.data.storageKey, title: asset.title };
}
