# 第三方来源声明

## infinite-canvas v0.20.0（本仓库基座）

- 来源：`basketikun/infinite-canvas` 上游 v0.20.0，作为新基线整树导入（基线提交 `06190b1`）
- 许可：MIT，Copyright (c) 2026 basketikun，原文见仓库根 `LICENSE`
- 约定：按 MIT 要求在衍生副本中保留上述版权与许可声明。上游 README 的二次开发请求（保留原作者信息与前端页面标识）在对外分发前处理。

## INTX（内部项目，本仓库嫁接来源）

- 来源：内部项目 INTX（交接包 2026-11-13，HEAD `8625547`）
- 许可：内部自研，无第三方权利负担
- 嫁接内容：`web/src/domain/`（任务状态机、三态重发判定、审计台账、成本估算、提供商契约）——按「纯函数、零 IO」纪律编写，独立于原 React Flow 前端
- 原仓库保留作 domain 核心来源，不再作为产品主线开发

## BeefTV（仅设计参考，禁止代码复制）

- 来源：`glanderness/BeefTV` v2.2.1（本地参考副本）
- 许可：Source Available License 1.0（Part A 覆盖其新增原创内容）
- 约定：**只参考设计与行为边界（任务三态、提交证据语义、协议分层），不复制任何代码**。历史 MIT 片段与 Part A 新增片段在同文件中混合，无法逐段切分，一律按不可复制处理。

## OpenDirector v0.1.4（Apache-2.0，可复制修改）

- 来源：`OpenDirector` v0.1.4（用户提供的 `OpenDirector-main` 源码包，2026-11-16）
- 许可：Apache License 2.0，Copyright (c) 2026 ThinkFlowLab and the OpenDirector contributors
- 已移植部分：
  - `web/src/lib/canvas/image-presets.ts`：图片预设（人物三视图 / 面部三视图 / 产品三视图 / 连续分镜图 / 多机位）。来源为 `packages/core/src/opendirector/application/tool_image_edits.py` 的 `PRESETS` 与 `image_presets()`。
  - `web/src/services/generation` 与 `web/src/stores/use-config-store.ts` 的渠道 `proxyMode`：行为参考 `src/backend/models.ts`，为独立实现（未复制源码）。
- 修改说明（Apache-2.0 §4(b)）：
  - 预设从 Python 元组改成「静态尺寸 + i18n 语言键」两段式，中英双语；指令文本按原意翻译，不逐字照搬。
  - 尺寸沿用 INTX 的 `size` 像素串，不调用上游 `reframe`；生成链路改走 `requestSingleImage`（含任务三态与台账）。
  - 五个预设的产出张数与原实现一致（三视图各 1 张，分镜与多机位各 4 张）。
## OpenCut Classic（MIT，可复制修改）

- 来源：`OpenCut-app/OpenCut` 归档前的 Classic 编辑器，Git commit `cf5e79e919144200294fb9fed22a222592a0aeea`
- 许可：MIT，Copyright (c) OpenCut contributors；许可全文保存在 `web/src/lib/opencut/LICENSE`
- 移植部分：`web/src/lib/opencut/` 中的编辑器核心、媒体处理、预览、时间线、场景、音频/文本素材面板、属性面板、快捷操作及导出依赖；源文件内保留许可头。
- 修改说明：将 Next 路由与图片组件换成 INTX React Router/原生图片兼容层；编辑器作为 INTX 内部 `/editing-studio` 页面运行；从 INTX 素材库复制本地媒体到剪辑项目，并以来源资产 ID 追踪；导出后下载并存回 INTX 素材库。
- 未移植 OpenCut 网站/服务端、登录、云端 API 与独立应用启动流程。过渡和调整素材面板的上游 UI 未接入；Windows WebView2 解码/导出仍待验收。
- 未移植：`src/canvas/TimelineEditor.tsx`、`timeline*.ts` 与 `AssistantPanel` 系列。本项目时间线是独立实现，没有复制 OpenDirector 时间线代码。

## Mediabunny 1.66.1

- 来源：npm 包 `mediabunny@1.66.1`，作者 Vanilagy
- 许可：MPL-2.0（许可文本随 npm 包提供）
- 用途：在桌面 WebView2 中解码本地媒体并编码 H.264/AAC MP4；原样依赖，不修改其源码。

## Canvas Agent 与随包运行环境

- `canvas-agent/` 是 INTX 随附的本地 Agent，按其 `package.json` 声明的 MIT 许可分发；产物只包含运行所需文件，依赖包的许可文本保留在随包 `node_modules` 中。
- Node.js 运行时随桌面版提供，其许可声明一并放在 Agent runtime 目录的 `Node-LICENSE.txt`；npm CLI 的许可随 `node_modules/npm` 提供。
- OpenCode CLI 不随包分发；首次使用时仍由 npm 按 `canvas-agent/src/agent/opencode.ts` 中锁定的版本下载。

## ComfyUI Local Infinite Canvas Gateway（MIT）

- 来源：`1314521gjy/ComfyUI-Local-Infinite-Canvas` 提供的 `comfyui-gateway/`，按 MIT 许可复制并修改；原许可与版权声明保存在 `comfyui-gateway/LICENSE`。
- 随 INTX 分发的网关依赖按 `comfyui-gateway/package-lock.json` 安装，依赖包各自的许可文件保留在安装包的 `node_modules` 中。
- INTX 仅打包网关服务端、工作流、提示词和运行依赖；ComfyUI、模型权重及自定义节点仍由用户安装和管理。

## OpenCut editor npm dependencies

- The embedded OpenCut Classic editor uses the additional packages recorded in `web/package.json` (including `opencut-wasm`, Hugeicons, Sonner, SoundTouchJS, Culori and React resizable panels). Each package remains distributed under its own upstream license in the package registry; no dependency source was copied into this repository.
- Added dependencies include `@huggingface/transformers`; its package license is distributed with the package registry metadata and installed package.
- `vite-plugin-wasm` (MIT) is used by Vite to bundle `opencut-wasm`'s ESM WebAssembly module; its source is not copied.

## 维护规则

- 从 infinite-canvas 后续版本同步代码时，更新本文件的版本记录
- 新增第三方依赖时在此追加条目
- 任何「参考后独立实现」的模块，在本文件记录参考来源与实现差异说明，不以自述代替可核查依据

## 3DStudio（MIT，可复制修改）

- 来源：`htc911ok/3DStudio`（https://github.com/htc911ok/3DStudio）
- 许可：MIT，原许可文本保存于 `web/public/3d-director/LICENSE`，其上游第三方组件许可（Three.js r186 MIT、mp4-muxer MIT、earcut ISC）保存于 `web/public/3d-director/THIRD_PARTY_NOTICES.md` 与 `web/public/3d-director/vendor/three/LICENSE`
- 移植与精简部分：
  - `web/public/3d-director/`：仅保留 3DStudio 浏览器端 WebGL 渲染器、人偶 IK/摆姿、多机位/时间轴、白模道具库、`mp4-muxer` 及实际引用的 14 个 Three.js `examples/jsm` 扩展模块（总计 ~3.6 MB）。
  - `plugins/canvas/3d-director/`：基于 `@infinite-canvas/plugin-sdk` 编写的 INTX 官方画布插件节点封装，负责预览态零 WebGL 渲染、全屏导演台隔离模态层、`postMessage` 场景持久化、纯净机位帧 PNG 定格输出、上游参考图叠层与下游生图节点连线。
- 修改说明：
  - 移除了 Electron 桌面壳、测试脚本及 37 MB `onnxruntime-web` 与单目深度 ONNX 模型权重，并为深度导入提供明确降级提示。
  - 将 `js/fsapi.js` 替换为浏览器 IndexedDB 离线虚拟文件系统，新增 `js/intx-bridge.js` 实现与 INTX 画布插件节点的双向同步。

## Sfumato AI Tela v0.4.35

- Windows 安装资源使用 [Sfumato 发布的 Tela v0.4.35](https://github.com/sfumato-ai/tela/releases/tag/v0.4.35)。打包脚本校验上游归档的 SHA-256，并保存原始版权和 [Sfumato Source-Available Community License v1.0](https://github.com/sfumato-ai/tela/blob/v0.4.35/LICENSE)。
- 运行时通过 INTX 的本地桌面命令调用。H3 权重由用户提供，适用模型上游许可。

## FFmpeg 8.1.2 与 x264（Tela 媒体工具）

- Windows 安装包的 `tela-runtime/ffmpeg/bin` 包含独立的 `ffmpeg.exe` 和 `ffprobe.exe`。其中 FFmpeg 启用 x264 以支持 Tela 的 H.264 导出，构建版适用 GNU GPL v2 或更高版本。INTX 和 Tela 通过进程启动这些工具。
- 安装目录 `tela-runtime/ffmpeg` 附带许可文件，`source` 中附带用于构建的完整源码归档和脚本。[FFmpeg 源码](https://github.com/FFmpeg/FFmpeg/tree/n8.1.2) · [x264 上游](https://code.videolan.org/videolan/x264)
