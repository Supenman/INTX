import { createCanvasNode } from "@/lib/canvas/canvas-node-factory";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

export type HomeAttachedImage = { name: string; dataUrl: string };

/** 将主页附带的参考图与初始提示词转换为画布落点节点（纯函数，避免撑大 project.tsx）。 */
export function buildHomeHandoffNodes(options: {
    initialNodeType?: CanvasNodeType;
    initialPrompt?: string;
    images?: HomeAttachedImage[];
}): { nodes: CanvasNodeData[]; focusNodeId: string | null } {
    const out: CanvasNodeData[] = [];
    const imgs = Array.isArray(options.images) ? options.images.filter((i) => i?.dataUrl) : [];
    imgs.forEach((img, index) => {
        const refNode = createCanvasNode(CanvasNodeType.Image, { x: -340, y: index * 260 });
        out.push({
            ...refNode,
            title: img.name || refNode.title,
            metadata: { ...refNode.metadata, content: img.dataUrl, status: "idle" },
        });
    });

    let focusNodeId: string | null = out[0]?.id ?? null;
    if (options.initialNodeType) {
        const primary = createCanvasNode(options.initialNodeType, { x: imgs.length ? 40 : 0, y: 0 });
        const promptText = options.initialPrompt?.trim();
        out.push(promptText ? { ...primary, metadata: { ...primary.metadata, prompt: promptText } } : primary);
        focusNodeId = primary.id;
    }
    return { nodes: out, focusNodeId };
}
