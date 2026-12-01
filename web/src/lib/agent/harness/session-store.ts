import type { NativeAgentMessage } from "@/services/api/agent-chat";
import type { NativeAgentToolTrace } from "./runtime";

export type NativeUiMessage = {
    id: string;
    role: "user" | "assistant" | "error";
    text: string;
    refLabels?: string[];
    tools?: NativeAgentToolTrace[];
    generationRequestIds?: string[];
    usage?: { input: number; cached: number; output: number };
};

export type NativeAgentSession = {
    id: string;
    projectId: string;
    title: string;
    updatedAt: number;
    uiMessages: NativeUiMessage[];
    history: NativeAgentMessage[];
};

const STORAGE_KEY = "intx:native-agent-sessions:v1";
const MAX_SESSIONS_PER_PROJECT = 15;
const MAX_TOTAL_SESSIONS = 40;

/** 持久化前剥离大体积 base64 图片数据，防止撑爆 localStorage 配额。 */
export function sanitizeHistoryForStorage(history: NativeAgentMessage[]): NativeAgentMessage[] {
    return history.map((msg) => {
        if (msg.role === "user" && Array.isArray(msg.content)) {
            const textOnly = msg.content
                .map((part) => (part.type === "text" ? part.text : "[已附带参考图片]"))
                .join("\n");
            return { role: "user", content: textOnly };
        }
        return msg;
    });
}

function readAllSessions(): NativeAgentSession[] {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? (parsed as NativeAgentSession[]) : [];
    } catch {
        return [];
    }
}

function writeAllSessions(sessions: NativeAgentSession[]) {
    try {
        const trimmed = [...sessions]
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .slice(0, MAX_TOTAL_SESSIONS);
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
        // Ignore storage quota errors cleanly.
    }
}

export function loadProjectSessions(projectId: string): NativeAgentSession[] {
    const key = projectId || "global";
    return readAllSessions()
        .filter((item) => item.projectId === key)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_SESSIONS_PER_PROJECT);
}

export function saveProjectSession(session: NativeAgentSession): NativeAgentSession[] {
    const key = session.projectId || "global";
    const clean: NativeAgentSession = {
        ...session,
        projectId: key,
        title: session.title.trim().slice(0, 40) || "新对话",
        updatedAt: Date.now(),
        history: sanitizeHistoryForStorage(session.history),
    };
    const others = readAllSessions().filter((item) => item.id !== clean.id);
    writeAllSessions([clean, ...others]);
    return loadProjectSessions(key);
}

export function deleteProjectSession(projectId: string, sessionId: string): NativeAgentSession[] {
    const key = projectId || "global";
    const remaining = readAllSessions().filter((item) => item.id !== sessionId);
    writeAllSessions(remaining);
    return loadProjectSessions(key);
}
