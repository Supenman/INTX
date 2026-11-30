//! 本地外部 MCP 客户端检测与配置写入。
//!
//! 只管理 `intx-canvas` 单条 MCP Server 记录，读写 Codex / Claude Code /
//! Claude Desktop / Cursor 的标准配置文件时完整保留用户的其他配置项。

use std::path::{Path, PathBuf};

const SERVER_KEY: &str = "intx-canvas";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpClientStatus {
    pub id: String,
    pub name: String,
    pub detected: bool,
    pub configured: bool,
    pub config_path: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerSpec {
    pub command: String,
    pub args: Vec<String>,
    pub json_snippet: String,
    pub cli_command: String,
    pub bundled: bool,
}

fn home_dir() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn claude_desktop_config_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        return std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .map(|dir| dir.join("Claude").join("claude_desktop_config.json"));
    }
    #[cfg(target_os = "macos")]
    {
        return home_dir().map(|home| {
            home.join("Library")
                .join("Application Support")
                .join("Claude")
                .join("claude_desktop_config.json")
        });
    }
    #[cfg(all(not(windows), not(target_os = "macos")))]
    {
        return home_dir().map(|home| {
            home.join(".config")
                .join("Claude")
                .join("claude_desktop_config.json")
        });
    }
}

fn resolve_server_command(app: &tauri::AppHandle) -> (String, Vec<String>, bool) {
    if let Some(runtime) = crate::find_agent_runtime(app).map(crate::plain_path) {
        let node = runtime
            .join("node")
            .join(if cfg!(windows) { "node.exe" } else { "node" });
        let entry = runtime.join("canvas-agent").join("dist").join("index.js");
        if node.is_file() && entry.is_file() {
            return (
                node.to_string_lossy().to_string(),
                vec![entry.to_string_lossy().to_string(), "mcp".to_string()],
                true,
            );
        }
    }
    (
        "npx".to_string(),
        vec![
            "-y".to_string(),
            "@supenman/canvas-agent@latest".to_string(),
            "mcp".to_string(),
        ],
        false,
    )
}

fn json_has_server(path: &Path) -> bool {
    let Ok(text) = std::fs::read_to_string(path) else {
        return false;
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
        return false;
    };
    value
        .get("mcpServers")
        .and_then(|v| v.as_object())
        .map(|map| map.contains_key(SERVER_KEY))
        .unwrap_or(false)
}

fn upsert_json_server(path: &Path, command: &str, args: &[String]) -> Result<(), String> {
    let mut root = if path.is_file() {
        let text = std::fs::read_to_string(path).map_err(|e| format!("读取配置失败: {e}"))?;
        if text.trim().is_empty() {
            serde_json::json!({})
        } else {
            serde_json::from_str::<serde_json::Value>(&text)
                .map_err(|e| format!("配置文件 JSON 解析失败: {e}"))?
        }
    } else {
        serde_json::json!({})
    };

    let obj = root
        .as_object_mut()
        .ok_or_else(|| "配置文件根节点不是 JSON 对象".to_string())?;
    let servers = obj
        .entry("mcpServers")
        .or_insert_with(|| serde_json::json!({}))
        .as_object_mut()
        .ok_or_else(|| "mcpServers 字段不是 JSON 对象".to_string())?;
    servers.insert(
        SERVER_KEY.to_string(),
        serde_json::json!({
            "command": command,
            "args": args,
        }),
    );

    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建配置目录失败: {e}"))?;
    }
    let formatted =
        serde_json::to_string_pretty(&root).map_err(|e| format!("序列化配置失败: {e}"))?;
    std::fs::write(path, format!("{formatted}\n")).map_err(|e| format!("写入配置失败: {e}"))?;
    Ok(())
}

fn remove_json_server(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let text = std::fs::read_to_string(path).map_err(|e| format!("读取配置失败: {e}"))?;
    if text.trim().is_empty() {
        return Ok(());
    }
    let mut root = serde_json::from_str::<serde_json::Value>(&text)
        .map_err(|e| format!("配置文件 JSON 解析失败: {e}"))?;
    if let Some(servers) = root.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
        servers.remove(SERVER_KEY);
    }
    let formatted =
        serde_json::to_string_pretty(&root).map_err(|e| format!("序列化配置失败: {e}"))?;
    std::fs::write(path, format!("{formatted}\n")).map_err(|e| format!("写入配置失败: {e}"))?;
    Ok(())
}

fn is_codex_intx_header(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed == "[mcp_servers.intx-canvas]" || trimmed == "[mcp_servers.\"intx-canvas\"]"
}

fn toml_has_server(path: &Path) -> bool {
    let Ok(text) = std::fs::read_to_string(path) else {
        return false;
    };
    text.lines().any(is_codex_intx_header)
}

fn strip_codex_toml_section(text: &str) -> String {
    let mut kept: Vec<&str> = Vec::new();
    let mut skipping = false;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            if is_codex_intx_header(trimmed) {
                skipping = true;
                continue;
            }
            skipping = false;
        }
        if !skipping {
            kept.push(line);
        }
    }
    let mut out = kept.join("\n");
    while out.ends_with("\n\n") {
        out.pop();
    }
    out
}

fn toml_quote(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| format!("\"{value}\""))
}

fn upsert_codex_toml(path: &Path, command: &str, args: &[String]) -> Result<(), String> {
    let existing = if path.is_file() {
        std::fs::read_to_string(path).map_err(|e| format!("读取 Codex 配置失败: {e}"))?
    } else {
        String::new()
    };
    let cleaned = strip_codex_toml_section(&existing);
    let args_toml = args
        .iter()
        .map(|arg| toml_quote(arg))
        .collect::<Vec<_>>()
        .join(", ");
    let section = format!(
        "[mcp_servers.\"{SERVER_KEY}\"]\ncommand = {}\nargs = [{}]\n",
        toml_quote(command),
        args_toml
    );
    let next = if cleaned.trim().is_empty() {
        section
    } else {
        format!("{}\n\n{}", cleaned.trim_end(), section)
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("创建 Codex 配置目录失败: {e}"))?;
    }
    std::fs::write(path, next).map_err(|e| format!("写入 Codex 配置失败: {e}"))?;
    Ok(())
}

fn remove_codex_toml(path: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let existing =
        std::fs::read_to_string(path).map_err(|e| format!("读取 Codex 配置失败: {e}"))?;
    let cleaned = strip_codex_toml_section(&existing);
    let next = if cleaned.trim().is_empty() {
        String::new()
    } else {
        format!("{}\n", cleaned.trim_end())
    };
    std::fs::write(path, next).map_err(|e| format!("写入 Codex 配置失败: {e}"))?;
    Ok(())
}

fn client_config_path(client_id: &str) -> Result<PathBuf, String> {
    let home = home_dir().ok_or_else(|| "无法读取用户主目录".to_string())?;
    match client_id {
        "codex" => Ok(home.join(".codex").join("config.toml")),
        "claude-code" => Ok(home.join(".claude.json")),
        "claude-desktop" => {
            claude_desktop_config_path().ok_or_else(|| "无法解析 Claude Desktop 配置目录".to_string())
        }
        "cursor" => Ok(home.join(".cursor").join("mcp.json")),
        _ => Err(format!("不支持的客户端类型: {client_id}")),
    }
}

#[tauri::command]
pub fn get_mcp_server_spec(app: tauri::AppHandle) -> McpServerSpec {
    let (command, args, bundled) = resolve_server_command(&app);
    let snippet_obj = serde_json::json!({
        "mcpServers": {
            SERVER_KEY: {
                "command": command,
                "args": args,
            }
        }
    });
    let json_snippet =
        serde_json::to_string_pretty(&snippet_obj).unwrap_or_else(|_| "{}".to_string());
    McpServerSpec {
        command,
        args,
        json_snippet,
        cli_command: "npx -y @supenman/canvas-agent@latest".to_string(),
        bundled,
    }
}

#[tauri::command]
pub fn inspect_mcp_clients() -> Vec<McpClientStatus> {
    let Some(home) = home_dir() else {
        return Vec::new();
    };

    let codex_path = home.join(".codex").join("config.toml");
    let claude_code_path = home.join(".claude.json");
    let claude_desktop_path = claude_desktop_config_path();
    let cursor_path = home.join(".cursor").join("mcp.json");

    let mut list = vec![
        McpClientStatus {
            id: "codex".to_string(),
            name: "Codex".to_string(),
            detected: home.join(".codex").is_dir() || codex_path.is_file(),
            configured: toml_has_server(&codex_path),
            config_path: codex_path.to_string_lossy().to_string(),
        },
        McpClientStatus {
            id: "claude-code".to_string(),
            name: "Claude Code".to_string(),
            detected: claude_code_path.is_file() || home.join(".claude").is_dir(),
            configured: json_has_server(&claude_code_path),
            config_path: claude_code_path.to_string_lossy().to_string(),
        },
    ];

    if let Some(desktop_path) = claude_desktop_path {
        let detected = desktop_path.is_file()
            || desktop_path
                .parent()
                .map(|p| p.is_dir())
                .unwrap_or(false);
        list.push(McpClientStatus {
            id: "claude-desktop".to_string(),
            name: "Claude Desktop".to_string(),
            detected,
            configured: json_has_server(&desktop_path),
            config_path: desktop_path.to_string_lossy().to_string(),
        });
    }

    list.push(McpClientStatus {
        id: "cursor".to_string(),
        name: "Cursor".to_string(),
        detected: home.join(".cursor").is_dir() || cursor_path.is_file(),
        configured: json_has_server(&cursor_path),
        config_path: cursor_path.to_string_lossy().to_string(),
    });

    list
}

#[tauri::command]
pub fn connect_mcp_client(app: tauri::AppHandle, client_id: String) -> Result<McpClientStatus, String> {
    let path = client_config_path(&client_id)?;
    let (command, args, _) = resolve_server_command(&app);
    if client_id == "codex" {
        upsert_codex_toml(&path, &command, &args)?;
    } else {
        upsert_json_server(&path, &command, &args)?;
    }
    inspect_mcp_clients()
        .into_iter()
        .find(|item| item.id == client_id)
        .ok_or_else(|| "写入成功但未读取到客户端状态".to_string())
}

#[tauri::command]
pub fn disconnect_mcp_client(client_id: String) -> Result<McpClientStatus, String> {
    let path = client_config_path(&client_id)?;
    if client_id == "codex" {
        remove_codex_toml(&path)?;
    } else {
        remove_json_server(&path)?;
    }
    inspect_mcp_clients()
        .into_iter()
        .find(|item| item.id == client_id)
        .ok_or_else(|| "移除成功但未读取到客户端状态".to_string())
}
