import { useCallback, useEffect, useRef, type Dispatch, type MutableRefObject, type PointerEvent as ReactPointerEvent, type RefObject, type SetStateAction } from "react";

import { findContainingGroupId, findGroupDropTarget, snapNodesIntoGroup } from "@/lib/canvas/canvas-node-geometry";
import { createDragSnap, moveDraggedNodes, snapCanvasOffsetToGrid, type DragGuides } from "@/lib/canvas/canvas-drag-snap";
import { getNodeDefinition } from "@/lib/canvas/node-registry";
import { useConfigStore } from "@/stores/use-config-store";
import { CanvasNodeType, type CanvasNodeData, type ConnectionHandle, type ContextMenuState, type Position, type SelectionBox, type ViewportTransform } from "@/types/canvas";

type DragState = {
    isDraggingNode: boolean;
    hasMoved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    initialSelectedNodes: Map<string, Position>;
    movedIds: Set<string>;
};

type DragPreview = {
    initialPositions: ReadonlyMap<string, Position>;
    offset: Position;
} | null;

type UseCanvasPointerGesturesParams = {
    containerRef: RefObject<HTMLDivElement | null>;
    viewportRef: MutableRefObject<ViewportTransform>;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    selectionBoxRef: MutableRefObject<SelectionBox | null>;
    dragRef: MutableRefObject<DragState>;
    dragSnapRef: MutableRefObject<ReturnType<typeof createDragSnap> | null>;
    rafRef: MutableRefObject<number | null>;
    nodeHoverHideTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
    nodeDraggingRef: MutableRefObject<boolean>;
    connectingParamsRef: MutableRefObject<ConnectionHandle | null>;
    connectionPointerId: MutableRefObject<number | null>;
    connectionStartPoint: MutableRefObject<Position | null>;
    connectionTargetNodeIdRef: MutableRefObject<string | null>;
    pendingConnectionCreateRef: MutableRefObject<unknown>;
    focusNodeRef: MutableRefObject<(nodeId: string) => void>;
    dialogNodeId: string | null;
    snapToGrid: boolean;
    screenToCanvas: (clientX: number, clientY: number) => Position;
    connectNodeReference: (fromNodeId: string, targetId: string) => void;
    connectNodes: (connection: ConnectionHandle, targetNodeId: string) => void;
    getConnectionDropTarget: (clientX: number, clientY: number, connection: ConnectionHandle) => { nodeId: string | null; isNearNode: boolean };
    setConnecting: (next: ConnectionHandle | null) => void;
    cancelPendingConnectionCreate: () => void;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setSelectionBox: Dispatch<SetStateAction<SelectionBox | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setNodeCreatePosition: Dispatch<SetStateAction<Position | null>>;
    setHoveredNodeId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setIsNodeDragging: Dispatch<SetStateAction<boolean>>;
    setDragPreview: Dispatch<SetStateAction<DragPreview>>;
    setDragGuides: Dispatch<SetStateAction<DragGuides>>;
    setDropTargetGroupId: Dispatch<SetStateAction<string | null>>;
    setConnectionTargetNodeId: Dispatch<SetStateAction<string | null>>;
    setMouseWorld: Dispatch<SetStateAction<Position>>;
    setPendingConnectionCreate: Dispatch<SetStateAction<any>>;
};

export function useCanvasPointerGestures(params: UseCanvasPointerGesturesParams) {
    const {
        containerRef,
        viewportRef,
        nodesRef,
        selectedNodeIdsRef,
        selectionBoxRef,
        dragRef,
        dragSnapRef,
        rafRef,
        nodeHoverHideTimerRef,
        nodeDraggingRef,
        connectingParamsRef,
        connectionPointerId,
        connectionStartPoint,
        connectionTargetNodeIdRef,
        pendingConnectionCreateRef,
        focusNodeRef,
        dialogNodeId,
        snapToGrid,
        screenToCanvas,
        connectNodeReference,
        connectNodes,
        getConnectionDropTarget,
        setConnecting,
        cancelPendingConnectionCreate,
        setNodes,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setSelectionBox,
        setContextMenu,
        setNodeCreatePosition,
        setHoveredNodeId,
        setDialogNodeId,
        setIsNodeDragging,
        setDragPreview,
        setDragGuides,
        setDropTargetGroupId,
        setConnectionTargetNodeId,
        setMouseWorld,
        setPendingConnectionCreate,
    } = params;

    const handleCanvasPointerDown = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            setContextMenu(null);
            setNodeCreatePosition(null);
            setHoveredNodeId(null);
            setDialogNodeId(null);
            if (pendingConnectionCreateRef.current) cancelPendingConnectionCreate();
            if (event.button !== 0) return;

            const world = screenToCanvas(event.clientX, event.clientY);
            const nextSelectionBox = {
                pointerId: event.pointerId,
                startWorldX: world.x,
                startWorldY: world.y,
                currentWorldX: world.x,
                currentWorldY: world.y,
                strategy: event.altKey ? "subtract" as const : event.ctrlKey || event.metaKey ? "toggle" as const : event.shiftKey ? "add" as const : "replace" as const,
                initialSelectedNodeIds: Array.from(selectedNodeIdsRef.current),
            };
            selectionBoxRef.current = nextSelectionBox;
            setSelectionBox(nextSelectionBox);
            if (nextSelectionBox.strategy === "replace") {
                setSelectedNodeIds(new Set());
            }

            setSelectedConnectionId(null);
        },
        [cancelPendingConnectionCreate, pendingConnectionCreateRef, screenToCanvas, selectedNodeIdsRef, selectionBoxRef, setContextMenu, setDialogNodeId, setHoveredNodeId, setNodeCreatePosition, setSelectedConnectionId, setSelectedNodeIds, setSelectionBox],
    );

    const selectNodeByEvent = useCallback((event: Pick<ReactPointerEvent, "shiftKey" | "metaKey" | "ctrlKey">, nodeId: string) => {
        const nextSelected = new Set(selectedNodeIdsRef.current);
        if (event.shiftKey || event.metaKey || event.ctrlKey) {
            if (nextSelected.has(nodeId)) nextSelected.delete(nodeId);
            else nextSelected.add(nodeId);
        } else if (!nextSelected.has(nodeId)) {
            nextSelected.clear();
            nextSelected.add(nodeId);
        }
        setSelectedNodeIds(nextSelected);
        const soloId = nextSelected.size === 1 ? nextSelected.values().next().value ?? null : null;
        setDialogNodeId((current) => (current === soloId ? current : null));
        return { nextSelected, soloId };
    }, [selectedNodeIdsRef, setDialogNodeId, setSelectedNodeIds]);

    const pendingSelectionRef = useRef<{ event: PointerEvent; ids: Set<string> } | null>(null);
    const handleNodeSelectCapture = useCallback(
        (event: ReactPointerEvent, nodeId: string) => {
            if (event.button !== 0) return;
            if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && dialogNodeId && dialogNodeId !== nodeId && selectedNodeIdsRef.current.size === 1 && selectedNodeIdsRef.current.has(dialogNodeId)) {
                event.preventDefault();
                event.stopPropagation();
                connectNodeReference(nodeId, dialogNodeId);
                return;
            }
            setContextMenu(null);
            setHoveredNodeId(null);
            setSelectedConnectionId(null);
            const { nextSelected } = selectNodeByEvent(event, nodeId);
            pendingSelectionRef.current = { event: event.nativeEvent, ids: nextSelected };
        },
        [connectNodeReference, dialogNodeId, selectNodeByEvent, selectedNodeIdsRef, setContextMenu, setHoveredNodeId, setSelectedConnectionId],
    );

    const handleNodePointerDown = useCallback((event: ReactPointerEvent, nodeId: string) => {
        event.stopPropagation();
        if (event.button !== 0) return;
        if (event.pointerType !== "mouse") {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        const currentNodes = nodesRef.current;
        const captured = pendingSelectionRef.current;
        const nextSelected = captured?.event === event.nativeEvent ? captured.ids : selectNodeByEvent(event, nodeId).nextSelected;
        pendingSelectionRef.current = null;
        if (!nextSelected.has(nodeId)) return;
        const clickedNode = currentNodes.find((node) => node.id === nodeId);
        if (clickedNode?.metadata?.locked) {
            if (clickedNode.type !== CanvasNodeType.Group) {
                if (getNodeDefinition(clickedNode.type)?.hidePanel) setDialogNodeId((current) => (current === nodeId ? current : null));
                else {
                    setDialogNodeId(nodeId);
                    if (useConfigStore.getState().config.autoFocusOnSelect) requestAnimationFrame(() => focusNodeRef.current(nodeId));
                }
            }
            return;
        }
        const dragIds = new Set(nextSelected);
        currentNodes.forEach((node) => {
            if (!nextSelected.has(node.id)) return;
            if (node.type === CanvasNodeType.Group) {
                currentNodes.forEach((child) => {
                    if (child.metadata?.groupId === node.id) dragIds.add(child.id);
                });
            }
        });
        const initialSelectedNodes = new Map(currentNodes.filter((node) => dragIds.has(node.id) && !node.metadata?.locked).map((node): [string, { x: number; y: number }] => [node.id, { x: node.position.x, y: node.position.y }]));
        dragSnapRef.current = createDragSnap(currentNodes, dragIds);
        dragRef.current = {
            isDraggingNode: true,
            hasMoved: false,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            initialSelectedNodes,
            movedIds: new Set(initialSelectedNodes.keys()),
        };
        if (nodeHoverHideTimerRef.current) clearTimeout(nodeHoverHideTimerRef.current);
        nodeHoverHideTimerRef.current = null;
        nodeDraggingRef.current = true;
        setIsNodeDragging(true);
    }, [dragRef, dragSnapRef, focusNodeRef, nodeDraggingRef, nodeHoverHideTimerRef, nodesRef, selectNodeByEvent, setDialogNodeId, setIsNodeDragging]);

    const finishNodeDrag = useCallback((clientX?: number, clientY?: number) => {
        if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        if (!dragRef.current.isDraggingNode) return;

        const wasClick = clientX != null && clientY != null && !dragRef.current.hasMoved && dragRef.current.initialSelectedNodes.size === 1;
        const clickedNodeId = dragRef.current.initialSelectedNodes.keys().next().value;
        const currentViewport = viewportRef.current;
        const dx = clientX == null ? 0 : (clientX - dragRef.current.startX) / currentViewport.k;
        const dy = clientY == null ? 0 : (clientY - dragRef.current.startY) / currentViewport.k;
        const initialPositions = dragRef.current.initialSelectedNodes;
        const movedIds = dragRef.current.movedIds;

        setDragPreview(null);
        nodeDraggingRef.current = false;
        setIsNodeDragging(false);
        setDragGuides({});
        const aligned = dragSnapRef.current?.({ x: dx, y: dy }, currentViewport.k);
        const offset = snapToGrid ? snapCanvasOffsetToGrid(aligned?.offset ?? { x: dx, y: dy }, initialPositions) : aligned?.offset ?? { x: dx, y: dy };
        dragSnapRef.current = null;
        const dropNodeId = clientX == null || clientY == null
            ? null
            : document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId ?? null;
        setHoveredNodeId(dropNodeId);
        setDropTargetGroupId(null);
        if (dragRef.current.hasMoved && clientX != null && clientY != null) {
            setNodes((prev) => {
                const moved = moveDraggedNodes(prev, initialPositions, offset);
                const targetGroup = findGroupDropTarget(movedIds, moved);
                if (targetGroup) return snapNodesIntoGroup(movedIds, moved, targetGroup);
                return moved.map((node) => {
                    if (!movedIds.has(node.id) || node.type === CanvasNodeType.Group) return node;
                    const groupId = findContainingGroupId(node, moved);
                    if (node.metadata?.groupId === groupId) return node;
                    return { ...node, metadata: { ...node.metadata, groupId } };
                });
            });
        }

        dragRef.current.isDraggingNode = false;
        dragRef.current.hasMoved = false;
        dragRef.current.pointerId = -1;
        dragRef.current.initialSelectedNodes = new Map();
        dragRef.current.movedIds = new Set();
        if (wasClick && clickedNodeId) {
            const clickedNode = nodesRef.current.find((node) => node.id === clickedNodeId);
            const clickedDefinition = clickedNode ? getNodeDefinition(clickedNode.type) : undefined;
            if (clickedDefinition?.hidePanel) {
                setDialogNodeId((current) => (current === clickedNodeId ? current : null));
            } else if (clickedNode?.type !== CanvasNodeType.Group) {
                setDialogNodeId(clickedNodeId);
                if (useConfigStore.getState().config.autoFocusOnSelect) {
                    requestAnimationFrame(() => focusNodeRef.current(clickedNodeId));
                }
            }
        }
    }, [dragRef, dragSnapRef, focusNodeRef, nodeDraggingRef, nodesRef, rafRef, setDialogNodeId, setDragGuides, setDragPreview, setDropTargetGroupId, setHoveredNodeId, setIsNodeDragging, setNodes, snapToGrid, viewportRef]);

    const updateSelectionBoxAtPointer = useCallback((currentSelection: SelectionBox, clientX: number, clientY: number) => {
        const world = screenToCanvas(clientX, clientY);
        if (currentSelection.startWorldX === currentSelection.currentWorldX && currentSelection.startWorldY === currentSelection.currentWorldY && Math.hypot(world.x - currentSelection.startWorldX, world.y - currentSelection.startWorldY) * viewportRef.current.k < 4) return;
        const rectX = Math.min(currentSelection.startWorldX, world.x);
        const rectY = Math.min(currentSelection.startWorldY, world.y);
        const rectW = Math.abs(world.x - currentSelection.startWorldX);
        const rectH = Math.abs(world.y - currentSelection.startWorldY);
        const hitNodeIds = new Set<string>();
        nodesRef.current.forEach((node) => {
            const intersects = rectX < node.position.x + node.width && rectX + rectW > node.position.x && rectY < node.position.y + node.height && rectY + rectH > node.position.y;
            if (intersects) hitNodeIds.add(node.id);
        });

        const nextSelected = new Set<string>(currentSelection.initialSelectedNodeIds);
        if (currentSelection.strategy === "replace") nextSelected.clear();
        for (const nodeId of hitNodeIds) {
            if (currentSelection.strategy === "subtract") nextSelected.delete(nodeId);
            else if (currentSelection.strategy === "toggle" && nextSelected.has(nodeId)) nextSelected.delete(nodeId);
            else nextSelected.add(nodeId);
        }

        const nextSelectionBox = { ...currentSelection, currentWorldX: world.x, currentWorldY: world.y };
        selectionBoxRef.current = nextSelectionBox;
        setSelectionBox(nextSelectionBox);
        setSelectedNodeIds(nextSelected);
    }, [nodesRef, screenToCanvas, selectionBoxRef, setSelectedNodeIds, setSelectionBox, viewportRef]);

    const finishSelectionBox = useCallback((clientX: number, clientY: number) => {
        const currentSelection = selectionBoxRef.current;
        if (!currentSelection) return;
        updateSelectionBoxAtPointer(currentSelection, clientX, clientY);
        selectionBoxRef.current = null;
        setSelectionBox(null);
    }, [selectionBoxRef, setSelectionBox, updateSelectionBoxAtPointer]);

    const handleGlobalPointerMove = useCallback(
        (event: PointerEvent) => {
            if (dragRef.current.isDraggingNode && event.pointerId === dragRef.current.pointerId) {
                const currentViewport = viewportRef.current;
                const dx = (event.clientX - dragRef.current.startX) / currentViewport.k;
                const dy = (event.clientY - dragRef.current.startY) / currentViewport.k;
                const initialPositions = dragRef.current.initialSelectedNodes;
                const movedIds = dragRef.current.movedIds;
                if (Math.abs(event.clientX - dragRef.current.startX) > 3 || Math.abs(event.clientY - dragRef.current.startY) > 3) {
                    dragRef.current.hasMoved = true;
                }
                if (dragRef.current.hasMoved) {
                    if (rafRef.current) cancelAnimationFrame(rafRef.current);
                    rafRef.current = requestAnimationFrame(() => {
                        const snap = dragSnapRef.current?.({ x: dx, y: dy }, currentViewport.k);
                        const offset = snapToGrid ? snapCanvasOffsetToGrid(snap?.offset ?? { x: dx, y: dy }, initialPositions) : snap?.offset ?? { x: dx, y: dy };
                        const hasGroup = nodesRef.current.some((n) => n.type === CanvasNodeType.Group);
                        const nextGroupId = hasGroup ? findGroupDropTarget(movedIds, moveDraggedNodes(nodesRef.current, initialPositions, offset))?.id || null : null;
                        setDragGuides(snapToGrid ? {} : snap?.guides ?? {});
                        setDropTargetGroupId((prev) => (prev === nextGroupId ? prev : nextGroupId));
                        setDragPreview({ initialPositions, offset });
                        rafRef.current = null;
                    });
                }
                return;
            }

            const currentConnection = connectingParamsRef.current;
            if (currentConnection && event.pointerId === connectionPointerId.current && !pendingConnectionCreateRef.current) {
                const start = connectionStartPoint.current;
                if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) connectionStartPoint.current = null;
                const dropTarget = getConnectionDropTarget(event.clientX, event.clientY, currentConnection);
                connectionTargetNodeIdRef.current = dropTarget.nodeId;
                setConnectionTargetNodeId(dropTarget.nodeId);
                setMouseWorld(screenToCanvas(event.clientX, event.clientY));
            }

            const currentSelection = selectionBoxRef.current;
            if (!currentSelection || currentSelection.pointerId !== event.pointerId) return;
            if (event.buttons === 0) {
                finishSelectionBox(event.clientX, event.clientY);
                return;
            }
            updateSelectionBoxAtPointer(currentSelection, event.clientX, event.clientY);
        },
        [connectingParamsRef, connectionPointerId, connectionStartPoint, connectionTargetNodeIdRef, dragRef, dragSnapRef, finishSelectionBox, getConnectionDropTarget, nodesRef, pendingConnectionCreateRef, rafRef, screenToCanvas, selectionBoxRef, setConnectionTargetNodeId, setDragGuides, setDragPreview, setDropTargetGroupId, setMouseWorld, snapToGrid, updateSelectionBoxAtPointer, viewportRef],
    );

    const finishConnectionAtPointer = useCallback((clientX: number, clientY: number) => {
        if (pendingConnectionCreateRef.current) return;

        const currentConnection = connectingParamsRef.current;
        if (!currentConnection) return;
        const bounds = containerRef.current?.getBoundingClientRect();
        if (bounds && (clientX < bounds.left || clientX > bounds.right || clientY < bounds.top || clientY > bounds.bottom)) {
            setConnecting(null);
            return;
        }
        const start = connectionStartPoint.current;
        connectionStartPoint.current = null;
        if (start && Math.hypot(clientX - start.x, clientY - start.y) <= 4) {
            setPendingConnectionCreate({ connection: currentConnection, position: screenToCanvas(start.x, start.y), quickAdd: true });
            return;
        }
        const dropTarget = getConnectionDropTarget(clientX, clientY, currentConnection);
        if (dropTarget.nodeId) {
            connectNodes(currentConnection, dropTarget.nodeId);
            setConnecting(null);
        } else if (dropTarget.isNearNode) {
            setConnecting(null);
        } else {
            setMouseWorld(screenToCanvas(clientX, clientY));
            setPendingConnectionCreate({ connection: currentConnection, position: screenToCanvas(clientX, clientY) });
        }
    }, [connectNodes, connectingParamsRef, connectionStartPoint, containerRef, getConnectionDropTarget, pendingConnectionCreateRef, screenToCanvas, setConnecting, setMouseWorld, setPendingConnectionCreate]);

    const cancelCanvasGesture = useCallback((event?: Event) => {
        const pointerId = event?.type === "pointercancel" ? (event as PointerEvent).pointerId : null;
        if (pointerId === null || pointerId === dragRef.current.pointerId) finishNodeDrag();
        const selection = selectionBoxRef.current;
        if (selection && (pointerId === null || pointerId === selection.pointerId)) {
            selectionBoxRef.current = null;
            setSelectionBox(null);
            setSelectedNodeIds(new Set(selection.initialSelectedNodeIds));
        }
        if (connectingParamsRef.current && (pointerId === null || pointerId === connectionPointerId.current)) cancelPendingConnectionCreate();
    }, [cancelPendingConnectionCreate, connectingParamsRef, connectionPointerId, dragRef, finishNodeDrag, selectionBoxRef, setSelectedNodeIds, setSelectionBox]);

    useEffect(() => {
        const handlePointerUp = (event: PointerEvent) => {
            if (connectingParamsRef.current && event.pointerId === connectionPointerId.current) {
                finishConnectionAtPointer(event.clientX, event.clientY);
            }
            if (dragRef.current.isDraggingNode && event.pointerId === dragRef.current.pointerId) {
                finishNodeDrag(event.clientX, event.clientY);
            }
            if (selectionBoxRef.current?.pointerId === event.pointerId) finishSelectionBox(event.clientX, event.clientY);
        };
        window.addEventListener("pointerup", handlePointerUp);
        window.addEventListener("pointercancel", cancelCanvasGesture);
        window.addEventListener("blur", cancelCanvasGesture);
        window.addEventListener("pointermove", handleGlobalPointerMove);
        return () => {
            window.removeEventListener("pointerup", handlePointerUp);
            window.removeEventListener("pointercancel", cancelCanvasGesture);
            window.removeEventListener("blur", cancelCanvasGesture);
            window.removeEventListener("pointermove", handleGlobalPointerMove);
        };
    }, [cancelCanvasGesture, connectingParamsRef, connectionPointerId, dragRef, finishConnectionAtPointer, finishNodeDrag, finishSelectionBox, handleGlobalPointerMove, selectionBoxRef]);

    return {
        handleCanvasPointerDown,
        handleNodeSelectCapture,
        handleNodePointerDown,
        finishNodeDrag,
        cancelCanvasGesture,
    };
}
