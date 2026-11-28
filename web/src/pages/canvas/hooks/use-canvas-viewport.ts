import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";

import { computeResetViewport, fitViewportForNodes, focusViewportForNode, nodeBounds } from "@/lib/canvas/canvas-node-geometry";
import type { CanvasNodeData, ContextMenuState, Position, ViewportTransform } from "@/types/canvas";

import { measureFocusFrame } from "@/lib/canvas/canvas-project-helpers";

type UseCanvasViewportParams = {
    containerRef: RefObject<HTMLDivElement | null>;
    size: { width: number; height: number };
    viewportRef: MutableRefObject<ViewportTransform>;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    focusAnimRef: MutableRefObject<number | null>;
    reducedMotion: boolean | null;
    setViewport: Dispatch<SetStateAction<ViewportTransform>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setHoverPreviewNodeId: Dispatch<SetStateAction<string | null>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
};

export function useCanvasViewport(params: UseCanvasViewportParams) {
    const {
        containerRef,
        size,
        viewportRef,
        nodesRef,
        selectedNodeIdsRef,
        focusAnimRef,
        reducedMotion,
        setViewport,
        setContextMenu,
        setHoverPreviewNodeId,
        setSelectedNodeIds,
        setSelectedConnectionId,
    } = params;

    const screenToCanvas = useCallback((clientX: number, clientY: number): Position => {
        const rect = containerRef.current?.getBoundingClientRect();
        const current = viewportRef.current;
        return {
            x: (clientX - (rect?.left ?? 0) - current.x) / current.k,
            y: (clientY - (rect?.top ?? 0) - current.y) / current.k,
        };
    }, [containerRef, viewportRef]);

    const getCanvasCenter = useCallback((): Position => {
        const rect = containerRef.current?.getBoundingClientRect();
        return screenToCanvas((rect?.left ?? 0) + (rect?.width || size.width) / 2, (rect?.top ?? 0) + (rect?.height || size.height) / 2);
    }, [containerRef, screenToCanvas, size.height, size.width]);

    const animateViewportTo = useCallback((target: ViewportTransform, duration = 280) => {
        if (focusAnimRef.current !== null) {
            cancelAnimationFrame(focusAnimRef.current);
            focusAnimRef.current = null;
        }
        if (reducedMotion) {
            setViewport(target);
            return;
        }
        const start = { ...viewportRef.current };
        let startTime: number | null = null;
        const step = (now: number) => {
            if (startTime === null) startTime = now;
            const p = Math.min((now - startTime) / duration, 1);
            const t = 1 - Math.pow(1 - p, 3);
            setViewport({ x: start.x + (target.x - start.x) * t, y: start.y + (target.y - start.y) * t, k: start.k + (target.k - start.k) * t });
            focusAnimRef.current = p < 1 ? requestAnimationFrame(step) : null;
        };
        focusAnimRef.current = requestAnimationFrame(step);
    }, [focusAnimRef, reducedMotion, setViewport, viewportRef]);

    const resetViewport = useCallback(() => {
        const container = containerRef.current;
        const viewportSize = container ? { width: container.clientWidth, height: container.clientHeight } : size;
        animateViewportTo(computeResetViewport(nodesRef.current, viewportSize));
        setContextMenu(null);
    }, [animateViewportTo, containerRef, nodesRef, setContextMenu, size]);

    const fitCanvasViewport = useCallback(() => {
        const container = containerRef.current;
        const viewportSize = container ? { width: container.clientWidth, height: container.clientHeight } : size;
        const target = fitViewportForNodes(nodesRef.current, viewportSize, 88);
        if (!target) return;
        animateViewportTo(target);
        setContextMenu(null);
    }, [animateViewportTo, containerRef, nodesRef, setContextMenu, size]);

    const focusNode = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node) return;
            setHoverPreviewNodeId(null);
            const container = containerRef.current;
            const viewportSize = container ? { width: container.clientWidth, height: container.clientHeight } : size;
            const target = focusViewportForNode(node, viewportSize, measureFocusFrame(container, nodeId));
            setSelectedNodeIds(new Set([nodeId]));
            setSelectedConnectionId(null);
            setContextMenu(null);

            if (focusAnimRef.current) cancelAnimationFrame(focusAnimRef.current);
            if (reducedMotion) {
                focusAnimRef.current = null;
                setViewport(target);
                return;
            }
            const start = { ...viewportRef.current };
            const duration = 450;
            const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
            let startTime: number | null = null;
            const step = (now: number) => {
                if (startTime === null) startTime = now;
                const progress = Math.min((now - startTime) / duration, 1);
                const t = easeOutCubic(progress);
                setViewport({ x: start.x + (target.x - start.x) * t, y: start.y + (target.y - start.y) * t, k: start.k + (target.k - start.k) * t });
                focusAnimRef.current = progress < 1 ? requestAnimationFrame(step) : null;
            };
            focusAnimRef.current = requestAnimationFrame(step);
        },
        [containerRef, focusAnimRef, nodesRef, reducedMotion, setContextMenu, setHoverPreviewNodeId, setSelectedConnectionId, setSelectedNodeIds, setViewport, size, viewportRef],
    );

    const focusNodeRef = useRef(focusNode);
    useEffect(() => {
        focusNodeRef.current = focusNode;
    }, [focusNode]);

    const focusSelectedNode = useCallback(() => {
        const selected = nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id));
        if (!selected.length) return;
        if (selected.length === 1) {
            focusNode(selected[0].id);
            return;
        }
        const { left, top, right, bottom } = nodeBounds(selected);
        const container = containerRef.current;
        if (focusAnimRef.current !== null) {
            cancelAnimationFrame(focusAnimRef.current);
            focusAnimRef.current = null;
        }
        setViewport(focusViewportForNode(
            { position: { x: left, y: top }, width: right - left, height: bottom - top },
            container ? { width: container.clientWidth, height: container.clientHeight } : size,
        ));
        setContextMenu(null);
    }, [containerRef, focusAnimRef, focusNode, nodesRef, selectedNodeIdsRef, setContextMenu, setViewport, size]);

    useEffect(() => () => void (focusAnimRef.current && cancelAnimationFrame(focusAnimRef.current)), [focusAnimRef]);

    const setZoomScale = useCallback(
        (scale: number) => {
            if (focusAnimRef.current !== null) {
                cancelAnimationFrame(focusAnimRef.current);
                focusAnimRef.current = null;
            }
            const rect = containerRef.current?.getBoundingClientRect();
            const centerX = (rect?.width || size.width) / 2;
            const centerY = (rect?.height || size.height) / 2;
            const nextScale = Math.min(Math.max(scale, 0.05), 5);
            setViewport((prev) => ({
                x: centerX - ((centerX - prev.x) / prev.k) * nextScale,
                y: centerY - ((centerY - prev.y) / prev.k) * nextScale,
                k: nextScale,
            }));
            setContextMenu(null);
        },
        [containerRef, focusAnimRef, setContextMenu, setViewport, size.height, size.width],
    );

    return {
        screenToCanvas,
        getCanvasCenter,
        animateViewportTo,
        resetViewport,
        fitCanvasViewport,
        focusNode,
        focusNodeRef,
        focusSelectedNode,
        setZoomScale,
    };
}
