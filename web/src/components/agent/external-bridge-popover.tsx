import { useState } from "react";
import { App, Button, Input, Popover, Select, Tooltip } from "antd";
import { ArrowUpRight, Check, Copy, Plug, PlugZap, ShieldCheck, Terminal, Unplug } from "lucide-react";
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

const PERMISSION_OPTIONS: Array<{ value: AgentPermissionMode; label: string }> = [
    { value: "automatic", label: "智能确认（推荐：生成与删除需确认）" },
    { value: "request", label: "逐步确认（所有写操作均需确认）" },
    { value: "full", label: "全自动（无需确认，适合批处理）" },
];

export function ExternalBridgePopover({ theme }: { theme: CanvasTheme }) {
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
            message.success("已复制到剪贴板");
            setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
        } catch {
            message.error("复制失败");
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
                    <span>外部 Agent / MCP 桥接</span>
                </div>
                <span
                    className="rounded-full px-2 py-0.5 text-xs font-medium"
                    style={{
                        background: connected ? theme.toolbar.activeBg : theme.toolbar.itemHover,
                        color: connected ? theme.node.activeStroke : theme.node.muted,
                    }}
                >
                    {connected ? "已连接" : enabled ? "连接中..." : "未连接"}
                </span>
            </div>

            <p className="leading-relaxed" style={{ color: theme.node.muted }}>
                让外部 Agent（Claude Code、Cursor、Codex 等）通过 MCP 协议直接读取并操作当前画布，无需保持右侧面板打开。
            </p>

            <div className="space-y-1">
                <div className="flex items-center gap-1 font-medium" style={{ color: theme.node.muted }}>
                    <ShieldCheck className="size-3.5" />
                    <span>画布操作权限</span>
                </div>
                <Select
                    size="small"
                    className="w-full"
                    value={permission}
                    options={PERMISSION_OPTIONS}
                    onChange={(val) => setPermission(val)}
                />
            </div>

            {connected ? (
                <div className="flex items-center justify-between rounded-lg border px-2.5 py-2" style={{ borderColor: theme.node.stroke, background: theme.toolbar.itemHover }}>
                    <div className="min-w-0">
                        <div className="truncate font-medium">{url}</div>
                        <div className="truncate text-xs" style={{ color: theme.node.muted }}>
                            {activity || "等待外部 MCP 工具调用"}
                        </div>
                    </div>
                    <Button size="small" danger icon={<Unplug className="size-3.5" />} onClick={() => disconnectAgent()}>
                        断开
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
                        placeholder="Connect token（启动桥接服务后终端输出）"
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
                            连接桥接
                        </Button>
                        {isDesktopApp() ? (
                            <Button size="small" onClick={() => void connectLocalAgent({ silent: false })}>
                                自动读取本地
                            </Button>
                        ) : null}
                    </div>
                </div>
            )}

            <div className="space-y-1.5 border-t pt-2.5" style={{ borderColor: theme.node.stroke }}>
                <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1 font-medium" style={{ color: theme.node.muted }}>
                        <Terminal className="size-3" />
                        1. 启动本地桥接服务
                    </span>
                    <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 text-xs hover:underline"
                        style={{ color: theme.node.activeStroke }}
                        onClick={() => void copyText("cmd", BRIDGE_START_CMD)}
                    >
                        {copiedKey === "cmd" ? <Check className="size-3" /> : <Copy className="size-3" />}
                        复制命令
                    </button>
                </div>
                <pre className="overflow-x-auto rounded-md px-2 py-1.5 font-mono text-xs" style={{ background: theme.toolbar.itemHover }}>
                    {BRIDGE_START_CMD}
                </pre>

                <div className="flex items-center justify-between pt-1">
                    <span className="font-medium" style={{ color: theme.node.muted }}>
                        2. 外部客户端 MCP 配置
                    </span>
                    <button
                        type="button"
                        className="inline-flex cursor-pointer items-center gap-1 text-xs hover:underline"
                        style={{ color: theme.node.activeStroke }}
                        onClick={() => void copyText("mcp", MCP_SNIPPET)}
                    >
                        {copiedKey === "mcp" ? <Check className="size-3" /> : <Copy className="size-3" />}
                        复制 JSON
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
                    打开 INTX MCP 管理页（一键配置客户端）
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
            <Tooltip title={connected ? "外部 Agent / MCP 桥接已连接" : "外部 Agent / MCP 桥接与权限"}>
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
