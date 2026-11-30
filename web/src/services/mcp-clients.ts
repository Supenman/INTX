import { invoke } from "@tauri-apps/api/core";

import { isDesktopApp } from "@/lib/agent/agent-client";

export type McpClientId = "codex" | "claude-code" | "claude-desktop" | "cursor";

export type McpClientStatus = {
    id: McpClientId | string;
    name: string;
    detected: boolean;
    configured: boolean;
    configPath: string;
};

export type McpServerSpec = {
    command: string;
    args: string[];
    jsonSnippet: string;
    cliCommand: string;
    bundled: boolean;
};

const FALLBACK_SPEC: McpServerSpec = {
    command: "npx",
    args: ["-y", "@supenman/canvas-agent@latest", "mcp"],
    jsonSnippet: JSON.stringify(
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
    ),
    cliCommand: "npx -y @supenman/canvas-agent@latest",
    bundled: false,
};

const FALLBACK_CLIENTS: McpClientStatus[] = [
    { id: "codex", name: "Codex", detected: false, configured: false, configPath: "~/.codex/config.toml" },
    { id: "claude-code", name: "Claude Code", detected: false, configured: false, configPath: "~/.claude.json" },
    { id: "claude-desktop", name: "Claude Desktop", detected: false, configured: false, configPath: "claude_desktop_config.json" },
    { id: "cursor", name: "Cursor", detected: false, configured: false, configPath: "~/.cursor/mcp.json" },
];

export async function getMcpServerSpec(): Promise<McpServerSpec> {
    if (!isDesktopApp()) return FALLBACK_SPEC;
    try {
        return await invoke<McpServerSpec>("get_mcp_server_spec");
    } catch {
        return FALLBACK_SPEC;
    }
}

export async function inspectMcpClients(): Promise<McpClientStatus[]> {
    if (!isDesktopApp()) return FALLBACK_CLIENTS;
    try {
        const list = await invoke<McpClientStatus[]>("inspect_mcp_clients");
        return Array.isArray(list) && list.length ? list : FALLBACK_CLIENTS;
    } catch {
        return FALLBACK_CLIENTS;
    }
}

export async function connectMcpClient(clientId: string): Promise<McpClientStatus> {
    return invoke<McpClientStatus>("connect_mcp_client", { clientId });
}

export async function disconnectMcpClient(clientId: string): Promise<McpClientStatus> {
    return invoke<McpClientStatus>("disconnect_mcp_client", { clientId });
}
