# 第三方组件与许可

本软件打包了以下开源组件（许可以各自项目页面/随附文件为准）：

| 组件 | 用途 | 许可 |
|---|---|---|
| Electron（含 Chromium、Node.js） | 桌面外壳。完整的 Chromium/依赖许可见 `LICENSES.chromium.html` 与 `LICENSE.electron` | MIT / 各组件许可 |
| three.js（r186）及 examples | 3D 渲染、OrbitControls、TransformControls、FBX/GLTF 加载与导出 | MIT |
| onnxruntime-web | 在浏览器内运行 ONNX 模型（WebGPU / wasm） | MIT |
| Depth Anything V2（Small） | 单目深度估计模型（ONNX 转换版，含室内/室外米制与通用相对三个文件） | 项目声明 Small 权重为 Apache-2.0 |
| mp4-muxer | 将 WebCodecs 编码结果封装为 MP4 | MIT |
| earcut（mapbox，v3.0.2，取自 three.js 构建） | 白模多边形三角化 | ISC |

注意事项：

- 室内/室外“米制深度”模型是在 Hypersim / Virtual KITTI 等合成数据集上微调得到的；数据集本身有各自的使用条款。**若你要商业分发本软件，请自行核对模型与数据集的许可**，必要时只保留“通用（相对深度）”模型。
- 软件**未内置**任何 Mixamo 动画/角色资源。用户自行下载的 Mixamo 文件受 Adobe 服务条款约束。
- 可选的 `bin\ffmpeg.exe` 不随软件分发；如自行放入，请遵守所用 ffmpeg 构建的许可（常见构建为 GPL/LGPL）。
