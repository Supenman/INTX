import { useState } from "react";
import { App, Button, Input, Popover, Select, Tooltip } from "antd";
import { ArrowUpRight, Check, Copy, Plug, PlugZap, ShieldCheck, Terminal, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { isDesktopApp } from "@/lib/agent/agent-client";
import type { CanvasTheme } from "@/lib/canvas-theme";
import { useAgentStore, type AgentPermissionMode } from "@/stores/use-agent-store";

const BRIDGE_START_CMD = "npx -y @supenman/canvas-agent@latest";
const MCP_SNIPPET = JSON.stringify(
    {
        mcpServers: {
            "intx-canvas": {
                command: "npx",
                args: ["-y", "@supenman/canvas-agent@latest", "mcp"],
            },
        },
    },
    null,
    2,
);

const PERMISSION_OPTION_KEYS: Array<{ value: AgentPermissionMode; labelKey: string }> = [
    { value: "automatic", labelKey: "agent.bridge.permAutomatic" },
    { value: "request", labelKey: "agent.bridge.permRequest" },
    { value: "full", labelKey: "agent.bridge.permFull" },
];

export function ExternalBridgePopover({ theme }: { theme: CanvasTheme }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [copiedKey, setCopiedKey] = useState<"cmd" | "mcp" | null>(null);

    const url = useAgentStore((state) => state.url);
    const token = useAgentStore((state) => state.token);
    const connected = useAgentStore((state) => state.connected);
    const enabled = useAgentStore((state) => state.enabled);
    const activity = useAgentStore((state) => state.activity);
    const connectError = useAgentStore((state) => state.connectError);
    const permission = useAgentStore((state) => state.permission);
    const setAgentState = useAgentStore((state) => state.setAgentState);
    const setPermission = useAgentStore((state) => state.setPermission);
    const connectAgent = useAgentStore((state) => state.connectAgent);
    const connectLocalAgent = useAgentStore((state) => state.connectLocalAgent);
    const disconnectAgent = useAgentStore((state) => state.disconnectAgent);

    const copyText = async (key: "cmd" | "mcp", text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedKey(key);
            message.success(t("agent.bridge.copied"));
            setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
        } catch {
            message.error(t("agent.bridge.copyFailed"));
        }
    };

    const content = (
        <div className="w-80 space-y-3 text-xs" style={{ color: theme.node.text }}>
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold">
                    {connected ? (
                        <PlugZap className="size-3.5" style={{ color: theme.node.activeStroke }} />
                    ) : (
                        <Plug className="size-3.5" style={{ color: theme.node.muted }} />
                    )}
                    <span>{t("agent.bridge.title")}</span>
                </div>
                <span
                    className="rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{
                        background: connected ? theme.toolbar.activeBg : theme.toolbar.itemHover,
                        color: connected ? theme.node.activeStroke : theme.node.muted,
                    }}
                >
                    {t(connected ? "agent.bridge.connected" : enabled ? "agent.bridge.connecting" : "agent.bridge.disconnected")}
                </span>
            </div>

            <p className="leading-relaxed" style={{ color: theme.node.muted }}>
                {t("agent.bridge.description")}
            </p>

            <div className="space-y-1">
                <div className="flex items-center gap-1 font-medium" style={{ color: theme.node.muted }}>
                    <ShieldCheck className="size-3.5" />
                    <span>{t("agent.bridge.permissionLabel")}</span>
                </div>
                <Select
                    size="small"
                    className="w-full"
                    value={permission}
                    options={PERMISSION_OPTION_KEYS.map((item) => ({ value: item.value, label: t(item.labelKey) }))}
                    onChange={(val) => setPermission(val)}
                />
            </div>

            {connected ? (
                <div className="flex items-center justify-between rounded-lg border px-2.5 py-2" style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}>
                    <div className="min-w-0">
                        <div className="truncate font-medium">{url}</div>
                        <div className="truncate text-xs" style={{ color: theme.node.muted }}>
                            {activity || t("agent.bridge.waitingCalls")}
                        </div>
                    </div>
                    <Button size="small" danger icon={<Unplug className="size-3.5" />} onClick={() => disconnectAgent()}>
                        {t("agent.bridge.disconnect")}
                    </Button>
                </div>
            ) : (
                <div className="space-y-2 rounded-lg border p-2.5" style={{ borderColor: theme.node.stroke }}>
                    <Input
                        size="small"
                        value={url}
                        placeholder="http://127.0.0.1:17371"
                        onChange={(e) => setAgentState({ url: e.target.value })}
                    />
                    <Input.Password
                        size="small"
                        value={token}
                        placeholder={t("agent.bridge.tokenPlaceholder")}
                        onChange={(e) => setAgentState({ token: e.target.value })}
                    />
                    {connectError ? <div className="text-xs text-destructive">{connectError}</div> : null}
                    <div className="flex items-center gap-1.5">
                        <Button
                            size="small"
                            type="primary"
                            className="flex-1"
                            loading={enabled && !connected}
                            onClick={() => connectAgent({ silent: false })}
                        >
                            {t("agent.bridge.connect")}
                        </Button>
                        {isDesktopApp() ? (
                            <Button size="small" onClick={() => void connectLocalAgent({ silent: false })}>
                                {t("agent.bridge.autoReadLocal")}
                            </Button>
                        ) : null}
                    </div>
                </div>
            )}

            <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: theme.node.stroke }}>
                <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 font-medium" style={{ color: theme.node.muted }}>
                        <Terminal className="size-3" />
                        {t("agent.bridge.step1Title")}
                    </span>
                    <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 text-xs hover:underline"
                        style={{ color: theme.node.activeStroke }}
                        onClick={() => void copyText("cmd", BRIDGE_START_CMD)}
                    >
                        {copiedKey === "cmd" ? <Check className="size-3" /> : <Copy className="size-3" />}
                        {t("agent.bridge.copyCmd")}
                    </button>
                </div>
                <pre className="overflow-x-auto rounded-md px-2 py-1.5 font-mono text-xs" style={{ background: theme.toolbar.itemHover }}>
                    {BRIDGE_START_CMD}
                </pre>

                <div className="flex items-center justify-between pt-1">
                    <span className="font-medium" style={{ color: theme.node.muted }}>
                        {t("agent.bridge.step2Title")}
                    </span>
                    <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 text-xs hover:underline"
                        style={{ color: theme.node.activeStroke }}
                        onClick={() => void copyText("mcp", MCP_SNIPPET)}
                    >
                        {copiedKey === "mcp" ? <Check className="size-3" /> : <Copy className="size-3" />}
                        {t("agent.bridge.copyJson")}
                    </button>
                </div>
                <pre className="max-h-28 overflow-auto rounded-md px-2 py-1.5 font-mono text-xs leading-snug" style={{ background: theme.toolbar.itemHover }}>
                    {MCP_SNIPPET}
                </pre>
                <Button
                    size="small"
                    block
                    icon={<ArrowUpRight className="size-3.5" />}
                    onClick={() => {
                        setOpen(false);
                        navigate("/mcp");
                    }}
                >
                    {t("agent.bridge.openMcpPage")}
                </Button>
            </div>
        </div>
    );

    return (
        <Popover
            content={content}
            trigger="click"
            placement="bottomRight"
            open={open}
            onOpenChange={setOpen}
        >
            <Tooltip title={t(connected ? "agent.bridge.tooltipConnected" : "agent.bridge.tooltipDefault")}>
                <Button
                    type="text"
                    size="small"
                    className="relative"
                    icon={
                        <span className="relative inline-flex items-center justify-center">
                            {connected ? (
                                <PlugZap className="size-4" style={{ color: theme.node.activeStroke }} />
                            ) : (
                                <Plug className="size-4" />
                            )}
                            {connected ? (
                                <span
                                    className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full"
                                    style={{ background: theme.node.activeStroke }}
                                />
                            ) : null}
                        </span>
                    }
                />
            </Tooltip>
        </Popover>
    );
}
