import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Dropdown, Select, Tooltip } from "antd";
import {
    AlertCircle,
    ArrowUp,
    BookOpen,
    Bot,
    CheckCircle2,
    FileText,
    History,
    Image as ImageIcon,
    ImagePlus,
    Link2,
    LoaderCircle,
    Music2,
    PanelRightClose,
    Plus,
    Settings2,
    Sparkles,
    Square,
    Trash2,
    Undo2,
    Video,
    Wrench,
    X,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { ExternalBridgePopover } from "@/components/agent/external-bridge-popover";
import { buildAgentReferencesFromNodes } from "@/lib/agent/canvas-reference-handoff";
import { runNativeAgentTurn } from "@/lib/agent/harness/runtime";
import {
    deleteProjectSession,
    loadProjectSessions,
    saveProjectSession,
    type NativeAgentSession,
    type NativeUiMessage,
} from "@/lib/agent/harness/session-store";
import { canvasThemes } from "@/lib/canvas-theme";
import { imageToDataUrl } from "@/services/image-storage";
import { readFileAsDataUrl } from "@/lib/image-utils";
import { isImeComposing } from "@/lib/keyboard-event";
import type { NativeAgentMessage, NativeAgentMessagePart } from "@/services/api/agent-chat";
import { useAgentStore } from "@/stores/use-agent-store";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType } from "@/types/canvas";

const MODEL_PREF_KEY = "intx:native-agent-model:v1";

const CREATIVE_SKILLS = [
    {
        key: "character-sheet",
        label: "角色三视图设定",
        prompt: "请基于当前画布内容（或我提供的描述），在画布上创建 1 个角色设定文本节点和 1 个「人物三视图」图片节点并连线，写好包含正面/背面/面部特写、光影与服装一致性的高质量提示词。",
    },
    {
        key: "storyboard-4",
        label: "4 镜头分镜拆解",
        prompt: "请把当前创意或选中节点拆解为 4 个连贯的电影感分镜（景别递进：全景建立→中景推进→特写情绪→收尾定格），在画布上批量创建 4 个图片节点，写好中英文画面提示词并从参考节点连线。",
    },
    {
        key: "prompt-polish",
        label: "画面提示词精修",
        prompt: "请分析当前选中的节点内容，把提示词升级为电影级画面描述（补齐主体细节、镜头焦段、光影氛围、材质与构图），并直接更新回对应节点。",
    },
    {
        key: "ad-pack",
        label: "商业广告套图",
        prompt: "请围绕当前选中产品图，在画布右侧规划 3 个不同场景的商业广告图片节点（主视觉棚拍、生活方式场景、微距材质特写）并全部从原图连线。",
    },
];

function readSavedModel(): string {
    try {
        return window.localStorage.getItem(MODEL_PREF_KEY) || "";
    } catch {
        return "";
    }
}

function writeSavedModel(model: string) {
    try {
        if (model) window.localStorage.setItem(MODEL_PREF_KEY, model);
    } catch {
        // Ignore storage write errors.
    }
}

export function NativeAgentPanel() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const config = useConfigStore((state) => state.config);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const closePanel = useAgentStore((state) => state.closePanel);
    const canvasContext = useAgentStore((state) => state.canvasContext);
    const prompt = useAgentStore((state) => state.prompt);
    const canvasReferences = useAgentStore((state) => state.canvasReferences);
    const setAgentState = useAgentStore((state) => state.setAgentState);

    const projectId = canvasContext?.snapshot.projectId || "global";

    const textModels = useMemo(() => {
        const list = selectableModelsByCapability(config, "text");
        return list.map((value) => ({ value, label: modelOptionLabel(config, value) }));
    }, [config]);

    const [selectedModel, setSelectedModel] = useState<string>(() => {
        const saved = readSavedModel();
        return saved || config.textModel || config.model || "";
    });
    const [running, setRunning] = useState(false);
    const [showHistory, setShowHistory] = useState(false);
    const [sessions, setSessions] = useState<NativeAgentSession[]>(() => loadProjectSessions(projectId));
    const [localImages, setLocalImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const prevRefCountRef = useRef(0);
    const [activeSessionId, setActiveSessionId] = useState<string>(() => `ns-${Date.now()}`);
    const [uiMessages, setUiMessages] = useState<NativeUiMessage[]>([]);
    const historyRef = useRef<NativeAgentMessage[]>([]);
    const abortRef = useRef<AbortController | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    // 切换画布项目时自动加载该项目对应的最近会话
    useEffect(() => {
        const list = loadProjectSessions(projectId);
        setSessions(list);
        if (list.length > 0) {
            setActiveSessionId(list[0].id);
            setUiMessages(list[0].uiMessages);
            historyRef.current = list[0].history;
        } else {
            setActiveSessionId(`ns-${Date.now()}`);
            setUiMessages([]);
            historyRef.current = [];
        }
        setShowHistory(false);
    }, [projectId]);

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

    useEffect(() => {
        const el = scrollRef.current;
        if (el && !showHistory) el.scrollTop = el.scrollHeight;
    }, [uiMessages, running, showHistory]);

    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => {
        if (canvasReferences.length > prevRefCountRef.current) {
            setShowHistory(false);
            setTimeout(() => textareaRef.current?.focus(), 40);
        }
        prevRefCountRef.current = canvasReferences.length;
    }, [canvasReferences.length]);

    const selectedIds = canvasContext?.snapshot.selectedNodeIds || [];
    const selectedNodes = useMemo(
        () => (canvasContext?.snapshot.nodes || []).filter((node) => selectedIds.includes(node.id) && node.type !== CanvasNodeType.Group),
        [canvasContext?.snapshot.nodes, selectedIds],
    );

    const starters = useMemo(
        () =>
            selectedNodes.length > 0
                ? [
                      "分析我选中的图片/节点，并扩写更精细的画面提示词",
                      "基于选中节点在右侧创建 3 个分镜图片节点并连线",
                      "把当前选中的内容整理成一个文本脚本节点",
                  ]
                : [
                      "帮我在画布中心创建一个图片节点",
                      "拆 4 个雨夜悬疑短剧分镜图片节点并排布好",
                      "创建一个角色设定文本节点并连向一个生图节点",
                  ],
        [selectedNodes.length],
    );

    const handleAttachSelected = () => {
        if (!selectedNodes.length) {
            message.info("请先在画布上选中 1 个或多个节点");
            return;
        }
        const handoff = buildAgentReferencesFromNodes(selectedNodes, canvasReferences, prompt);
        setAgentState({ canvasReferences: handoff.canvasReferences, prompt: handoff.prompt });
        if (handoff.addedCount > 0) message.success(`已引用 ${handoff.addedCount} 个画布节点`);
    };

    const handleRemoveReference = (nodeId: string) => {
        setAgentState({ canvasReferences: canvasReferences.filter((item) => item.nodeId !== nodeId) });
    };

    const handleNewSession = () => {
        abortRef.current?.abort();
        abortRef.current = null;
        setRunning(false);
        setShowHistory(false);
        setActiveSessionId(`ns-${Date.now()}`);
        historyRef.current = [];
        setUiMessages([]);
    };

    const handleSelectSession = (session: NativeAgentSession) => {
        if (running) return;
        setActiveSessionId(session.id);
        setUiMessages(session.uiMessages);
        historyRef.current = session.history;
        setShowHistory(false);
    };

    const handleDeleteSession = (sessionId: string) => {
        const next = deleteProjectSession(projectId, sessionId);
        setSessions(next);
        if (sessionId === activeSessionId) {
            if (next.length > 0) {
                setActiveSessionId(next[0].id);
                setUiMessages(next[0].uiMessages);
                historyRef.current = next[0].history;
            } else {
                handleNewSession();
            }
        }
    };

    const handleStop = () => {
        abortRef.current?.abort();
        abortRef.current = null;
        setRunning(false);
    };

    const handleUndo = () => {
        const ctx = useAgentStore.getState().canvasContext;
        if (!ctx?.canUndo) return;
        const undone = ctx.undoOps();
        if (undone) message.success("已撤销上一步画布改动");
    };

    const appendLocalImageFiles = async (files: FileList | File[]) => {
        const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
        if (!imageFiles.length) return;
        const remaining = Math.max(0, 4 - localImages.length);
        if (remaining === 0) {
            message.warning("单次最多附加 4 张本地参考图");
            return;
        }
        const added: Array<{ id: string; name: string; dataUrl: string }> = [];
        for (const file of imageFiles.slice(0, remaining)) {
            try {
                const dataUrl = await readFileAsDataUrl(file);
                if (dataUrl.startsWith("data:")) {
                    added.push({ id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: file.name || "粘贴图片", dataUrl });
                }
            } catch {
                // ignore unreadable file
            }
        }
        if (added.length) {
            setShowHistory(false);
            setLocalImages((prev) => [...prev, ...added].slice(0, 4));
        }
    };

    const buildUserMultimodalMessage = async (text: string): Promise<{ message: Extract<NativeAgentMessage, { role: "user" }>; refLabels: string[] }> => {
        const snapshot = useAgentStore.getState().canvasContext?.snapshot;
        const nodesById = new Map((snapshot?.nodes || []).map((node) => [node.id, node]));
        const refLabels: string[] = [];
        const imageParts: NativeAgentMessagePart[] = [];
        const textNotes: string[] = [];

        for (const ref of canvasReferences.slice(0, 4)) {
            const node = nodesById.get(ref.nodeId);
            refLabels.push(ref.label || ref.title);
            if (!node) continue;
            if (node.type === CanvasNodeType.Image && (node.metadata?.content || node.metadata?.storageKey)) {
                try {
                    const content = node.metadata.content || "";
                    const dataUrl = content.startsWith("data:")
                        ? content
                        : await imageToDataUrl({ storageKey: node.metadata.storageKey, url: content || ref.previewUrl });
                    if (dataUrl.startsWith("data:")) {
                        imageParts.push({ type: "image_url", url: dataUrl });
                        textNotes.push(`引用图片节点 id="${node.id}" 标题="${node.title}"`);
                    }
                } catch {
                    textNotes.push(`引用图片节点 id="${node.id}" 标题="${node.title}"（图片读取失败，仅参考元信息）`);
                }
            } else if (node.type === CanvasNodeType.Text && node.metadata?.content) {
                textNotes.push(`引用文本节点 id="${node.id}" 标题="${node.title}" 内容="${node.metadata.content.slice(0, 600)}"`);
            } else {
                textNotes.push(`引用${node.type}节点 id="${node.id}" 标题="${node.title}"`);
            }
        }

        for (const img of localImages.slice(0, 4)) {
            if (imageParts.length >= 4) break;
            imageParts.push({ type: "image_url", url: img.dataUrl });
            refLabels.push(img.name);
        }
        const fullText = textNotes.length ? `${text}\n\n[附带画布引用]\n${textNotes.join("\n")}` : text;
        if (imageParts.length > 0) {
            return {
                message: { role: "user", content: [{ type: "text", text: fullText }, ...imageParts] },
                refLabels,
            };
        }
        return { message: { role: "user", content: fullText }, refLabels };
    };

    const sendPrompt = async (rawText?: string) => {
        const trimmed = (rawText ?? prompt).trim();
        const hasAttachments = localImages.length > 0 || canvasReferences.length > 0;
        const text = trimmed || (hasAttachments ? "请分析这些参考图并结合当前画布给出建议。" : "");
        if (!text || running) return;
        if (!selectedModel) {
            message.warning("请先配置并选择一个文本模型");
            openConfigDialog(false);
            return;
        }

        setShowHistory(false);
        setRunning(true);
        setAgentState({ activity: "INTX Agent 思考中..." });
        const { message: userPayload, refLabels } = await buildUserMultimodalMessage(text);
        setAgentState({ prompt: "", canvasReferences: [] });
        setLocalImages([]);

        const userMsgId = `u-${Date.now()}`;
        const assistantMsgId = `a-${Date.now() + 1}`;
        const nextBaseMessages: NativeUiMessage[] = [
            ...uiMessages,
            { id: userMsgId, role: "user", text, refLabels: refLabels.length ? refLabels : undefined },
            { id: assistantMsgId, role: "assistant", text: "", tools: [] },
        ];
        setUiMessages(nextBaseMessages);

        const controller = new AbortController();
        abortRef.current = controller;

        let latestUiMessages = nextBaseMessages;
        const updateUi = (updater: (prev: NativeUiMessage[]) => NativeUiMessage[]) => {
            setUiMessages((prev) => {
                latestUiMessages = updater(prev);
                return latestUiMessages;
            });
        };

        try {
            const bridge = {
                getSnapshot: () => useAgentStore.getState().canvasContext?.snapshot ?? null,
                applyOps: (ops: Parameters<NonNullable<typeof canvasContext>["applyOps"]>[0]) =>
                    useAgentStore.getState().canvasContext?.applyOps(ops) ?? null,
            };

            const result = await runNativeAgentTurn({
                config: useConfigStore.getState().config,
                modelValue: selectedModel,
                history: historyRef.current,
                userMessage: userPayload,
                bridge,
                signal: controller.signal,
                onTextDelta: (fullText) => {
                    updateUi((prev) =>
                        prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, text: fullText } : msg)),
                    );
                },
                onToolUpdate: (trace) => {
                    updateUi((prev) =>
                        prev.map((msg) => {
                            if (msg.id !== assistantMsgId) return msg;
                            const existing = msg.tools || [];
                            const idx = existing.findIndex((item) => item.id === trace.id);
                            const nextTools =
                                idx >= 0
                                    ? existing.map((item, i) => (i === idx ? trace : item))
                                    : [...existing, trace];
                            return { ...msg, tools: nextTools };
                        }),
                    );
                },
            });

            historyRef.current = result.updatedHistory;
            const finalText = result.finalText || (result.mutated ? "已完成画布操作。" : "已完成。");
            updateUi((prev) =>
                prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, text: finalText, usage: result.usage } : msg)),
            );

            const firstUserText = latestUiMessages.find((m) => m.role === "user")?.text || text;
            const updatedSessions = saveProjectSession({
                id: activeSessionId,
                projectId,
                title: firstUserText,
                updatedAt: Date.now(),
                uiMessages: latestUiMessages,
                history: historyRef.current,
            });
            setSessions(updatedSessions);
        } catch (error) {
            if (!controller.signal.aborted) {
                const errText = error instanceof Error ? error.message : "请求失败，请检查模型配置后重试。";
                updateUi((prev) =>
                    prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, role: "error", text: errText } : msg)),
                );
            }
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setRunning(false);
            setAgentState({ activity: "就绪" });
        }
    };

    const nodesById = useMemo(() => new Map((canvasContext?.snapshot.nodes || []).map((n) => [n.id, n])), [canvasContext?.snapshot.nodes]);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3" style={{ borderColor: theme.node.stroke }}>
                <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ background: theme.toolbar.activeBg, color: theme.node.activeStroke }}>
                        <Bot className="size-4" />
                    </span>
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate text-sm font-semibold">INTX Agent</span>
                        <span className="rounded-full px-1.5 py-0.5 text-xs font-medium" style={{ background: theme.toolbar.itemHover, color: theme.node.muted }}>
                            原生
                        </span>
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                    <ExternalBridgePopover theme={theme} />
                    <Tooltip title="撤销上一步画布改动">
                        <Button type="text" size="small" disabled={!canvasContext?.canUndo || running} icon={<Undo2 className="size-4" />} onClick={handleUndo} />
                    </Tooltip>
                    <Tooltip title="会话历史">
                        <Button
                            type={showHistory ? "default" : "text"}
                            size="small"
                            icon={<History className="size-4" />}
                            onClick={() => setShowHistory((v) => !v)}
                        />
                    </Tooltip>
                    <Tooltip title="新建对话">
                        <Button type="text" size="small" icon={<Plus className="size-4" />} onClick={handleNewSession} />
                    </Tooltip>
                    <Tooltip title={t("common.close")}>
                        <Button type="text" size="small" icon={<PanelRightClose className="size-4" />} onClick={closePanel} />
                    </Tooltip>
                </div>
            </header>

            {showHistory ? (
                <div className="thin-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
                    <div className="mb-2 flex items-center justify-between text-xs font-medium" style={{ color: theme.node.muted }}>
                        <span>当前画布历史对话（{sessions.length}）</span>
                        <button type="button" className="cursor-pointer underline-offset-2 hover:underline" onClick={() => setShowHistory(false)}>
                            返回对话
                        </button>
                    </div>
                    {sessions.length === 0 ? (
                        <p className="py-10 text-center text-xs" style={{ color: theme.node.muted }}>
                            暂无历史对话，发送消息后会自动保存。
                        </p>
                    ) : (
                        sessions.map((item) => (
                            <div
                                key={item.id}
                                className="group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition"
                                style={{
                                    borderColor: item.id === activeSessionId ? theme.node.activeStroke : theme.node.stroke,
                                    background: item.id === activeSessionId ? theme.toolbar.activeBg : theme.toolbar.itemHover,
                                }}
                            >
                                <button
                                    type="button"
                                    className="min-w-0 flex-1 cursor-pointer text-left"
                                    onClick={() => handleSelectSession(item)}
                                >
                                    <div className="truncate font-medium">{item.title}</div>
                                    <div className="mt-0.5 text-xs opacity-60">
                                        {item.uiMessages.length} 条消息 · {new Date(item.updatedAt).toLocaleString()}
                                    </div>
                                </button>
                                <Button
                                    type="text"
                                    size="small"
                                    danger
                                    icon={<Trash2 className="size-3.5" />}
                                    onClick={() => handleDeleteSession(item.id)}
                                />
                            </div>
                        ))
                    )}
                </div>
            ) : (
                <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
                    {uiMessages.length === 0 ? (
                        <div className="flex h-full flex-col justify-center gap-4 px-2 py-6">
                            <div className="space-y-1.5 text-center">
                                <div className="mx-auto grid size-10 place-items-center rounded-2xl" style={{ background: theme.toolbar.activeBg, color: theme.node.activeStroke }}>
                                    <Sparkles className="size-5" />
                                </div>
                                <h3 className="text-sm font-semibold">画布原生创作助手</h3>
                                <p className="text-xs leading-5" style={{ color: theme.node.muted }}>
                                    直接读取当前画布与模型配置，支持多模态识图、建节点、写提示词、自动连线与视口聚焦。
                                </p>
                            </div>
                            <div className="space-y-1.5">
                                {starters.map((starter) => (
                                    <button
                                        key={starter}
                                        type="button"
                                        className="w-full cursor-pointer rounded-xl border px-3 py-2 text-left text-xs transition hover:opacity-90"
                                        style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover, color: theme.node.text }}
                                        onClick={() => void sendPrompt(starter)}
                                    >
                                        {starter}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        uiMessages.map((msg) => (
                            <div key={msg.id} className={`flex flex-col gap-1.5 ${msg.role === "user" ? "items-end" : "items-start"}`}>
                                {msg.refLabels && msg.refLabels.length > 0 ? (
                                    <div className="flex flex-wrap justify-end gap-1">
                                        {msg.refLabels.map((label, idx) => (
                                            <span
                                                key={`${label}-${idx}`}
                                                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs"
                                                style={{ borderColor: theme.node.stroke, color: theme.node.muted }}
                                            >
                                                <Link2 className="size-3" />@{label}
                                            </span>
                                        ))}
                                    </div>
                                ) : null}
                                {msg.tools && msg.tools.length > 0 ? (
                                    <div className="w-full space-y-1">
                                        {msg.tools.map((tool) => (
                                            <div
                                                key={tool.id}
                                                className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs"
                                                style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}
                                            >
                                                {tool.status === "running" ? (
                                                    <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin" style={{ color: theme.node.activeStroke }} />
                                                ) : tool.status === "done" ? (
                                                    <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                                                ) : (
                                                    <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                                                )}
                                                <Wrench className="size-3 shrink-0 opacity-60" />
                                                <span className="min-w-0 flex-1 truncate">{tool.summary}</span>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                                {msg.text || (msg.role === "assistant" && running && msg === uiMessages[uiMessages.length - 1]) ? (
                                    <div
                                        className={`max-w-[92%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-xs leading-5 ${
                                            msg.role === "error" ? "border border-destructive/40 text-destructive" : ""
                                        }`}
                                        style={
                                            msg.role === "user"
                                                ? { background: theme.toolbar.activeBg, color: theme.node.text }
                                                : msg.role === "assistant"
                                                  ? { background: theme.toolbar.itemHover, color: theme.node.text }
                                                  : undefined
                                        }
                                    >
                                        {msg.text || (
                                            <span className="inline-flex items-center gap-1.5 opacity-70">
                                                <LoaderCircle className="size-3.5 motion-safe:animate-spin" />
                                                思考中…
                                            </span>
                                        )}
                                    </div>
                                ) : null}
                                {msg.usage ? (
                                    <span className="px-1 font-mono text-xs opacity-50">
                                        输入 {msg.usage.input.toLocaleString()} · 输出 {msg.usage.output.toLocaleString()}
                                    </span>
                                ) : null}
                            </div>
                        ))
                    )}
                </div>
            )}

            <div className="shrink-0 border-t p-3" style={{ borderColor: theme.node.stroke }}>
                {canvasReferences.length > 0 || localImages.length > 0 ? (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                        {localImages.map((img) => (
                            <span
                                key={img.id}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border py-0.5 pl-1 pr-1.5 text-xs"
                                style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}
                            >
                                <img src={img.dataUrl} alt="" className="size-5 rounded object-cover" />
                                <span className="max-w-32 truncate">{img.name}</span>
                                <button
                                    type="button"
                                    className="cursor-pointer opacity-60 hover:opacity-100"
                                    aria-label="移除图片"
                                    onClick={() => setLocalImages((prev) => prev.filter((item) => item.id !== img.id))}
                                >
                                    <X className="size-3" />
                                </button>
                            </span>
                        ))}
                        {canvasReferences.map((ref) => {
                            const node = nodesById.get(ref.nodeId);
                            const imgUrl = node?.type === CanvasNodeType.Image ? node.metadata?.content : undefined;
                            const RefIcon =
                                ref.kind === "image"
                                    ? ImageIcon
                                    : ref.kind === "video"
                                      ? Video
                                      : ref.kind === "audio"
                                        ? Music2
                                        : FileText;
                            return (
                                <span
                                    key={ref.nodeId}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border py-0.5 pl-1 pr-1.5 text-xs"
                                    style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}
                                >
                                    {imgUrl ? (
                                        <img src={imgUrl} alt="" className="size-5 rounded object-cover" />
                                    ) : (
                                        <RefIcon className="size-3.5 shrink-0 opacity-70" />
                                    )}
                                    <span className="max-w-32 truncate">{ref.label}</span>
                                    <button
                                        type="button"
                                        className="cursor-pointer opacity-60 hover:opacity-100"
                                        aria-label="移除引用"
                                        onClick={() => handleRemoveReference(ref.nodeId)}
                                    >
                                        <X className="size-3" />
                                    </button>
                                </span>
                            );
                        })}
                    </div>
                ) : null}

                <div className="rounded-2xl border p-2.5" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(event) => {
                            if (event.target.files?.length) void appendLocalImageFiles(event.target.files);
                            event.target.value = "";
                        }}
                    />
                    <textarea
                        ref={textareaRef}
                        rows={3}
                        value={prompt}
                        disabled={running}
                        placeholder="给 INTX Agent 发消息，支持粘贴截图或右键画布节点引用识图…"
                        className="thin-scrollbar w-full resize-none bg-transparent text-xs leading-5 outline-none"
                        style={{ color: theme.node.text }}
                        onChange={(event) => setAgentState({ prompt: event.target.value })}
                        onPaste={(event) => {
                            const files = Array.from(event.clipboardData?.items || [])
                                .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
                                .map((item) => item.getAsFile())
                                .filter((file): file is File => Boolean(file));
                            if (files.length) {
                                event.preventDefault();
                                void appendLocalImageFiles(files);
                            }
                        }}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey && !isImeComposing(event)) {
                                event.preventDefault();
                                void sendPrompt();
                            }
                        }}
                    />
                    <div className="mt-2 flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-1 items-center gap-1">
                            <Tooltip title="上传本地参考图（也支持直接 Ctrl+V 粘贴截图）">
                                <Button
                                    type="text"
                                    size="small"
                                    disabled={running || localImages.length >= 4}
                                    icon={<ImagePlus className="size-3.5" />}
                                    onClick={() => fileInputRef.current?.click()}
                                />
                            </Tooltip>
                            <Tooltip title={selectedNodes.length ? `引用当前选中的 ${selectedNodes.length} 个画布节点（图片支持多模态识图）` : "先在画布选中节点后点击引用"}>
                                <Button
                                    type="text"
                                    size="small"
                                    disabled={running || selectedNodes.length === 0}
                                    icon={<Link2 className="size-3.5" />}
                                    onClick={handleAttachSelected}
                                />
                            </Tooltip>
                            <Dropdown
                                trigger={["click"]}
                                menu={{
                                    items: CREATIVE_SKILLS.map((skill) => ({
                                        key: skill.key,
                                        label: skill.label,
                                        onClick: () => setAgentState({ prompt: skill.prompt }),
                                    })),
                                }}
                            >
                                <Tooltip title="创作技能模板">
                                    <Button type="text" size="small" disabled={running} icon={<BookOpen className="size-3.5" />} />
                                </Tooltip>
                            </Dropdown>
                            {textModels.length > 0 ? (
                                <Select
                                    size="small"
                                    className="min-w-0 flex-1"
                                    value={selectedModel || undefined}
                                    options={textModels}
                                    showSearch
                                    optionFilterProp="label"
                                    onChange={(val) => {
                                        setSelectedModel(val);
                                        writeSavedModel(val);
                                    }}
                                />
                            ) : (
                                <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => openConfigDialog(false)}>
                                    配置文本模型
                                </Button>
                            )}
                        </div>
                        {running ? (
                            <Tooltip title="立即停止">
                                <button
                                    type="button"
                                    onClick={handleStop}
                                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full bg-destructive text-destructive-foreground transition active:scale-95"
                                    aria-label="停止"
                                >
                                    <Square className="size-3 fill-current" />
                                </button>
                            </Tooltip>
                        ) : (
                            <Tooltip title="发送 (Enter)">
                                <button
                                    type="button"
                                    disabled={!prompt.trim() && localImages.length === 0 && canvasReferences.length === 0}
                                    onClick={() => void sendPrompt()}
                                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-full transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
                                    style={{ background: theme.node.activeStroke, color: theme.canvas.background }}
                                    aria-label="发送"
                                >
                                    <ArrowUp className="size-3.5" strokeWidth={2.4} />
                                </button>
                            </Tooltip>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
