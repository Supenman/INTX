import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Select, Tooltip } from "antd";
import { AlertCircle, ArrowUp, Bot, CheckCircle2, LoaderCircle, PanelRightClose, Plus, Settings2, Sparkles, Square, Undo2, Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";

import { runNativeAgentTurn, type NativeAgentToolTrace } from "@/lib/agent/harness/runtime";
import { canvasThemes } from "@/lib/canvas-theme";
import { isImeComposing } from "@/lib/keyboard-event";
import type { NativeAgentMessage } from "@/services/api/agent-chat";
import { useAgentStore } from "@/stores/use-agent-store";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";

type UiMessage = {
    id: string;
    role: "user" | "assistant" | "error";
    text: string;
    tools?: NativeAgentToolTrace[];
    usage?: { input: number; cached: number; output: number };
};

const MODEL_PREF_KEY = "intx:native-agent-model:v1";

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

    const textModels = useMemo(() => {
        const list = selectableModelsByCapability(config, "text");
        return list.map((value) => ({ value, label: modelOptionLabel(config, value) }));
    }, [config]);

    const [selectedModel, setSelectedModel] = useState<string>(() => {
        const saved = readSavedModel();
        return saved || config.textModel || config.model || "";
    });
    const [input, setInput] = useState("");
    const [running, setRunning] = useState(false);
    const [uiMessages, setUiMessages] = useState<UiMessage[]>([]);
    const historyRef = useRef<NativeAgentMessage[]>([]);
    const abortRef = useRef<AbortController | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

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
        if (el) el.scrollTop = el.scrollHeight;
    }, [uiMessages, running]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const selectedCount = canvasContext?.snapshot.selectedNodeIds.length || 0;
    const starters = useMemo(
        () =>
            selectedCount > 0
                ? [
                      "为选中的节点扩写更精细的画面提示词",
                      "基于选中节点在右侧创建 3 个分镜图片节点并连线",
                      "把当前选中的内容整理成一个文本脚本节点",
                  ]
                : [
                      "帮我在画布中心创建一个图片节点",
                      "拆 4 个雨夜悬疑短剧分镜图片节点并排布好",
                      "创建一个角色设定文本节点并连向一个生图节点",
                  ],
        [selectedCount],
    );

    const handleResetChat = () => {
        abortRef.current?.abort();
        abortRef.current = null;
        setRunning(false);
        historyRef.current = [];
        setUiMessages([]);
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

    const sendPrompt = async (rawText?: string) => {
        const text = (rawText ?? input).trim();
        if (!text || running) return;
        if (!selectedModel) {
            message.warning("请先配置并选择一个文本模型");
            openConfigDialog(false);
            return;
        }

        const userMsgId = `u-${Date.now()}`;
        const assistantMsgId = `a-${Date.now() + 1}`;
        setInput("");
        setRunning(true);
        setUiMessages((prev) => [
            ...prev,
            { id: userMsgId, role: "user", text },
            { id: assistantMsgId, role: "assistant", text: "", tools: [] },
        ]);

        const controller = new AbortController();
        abortRef.current = controller;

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
                userMessage: { role: "user", content: text },
                bridge,
                signal: controller.signal,
                onTextDelta: (fullText) => {
                    setUiMessages((prev) =>
                        prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, text: fullText } : msg)),
                    );
                },
                onToolUpdate: (trace) => {
                    setUiMessages((prev) =>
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
            setUiMessages((prev) =>
                prev.map((msg) =>
                    msg.id === assistantMsgId
                        ? {
                              ...msg,
                              text: result.finalText || (result.mutated ? "已完成画布操作。" : "已完成。"),
                              usage: result.usage,
                          }
                        : msg,
                ),
            );
        } catch (error) {
            if (!controller.signal.aborted) {
                const errText = error instanceof Error ? error.message : "请求失败，请检查模型配置后重试。";
                setUiMessages((prev) =>
                    prev.map((msg) =>
                        msg.id === assistantMsgId ? { ...msg, role: "error", text: errText } : msg,
                    ),
                );
            }
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setRunning(false);
        }
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3" style={{ borderColor: theme.node.stroke }}>
                <div className="flex min-w-0 items-center gap-2">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg" style={{ background: theme.toolbar.activeBg, color: theme.node.activeStroke }}>
                        <Bot className="size-4" />
                    </span>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold">INTX Agent</span>
                            <span className="rounded-full px-1.5 py-0.5 text-xs font-medium" style={{ background: theme.toolbar.itemHover, color: theme.node.muted }}>
                                原生
                            </span>
                        </div>
                    </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <Tooltip title="撤销上一步画布改动">
                        <Button type="text" size="small" disabled={!canvasContext?.canUndo || running} icon={<Undo2 className="size-4" />} onClick={handleUndo} />
                    </Tooltip>
                    <Tooltip title="新建对话">
                        <Button type="text" size="small" icon={<Plus className="size-4" />} onClick={handleResetChat} />
                    </Tooltip>
                    <Tooltip title={t("common.close")}>
                        <Button type="text" size="small" icon={<PanelRightClose className="size-4" />} onClick={closePanel} />
                    </Tooltip>
                </div>
            </header>

            <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
                {uiMessages.length === 0 ? (
                    <div className="flex h-full flex-col justify-center gap-4 px-2 py-6">
                        <div className="space-y-1.5 text-center">
                            <div className="mx-auto grid size-10 place-items-center rounded-2xl" style={{ background: theme.toolbar.activeBg, color: theme.node.activeStroke }}>
                                <Sparkles className="size-5" />
                            </div>
                            <h3 className="text-sm font-semibold">画布原生创作助手</h3>
                            <p className="text-xs leading-5" style={{ color: theme.node.muted }}>
                                直接读取当前画布与模型配置，零连接延迟，支持建节点、写提示词、自动连线与视口聚焦。
                            </p>
                        </div>
                        <div className="space-y-1.5">
                            {starters.map((prompt) => (
                                <button
                                    key={prompt}
                                    type="button"
                                    className="w-full cursor-pointer rounded-xl border px-3 py-2 text-left text-xs transition hover:opacity-90"
                                    style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover, color: theme.node.text }}
                                    onClick={() => void sendPrompt(prompt)}
                                >
                                    {prompt}
                                </button>
                            ))}
                        </div>
                    </div>
                ) : (
                    uiMessages.map((msg) => (
                        <div key={msg.id} className={`flex flex-col gap-1.5 ${msg.role === "user" ? "items-end" : "items-start"}`}>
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

            <div className="shrink-0 border-t p-3" style={{ borderColor: theme.node.stroke }}>
                <div className="rounded-2xl border p-2.5" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                    <textarea
                        rows={3}
                        value={input}
                        disabled={running}
                        placeholder="给 INTX Agent 发消息，例如：帮我拆 4 个镜头节点并连线…"
                        className="thin-scrollbar w-full resize-none bg-transparent text-xs leading-5 outline-none"
                        style={{ color: theme.node.text }}
                        onChange={(event) => setInput(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey && !isImeComposing(event)) {
                                event.preventDefault();
                                void sendPrompt();
                            }
                        }}
                    />
                    <div className="mt-2 flex items-center justify-between gap-2">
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
                                    disabled={!input.trim()}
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
