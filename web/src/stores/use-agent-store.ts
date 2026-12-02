import { create } from "zustand";
import i18n from "@/i18n";

import type { CanvasAgentApplyResult, CanvasAgentOp, CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import type { AgentGenerationCardState } from "@/lib/canvas/agent-generation-card";
import { isAgentPermissionMode } from "@/lib/canvas/agent-permissions";
import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { readLocalAgentConfig } from "@/services/api/canvas-agent";

export type AgentCanvasReference = Pick<CanvasResourceReference, "nodeId" | "label" | "title" | "kind" | "previewUrl" | "text">;
export type AgentEventLog = { id: string; time: string; title: string; text: string; raw?: unknown };
export type AgentPermissionMode = "request" | "automatic" | "full";
export type AgentCanvasContext = {
    snapshot: CanvasAgentSnapshot;
    applyOps: (ops?: CanvasAgentOp[]) => CanvasAgentApplyResult;
    applyChatOps?: (ops: CanvasAgentOp[]) => CanvasAgentApplyResult;
    generationCards?: ReadonlyMap<string, AgentGenerationCardState>;
    confirmGenerationCard?: (id: string, revision: number) => boolean;
    refreshGenerationCard?: (id: string) => void;
    updateGenerationCard?: (id: string, patch: { model?: string; size?: string; count?: number; referenceNodeIds?: string[] }) => void;
    cancelGenerationCard?: (id: string) => void;
    focusNode?: (id: string) => void;
    isGenerationPending?: (nodeId: string) => boolean;
    undoOps: () => CanvasAgentSnapshot | null;
    canUndo: boolean;
};
export type AgentPanelTab = "chat" | "setup" | "history" | "skills" | "log";

export const AGENT_PERMISSION_KEY = "infinite-canvas:agent-permission";

/** 权限偏好跟着人走，不跟项目：换画布不该改变安全习惯。 */
function readStoredPermission(): AgentPermissionMode {
    try {
        const stored = localStorage.getItem(AGENT_PERMISSION_KEY);
        return isAgentPermissionMode(stored) ? stored : "automatic";
    } catch {
        return "automatic";
    }
}

type AgentStore = {
    width: number;
    panelOpen: boolean;
    panelMounted: boolean;
    panelClosing: boolean;
    canvasContext: AgentCanvasContext | null;
    url: string;
    token: string;
    connected: boolean;
    enabled: boolean;
    silentConnect: boolean;
    fragmentBootstrap: boolean;
    prompt: string;
    canvasReferences: CanvasResourceReference[];
    pendingAutoRun: { prompt: string; model?: string; ts: number } | null;
    eventLogs: AgentEventLog[];
    activeTab: AgentPanelTab;
    activity: string;
    connectError: string;
    /** Agent 三档权限；默认 automatic（花钱与删除仍需确认）。 */
    permission: AgentPermissionMode;
    setPermission: (permission: AgentPermissionMode) => void;
    setAgentState: (
        patch: Partial<
            Omit<
                AgentStore,
                | "setAgentState"
                | "setPermission"
                | "connectAgent"
                | "connectLocalAgent"
                | "disconnectAgent"
                | "addEventLog"
                | "clearEventLogs"
                | "openPanel"
                | "closePanel"
                | "togglePanel"
                | "setCanvasContext"
            >
        >,
    ) => void;
    openPanel: () => void;
    closePanel: () => void;
    togglePanel: () => void;
    setCanvasContext: (context: AgentCanvasContext | null) => void;
    connectAgent: (options?: { silent?: boolean }) => void;
    connectLocalAgent: (options?: { silent?: boolean }) => Promise<void>;
    disconnectAgent: (
        patch?: Partial<
            Omit<
                AgentStore,
                | "setAgentState"
                | "setPermission"
                | "connectAgent"
                | "connectLocalAgent"
                | "disconnectAgent"
                | "addEventLog"
                | "clearEventLogs"
                | "openPanel"
                | "closePanel"
                | "togglePanel"
                | "setCanvasContext"
            >
        >,
    ) => void;
    addEventLog: (item: AgentEventLog) => void;
    clearEventLogs: () => void;
};

export const CANVAS_AGENT_PANEL_MOTION_MS = 260;

export const useAgentStore = create<AgentStore>((set, get) => ({
    width: typeof window === "undefined" ? 440 : Number(localStorage.getItem("canvas-agent-panel-width")) || 440,
    panelOpen: false,
    panelMounted: true,
    panelClosing: false,
    canvasContext: null,
    // 桌面版由 connectLocalAgent 从本地配置填入；浏览器里只能从上次手动填写处恢复。
    url: (typeof window !== "undefined" && localStorage.getItem("canvas-agent-url")) || "http://127.0.0.1:17371",
    token: (typeof window !== "undefined" && localStorage.getItem("canvas-agent-token")) || "",
    connected: false,
    enabled: false,
    silentConnect: false,
    fragmentBootstrap: false,
    prompt: "",
    canvasReferences: [],
    pendingAutoRun: null,
    eventLogs: [],
    activeTab: "chat",
    activity: i18n.t("agent.state.ready"),
    connectError: "",
    permission: readStoredPermission(),
    setPermission: (permission) => {
        set({ permission });
        try {
            localStorage.setItem(AGENT_PERMISSION_KEY, permission);
        } catch {
            // 存不下就只在本次会话生效，不因为存储故障拦住权限切换
        }
    },
    setAgentState: (patch) => set(patch),
    openPanel: () => set({ panelOpen: true, panelMounted: true, panelClosing: false }),
    closePanel: () => {
        if (!get().panelMounted || get().panelClosing) return;
        set({ panelOpen: false, panelClosing: true });
        setTimeout(() => {
            if (get().panelClosing) set({ panelClosing: false });
        }, CANVAS_AGENT_PANEL_MOTION_MS);
    },
    togglePanel: () => (get().panelOpen ? get().closePanel() : get().openPanel()),
    setCanvasContext: (canvasContext) => set({ canvasContext }),
    connectAgent: (options) => {
        const silent = options?.silent ?? false;
        const endpoint = get().url.trim().replace(/\/$/, "");
        const token = get().token.trim();
        if (!endpoint || !token) return set({ connectError: silent ? "" : i18n.t("agent.state.connectionRequired") });
        try {
            const parsed = new URL(endpoint);
            if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
        } catch {
            return set({ connectError: silent ? "" : i18n.t("agent.state.invalidUrl") });
        }
        // 仅浏览器兜底会走到这里：记住手动填过的地址和 token。桌面版由本地配置直接覆盖。
        localStorage.setItem("canvas-agent-url", endpoint);
        localStorage.setItem("canvas-agent-token", token);
        // Only set enabled here; useExternalAgentBridge owns SSE initialization.
        set({ url: endpoint, token, enabled: true, silentConnect: silent, fragmentBootstrap: false, activity: i18n.t("agent.status.connecting"), connectError: "" });
    },
    // 桌面版直接读本地桥接服务自己写的配置，用户不需要知道地址和 token。
    connectLocalAgent: async (options) => {
        const config = await readLocalAgentConfig();
        if (!config) {
            if (!options?.silent) set({ connectError: i18n.t("agent.runtime.agentNotFound") });
            return;
        }
        set({ url: config.url, token: config.token });
        get().connectAgent({ silent: true });
    },
    disconnectAgent: (patch = {}) => {
        set({
            enabled: false,
            connected: false,
            silentConnect: false,
            fragmentBootstrap: false,
            activity: i18n.t("agent.state.offline"),
            ...patch,
        });
    },
    addEventLog: (item) => set((state) => ({ eventLogs: [...state.eventLogs.slice(-160), item] })),
    clearEventLogs: () => set({ eventLogs: [] }),
}));
