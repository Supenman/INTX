import { useCallback, useEffect, useRef, useState } from "react";
import { App } from "antd";
import { useNavigate } from "react-router-dom";

import i18n from "@/i18n";
import { acquireAgentClientId, AGENT_PROTOCOL_VERSION, isDesktopApp } from "@/lib/agent/agent-client";
import { createAgentEventStream } from "@/lib/agent/agent-reconnect";
import { executeAgentToolCall } from "@/lib/agent/agent-tool-call-handler";
import { activateAgentClient, postState } from "@/services/api/canvas-agent";
import { useAgentStore, type AgentCanvasContext } from "@/stores/use-agent-store";

function parseEventData<T>(event: MessageEvent): T | null {
    try {
        return JSON.parse(String(event.data || "")) as T;
    } catch {
        return null;
    }
}

/**
 * Headless bridge connecting the live INTX canvas to an external MCP/CLI agent
 * via the local `@supenman/canvas-agent` bridge server.
 *
 * Mounted globally in UserLayout so external agents (Claude Code, Cursor, Codex, etc.)
 * can inspect and operate the canvas even when the right-hand Native Agent panel is closed.
 */
export function useExternalAgentBridge() {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const url = useAgentStore((state) => state.url);
    const token = useAgentStore((state) => state.token);
    const enabled = useAgentStore((state) => state.enabled);
    const silentConnect = useAgentStore((state) => state.silentConnect);
    const setAgentState = useAgentStore((state) => state.setAgentState);
    const pushEventLog = useAgentStore((state) => state.addEventLog);

    const endpoint = url.trim().replace(/\/$/, "");
    const [clientReady, setClientReady] = useState(false);
    const clientIdRef = useRef("");
    const canvasContextRef = useRef<AgentCanvasContext | null>(useAgentStore.getState().canvasContext);

    const addEventLog = useCallback(
        (title: string, detail?: unknown) => {
            const text = typeof detail === "string" ? detail : detail ? JSON.stringify(detail).slice(0, 240) : "";
            pushEventLog({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                time: new Date().toLocaleTimeString(),
                title,
                text,
                raw: detail,
            });
        },
        [pushEventLog],
    );

    useEffect(() => {
        let active = true;
        void acquireAgentClientId().then((id) => {
            if (!active) return;
            clientIdRef.current = id;
            setClientReady(true);
        });
        return () => {
            active = false;
        };
    }, []);

    // Maintain SSE connection to the local external bridge when enabled.
    useEffect(() => {
        if (!clientReady || !enabled || !endpoint || !token.trim()) return;
        const clientId = clientIdRef.current;
        let disposed = false;
        const isCurrent = () => !disposed && clientIdRef.current === clientId;

        return createAgentEventStream({
            url: `${endpoint}/events?token=${encodeURIComponent(token)}&clientId=${encodeURIComponent(clientId)}`,
            isDesktop: isDesktopApp(),
            onHello: (event, close) => {
                if (!isCurrent()) return;
                const hello = parseEventData<{ protocolVersion?: number }>(event);
                if (hello?.protocolVersion !== AGENT_PROTOCOL_VERSION) {
                    const text = i18n.t("agent.runtime.agentOutdated", { defaultValue: "本地外部桥接版本过旧，请重启升级后重连。" });
                    close();
                    setAgentState({
                        enabled: false,
                        connected: false,
                        activity: i18n.t("agent.runtime.restartRequired", { defaultValue: "需要重启桥接服务" }),
                        connectError: text,
                    });
                    addEventLog("version_mismatch", hello);
                    if (!silentConnect) message.error(text);
                    return;
                }
                setAgentState({
                    connected: true,
                    connectError: "",
                    activity: i18n.t("agent.runtime.connected", { defaultValue: "外部桥接已连接" }),
                });
                void postState(endpoint, token, clientId, canvasContextRef.current?.snapshot || null);
                if (document.visibilityState === "visible" && document.hasFocus()) {
                    void activateAgentClient(endpoint, token, clientId);
                }
            },
            onAgentEvent: () => {
                // Native Agent handles in-app chat; external bridge only needs tool_call & state sync.
            },
            onToolCall: (event) => {
                if (!isCurrent()) return;
                const data = parseEventData<{ requestId: string; name: string; input?: Record<string, unknown> }>(event);
                if (!data) return;
                void executeAgentToolCall({
                    endpoint,
                    token,
                    clientId,
                    payload: data,
                    getCanvasContext: () => canvasContextRef.current,
                    navigate,
                    onLog: (label, detail) => addEventLog(label, detail),
                });
            },
            onRetrying: (attempt, max) => {
                if (!isCurrent()) return;
                setAgentState({
                    connected: false,
                    connectError: "",
                    activity: i18n.t("agent.runtime.reconnectingAttempt", { attempt, max, defaultValue: `正在重连外部桥接 (${attempt}/${max})` }),
                });
            },
            onExhausted: () => {
                if (!isCurrent()) return;
                setAgentState({
                    enabled: false,
                    connected: false,
                    activity: i18n.t("agent.runtime.connectionFailed", { defaultValue: "外部桥接未连接" }),
                    connectError: silentConnect
                        ? ""
                        : i18n.t("agent.runtime.connectionFailedDescription", { defaultValue: "无法连接本地桥接服务，请确认 canvas-agent 已启动。" }),
                });
            },
        });
    }, [addEventLog, clientReady, enabled, endpoint, message, navigate, setAgentState, silentConnect, token]);

    // Sync canvas snapshots (throttled 300ms) to the external bridge while connected.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        const unsubscribe = useAgentStore.subscribe((state) => {
            if (state.canvasContext === canvasContextRef.current) return;
            canvasContextRef.current = state.canvasContext;
            if (!useAgentStore.getState().connected || !clientIdRef.current) return;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                void postState(endpoint, token, clientIdRef.current, canvasContextRef.current?.snapshot || null);
            }, 300);
        });
        return () => {
            unsubscribe();
            if (timer) clearTimeout(timer);
        };
    }, [endpoint, token]);

    // Mark this window as the active target for external MCP tool calls on focus.
    useEffect(() => {
        if (!clientReady || !endpoint || !token.trim()) return;
        const activate = () => {
            if (!useAgentStore.getState().connected || !clientIdRef.current) return;
            if (document.visibilityState === "visible") {
                void activateAgentClient(endpoint, token, clientIdRef.current);
            }
        };
        window.addEventListener("focus", activate);
        document.addEventListener("visibilitychange", activate);
        return () => {
            window.removeEventListener("focus", activate);
            document.removeEventListener("visibilitychange", activate);
        };
    }, [clientReady, endpoint, token]);
}
