import { useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Tooltip } from "antd";
import { History, PanelRightClose, Plus, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ExternalBridgePopover } from "@/components/agent/external-bridge-popover";
import { NativeAgentComposer } from "@/components/agent/native-agent-composer";
import { NativeAgentHistoryView, NativeAgentMessages, NativeAgentSkillsView } from "@/components/agent/native-agent-messages";
import { buildAgentReferencesFromNodes } from "@/lib/agent/canvas-reference-handoff";
import {
    deleteCustomNativeSkill,
    loadAllNativeSkills,
    saveCustomNativeSkill,
    type NativeAgentSkill,
} from "@/lib/agent/harness/native-skill-store";
import { runNativeAgentTurn } from "@/lib/agent/harness/runtime";
import {
    deleteProjectSession,
    loadProjectSessions,
    saveProjectSession,
    type NativeAgentSession,
    type NativeUiMessage,
} from "@/lib/agent/harness/session-store";
import { canvasThemes } from "@/lib/canvas-theme";
import { readFileAsDataUrl } from "@/lib/image-utils";
import type { NativeAgentMessage, NativeAgentMessagePart } from "@/services/api/agent-chat";
import { imageToDataUrl } from "@/services/image-storage";
import { useAgentStore } from "@/stores/use-agent-store";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

const MODEL_PREF_KEY = "intx:native-agent-model:v1";

type PanelView = "chat" | "history" | "skills";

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
    const pendingAutoRun = useAgentStore((state) => state.pendingAutoRun);
    const setAgentState = useAgentStore((state) => state.setAgentState);

    const projectId = canvasContext?.snapshot.projectId || "global";
    const textModels = useMemo(() => selectableModelsByCapability(config, "text").map((value) => ({ value, label: modelOptionLabel(config, value) })), [config]);

    const [selectedModel, setSelectedModel] = useState<string>(() => readSavedModel() || config.textModel || config.model || "");
    const [contextScope, setContextScope] = useState<"canvas" | "selection">("canvas");
    const [running, setRunning] = useState(false);
    const [panelView, setPanelView] = useState<PanelView>("chat");
    const [sessions, setSessions] = useState<NativeAgentSession[]>(() => loadProjectSessions(projectId));
    const [activeSessionId, setActiveSessionId] = useState<string>(() => `ns-${Date.now()}`);
    const [uiMessages, setUiMessages] = useState<NativeUiMessage[]>([]);
    const [localImages, setLocalImages] = useState<Array<{ id: string; name: string; dataUrl: string }>>([]);
    const [skills, setSkills] = useState<NativeAgentSkill[]>(() => loadAllNativeSkills());
    const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

    const historyRef = useRef<NativeAgentMessage[]>([]);
    const abortRef = useRef<AbortController | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const prevRefCountRef = useRef(0);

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
        setPanelView("chat");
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
        if (el && panelView === "chat") el.scrollTop = el.scrollHeight;
    }, [uiMessages, running, panelView]);

    useEffect(() => () => abortRef.current?.abort(), []);

    useEffect(() => {
        if (canvasReferences.length > prevRefCountRef.current) {
            setPanelView("chat");
            setTimeout(() => textareaRef.current?.focus(), 40);
        }
        prevRefCountRef.current = canvasReferences.length;
    }, [canvasReferences.length]);

    const autoRunConsumedRef = useRef<number>(0);
    useEffect(() => {
        if (!pendingAutoRun || !canvasContext || running) return;
        if (autoRunConsumedRef.current === pendingAutoRun.ts) return;
        autoRunConsumedRef.current = pendingAutoRun.ts;
        if (pendingAutoRun.model) {
            setSelectedModel(pendingAutoRun.model);
            writeSavedModel(pendingAutoRun.model);
        }
        setAgentState({ pendingAutoRun: null });
        const timer = setTimeout(() => {
            void sendPrompt(pendingAutoRun.prompt);
        }, 80);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingAutoRun, canvasContext, running]);

    const canvasNodes = useMemo(
        () => (canvasContext?.snapshot.nodes || []).filter((node) => node.type !== CanvasNodeType.Group),
        [canvasContext?.snapshot.nodes],
    );
    const selectedIds = canvasContext?.snapshot.selectedNodeIds || [];
    const selectedNodes = useMemo(() => canvasNodes.filter((node) => selectedIds.includes(node.id)), [canvasNodes, selectedIds]);

    const starters = useMemo(
        () =>
            selectedNodes.length > 0
                ? ["分析我选中的图片/节点，并扩写更精细的画面提示词", "基于选中节点在右侧创建 3 个分镜图片节点并连线", "把当前选中的节点整理成一个分组并排布整齐"]
                : ["帮我在画布中心创建一个 16:9 图片节点", "拆 4 个 9:16 雨夜悬疑短剧分镜节点并排布成组", "创建一个角色设定文本节点并连向一个生图节点"],
        [selectedNodes.length],
    );

    const toggleCanvasNodeRef = (node: CanvasNodeData) => {
        if (canvasReferences.some((item) => item.nodeId === node.id)) {
            setAgentState({ canvasReferences: canvasReferences.filter((item) => item.nodeId !== node.id) });
            return;
        }
        const handoff = buildAgentReferencesFromNodes([node], canvasReferences, prompt);
        setAgentState({ canvasReferences: handoff.canvasReferences });
    };

    const handlePickMention = (node: CanvasNodeData, replaceStart: number, replaceLen: number) => {
        const label = node.title?.trim() || node.id;
        const nextPrompt = `${prompt.slice(0, replaceStart)}@${label} ${prompt.slice(replaceStart + replaceLen)}`;
        const handoff = buildAgentReferencesFromNodes([node], canvasReferences, nextPrompt);
        setAgentState({ prompt: nextPrompt, canvasReferences: handoff.canvasReferences });
        setTimeout(() => textareaRef.current?.focus(), 20);
    };

    const handlePickSkill = (skill: NativeAgentSkill, replaceStart?: number, replaceLen?: number) => {
        if (replaceStart !== undefined && replaceLen !== undefined) {
            const nextPrompt = `${prompt.slice(0, replaceStart)}${skill.prompt}${prompt.slice(replaceStart + replaceLen)}`.trim();
            setAgentState({ prompt: nextPrompt });
        } else {
            setAgentState({ prompt: skill.prompt });
        }
        setPanelView("chat");
        setTimeout(() => textareaRef.current?.focus(), 20);
    };

    const appendLocalImageFiles = async (files: FileList | File[]) => {
        const imageFiles = Array.from(files).filter((file) => file.type.startsWith("image/"));
        if (!imageFiles.length) return;
        const remaining = Math.max(0, 4 - localImages.length);
        if (remaining === 0) return void message.warning(t("agent.nativePanel.maxLocalImages"));
        const added: Array<{ id: string; name: string; dataUrl: string }> = [];
        for (const file of imageFiles.slice(0, remaining)) {
            try {
                const dataUrl = await readFileAsDataUrl(file);
                if (dataUrl.startsWith("data:")) added.push({ id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: file.name || t("agent.nativePanel.pastedImage"), dataUrl });
            } catch {}
        }
        if (added.length) {
            setPanelView("chat");
            setLocalImages((prev) => [...prev, ...added].slice(0, 4));
        }
    };

    const buildUserMultimodalMessage = async (text: string): Promise<{ message: Extract<NativeAgentMessage, { role: "user" }>; refLabels: string[] }> => {
        const snapshot = useAgentStore.getState().canvasContext?.snapshot;
        const byId = new Map((snapshot?.nodes || []).map((node) => [node.id, node]));
        const refLabels: string[] = [];
        const imageParts: NativeAgentMessagePart[] = [];
        const textNotes: string[] = [];

        for (const ref of canvasReferences.slice(0, 4)) {
            const node = byId.get(ref.nodeId);
            refLabels.push(ref.label || ref.title);
            if (!node) continue;
            if (node.type === CanvasNodeType.Image && (node.metadata?.content || node.metadata?.storageKey)) {
                try {
                    const content = node.metadata.content || "";
                    const dataUrl = content.startsWith("data:") ? content : await imageToDataUrl({ storageKey: node.metadata.storageKey, url: content || ref.previewUrl });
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
        return imageParts.length > 0
            ? { message: { role: "user", content: [{ type: "text", text: fullText }, ...imageParts] }, refLabels }
            : { message: { role: "user", content: fullText }, refLabels };
    };

    const sendPrompt = async (rawText?: string) => {
        const trimmed = (rawText ?? prompt).trim();
        const hasAttachments = localImages.length > 0 || canvasReferences.length > 0;
        const text = trimmed || (hasAttachments ? t("agent.nativePanel.defaultAttachmentPrompt") : "");
        if (!text || running) return;
        if (!selectedModel) {
            message.warning(t("agent.nativePanel.noModelWarning"));
            openConfigDialog(false);
            return;
        }

        setPanelView("chat");
        setRunning(true);
        setAgentState({ activity: t("agent.nativePanel.thinkingActivity") });
        const { message: userPayload, refLabels } = await buildUserMultimodalMessage(text);
        if (!rawText) {
            setAgentState({ prompt: "", canvasReferences: [] });
            setLocalImages([]);
        }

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
            if (abortRef.current !== controller) return;
            latestUiMessages = updater(latestUiMessages);
            setUiMessages(latestUiMessages);
        };

        try {
            const bridge = {
                getSnapshot: () => {
                    const context = useAgentStore.getState().canvasContext;
                    return context?.snapshot.projectId === projectId ? context.snapshot : null;
                },
                applyOps: (ops: NonNullable<Parameters<NonNullable<typeof canvasContext>["applyOps"]>[0]>) => {
                    const context = useAgentStore.getState().canvasContext;
                    if (controller.signal.aborted || context?.snapshot.projectId !== projectId) return null;
                    return context.applyChatOps?.(ops) ?? context.applyOps(ops);
                },
            };
            const result = await runNativeAgentTurn({
                config: useConfigStore.getState().config,
                modelValue: selectedModel,
                history: historyRef.current,
                userMessage: userPayload,
                bridge,
                contextScope,
                signal: controller.signal,
                onTextDelta: (fullText) => updateUi((prev) => prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, text: fullText } : msg))),
                onToolUpdate: (trace) =>
                    updateUi((prev) =>
                        prev.map((msg) => {
                            if (msg.id !== assistantMsgId) return msg;
                            const existing = msg.tools || [];
                            const idx = existing.findIndex((item) => item.id === trace.id);
                            return { ...msg, tools: idx >= 0 ? existing.map((item, i) => (i === idx ? trace : item)) : [...existing, trace] };
                        }),
                    ),
            });

            if (abortRef.current !== controller) return;
            historyRef.current = result.updatedHistory;
            const finalText = result.finalText || t(result.mutated ? "agent.nativePanel.doneMutated" : "agent.nativePanel.done");
            const generationRequestIds = result.inlineGenerationRequestIds.length ? result.inlineGenerationRequestIds : undefined;
            updateUi((prev) => prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, text: finalText, usage: result.usage, generationRequestIds } : msg)));

            const firstUserText = latestUiMessages.find((m) => m.role === "user")?.text || text;
            setSessions(saveProjectSession({ id: activeSessionId, projectId, title: firstUserText, updatedAt: Date.now(), uiMessages: latestUiMessages, history: historyRef.current }));
        } catch (error) {
            if (!controller.signal.aborted) {
                const errText = error instanceof Error ? error.message : t("agent.nativePanel.requestFailed");
                updateUi((prev) => prev.map((msg) => (msg.id === assistantMsgId ? { ...msg, role: "error", text: errText } : msg)));
            }
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setRunning(false);
            setAgentState({ activity: t("agent.nativePanel.ready") });
        }
    };

    const handleNewSession = () => {
        abortRef.current?.abort();
        abortRef.current = null;
        setRunning(false);
        setPanelView("chat");
        setActiveSessionId(`ns-${Date.now()}`);
        historyRef.current = [];
        setUiMessages([]);
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <header className="flex h-11 shrink-0 items-center justify-between gap-2 px-3">
                <button
                    type="button"
                    onClick={() => setPanelView((v) => (v === "history" ? "chat" : "history"))}
                    className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-1.5 py-1 text-left transition hover:bg-[var(--surface-card-hover)]"
                    style={{ background: panelView === "history" ? theme.toolbar.activeBg : undefined }}
                    title={t("agent.nativePanel.switchHistoryTitle")}
                >
                    <History className="size-3.5 shrink-0 opacity-60" />
                    <span className="truncate text-xs font-semibold">
                        {sessions.find((item) => item.id === activeSessionId)?.title || t("agent.nativePanel.newChat")}
                    </span>
                </button>
                <div className="flex shrink-0 items-center gap-0.5">
                    <Tooltip title={t("agent.nativePanel.newChat")}>
                        <Button type="text" size="small" icon={<Plus className="size-4" />} onClick={handleNewSession} />
                    </Tooltip>
                    <Tooltip title={t("agent.nativePanel.undoCanvas")}>
                        <Button
                            type="text"
                            size="small"
                            disabled={!canvasContext?.canUndo || running}
                            icon={<Undo2 className="size-4" />}
                            onClick={() => {
                                if (useAgentStore.getState().canvasContext?.undoOps()) message.success(t("agent.nativePanel.undidCanvas"));
                            }}
                        />
                    </Tooltip>
                    <ExternalBridgePopover theme={theme} />
                    <Tooltip title={t("common.close")}>
                        <Button type="text" size="small" icon={<PanelRightClose className="size-4" />} onClick={closePanel} />
                    </Tooltip>
                </div>
            </header>

            {textModels.length === 0 ? (
                <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-xs" style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}>
                    <span className="truncate font-medium">{t("agent.nativePanel.noModelBanner")}</span>
                    <Button size="small" onClick={() => openConfigDialog(false)}>
                        {t("agent.nativePanel.goModelConfig")}
                    </Button>
                </div>
            ) : null}

            {panelView === "skills" ? (
                <NativeAgentSkillsView
                    theme={theme}
                    skills={skills}
                    onPickSkill={(skill) => handlePickSkill(skill)}
                    onSaveSkill={(draft) => {
                        if (!draft.name.trim() || !draft.prompt.trim()) return void message.warning(t("agent.nativePanel.skillFieldsRequired"));
                        setSkills(saveCustomNativeSkill(draft));
                        message.success(t("agent.nativePanel.skillSaved"));
                    }}
                    onDeleteSkill={(id) => {
                        setSkills(deleteCustomNativeSkill(id));
                        message.success(t("agent.nativePanel.skillDeleted"));
                    }}
                    onBack={() => setPanelView("chat")}
                />
            ) : panelView === "history" ? (
                <NativeAgentHistoryView
                    theme={theme}
                    sessions={sessions}
                    activeSessionId={activeSessionId}
                    onSelectSession={(session) => {
                        if (running) return;
                        setActiveSessionId(session.id);
                        setUiMessages(session.uiMessages);
                        historyRef.current = session.history;
                        setPanelView("chat");
                    }}
                    onDeleteSession={(sessionId) => {
                        for (const message of sessions.find((session) => session.id === sessionId)?.uiMessages ?? []) {
                            message.generationRequestIds?.forEach((id) => canvasContext?.cancelGenerationCard?.(id));
                        }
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
                    }}
                    onBack={() => setPanelView("chat")}
                />
            ) : (
                <NativeAgentMessages
                    theme={theme}
                    scrollRef={scrollRef}
                    messages={uiMessages}
                    running={running}
                    starters={starters}
                    copiedMsgId={copiedMsgId}
                    onSendStarter={(item) => void sendPrompt(item)}
                    onCopyMessage={(id, text) => {
                        void navigator.clipboard.writeText(text).then(() => {
                            setCopiedMsgId(id);
                            message.success(t("agent.nativePanel.copiedReply"));
                            setTimeout(() => setCopiedMsgId((curr) => (curr === id ? null : curr)), 1600);
                        });
                    }}
                    onRegenerateLast={() => {
                        const lastUser = [...uiMessages].reverse().find((m) => m.role === "user");
                        if (lastUser) void sendPrompt(lastUser.text);
                    }}
                />
            )}

            <NativeAgentComposer
                theme={theme}
                textareaRef={textareaRef}
                prompt={prompt}
                running={running}
                canvasNodes={canvasNodes}
                canvasReferences={canvasReferences}
                localImages={localImages}
                skills={skills}
                textModels={textModels}
                selectedModel={selectedModel}
                contextScope={contextScope}
                onPromptChange={(value) => setAgentState({ prompt: value })}
                onPickMention={handlePickMention}
                onToggleCanvasNodeRef={toggleCanvasNodeRef}
                onClearCanvasRefs={() => setAgentState({ canvasReferences: [] })}
                onRemoveCanvasRef={(nodeId) => setAgentState({ canvasReferences: canvasReferences.filter((item) => item.nodeId !== nodeId) })}
                onAppendLocalImages={(files) => void appendLocalImageFiles(files)}
                onRemoveLocalImage={(id) => setLocalImages((prev) => prev.filter((item) => item.id !== id))}
                onPickSkill={handlePickSkill}
                onOpenSkillsManager={() => setPanelView((v) => (v === "skills" ? "chat" : "skills"))}
                onSelectModel={(val) => {
                    setSelectedModel(val);
                    writeSavedModel(val);
                }}
                onOpenConfig={() => openConfigDialog(false)}
                onContextScopeChange={setContextScope}
                onSend={() => void sendPrompt()}
                onStop={() => {
                    abortRef.current?.abort();
                    abortRef.current = null;
                    setRunning(false);
                    setAgentState({ activity: t("agent.nativePanel.ready") });
                }}
            />
        </div>
    );
}
