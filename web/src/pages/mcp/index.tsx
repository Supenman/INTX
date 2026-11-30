import { useCallback, useEffect, useState } from "react";
import { App, Button, Input, Modal, Select } from "antd";
import { Check, Copy, Plug, PlugZap, RefreshCw, ShieldCheck, Terminal, Trash2, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageHeader, PageShell } from "@/components/layout/page-header";
import { isDesktopApp } from "@/lib/agent/agent-client";
import {
    connectMcpClient,
    disconnectMcpClient,
    getMcpServerSpec,
    inspectMcpClients,
    type McpClientStatus,
    type McpServerSpec,
} from "@/services/mcp-clients";
import { useAgentStore, type AgentPermissionMode } from "@/stores/use-agent-store";

const PERMISSION_OPTIONS: Array<{ value: AgentPermissionMode; label: string }> = [
    { value: "automatic", label: "智能确认（推荐：生成与删除需确认）" },
    { value: "request", label: "逐步确认（所有写操作均需确认）" },
    { value: "full", label: "全自动（无需确认，适合批处理）" },
];

export default function McpPage() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const desktop = isDesktopApp();

    const url = useAgentStore((state) => state.url);
    const token = useAgentStore((state) => state.token);
    const connected = useAgentStore((state) => state.connected);
    const enabled = useAgentStore((state) => state.enabled);
    const connectError = useAgentStore((state) => state.connectError);
    const permission = useAgentStore((state) => state.permission);
    const eventLogs = useAgentStore((state) => state.eventLogs);
    const setAgentState = useAgentStore((state) => state.setAgentState);
    const setPermission = useAgentStore((state) => state.setPermission);
    const connectAgent = useAgentStore((state) => state.connectAgent);
    const connectLocalAgent = useAgentStore((state) => state.connectLocalAgent);
    const disconnectAgent = useAgentStore((state) => state.disconnectAgent);
    const clearEventLogs = useAgentStore((state) => state.clearEventLogs);

    const [clients, setClients] = useState<McpClientStatus[]>([]);
    const [spec, setSpec] = useState<McpServerSpec | null>(null);
    const [loadingClients, setLoadingClients] = useState(true);
    const [busyClientId, setBusyClientId] = useState<string | null>(null);
    const [cliModalOpen, setCliModalOpen] = useState(false);
    const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
    const [copiedKey, setCopiedKey] = useState<"cli" | "json" | null>(null);

    const refreshClients = useCallback(async () => {
        setLoadingClients(true);
        try {
            const [nextClients, nextSpec] = await Promise.all([inspectMcpClients(), getMcpServerSpec()]);
            setClients(nextClients);
            setSpec(nextSpec);
        } finally {
            setLoadingClients(false);
        }
    }, []);

    useEffect(() => {
        void refreshClients();
    }, [refreshClients]);

    const copyText = async (key: "cli" | "json", text: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedKey(key);
            message.success("已复制到剪贴板");
            setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
        } catch {
            message.error("复制失败");
        }
    };

    const handleToggleClient = async (client: McpClientStatus) => {
        if (!desktop) {
            setCliModalOpen(true);
            return;
        }
        setBusyClientId(client.id);
        try {
            const updated = client.configured
                ? await disconnectMcpClient(client.id)
                : await connectMcpClient(client.id);
            setClients((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
            message.success(
                updated.configured
                    ? `已写入 ${updated.name} MCP 配置，重启该客户端后生效`
                    : `已从 ${updated.name} 移除 INTX MCP 配置`,
            );
        } catch (error) {
            message.error(error instanceof Error ? error.message : "操作失败，请检查配置文件权限");
        } finally {
            setBusyClientId(null);
        }
    };

    const recentLogs = [...eventLogs].reverse().slice(0, 40);

    return (
        <PageShell wide>
            <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-10">
                <PageHeader
                    title={t("mcp.title")}
                    description={t("mcp.description")}
                    actions={
                        <div className="flex flex-wrap items-center gap-2">
                            <Button
                                size="middle"
                                icon={connected ? <PlugZap className="size-4" /> : <Plug className="size-4" />}
                                onClick={() => setBridgeModalOpen(true)}
                            >
                                {connected ? "本地桥接已就绪" : enabled ? "桥接连接中..." : "本地桥接未连接"}
                            </Button>
                            <Button
                                size="middle"
                                icon={<Terminal className="size-4" />}
                                onClick={() => setCliModalOpen(true)}
                            >
                                命令行工具
                            </Button>
                        </div>
                    }
                />

                {/* MCP Clients Table */}
                <section className="overflow-hidden rounded-2xl border border-border/80 bg-[var(--surface-card)]">
                    <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-4 border-b border-border/70 px-5 py-3 text-xs font-medium text-muted-foreground">
                        <span>客户端</span>
                        <span>连接状态</span>
                        <div className="flex items-center justify-end gap-2">
                            <span>操作</span>
                            <button
                                type="button"
                                onClick={() => void refreshClients()}
                                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition hover:bg-[var(--surface-card-hover)] hover:text-foreground"
                                title="重新检测本机客户端"
                                aria-label="重新检测本机客户端"
                            >
                                <RefreshCw className={`size-3.5 ${loadingClients ? "animate-spin" : ""}`} />
                            </button>
                        </div>
                    </div>

                    <div className="divide-y divide-border/60">
                        {clients.map((client) => {
                            const statusLabel = client.configured
                                ? "已配置"
                                : client.detected
                                  ? "未连接"
                                  : "未检测到";
                            return (
                                <div
                                    key={client.id}
                                    className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--surface-card-hover)]"
                                >
                                    <div className="min-w-0">
                                        <div className="truncate text-sm font-semibold text-foreground">{client.name}</div>
                                        <div className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                                            {client.configPath}
                                        </div>
                                    </div>

                                    <div>
                                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground">
                                            <span
                                                className={`size-1.5 rounded-full ${
                                                    client.configured
                                                        ? "bg-foreground"
                                                        : client.detected
                                                          ? "bg-muted-foreground"
                                                          : "bg-muted-foreground/40"
                                                }`}
                                            />
                                            <span className={client.configured ? "font-medium text-foreground" : undefined}>
                                                {statusLabel}
                                            </span>
                                        </span>
                                    </div>

                                    <div className="flex justify-end">
                                        {client.configured ? (
                                            <Button
                                                size="small"
                                                loading={busyClientId === client.id}
                                                onClick={() => void handleToggleClient(client)}
                                            >
                                                断开
                                            </Button>
                                        ) : (
                                            <Button
                                                size="small"
                                                type={client.detected ? "primary" : "default"}
                                                loading={busyClientId === client.id}
                                                onClick={() => void handleToggleClient(client)}
                                            >
                                                连接
                                            </Button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}

                        {/* Generic MCP Client Row */}
                        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--surface-card-hover)]">
                            <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-foreground">其他 MCP 客户端</div>
                                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                    Windsurf、Cline、Cherry Studio 等支持 stdio MCP 的任意客户端
                                </div>
                            </div>
                            <div>
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/60 px-2.5 py-0.5 text-xs text-muted-foreground">
                                    <span className="size-1.5 rounded-full bg-muted-foreground/40" />
                                    <span>手动配置</span>
                                </span>
                            </div>
                            <div className="flex justify-end">
                                <Button size="small" onClick={() => setCliModalOpen(true)}>
                                    查看配置
                                </Button>
                            </div>
                        </div>
                    </div>
                </section>

                {/* Permission Guardrail */}
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/80 bg-[var(--surface-card)] px-5 py-4">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--surface-card-hover)] text-foreground">
                            <ShieldCheck className="size-4" />
                        </span>
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-foreground">画布操作权限护栏</div>
                            <div className="text-xs text-muted-foreground">
                                外部 MCP 客户端与内置原生 Agent 共用此权限策略，防止未经确认的花费或删除。
                            </div>
                        </div>
                    </div>
                    <Select
                        className="w-72"
                        value={permission}
                        options={PERMISSION_OPTIONS}
                        onChange={(val) => setPermission(val)}
                    />
                </section>

                {/* Recent MCP Tool Call Logs */}
                <section className="space-y-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-foreground">近期调用记录</h2>
                        {recentLogs.length > 0 ? (
                            <Button type="text" size="small" icon={<Trash2 className="size-3.5" />} onClick={clearEventLogs}>
                                清空记录
                            </Button>
                        ) : null}
                    </div>

                    <div className="overflow-hidden rounded-2xl border border-border/80 bg-[var(--surface-card)]">
                        {recentLogs.length === 0 ? (
                            <div className="px-5 py-10 text-center text-xs text-muted-foreground">
                                暂无 MCP 工具调用记录。连接任意外部客户端并在画布中触发操作后，这里会实时显示调用轨迹。
                            </div>
                        ) : (
                            <div className="divide-y divide-border/60">
                                {recentLogs.map((log) => (
                                    <div key={log.id} className="flex items-start justify-between gap-4 px-5 py-3 text-xs">
                                        <div className="min-w-0 flex-1">
                                            <div className="font-mono font-medium text-foreground">{log.title}</div>
                                            {log.text ? (
                                                <div className="mt-1 truncate font-mono text-muted-foreground">{log.text}</div>
                                            ) : null}
                                        </div>
                                        <span className="shrink-0 font-mono text-muted-foreground">{log.time}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </section>
            </main>

            {/* CLI & Manual MCP JSON Modal */}
            <Modal
                title="命令行工具与手动 MCP 配置"
                open={cliModalOpen}
                onCancel={() => setCliModalOpen(false)}
                footer={null}
                width={560}
            >
                <div className="space-y-4 pt-2 text-xs">
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <span className="font-medium text-foreground">
                                1. MCP Server 配置 JSON（{spec?.bundled ? "已指向内置离线运行时" : "npx 模式"}）
                            </span>
                            <Button
                                type="link"
                                size="small"
                                icon={copiedKey === "json" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                                onClick={() => void copyText("json", spec?.jsonSnippet || "")}
                            >
                                复制 JSON
                            </Button>
                        </div>
                        <pre className="max-h-56 overflow-auto rounded-xl border border-border/70 bg-[var(--surface-card)] p-3 font-mono text-xs leading-relaxed text-foreground">
                            {spec?.jsonSnippet || ""}
                        </pre>
                    </div>

                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                            <span className="font-medium text-foreground">
                                2. 网页版 / 手动启动本地画布桥接命令（桌面版已自动启动，无需手动执行）
                            </span>
                            <Button
                                type="link"
                                size="small"
                                icon={copiedKey === "cli" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                                onClick={() => void copyText("cli", spec?.cliCommand || "npx -y @supenman/canvas-agent@latest")}
                            >
                                复制命令
                            </Button>
                        </div>
                        <pre className="overflow-x-auto rounded-xl border border-border/70 bg-[var(--surface-card)] p-3 font-mono text-xs text-foreground">
                            {spec?.cliCommand || "npx -y @supenman/canvas-agent@latest"}
                        </pre>
                    </div>
                </div>
            </Modal>

            {/* Local Bridge Connection Modal */}
            <Modal
                title="本地画布桥接状态"
                open={bridgeModalOpen}
                onCancel={() => setBridgeModalOpen(false)}
                footer={null}
                width={440}
            >
                <div className="space-y-3 pt-2 text-xs">
                    <p className="text-muted-foreground">
                        桌面版启动 INTX 时会自动拉起本地桥接进程并自动连接；如果使用网页版或手动切换了端口，可在此填写地址与 Token。
                    </p>
                    {connected ? (
                        <div className="flex items-center justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] px-3.5 py-3">
                            <div className="min-w-0">
                                <div className="truncate font-mono font-medium text-foreground">{url}</div>
                                <div className="mt-0.5 text-muted-foreground">已连接，可接收外部 MCP 客户端的画布工具调用</div>
                            </div>
                            <Button size="small" danger icon={<Unplug className="size-3.5" />} onClick={() => disconnectAgent()}>
                                断开
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            <Input
                                value={url}
                                placeholder="http://127.0.0.1:17371"
                                onChange={(e) => setAgentState({ url: e.target.value })}
                            />
                            <Input.Password
                                value={token}
                                placeholder="Connect token"
                                onChange={(e) => setAgentState({ token: e.target.value })}
                            />
                            {connectError ? <div className="text-destructive">{connectError}</div> : null}
                            <div className="flex items-center gap-2">
                                <Button
                                    type="primary"
                                    className="flex-1"
                                    loading={enabled && !connected}
                                    onClick={() => connectAgent({ silent: false })}
                                >
                                    连接本地桥接
                                </Button>
                                {desktop ? (
                                    <Button onClick={() => void connectLocalAgent({ silent: false })}>
                                        自动读取本地配置
                                    </Button>
                                ) : null}
                            </div>
                        </div>
                    )}
                </div>
            </Modal>
        </PageShell>
    );
}
