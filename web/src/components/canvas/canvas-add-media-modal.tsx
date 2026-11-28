import { App, Button, Input, Modal, Select } from "antd";
import { CloudUpload, FileText, Image as ImageIcon, Link2, Music2, Video, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { readZip } from "@/lib/zip";

export type OnlineMediaKind = "image" | "video" | "audio";

export type StagedCanvasMediaItem =
    | { id: string; source: "file"; file: File; kind: OnlineMediaKind | "text"; label: string; previewUrl?: string }
    | { id: string; source: "url"; url: string; kind: OnlineMediaKind; label: string; previewUrl?: string };

export function detectCanvasMediaFileKind(file: File): OnlineMediaKind | "text" | null {
    const name = file.name.toLowerCase();
    if (file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(name)) return "image";
    if (file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv)$/i.test(name)) return "video";
    if (file.type.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(name)) return "audio";
    if (
        file.type.startsWith("text/") ||
        file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        /\.(txt|md|markdown|docx)$/i.test(name)
    ) {
        return "text";
    }
    return null;
}

/** Extract clean paragraph text from `.txt`, `.md`, or `.docx` (Word OOXML) without external dependencies. */
export async function extractCanvasTextFromFile(file: File): Promise<string> {
    if (!/\.docx$/i.test(file.name)) {
        return (await file.text()).trim();
    }
    const entries = await readZip(file);
    const docEntry = entries.get("word/document.xml");
    if (!docEntry) return "";
    const xmlText = await docEntry.text();
    const parsed = new DOMParser().parseFromString(xmlText, "application/xml");
    const paragraphs = Array.from(parsed.getElementsByTagName("w:p"));
    if (paragraphs.length) {
        return paragraphs
            .map((p) =>
                Array.from(p.getElementsByTagName("w:t"))
                    .map((node) => node.textContent || "")
                    .join(""),
            )
            .filter((line) => line.trim().length > 0)
            .join("\n\n")
            .trim();
    }
    return (parsed.documentElement?.textContent || "").trim();
}

export function CanvasAddMediaModal({
    open,
    replacingNode = false,
    onConfirm,
    onClose,
}: {
    open: boolean;
    replacingNode?: boolean;
    onConfirm: (items: StagedCanvasMediaItem[]) => Promise<void> | void;
    onClose: () => void;
}) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const previewUrlsRef = useRef<string[]>([]);
    const [items, setItems] = useState<StagedCanvasMediaItem[]>([]);
    const [urlKind, setUrlKind] = useState<OnlineMediaKind>("image");
    const [urlInput, setUrlInput] = useState("");
    const [dragOver, setDragOver] = useState(false);
    const [submitting, setSubmitting] = useState(false);

    const revokeAllPreviews = () => {
        previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
        previewUrlsRef.current = [];
    };

    useEffect(() => {
        if (!open) {
            revokeAllPreviews();
            return;
        }
        setItems([]);
        setUrlKind("image");
        setUrlInput("");
        setDragOver(false);
        setSubmitting(false);
        return () => revokeAllPreviews();
    }, [open]);

    const appendFiles = (fileList: FileList | File[]) => {
        const next: StagedCanvasMediaItem[] = [];
        let skipped = 0;
        Array.from(fileList).forEach((file) => {
            const kind = detectCanvasMediaFileKind(file);
            if (!kind) {
                skipped += 1;
                return;
            }
            let previewUrl: string | undefined;
            if (kind === "image") {
                previewUrl = URL.createObjectURL(file);
                previewUrlsRef.current.push(previewUrl);
            }
            next.push({
                id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                source: "file",
                file,
                kind,
                label: file.name,
                previewUrl,
            });
        });
        if (next.length) setItems((prev) => [...prev, ...next]);
        if (skipped > 0) message.warning(t("canvas.addMediaModal.unsupportedSkipped", { count: skipped }));
    };

    const addUrlItem = () => {
        const trimmed = urlInput.trim();
        if (!trimmed) return;
        try {
            const parsed = new URL(trimmed);
            if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
                message.warning(t("canvas.addMediaModal.invalidUrl"));
                return;
            }
        } catch {
            message.warning(t("canvas.addMediaModal.invalidUrl"));
            return;
        }
        setItems((prev) => [
            ...prev,
            {
                id: `url-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                source: "url",
                url: trimmed,
                kind: urlKind,
                label: trimmed,
                previewUrl: urlKind === "image" ? trimmed : undefined,
            },
        ]);
        setUrlInput("");
    };

    const removeItem = (id: string) => {
        setItems((prev) => {
            const target = prev.find((item) => item.id === id);
            if (target?.source === "file" && target.previewUrl) {
                URL.revokeObjectURL(target.previewUrl);
                previewUrlsRef.current = previewUrlsRef.current.filter((u) => u !== target.previewUrl);
            }
            return prev.filter((item) => item.id !== id);
        });
    };

    const handleConfirm = async () => {
        if (!items.length || submitting) return;
        setSubmitting(true);
        try {
            await onConfirm(items);
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    const kindIcon = (kind: OnlineMediaKind | "text") => {
        if (kind === "video") return <Video className="size-3.5 text-muted-foreground" />;
        if (kind === "audio") return <Music2 className="size-3.5 text-muted-foreground" />;
        if (kind === "text") return <FileText className="size-3.5 text-muted-foreground" />;
        return <ImageIcon className="size-3.5 text-muted-foreground" />;
    };

    return (
        <Modal
            open={open}
            width={560}
            centered
            destroyOnHidden
            footer={null}
            onCancel={onClose}
            styles={{
                container: { padding: 0, overflow: "hidden", borderRadius: "var(--r-xl)" },
                body: { padding: 0 },
            }}
        >
            <div className="flex flex-col bg-[var(--surface-card)] text-foreground">
                {/* Header */}
                <div className="flex items-start justify-between gap-4 border-b border-border/60 px-6 pt-5 pb-4 pr-12">
                    <div>
                        <div className="text-base font-semibold tracking-tight text-foreground">
                            {t(replacingNode ? "canvas.addMediaModal.replaceTitle" : "canvas.addMediaModal.title")}
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{t("canvas.addMediaModal.subtitle")}</div>
                    </div>
                    <span className="shrink-0 pt-0.5 text-xs text-muted-foreground">
                        {t("canvas.addMediaModal.selectedCount", { count: items.length })}
                    </span>
                </div>

                {/* Body */}
                <div className="space-y-5 p-6">
                    <input
                        ref={fileInputRef}
                        type="file"
                        multiple={!replacingNode}
                        accept="image/*,video/*,audio/*,.mp3,.wav,.m4a,.txt,.md,.markdown,.docx"
                        className="hidden"
                        onChange={(event) => {
                            if (event.target.files?.length) appendFiles(event.target.files);
                            event.target.value = "";
                        }}
                    />

                    {/* Local File Dropzone */}
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        onDragOver={(event) => {
                            event.preventDefault();
                            setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(event) => {
                            event.preventDefault();
                            setDragOver(false);
                            if (event.dataTransfer.files?.length) appendFiles(event.dataTransfer.files);
                        }}
                        className={`focus-ring flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-9 text-center transition ${
                            dragOver
                                ? "border-foreground/50 bg-[var(--surface-card-hover)]"
                                : "border-border/80 bg-[var(--surface-sunken)] hover:border-foreground/30 hover:bg-[var(--surface-card-hover)]"
                        }`}
                    >
                        <span className="mb-3 grid size-11 place-items-center rounded-xl border border-border/70 bg-[var(--surface-card)] text-foreground shadow-xs">
                            <CloudUpload className="size-5" aria-hidden />
                        </span>
                        <span className="text-sm font-semibold text-foreground">{t("canvas.addMediaModal.dropTitle")}</span>
                        <span className="mt-1 text-xs text-muted-foreground">{t("canvas.addMediaModal.dropSubtitle")}</span>
                        <span className="mt-4 flex flex-wrap items-center justify-center gap-3 text-[length:var(--fs-label)] text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                                <ImageIcon className="size-3.5" aria-hidden />
                                {t("assets.kinds.image")}
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <Video className="size-3.5" aria-hidden />
                                {t("assets.kinds.video")}
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <Music2 className="size-3.5" aria-hidden />
                                {t("config.channelEditor.capabilities.audio")}
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <FileText className="size-3.5" aria-hidden />
                                TXT / Markdown / Word
                            </span>
                        </span>
                    </button>

                    {/* Staged Items Preview with Image Thumbnails */}
                    {items.length > 0 ? (
                        <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-xl border border-border/60 bg-[var(--surface-sunken)] p-2">
                            {items.map((item) => (
                                <div key={item.id} className="flex items-center gap-2.5 rounded-lg bg-[var(--surface-card)] px-2.5 py-1.5 text-xs">
                                    {item.previewUrl ? (
                                        <img
                                            src={item.previewUrl}
                                            alt=""
                                            className="size-8 shrink-0 rounded-md border border-border/60 object-cover"
                                        />
                                    ) : (
                                        <span className="grid size-8 shrink-0 place-items-center rounded-md border border-border/60 bg-[var(--surface-sunken)]">
                                            {item.source === "url" ? <Link2 className="size-3.5 text-muted-foreground" /> : kindIcon(item.kind)}
                                        </span>
                                    )}
                                    <span className="min-w-0 flex-1 truncate text-foreground" title={item.label}>
                                        {item.label}
                                    </span>
                                    <span className="shrink-0 rounded bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                                        {item.kind === "text" ? "DOC" : t(`config.channelEditor.capabilities.${item.kind}`)}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => removeItem(item.id)}
                                        aria-label={t("common.delete")}
                                        className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                    >
                                        <X className="size-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                    ) : null}

                    {/* Online Material URL */}
                    <div className="space-y-2.5 border-t border-border/60 pt-4">
                        <div className="text-xs font-semibold text-foreground">{t("canvas.addMediaModal.onlineUrlTitle")}</div>
                        <Select
                            className="w-full"
                            value={urlKind}
                            onChange={(value) => setUrlKind(value as OnlineMediaKind)}
                            options={[
                                { value: "image", label: t("assets.kinds.image") },
                                { value: "video", label: t("assets.kinds.video") },
                                { value: "audio", label: t("config.channelEditor.capabilities.audio") },
                            ]}
                        />
                        <div className="flex items-center gap-2">
                            <Input
                                className="flex-1"
                                value={urlInput}
                                onChange={(event) => setUrlInput(event.target.value)}
                                onPressEnter={addUrlItem}
                                placeholder="https://..."
                            />
                            <Button disabled={!urlInput.trim()} onClick={addUrlItem}>
                                {t("canvas.addMediaModal.addLink")}
                            </Button>
                        </div>
                        <div className="text-[length:var(--fs-label)] text-muted-foreground">{t("canvas.addMediaModal.onlineUrlHint")}</div>
                    </div>
                </div>

                {/* Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 bg-[var(--surface-sunken)]/40 px-6 py-3.5">
                    <span className="text-xs text-muted-foreground">{t("canvas.addMediaModal.footerHint")}</span>
                    <div className="flex items-center gap-2">
                        <Button onClick={onClose}>{t("common.cancel")}</Button>
                        <Button
                            type="primary"
                            icon={<CloudUpload className="size-4" />}
                            disabled={!items.length}
                            loading={submitting}
                            onClick={() => void handleConfirm()}
                        >
                            {t(replacingNode ? "canvas.addMediaModal.replaceConfirm" : "canvas.addMediaModal.addToCanvas")}
                        </Button>
                    </div>
                </div>
            </div>
        </Modal>
    );
}
