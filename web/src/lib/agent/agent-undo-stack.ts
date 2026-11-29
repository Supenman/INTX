import type { CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";

export const MAX_AGENT_UNDO_DEPTH = 20;

/**
 * Push a pre-operation canvas snapshot onto the bounded Agent undo stack.
 * Consecutive commits from the same confirmed batch share the same origin object reference
 * so they collapse into a single undo entry rather than duplicating snapshots.
 */
export function pushAgentUndoSnapshot(
    stack: readonly CanvasAgentSnapshot[],
    snapshot: CanvasAgentSnapshot,
    maxDepth = MAX_AGENT_UNDO_DEPTH,
): CanvasAgentSnapshot[] {
    if (stack.length > 0 && stack[stack.length - 1] === snapshot) {
        return [...stack];
    }
    const next = [...stack, snapshot];
    return next.length > maxDepth ? next.slice(next.length - maxDepth) : next;
}

export function popAgentUndoSnapshot(
    stack: readonly CanvasAgentSnapshot[],
): { snapshot: CanvasAgentSnapshot | null; rest: CanvasAgentSnapshot[] } {
    if (stack.length === 0) return { snapshot: null, rest: [] };
    return {
        snapshot: stack[stack.length - 1],
        rest: stack.slice(0, -1),
    };
}
