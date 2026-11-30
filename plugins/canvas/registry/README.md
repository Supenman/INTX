# 官方插件注册表（集中构建 + 远程发布）

本目录**只放构建脚本**，不放构建产物。官方插件由 CI 构建后发布到孤儿分支 `plugins-dist`，画布经 jsDelivr 从该分支远程拉取并一键安装；其中带本地离线运行时的官方插件（如 `3d-director`）同时随包内置于 `web/public/3d-director/plugin.js`，支持离线开箱即用。第三方插件不进本流程，由用户在「插件中心」自行填 JS URL 安装。

```text
registry/
  package.json    # 构建依赖（esbuild + SDK）
  build.mjs       # 一次进程构建所有官方插件 → dist/（gitignore）+ 生成清单
  dist/           # 构建产物（gitignore，不提交；CI 发布到 plugins-dist 分支）
```

## 当前官方画布插件

- `markdown`：Markdown 节点
- `svg`：SVG 节点
- `html`：HTML 节点
- `panorama`：3D 全景节点
- `sticky-note`：便利贴节点
- `pose-atlas`：参考图鉴（PoseAtlas）
- `3d-director`：3D 导演台（3DStudio，随包离线运行时位于 `web/public/3d-director/`）

## 发布流程（CI 自动）

`.github/workflows/publish-plugins.yml` 在**打版本 tag（`v*`）**或手动触发（`workflow_dispatch`）时自动运行：

1. `npm install && npm run build` → 在 `dist/` 产出各 `<id>.js` 与 `official-plugins.json`；
2. 把 `dist/` 强推到孤儿分支 **`plugins-dist`**（仅含产物，force-push 覆盖）并自动刷新 jsDelivr 缓存。

前端默认从以下地址读取（可用 `VITE_PLUGIN_REGISTRY_URL` 覆盖）：

```text
https://cdn.jsdelivr.net/gh/Supenman/INTX@plugins-dist/official-plugins.json
```

## 新增 / 更新官方插件

- 改完官方插件源码后，在 `build.mjs` 的 `OFFICIAL` 列表中保持登记（新增插件在此追加一条），并确保 `package.json` 版本号与源码一致；
- 下次打版本 tag（或手动触发 `workflow_dispatch`）时，CI 会自动构建并发布到 `plugins-dist`。

## 本地自测

```bash
cd plugins/canvas/registry && npm install && npm run build
# 用任意静态服务器伺服 dist/，将 VITE_PLUGIN_REGISTRY_URL 指向其 official-plugins.json
```
