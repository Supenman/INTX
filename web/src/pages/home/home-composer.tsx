import { useEffect, useRef, useState } from "react";
import { Dropdown, Tooltip, type MenuProps } from "antd";
import { ArrowUp, ChevronDown, FolderKanban, Image as ImageIcon, ImagePlus, Sparkles, Video, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { isImeComposing } from "@/lib/keyboard-event";
import { cn } from "@/lib/utils";
import type { CanvasProject } from "@/stores/canvas/use-canvas-store";

export type HomeComposerMode = "agent" | "image" | "video";

export type HomeComposerSubmitPayload = {
    mode: HomeComposerMode;
    prompt: string;
    targetProjectId: string;
    images: Array<{ name: string; dataUrl: string }>;
};

type HomeComposerProps = {
    hydrated: boolean;
    prompt: string;
    onPromptChange: (value: string) => void;
    projects: CanvasProject[];
    onSubmit: (payload: HomeComposerSubmitPayload) => void;
};

const MAX_ATTACHMENTS = 4;

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
    });
}

export function HomeComposer({ hydrated, prompt, onPromptChange, projects, onSubmit }: HomeComposerProps) {
    const { t } = useTranslation();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [mode, setMode] = useState<HomeComposerMode>("agent");
    const [targetProjectId, setTargetProjectId] = useState("");
    const [images, setImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
    const [dragging, setDragging] = useState(false);

    const targetProject = projects.find((project) => project.id === targetProjectId);
    const targetAvailable = !targetProjectId || Boolean(targetProject);
    const canSubmit = hydrated && (Boolean(prompt.trim()) || images.length > 0) && targetAvailable;

    // Auto-grow textarea height smoothly up to 160px
    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [prompt]);

    const addImageFiles = async (files: FileList | File[]) => {
        const picked = Array.from(files)
            .filter((file) => file.type.startsWith("image/"))
            .slice(0, Math.max(0, MAX_ATTACHMENTS - images.length));
        if (!picked.length) return;
        const loaded = await Promise.all(
            picked.map(async (file) => ({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                name: file.name,
                dataUrl: await readFileAsDataUrl(file),
            })),
        );
        setImages((prev) => [...prev, ...loaded].slice(0, MAX_ATTACHMENTS));
    };

    const triggerSubmit = () => {
        if (!canSubmit) return;
        onSubmit({
            mode,
            prompt: prompt.trim(),
            targetProjectId,
            images: images.map(({ name, dataUrl }) => ({ name, dataUrl })),
        });
    };

    const projectMenuItems: NonNullable<MenuProps["items"]> = [
        {
            key: "",
            label: t("home.newCanvasShort"),
            onClick: () => setTargetProjectId(""),
        },
        ...(projects.length
            ? [
                  { type: "divider" as const },
                  ...projects.slice(0, 10).map((project) => ({
                      key: project.id,
                      label: project.title || t("canvas.project.untitled"),
                      onClick: () => setTargetProjectId(project.id),
                  })),
              ]
            : []),
    ];

    const modeOptions: Array<{ key: HomeComposerMode; label: string; icon: typeof Sparkles }> = [
        { key: "agent", label: t("home.composer.modeAgent"), icon: Sparkles },
        { key: "image", label: t("home.composer.modeImage"), icon: ImageIcon },
        { key: "video", label: t("home.composer.modeVideo"), icon: Video },
    ];

    const placeholder =
        mode === "image"
            ? t("home.composer.placeholderImage")
            : mode === "video"
              ? t("home.composer.placeholderVideo")
              : t("home.agentPlaceholder");

    return (
        <form
            className="mt-7 w-full"
            onSubmit={(event) => {
                event.preventDefault();
                triggerSubmit();
            }}
        >
            <div
                onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    if (event.dataTransfer.files?.length) void addImageFiles(event.dataTransfer.files);
                }}
                className={cn(
                    "rounded-2xl border bg-[var(--surface-card)] p-3 shadow-[var(--shadow-lg)] transition-colors focus-within:border-foreground/35",
                    dragging ? "border-foreground/50 bg-[var(--surface-card-hover)]" : "border-border/80",
                )}
            >
                {images.length > 0 ? (
                    <div className="mb-2 flex flex-wrap items-center gap-2 px-1">
                        {images.map((item) => (
                            <div key={item.id} className="group relative size-14 overflow-hidden rounded-lg border border-border/70 bg-[var(--surface-sunken)]">
                                <img src={item.dataUrl} alt={item.name} className="size-full object-cover" />
                                <button
                                    type="button"
                                    aria-label={t("common.delete")}
                                    onClick={() => setImages((prev) => prev.filter((img) => img.id !== item.id))}
                                    className="absolute right-1 top-1 grid size-4 cursor-pointer place-items-center rounded-full bg-background/85 text-foreground opacity-0 transition-opacity group-hover:opacity-100"
                                >
                                    <X aria-hidden className="size-3" />
                                </button>
                            </div>
                        ))}
                    </div>
                ) : null}

                <textarea
                    ref={textareaRef}
                    aria-labelledby="home-hero-title"
                    className="focus-ring block max-h-40 min-h-16 w-full resize-none rounded-xl bg-transparent px-2 py-1 text-sm leading-relaxed text-foreground placeholder:text-muted-foreground"
                    rows={2}
                    value={prompt}
                    placeholder={placeholder}
                    onChange={(event) => onPromptChange(event.target.value)}
                    onPaste={(event) => {
                        const files = Array.from(event.clipboardData.files || []).filter((f) => f.type.startsWith("image/"));
                        if (files.length) void addImageFiles(files);
                    }}
                    onKeyDown={(event) => {
                        if (isImeComposing(event)) return;
                        if (event.key === "Enter" && !event.shiftKey) {
                            event.preventDefault();
                            triggerSubmit();
                        }
                    }}
                />

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <div className="inline-flex items-center rounded-lg border border-border/70 bg-[var(--surface-sunken)] p-0.5">
                            {modeOptions.map(({ key, label, icon: Icon }) => {
                                const active = mode === key;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setMode(key)}
                                        className={cn(
                                            "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                                            active
                                                ? "bg-[var(--surface-card)] text-foreground shadow-xs"
                                                : "text-muted-foreground hover:text-foreground",
                                        )}
                                    >
                                        <Icon aria-hidden className="size-3.5" />
                                        <span>{label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <Tooltip title={t("home.composer.attachImage")} mouseEnterDelay={0.2}>
                            <button
                                type="button"
                                disabled={images.length >= MAX_ATTACHMENTS}
                                onClick={() => fileInputRef.current?.click()}
                                aria-label={t("home.composer.attachImage")}
                                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border/70 bg-[var(--surface-sunken)] text-muted-foreground transition-colors hover:bg-[var(--surface-card-hover)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                <ImagePlus aria-hidden className="size-4" />
                            </button>
                        </Tooltip>

                        <Dropdown trigger={["click"]} placement="bottomLeft" menu={{ items: projectMenuItems }}>
                            <button
                                type="button"
                                disabled={!hydrated}
                                className="inline-flex h-8 max-w-44 cursor-pointer items-center gap-1.5 rounded-lg border border-border/70 bg-[var(--surface-sunken)] px-2.5 text-xs text-muted-foreground transition-colors hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                            >
                                <FolderKanban aria-hidden className="size-3.5 shrink-0" />
                                <span className="truncate">{targetProject?.title || t("home.newCanvasShort")}</span>
                                <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-70" />
                            </button>
                        </Dropdown>
                    </div>

                    <div className="flex items-center gap-2">
                        <span className="hidden text-xs text-muted-foreground/70 sm:inline">{t("home.composer.enterToSend")}</span>
                        <button
                            type="submit"
                            disabled={!canSubmit}
                            aria-label={t("home.continueWithAgent")}
                            className={cn(
                                "focus-ring inline-flex size-8 cursor-pointer items-center justify-center rounded-full motion-safe:transition motion-safe:enabled:active:scale-95",
                                canSubmit
                                    ? "bg-foreground text-background hover:opacity-90"
                                    : "cursor-not-allowed bg-[var(--surface-sunken)] text-muted-foreground",
                            )}
                        >
                            <ArrowUp aria-hidden className="size-4" strokeWidth={2.2} />
                        </button>
                    </div>
                </div>
            </div>

            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                    if (event.target.files?.length) void addImageFiles(event.target.files);
                    if (fileInputRef.current) fileInputRef.current.value = "";
                }}
            />
        </form>
    );
}
