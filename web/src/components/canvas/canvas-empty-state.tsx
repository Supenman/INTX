/**
 * 空画布起始态。
 *
 * 判什么态、显示什么文案全部来自 domain 的 canvasStarter 纯函数，组件只负责渲染。
 * 容器本身不吃指针事件，仅「让 Agent 搭个草案」胶囊可点击唤起助手，不挡住右键与双击画布。
 */
import { PlusCircle } from "lucide-react";

import {
    canvasStarterCopy,
    resolveCanvasEmptyState,
    type CanvasEmptyStateInput,
} from "@/domain";
import { useAgentStore } from "@/stores/use-agent-store";

export function CanvasEmptyState(props: CanvasEmptyStateInput) {
    const kind = resolveCanvasEmptyState(props);
    const copy = canvasStarterCopy(kind);
    if (!copy) return null;

    const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
    const shortcutLabel = isApple ? "⌘J" : "Ctrl+J";

    return (
        <div
            className="pointer-events-none absolute inset-0 z-[1] flex flex-col items-center justify-center gap-2.5 px-4 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
            data-canvas-empty-state={kind}
        >
            <div className="inline-flex items-center gap-2 text-sm font-medium text-foreground/85">
                <PlusCircle aria-hidden className="size-4 text-foreground/75" strokeWidth={1.8} />
                <span>{kind === "freeform" ? "双击画布 · 自由生成节点" : copy.title}</span>
            </div>
            {kind === "freeform" ? (
                <button
                    type="button"
                    onClick={() => useAgentStore.getState().togglePanel()}
                    className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-[var(--surface-card)] hover:text-foreground"
                >
                    <span>或让 Agent 搭个草案</span>
                    <kbd className="rounded bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                        {shortcutLabel}
                    </kbd>
                </button>
            ) : (
                <>
                    <div className="text-xs text-muted-foreground">{copy.subtitle}</div>
                    <div className="text-xs text-muted-foreground/75">{copy.hint}</div>
                </>
            )}
        </div>
    );
}
