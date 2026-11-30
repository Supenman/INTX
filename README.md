<p align="center">
  <img src="docs/public/logo.svg" width="88" alt="INTX 标志">
</p>

<h1 align="center">INTX</h1>

<p align="center">
  面向 AI 视觉创作与短剧分镜的无限画布桌面工作台
</p>

<p align="center">
  <a href="https://github.com/Supenman/INTX"><img src="https://img.shields.io/github/stars/Supenman/INTX?style=flat-square&logo=github" alt="GitHub stars"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f97316?style=flat-square" alt="MIT License"></a>
</p>

<p align="center">
  <a href="docs/content/docs/overview/quick-start.zh-CN.mdx">快速开始</a> ·
  <a href="docs/content/docs/overview/features.zh-CN.mdx">功能介绍</a> ·
  <a href="COMFYUI-LOCAL-SETUP.md">ComfyUI 直连配置</a> ·
  <a href="docs/content/docs/canvas/canvas-node-manual.zh-CN.mdx">画布节点手册</a> ·
  <a href="docs/content/docs/canvas/canvas-shortcuts.zh-CN.mdx">快捷键</a>
</p>

INTX 将无限画布、原生画布 Agent、多模态 AI 模型、本地 ComfyUI 直连、3D 导演台与时间线剪辑台整合在同一桌面空间中。你可以把文本、分镜脚本、3D 构图、图片、视频与音频组织为连线工作流，在本地完成从创意拆解、批量出图到成片剪辑的全流程创作。

## 核心功能

- **无限画布与节点工作流**：支持文本、图片、视频、音频、分镜脚本与分组节点，通过连线传递提示词与多模态参考素材；支持框选对齐、网格吸附、光标网格光晕开关、多项目与个人资产库管理。
- **INTX 原生画布 Agent**：首页对话框与画布右侧面板深度联动，输入后直达项目自动执行；支持 `@` 引用画布节点、`/` 技能模板、模型与上下文范围切换、Streamdown Markdown 渲染以及建节点/连线/打组/自动整理等画布操作。
- **INTX MCP 外部客户端接入**：内置独立「INTX MCP」管理页，自动检测本机 Codex、Claude Code、Claude Desktop、Cursor 等外部 Agent 客户端并支持一键写入配置与断开管理。
- **多模态 AI 生成与 ComfyUI 原生直连**：支持 OpenAI 兼容渠道、声明式协议插件以及原生直连本机/局域网/云端 ComfyUI（拖入 PNG 原图或 API JSON 自动解析工作流参数、实时步数进度与中断）。
- **官方画布插件生态（统一原生视觉）**：
  - **3D 导演台（3DStudio）**：随包离线运行，全屏 WebGL 人偶 IK 摆姿、多机位运镜与白模道具库，常态零 WebGL 开销，支持定格 WebP/PNG 直接连线下游生图/生视频。
  - **参考图鉴（PoseAtlas）**：在线按需浏览姿势 / 衣装 / 人像三图鉴，可直接连线作参考图或存入资产库。
  - **3D 全景 / Markdown / SVG / HTML / 便利贴**：统一单色线性图标与「官方插件」集中管理，亦可使用 `@infinite-canvas/plugin-sdk` 自行开发插件。
- **内置剪辑台**：基于 OpenCut Classic 架构适配，将画布素材直接编排到时间线，支持字幕、音频与本地导出成片。

## 开始使用

### 本地开发

需要 Node.js 22 和 pnpm（桌面端开发需 Rust 与 Tauri CLI）。克隆项目后运行：

```bash
cd web
pnpm install
pnpm dev
```

浏览器打开 `http://localhost:3000`。启动桌面开发版：

```bash
pnpm tauri:dev
```

构建桌面安装包：

```bash
pnpm tauri:build
```

### 配置 AI 服务与本地 ComfyUI

- **云端 / 兼容渠道**：在「模型配置 → 渠道」中添加服务商 Base URL 与 API Key，拉取模型并设置助手/多模态/生图/生视频默认模型。API Key 与画布数据默认保存在本机。
- **本地 ComfyUI**：直接填入本机或局域网 ComfyUI 地址（默认 `http://127.0.0.1:8188`），一键测活并拖入 ComfyUI 导出的 PNG 原图或 API JSON 即可在画布中使用。更多说明见 [ComfyUI 配置指南](COMFYUI-LOCAL-SETUP.md)。

## 项目结构

```text
web/                  前端应用、静态离线插件运行时（含 3D 导演台）与 Tauri 桌面端
canvas-agent/         本地 Canvas Agent MCP 运行时
plugins/canvas/       官方画布节点插件源码、SDK 与注册表构建脚本
docs/                 产品与开发文档
THIRD_PARTY_NOTICES.md 第三方开源组件许可与修改说明
```

## 开发检查

```bash
cd web
pnpm verify
```

`pnpm verify` 会依次运行依赖边界检查、设计令牌检查、结构预算检查、TypeScript 类型检查与单元测试。

## 许可证与第三方声明

本项目代码采用 [MIT 许可证](LICENSE)。所集成的第三方开源项目（包括 `infinite-canvas`、`OpenDirector`、`OpenCut Classic`、`3DStudio` 等）版权与修改说明详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
