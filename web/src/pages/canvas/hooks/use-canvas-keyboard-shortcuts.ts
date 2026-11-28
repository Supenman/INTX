import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MessageInstance } from "antd/es/message/interface";
import type { TFunction } from "i18next";

import { canGroupSelectedNodes, canUngroupSelectedNodes } from "@/lib/canvas/canvas-node-geometry";
import { openOverlayOwnsKeyboard } from "@/lib/canvas/keyboard-scope";
import { useAgentStore } from "@/stores/use-agent-store";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeTypeId, type ConnectionHandle, type ContextMenuState, type Position, type SelectionBox } from "@/types/canvas";

const NODE_CREATE_BY_SHORTCUT: Record<string, CanvasNodeType> = {
    T: CanvasNodeType.Text,
    I: CanvasNodeType.Image,
    M: CanvasNodeType.Video,
    A: CanvasNodeType.Audio,
    G: CanvasNodeType.Group,
};

type UseCanvasKeyboardShortcutsParams = {
    focusMode: boolean;
    setFocusMode: Dispatch<SetStateAction<boolean>>;
    dragRef: MutableRefObject<{ isDraggingNode: boolean }>;
    connectingParamsRef: MutableRefObject<ConnectionHandle | null>;
    pendingConnectionCreateRef: MutableRefObject<unknown>;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    selectedConnectionId: string | null;
    nodeCreatePosition: Position | null;
    contextMenu: ContextMenuState | null;
    finishNodeDrag: () => void;
    cancelPendingConnectionCreate: () => void;
    undoCanvas: () => void;
    redoCanvas: () => void;
    groupSelection: () => void;
    ungroupSelection: () => void;
    toggleNodeLock: (nodeId: string) => void;
    copySelectedNodes: () => void;
    pasteCopiedNodes: () => boolean;
    pasteSystemClipboard: () => Promise<void>;
    deleteNodes: (ids: Set<string>) => void;
    deleteConnection: (connectionId: string) => void;
    createNode: (type: CanvasNodeTypeId) => void;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setNodeCreatePosition: Dispatch<SetStateAction<Position | null>>;
    setSelectionBox: Dispatch<SetStateAction<SelectionBox | null>>;
    setConnecting: (next: ConnectionHandle | null) => void;
    setHoveredNodeId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setInfoNodeId: Dispatch<SetStateAction<string | null>>;
    setCropNodeId: Dispatch<SetStateAction<string | null>>;
    setMaskEditNodeId: Dispatch<SetStateAction<string | null>>;
    setPendingConnectionCreate: Dispatch<SetStateAction<any>>;
    message: MessageInstance;
    t: TFunction;
};

export function useCanvasKeyboardShortcuts(params: UseCanvasKeyboardShortcutsParams) {
    const {
        focusMode,
        setFocusMode,
        dragRef,
        connectingParamsRef,
        pendingConnectionCreateRef,
        nodesRef,
        selectedNodeIdsRef,
        selectedConnectionId,
        nodeCreatePosition,
        contextMenu,
        finishNodeDrag,
        cancelPendingConnectionCreate,
        undoCanvas,
        redoCanvas,
        groupSelection,
        ungroupSelection,
        toggleNodeLock,
        copySelectedNodes,
        pasteCopiedNodes,
        pasteSystemClipboard,
        deleteNodes,
        deleteConnection,
        createNode,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setNodeCreatePosition,
        setSelectionBox,
        setConnecting,
        setHoveredNodeId,
        setDialogNodeId,
        setInfoNodeId,
        setCropNodeId,
        setMaskEditNodeId,
        setPendingConnectionCreate,
        message,
        t,
    } = params;

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (focusMode && event.key === "Escape" && !openOverlayOwnsKeyboard(event.target)) {
                event.preventDefault();
                setFocusMode(false);
                return;
            }
            if (openOverlayOwnsKeyboard(event.target)) return;
            const target = event.target instanceof Element ? event.target : null;
            if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || target?.closest("[contenteditable='true'],[data-canvas-no-zoom],[data-canvas-shortcuts-ignore]")) return;

            if (event.key === "Escape" && dragRef.current.isDraggingNode) {
                event.preventDefault();
                finishNodeDrag();
                return;
            }
            if (event.key === "Escape" && connectingParamsRef.current) {
                event.preventDefault();
                cancelPendingConnectionCreate();
                return;
            }
            if (nodeCreatePosition || contextMenu || pendingConnectionCreateRef.current) return;

            const key = event.key.toLowerCase();
            const isModifierShortcut = event.metaKey || event.ctrlKey;

            if (isModifierShortcut && key === "c" && window.getSelection()?.toString()) return;

            if (isModifierShortcut && !event.altKey && !event.shiftKey && key === "j") {
                event.preventDefault();
                useAgentStore.getState().togglePanel();
                return;
            }
            if (isModifierShortcut && !event.altKey && key === "z") {
                event.preventDefault();
                if (event.shiftKey) redoCanvas();
                else undoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "y") {
                event.preventDefault();
                redoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "a") {
                event.preventDefault();
                setSelectedNodeIds(new Set(nodesRef.current.map((node) => node.id)));
                setSelectedConnectionId(null);
                setContextMenu(null);
                setSelectionBox(null);
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "g") {
                if (event.shiftKey) {
                    if (canUngroupSelectedNodes(selectedNodeIdsRef.current, nodesRef.current)) {
                        event.preventDefault();
                        ungroupSelection();
                    }
                    return;
                }
                if (canGroupSelectedNodes(selectedNodeIdsRef.current, nodesRef.current)) {
                    event.preventDefault();
                    groupSelection();
                }
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "l") {
                event.preventDefault();
                const [first] = selectedNodeIdsRef.current;
                if (first) toggleNodeLock(first);
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "c") {
                event.preventDefault();
                copySelectedNodes();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "v") {
                event.preventDefault();
                if (!pasteCopiedNodes()) void pasteSystemClipboard().catch(() => message.warning(t("canvas.contextMenu.clipboardUnavailable")));
                return;
            }

            if (event.key === "Delete" || event.key === "Backspace") {
                if (selectedNodeIdsRef.current.size) {
                    deleteNodes(new Set(selectedNodeIdsRef.current));
                } else if (selectedConnectionId) {
                    deleteConnection(selectedConnectionId);
                }
            }

            if (event.key === "Escape") {
                setSelectedNodeIds(new Set());
                setSelectedConnectionId(null);
                setContextMenu(null);
                setNodeCreatePosition(null);
                setSelectionBox(null);
                setConnecting(null);
                setHoveredNodeId(null);
                setDialogNodeId(null);
                setInfoNodeId(null);
                setCropNodeId(null);
                setMaskEditNodeId(null);
                setPendingConnectionCreate(null);
                return;
            }

            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (event.isComposing) return;
            const createType = NODE_CREATE_BY_SHORTCUT[event.key.toUpperCase()];
            if (!createType) return;
            event.preventDefault();
            setContextMenu(null);
            createNode(createType);
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [
        cancelPendingConnectionCreate,
        connectingParamsRef,
        contextMenu,
        copySelectedNodes,
        createNode,
        deleteConnection,
        deleteNodes,
        dragRef,
        finishNodeDrag,
        focusMode,
        groupSelection,
        message,
        nodeCreatePosition,
        nodesRef,
        pasteCopiedNodes,
        pasteSystemClipboard,
        pendingConnectionCreateRef,
        redoCanvas,
        selectedConnectionId,
        selectedNodeIdsRef,
        setConnecting,
        setContextMenu,
        setCropNodeId,
        setDialogNodeId,
        setFocusMode,
        setHoveredNodeId,
        setInfoNodeId,
        setMaskEditNodeId,
        setNodeCreatePosition,
        setPendingConnectionCreate,
        setSelectedConnectionId,
        setSelectedNodeIds,
        setSelectionBox,
        t,
        toggleNodeLock,
        undoCanvas,
        ungroupSelection,
    ]);
}
