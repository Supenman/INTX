import { useState, type RefObject } from "react";
import { Button, Input } from "antd";
import {
    AlertCircle,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    Copy,
    Loader2,
    Plus,
    RotateCcw,
    Sparkles,
    Trash2,
    Wrench,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Streamdown } from "streamdown";
import { AgentGenerationCard } from "./agent-generation-card";

import type { NativeAgentSkill } from "@/lib/agent/harness/native-skill-store";
import type { NativeAgentSession, NativeUiMessage } from "@/lib/agent/harness/session-store";
import type { CanvasTheme } from "@/lib/canvas-theme";

export function NativeAgentSkillsView({
    theme,
    skills,
    onPickSkill,
    onSaveSkill,
    onDeleteSkill,
    onBack,
}: {
    theme: CanvasTheme;
    skills: NativeAgentSkill[];
    onPickSkill: (skill: NativeAgentSkill) => void;
    onSaveSkill: (draft: { name: string; description: string; prompt: string }) => void;
    onDeleteSkill: (id: string) => void;
    onBack: () => void;
}) {
    const { t } = useTranslation();
    const [draft, setDraft] = useState<{ name: string; description: string; prompt: string } | null>(null);

    return (
        <div className="thin-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium" style={{ color: theme.node.muted }}>
                    {t("agent.nativePanel.skillsHeader")}
                </span>
                <div className="flex items-center gap-1.5">
                    <Button
                        size="small"
                        icon={<Plus className="size-3.5" />}
                        onClick={() => setDraft({ name: "", description: "", prompt: "" })}
                    >
                        {t("agent.nativePanel.newSkill")}
                    </Button>
                    <button
                        type="button"
                        className="cursor-pointer text-xs underline-offset-2 hover:underline"
                        style={{ color: theme.node.muted }}
                        onClick={onBack}
                    >
                        {t("agent.nativePanel.back")}
                    </button>
                </div>
            </div>

            {draft ? (
                <div className="space-y-2 rounded-xl border p-3" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}>
                    <Input
                        size="small"
                        placeholder={t("agent.nativePanel.skillNamePlaceholder")}
                        value={draft.name}
                        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    />
                    <Input
                        size="small"
                        placeholder={t("agent.nativePanel.skillDescPlaceholder")}
                        value={draft.description}
                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                    />
                    <Input.TextArea
                        rows={3}
                        placeholder={t("agent.nativePanel.skillPromptPlaceholder")}
                        value={draft.prompt}
                        onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
                    />
                    <div className="flex justify-end gap-1.5">
                        <Button size="small" onClick={() => setDraft(null)}>
                            {t("agent.nativePanel.cancel")}
                        </Button>
                        <Button
                            size="small"
                            type="primary"
                            onClick={() => {
                                onSaveSkill(draft);
                                setDraft(null);
                            }}
                        >
                            {t("agent.nativePanel.saveSkill")}
                        </Button>
                    </div>
                </div>
            ) : null}

            <div className="space-y-2">
                {skills.map((skill) => (
                    <div
                        key={skill.id}
                        className="group rounded-xl border p-2.5 transition"
                        style={{ borderColor: theme.node.stroke, background: theme.node.fill }}
                    >
                        <div className="flex items-start justify-between gap-2">
                            <button
                                type="button"
                                className="min-w-0 flex-1 cursor-pointer text-left"
                                onClick={() => onPickSkill(skill)}
                            >
                                <div className="flex items-center gap-1.5">
                                    <span className="truncate text-xs font-semibold">{skill.name}</span>
                                    {skill.builtin ? (
                                        <span className="rounded px-1 py-0.5 text-xs opacity-60" style={{ background: theme.toolbar.itemHover }}>
                                            {t("agent.nativePanel.builtin")}
                                        </span>
                                    ) : null}
                                </div>
                                {skill.description ? (
                                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed" style={{ color: theme.node.muted }}>
                                        {skill.description}
                                    </p>
                                ) : null}
                            </button>
                            {!skill.builtin ? (
                                <button
                                    type="button"
                                    className="grid size-6 shrink-0 cursor-pointer place-items-center rounded opacity-60 hover:opacity-100"
                                    aria-label={t("agent.nativePanel.deleteSkillAria")}
                                    onClick={() => onDeleteSkill(skill.id)}
                                >
                                    <Trash2 className="size-3.5" />
                                </button>
                            ) : null}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

export function NativeAgentHistoryView({
    theme,
    sessions,
    activeSessionId,
    onSelectSession,
    onDeleteSession,
    onBack,
}: {
    theme: CanvasTheme;
    sessions: NativeAgentSession[];
    activeSessionId: string;
    onSelectSession: (session: NativeAgentSession) => void;
    onDeleteSession: (sessionId: string) => void;
    onBack: () => void;
}) {
    const { t } = useTranslation();
    return (
        <div className="thin-scrollbar min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 py-3">
            <div className="mb-2 flex items-center justify-between text-xs font-medium" style={{ color: theme.node.muted }}>
                <span>{t("agent.nativePanel.historyHeader", { count: sessions.length })}</span>
                <button type="button" className="cursor-pointer underline-offset-2 hover:underline" onClick={onBack}>
                    {t("agent.nativePanel.backToChat")}
                </button>
            </div>
            {sessions.length === 0 ? (
                <p className="py-10 text-center text-xs" style={{ color: theme.node.muted }}>
                    {t("agent.nativePanel.emptyHistory")}
                </p>
            ) : (
                sessions.map((session) => {
                    const active = session.id === activeSessionId;
                    return (
                        <div
                            key={session.id}
                            className="group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition"
                            style={{
                                borderColor: active ? theme.node.activeStroke : theme.node.stroke,
                                background: active ? theme.toolbar.activeBg : theme.node.fill,
                            }}
                        >
                            <button
                                type="button"
                                className="min-w-0 flex-1 cursor-pointer text-left"
                                onClick={() => onSelectSession(session)}
                            >
                                <div className="truncate font-medium">{session.title}</div>
                                <div className="mt-0.5 text-xs opacity-60">
                                    {t("agent.nativePanel.msgCount", { count: session.uiMessages.length })} · {new Date(session.updatedAt).toLocaleString()}
                                </div>
                            </button>
                            <button
                                type="button"
                                aria-label={t("agent.nativePanel.deleteSessionAria")}
                                className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md opacity-55 transition hover:opacity-100"
                                onClick={() => onDeleteSession(session.id)}
                            >
                                <Trash2 className="size-3.5" />
                            </button>
                        </div>
                    );
                })
            )}
        </div>
    );
}

export function NativeAgentMessages({
    theme,
    scrollRef,
    messages,
    running,
    starters,
    copiedMsgId,
    onSendStarter,
    onCopyMessage,
    onRegenerateLast,
}: {
    theme: CanvasTheme;
    scrollRef: RefObject<HTMLDivElement | null>;
    messages: NativeUiMessage[];
    running: boolean;
    starters: string[];
    copiedMsgId: string | null;
    onSendStarter: (text: string) => void;
    onCopyMessage: (id: string, text: string) => void;
    onRegenerateLast: () => void;
}) {
    const { t } = useTranslation();
    const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

    return (
        <div ref={scrollRef} className="thin-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4">
            {messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-5 px-2 text-center">
                    <div className="space-y-1.5">
                        <div className="mx-auto grid size-10 place-items-center rounded-2xl" style={{ background: theme.toolbar.activeBg, color: theme.node.activeStroke }}>
                            <Sparkles className="size-5" />
                        </div>
                        <div className="text-sm font-semibold">{t("agent.nativePanel.welcomeTitle")}</div>
                        <p className="max-w-xs text-xs leading-relaxed" style={{ color: theme.node.muted }}>
                            {t("agent.nativePanel.welcomeHintPrefix")} <code className="rounded px-1 py-0.5 font-mono" style={{ background: theme.toolbar.itemHover }}>@</code> {t("agent.nativePanel.welcomeHintMid")}<code className="rounded px-1 py-0.5 font-mono" style={{ background: theme.toolbar.itemHover }}>/</code> {t("agent.nativePanel.welcomeHintSuffix")}
                        </p>
                    </div>
                    <div className="flex w-full flex-col gap-1.5">
                        {starters.map((item) => (
                            <button
                                key={item}
                                type="button"
                                onClick={() => onSendStarter(item)}
                                className="cursor-pointer rounded-xl border px-3 py-2 text-left text-xs transition hover:opacity-90"
                                style={{ borderColor: theme.node.stroke, background: theme.node.fill, color: theme.node.text }}
                            >
                                {item}
                            </button>
                        ))}
                    </div>
                </div>
            ) : (
                messages.map((msg, msgIndex) => {
                    const isLast = msgIndex === messages.length - 1;
                    return (
                        <div key={msg.id} className={msg.role === "user" ? "flex flex-col items-end gap-1" : "flex flex-col items-start gap-2"}>
                            {msg.refLabels?.length ? (
                                <div className="flex flex-wrap justify-end gap-1">
                                    {msg.refLabels.map((label, i) => (
                                        <span
                                            key={`${label}-${i}`}
                                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs opacity-80"
                                            style={{ background: theme.toolbar.itemHover }}
                                        >
                                            @{label}
                                        </span>
                                    ))}
                                </div>
                            ) : null}

                            {msg.tools?.length ? (
                                <div className="flex w-full flex-col gap-1">
                                    {msg.tools.map((trace) => {
                                        const expanded = Boolean(expandedTools[trace.id]);
                                        return (
                                            <div
                                                key={trace.id}
                                                className="rounded-lg border px-2.5 py-1.5 text-xs"
                                                style={{ borderColor: theme.node.stroke, background: theme.node.fill }}
                                            >
                                                <button
                                                    type="button"
                                                    className="flex w-full cursor-pointer items-center gap-1.5 text-left"
                                                    onClick={() =>
                                                        setExpandedTools((prev) => ({ ...prev, [trace.id]: !prev[trace.id] }))
                                                    }
                                                >
                                                    {trace.status === "running" ? (
                                                        <Loader2 className="size-3.5 shrink-0 animate-spin opacity-75" />
                                                    ) : trace.status === "error" ? (
                                                        <AlertCircle className="size-3.5 shrink-0 text-destructive" />
                                                    ) : (
                                                        <CheckCircle2 className="size-3.5 shrink-0" style={{ color: theme.node.activeStroke }} />
                                                    )}
                                                    <Wrench className="size-3 shrink-0 opacity-60" />
                                                    <span className="min-w-0 flex-1 truncate font-medium">{trace.summary}</span>
                                                    {expanded ? <ChevronDown className="size-3 shrink-0 opacity-60" /> : <ChevronRight className="size-3 shrink-0 opacity-60" />}
                                                </button>
                                                {expanded && trace.args ? (
                                                    <pre
                                                        className="mt-1.5 max-h-32 overflow-auto rounded p-1.5 font-mono text-xs opacity-75"
                                                        style={{ background: theme.toolbar.itemHover }}
                                                    >
                                                        {trace.args}
                                                    </pre>
                                                ) : null}
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : null}

                            {msg.text || (running && msg.role === "assistant" && isLast) ? (
                                <div
                                    className={`max-w-[92%] break-words rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                                        msg.role === "user"
                                            ? "whitespace-pre-wrap rounded-br-md"
                                            : msg.role === "error"
                                              ? "whitespace-pre-wrap border border-destructive/40 bg-destructive/10 text-destructive"
                                              : "rounded-bl-md"
                                    }`}
                                    style={
                                        msg.role === "user"
                                            ? { background: theme.toolbar.activeBg, color: theme.node.text }
                                            : msg.role === "assistant"
                                              ? { background: theme.node.fill, color: theme.node.text }
                                              : undefined
                                    }
                                >
                                    {msg.role === "assistant" ? (
                                        msg.text ? (
                                            <div className="prose prose-xs dark:prose-invert max-w-none break-words [&_p]:my-1 [&_pre]:my-1.5 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:p-2 [&_ul]:my-1 [&_ol]:my-1">
                                                <Streamdown>{msg.text}</Streamdown>
                                            </div>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 opacity-60">
                                                <Loader2 className="size-3.5 animate-spin" />
                                                {t("agent.nativePanel.thinking")}
                                            </span>
                                        )
                                    ) : (
                                        msg.text
                                    )}
                                </div>
                            ) : null}

                            {msg.role === "assistant" && msg.generationRequestIds?.map((id) => (
                                <AgentGenerationCard key={id} requestId={id} />
                            ))}

                            {msg.role === "assistant" && msg.text && !(running && isLast) ? (
                                <div className="flex items-center gap-2 px-1 text-xs opacity-60">
                                    <button
                                        type="button"
                                        className="inline-flex cursor-pointer items-center gap-1 transition hover:opacity-100"
                                        onClick={() => onCopyMessage(msg.id, msg.text)}
                                    >
                                        {copiedMsgId === msg.id ? <Check className="size-3" /> : <Copy className="size-3" />}
                                        {t("agent.nativePanel.copy")}
                                    </button>
                                    {isLast ? (
                                        <button
                                            type="button"
                                            className="inline-flex cursor-pointer items-center gap-1 transition hover:opacity-100"
                                            onClick={onRegenerateLast}
                                        >
                                            <RotateCcw className="size-3" />
                                            {t("agent.nativePanel.retry")}
                                        </button>
                                    ) : null}
                                    {msg.usage ? (
                                        <span className="font-mono">
                                            {msg.usage.input.toLocaleString()} / {msg.usage.output.toLocaleString()}
                                        </span>
                                    ) : null}
                                </div>
                            ) : null}
                        </div>
                    );
                })
            )}
        </div>
    );
}
