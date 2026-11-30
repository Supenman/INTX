// INTX 嵌入式模式：精简运行时未打包 150MB+ ONNX 深度模型权重，保留友好提示避免 404
export const DEPTH_MODELS = {
  indoor: { label: '室内（米制深度）', file: 'models/depth/da2_vits_indoor_metric.onnx', metric: true, maxDepth: 20 },
  outdoor: { label: '室外（米制深度）', file: 'models/depth/da2_vits_outdoor_metric.onnx', metric: true, maxDepth: 80 },
  relative: { label: '通用（相对深度）', file: 'models/depth/da2_vits_relative.onnx', metric: false, maxDepth: 0 },
};

export const backendLog = [];

export async function getSession() {
  throw new Error('INTX 内置 3D 导演台未打包 ONNX 深度模型；请使用「白模资产库」搭建场景，或在画布中连线上游图片节点作为参考图叠层。');
}

export function clearSessions() {}

export async function estimateDepth() {
  return getSession();
}
