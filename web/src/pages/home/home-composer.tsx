import { useEffect, useMemo, useRef, useState } from "react";
import { Dropdown, Tooltip, type MenuProps } from "antd";
import { ArrowUp, Box, ChevronDown, Image as ImageIcon, Plus, Puzzle, Sparkles, Video, X } from "lucide-react";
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

function compactModelName(label: string): string {
    const cleaned = label.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim();
    return cleaned.length > 18 ? `${cleaned.slice(0, 17)}…` : cleaned;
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

    const addImageFiles = async (files: FileList | File[]) => {
        const picked = Array.from(files)
            .filter((file) => file.type.startsWith("image/"))
            .slice(0, Math.max(0, MAX_ATTACHMENTS - images.length));
        if (!picked.length) return;
        const loaded = await Promise.all(
            picked.map(async (file) => ({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                name: file.name || t("home.composer.refImageFallback"),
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

    const applySkill = (skill: NativeAgentSkill) => {
        const next = prompt.trim() ? `${prompt.trim()}\n\n${skill.prompt}` : skill.prompt;
        onPromptChange(next);
        textareaRef.current?.focus();
    };

    const slashQuery = useMemo(() => {
        const trimmed = prompt.trimStart();
        if (!trimmed.startsWith("/") || trimmed.includes("\n") || trimmed.includes(" ")) return null;
        return trimmed.slice(1).toLowerCase();
    }, [prompt]);

    const slashMatches = useMemo(() => {
        if (slashQuery === null) return [];
        return skills.filter(
            (s) =>
                !slashQuery ||
                s.name.toLowerCase().includes(slashQuery) ||
                s.description.toLowerCase().includes(slashQuery),
        );
    }, [skills, slashQuery]);

    const selectedModelEntry = textModels.find((m) => m.value === selectedModel);
    const modelButtonLabel = selectedModelEntry ? compactModelName(selectedModelEntry.label) : t("home.composer.modelFallback");

    const modelMenuItems: NonNullable<MenuProps["items"]> = textModels.length
        ? textModels.map((item) => ({
              key: item.value,
              label: (
                  <span className={cn("text-xs", item.value === selectedModel ? "font-semibold text-foreground" : "text-muted-foreground")}>
                      {item.label}
                  </span>
              ),
              onClick: () => {
                  setSelectedModel(item.value);
                  writeSavedModel(item.value);
              },
          }))
        : [{ key: "empty", disabled: true, label: t("home.composer.noTextModel") }];

    const skillMenuItems: NonNullable<MenuProps["items"]> = skills.map((skill) => ({
        key: skill.id,
        label: (
            <div className="max-w-64 py-0.5">
                <div className="text-xs font-medium text-foreground">{skill.name}</div>
                <div className="truncate text-xs text-muted-foreground">{skill.description}</div>
            </div>
        ),
        onClick: () => applySkill(skill),
    }));

    const modeOptions: Array<{ key: HomeComposerMode; label: string; icon: typeof Sparkles }> = [
        { key: "agent", label: t("home.composer.modeAgent"), icon: Sparkles },
        { key: "image", label: t("home.composer.modeImage"), icon: ImageIcon },
        { key: "video", label: t("home.composer.modeVideo"), icon: Video },
    ];
    const activeModeMeta = modeOptions.find((item) => item.key === mode) || modeOptions[0];
    const ActiveModeIcon = activeModeMeta.icon;

    const modeMenuItems: NonNullable<MenuProps["items"]> = modeOptions.map(({ key, label, icon: Icon }) => ({
        key,
        icon: <Icon className="size-3.5" />,
        label,
        onClick: () => setMode(key),
    }));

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
                    "relative rounded-3xl border bg-[var(--surface-card)] px-5 pt-4 pb-3.5 shadow-[var(--shadow-lg)] transition-all duration-150 focus-within:border-foreground/35",
                    dragging ? "border-foreground/50 bg-[var(--surface-card-hover)]" : "border-border/80",
                )}
            >
                {/* 斜杠技能快速弹窗 */}
                {slashMatches.length > 0 ? (
                    <div className="mb-2.5 max-h-44 overflow-y-auto rounded-xl border border-border/80 bg-[var(--surface-sunken)] p-1.5">
                        {slashMatches.map((skill) => (
                            <button
                                key={skill.id}
                                type="button"
                                onClick={() => {
                                    onPromptChange(skill.prompt);
                                    textareaRef.current?.focus();
                                }}
                                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-[var(--surface-card-hover)]"
                            >
                                <span className="text-xs font-medium text-foreground">/{skill.name}</span>
                                <span className="truncate text-xs text-muted-foreground">{skill.description}</span>
                            </button>
                        ))}
                    </div>
                ) : null}

                {/* 附带参考图预览 */}
                {images.length > 0 ? (
                    <div className="mb-2.5 flex flex-wrap items-center gap-2">
                        {images.map((item) => (
                            <div key={item.id} className="group relative size-13 overflow-hidden rounded-xl border border-border/70 bg-[var(--surface-sunken)]">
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

                {/* 宽敞输入区 + 带 @ / 键帽徽标的极简占位引导 */}
                <div className="relative">
                    {!prompt ? (
                        <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-center gap-1.5 text-sm leading-relaxed text-muted-foreground/75 select-none"
                        >
                            <span>
                                {mode === "image"
                                    ? t("home.composer.placeholderImage")
                                    : mode === "video"
                                      ? t("home.composer.placeholderVideo")
                                      : t("home.composer.placeholderAgent")}
                            </span>
                            {mode === "agent" ? (
                                <>
                                    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-border/80 bg-[var(--surface-sunken)] px-1 font-mono text-xs text-muted-foreground">
                                        @
                                    </kbd>
                                    <span>{t("home.composer.hintAttach")}</span>
                                    <span className="opacity-40">·</span>
                                    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-border/80 bg-[var(--surface-sunken)] px-1 font-mono text-xs text-muted-foreground">
                                        /
                                    </kbd>
                                    <span>{t("home.composer.hintSkill")}</span>
                                </>
                            ) : null}
                        </div>
                    ) : null}

                    <textarea
                        ref={textareaRef}
                        aria-labelledby="home-hero-title"
                        className="thin-scrollbar block h-24 w-full resize-none overflow-y-auto border-0 bg-transparent p-0 text-sm leading-relaxed text-foreground shadow-none outline-none focus:border-0 focus:outline-none focus:ring-0"
                        rows={4}
                        value={prompt}
                        onChange={(event) => onPromptChange(event.target.value)}
                        onPaste={(event) => {
                            const files = Array.from(event.clipboardData.files || []).filter((f) => f.type.startsWith("image/"));
                            if (files.length) void addImageFiles(files);
                        }}
                        onKeyDown={(event) => {
                            if (isImeComposing(event)) return;
                            if (event.key === "Enter" && !event.shiftKey) {
                                event.preventDefault();
                                if (slashMatches.length > 0) {
                                    onPromptChange(slashMatches[0].prompt);
                                    return;
                                }
                                triggerSubmit();
                            }
                        }}
                    />
                </div>

                {/* 单行极简底栏：左（+ | 模型 | 技能 | 模式） · 右（目标画布 ∨ + 圆形发送） */}
                <div className="mt-3 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1">
                        <Tooltip title={t("home.composer.attachImage")} mouseEnterDelay={0.2}>
                            <button
                                type="button"
                                disabled={images.length >= MAX_ATTACHMENTS}
                                onClick={() => fileInputRef.current?.click()}
                                aria-label={t("home.composer.attachImage")}
                                className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[var(--surface-sunken)] text-foreground/85 transition hover:bg-[var(--surface-card-hover)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 motion-safe:active:scale-95"
                            >
                                <Plus aria-hidden className="size-4" />
                            </button>
                        </Tooltip>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(event) => {
                                if (event.target.files?.length) void addImageFiles(event.target.files);
                                event.target.value = "";
                            }}
                        />

                        {mode === "agent" ? (
                            <>
                                <Dropdown trigger={["click"]} menu={{ items: modelMenuItems }}>
                                    <button
                                        type="button"
                                        className="inline-flex h-8 max-w-44 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                    >
                                        <Box aria-hidden className="size-3.5 shrink-0 opacity-80" />
                                        <span className="truncate">{modelButtonLabel}</span>
                                    </button>
                                </Dropdown>
                                <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/80" />
                                <Dropdown trigger={["click"]} menu={{ items: skillMenuItems }}>
                                    <button
                                        type="button"
                                        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                    >
                                        <Puzzle aria-hidden className="size-3.5 shrink-0 opacity-80" />
                                        <span>{t("home.composer.skills")}</span>
                                    </button>
                                </Dropdown>
                                <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/80" />
                            </>
                        ) : null}

                        <Dropdown trigger={["click"]} menu={{ items: modeMenuItems }}>
                            <button
                                type="button"
                                className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                            >
                                <ActiveModeIcon aria-hidden className="size-3.5 shrink-0 opacity-80" />
                                <span>{activeModeMeta.label}</span>
                                <ChevronDown aria-hidden className="size-3 opacity-60" />
                            </button>
                        </Dropdown>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                        <Dropdown trigger={["click"]} menu={{ items: projectMenuItems }}>
                            <button
                                type="button"
                                className="inline-flex h-8 max-w-40 cursor-pointer items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                            >
                                <span className="truncate">{targetProject ? targetProject.title : t("home.newCanvasShort")}</span>
                                <ChevronDown aria-hidden className="size-3.5 shrink-0 opacity-65" />
                            </button>
                        </Dropdown>

                        <button
                            type="submit"
                            disabled={!canSubmit}
                            aria-label={t("home.composer.submit")}
                            className={cn(
                                "inline-flex size-9 shrink-0 items-center justify-center rounded-full motion-safe:transition-all motion-safe:duration-150",
                                canSubmit
                                    ? "cursor-pointer bg-primary text-primary-foreground shadow-sm hover:opacity-90 motion-safe:active:scale-95"
                                    : "cursor-not-allowed bg-foreground/15 text-muted-foreground/70",
                            )}
                        >
                            <ArrowUp aria-hidden className="size-4" strokeWidth={2.2} />
                        </button>
                    </div>
                </div>
            </div>

            {mode === "agent" ? (
                <div
                    aria-hidden={Boolean(prompt.trim())}
                    className={cn(
                        "mt-3 flex min-h-7 flex-wrap items-center justify-center gap-1.5 transition-opacity duration-150",
                        prompt.trim() ? "pointer-events-none opacity-0 select-none" : "opacity-100",
                    )}
                >
                    {HOME_AGENT_PRESETS.map((preset) => (
                        <button
                            key={preset.label}
                            type="button"
                            tabIndex={prompt.trim() ? -1 : 0}
                            onClick={() => triggerSubmit(preset.prompt)}
                            className="cursor-pointer rounded-full border border-border/60 bg-[var(--surface-card)]/70 px-3 py-1 text-xs text-muted-foreground transition hover:border-foreground/30 hover:bg-[var(--surface-card)] hover:text-foreground"
                        >
                            {preset.label}
                        </button>
                    ))}
                </div>
            ) : null}
        </form>
    );
}
