import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import type { ChangeEvent as ReactChangeEvent, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Group, Video } from "lucide-react";
import { useTranslation } from "react-i18next";

import { generateNodeImages } from "@/lib/canvas/comfy-image-runner";
import { ComfyImageTaskFailed, isLocalComfyImageWorkflow, requestImageQuestion, requestSingleImage, submitComfyImageTask, waitForComfyImageTask } from "@/services/api/image";
import { browserTaskLog, loadTaskLog, runImageSlots, useTaskLogStore } from "@/services/generation";
import { runChainSteps, type ChainRunStep } from "@/services/generation/run-chain";
import { requestAudioGeneration, storeGeneratedAudio } from "@/services/api/audio";
import { createVideoGenerationTask, isVideoTaskFailed, storeGeneratedVideo, waitForVideoGenerationTask } from "@/services/api/video";
import { findChannelModelPricing, modelOptionLabel, modelWorkflowOf, resolveModelRequestConfig, resolveModelScript, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { ensureImagePreview, uploadImage } from "@/services/image-storage";
import { uploadMediaFile, type UploadedFile } from "@/services/file-storage";
import { nanoid } from "nanoid";
import { getDataUrlByteSize, readImageMeta } from "@/lib/image-utils";
import { isBrokenVideoContent } from "@/lib/media-blob";
import { imageReferenceLabel } from "@/lib/image-reference-prompt";
import { openOverlayOwnsKeyboard } from "@/lib/canvas/keyboard-scope";
import { canvasThemes, type CanvasBackgroundMode } from "@/lib/canvas-theme";
import { useSaveFile, useSaveNotice } from "@/hooks/use-save-file";
import { useCanvasViewActions } from "@/hooks/use-canvas-view-actions";
import { useAssetStore } from "@/stores/use-asset-store";
import { archivedCanvasNodeIds, canvasNodeToAsset, importCanvasMediaToAssets } from "@/application/canvas/canvas-assets";
import { useThemeStore } from "@/stores/use-theme-store";
import { cropDataUrl, splitDataUrl, upscaleDataUrl } from "@/lib/canvas/canvas-image-data";
import { focusNodeElement, restoreCanvasFocus } from "@/lib/canvas/canvas-node-focus";
import { fitNodeSize, nodeSizeFromRatio } from "@/lib/canvas/canvas-node-size";
import { resolveImagePreset, type ImagePresetId } from "@/lib/canvas/image-presets";
import { estimateGenerationCost } from "@/domain/cost";
import { chainStepDisposition, orderUpstreamChains } from "@/domain/node/chain";
import { type AgentPlanVerdict } from "@/lib/canvas/agent-permissions";
import { captureVideoFrame, type VideoFramePosition } from "@/lib/canvas/canvas-video-frame";
import { extractVideoAudio } from "@/lib/canvas/extract-video-audio";
import { App, Button, Modal } from "antd";
import { NODE_DEFAULT_SIZE } from "@/constant/canvas";
import { ActiveConnectionPath, ConnectionPath, CanvasDragGuides } from "@/components/canvas/canvas-connections";
import { CanvasAddMediaModal, detectCanvasMediaFileKind, extractCanvasTextFromFile, type StagedCanvasMediaItem } from "@/components/canvas/canvas-add-media-modal";
import { CanvasBackgroundContextMenu, CanvasNodeContextMenu } from "@/components/canvas/canvas-context-menu";
import type { CanvasImageAngleParams } from "@/components/canvas/canvas-node-angle-dialog";
import type { CanvasImageCropRect } from "@/components/canvas/canvas-node-crop-dialog";
import type { CanvasImageMaskEditPayload } from "@/components/canvas/canvas-node-mask-edit-dialog";
import type { CanvasImageSplitParams } from "@/components/canvas/canvas-node-split-dialog";
import type { CanvasImageUpscaleParams } from "@/components/canvas/canvas-node-upscale-dialog";
import { buildNodeGenerationContext, buildNodeResponseMessages, hydrateNodeGenerationContext } from "@/components/canvas/canvas-node-generation";
import { CanvasNodeHoverToolbar } from "@/components/canvas/canvas-node-hover-toolbar";
import { CanvasSelectionToolbar } from "@/components/canvas/canvas-selection-toolbar";
import { InfiniteCanvas } from "@/components/canvas/infinite-canvas";
import { Minimap } from "@/components/canvas/canvas-mini-map";
import { CanvasNode } from "@/components/canvas/canvas-node";
import { CanvasNodePromptPanel, type CanvasNodeGenerationMode } from "@/components/canvas/canvas-node-prompt-panel";
import { CanvasToolbar } from "@/components/canvas/canvas-toolbar";
import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import type { Timeline } from "@/domain/timeline/model";
import { adoptPrimaryMediaVersion, clearVersionFields, compareGroupRootIdOf, listMediaVersions, prepareMediaGenerationVersion, setPrimaryMediaVersion, versionRootIdOf } from "@/domain/node/media-version";
import { CanvasStoryboardDialog } from "@/components/canvas/canvas-storyboard-dialog";
import { CanvasZoomControls } from "@/components/canvas/canvas-zoom-controls";
import { useAgentStore } from "@/stores/use-agent-store";
import { buildAgentReferencesFromNodes } from "@/lib/agent/canvas-reference-handoff";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useAgentBridge } from "@/pages/canvas/hooks/use-agent-bridge";
import { useCanvasViewport } from "./hooks/use-canvas-viewport";
import { useCanvasPointerGestures } from "./hooks/use-canvas-pointer-gestures";
import { useCanvasKeyboardShortcuts } from "./hooks/use-canvas-keyboard-shortcuts";
import { useCanvasNodeMediaOps } from "./hooks/use-canvas-node-media-ops";
import { useCanvasGeneration } from "./hooks/use-canvas-generation";
import { useProjectSaveBarrier } from "@/pages/canvas/hooks/use-project-save-barrier";
import { viewportChanged } from "@/pages/canvas/hooks/project-save";
import { SnapshotStorageStatus } from "@/components/layout/snapshot-storage-status";
import { usePluginHost } from "@/pages/canvas/hooks/use-plugin-host";
import { buildHomeHandoffNodes, type HomeAttachedImage } from "@/pages/canvas/hooks/home-handoff";
import { buildCanvasResourceReferences, buildNodeMentionReferences, getGroupResourceNodes, isCanvasReferenceNode, remapReferenceLabels, type CanvasResourceReference } from "@/lib/canvas/canvas-resource-references";
import { exportCanvasProjects } from "@/lib/canvas/canvas-export";
import { missingWorkflowFields, placeCanvasSubgraph, readCanvasWorkflow, selectWorkflow, type CanvasSubgraph } from "@/lib/canvas/canvas-workflow";
import { createStoryboardShotGraph } from "@/lib/canvas/storyboard";
import { applyNodeConfigPatch, audioMetadata, buildAudioGenerationMetadata, buildImageGenerationMetadata, createCanvasNode, imageMetadata, videoMetadata } from "@/lib/canvas/canvas-node-factory";
import { applyGroupSelection, applyUngroupSelection, canGroupSelectedNodes, canUngroupSelectedNodes, collectGroupMemberNodes, findContainingGroupId, findGroupDropTarget, computeResetViewport, fitViewportForNodes, focusViewportForNode, getConnectionTargetAnchor, getGroupWrapRect, nodeBounds, normalizeConnection, placeAssetNodes, revealNodesInViewport, snapNodesIntoGroup, warnConnectionRejected } from "@/lib/canvas/canvas-node-geometry";
import { createDragSnap, moveDraggedNodes, snapCanvasOffsetToGrid, type DragGuides } from "@/lib/canvas/canvas-drag-snap";
import { alignNodes, distributeNodes, type AlignAxis, type DistributeAxis } from "@/lib/canvas/canvas-align"; import { reconnectCanvasConnection } from "@/lib/canvas/canvas-reconnect"; import { applyGeneratedVideo, measureFocusFrame } from "@/lib/canvas/canvas-project-helpers"; import { CanvasActiveTaskPill } from "@/components/canvas/canvas-active-task-pill";
import { ComfySyncBridge } from "@/components/canvas/comfyui-sync-bridge"; import { CanvasFocusModeBar } from "@/components/canvas/canvas-focus-mode-bar";
import { CanvasNodeSearchLayer } from "@/components/canvas/canvas-node-search-modal";
import {
    audioExtension,
    buildAngleLabel,
    buildAnglePrompt,
    buildGenerationConfig,
    generationReferenceUrls,
    getGenerationCount,
    hasResumableImageTask,
    hasResumableVideoTask,
    hydrateAssistantImages,
    hydrateCanvasImages,
    imageExtension,
    isAudioFile,
    isGenerationCanceled,
    resetInterruptedGeneration,
    resolveMetadataReferences,
    sourceNodeReferenceImages,
} from "@/lib/canvas/canvas-generation-helpers";
import { retryBlockedByError } from "@/lib/canvas/task-retry-guard";
import { confirmedOps, planAgentOps } from "@/lib/canvas/agent-permissions";
import { getNodeDefinition, isBuiltinNodeType as isBuiltinType, useNodeRegistryVersion } from "@/lib/canvas/node-registry";
import { registerBuiltinNodes } from "@/components/canvas/nodes/builtin-nodes";
import { CanvasProjectModals } from "@/pages/canvas/canvas-project-modals";
import { CanvasRefreshShell } from "@/components/canvas/canvas-refresh-shell";
import { CanvasTopBar } from "@/components/canvas/canvas-top-bar";
import { ConnectionCreateMenu, NODE_CREATE_SHORTCUTS, NodeCreateMenu, type PendingConnectionCreate } from "@/components/canvas/canvas-create-menus";
import {
    CanvasNodeType,
    type CanvasAssistantSession,
    type CanvasConnection,
    type CanvasNodeData,
    type CanvasNodeImage,
    type CanvasNodeText,
    type CanvasNodeMetadata,
    type CanvasNodeTypeId,
    type ConnectionHandle,
    type ContextMenuState,
    type Position,
    type SelectionBox,
    type ViewportTransform,
} from "@/types/canvas";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

// Register built-in nodes in the shared registry once when the module loads.
registerBuiltinNodes();

type ConnectionDropTarget = {
    nodeId: string | null;
    isNearNode: boolean;
};

type CanvasHistoryEntry = CanvasSubgraph & {
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    backgroundMode: CanvasBackgroundMode;
    showImageInfo: boolean;
    timeline: Timeline | undefined;
};

type CanvasGenerationRequest = {
    targetNodeId: string;
    originNodeId: string;
    runningNodeId: string;
    controller: AbortController;
};

const VIDEO_NODE_MAX_WIDTH = 420;
const VIDEO_NODE_MAX_HEIGHT = 420;
// Stable empty reference array prevents `... || []` from invalidating CanvasNode's React.memo on every render.
const EMPTY_REFERENCES: CanvasResourceReference[] = [];
const CONNECTION_HANDLE_HIT_RADIUS = 56;
const NODE_STATUS_IDLE = "idle" as const;

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;



export default function CanvasPage() {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return <CanvasRefreshShell />;

    return <InfiniteCanvasPage />;
}



/** 由菜单同一份快捷键表反查「按键 → 节点类型」，键盘处理不再自己抄一遍。 */
const NODE_CREATE_BY_SHORTCUT: Readonly<Record<string, CanvasNodeTypeId>> = Object.fromEntries(Object.entries(NODE_CREATE_SHORTCUTS).map(([type, key]) => [key, type as CanvasNodeTypeId]));

function InfiniteCanvasPage() {
    const reducedMotion = useReducedMotion();
    const { message, modal } = App.useApp();
    const { t } = useTranslation();
    const saveFileWithNotice = useSaveFile();
    // Subscribe to the registry version so plugin registration changes rerender the canvas.
    const nodeRegistryVersion = useNodeRegistryVersion((state) => state.version);
    const params = useParams<{ id: string }>();
    const navigate = useNavigate();
    const { state: locationState, pathname, search, hash } = useLocation();
    const homeAgentPrompt: unknown = locationState?.homeAgentPrompt;
    const homeAgentModel: unknown = locationState?.homeAgentModel;
    const homeInitialNodeType: unknown = locationState?.homeInitialNodeType;
    const homeInitialPrompt: unknown = locationState?.homeInitialPrompt;
    const homeInitialImages = Array.isArray(locationState?.homeInitialImages) ? (locationState.homeInitialImages as HomeAttachedImage[]) : undefined;
    const [searchParams] = useSearchParams();
    const projectId = params.id || "";
    const localAgentConnected = useAgentStore((state) => state.connected);
    const localAgentActivity = useAgentStore((state) => state.activity);
    const localAgentEnabled = useAgentStore((state) => state.enabled);
    const fragmentBootstrap = useAgentStore((state) => state.fragmentBootstrap);
    const agentPanelOpen = useAgentStore((state) => state.panelOpen);
    const toggleAgentPanel = useAgentStore((state) => state.togglePanel);
    const openAgentPanel = useAgentStore((state) => state.openPanel);
    const containerRef = useRef<HTMLDivElement>(null);
    const workflowInputRef = useRef<HTMLInputElement>(null);
    const workflowSaveNotice = useSaveNotice();
    const [addMediaTarget, setAddMediaTarget] = useState<{ nodeId?: string; position?: Position } | null>(null);
    const clipboardRef = useRef<CanvasSubgraph | null>(null);
    const historyRef = useRef<{ past: CanvasHistoryEntry[]; future: CanvasHistoryEntry[] }>({ past: [], future: [] });
    const lastHistoryRef = useRef<CanvasHistoryEntry | null>(null);
    const historyCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const viewportSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const applyingHistoryRef = useRef(false);
    const rafRef = useRef<number | null>(null);
    const nodeDraggingRef = useRef(false);
    const dragRef = useRef<{
        isDraggingNode: boolean;
        hasMoved: boolean;
        pointerId: number;
        startX: number;
        startY: number;
        // Keyed by node id so drag frames look positions up in O(1) instead of scanning the array per node.
        initialSelectedNodes: Map<string, { x: number; y: number }>;
        movedIds: Set<string>;
    }>({
        isDraggingNode: false,
        hasMoved: false,
        pointerId: -1,
        startX: 0,
        startY: 0,
        initialSelectedNodes: new Map(),
        movedIds: new Set(),
    });

    const config = useConfigStore((state) => state.config);
    const effectiveConfig = useEffectiveConfig();
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const addAsset = useAssetStore((state) => state.addAsset);
    const libraryAssets = useAssetStore((state) => state.assets);
    const cleanupAssetImages = useAssetStore((state) => state.cleanupImages);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const createProject = useCanvasStore((state) => state.createProject);
    const openProject = useCanvasStore((state) => state.openProject);
    const updateProject = useCanvasStore((state) => state.updateProject);
    const renameProject = useCanvasStore((state) => state.renameProject);
    const deleteProjects = useCanvasStore((state) => state.deleteProjects);
    const currentProject = useCanvasStore((state) => state.projects.find((project) => project.id === projectId));
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [nodes, setNodes] = useState<CanvasNodeData[]>([]);
    const [connections, setConnections] = useState<CanvasConnection[]>([]);
    const [chatSessions, setChatSessions] = useState<CanvasAssistantSession[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [viewport, setViewport] = useState<ViewportTransform>({ x: 0, y: 0, k: 1 });
    const [canvasTool, setCanvasTool] = useState<"select" | "pan">("select");
    const [size, setSize] = useState({ width: 1200, height: 720 });
    const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
    const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const nodeHoverHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const nodeHoverSuspendedRef = useRef(false); // 「配置快捷工具」弹窗盖住画布时，遮罩会让节点收到 mouseleave；先别收悬浮栏，否则弹窗跟着卸载
    const [connectingParams, setConnectingParams] = useState<ConnectionHandle | null>(null); const [reconnectingConnectionId, setReconnectingConnectionId] = useState<string | null>(null); const reconnectingConnectionIdRef = useRef<string | null>(null);
    const [connectionTargetNodeId, setConnectionTargetNodeId] = useState<string | null>(null);
    const [pendingConnectionCreate, setPendingConnectionCreate] = useState<PendingConnectionCreate | null>(null);
    const [mouseWorld, setMouseWorld] = useState<Position>({ x: 0, y: 0 });
    const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    const [nodeCreatePosition, setNodeCreatePosition] = useState<Position | null>(null);
    const [nodeCreateDockAnchor, setNodeCreateDockAnchor] = useState<Position | null>(null);
    const [runningNodeId, setRunningNodeId] = useState<string | null>(null);
    const [isMiniMapOpen, setIsMiniMapOpen] = useState(false);
    const [showConnections, setShowConnections] = useState(true); const [focusMode, setFocusMode] = useState(false);
    // 时间线播放联动：当前播放头命中的镜头节点 id，驱动画布高亮。
    const [storyboardOpen, setStoryboardOpen] = useState(false);
    const [backgroundMode, setBackgroundMode] = useState<CanvasBackgroundMode>("dots");
    const [gridSpotlight, setGridSpotlight] = useState<boolean>(() => {
        try {
            return window.localStorage.getItem("canvas:grid-spotlight") === "1";
        } catch {
            return false;
        }
    });
    const [showImageInfo, setShowImageInfo] = useState(false);
    const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const assetPickerPositionRef = useRef<Position | null>(null);
    const [generationHistoryOpen, setGenerationHistoryOpen] = useState(false);
    const [versionCompareRootId, setVersionCompareRootId] = useState<string | null>(null);
    const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
    const projectLoaded = loadedProjectId === projectId;
    const [nodeSettingsPopoverOpen, setNodeSettingsPopoverOpen] = useState(false);
    const [dialogNodeId, setDialogNodeId] = useState<string | null>(null);
    const [infoNodeId, setInfoNodeId] = useState<string | null>(null);
    const [pluginManagerOpen, setPluginManagerOpen] = useState(false);
    const [cropNodeId, setCropNodeId] = useState<string | null>(null);
    const [maskEditNodeId, setMaskEditNodeId] = useState<string | null>(null);
    const [splitNodeId, setSplitNodeId] = useState<string | null>(null);
    const [upscaleNodeId, setUpscaleNodeId] = useState<string | null>(null);
    const [superResolveNodeId, setSuperResolveNodeId] = useState<string | null>(null);
    const [angleNodeId, setAngleNodeId] = useState<string | null>(null);
    const [presetNodeId, setPresetNodeId] = useState<string | null>(null);
    // Agent 权限：默认 automatic（改画布直接执行，花钱和删除先问）。
    // 存进 store 并落 localStorage，否则每次进画布都要重选一遍，用户会烦到直接选 full 图省事。
    // 用 store 而不是本地 state：输入框右下角的三档菜单（PermissionModeMenu）要改同一个值。
    const agentPermission = useAgentStore((state) => state.permission);
    const [pendingAgentPlan, setPendingAgentPlan] = useState<{ plan: AgentPlanVerdict; proceed: () => void } | null>(null);
    const [previewNodeId, setPreviewNodeId] = useState<string | null>(null);
    const [hoverPreviewNodeId, setHoverPreviewNodeId] = useState<string | null>(null);
    const [previewImageId, setPreviewImageId] = useState<string | null>(null);
    const [titleEditing, setTitleEditing] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false });
    const [expandedBatchNodeIds, setExpandedBatchNodeIds] = useState<Set<string>>(new Set());
    const [isNodeDragging, setIsNodeDragging] = useState(false);
    const [dragPreview, setDragPreview] = useState<{ initialPositions: ReadonlyMap<string, Position>; offset: Position } | null>(null);
    const [snapToGrid, setSnapToGrid] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("canvas:snap-to-grid") === "1");
    const [dragGuides, setDragGuides] = useState<DragGuides>({});
    const dragSnapRef = useRef<ReturnType<typeof createDragSnap> | null>(null);
    const [isNodeResizing, setIsNodeResizing] = useState(false);
    const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null);
    const [referencePickerNodeId, setReferencePickerNodeId] = useState<string | null>(null);
    const [referencePromptUpdate, setReferencePromptUpdate] = useState<{ nodeId: string; connectionId: string } | null>(null);

    const nodesRef = useRef(nodes);
    const connectionsRef = useRef(connections);
    const selectedNodeIdsRef = useRef(selectedNodeIds);
    const viewportRef = useRef(viewport);
    const focusAnimRef = useRef<number | null>(null);
    const generateNodeRef = useRef<((nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => Promise<void>) | null>(null);
    const connectingParamsRef = useRef(connectingParams);
    const connectionTargetNodeIdRef = useRef(connectionTargetNodeId);
    const selectionBoxRef = useRef(selectionBox);
    const pendingConnectionCreateRef = useRef(pendingConnectionCreate);
    const connectionStartPoint = useRef<{ x: number; y: number } | null>(null);
    const connectionPointerId = useRef<number | null>(null);
    const saveBarrier = useProjectSaveBarrier(projectId, projectLoaded, { nodes, connections, chatSessions, activeChatId, backgroundMode, showImageInfo, viewport }, viewportSaveTimerRef);
    const generationRequestsRef = useRef(new Map<string, CanvasGenerationRequest>());
    /** 用户主动停止的节点：流的 settle 可能晚于 abort，后续写入得知道「这是停止」不是完成。 */
    const stoppedNodeIdsRef = useRef(new Set<string>());
    useEffect(() => () => {
        generationRequestsRef.current.forEach(({ controller }) => controller.abort());
        generationRequestsRef.current.clear();
    }, [projectId]);
    const chainRunRef = useRef<AbortController | null>(null);
    useEffect(() => () => chainRunRef.current?.abort(), [projectId]);
    const videoPollIdsRef = useRef(new Set<string>());

    const createHistoryEntry = useCallback(
        (): CanvasHistoryEntry => ({
            nodes: nodesRef.current, connections: connectionsRef.current,
            chatSessions, activeChatId, backgroundMode, showImageInfo,
            timeline: currentProject?.timeline,
        }),
        [activeChatId, backgroundMode, chatSessions, showImageInfo, currentProject?.timeline],
    );

    const cleanupCanvasFiles = useCallback(
        (extra?: unknown) => {
            cleanupAssetImages({ extra, history: historyRef.current, lastHistory: lastHistoryRef.current });
        },
        [cleanupAssetImages],
    );

    const startGenerationRequest = useCallback((targetNodeId: string, originNodeId: string, runningId = originNodeId, controller = new AbortController()) => {
        const previous = generationRequestsRef.current.get(targetNodeId);
        if (previous?.controller !== controller) previous?.controller.abort();
        generationRequestsRef.current.set(targetNodeId, { targetNodeId, originNodeId, runningNodeId: runningId, controller });
        return controller;
    }, []);

    const finishGenerationRequest = useCallback((targetNodeId: string, controller: AbortController) => {
        const request = generationRequestsRef.current.get(targetNodeId);
        if (request?.controller === controller) generationRequestsRef.current.delete(targetNodeId);
    }, []);

    const completeComfyImageNode = useCallback(async (nodeId: string, config: AiConfig, taskId: string, signal: AbortSignal) => {
        const outputs = await waitForComfyImageTask(config, taskId, signal);
        const images: CanvasNodeImage[] = [];
        for (const output of outputs) {
            const image = await uploadImage(output.blob, { signal });
            images.push({ id: nanoid(), outputNodeId: output.nodeId, status: NODE_STATUS_SUCCESS, content: image.url, storageKey: image.storageKey, naturalWidth: image.width, naturalHeight: image.height, bytes: image.bytes, mimeType: image.mimeType });
        }
        signal.throwIfAborted();
        const [first] = images;
        const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
        const nextSize = fitNodeSize(first.naturalWidth, first.naturalHeight, spec.width, spec.height);
        setNodes((prev) => prev.map((node) => {
            if (node.id !== nodeId || node.metadata?.imageTaskId !== taskId) return node;
            return {
                ...node,
                ...nextSize,
                position: { x: node.position.x + (node.width - nextSize.width) / 2, y: node.position.y + (node.height - nextSize.height) / 2 },
                metadata: {
                    ...node.metadata, imageTaskId: undefined, retryBlocked: undefined, errorDetails: undefined,
                    status: NODE_STATUS_SUCCESS, content: first.content, storageKey: first.storageKey,
                    naturalWidth: first.naturalWidth, naturalHeight: first.naturalHeight, bytes: first.bytes, mimeType: first.mimeType,
                    count: images.length, images, primaryImageId: first.id,
                },
            };
        }));
    }, []);

    const pollComfyImageNode = useCallback(async (node: CanvasNodeData) => {
        const taskId = node.metadata?.imageTaskId;
        if (!taskId || generationRequestsRef.current.has(node.id)) return;
        const controller = startGenerationRequest(node.id, node.id);
        setRunningNodeId(node.id);
        setNodes((prev) => prev.map((item) => item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : item));
        try {
            await completeComfyImageNode(node.id, buildGenerationConfig(effectiveConfig, node, "image"), taskId, controller.signal);
        } catch (error) {
            if (controller.signal.aborted || isGenerationCanceled(error)) return;
            setNodes((prev) => prev.map((item) => item.id === node.id ? {
                ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR,
                    imageTaskId: error instanceof ComfyImageTaskFailed ? undefined : taskId,
                    errorDetails: error instanceof Error ? error.message : t("canvas.generationHistory.imageTaskPending"),
                },
            } : item));
        } finally {
            finishGenerationRequest(node.id, controller);
            setRunningNodeId((current) => current === node.id ? null : current);
        }
    }, [completeComfyImageNode, effectiveConfig, finishGenerationRequest, startGenerationRequest, t]);

    const completeVideoNodeTask = useCallback(
        async (nodeId: string, config: Parameters<typeof buildGenerationConfig>[0], prompt: string, images: Parameters<typeof createVideoGenerationTask>[2], signal: AbortSignal, extra: CanvasNodeData["metadata"] = {}, videos: ReferenceVideo[] = [], audios: ReferenceAudio[] = []) => {
            const task = await createVideoGenerationTask(config, prompt, images, { signal, videos, audios });
            const { provider } = task;
            if (provider !== "plugin") {
                setNodes((prev) => prev.map((item) => (item.id === nodeId ? { ...item, metadata: { ...item.metadata, videoTaskId: task.id, videoTaskProvider: provider, model: config.model, workflowValues: config.workflowValues } } : item)));
            }
            const video = await storeGeneratedVideo(await waitForVideoGenerationTask(config, task, { signal }));
            setNodes((prev) => prev.map((item) => (item.id === nodeId ? applyGeneratedVideo(item, video, { prompt, model: config.model, workflowValues: config.workflowValues, ...extra }) : item)));
        },
        [],
    );

    const pollVideoNodeTask = useCallback(
        async (node: CanvasNodeData, silent = false) => {
            const taskId = node.metadata?.videoTaskId;
            if (!taskId || (!isBrokenVideoContent(node.metadata) && node.metadata?.content) || generationRequestsRef.current.has(node.id) || videoPollIdsRef.current.has(node.id)) return;
            videoPollIdsRef.current.add(node.id);
            let controller: AbortController | undefined;
            try {
                const generationConfig = buildGenerationConfig(effectiveConfig, node, "video");
                if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                    if (silent) {
                        setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: t("workbench.configFirst") } } : item)));
                        return;
                    }
                    openConfigDialog(true);
                    return;
                }
                setRunningNodeId(node.id);
                setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_LOADING, errorDetails: undefined } } : item)));
                controller = startGenerationRequest(node.id, node.id, node.id);
                const video = await storeGeneratedVideo(await waitForVideoGenerationTask(generationConfig, { id: taskId, provider: node.metadata?.videoTaskProvider ?? "openai", model: generationConfig.model }, { signal: controller.signal }));
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === node.id
                            ? applyGeneratedVideo(item, video, {
                                  prompt: item.metadata?.prompt,
                                  model: generationConfig.model,
                                  size: generationConfig.size,
                                  seconds: generationConfig.videoSeconds,
                                  vquality: generationConfig.vquality,
                                  generateAudio: generationConfig.videoGenerateAudio,
                                  watermark: generationConfig.videoWatermark,
                                  videoMode: generationConfig.videoMode,
                              })
                            : item,
                    ),
                );
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                message.error(errorDetails);
                setNodes((prev) =>
                    prev.map((item) =>
                        item.id === node.id
                            ? {
                                  ...item,
                                  metadata: {
                                      ...item.metadata,
                                      status: NODE_STATUS_ERROR,
                                      errorDetails,
                                      retryBlocked: retryBlockedByError(error) || undefined,
                                      ...(isVideoTaskFailed(error) ? { videoTaskId: undefined } : {}),
                                  },
                              }
                            : item,
                    ),
                );
            } finally {
                videoPollIdsRef.current.delete(node.id);
                if (controller) {
                    finishGenerationRequest(node.id, controller);
                    setRunningNodeId((current) => (current === node.id ? null : current));
                }
            }
        },
        [effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, startGenerationRequest, t],
    );

    const stopGenerationByRunningId = useCallback((runningId: string) => {
        const affectedNodeIds = new Set<string>();
        generationRequestsRef.current.forEach((request) => {
            if (request.runningNodeId !== runningId) return;
            request.controller.abort();
            generationRequestsRef.current.delete(request.targetNodeId);
            affectedNodeIds.add(request.targetNodeId);
            affectedNodeIds.add(request.originNodeId);
        });
        setRunningNodeId((current) => (current === runningId ? null : current));
        if (!affectedNodeIds.size) return;
        const partialText = t("canvas.projectPage.stopKeptPartial"); // 停止打断的是等待不是内容：留下的半截标「已停止」，别看着像完整结果
        affectedNodeIds.forEach((id) => stoppedNodeIdsRef.current.add(id));
        window.setTimeout(() => affectedNodeIds.forEach((id) => stoppedNodeIdsRef.current.delete(id)), 15_000); // 那趟流不负责收口，结果由这里落定；这只是兜底清理
        setNodes((prev) =>
            prev.map((node) => {
                if (!affectedNodeIds.has(node.id) || node.metadata?.status !== NODE_STATUS_LOADING) return node;
                const texts = node.metadata.texts?.map((text) => (text.status === NODE_STATUS_LOADING ? { ...text, status: NODE_STATUS_ERROR, errorDetails: text.content.trim() ? partialText : t("common.requestCanceled") } : text));
                const kept = Boolean(texts?.some((text) => text.content.trim())) || Boolean(node.metadata.content?.trim());
                return { ...node, metadata: { ...node.metadata, status: kept ? NODE_STATUS_SUCCESS : NODE_STATUS_IDLE, errorDetails: kept ? partialText : undefined, images: node.metadata.images?.map((image) => image.status === NODE_STATUS_LOADING ? { ...image, status: NODE_STATUS_ERROR, errorDetails: t("common.requestCanceled") } : image), texts } };
            }),
        );
    }, [t]);

    const confirmStopGeneration = useCallback(
        (nodeId: string) => {
            modal.confirm({
                title: t("canvas.projectPage.stopTitle"),
                content: t("canvas.projectPage.stopDescription"),
                okText: t("canvas.projectPage.stop"),
                cancelText: t("canvas.projectPage.continue"),
                okButtonProps: { danger: true },
                onOk: () => stopGenerationByRunningId(nodeId),
            });
        },
        [modal, stopGenerationByRunningId, t],
    );

    useEffect(() => {
        if (!hydrated) return;
        setLoadedProjectId(null);
        let canceled = false;
        const project = openProject(projectId);
        if (!project) {
            navigate("/canvas", { replace: true });
            return;
        }

        const restore = async () => {
            const restoredNodes = await hydrateCanvasImages(resetInterruptedGeneration(project.nodes));
            const restoredSessions = await hydrateAssistantImages(project.chatSessions || []);
            if (canceled) return;
            setNodes(restoredNodes);
            setConnections(project.connections);
            setChatSessions(restoredSessions);
            setActiveChatId(project.activeChatId || null);
            setBackgroundMode(project.backgroundMode);
            setShowImageInfo(project.showImageInfo || false);
            setViewport(project.viewport);
            historyRef.current = { past: [], future: [] };
            if (historyCommitTimerRef.current) {
                clearTimeout(historyCommitTimerRef.current);
                historyCommitTimerRef.current = null;
            }
            lastHistoryRef.current = {
                nodes: restoredNodes,
                connections: project.connections,
                chatSessions: restoredSessions, activeChatId: project.activeChatId || null,
                backgroundMode: project.backgroundMode, showImageInfo: project.showImageInfo || false,
                timeline: project.timeline,
            };
            setHistoryState({ canUndo: false, canRedo: false });
            setLoadedProjectId(projectId);
        };
        void restore().catch((error: unknown) => { if (!canceled) message.error(error instanceof Error ? error.message : t("storage.failed")); });
        return () => { canceled = true; };
    }, [hydrated, navigate, openProject, projectId]);

    useEffect(() => {
        if (!projectLoaded) return;
        nodesRef.current.filter(hasResumableVideoTask).forEach((node) => void pollVideoNodeTask(node, true));
        nodesRef.current.filter(hasResumableImageTask).forEach((node) => void pollComfyImageNode(node));
        // Resume once after the current canvas is restored, not on later config identity changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectLoaded]);

    useEffect(() => {
        if (!projectLoaded) return;
        const hasPrompt = typeof homeAgentPrompt === "string" && Boolean(homeAgentPrompt.trim());
        const validType = typeof homeInitialNodeType === "string" && Object.values(CanvasNodeType).includes(homeInitialNodeType as CanvasNodeType) ? (homeInitialNodeType as CanvasNodeType) : undefined;
        if (!hasPrompt && !validType && !homeInitialImages?.length) return;
        const { nodes: handoffNodes, focusNodeId } = buildHomeHandoffNodes({ initialNodeType: validType, initialPrompt: typeof homeInitialPrompt === "string" ? homeInitialPrompt : undefined, images: homeInitialImages });
        if (handoffNodes.length) { setNodes((prev) => (prev.length ? [...prev, ...handoffNodes] : handoffNodes)); if (focusNodeId) { setSelectedNodeIds(new Set([focusNodeId])); if (validType) setDialogNodeId(focusNodeId); } }
        if (hasPrompt) { const refs = handoffNodes.length ? buildAgentReferencesFromNodes(handoffNodes, [], "").canvasReferences : []; useAgentStore.getState().setAgentState({ prompt: "", canvasReferences: refs, activeTab: "chat", pendingAutoRun: { prompt: (homeAgentPrompt as string).trim(), model: typeof homeAgentModel === "string" ? homeAgentModel.trim() || undefined : undefined, ts: Date.now() } }); openAgentPanel(); }
        navigate({ pathname, search, hash }, { replace: true, state: null });
    }, [hash, homeAgentPrompt, homeInitialImages, homeInitialNodeType, homeInitialPrompt, navigate, openAgentPanel, pathname, projectLoaded, search]);

    useEffect(() => {
        if (!projectLoaded || !["new", "recent", "choose"].includes(searchParams.get("mode") || "")) return;
        if (!searchParams.has("agentUrl") && !localAgentEnabled && !fragmentBootstrap) openAgentPanel();
    }, [fragmentBootstrap, localAgentEnabled, openAgentPanel, projectLoaded, searchParams]);

    useEffect(() => {
        if (!projectLoaded || applyingHistoryRef.current) return;
        const next = createHistoryEntry();
        const previous = lastHistoryRef.current;
        if (
            previous?.nodes === next.nodes &&
            previous.connections === next.connections &&
            previous.chatSessions === next.chatSessions &&
            previous.activeChatId === next.activeChatId &&
            previous.backgroundMode === next.backgroundMode &&
            previous.showImageInfo === next.showImageInfo &&
            previous.timeline === next.timeline
        )
            return;

        if (historyCommitTimerRef.current) clearTimeout(historyCommitTimerRef.current);
        historyCommitTimerRef.current = setTimeout(() => {
            const current = createHistoryEntry();
            const last = lastHistoryRef.current;
            if (!last) return;
            historyRef.current.past = [...historyRef.current.past.slice(-49), last];
            historyRef.current.future = [];
            setHistoryState({ canUndo: true, canRedo: false });
            lastHistoryRef.current = current;
            historyCommitTimerRef.current = null;
        }, 180);

        return () => {
            if (historyCommitTimerRef.current) {
                clearTimeout(historyCommitTimerRef.current);
                historyCommitTimerRef.current = null;
            }
        };
    }, [activeChatId, backgroundMode, chatSessions, connections, createHistoryEntry, nodes, projectLoaded, showImageInfo, currentProject?.timeline]);

    useEffect(() => {
        if (!projectLoaded) return;
        updateProject(projectId, { nodes, connections, chatSessions, activeChatId, backgroundMode, showImageInfo });
    }, [activeChatId, backgroundMode, chatSessions, connections, nodes, projectId, projectLoaded, showImageInfo, updateProject]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        viewportSaveTimerRef.current = null;
        const stored = useCanvasStore.getState().openProject(projectId)?.viewport;
        if (!viewportChanged(stored, viewport)) {
            if (useCanvasStore.getState().editorDirty) useCanvasStore.setState({ editorDirty: false });
            return;
        }
        useCanvasStore.setState({ editorDirty: true });
        viewportSaveTimerRef.current = setTimeout(() => {
            updateProject(projectId, { viewport: viewportRef.current });
            useCanvasStore.setState({ editorDirty: false });
            viewportSaveTimerRef.current = null;
        }, 500);
        return () => {
            if (viewportSaveTimerRef.current) { clearTimeout(viewportSaveTimerRef.current); viewportSaveTimerRef.current = null; }
        };
    }, [projectId, projectLoaded, updateProject, viewport]);

    useLayoutEffect(() => {
        nodesRef.current = nodes;
        connectionsRef.current = connections;
        selectedNodeIdsRef.current = selectedNodeIds;
        viewportRef.current = viewport;
        connectingParamsRef.current = connectingParams;
        connectionTargetNodeIdRef.current = connectionTargetNodeId;
        pendingConnectionCreateRef.current = pendingConnectionCreate;
    }, [nodes, connections, selectedNodeIds, viewport, connectingParams, connectionTargetNodeId, pendingConnectionCreate]);

    useLayoutEffect(() => {
        selectionBoxRef.current = selectionBox;
    }, [selectionBox]);

    useEffect(() => {
        if (!projectLoaded) return;
        const el = containerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            setSize({ width: rect.width, height: rect.height });
        };

        updateSize();
        const resizeObserver = new ResizeObserver(updateSize);
        resizeObserver.observe(el);
        return () => resizeObserver.disconnect();
    }, [projectLoaded]);

    const {
        screenToCanvas,
        getCanvasCenter,
        resetViewport,
        fitCanvasViewport,
        focusNode,
        focusNodeRef,
        focusSelectedNode,
        setZoomScale,
    } = useCanvasViewport({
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
    });

    const setConnecting = useCallback((next: ConnectionHandle | null) => {
        connectionStartPoint.current = null;
        if (!next) connectionPointerId.current = null;
        connectingParamsRef.current = next;
        setConnectingParams(next);
        if (!next) {
            connectionTargetNodeIdRef.current = null; setConnectionTargetNodeId(null);
            reconnectingConnectionIdRef.current = null; setReconnectingConnectionId(null);
        }
    }, []);

    const [recentConnection, setRecentConnection] = useState<{ nodeId: string; side: "left" | "right" } | null>(null);
    const recentConnectionTimerRef = useRef<number | null>(null);

    useEffect(() => () => {
        if (recentConnectionTimerRef.current !== null) window.clearTimeout(recentConnectionTimerRef.current);
    }, []);

    const triggerConnectionFeedback = useCallback((nodeId: string, side: "left" | "right") => {
        if (recentConnectionTimerRef.current !== null) window.clearTimeout(recentConnectionTimerRef.current);
        setRecentConnection({ nodeId, side });
        recentConnectionTimerRef.current = window.setTimeout(() => {
            recentConnectionTimerRef.current = null;
            setRecentConnection(null);
        }, 420);
    }, []);

    const connectNodes = useCallback(
        (current: ConnectionHandle, targetNodeId: string) => {
            if (current.nodeId === targetNodeId) return;

            const connection = normalizeConnection(current, targetNodeId, nodesRef.current);
            if (!connection) return warnConnectionRejected(targetNodeId, nodesRef.current, message.warning);
            const { fromNodeId, toNodeId } = connection;
            const reconnectingId = reconnectingConnectionIdRef.current;
            const targetSide: "left" | "right" = current.handleType === "target" ? "right" : "left";
            if (reconnectingId) {
                setConnections((prev) => reconnectCanvasConnection(prev, reconnectingId, fromNodeId, toNodeId));
                triggerConnectionFeedback(targetNodeId, targetSide);
            } else if (!connectionsRef.current.some((conn) => conn.fromNodeId === fromNodeId && conn.toNodeId === toNodeId)) {
                const newConnectionId = `conn-${Date.now()}`;
                setConnections((prev) => [...prev, { id: newConnectionId, fromNodeId, toNodeId }]);
                triggerConnectionFeedback(targetNodeId, targetSide);
            }
            setContextMenu(null);
        },
        [message, t, triggerConnectionFeedback],
    );

    const createDraftNode = useCallback((type: CanvasNodeTypeId, position: Position) => {
        const node = createCanvasNode(type, position);
        if (!isBuiltinType(type) || type === CanvasNodeType.Group) return node;
        const titles = new Set(nodesRef.current.filter((item) => item.type === type).map((item) => item.title));
        let index = 1;
        while (titles.has(`${node.title} ${index}`)) index++;
        node.title = `${node.title} ${index}`;
        if (type === CanvasNodeType.Text || type === CanvasNodeType.Audio) {
            return { ...node, height: node.width, position: { ...node.position, y: position.y - node.width / 2 } };
        }
        const config = buildGenerationConfig(effectiveConfig, node, type === CanvasNodeType.Image ? "image" : "video");
        return applyNodeConfigPatch(node, { size: config.size });
    }, [effectiveConfig]);

    const createConnectedNode = useCallback(
        (type: CanvasNodeType.Image | CanvasNodeType.Text | CanvasNodeType.Video | CanvasNodeType.Audio, pending: PendingConnectionCreate) => {
            const newNode = createDraftNode(type, pending.position);
            const anchor = nodesRef.current.find((node) => node.id === pending.connection.nodeId);
            if (pending.quickAdd && anchor) {
                newNode.position = {
                    x: pending.connection.handleType === "source" ? anchor.position.x + anchor.width + 64 : anchor.position.x - newNode.width - 64,
                    y: anchor.position.y + (anchor.height - newNode.height) / 2,
                };
            }
            const connection = normalizeConnection(pending.connection, newNode.id, [...nodesRef.current, newNode]);
            if (!connection) return;
            setNodes((prev) => [...prev, newNode]);
            setConnections((prev) => [...prev, { id: nanoid(), ...connection }]);
            setSelectedNodeIds(new Set([newNode.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(type === CanvasNodeType.Image || type === CanvasNodeType.Video ? newNode.id : null);
            setPendingConnectionCreate(null);
            setConnecting(null);
            containerRef.current?.focus({ preventScroll: true });
        },
        [createDraftNode, setConnecting],
    );

    const cancelPendingConnectionCreate = useCallback(() => {
        setPendingConnectionCreate(null);
        setConnecting(null);
        containerRef.current?.focus({ preventScroll: true });
    }, [setConnecting]);

    const getConnectionDropTarget = useCallback(
        (clientX: number, clientY: number, current: ConnectionHandle): ConnectionDropTarget => {
            const world = screenToCanvas(clientX, clientY);
            const scale = Math.max(viewportRef.current.k, 0.05);
            const edgePad = 16 / scale;
            const radiusSquared = ((CONNECTION_HANDLE_HIT_RADIUS + 14) / scale) ** 2;
            const nodes = nodesRef.current;
            const selected = selectedNodeIdsRef.current;
            const existingTargets = new Set(
                connectionsRef.current
                    .filter((edge) => current.handleType === "source" ? edge.fromNodeId === current.nodeId : edge.toNodeId === current.nodeId)
                    .map((edge) => current.handleType === "source" ? edge.toNodeId : edge.fromNodeId),
            );
            let isNearNode = false;
            let body: CanvasNodeData | undefined;
            let bestNodeId: string | null = null;
            let bestDistance = Number.POSITIVE_INFINITY;

            for (let index = nodes.length - 1; index >= 0; index--) {
                const node = nodes[index];
                const group = node.type === CanvasNodeType.Group;
                const { x, y } = node.position;
                const hitsInside = !group && world.x >= x - edgePad && world.x <= x + node.width + edgePad && world.y >= y - edgePad && world.y <= y + node.height + edgePad;
                if (hitsInside && (!body || (selected.has(node.id) && !selected.has(body.id)))) body = node;

                // Groups have an output handle but no input handle.
                if (current.handleType === "source" ? group : getNodeDefinition(node.type)?.hasSourceHandle === false) continue;
                const anchor = getConnectionTargetAnchor(node, current);
                const distance = (world.x - anchor.x) ** 2 + (world.y - anchor.y) ** 2;
                if (distance > radiusSquared) continue;
                isNearNode = true;
                if (distance >= bestDistance || node.id === current.nodeId || existingTargets.has(node.id)) continue;
                bestNodeId = node.id;
                bestDistance = distance;
            }

            if (body) {
                const hasOutput = current.handleType !== "target" || getNodeDefinition(body.type)?.hasSourceHandle !== false;
                const canConnect = hasOutput && !existingTargets.has(body.id) && normalizeConnection(current, body.id, nodes);
                return { nodeId: canConnect ? body.id : null, isNearNode: true };
            }
            return { nodeId: bestNodeId, isNearNode };
        },
        [screenToCanvas],
    );

    const viewBounds = useMemo(() => {
        const padding = 280;
        const rect = containerRef.current?.getBoundingClientRect();
        const width = rect?.width || size.width;
        const height = rect?.height || size.height;
        const left = -viewport.x / viewport.k - padding;
        const top = -viewport.y / viewport.k - padding;
        return { left, top, right: left + width / viewport.k + padding * 2, bottom: top + height / viewport.k + padding * 2 };
        // `nodes` keeps the container rect re-read on node changes, matching the previous behaviour when the container resizes without a size update.
    }, [nodes, size.height, size.width, viewport.k, viewport.x, viewport.y]);

    const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
    const displayNodes = useMemo(() => dragPreview ? moveDraggedNodes(nodes, dragPreview.initialPositions, dragPreview.offset) : nodes, [dragPreview, nodes]);
    const displayNodeById = useMemo(() => displayNodes === nodes ? nodeById : new Map(displayNodes.map((node) => [node.id, node])), [displayNodes, nodeById, nodes]);
    const visibleNodes = useMemo(
        () => displayNodes.filter((node) => node.position.x + node.width > viewBounds.left && node.position.x < viewBounds.right && node.position.y + node.height > viewBounds.top && node.position.y < viewBounds.bottom),
        [displayNodes, viewBounds],
    );
    const versionCompareVersions = useMemo(() => (versionCompareRootId ? listMediaVersions(nodes, versionCompareRootId) : []), [nodes, versionCompareRootId]);

    // Connections are culled like nodes; a cubic curve stays inside its control-point hull, so endpoint bounds widened by the curvature is a safe test.
    const visibleConnections = useMemo(
        () =>
            connections.flatMap((connection) => {
                const from = displayNodeById.get(connection.fromNodeId);
                const to = displayNodeById.get(connection.toNodeId);
                if (!from || !to) return [];
                const startX = from.position.x + from.width;
                const startY = from.position.y + from.height / 2;
                const endX = to.position.x;
                const endY = to.position.y + to.height / 2;
                const curvature = Math.max(Math.abs(endX - startX) * 0.5, 50);
                const inView =
                    Math.max(startX + curvature, endX) > viewBounds.left && Math.min(startX, endX - curvature) < viewBounds.right && Math.max(startY, endY) > viewBounds.top && Math.min(startY, endY) < viewBounds.bottom;
                return inView ? [{ connection, from, to }] : [];
            }),
        [connections, displayNodeById, viewBounds],
    );
    // 对齐 BeefTV：节点悬浮栏仅在单选节点时显示，悬停不再误弹出。
    const singleSelectedNodeId = selectedNodeIds.size === 1 ? Array.from(selectedNodeIds)[0] : null;
    const toolbarCandidateId = singleSelectedNodeId;
    const toolbarNode = toolbarCandidateId ? displayNodeById.get(toolbarCandidateId) ?? null : null;
    const activeDialogNode = dialogNodeId ? nodeById.get(dialogNodeId) ?? null : null;
    const activeDialogIsMediaResult = Boolean(activeDialogNode?.metadata?.content || activeDialogNode?.metadata?.storageKey);
    const isMediaGeneratingToolbarNode = Boolean(
        toolbarNode
        && (toolbarNode.type === CanvasNodeType.Image || toolbarNode.type === CanvasNodeType.Video)
        && toolbarNode.metadata?.status === NODE_STATUS_LOADING,
    );
    const toolbarNodeHasContent = Boolean(
        toolbarNode?.metadata?.content?.trim()
        || toolbarNode?.metadata?.storageKey
        || toolbarNode?.metadata?.texts?.some((text) => text.content.trim()),
    );
    const isEmptyContentToolbarNode = Boolean(
        toolbarNode
        && (toolbarNode.type === CanvasNodeType.Image || toolbarNode.type === CanvasNodeType.Video || toolbarNode.type === CanvasNodeType.Audio || toolbarNode.type === CanvasNodeType.Text)
        && !toolbarNodeHasContent,
    );
    const infoNode = infoNodeId ? nodeById.get(infoNodeId) || null : null;
    const cropNode = cropNodeId ? nodeById.get(cropNodeId) || null : null;
    const maskEditNode = maskEditNodeId ? nodeById.get(maskEditNodeId) || null : null;
    const splitNode = splitNodeId ? nodeById.get(splitNodeId) || null : null;
    const upscaleNode = upscaleNodeId ? nodeById.get(upscaleNodeId) || null : null;
    const superResolveNode = superResolveNodeId ? nodeById.get(superResolveNodeId) || null : null;
    const superResolveConfig = superResolveNode ? { ...buildGenerationConfig(effectiveConfig, superResolveNode, "image"), count: "1" } : null;
    const superResolveCost = superResolveConfig ? estimateGenerationCost({ pricing: findChannelModelPricing(superResolveConfig, superResolveConfig.model), kind: "image", outputCount: 1, modelId: superResolveConfig.model }) : null;
    const angleNode = angleNodeId ? nodeById.get(angleNodeId) || null : null;
    const presetNode = presetNodeId ? nodeById.get(presetNodeId) || null : null;
    const contextMenuNode = contextMenu?.type === "node" ? nodeById.get(contextMenu.nodeId) || null : null;
    const previewNode = previewNodeId ? nodeById.get(previewNodeId) || null : null;
    const previewContent = previewImageId ? previewNode?.metadata?.images?.find((image) => image.id === previewImageId)?.content : previewNode?.metadata?.content;
    const hasMultipleSelectedNodes = selectedNodeIds.size > 1;
    const selectedNodes = useMemo(() => nodes.filter((node) => selectedNodeIds.has(node.id)), [nodes, selectedNodeIds]);
    const selectedStoryboardReferences = useMemo(() => selectedNodes.filter((node) => node.type === CanvasNodeType.Image && node.metadata?.status === NODE_STATUS_SUCCESS && node.metadata.content), [selectedNodes]);
    const storyboardInitialScript = useMemo(() => selectedNodes.filter((node) => node.type === CanvasNodeType.Text).map((node) => node.metadata?.content || node.metadata?.prompt || "").filter(Boolean).join("\n"), [selectedNodes]);
    const canGroupSelection = canGroupSelectedNodes(selectedNodeIds, nodes);
    const canUngroupSelection = canUngroupSelectedNodes(selectedNodeIds, nodes);
    const activeNodeId = hasMultipleSelectedNodes ? null : singleSelectedNodeId;
    const groupChildCountById = useMemo(() => {
        const map = new Map<string, number>();
        nodes.forEach((node) => {
            const groupId = node.metadata?.groupId;
            if (groupId) map.set(groupId, (map.get(groupId) || 0) + 1);
        });
        return map;
    }, [nodes]);
    const relatedHighlight = useMemo(() => {
        const nodeIds = new Set<string>();
        const connectionIds = new Set<string>();

        if (!activeNodeId) return { nodeIds, connectionIds };

        const addNode = (nodeId: string) => {
            nodeIds.add(nodeId);
            if (nodeById.get(nodeId)?.type === CanvasNodeType.Group) nodes.forEach((node) => node.metadata?.groupId === nodeId && nodeIds.add(node.id));
        };
        addNode(activeNodeId);
        connections.forEach((connection) => {
            if (connection.fromNodeId !== activeNodeId && connection.toNodeId !== activeNodeId) return;
            connectionIds.add(connection.id);
            addNode(connection.fromNodeId);
            addNode(connection.toNodeId);
        });

        return { nodeIds, connectionIds };
    }, [activeNodeId, connections, nodeById, nodes]);

    const mentionReferencesByNodeId = useMemo(() => {
        const map = new Map<string, ReturnType<typeof buildNodeMentionReferences>>();
        nodes.forEach((node) => map.set(node.id, buildNodeMentionReferences(node, nodes, connections)));
        return map;
    }, [connections, nodes]);
    const connectedNodesByNodeId = useMemo(() => {
        const map = new Map<string, CanvasNodeData[]>();
        connections.forEach((connection) => {
            const source = nodeById.get(connection.fromNodeId);
            if (!source) return;
            const connected = map.get(connection.toNodeId);
            if (connected) connected.push(source);
            else map.set(connection.toNodeId, [source]);
        });
        return map;
    }, [connections, nodeById]);
    const referenceConnectedNodeIds = useMemo(() => new Set([referencePickerNodeId, ...(referencePickerNodeId ? connectedNodesByNodeId.get(referencePickerNodeId)?.flatMap((node) => node.type === CanvasNodeType.Group ? [node.id, ...getGroupResourceNodes(node.id, nodes).map((child) => child.id)] : [node.id]) || [] : [])].filter((id): id is string => Boolean(id))), [connectedNodesByNodeId, nodes, referencePickerNodeId]);
    const { applyAgentOps } = useAgentBridge({
        projectId,
        title: currentProject?.title,
        nodes,
        connections,
        selectedNodeIds,
        viewport,
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        viewportRef,
        generateNodeRef,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setViewport,
        setContextMenu,
        agentPermission,
        onAgentPlanPending: (plan, proceed) => setPendingAgentPlan({ plan, proceed }),
    });

    const { pluginHost, renderPluginPanel, buildNodeToolbarItems } = usePluginHost({
        effectiveConfig,
        isAiConfigReady,
        openConfigDialog,
        theme,
        nodesRef,
        connectionsRef,
        viewportRef,
        setNodes,
        setDialogNodeId,
        applyAgentOps,
    });
    const createNode = useCallback(
        (type: CanvasNodeTypeId, position?: Position) => {
            const targetPosition = position || getCanvasCenter();
            const newNode = createDraftNode(type, targetPosition);

            setNodes((prev) => [...prev, newNode]);
            setSelectedNodeIds(new Set([newNode.id]));
            setSelectedConnectionId(null);
            const definition = getNodeDefinition(type);
            // Display-only plugin nodes with hidePanel do not open a panel; custom Panels require autoOpenPanel on creation.
            // Plugin nodes declaring useBuiltinPanel open the built-in generation panel on creation, like image nodes.
            // Built-in image and video nodes retain their existing open-on-create behavior.
            const wantsPanel = definition?.hidePanel
                ? false
                : definition?.Panel
                  ? Boolean(definition.autoOpenPanel)
                  : definition?.useBuiltinPanel
                    ? true
                    : isBuiltinType(type) && type !== CanvasNodeType.Text && type !== CanvasNodeType.Audio && type !== CanvasNodeType.Group;
            setDialogNodeId(wantsPanel ? newNode.id : null);
            focusNodeElement(newNode.id); // 新节点已选中，焦点也跟过去，键盘用户按 Tab 就能进面板，不用先猜焦点在哪
        },
        [createDraftNode, getCanvasCenter],
    );

    const deleteNodes = useCallback(
        (ids: Set<string>) => {
            if (!ids.size) return;
            const allIds = new Set(ids);
            setNodes((prev) => {
                const next = prev.filter((node) => !allIds.has(node.id));
                return next.map((node) => {
                    const groupId = node.metadata?.groupId;
                    if (groupId && allIds.has(groupId)) return { ...node, metadata: { ...node.metadata, groupId: undefined } };
                    return node;
                });
            });
            setConnections((prev) => prev.filter((conn) => !allIds.has(conn.fromNodeId) && !allIds.has(conn.toNodeId)));
            setSelectedNodeIds(new Set());
            setSelectedConnectionId(null);
            setHoveredNodeId((current) => (current && allIds.has(current) ? null : current));
            setDialogNodeId((current) => (current && allIds.has(current) ? null : current));
            setInfoNodeId((current) => (current && allIds.has(current) ? null : current));
            setCropNodeId((current) => (current && allIds.has(current) ? null : current));
            setMaskEditNodeId((current) => (current && allIds.has(current) ? null : current));
            setAngleNodeId((current) => (current && allIds.has(current) ? null : current));
            setPreviewNodeId((current) => (current && allIds.has(current) ? null : current));
            setRunningNodeId((current) => (current && allIds.has(current) ? null : current));
            setReferencePickerNodeId((current) => (current && allIds.has(current) ? null : current));
            setExpandedBatchNodeIds((current) => new Set([...current].filter((nodeId) => !allIds.has(nodeId))));
            setContextMenu((current) => (current?.type === "node" && allIds.has(current.nodeId) ? null : current));
            cleanupCanvasFiles({ projectId, nodes: nodesRef.current.filter((node) => !allIds.has(node.id)), chatSessions });
        },
        [chatSessions, cleanupCanvasFiles, projectId],
    );

    const groupSelection = useCallback(() => {
        const selectedIds = selectedNodeIdsRef.current;
        const members = collectGroupMemberNodes(selectedIds, nodesRef.current);
        if (members.length < 2) return;
        const rect = getGroupWrapRect(members);
        const created = createCanvasNode(CanvasNodeType.Group, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
        const result = applyGroupSelection(selectedIds, nodesRef.current, connectionsRef.current, { ...created, position: { x: rect.x, y: rect.y }, width: rect.width, height: rect.height });
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        setSelectedNodeIds(new Set(result.selectedIds));
        setSelectedConnectionId(null);
        setDialogNodeId(null);
        setContextMenu(null);
    }, []);

    const ungroupSelection = useCallback((ids?: Set<string>) => {
        const result = applyUngroupSelection(ids || selectedNodeIdsRef.current, nodesRef.current, connectionsRef.current);
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        setSelectedNodeIds(new Set(result.selectedIds));
        setSelectedConnectionId(null);
        setDialogNodeId(null);
        setContextMenu(null);
    }, []);

    // 对齐与等距分布：纯计算在 lib/canvas/canvas-align.ts，这里只负责写回。
    // 已经对齐时 alignNodes 返回原数组引用，此时不 setNodes——否则会白白产生一次
    // 全量替换，把「点了一下但什么也没变」也记进 undo 历史。
    const alignSelection = useCallback((axis: AlignAxis) => {
        const next = alignNodes(nodesRef.current, selectedNodeIdsRef.current, axis);
        if (next === nodesRef.current) return;
        setNodes(next);
    }, []);

    const distributeSelection = useCallback((axis: DistributeAxis) => {
        const next = distributeNodes(nodesRef.current, selectedNodeIdsRef.current, axis);
        if (next === nodesRef.current) return;
        setNodes(next);
    }, []);

    const deleteConnection = useCallback((connectionId: string) => {
        setConnections((prev) => prev.filter((conn) => conn.id !== connectionId));
        setSelectedConnectionId((current) => (current === connectionId ? null : current));
        setContextMenu((current) => (current?.type === "connection" && current.connectionId === connectionId ? null : current));
    }, []);

    const updateNodeReferences = useCallback((targetId: string, next: CanvasConnection[], replacement?: { from: string; to: string }) => {
        const nodes = nodesRef.current;
        const target = nodes.find((node) => node.id === targetId);
        if (!target) return;
        const before = buildNodeMentionReferences(target, nodes, connectionsRef.current);
        const after = next.some((edge) => edge.toNodeId === targetId) ? buildNodeMentionReferences(target, nodes, next) : [];
        connectionsRef.current = next;
        setConnections(next);
        setNodes((prev) => prev.map((node) => {
            if (node.id !== targetId || !node.metadata) return node;
            const { prompt, composerContent } = node.metadata;
            return { ...node, metadata: {
                ...node.metadata,
                prompt: prompt === undefined ? undefined : remapReferenceLabels(prompt, before, after, replacement),
                composerContent: composerContent === undefined ? undefined : remapReferenceLabels(composerContent, before, after, replacement),
            } };
        }));
        setReferencePromptUpdate({ nodeId: targetId, connectionId: nanoid() });
    }, []);

    const disconnectNodeReference = useCallback((fromNodeId: string, toNodeId: string) => {
        updateNodeReferences(toNodeId, connectionsRef.current.filter((connection) => connection.fromNodeId !== fromNodeId || connection.toNodeId !== toNodeId));
    }, [updateNodeReferences]);

    const moveNodeReference = useCallback((sourceId: string, targetId: string, delta: -1 | 1) => {
        const next = [...connectionsRef.current];
        const inputs = next.flatMap((edge, index) => edge.toNodeId === targetId ? [index] : []);
        const index = inputs.findIndex((input) => next[input].fromNodeId === sourceId);
        const from = inputs[index];
        const to = inputs[index + delta];
        if (from === undefined || to === undefined) return;
        [next[from], next[to]] = [next[to], next[from]];
        updateNodeReferences(targetId, next);
    }, [updateNodeReferences]);

    const replaceNodeReference = useCallback((from: string, targetId: string, to: string) => {
        if (to === targetId || from === to) return;
        const current = connectionsRef.current;
        const nodes = nodesRef.current;
        const target = nodes.find((node) => node.id === targetId);
        if (!target || buildNodeMentionReferences(target, nodes, current).some((reference) => reference.nodeId === to)) return;
        const candidates = buildCanvasResourceReferences(nodes.filter((node) => node.id === from || node.id === to));
        if (candidates.length !== 2 || candidates[0].kind !== candidates[1].kind) return;
        updateNodeReferences(targetId, current.map((edge) => edge.fromNodeId === from && edge.toNodeId === targetId ? { ...edge, fromNodeId: to } : edge), { from, to });
    }, [updateNodeReferences]);

    const startNodeReferenceSelection = useCallback((nodeId: string) => {
        setReferencePickerNodeId(nodeId);
        setSelectedNodeIds(new Set([nodeId]));
        setSelectedConnectionId(null);
        setDialogNodeId(nodeId);
    }, []);

    const exitNodeReferenceSelection = useCallback(() => {
        if (!referencePickerNodeId) return;
        setSelectedNodeIds(new Set([referencePickerNodeId]));
        setDialogNodeId(referencePickerNodeId);
        setReferencePickerNodeId(null);
        requestAnimationFrame(() => {
            containerRef.current?.parentElement?.querySelector<HTMLElement>(`[data-node-panel="${CSS.escape(referencePickerNodeId)}"] [role="textbox"]`)?.focus({ preventScroll: true });
        });
    }, [referencePickerNodeId]);

    const connectNodeReference = useCallback((fromNodeId: string, targetId: string) => {
        if (fromNodeId === targetId) return;
        const nodes = nodesRef.current;
        const source = nodes.find((node) => node.id === fromNodeId);
        const target = nodes.find((node) => node.id === targetId);
        if (!source || !target || !isCanvasReferenceNode(source, nodes)) return;

        const currentConnections = connectionsRef.current;
        const previousReferences = new Set(buildNodeMentionReferences(target, nodes, currentConnections).map((item) => item.nodeId));
        const sourceIds = source.type === CanvasNodeType.Group ? getGroupResourceNodes(source.id, nodes).map((node) => node.id) : [source.id];
        if (sourceIds.every((id) => previousReferences.has(id))) return;
        const connection = { id: nanoid(), fromNodeId, toNodeId: targetId };
        setConnections((prev) => prev.some((item) => item.fromNodeId === fromNodeId && item.toNodeId === targetId) ? prev : [...prev, connection]);
        if (!isBuiltinType(target.type) || getNodeDefinition(target.type)?.Panel) return;

        const labels = buildNodeMentionReferences(target, nodes, [...currentConnections, connection])
            .filter((item) => !previousReferences.has(item.nodeId))
            .map((item) => item.label);
        if (!labels.length) return;
        setNodes((prev) => prev.map((node) => {
            if (node.id !== targetId) return node;
            const metadata = node.metadata;
            const key = metadata?.composerContent !== undefined || (
                (node.type === CanvasNodeType.Image || node.type === CanvasNodeType.Text) && metadata?.content
            ) ? "composerContent" : "prompt";
            const draft = metadata?.composerContent ?? metadata?.prompt ?? "";
            return { ...node, metadata: { ...metadata, [key]: [draft.trimEnd(), ...labels].filter(Boolean).join(" ") + " " } };
        }));
        setReferencePromptUpdate({ nodeId: targetId, connectionId: connection.id });
    }, []);

    const selectNodeReference = useCallback((fromNodeId: string) => {
        if (!referencePickerNodeId || referenceConnectedNodeIds.has(fromNodeId)) return;
        connectNodeReference(fromNodeId, referencePickerNodeId);
    }, [connectNodeReference, referenceConnectedNodeIds, referencePickerNodeId]);

    useEffect(() => {
        if (!referencePickerNodeId) return;
        const exit = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            exitNodeReferenceSelection();
        };
        window.addEventListener("keydown", exit, true);
        return () => window.removeEventListener("keydown", exit, true);
    }, [exitNodeReferenceSelection, referencePickerNodeId]);

    const deselectCanvas = useCallback(() => {
        cancelPendingConnectionCreate();
        setSelectedNodeIds(new Set());
        setSelectedConnectionId(null);
        setContextMenu(null);
        setSelectionBox(null);
        setHoveredNodeId(null);
        setDialogNodeId(null);
    }, [cancelPendingConnectionCreate]);

    const clearCanvas = useCallback(() => {
        setNodes([]);
        setConnections([]);
        setInfoNodeId(null);
        setCropNodeId(null);
        setMaskEditNodeId(null);
        setAngleNodeId(null);
        setPreviewNodeId(null);
        setRunningNodeId(null);
        deselectCanvas();
        setClearConfirmOpen(false);
        cleanupCanvasFiles({ projectId, nodes: [], chatSessions: [] });
    }, [cleanupCanvasFiles, deselectCanvas, projectId]);

    // 锁定只影响拖动、缩放和键盘微移，不改选中与面板：锁住的节点仍要能改参数、看内容。
    // 右键点在选区内时对整组生效，避免多选后只锁住其中一个。
    const toggleNodeLock = useCallback((nodeId: string) => {
        setNodes((prev) => {
            const target = prev.find((node) => node.id === nodeId);
            if (!target) return prev;
            const selected = selectedNodeIdsRef.current;
            const ids = selected.has(nodeId) ? new Set(selected) : new Set([nodeId]);
            const nextLocked = !target.metadata?.locked;
            return prev.map((node) => (ids.has(node.id) ? { ...node, metadata: { ...node.metadata, locked: nextLocked || undefined } } : node));
        });
    }, []);

    const duplicateNode = useCallback((nodeId: string) => {
        const source = nodesRef.current.find((node) => node.id === nodeId);
        if (!source) return;

        const id = `${source.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const next: CanvasNodeData = {
            ...source,
            id,
            title: `${source.title} Copy`,
            position: { x: source.position.x + 36, y: source.position.y + 36 },
            metadata: clearVersionFields(source.metadata),
        };
        const referenceConnections = connectionsRef.current.filter((connection) => connection.toNodeId === nodeId).map((connection) => ({ ...connection, id: nanoid(), toNodeId: id }));

        setNodes((prev) => [...prev, next]);
        setConnections((prev) => [...prev, ...referenceConnections]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        if (next.type !== CanvasNodeType.Group) setDialogNodeId(id);
    }, []);

    const copySelectedNodes = useCallback(() => {
        const selectedIds = selectedNodeIdsRef.current;
        if (!selectedIds.size) return;

        const copiedNodes = nodesRef.current
            .filter((node) => selectedIds.has(node.id))
            .map((node) => ({
                ...node,
                position: { ...node.position },
                metadata: clearVersionFields(node.metadata),
            }));

        if (!copiedNodes.length) return;

        clipboardRef.current = {
            nodes: copiedNodes,
            connections: connectionsRef.current.filter((connection) => selectedIds.has(connection.toNodeId)).map((connection) => ({ ...connection })),
        };
    }, []);

    const insertSubgraph = useCallback((graph: CanvasSubgraph, pasteClipboard = false, position?: Position) => {
        const { nodes: pastedNodes, connections: pastedConnections } = placeCanvasSubgraph(graph, position ?? getCanvasCenter(), pasteClipboard);
        if (!pastedNodes.length) return false;
        setNodes((prev) => [...prev, ...pastedNodes]);
        setConnections((prev) => [...prev, ...pastedConnections]);
        setSelectedNodeIds(new Set(pastedNodes.map((node) => node.id)));
        setSelectedConnectionId(null);
        setContextMenu(null);
        setDialogNodeId(pasteClipboard && pastedNodes[0].type !== CanvasNodeType.Group ? pastedNodes[0].id : null);
        return true;
    }, [getCanvasCenter]);

    const pasteCopiedNodes = useCallback(() => {
        const graph = clipboardRef.current;
        return graph ? insertSubgraph(graph, true) : false;
    }, [insertSubgraph]);

    const saveWorkflow = async () => {
        const project = useCanvasStore.getState().projects.find((item) => item.id === projectId);
        const selection = selectWorkflow(nodesRef.current, connectionsRef.current, selectedNodeIdsRef.current);
        if (!project || !selection.nodes.length) return;
        const graph = placeCanvasSubgraph(selection, { x: 0, y: 0 });
        try {
            workflowSaveNotice(await exportCanvasProjects(
                [{ ...project, ...graph, id: nanoid(), chatSessions: [], activeChatId: null }],
                `${project.title || t("canvas.title")}.workflow`,
            ));
        } catch (error) {
            workflowSaveNotice({ status: "failed", error });
        }
    };

    const importWorkflow = async (event: ReactChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (!file) return;
        const path = window.location.pathname;
        try {
            const graph = await readCanvasWorkflow(file);
            const nodes = await hydrateCanvasImages(graph.nodes);
            if (window.location.pathname === path) insertSubgraph({ ...graph, nodes });
        } catch {
            message.error(t("canvas.workflow.importFailed"));
        }
    };

    const previewChain = async () => {
        if (chainRunRef.current) return;
        const ids = selectedNodeIdsRef.current;
        const endIds = nodesRef.current.filter((node) => ids.has(node.id)).map((node) => node.id);
        if (!endIds.length) return;
        const path = window.location.pathname;
        await loadTaskLog();
        if (window.location.pathname !== path || endIds.some((id) => !selectedNodeIdsRef.current.has(id))) return;
        const log = useTaskLogStore.getState();
        if (log.loadError || !log.hydrated) {
            message.error(t("canvas.chain.ledgerUnavailable"));
            return;
        }
        const currentNodes = nodesRef.current;
        const groups = new Set(currentNodes.filter((node) => node.type === CanvasNodeType.Group).map((node) => node.id));
        const connections = connectionsRef.current;
        const edges = [
            ...connections,
            ...currentNodes.flatMap((node) => node.metadata?.groupId && groups.has(node.metadata.groupId)
                ? [{ fromNodeId: node.id, toNodeId: node.metadata.groupId }] : []),
        ];
        const chain = orderUpstreamChains(currentNodes, edges, endIds);
        if (!chain.ok) {
            message.warning(t(`canvas.chain.${chain.issue}`));
            return;
        }
        const totals = new Map<string, number>();
        const steps: (ChainRunStep & { node: CanvasNodeData; config: AiConfig })[] = [];
        let unknown = 0;
        const rows = chain.nodes.map((node) => {
            const meta = node.metadata;
            const matches = (task: { nodeId: string | null; upstreamRef: string | null }) =>
                task.nodeId === node.id || Boolean(meta?.videoTaskId && meta.videoTaskId === task.upstreamRef);
            const lastTask = log.tasks.filter(matches).reduce<(typeof log.tasks)[number] | undefined>(
                (latest, task) => !latest || task.createdAt > latest.createdAt ? task : latest, undefined,
            );
            const unresolved = Object.values(log.unsaved).some(({ desired, evidence }) => matches(desired) || matches(evidence));
            const state = unresolved || meta?.retryBlocked || (meta?.videoTaskId && !meta.content)
                || (meta?.status === NODE_STATUS_ERROR && !lastTask)
                || (lastTask && log.pendingCommits[lastTask.id]) || meta?.status === NODE_STATUS_LOADING || generationRequestsRef.current.has(node.id)
                ? "blocked"
                : chainStepDisposition(Boolean(meta?.content?.trim() || node.type === CanvasNodeType.Group), lastTask);
            if (state !== "generate") return { node, state };

            const kind = node.type;
            if (kind !== CanvasNodeType.Image && kind !== CanvasNodeType.Video && kind !== CanvasNodeType.Text) {
                return { node, state: "unsupported" };
            }
            const mode = kind === CanvasNodeType.Image ? "image" : kind === CanvasNodeType.Video ? "video" : "text";
            const config = buildGenerationConfig(effectiveConfig, node, mode);
            if (!isAiConfigReady(config, config.model)) return { node, state: "configuration" };
            const count = mode === "image" ? getGenerationCount(config.count) : mode === "text" ? getGenerationCount(String(meta?.textCount || 1)) : 1;
            if (count !== 1 || resolveModelScript(config, config.model)) return { node, state: "unsupported" };
            const prompt = meta?.inputPrompt ?? meta?.prompt ?? "";
            steps.push({ node, config, nodeId: node.id, params: {
                kind: mode, prompt, model: config.model, count, inputAssetIds: [],
                providerId: resolveModelRequestConfig(config, config.model).apiFormat,
                extras: { chainStep: true },
            } });
            const pricing = findChannelModelPricing(config, config.model);
            const cost = mode === "text" ? null : estimateGenerationCost({ pricing, kind: mode, outputCount: count, modelId: config.model });
            if (cost) totals.set(cost.currency, (totals.get(cost.currency) ?? 0) + cost.amount);
            else unknown += 1;
            return { node, state, model: modelOptionLabel(config, config.model) };
        });
        const numberFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
        const price = [...totals].map(([currency, amount]) => `${currency} ${numberFormat.format(amount)}`).join(" + ");
        const permission = planAgentOps(steps.map(({ nodeId, params }) => ({
            type: "run_generation", nodeId, mode: params.kind, prompt: params.prompt,
        })), "automatic");
        const approvedIds = new Set(confirmedOps(permission).flatMap((op) => op.type === "run_generation" ? [op.nodeId] : []));
        const runnable = steps.length > 0 && approvedIds.size === steps.length && rows.every(({ state }) => state === "generate" || state === "reuse");
        const content = (
            <div className="space-y-3">
                <p>{t("canvas.chain.ordered")}</p>
                <ol className="max-h-[45vh] list-decimal space-y-1 overflow-y-auto pl-5">
                    {rows.map(({ node, state, model }) => (
                        <li key={node.id} className="break-words">
                            <strong>{node.title}</strong> · {t(`canvas.chain.${state}`)}{model ? ` · ${model}` : ""}
                        </li>
                    ))}
                </ol>
                {price ? <p>{t("canvas.chain.estimate", { price })}</p> : null}
                {unknown ? <p>{t("canvas.chain.unknown", { count: unknown })}</p> : null}
            </div>
        );
        if (!runnable) {
            modal.info({ title: t("canvas.chain.preview"), width: 520, content });
            return;
        }
        let activeController: AbortController | undefined;
        const dialog = modal.confirm({
            title: t("canvas.chain.preview"),
            width: 520,
            content,
            okText: t("canvas.chain.run"),
            mask: { closable: false },
            keyboard: false,
            onCancel: () => activeController?.abort(),
            onOk: async () => {
                if (chainRunRef.current) return;
                const controller = new AbortController();
                activeController = controller;
                chainRunRef.current = controller;
                const expected = new Map(chain.nodes.map((node) => [node.id, node]));
                function check() {
                    controller.signal.throwIfAborted();
                    if (window.location.pathname !== path || generationRequestsRef.current.size
                        || connectionsRef.current !== connections
                        || [...expected].some(([id, node]) => nodesRef.current.find((current) => current.id === id) !== node)) {
                        throw new Error(t("canvas.chain.changed"));
                    }
                }
                async function saveNode(id: string, update: (node: CanvasNodeData) => CanvasNodeData) {
                    check();
                    const updated = update(expected.get(id)!);
                    const next = nodesRef.current.map((node) => node.id === id ? updated : node);
                    expected.set(id, updated);
                    flushSync(() => setNodes(next));
                    const store = useCanvasStore.getState();
                    if (store.openProject(projectId)?.nodes !== next) store.updateProject(projectId, { nodes: next });
                    await store.confirmSave();
                }
                async function saveResult(id: string, update: (node: CanvasNodeData) => CanvasNodeData) {
                    await saveNode(id, (node) => {
                        const next = update(node);
                        return { ...next, metadata: { ...next.metadata, retryBlocked: undefined, errorDetails: undefined } };
                    });
                }
                const run = async () => {
                    check();
                    await useCanvasStore.getState().confirmSave();
                    const result = await runChainSteps({
                        steps: steps.filter(({ nodeId }) => approvedIds.has(nodeId)),
                        log: browserTaskLog,
                        check,
                        onProgress: (completed) => dialog.update({ title: t("canvas.chain.progress", { completed, total: steps.length }) }),
                        prepare: async ({ nodeId, params, config }) => {
                            const context = await hydrateNodeGenerationContext(buildNodeGenerationContext(nodeId, nodesRef.current, connections, params.prompt));
                            check();
                            if (!context.prompt.trim() && !context.imageCount && !context.videoCount && !context.audioCount) {
                                throw new Error(t("canvas.chain.missingInput"));
                            }
                            return async () => {
                                await saveNode(nodeId, (node) => ({
                                    ...node, metadata: { ...node.metadata, status: NODE_STATUS_LOADING, retryBlocked: true },
                                }));
                                check();
                                const options = { signal: controller.signal };
                                if (params.kind === "image") {
                                    const generated = await generateNodeImages(config, context.prompt, context.referenceImages, controller.signal, (taskId) => saveNode(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, imageTaskId: taskId, model: config.model, status: NODE_STATUS_LOADING } })));
                                    await saveResult(nodeId, (node) => {
                                        const dimensions = fitNodeSize(generated.first.width, generated.first.height, node.width, node.height);
                                        return { ...node, ...dimensions, metadata: { ...node.metadata, ...generated.metadataPatch, model: config.model } };
                                    });
                                } else if (params.kind === "video") {
                                    const task = await createVideoGenerationTask(config, context.prompt, context.referenceImages, {
                                        ...options, videos: context.referenceVideos, audios: context.referenceAudios,
                                    });
                                    const { provider } = task;
                                    if (provider !== "plugin") await saveNode(nodeId, (node) => ({
                                        ...node, metadata: { ...node.metadata, videoTaskId: task.id, videoTaskProvider: provider, model: config.model, status: NODE_STATUS_LOADING },
                                    }));
                                    const video = await storeGeneratedVideo(await waitForVideoGenerationTask(config, task, options));
                                    if (!video.storageKey) throw new Error(t("apiErrors.videoDownloadFailed"));
                                    await saveResult(nodeId, (node) => applyGeneratedVideo(node, video, { model: config.model }));
                                } else {
                                    const answer = await requestImageQuestion(config, buildNodeResponseMessages(context), () => {}, options);
                                    if (!answer.trim() || answer === t("apiErrors.noContent")) throw new Error(t("apiErrors.noContent"));
                                    await saveResult(nodeId, (node) => ({ ...node, metadata: { ...node.metadata, content: answer, status: NODE_STATUS_SUCCESS, model: config.model } }));
                                }
                            };
                        },
                    });
                    if (result.ok) message.success(t("canvas.chain.finished", { count: result.completed }));
                    else {
                        const title = expected.get(result.nodeId)?.title ?? result.nodeId;
                        const detail = result.error instanceof Error ? result.error.message : String(result.error);
                        const node = expected.get(result.nodeId);
                        if (node?.metadata?.retryBlocked) {
                            await saveNode(node.id, (item) => ({
                                ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: detail },
                            })).catch(() => { /* 保留已落盘的拦截状态，避免误重发。 */ });
                        }
                        message.error(t("canvas.chain.stopped", { title, detail }));
                    }
                };
                try {
                    if (navigator.locks) {
                        await navigator.locks.request(`intx-chain-${projectId}`, { ifAvailable: true }, async (lock) => {
                            if (!lock) throw new Error(t("canvas.chain.busy"));
                            await run();
                        });
                    } else await run();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : String(error));
                } finally {
                    chainRunRef.current = null;
                }
            },
        });
    };

    const createStoryboard = (script: string) => {
        const references = nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id) && node.type === CanvasNodeType.Image && node.metadata?.status === NODE_STATUS_SUCCESS && node.metadata.content);
        const graph = createStoryboardShotGraph(script, references, nodesRef.current, getCanvasCenter(), size);
        if (!graph.nodes.length) return;
        setNodes((previous) => [...previous, ...graph.nodes]);
        setConnections((previous) => [...previous, ...graph.connections]);
        setSelectedNodeIds(new Set(graph.nodes.map((node) => node.id)));
        setSelectedConnectionId(null);
        setViewport(graph.viewport);
        setStoryboardOpen(false);
        message.success(t("canvas.storyboard.created", { count: graph.nodes.length }));
    };

    useCanvasViewActions({ enabled: true, viewportRef, selectedNodeIdsRef, nodesRef, connectionsRef, setNodes, setZoomScale, resetViewport, fitCanvasViewport, focusSelectedNode });
    const applyHistory = useCallback((entry: CanvasHistoryEntry) => {
        if (historyCommitTimerRef.current) {
            clearTimeout(historyCommitTimerRef.current);
            historyCommitTimerRef.current = null;
        }
        applyingHistoryRef.current = true;
        setNodes(entry.nodes);
        setConnections(entry.connections);
        setChatSessions(entry.chatSessions);
        setActiveChatId(entry.activeChatId);
        setBackgroundMode(entry.backgroundMode);
        setShowImageInfo(entry.showImageInfo);
        updateProject(projectId, { timeline: entry.timeline });
        setSelectedNodeIds(new Set());
        setSelectedConnectionId(null);
        setContextMenu(null);
        setTimeout(() => {
            lastHistoryRef.current = entry;
            applyingHistoryRef.current = false;
            setHistoryState({ canUndo: historyRef.current.past.length > 0, canRedo: historyRef.current.future.length > 0 });
        });
    }, [projectId, updateProject]);

    const undoCanvas = useCallback(() => {
        const previous = historyRef.current.past.pop();
        const current = lastHistoryRef.current;
        if (!previous || !current) return;
        historyRef.current.future.push(current);
        applyHistory(previous);
    }, [applyHistory]);

    const redoCanvas = useCallback(() => {
        const next = historyRef.current.future.pop();
        const current = lastHistoryRef.current;
        if (!next || !current) return;
        historyRef.current.past.push(current);
        applyHistory(next);
    }, [applyHistory]);

    const createAndOpenProject = useCallback(() => {
        const id = createProject(t("canvas.defaultTitle", { count: useCanvasStore.getState().projects.length + 1 }));
        navigate(`/canvas/${id}`);
    }, [createProject, navigate, t]);

    const deleteCurrentProject = useCallback(() => {
        deleteProjects([projectId]);
        void (async () => {
            try {
                await useCanvasStore.getState().confirmSave();
                cleanupAssetImages();
                navigate("/canvas");
            } catch {
                message.error(t("canvas.project.deleteSaveFailed"));
            }
        })();
    }, [cleanupAssetImages, deleteProjects, message, navigate, projectId, t]);

    const exportCurrentProject = useCallback(async () => {
        const project = useCanvasStore.getState().projects.find((item) => item.id === projectId);
        if (!project) return message.error(t("canvas.projectPage.notFound"));
        const hide = message.loading(t("canvas.projectPage.exporting"), 0);
        try {
            const outcome = await exportCanvasProjects([project], project.title || t("canvas.title"));
            // 用户在「另存为」里点了取消：静默结束，不能报成功。
            if (outcome.status === "canceled") return;
            if (outcome.status === "failed") throw outcome.error ?? new Error("export failed");
            message.success(t("canvas.projectPage.exported"));
        } catch (error) {
            console.error(error);
            message.error(t("canvas.sidePanel.exportFailed"));
        } finally {
            hide();
        }
    }, [message, projectId, t]);

    const {
        handleCanvasPointerDown,
        handleNodeSelectCapture,
        handleNodePointerDown,
        finishNodeDrag,
        cancelCanvasGesture,
    } = useCanvasPointerGestures({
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
    });

    const createImageFileNode = useCallback(async (file: File, position: Position) => {
        const image = await uploadImage(file);
        const size = fitNodeSize(image.width, image.height);
        const id = `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const newNode: CanvasNodeData = {
            id,
            type: CanvasNodeType.Image,
            title: file.name,
            position: { x: position.x - size.width / 2, y: position.y - size.height / 2 },
            width: size.width,
            height: size.height,
            metadata: imageMetadata(image),
        };

        setNodes((prev) => [...prev, newNode]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const createVideoFileNode = useCallback(async (file: File, position: Position) => {
        const video = await uploadMediaFile(file, "video");
        const size = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
        const id = `video-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setNodes((prev) => [
            ...prev,
            {
                id,
                type: CanvasNodeType.Video,
                title: file.name,
                position: { x: position.x - size.width / 2, y: position.y - size.height / 2 },
                width: size.width,
                height: size.height,
                metadata: videoMetadata(video),
            },
        ]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const createAudioFileNode = useCallback(async (file: File, position: Position) => {
        const audio = await uploadMediaFile(file, "audio");
        const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
        const id = `audio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setNodes((prev) => [
            ...prev,
            {
                id,
                type: CanvasNodeType.Audio,
                title: file.name,
                position: { x: position.x - spec.width / 2, y: position.y - spec.height / 2 },
                width: spec.width,
                height: spec.height,
                metadata: audioMetadata(audio),
            },
        ]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
    }, []);

    const createTextNodeFromClipboard = useCallback(
        (text: string, position = getCanvasCenter()) => {
            const trimmed = text.trim();
            if (!trimmed) return false;

            const node = {
                ...createCanvasNode(CanvasNodeType.Text, position, { content: trimmed, status: NODE_STATUS_SUCCESS }),
                title: trimmed.slice(0, 32) || t("canvas.projectPage.clipboardText"),
            };

            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
            setContextMenu(null);
            setDialogNodeId(node.id);
            return true;
        },
        [getCanvasCenter, t],
    );

    const pasteSystemClipboard = useCallback(async (position = getCanvasCenter()) => {
        if (!navigator.clipboard) return;

        const items = typeof navigator.clipboard.read === "function" ? await navigator.clipboard.read().catch(() => []) : [];
        const imageItem = items.find((item) => item.types.some((type) => type.startsWith("image/")));
        if (imageItem) {
            const imageType = imageItem.types.find((type) => type.startsWith("image/"));
            if (!imageType) return;
            const blob = await imageItem.getType(imageType);
            const file = new File([blob], "clipboard-image.png", { type: imageType });
            await createImageFileNode(file, position);
            message.success(t("canvas.projectPage.clipboardImageAdded"));
            return;
        }

        const text = await navigator.clipboard.readText();
        if (createTextNodeFromClipboard(text, position)) message.success(t("canvas.projectPage.clipboardTextAdded"));
    }, [createImageFileNode, createTextNodeFromClipboard, getCanvasCenter, message, t]);

    useCanvasKeyboardShortcuts({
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
    });

    const handleConnectStart = useCallback(
        (event: ReactPointerEvent, nodeId: string, handleType: "source" | "target") => {
            if (event.button !== 0) return;
            event.stopPropagation();
            setMouseWorld(screenToCanvas(event.clientX, event.clientY));
            setConnecting({ nodeId, handleType });
            connectionPointerId.current = event.pointerId;
            connectionStartPoint.current = { x: event.clientX, y: event.clientY };
            connectionTargetNodeIdRef.current = null;
            setConnectionTargetNodeId(null);
            setSelectedConnectionId(null);
        },
        [screenToCanvas, setConnecting],
    );

    const handleConnectQuickAdd = useCallback((nodeId: string, handleType: ConnectionHandle["handleType"]) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if (!node) return;
        const connection = { nodeId, handleType };
        const position = {
            x: handleType === "source" ? node.position.x + node.width : node.position.x,
            y: node.position.y + node.height / 2,
        };
        setContextMenu(null);
        setNodeCreatePosition(null);
        setSelectedConnectionId(null);
        setMouseWorld(position);
        setConnecting(connection);
        setPendingConnectionCreate({ connection, position, quickAdd: true });
    }, [setConnecting]);

    const handleNodeResize = useCallback((nodeId: string, width: number, height: number, position?: Position) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, width, height, position: position || node.position } : node)));
    }, []);

    const handleNodeResizeStart = useCallback(() => {
        setIsNodeResizing(true);
    }, []);
    const handleNodeResizeEnd = useCallback(() => setIsNodeResizing(false), []);

    const toggleNodeFreeResize = useCallback((nodeId: string) => {
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                const freeResize = !node.metadata?.freeResize;
                if (freeResize || node.type !== CanvasNodeType.Image) return { ...node, metadata: { ...node.metadata, freeResize } };
                const ratio = (node.metadata?.naturalWidth || node.width) / (node.metadata?.naturalHeight || node.height || 1);
                const height = node.width / ratio;
                return { ...node, height, position: { x: node.position.x, y: node.position.y + node.height / 2 - height / 2 }, metadata: { ...node.metadata, freeResize } };
            }),
        );
    }, []);

    const handleNodeContentChange = useCallback((nodeId: string, content: string) => {
        setNodes((prev) =>
            prev.map((node) =>
                node.id === nodeId
                    ? { ...node, metadata: { ...node.metadata, content, texts: node.metadata?.texts?.map((text) => (text.id === node.metadata?.primaryTextId ? { ...text, content } : text)) } }
                    : node,
            ),
        );
    }, []);

    const handleNodeTitleChange = useCallback((nodeId: string, title: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, title } : node)));
    }, []);

    const toggleBatchExpanded = useCallback((nodeId: string) => {
        setExpandedBatchNodeIds((current) => {
            const next = new Set(current);
            if (next.has(nodeId)) next.delete(nodeId);
            else next.add(nodeId);
            return next;
        });
    }, []);

    const setBatchPrimary = useCallback((nodeId: string, itemId: string) => {
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                if (node.type === CanvasNodeType.Text) {
                    const text = node.metadata?.texts?.find((item) => item.id === itemId);
                    return text?.content ? { ...node, metadata: { ...node.metadata, content: text.content, primaryTextId: text.id } } : node;
                }
                const image = node.metadata?.images?.find((item) => item.id === itemId);
                if (!image?.content) return node;
                const edge = Math.max(node.width, node.height);
                const size = node.metadata?.freeResize ? { width: node.width, height: node.height } : fitNodeSize(image.naturalWidth, image.naturalHeight, edge, edge);
                return {
                    ...node,
                    position: { x: node.position.x + node.width / 2 - size.width / 2, y: node.position.y + node.height / 2 - size.height / 2 },
                    ...size,
                    metadata: {
                        ...node.metadata,
                        content: image.content,
                        storageKey: image.storageKey,
                        naturalWidth: image.naturalWidth,
                        naturalHeight: image.naturalHeight,
                        bytes: image.bytes,
                        mimeType: image.mimeType,
                        primaryImageId: image.id,
                    },
                };
            }),
        );
    }, []);

    const duplicateBatchImage = useCallback((node: CanvasNodeData, imageId: string) => {
        const image = node.metadata?.images?.find((item) => item.id === imageId);
        if (!image?.content) return;
        const id = nanoid();
        const edge = Math.max(node.width, node.height);
        const size = fitNodeSize(image.naturalWidth, image.naturalHeight, edge, edge);
        const copy: CanvasNodeData = {
            id,
            type: CanvasNodeType.Image,
            title: node.title,
            position: { x: node.position.x + node.width * 2 + 96, y: node.position.y + node.height / 2 - size.height / 2 },
            ...size,
            metadata: {
                content: image.content,
                storageKey: image.storageKey,
                naturalWidth: image.naturalWidth,
                naturalHeight: image.naturalHeight,
                bytes: image.bytes,
                mimeType: image.mimeType,
                status: NODE_STATUS_SUCCESS,
                prompt: node.metadata?.prompt,
                generationType: node.metadata?.generationType,
                model: node.metadata?.model,
                size: node.metadata?.size,
                quality: node.metadata?.quality,
                background: node.metadata?.background,
                references: node.metadata?.references,
            },
        };
        setNodes((prev) => [...prev, copy]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, []);

    const handleNodePromptChange = useCallback((nodeId: string, prompt: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, prompt } } : node)));
    }, []);

    const handleConfigNodeChange = useCallback((nodeId: string, patch: Partial<CanvasNodeData["metadata"]>) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? applyNodeConfigPatch(node, patch) : node)));
    }, []);

    const {
        downloadNodeImage,
        downloadBatchImage,
        captureVideoNodeFrame,
        extractAudioNode,
        saveNodeAsset,
        saveCanvasMediaToAssets,
        openEditingStudio,
        createImageReversePromptNodes,
        cropImageNode,
        splitImageNode,
        maskEditImageNode,
        upscaleImageNode,
        superResolveImageNode,
        generateAngleNode,
        generatePresetNode,
    } = useCanvasNodeMediaOps({
        projectId,
        currentProject,
        nodes,
        nodesRef,
        selectedNodeIds,
        containerRef,
        size,
        effectiveConfig,
        isAiConfigReady,
        libraryAssets,
        addAsset,
        openConfigDialog,
        saveFileWithNotice,
        navigate,
        message,
        t,
        startGenerationRequest,
        finishGenerationRequest,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setContextMenu,
        setDialogNodeId,
        setRunningNodeId,
        setCropNodeId,
        setSplitNodeId,
        setMaskEditNodeId,
        setUpscaleNodeId,
        setSuperResolveNodeId,
        setAngleNodeId,
        setPresetNodeId,
    });

    const pendingAgentCost = useMemo(() => {
        const spend = pendingAgentPlan?.plan.pending.filter((verdict) => verdict.reason === "costs_money") ?? [];
        if (!spend.length) return null;
        let amount = 0;
        let currency: string | null = null;
        for (const verdict of spend) {
            const op = verdict.op;
            if (op.type !== "run_generation") continue;
            const target = nodes.find((node) => node.id === op.nodeId);
            const kind = op.mode ?? "image";
            // 音频没有按张计价的单价模型，估不出来就老实返回 null，不编号码。
            if (kind === "audio") return null;
            const config = buildGenerationConfig(effectiveConfig, target, kind);
            const pricing = findChannelModelPricing(config, config.model || config.imageModel);
            const count = Math.max(1, Number(config.count) || 1);
            const cost = estimateGenerationCost({ pricing, kind, outputCount: count, modelId: config.model });
            if (!cost) return null;
            amount += cost.amount;
            currency = currency ?? cost.currency;
        }
        return currency ? `${currency} ${amount.toFixed(2)}` : null;
    }, [pendingAgentPlan, nodes, effectiveConfig]);
    const handleFontSizeChange = useCallback((nodeId: string, fontSize: number) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, fontSize } } : node)));
    }, []);

    const handleUploadRequest = useCallback((nodeId?: string, position?: Position) => {
        setAddMediaTarget({ nodeId, position });
    }, []);

    const createOnlineMediaNode = useCallback((url: string, kind: "image" | "video" | "audio", position: Position) => {
        const title = url.split("/").pop()?.split("?")[0] || url;
        const type = kind === "video" ? CanvasNodeType.Video : kind === "audio" ? CanvasNodeType.Audio : CanvasNodeType.Image;
        const node = { ...createCanvasNode(type, position, { content: url, status: NODE_STATUS_SUCCESS }), title };
        setNodes((prev) => [...prev, node]);
        setSelectedNodeIds(new Set([node.id]));
        setSelectedConnectionId(null);
    }, []);

    const createTextFileNode = useCallback(async (file: File, position: Position) => {
        const content = await extractCanvasTextFromFile(file);
        if (!content) return;
        const node = { ...createCanvasNode(CanvasNodeType.Text, position, { content, status: NODE_STATUS_SUCCESS }), title: file.name };
        setNodes((prev) => [...prev, node]);
        setSelectedNodeIds(new Set([node.id]));
        setSelectedConnectionId(null);
    }, []);

    const handleAddMediaConfirm = useCallback(
        async (items: StagedCanvasMediaItem[]) => {
            if (!items.length) return;
            const target = addMediaTarget;
            const basePosition =
                target?.position ||
                screenToCanvas(
                    (containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2,
                    (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2,
                );
            const STAGGER = 40;
            const spawnItem = async (item: StagedCanvasMediaItem, pos: Position) => {
                if (item.source === "url") createOnlineMediaNode(item.url, item.kind, pos);
                else if (item.kind === "audio") await createAudioFileNode(item.file, pos);
                else if (item.kind === "video") await createVideoFileNode(item.file, pos);
                else if (item.kind === "text") await createTextFileNode(item.file, pos);
                else await createImageFileNode(item.file, pos);
            };

            if (target?.nodeId) {
                const [first, ...rest] = items;
                if (first.source === "url") {
                    const type = first.kind === "video" ? CanvasNodeType.Video : first.kind === "audio" ? CanvasNodeType.Audio : CanvasNodeType.Image;
                    const title = first.url.split("/").pop()?.split("?")[0] || first.url;
                    setNodes((prev) => prev.map((node) => (node.id === target.nodeId ? { ...node, type, title, metadata: { ...node.metadata, content: first.url, storageKey: undefined, status: NODE_STATUS_SUCCESS, errorDetails: undefined } } : node)));
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "audio") {
                    const audio = await uploadMediaFile(first.file, "audio");
                    const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
                    setNodes((prev) => prev.map((node) => (node.id === target.nodeId ? { ...node, type: CanvasNodeType.Audio, title: first.file.name, position: { x: node.position.x + node.width / 2 - spec.width / 2, y: node.position.y + node.height / 2 - spec.height / 2 }, width: spec.width, height: spec.height, metadata: { ...node.metadata, ...audioMetadata(audio), errorDetails: undefined } } : node)));
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "video") {
                    const video = await uploadMediaFile(first.file, "video");
                    const nextSize = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                    setNodes((prev) => prev.map((node) => (node.id === target.nodeId ? { ...node, type: CanvasNodeType.Video, title: first.file.name, position: { x: node.position.x + node.width / 2 - nextSize.width / 2, y: node.position.y + node.height / 2 - nextSize.height / 2 }, width: nextSize.width, height: nextSize.height, metadata: { ...node.metadata, ...videoMetadata(video), errorDetails: undefined } } : node)));
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "text") {
                    await createTextFileNode(first.file, basePosition);
                } else {
                    const image = await uploadImage(first.file);
                    const s = fitNodeSize(image.width, image.height);
                    setNodes((prev) => prev.map((node) => (node.id === target.nodeId ? { ...node, type: CanvasNodeType.Image, title: first.file.name, width: s.width, height: s.height, metadata: { ...node.metadata, ...imageMetadata(image), errorDetails: undefined, freeResize: false, images: undefined, generationType: undefined, model: undefined, size: undefined, quality: undefined, count: undefined, references: undefined, primaryImageId: undefined } } : node)));
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                }
                for (let i = 0; i < rest.length; i++) {
                    await spawnItem(rest[i], { x: basePosition.x + (i + 1) * STAGGER, y: basePosition.y + (i + 1) * STAGGER });
                }
            } else {
                for (let i = 0; i < items.length; i++) {
                    await spawnItem(items[i], { x: basePosition.x + i * STAGGER, y: basePosition.y + i * STAGGER });
                }
            }
            setAddMediaTarget(null);
        },
        [addMediaTarget, createAudioFileNode, createImageFileNode, createOnlineMediaNode, createTextFileNode, createVideoFileNode, screenToCanvas, size.height, size.width],
    );

    const startTitleEditing = useCallback(() => {
        setTitleDraft(currentProject?.title || t("canvas.projectPage.untitledCanvas"));
        setTitleEditing(true);
    }, [currentProject?.title, t]);

    const finishTitleEditing = useCallback(() => {
        const nextTitle = titleDraft.trim();
        if (nextTitle) renameProject(projectId, nextTitle);
        setTitleEditing(false);
    }, [projectId, renameProject, titleDraft]);

    const openCanvasContextMenu = useCallback((event: ReactMouseEvent) => {
        if (event.target instanceof Element && event.target.closest("[data-node-id],[data-connection-id],[data-canvas-no-zoom]")) return;
        event.preventDefault();
        if (referencePickerNodeId) return;
        setNodeCreatePosition(null);
        cancelPendingConnectionCreate();
        setContextMenu({ type: "canvas", x: event.clientX, y: event.clientY, position: screenToCanvas(event.clientX, event.clientY) });
    }, [cancelPendingConnectionCreate, referencePickerNodeId, screenToCanvas]);

    const {
        handleGenerateNode,
        handleRetryNode,
        deleteBatchImage,
        retryBatchImage,
        generateImageFromTextNode,
    } = useCanvasGeneration({
        projectId,
        nodes,
        connections,
        nodesRef,
        connectionsRef,
        stoppedNodeIdsRef,
        chainRunRef,
        generateNodeRef,
        size,
        effectiveConfig,
        isAiConfigReady,
        openConfigDialog,
        updateProject,
        message,
        t,
        startGenerationRequest,
        finishGenerationRequest,
        completeComfyImageNode,
        pollComfyImageNode,
        completeVideoNodeTask,
        pollVideoNodeTask,
        setNodes,
        setConnections,
        setSelectedNodeIds,
        setSelectedConnectionId,
        setDialogNodeId,
        setRunningNodeId,
        setExpandedBatchNodeIds,
    });
    const insertAssets = useCallback(async (payloads: InsertAssetPayload[], position?: Position) => {
        if (!payloads.length) return;
        const newNodes = await Promise.all(payloads.map(async (payload): Promise<CanvasNodeData> => {
            const origin = { x: 0, y: 0 };
            if (payload.kind === "text") {
                return { ...createCanvasNode(CanvasNodeType.Text, origin, { content: payload.content, status: NODE_STATUS_SUCCESS }), title: payload.title };
            }
            if (payload.kind === "video") {
                const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Video];
                const nextSize = fitNodeSize(payload.width || spec.width, payload.height || spec.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                const node = createCanvasNode(CanvasNodeType.Video, origin, {
                    content: payload.url, storageKey: payload.storageKey, status: NODE_STATUS_SUCCESS,
                    naturalWidth: payload.width, naturalHeight: payload.height,
                });
                return { ...node, ...nextSize, title: payload.title };
            }

            const storedImage = payload.storageKey
                ? { url: payload.dataUrl, storageKey: payload.storageKey, width: 1, height: 1, bytes: 0, mimeType: "image/png" }
                : await uploadImage(payload.dataUrl);
            await ensureImagePreview(storedImage.storageKey);
            const meta = storedImage.width === 1 && storedImage.height === 1 ? await readImageMeta(storedImage.url) : storedImage;
            const node = createCanvasNode(CanvasNodeType.Image, origin, {
                ...imageMetadata({ ...storedImage, width: meta.width, height: meta.height }),
                prompt: payload.title,
            });
            return { ...node, ...fitNodeSize(meta.width, meta.height), title: payload.title };
        }));

        const placed = placeAssetNodes(newNodes, position ?? getCanvasCenter());
        setNodes((prev) => [...prev, ...placed]);
        setSelectedNodeIds(new Set(placed.map((node) => node.id)));
        setSelectedConnectionId(null);
        setDialogNodeId(placed.length === 1 && placed[0].type === CanvasNodeType.Image ? placed[0].id : null);
        setViewport((current) => revealNodesInViewport(current, placed, size));
    }, [getCanvasCenter, size]);

    const handleAssetInsert = useCallback((payload: InsertAssetPayload) => {
        void insertAssets([payload]).catch(() => message.error(t("canvas.assetPicker.insertFailed")));
    }, [insertAssets, message, t]);

    const handleDrop = useCallback(
        (event: ReactDragEvent<HTMLDivElement>) => {
            event.preventDefault();
            const assetRaw = event.dataTransfer.getData("application/x-intx-asset");
            if (assetRaw) { try { assetPickerPositionRef.current = screenToCanvas(event.clientX, event.clientY); void insertAssets([JSON.parse(assetRaw) as InsertAssetPayload]); } catch { /* ignore */ } return; }
            const files = Array.from(event.dataTransfer.files).filter((item) => Boolean(detectCanvasMediaFileKind(item)));
            if (!files.length) return;
            const basePos = screenToCanvas(event.clientX, event.clientY);
            files.forEach((f, i) => {
                const pos = { x: basePos.x + i * 40, y: basePos.y + i * 40 };
                const kind = detectCanvasMediaFileKind(f);
                if (kind === "audio") void createAudioFileNode(f, pos); else if (kind === "video") void createVideoFileNode(f, pos); else if (kind === "text") void createTextFileNode(f, pos); else void createImageFileNode(f, pos);
            });
        },
        [createAudioFileNode, createImageFileNode, createTextFileNode, createVideoFileNode, insertAssets, screenToCanvas],
    );

    const historyOutput = (node: CanvasNodeData, imageId?: string) => {
        if (!imageId) return node;
        const image = node.metadata?.images?.find((item) => item.id === imageId);
        if (!image) return null;
        return { ...node, id: node.metadata?.primaryImageId === image.id ? node.id : `${node.id}:${image.id}`, metadata: { ...node.metadata, ...image } };
    };

    const archiveHistoryOutput = async (node: CanvasNodeData, imageId?: string) => {
        const output = historyOutput(node, imageId);
        if (!output?.metadata?.content) return;
        const store = useAssetStore.getState();
        try {
            if (archivedCanvasNodeIds(store.assets).has(output.id)) {
                await store.confirmSave();
                message.info(t("canvas.projectPage.assetsAlreadyArchived", { count: 1 }));
                return;
            }
            const asset = canvasNodeToAsset(output, projectId);
            if (!asset) return;
            store.addAsset(asset);
            await store.confirmSave();
            message.success(t("common.addedToAssets"));
        } catch {
            message.error(t("common.saveToLocalFailed"));
        }
    };

    // Memoize every callback and render function passed to CanvasNode.
    // CanvasNode uses React.memo, but new prop references would invalidate it on every render and rerender every node
    // during click, hover, or viewport changes, which is especially expensive for Markdown. These useCallback values
    // and their memoized map/handler dependencies remain stable during interaction, so unchanged nodes do not rerender.
    const handleNodeHoverStart = useCallback((nodeId: string) => {
        if (nodeDraggingRef.current) return;
        if (nodeHoverHideTimerRef.current) clearTimeout(nodeHoverHideTimerRef.current);
        nodeHoverHideTimerRef.current = null;
        setHoveredNodeId(nodeId);
    }, []);
    const handleNodeHoverEnd = useCallback((nodeId: string) => {
        if (nodeDraggingRef.current) return;
        if (nodeHoverHideTimerRef.current) clearTimeout(nodeHoverHideTimerRef.current);
        nodeHoverHideTimerRef.current = setTimeout(() => {
            nodeHoverHideTimerRef.current = null;
            if (nodeHoverSuspendedRef.current) return;
            setHoveredNodeId((current) => (current === nodeId ? null : current));
        }, 120);
    }, []);
    useEffect(() => () => {
        if (nodeHoverHideTimerRef.current) clearTimeout(nodeHoverHideTimerRef.current);
    }, []);
    const handleNodeViewImage = useCallback((node: CanvasNodeData, imageId?: string) => {
        setPreviewNodeId(node.id);
        setPreviewImageId(imageId || null);
    }, []);
    const handleNodeRetry = useCallback(
        (node: CanvasNodeData) => {
            if (node.type === CanvasNodeType.Text && (node.metadata?.textCount || 1) > 1) {
                void generateNodeRef.current?.(node.id, "text", node.metadata?.prompt || "");
                return;
            }
            void handleRetryNode(node);
        },
        [handleRetryNode],
    );
    const handleNodeContextMenu = useCallback((event: ReactMouseEvent, nodeId: string) => {
        event.preventDefault();
        event.stopPropagation();
        if (referencePickerNodeId) return;
        setNodeCreatePosition(null);
        setSelectedNodeIds((current) => (current.has(nodeId) ? current : new Set([nodeId])));
        setSelectedConnectionId(null);
        setContextMenu({ type: "node", x: event.clientX, y: event.clientY, nodeId });
    }, [referencePickerNodeId]);

    const handleOpenNodeVersions = useCallback((node: CanvasNodeData) => setVersionCompareRootId(compareGroupRootIdOf(node)), []);
    const renderNodePanel = useCallback(
        (panelNode: CanvasNodeData) =>
            getNodeDefinition(panelNode.type)?.Panel ? (
                renderPluginPanel(panelNode)
            ) : (
                <CanvasNodePromptPanel
                    key={panelNode.id}
                    node={panelNode}
                    selectingReferences={referencePickerNodeId === panelNode.id}
                    referencePromptUpdateId={referencePromptUpdate?.nodeId === panelNode.id ? referencePromptUpdate.connectionId : undefined}
                    onFinishReferenceSelection={exitNodeReferenceSelection}
                    nodes={nodes}
                    isRunning={runningNodeId === panelNode.id || generationRequestsRef.current.has(panelNode.id)}
                    mentionReferences={mentionReferencesByNodeId.get(panelNode.id) || EMPTY_REFERENCES}
                    connectedNodes={connectedNodesByNodeId.get(panelNode.id) || []}
                    connections={connections}
                    onPromptChange={handleNodePromptChange}
                    onConfigChange={handleConfigNodeChange}
                    onGenerate={handleGenerateNode}
                    onStop={(id) => confirmStopGeneration(generationRequestsRef.current.get(id)?.runningNodeId ?? id)}
                    onQueryTask={(node) => { void (hasResumableImageTask(node) ? pollComfyImageNode(node) : pollVideoNodeTask(node)); }}
                    onDisconnectReference={disconnectNodeReference}
                    onMoveReference={moveNodeReference}
                    onReplaceReference={replaceNodeReference}
                    onStartReferenceSelection={startNodeReferenceSelection}
                    modeOverride={getNodeDefinition(panelNode.type)?.useBuiltinPanel?.mode}
                    onNodePointerDown={handleNodePointerDown}
                    onSettingsOpenChange={setNodeSettingsPopoverOpen}
                />
            ),
        [confirmStopGeneration, connectedNodesByNodeId, connections, disconnectNodeReference, exitNodeReferenceSelection, handleConfigNodeChange, handleGenerateNode, handleNodePromptChange, mentionReferencesByNodeId, moveNodeReference, nodes, pollComfyImageNode, pollVideoNodeTask, referencePickerNodeId, referencePromptUpdate, handleNodePointerDown, renderPluginPanel, replaceNodeReference, runningNodeId, startNodeReferenceSelection],
    );

    const hoverPreviewNode = hoverPreviewNodeId ? nodeById.get(hoverPreviewNodeId) || null : null;
    const hoverPreviewMedia =
        hoverPreviewNode && (hoverPreviewNode.type === CanvasNodeType.Image || hoverPreviewNode.type === CanvasNodeType.Video) && hoverPreviewNode.metadata?.content
            ? {
                  video: hoverPreviewNode.type === CanvasNodeType.Video,
                  src: hoverPreviewNode.metadata.content,
                  width: hoverPreviewNode.metadata.naturalWidth || hoverPreviewNode.width,
                  height: hoverPreviewNode.metadata.naturalHeight || hoverPreviewNode.height,
              }
            : null;
    const showHoverPreview = Boolean(hoverPreviewMedia);
    const retainedPreviewRef = useRef<{ video: boolean; src: string; title: string; width: number; height: number } | null>(null);
    // Written during render on purpose: the overlay stays mounted while it fades out, so the last preview has to be
    // retained after the hovered node clears. Sizing reuses the measured container size instead of reading layout here.
    if (hoverPreviewMedia) {
        const previewSize = fitNodeSize(hoverPreviewMedia.width, hoverPreviewMedia.height, size.width * 0.9, size.height * 0.9);
        retainedPreviewRef.current = { video: hoverPreviewMedia.video, src: hoverPreviewMedia.src, title: hoverPreviewNode?.title || "", width: previewSize.width, height: previewSize.height };
    }
    const retainedPreview = retainedPreviewRef.current;
    const activePanelNodeId = referencePickerNodeId ?? (dialogNodeId === singleSelectedNodeId ? dialogNodeId : null);

    useEffect(() => {
        setNodeSettingsPopoverOpen(false);
        if (dialogNodeId && dialogNodeId !== activePanelNodeId) setDialogNodeId(null);
    }, [activePanelNodeId, dialogNodeId]);

    if (!hydrated) return <main className="flex h-full items-center justify-center" style={{ background: theme.canvas.background, color: theme.node.text }}><SnapshotStorageStatus kind="projects" /></main>;
    const referenceNodesToAgent = (targetNodes: CanvasNodeData[]) => {
        const current = useAgentStore.getState();
        const next = buildAgentReferencesFromNodes(targetNodes, current.canvasReferences, current.prompt);
        current.setAgentState({ canvasReferences: next.canvasReferences, prompt: next.prompt, activeTab: "chat" });
        openAgentPanel();
    };

    if (!projectLoaded) return <CanvasRefreshShell />;

    return (
        <main className="flex h-full min-h-0 overflow-clip" style={{ background: theme.canvas.background, color: theme.node.text }}>
            <section className="@container relative flex min-w-0 flex-1 flex-col overflow-clip">
                <Modal destroyOnHidden open={Boolean(saveBarrier.error)} title={t("storage.leaveFailed")} onCancel={saveBarrier.stay} footer={<><Button onClick={saveBarrier.stay}>{t("storage.stay")}</Button><Button onClick={() => void saveBarrier.retry()}>{t("storage.retrySave")}</Button></>}>
                    <p>{saveBarrier.error}</p>
                </Modal>
                {focusMode ? <CanvasFocusModeBar scale={viewport.k} onZoomIn={() => setZoomScale(Math.min(5, viewportRef.current.k * 1.15))} onZoomOut={() => setZoomScale(Math.max(0.05, viewportRef.current.k / 1.15))} onFitAll={fitCanvasViewport} onExit={() => setFocusMode(false)} /> : <CanvasTopBar
                    title={currentProject?.title || t("canvas.projectPage.untitledCanvas")}
                    titleDraft={titleDraft}
                    isTitleEditing={titleEditing}
                    onTitleDraftChange={setTitleDraft}
                    onStartTitleEditing={startTitleEditing}
                    onFinishTitleEditing={finishTitleEditing}
                    onCancelTitleEditing={() => setTitleEditing(false)}
                    canUndo={historyState.canUndo}
                    canRedo={historyState.canRedo}
                    onHome={() => navigate("/")}
                    onProjects={() => navigate("/canvas")}
                    onCreateProject={createAndOpenProject}
                    onDeleteProject={deleteCurrentProject}
                    onExportProject={exportCurrentProject}
                    onImportImage={() => handleUploadRequest()}
                    onOpenAssetPicker={() => {
                        assetPickerPositionRef.current = null;
                        setAssetPickerOpen(true);
                    }}
                    canSaveWorkflow={selectedNodeIds.size > 0}
                    onSaveWorkflow={() => void saveWorkflow()}
                    onInsertWorkflow={() => workflowInputRef.current?.click()}
                    canPreviewChain={selectedNodeIds.size > 0}
                    onPreviewChain={() => void previewChain()}
                    onOpenGenerationHistory={() => setGenerationHistoryOpen(true)}
                    onOpenStoryboard={() => setStoryboardOpen(true)}
                    onOpenEditingStudio={openEditingStudio}
                    onArchiveToAssets={() => void saveCanvasMediaToAssets()}
                    onOpenPlugins={() => setPluginManagerOpen(true)}
                    onUndo={undoCanvas}
                    onRedo={redoCanvas}
                    agentOpen={agentPanelOpen}
                    compactAgentStatus={{ connected: localAgentConnected, enabled: localAgentEnabled, activity: localAgentActivity }}
                    onToggleAgent={toggleAgentPanel}
                />}
                <CanvasActiveTaskPill nodes={nodes} topOffsetClass={focusMode ? "top-3" : "top-4"} onFocusNode={focusNode} onStopNode={(id) => confirmStopGeneration(generationRequestsRef.current.get(id)?.runningNodeId ?? id)} />

                <CanvasStoryboardDialog
                    open={storyboardOpen}
                    initialScript={storyboardInitialScript}
                    referenceCount={selectedStoryboardReferences.length}
                    onClose={() => setStoryboardOpen(false)}
                    onCreate={createStoryboard}
                />

                <div className="@container relative min-h-0 flex-1">
                <InfiniteCanvas
                    containerRef={containerRef}
                    viewport={viewport}
                    tool={canvasTool}
                    backgroundMode={backgroundMode}
                    gridSpotlight={gridSpotlight && !selectionBox}
                    onViewportChange={(next) => {
                        if (focusAnimRef.current) {
                            cancelAnimationFrame(focusAnimRef.current);
                            focusAnimRef.current = null;
                        }
                        setViewport(next);
                        setContextMenu(null);
                    }}
                    onCanvasPointerDown={(event) => {
                        if (!referencePickerNodeId) handleCanvasPointerDown(event);
                    }}
                    onGestureInterrupt={() => cancelCanvasGesture()}
                    onCanvasDeselect={referencePickerNodeId ? undefined : deselectCanvas}
                    onCanvasDoubleClick={(event) => {
                        if (referencePickerNodeId) return;
                        setContextMenu(null);
                        setNodeCreateDockAnchor(null);
                        setNodeCreatePosition(screenToCanvas(event.clientX, event.clientY));
                    }}
                    onContextMenu={openCanvasContextMenu}
                    onDrop={handleDrop}
                    emptyNodeCount={nodes.length}
                >
                    <svg className="absolute left-0 top-0 h-[10000px] w-[10000px] overflow-visible" style={{ pointerEvents: "none", transform: "translateZ(0)", zIndex: 0 }}>
                        {(showConnections ? visibleConnections : []).filter(({ connection }) => connection.id !== reconnectingConnectionId).map(({ connection, from, to }) => (
                            <ConnectionPath
                                key={connection.id}
                                connection={connection}
                                from={from}
                                to={to}
                                active={selectedConnectionId === connection.id || (!selectionBox && relatedHighlight.connectionIds.has(connection.id))}
                                flowing={to.metadata?.status === "loading"}
                                scale={viewport.k}
                                screenToCanvas={screenToCanvas}
                                onReconnectStart={(event, endpoint) => { if (event.button !== 0) return; reconnectingConnectionIdRef.current = connection.id; setReconnectingConnectionId(connection.id); handleConnectStart(event, endpoint === "end" ? connection.fromNodeId : connection.toNodeId, endpoint === "end" ? "source" : "target"); }}
                                onSelect={() => { setSelectedConnectionId(connection.id); setSelectedNodeIds(new Set()); setContextMenu(null); }}
                                onDelete={referencePickerNodeId ? undefined : () => deleteConnection(connection.id)}
                                onContextMenu={(event) => {
                                    if (referencePickerNodeId) return;
                                    setSelectedConnectionId(connection.id);
                                    setSelectedNodeIds(new Set());
                                    setContextMenu({ type: "connection", x: event.clientX, y: event.clientY, connectionId: connection.id });
                                }}
                            />
                        ))}
                        {connectingParams ? <ActiveConnectionPath node={nodeById.get(connectingParams.nodeId)} handle={connectingParams} mouseWorld={mouseWorld} target={connectionTargetNodeId ? nodeById.get(connectionTargetNodeId) : undefined} /> : null}
                    </svg>

                    {visibleNodes.map((node) => (
                        <CanvasNode
                            key={node.id}
                            data={node}
                            scale={viewport.k}
                            isSelected={selectedNodeIds.has(node.id)}
                            isDragging={isNodeDragging && dragRef.current.movedIds.has(node.id)}
                            isRelated={false}
                            suppressDecorations={Boolean(selectionBox)}
                            isFocusRelated={activeNodeId === node.id}
                            isConnectionTarget={connectionTargetNodeId === node.id}
                            justConnectedSide={recentConnection?.nodeId === node.id ? recentConnection.side : undefined}
                            isConnecting={connectingParams?.nodeId === node.id}
                            connectingHandleType={connectingParams?.handleType}
                            referenceSelectionState={!referencePickerNodeId ? undefined : node.id === referencePickerNodeId ? "target" : referenceConnectedNodeIds.has(node.id) || !isCanvasReferenceNode(node, nodes) ? "disabled" : "available"}
                            showPanel={false}
                            groupChildCount={groupChildCountById.get(node.id) || 0}
                            isGroupDropTarget={dropTargetGroupId === node.id}
                            batchExpanded={expandedBatchNodeIds.has(node.id)}
                            showImageInfo={showImageInfo}
                            mentionReferences={mentionReferencesByNodeId.get(node.id) || EMPTY_REFERENCES}
                            pluginHost={pluginHost}
                            registryVersion={nodeRegistryVersion}
                            renderPanel={renderNodePanel}
                            onPointerDown={handleNodePointerDown}
                            onSelectCapture={handleNodeSelectCapture}
                            onHoverStart={handleNodeHoverStart}
                            onHoverEnd={handleNodeHoverEnd}
                            onConnectStart={handleConnectStart}
                            onConnectQuickAdd={handleConnectQuickAdd}
                            onResizeStart={handleNodeResizeStart}
                            onResize={handleNodeResize}
                            onResizeEnd={handleNodeResizeEnd}
                            onContentChange={handleNodeContentChange}
                            onTitleChange={handleNodeTitleChange}
                            onToggleBatch={toggleBatchExpanded}
                            onSetBatchPrimary={setBatchPrimary}
                            onDuplicateBatchImage={duplicateBatchImage}
                            onDownloadBatchImage={downloadBatchImage}
                            onRetryBatchImage={retryBatchImage}
                            onDeleteBatchImage={deleteBatchImage}
                            onRetry={handleNodeRetry}
                            onViewImage={handleNodeViewImage}
                            onOpenVersions={handleOpenNodeVersions}
                            onSelectReference={selectNodeReference}
                            onContextMenu={handleNodeContextMenu}
                        />
                    ))}

                    {selectionBox ? (
                        <svg
                            className="pointer-events-none absolute z-[100] overflow-visible"
                            style={{
                                left: Math.min(selectionBox.startWorldX, selectionBox.currentWorldX),
                                top: Math.min(selectionBox.startWorldY, selectionBox.currentWorldY),
                                width: Math.abs(selectionBox.currentWorldX - selectionBox.startWorldX),
                                height: Math.abs(selectionBox.currentWorldY - selectionBox.startWorldY),
                            }}
                        >
                            <rect width="100%" height="100%" fill="transparent" stroke={theme.canvas.selectionStroke} strokeOpacity={0.65} strokeWidth={1 / viewport.k} strokeDasharray={`${4 / viewport.k} ${3 / viewport.k}`} />
                        </svg>
                    ) : null}
                </InfiniteCanvas>
                <CanvasDragGuides guides={dragGuides} viewport={viewport} theme={theme} />
                {pendingConnectionCreate ? (
                    <ConnectionCreateMenu
                        fromInput={pendingConnectionCreate.connection.handleType === "target"}
                        position={{ x: viewport.x + pendingConnectionCreate.position.x * viewport.k, y: viewport.y + pendingConnectionCreate.position.y * viewport.k }}
                        onCreate={(type) => createConnectedNode(type, pendingConnectionCreate)}
                        onClose={cancelPendingConnectionCreate}
                    />
                ) : null}
                {activePanelNodeId && !selectionBox && !isNodeResizing && !(isNodeDragging && dragPreview) && (() => {
                    const panelNode = displayNodeById.get(activePanelNodeId);
                    if (!panelNode || panelNode.type === CanvasNodeType.Group || getNodeDefinition(panelNode.type)?.hidePanel) return null;
                    const center = viewport.x + (panelNode.position.x + panelNode.width / 2) * viewport.k;
                    const top = viewport.y + (panelNode.position.y + panelNode.height) * viewport.k + 12;
                    const panelWidth = Math.min(860, Math.max(520, panelNode.width * viewport.k + 120));
                    const sideInset = panelWidth / 2 + 16;
                    return (
                        <div
                            className="pointer-events-none absolute top-14 bottom-20 z-[90] flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col @max-[1040px]:bottom-36"
                            style={{ width: panelWidth, left: `clamp(min(${sideInset}px, 50%), ${center}px, max(calc(100% - ${sideInset}px), 50%))`, visibility: pendingConnectionCreate || nodeCreatePosition ? "hidden" : undefined }}
                        >
                            <div aria-hidden className="min-h-0" style={{ height: Math.max(0, top - 56) }} />
                            <motion.div key={panelNode.id} initial={reducedMotion ? false : { opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.16, ease: "easeOut" }} className="pointer-events-auto max-h-full shrink-0 overflow-y-auto rounded-[var(--r-lg)] shadow-[var(--shadow-lg)] [--intx-panel-composer:clamp(4rem,9dvh,6rem)]" data-node-panel={panelNode.id}>
                                {renderNodePanel(panelNode)}
                            </motion.div>
                        </div>
                    );
                })()}
                {nodeCreatePosition && (
                    <NodeCreateMenu
                        dockAnchor={Boolean(nodeCreateDockAnchor)}
                        position={{
                            x: Math.max(8, Math.min(size.width - 248, nodeCreateDockAnchor?.x ?? viewport.x + nodeCreatePosition.x * viewport.k)),
                            y: nodeCreateDockAnchor?.y ?? Math.max(8, Math.min(size.height - 340, viewport.y + nodeCreatePosition.y * viewport.k)),
                        }}
                        onCreate={(type) => {
                            createNode(type, nodeCreatePosition);
                        }}
                        onUpload={() => handleUploadRequest(undefined, nodeCreatePosition)}
                        onOpenAssets={() => {
                            assetPickerPositionRef.current = nodeCreatePosition;
                            setAssetPickerOpen(true);
                        }}
                        onOpenHistory={() => setGenerationHistoryOpen(true)}
                        onOpenStoryboard={() => setStoryboardOpen(true)}
                        onClose={() => { setNodeCreatePosition(null); restoreCanvasFocus(); }}
                    />
                )}


                <div
                    className="pointer-events-none absolute inset-0 z-[80] flex items-center justify-center transition-opacity duration-200 ease-out"
                    style={{ background: `color-mix(in srgb, ${theme.canvas.background} 76%, transparent)`, opacity: showHoverPreview ? 1 : 0 }}
                >
                    <div
                        className="flex flex-col overflow-hidden rounded-2xl border transition-transform duration-200 ease-out"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, boxShadow: "0 24px 60px rgba(0,0,0,.32)", transform: showHoverPreview ? "scale(1)" : "scale(0.95)" }}
                    >
                        {retainedPreview ? (
                            <>
                                <div className="max-w-full truncate px-3.5 py-2 text-sm font-medium" style={{ color: theme.node.text }}>
                                    {retainedPreview.title || t(retainedPreview.video ? "assets.kinds.video" : "assets.kinds.image")}
                                </div>
                                <div className="overflow-hidden" style={{ width: retainedPreview.width, height: retainedPreview.height }}>
                                    {retainedPreview.video ? <video src={retainedPreview.src} muted playsInline preload="metadata" className="size-full object-contain" /> : <img src={retainedPreview.src} alt={retainedPreview.title} className="size-full object-contain" />}
                                </div>
                            </>
                        ) : null}
                    </div>
                </div>

                <CanvasNodeHoverToolbar
                    node={(isNodeDragging && Boolean(dragPreview)) || isNodeResizing || nodeSettingsPopoverOpen || Boolean(referencePickerNodeId) || expandedBatchNodeIds.has(toolbarNode?.id || "") || isEmptyContentToolbarNode || isMediaGeneratingToolbarNode || (Boolean(dialogNodeId) && !activeDialogIsMediaResult && Boolean(toolbarNode && isBuiltinType(toolbarNode.type))) ? null : toolbarNode}
                    panelNodeId={dialogNodeId}
                    viewport={viewport}
                    onKeep={handleNodeHoverStart}
                    onLeave={handleNodeHoverEnd}
                    onConfigureToolsOpenChange={(open, nodeId) => {
                        nodeHoverSuspendedRef.current = open;
                        // 关掉后指针多半停在弹窗原来的位置（不在节点上），补一次判定，免得悬浮栏挂在节点上不走
                        if (!open) window.setTimeout(() => { // 等弹窗关完再收悬浮栏，否则弹窗会被提前卸载、afterClose 不触发，焦点掉回 body
                            const bar = document.querySelector("[data-node-toolbar]"); // 焦点还在悬浮栏上就先留着，读屏/键盘用户不该被抽走落点
                            if (!document.querySelector("[data-node-toolbar]:hover, [data-node-id]:hover") && !bar?.contains(document.activeElement)) setHoveredNodeId((current) => (current === nodeId ? null : current));
                        }, 450);
                    }}
                    extraTools={toolbarNode ? buildNodeToolbarItems(toolbarNode) : undefined}
                    onInfo={(node) => setInfoNodeId(node.id)}
                    onDecreaseFont={(node) => handleFontSizeChange(node.id, Math.max(10, (node.metadata?.fontSize || 14) - 2))}
                    onIncreaseFont={(node) => handleFontSizeChange(node.id, Math.min(32, (node.metadata?.fontSize || 14) + 2))}
                    onToggleDialog={(node) => {
                        setSelectedNodeIds(new Set([node.id]));
                        setSelectedConnectionId(null);
                        setDialogNodeId((current) => (current === node.id ? null : node.id));
                    }}
                    onGenerateImage={generateImageFromTextNode}
                    onUpload={(node) => handleUploadRequest(node.id)}
                    onDownload={downloadNodeImage}
                    onOpenVersions={(node) => setVersionCompareRootId(compareGroupRootIdOf(node))}
                    onSaveAsset={(node) => void saveNodeAsset(node)}
                    onMaskEdit={(node) => setMaskEditNodeId(node.id)}
                    onCrop={(node) => setCropNodeId(node.id)}
                    onSplit={(node) => setSplitNodeId(node.id)}
                    onUpscale={(node) => setUpscaleNodeId(node.id)}
                    onSuperResolve={(node) => setSuperResolveNodeId(node.id)}
                    onAngle={(node) => setAngleNodeId(node.id)}
                    onPreset={(node) => setPresetNodeId(node.id)}
                    onViewImage={handleNodeViewImage}
                    onReversePrompt={createImageReversePromptNodes}
                    onRetry={(node) => void handleRetryNode(node)}
                    onToggleFreeResize={(node) => toggleNodeFreeResize(node.id)}
                    onDuplicate={(node) => duplicateNode(node.id)} onDelete={(node) => deleteNodes(new Set([node.id]))}
                    onUngroup={(node) => ungroupSelection(new Set([node.id]))}
                />

                {hasMultipleSelectedNodes && !selectionBox ? (
                    <CanvasSelectionToolbar
                        nodes={dragPreview ? selectedNodes.map((node) => displayNodeById.get(node.id) ?? node) : selectedNodes}
                        viewport={viewport}
                        showToolbar={!isNodeDragging && !isNodeResizing}
                        canGroup={canGroupSelection}
                        canUngroup={canUngroupSelection}
                        onGroup={groupSelection}
                        onUngroup={ungroupSelection}
                        onAlign={alignSelection}
                        onDistribute={distributeSelection}
                        onSaveWorkflow={() => void saveWorkflow()}
                        allLocked={selectedNodes.length > 0 && selectedNodes.every((item) => Boolean(item.metadata?.locked))}
                        onReferenceToAgent={() => referenceNodesToAgent(selectedNodes)}
                        onCopySelection={copySelectedNodes}
                        onToggleLock={() => { const unlock = selectedNodes.every((item) => Boolean(item.metadata?.locked)); selectedNodes.forEach((item) => { if (Boolean(item.metadata?.locked) === unlock) toggleNodeLock(item.id); }); }}
                        onDeleteSelection={() => deleteNodes(new Set(selectedNodeIds))}
                    />
                ) : null}

                {!focusMode ? <CanvasToolbar
                    selectedCount={selectedNodeIds.size}
                    canvasTool={canvasTool}
                    addMenuActive={Boolean(nodeCreatePosition)}
                    onFocusSelected={focusSelectedNode}
                    onFitCanvas={fitCanvasViewport}
                    canUndo={historyState.canUndo}
                    canRedo={historyState.canRedo}
                    backgroundMode={backgroundMode}
                    snapToGrid={snapToGrid}
                    showImageInfo={showImageInfo}
                    gridSpotlight={gridSpotlight}
                    onOpenCreateMenu={(event) => {
                        if (referencePickerNodeId) return;
                        const rect = containerRef.current?.getBoundingClientRect();
                        if (!rect) return;
                        setContextMenu(null);
                        cancelPendingConnectionCreate();
                        const button = event.currentTarget.getBoundingClientRect();
                        setNodeCreateDockAnchor({ x: button.left - rect.left, y: rect.bottom - button.top + 12 });
                        setNodeCreatePosition(nodeCreatePosition ? null : getCanvasCenter());
                    }}
                    onOpenAssets={() => { assetPickerPositionRef.current = null; setAssetPickerOpen(true); }}
                    onOpenHistory={() => setGenerationHistoryOpen(true)}
                    onAddGroup={() => createNode(CanvasNodeType.Group)}
                    onAddExtensionNode={(type) => createNode(type)}
                    onUndo={undoCanvas}
                    onRedo={redoCanvas}
                    onDelete={() => deleteNodes(new Set(selectedNodeIds))}
                    onClear={() => setClearConfirmOpen(true)}
                    onCanvasToolChange={setCanvasTool}
                    onBackgroundModeChange={setBackgroundMode}
                    onSnapToGridChange={(enabled) => {
                        window.localStorage.setItem("canvas:snap-to-grid", enabled ? "1" : "0");
                        setSnapToGrid(enabled);
                    }}
                    onShowImageInfoChange={setShowImageInfo}
                    onGridSpotlightChange={(enabled) => { try { window.localStorage.setItem("canvas:grid-spotlight", enabled ? "1" : "0"); } catch {} setGridSpotlight(enabled); }}
                /> : null}

                {isMiniMapOpen ? <Minimap nodes={displayNodes} selectedNodeIds={selectedNodeIds} viewport={viewport} viewportSize={size} onViewportChange={setViewport} /> : null}
                <CanvasNodeSearchLayer nodes={nodes} onSelectNode={focusNode} />

                {!focusMode ? <CanvasZoomControls
                    canvasImages={nodes.filter((node) => node.type === CanvasNodeType.Image && Boolean(node.metadata?.content || node.metadata?.images?.length))}
                    onFocusImage={focusNode}
                    scale={viewport.k}
                    onScaleChange={setZoomScale}
                    onReset={resetViewport} onFitCanvas={fitCanvasViewport} snapToGrid={snapToGrid} onSnapToGridChange={(enabled) => { window.localStorage.setItem("canvas:snap-to-grid", enabled ? "1" : "0"); setSnapToGrid(enabled); }} onEnterFocusMode={() => setFocusMode(true)}
                    showConnections={showConnections}
                    onToggleConnections={() => setShowConnections((value) => !value)}
                    isMiniMapOpen={isMiniMapOpen}
                    onToggleMiniMap={() => setIsMiniMapOpen((value) => !value)}
                    onInsertAsset={handleAssetInsert}
                    onOpenAssets={() => {
                        assetPickerPositionRef.current = null;
                        setAssetPickerOpen(true);
                    }}
                /> : null}

                {contextMenu?.type === "canvas" ? (
                    <CanvasBackgroundContextMenu
                        menu={contextMenu}
                        canPaste={Boolean(clipboardRef.current || navigator.clipboard)}
                        canUndo={historyState.canUndo}
                        canRedo={historyState.canRedo}
                        onClose={() => setContextMenu(null)}
                        onAdd={() => {
                            setNodeCreateDockAnchor(null);
                            setNodeCreatePosition(contextMenu.position);
                        }}
                        onCreateNode={(type) => createNode(type, contextMenu.position)}
                        onOpenAssets={() => {
                            assetPickerPositionRef.current = contextMenu.position;
                            setAssetPickerOpen(true);
                        }}
                        onUpload={() => handleUploadRequest(undefined, contextMenu.position)}
                        onUndo={undoCanvas}
                        onRedo={redoCanvas}
                        onPaste={() => {
                            const graph = clipboardRef.current;
                            if (graph) insertSubgraph(graph, true, contextMenu.position);
                            else void pasteSystemClipboard(contextMenu.position).catch(() => message.warning(t("canvas.contextMenu.clipboardUnavailable")));
                        }}
                    />
                ) : contextMenu ? (
                    <CanvasNodeContextMenu
                        menu={contextMenu}
                        selectedCount={selectedNodeIds.size}
                        canCaptureVideoFrame={contextMenuNode?.type === CanvasNodeType.Video && Boolean(contextMenuNode.metadata?.content)}
                        canExtractAudio={contextMenuNode?.type === CanvasNodeType.Video && Boolean(contextMenuNode.metadata?.content)}
                        canGroup={contextMenu.type === "node" && canGroupSelection}
                        canUngroup={contextMenu.type === "node" && canUngroupSelection}
                        nodeLocked={Boolean(contextMenuNode?.metadata?.locked)}
                        onClose={() => setContextMenu(null)}
                        onCaptureVideoFrame={(position) => {
                            if (contextMenu.type !== "node") return;
                            void captureVideoNodeFrame(contextMenu.nodeId, position);
                        }}
                        onExtractAudio={() => {
                            if (contextMenu.type !== "node") return;
                            void extractAudioNode(contextMenu.nodeId);
                        }}
                        onDuplicate={() => {
                            if (contextMenu.type !== "node") return;
                            duplicateNode(contextMenu.nodeId);
                            setContextMenu(null);
                        }}
                        onCopySelection={copySelectedNodes}
                        onReferenceToAgent={() => contextMenu.type === "node" && referenceNodesToAgent(selectedNodeIds.has(contextMenu.nodeId) ? selectedNodes : contextMenuNode ? [contextMenuNode] : [])}
                        onGroup={groupSelection}
                        onUngroup={ungroupSelection}
                        onToggleLock={() => {
                            if (contextMenu.type !== "node") return;
                            toggleNodeLock(contextMenu.nodeId);
                            setContextMenu(null);
                        }}
                        onDelete={() => {
                            if (contextMenu.type === "node") {
                                deleteNodes(selectedNodeIds.has(contextMenu.nodeId) ? new Set(selectedNodeIds) : new Set([contextMenu.nodeId]));
                            } else {
                                deleteConnection(contextMenu.connectionId);
                            }
                            setContextMenu(null);
                        }}
                    />
                ) : null}

                <ComfySyncBridge onInsertOutput={(item) => handleAssetInsert(item.kind === "video" ? { kind: "video", url: item.dataUrl, storageKey: item.storageKey, title: item.title } : { kind: "image", dataUrl: item.dataUrl, title: item.title })} />
                <input ref={workflowInputRef} type="file" accept=".zip" className="hidden" onChange={(event) => void importWorkflow(event)} />
                <CanvasAddMediaModal open={Boolean(addMediaTarget)} replacingNode={Boolean(addMediaTarget?.nodeId)} onConfirm={handleAddMediaConfirm} onClose={() => setAddMediaTarget(null)} />

                <CanvasProjectModals
                    nodes={nodes}
                    infoNode={infoNode}
                    onCloseInfo={() => setInfoNodeId(null)}
                    pluginManagerOpen={pluginManagerOpen}
                    onClosePluginManager={() => setPluginManagerOpen(false)}
                    cropNode={cropNode}
                    onCloseCrop={() => setCropNodeId(null)}
                    onConfirmCrop={(node, crop) => void cropImageNode(node, crop)}
                    maskEditNode={maskEditNode}
                    onCloseMaskEdit={() => setMaskEditNodeId(null)}
                    onConfirmMaskEdit={(node, payload) => void maskEditImageNode(node, payload)}
                    splitNode={splitNode}
                    onCloseSplit={() => setSplitNodeId(null)}
                    onConfirmSplit={(node, params) => void splitImageNode(node, params)}
                    upscaleNode={upscaleNode}
                    onCloseUpscale={() => setUpscaleNodeId(null)}
                    onConfirmUpscale={(node, params) => void upscaleImageNode(node, params)}
                    superResolveNode={superResolveNode}
                    superResolveConfig={superResolveConfig}
                    superResolveCost={superResolveCost}
                    onCloseSuperResolve={() => setSuperResolveNodeId(null)}
                    onConfirmSuperResolve={(node, payload) => void superResolveImageNode(node, payload)}
                    onOpenConfigDialog={() => openConfigDialog(true)}
                    angleNode={angleNode}
                    onCloseAngle={() => setAngleNodeId(null)}
                    onConfirmAngle={(node, params) => void generateAngleNode(node, params)}
                    pendingAgentPlan={pendingAgentPlan}
                    pendingAgentCost={pendingAgentCost}
                    onCancelAgentPlan={() => setPendingAgentPlan(null)}
                    onConfirmAgentPlan={() => {
                        const run = pendingAgentPlan?.proceed;
                        setPendingAgentPlan(null);
                        run?.();
                    }}
                    presetNode={presetNode}
                    onClosePreset={() => setPresetNodeId(null)}
                    onConfirmPreset={(node, id, model) => void generatePresetNode(node, id, model)}
                    previewNode={previewNode}
                    previewContent={previewContent}
                    onClosePreview={() => setPreviewNodeId(null)}
                    clearConfirmOpen={clearConfirmOpen}
                    onCancelClear={() => setClearConfirmOpen(false)}
                    onConfirmClear={clearCanvas}
                    assetPickerOpen={assetPickerOpen}
                    onInsertAssets={async (payloads) => {
                        await insertAssets(payloads, assetPickerPositionRef.current ?? undefined);
                        setAssetPickerOpen(false);
                    }}
                    onCloseAssetPicker={() => setAssetPickerOpen(false)}
                    generationHistoryOpen={generationHistoryOpen}
                    onCloseGenerationHistory={() => setGenerationHistoryOpen(false)}
                    onFocusNode={focusNode}
                    onViewNodeImage={handleNodeViewImage}
                    onArchiveHistoryOutput={(node, imageId) => void archiveHistoryOutput(node, imageId)}
                    onInsertHistoryOutput={(node, imageId) => {
                        const output = historyOutput(node, imageId);
                        if (!output?.metadata?.content) return;
                        const { content, storageKey, naturalWidth, naturalHeight } = output.metadata;
                        handleAssetInsert(
                            output.type === CanvasNodeType.Video
                                ? { kind: "video", url: content, storageKey, title: output.title, width: naturalWidth || output.width, height: naturalHeight || output.height }
                                : { kind: "image", dataUrl: content, storageKey, title: output.title },
                        );
                        setGenerationHistoryOpen(false);
                    }}
                    versionCompareRootId={versionCompareRootId}
                    versionCompareVersions={versionCompareVersions}
                    onCloseVersionCompare={() => setVersionCompareRootId(null)}
                    onSetPrimaryMediaVersion={(nodeId) => setNodes((prev) => setPrimaryMediaVersion(prev, nodeId))}
                    onAdoptPrimaryMediaVersion={(nodeId) => {
                        const result = adoptPrimaryMediaVersion(nodes, connections, nodeId);
                        setNodes(result.nodes);
                        setConnections(result.connections);
                        setSelectedNodeIds(new Set([result.adoptedNodeId]));
                        setVersionCompareRootId(null);
                        if (result.removedCount > 0) {
                            message.success(t("canvas.versionCompare.adoptedToast", { count: result.removedCount }));
                        }
                    }}
                />
                </div>
            </section>
        </main>
    );
}
