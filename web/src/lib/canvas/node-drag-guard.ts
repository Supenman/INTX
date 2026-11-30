export type NodeDragIntent =
    | { action: "allow-inner" }
    | { action: "capture-drag" }
    | { action: "drag-or-focus"; editable: HTMLElement };

export const NODE_DRAG_EXCLUDED_SELECTOR =
    "[data-canvas-no-drag],[data-canvas-node-control],[data-canvas-node-resize],button,a,input,select";

export const NODE_EDITABLE_SELECTOR = "textarea,[contenteditable='true']";

/**
 * 画布节点统一拖拽仲裁器（捕获期单一真源）：
 * - `data-canvas-no-zoom` 只管滚轮缩放，绝不拦截节点拖拽；
 * - 真正需要独占指针拖动的子区域（如分镜脚本可编辑表格、自定义滑块）统一标注 `data-canvas-no-drag`；
 * - 插件节点默认在捕获期接管拖拽，避免插件内部 `stopPropagation()` 意外把节点锁死拖不动；
 * - 仅当用户显式切到「交互」态、点在表单/按钮/链接/缩放手柄上、或点在已聚焦的编辑框内时放行内部交互。
 */
export function resolvePluginCaptureDragIntent(params: {
    button: number;
    target: Element | null;
    isBuiltin: boolean;
    hasReferenceSelection: boolean;
    supportsInteractionToggle: boolean;
    interactive: boolean;
    forceInteractive: boolean;
    activeElement: Element | null;
    isMediaControlHit?: boolean;
}): NodeDragIntent {
    if (params.button !== 0 || params.hasReferenceSelection || params.isBuiltin) {
        return { action: "allow-inner" };
    }
    const explicitInteractive = params.forceInteractive || (params.supportsInteractionToggle && params.interactive);
    if (explicitInteractive || params.isMediaControlHit) {
        return { action: "allow-inner" };
    }
    const target = params.target;
    if (!target || target.closest(NODE_DRAG_EXCLUDED_SELECTOR)) {
        return { action: "allow-inner" };
    }
    const editable = target.closest<HTMLElement>(NODE_EDITABLE_SELECTOR);
    if (editable) {
        return params.activeElement === editable
            ? { action: "allow-inner" }
            : { action: "drag-or-focus", editable };
    }
    return { action: "capture-drag" };
}
