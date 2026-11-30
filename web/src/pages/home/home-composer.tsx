import { useEffect, useMemo, useRef, useState } from "react";
import { Dropdown, Select, Tooltip, type MenuProps } from "antd";
import { ArrowUp, BookOpen, ChevronDown, FolderKanban, Image as ImageIcon, ImagePlus, Sparkles, Video, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { loadAllNativeSkills, type NativeAgentSkill } from "@/lib/agent/harness/native-skill-store";
import { isImeComposing } from "@/lib/keyboard-event";
import { cn } from "@/lib/utils";
import type { CanvasProject } from "@/stores/canvas/use-canvas-store";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";

export type HomeComposerMode = "agent" | "image" | "video";

export type HomeComposerSubmitPayload = {
    mode: HomeComposerMode;
    prompt: string;
    targetProjectId: string;
    model?: string;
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
const MODEL_PREF_KEY = "intx:native-agent-model:v1";

function readSavedModel() {
    if (typeof window === "undefined") return "";
    try {
        return window.localStorage.getItem(MODEL_PREF_KEY) || "";
    } catch {
        return "";
    }
}

function writeSavedModel(value: string) {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(MODEL_PREF_KEY, value);
    } catch {
        // ignore storage failures
    }
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
    });
}

const HOME_AGENT_PRESETS = [
    { label: "角色三视图设定", prompt: "请帮我创建一个角色设定卡文本节点，并在右侧生成一个 16:9 角色三视图生图节点并连线，写好高精度电影级提示词。" },
    { label: "4 格短剧分镜", prompt: "请帮我拆解 4 个 9:16 竖屏都市悬疑短剧分镜图片节点，写好景别与光影提示词，自动排布整齐并归入一个分组。" },
    { label: "暖光产品广告图", prompt: "请为一款极简质感手冲咖啡壶构思 3 张不同景别的暖光商业广告图片节点并排布好。" },
    { label: "画风参考延展", prompt: "请分析我附带的参考图视觉风格、光线与配色，在画布上创建 3 个同风格延展镜头节点。" },
];

export function HomeComposer({ hydrated, prompt, onPromptChange, projects, onSubmit }: HomeComposerProps) {
    const { t } = useTranslation();
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const config = useConfigStore((state) => state.config);
    const textModels = useMemo(
        () => selectableModelsByCapability(config, "text").map((value) => ({ value, label: modelOptionLabel(config, value) })),
        [config],
    );
    const [selectedModel, setSelectedModel] = useState<string>(() => readSavedModel() || config.textModel || config.model || "");
    const [mode, setMode] = useState<HomeComposerMode>("agent");
    const [targetProjectId, setTargetProjectId] = useState("");
    const [images, setImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
    const [dragging, setDragging] = useState(false);
    const [skills] = useState<NativeAgentSkill[]>(() => loadAllNativeSkills());

    useEffect(() => {
        if (!textModels.length) return;
        if (!selectedModel || !textModels.some((item) => item.value === selectedModel)) {
            const fallback =
                (config.textModel && textModels.some((item) => item.value === config.textModel) ? config.textModel : "") ||
                (config.model && textModels.some((item) => item.value === config.model) ? config.model : "") ||
                textModels[0]?.value ||
                "";
            if (fallback) setSelectedModel(fallback);
        }
    }, [config.model, config.textModel, selectedModel, textModels]);

    const targetProject = projects.find((project) => project.id === targetProjectId);
    const targetAvailable = !targetProjectId || Boolean(targetProject);
    const canSubmit = hydrated && (Boolean(prompt.trim()) || images.length > 0) && targetAvailable;

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
    }, [prompt]);

    const addImageFiles = async (files: FileList | File[]) => {
        const picked = Array.from(files)
            .filter((file) => file.type.startsWith("image/"))
            .slice(0, Math.max(0, MAX_ATTACHMENTS - images.length));
        if (!picked.length) return;
        const loaded = await Promise.all(
            picked.map(async (file) => ({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                name: file.name || "参考图",
                dataUrl: await readFileAsDataUrl(file),
            })),
        );
        setImages((prev) => [...prev, ...loaded].slice(0, MAX_ATTACHMENTS));
    };

    const triggerSubmit = (overridePrompt?: string) => {
        const finalPrompt = (overridePrompt ?? prompt).trim();
        if (!hydrated || (!finalPrompt && images.length === 0) || !targetAvailable) return;
        onSubmit({
            mode,
            prompt: finalPrompt,
            targetProjectId,
            model: mode === "agent" ? selectedModel || undefined : undefined,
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
              : "描述你想创作的画面、分镜或角色，按 Enter 直接进入画布并由 INTX Agent 自动执行…";

    return (
        <form
            className="mt-6 w-full"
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
                    "rounded-2xl border bg-[var(--surface-card)] px-4 pt-3.5 pb-3 shadow-[var(--shadow-lg)] transition-all duration-150 focus-within:border-foreground/35",
                    dragging ? "border-foreground/50 bg-[var(--surface-card-hover)]" : "border-border/80",
                )}
            >
                {images.length > 0 ? (
                    <div className="mb-2.5 flex flex-wrap items-center gap-2">
                        {images.map((item) => (
                            <div key={item.id} className="group relative size-13 overflow-hidden rounded-lg border border-border/70 bg-[var(--surface-sunken)]">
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
                    className="block max-h-42 min-h-16 w-full resize-none border-0 bg-transparent p-0 text-sm leading-relaxed text-foreground shadow-none outline-none placeholder:text-muted-foreground focus:border-0 focus:outline-none focus:ring-0"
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

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <div className="inline-flex items-center gap-0.5 rounded-full border border-border/60 bg-[var(--surface-sunken)] p-0.5" role="group">
                            {modeOptions.map(({ key, label, icon: Icon }) => {
                                const active = mode === key;
                                return (
                                    <button
                                        key={key}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => setMode(key)}
                                        className={cn(
                                            "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95",
                                            active
                                                ? "bg-[var(--btn-solid-bg)] !text-[var(--btn-solid-fg)] shadow-sm"
                                                : "text-muted-foreground hover:bg-[var(--surface-card-hover)] hover:text-foreground",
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
                                className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-transparent text-muted-foreground hover:border-border/70 hover:bg-[var(--surface-card-hover)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
                            >
                                <ImagePlus aria-hidden className="size-4" />
                            </button>
                        </Tooltip>

                        {mode === "agent" ? (
                            <Dropdown
                                trigger={["click"]}
                                placement="bottomLeft"
                                menu={{
                                    items: skills.map((skill) => ({
                                        key: skill.id,
                                        label: skill.name,
                                        onClick: () => {
                                            onPromptChange(skill.prompt);
                                            setTimeout(() => textareaRef.current?.focus(), 20);
                                        },
                                    })),
                                }}
                            >
                                <Tooltip title="套用创作技能模板" mouseEnterDelay={0.2}>
                                    <button
                                        type="button"
                                        aria-label="套用创作技能模板"
                                        className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-transparent text-muted-foreground hover:border-border/70 hover:bg-[var(--surface-card-hover)] hover:text-foreground motion-safe:transition-all motion-safe:duration-150"
                                    >
                                        <BookOpen aria-hidden className="size-4" />
                                    </button>
                                </Tooltip>
                            </Dropdown>
                        ) : null}

                        <Dropdown trigger={["click"]} placement="bottomLeft" menu={{ items: projectMenuItems }}>
                            <button
                                type="button"
                                disabled={!hydrated}
                                className="inline-flex h-8 max-w-40 cursor-pointer items-center gap-1.5 rounded-full border border-border/60 bg-[var(--surface-sunken)]/80 px-3 text-xs text-muted-foreground hover:border-border hover:bg-[var(--surface-card-hover)] hover:text-foreground motion-safe:transition-colors motion-safe:duration-150"
                            >
                                <FolderKanban aria-hidden className="size-3.5 shrink-0" />
                                <span className="truncate">{targetProject?.title || t("home.newCanvasShort")}</span>
                                <ChevronDown aria-hidden className="size-3 shrink-0 opacity-70" />
                            </button>
                        </Dropdown>
                    </div>

                    <div className="flex items-center gap-2">
                        {mode === "agent" && textModels.length > 0 ? (
                            <Select
                                size="small"
                                className="w-40"
                                value={selectedModel || undefined}
                                options={textModels}
                                showSearch
                                optionFilterProp="label"
                                onChange={(val) => {
                                    setSelectedModel(val);
                                    writeSavedModel(val);
                                }}
                            />
                        ) : null}

                        <Tooltip title={t("home.composer.enterToSend")} mouseEnterDelay={0.3}>
                            <button
                                type="submit"
                                disabled={!canSubmit}
                                aria-label={t("home.continueWithAgent")}
                                className={cn(
                                    "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full motion-safe:transition-all motion-safe:duration-150 motion-safe:enabled:hover:scale-105 motion-safe:enabled:active:scale-95",
                                    canSubmit
                                        ? "bg-[var(--btn-solid-bg)] text-[var(--btn-solid-fg)] hover:opacity-90"
                                        : "cursor-not-allowed bg-[var(--surface-sunken)] text-muted-foreground",
                                )}
                            >
                                <ArrowUp aria-hidden className="size-4" strokeWidth={2.2} />
                            </button>
                        </Tooltip>
                    </div>
                </div>
            </div>

            {mode === "agent" ? (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    {HOME_AGENT_PRESETS.map((preset) => (
                        <button
                            key={preset.label}
                            type="button"
                            onClick={() => triggerSubmit(preset.prompt)}
                            className="cursor-pointer rounded-full border border-border/60 bg-[var(--surface-card)]/80 px-3 py-1 text-xs text-muted-foreground transition hover:border-border hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>
            ) : null}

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
