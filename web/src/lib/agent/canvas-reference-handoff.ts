import type { CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";

export function buildAgentReferencesFromNodes(
    targetNodes: CanvasNodeData[],
    existingReferences: CanvasResourceReference[],
    currentPrompt: string,
): { canvasReferences: CanvasResourceReference[]; prompt: string; addedCount: number } {
    const usable = targetNodes.filter((item) => item.type !== CanvasNodeType.Group);
    if (!usable.length) {
        return { canvasReferences: existingReferences, prompt: currentPrompt, addedCount: 0 };
    }
    const existing = new Set(existingReferences.map((item) => item.nodeId));
    const added: CanvasResourceReference[] = usable
        .filter((item) => !existing.has(item.id))
        .map((item) => ({
            id: item.id,
            nodeId: item.id,
            label: item.title || item.id.slice(0, 6),
            title: item.title || item.id.slice(0, 6),
            kind:
                item.type === CanvasNodeType.Image
                    ? "image"
                    : item.type === CanvasNodeType.Video
                      ? "video"
                      : item.type === CanvasNodeType.Audio
                        ? "audio"
                        : "text",
            active: true,
        }));
    const mentionText = added.map((item) => `@${item.label}`).join(" ");
    const nextPrompt = mentionText ? `${currentPrompt ? `${currentPrompt.trimEnd()} ` : ""}${mentionText} ` : currentPrompt;
    return {
        canvasReferences: [...existingReferences, ...added],
        prompt: nextPrompt,
        addedCount: added.length,
    };
}
