import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { MessageInstance } from "antd/es/message/interface";
import type { TFunction } from "i18next";
import { Group, Video } from "lucide-react";
import { ComfyImageTaskFailed, isLocalComfyImageWorkflow, requestImageQuestion, requestSingleImage, submitComfyImageTask, waitForComfyImageTask } from "@/services/api/image";
import { browserTaskLog, loadTaskLog, runImageSlots, useTaskLogStore } from "@/services/generation";
import { requestAudioGeneration, storeGeneratedAudio } from "@/services/api/audio";
import { createVideoGenerationTask, isVideoTaskFailed, storeGeneratedVideo, waitForVideoGenerationTask } from "@/services/api/video";
import { findChannelModelPricing, modelOptionLabel, modelWorkflowOf, resolveModelRequestConfig, resolveModelScript, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { ensureImagePreview, uploadImage } from "@/services/image-storage";
import { nanoid } from "nanoid";
import { fitNodeSize, nodeSizeFromRatio } from "@/lib/canvas/canvas-node-size";
import type { CanvasGenerateNode } from "@/lib/canvas/agent-generation-card";
import { NODE_DEFAULT_SIZE } from "@/constant/canvas";
import { buildNodeGenerationContext, buildNodeResponseMessages, hydrateNodeGenerationContext } from "@/components/canvas/canvas-node-generation";
import { appendGeneratedNodeVersion, archiveNodeBeforeRegenerate, restoreNodeVersionOnFailure } from "@/domain/node/node-versions";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { missingWorkflowImageSlots } from "@/domain/comfyui/workflow-compiler";
import { missingWorkflowFields, placeCanvasSubgraph, readCanvasWorkflow, selectWorkflow, type CanvasSubgraph } from "@/lib/canvas/canvas-workflow";
import { applyNodeConfigPatch, audioMetadata, buildAudioGenerationMetadata, buildImageGenerationMetadata, createCanvasNode, imageMetadata, videoMetadata } from "@/lib/canvas/canvas-node-factory";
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
import { getNodeDefinition, isBuiltinNodeType as isBuiltinType, useNodeRegistryVersion } from "@/lib/canvas/node-registry";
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
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

const VIDEO_NODE_MAX_WIDTH = 420;
const VIDEO_NODE_MAX_HEIGHT = 420;
const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

type UseCanvasGenerationParams = {
    projectId: string;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    connectionsRef: MutableRefObject<CanvasConnection[]>;
    stoppedNodeIdsRef: MutableRefObject<Set<string>>;
    chainRunRef: MutableRefObject<AbortController | null>;
    generateNodeRef: MutableRefObject<CanvasGenerateNode | null>;
    size: { width: number; height: number };
    effectiveConfig: AiConfig;
    isAiConfigReady: (config: AiConfig, model: string) => boolean;
    openConfigDialog: (open?: boolean) => void;
    updateProject: ReturnType<typeof useCanvasStore.getState>["updateProject"];
    message: MessageInstance;
    t: TFunction;
    startGenerationRequest: (targetNodeId: string, originNodeId: string, runningId?: string, controller?: AbortController) => AbortController;
    finishGenerationRequest: (targetNodeId: string, controller: AbortController) => void;
    completeComfyImageNode: (nodeId: string, config: AiConfig, taskId: string, signal: AbortSignal) => Promise<CanvasNodeImage>;
    pollComfyImageNode: (node: CanvasNodeData) => Promise<void>;
    completeVideoNodeTask: (
        nodeId: string,
        config: Parameters<typeof buildGenerationConfig>[0],
        prompt: string,
        images: Parameters<typeof createVideoGenerationTask>[2],
        signal: AbortSignal,
        extra?: CanvasNodeData["metadata"],
        videos?: ReferenceVideo[],
        audios?: ReferenceAudio[],
    ) => Promise<void>;
    pollVideoNodeTask: (node: CanvasNodeData) => Promise<void>;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setConnections: Dispatch<SetStateAction<CanvasConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setRunningNodeId: Dispatch<SetStateAction<string | null>>;
    setExpandedBatchNodeIds: Dispatch<SetStateAction<Set<string>>>;
};

export function useCanvasGeneration(params: UseCanvasGenerationParams) {
    const {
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
    } = params;

    const handleGenerateNode = useCallback<CanvasGenerateNode>(
        async (nodeId, mode, prompt, observer) => {
            if (chainRunRef.current) return;
            const sourceNode = nodesRef.current.find((node) => node.id === nodeId);
            if (sourceNode && hasResumableImageTask(sourceNode)) {
                await pollComfyImageNode(sourceNode);
                return;
            }
            if (sourceNode?.metadata?.retryBlocked) {
                message.warning(t("canvas.node.retryBlockedHint"));
                return;
            }
            const generationConfig = buildGenerationConfig(effectiveConfig, sourceNode, mode);
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                message.warning(t("workbench.configFirst")); // 只弹配置窗口时，看不出是点「生成」触发的。
                return openConfigDialog(true);
            }
            const missing = missingWorkflowFields(modelWorkflowOf(generationConfig, generationConfig.model), generationConfig.workflowValues?.[generationConfig.model]); // 必填项没填就提交，后端只会回一句网关错误，先点名缺哪个
            if (missing.length) return void message.warning(t("settingsPanels.workflow.requiredField", { field: missing.map((key) => t(`settingsPanels.workflow.fieldLabels.${key}`, { defaultValue: key })).join("、") }));

            // useBuiltinPanel.writeBackToSelf reuses built-in generation while writing the result back to the plugin node.
            // Image mode currently supports display-only nodes such as panoramas, with a useBuiltinPanel.promptPrefix.
            const builtinPanel = sourceNode ? getNodeDefinition(sourceNode.type)?.useBuiltinPanel : undefined;
            if (sourceNode && builtinPanel?.writeBackToSelf && builtinPanel.mode === "image") {
                const scene = prompt.trim();
                if (!scene) return;
                setRunningNodeId(nodeId);
                const controller = startGenerationRequest(nodeId, nodeId, nodeId);
                observer?.onTarget(nodeId);
                setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, prompt: scene, status: NODE_STATUS_LOADING, errorDetails: undefined } } : node)));
                try {
                    const fullPrompt = (builtinPanel.promptPrefix || "") + scene;
                    const context = await hydrateNodeGenerationContext(buildNodeGenerationContext(nodeId, nodesRef.current, connectionsRef.current, fullPrompt));
                    const refs = context.referenceImages;
                    const image = await requestSingleImage({ ...generationConfig, count: "1" }, context.prompt, refs, { signal: controller.signal, onProgress: (p) => setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, metadata: { ...n.metadata, generationProgress: p } } : n))) });
                    const uploaded = await uploadImage(image.dataUrl, { signal: controller.signal });
                    setNodes((prev) =>
                        prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, ...imageMetadata(uploaded), prompt: scene, model: generationConfig.model, status: NODE_STATUS_SUCCESS, errorDetails: undefined } } : node)),
                    );
                    observer?.onSettled({ status: "success", preview: { storageKey: uploaded.storageKey, url: uploaded.url } });
                    setDialogNodeId(null);
                } catch (error) {
                    if (!isGenerationCanceled(error)) {
                        const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                        observer?.onSettled({ status: "error", error: errorDetails });
                        message.error(errorDetails);
                        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined } } : node)));
                    } else observer?.onSettled({ status: "stopped" });
                } finally {
                    finishGenerationRequest(nodeId, controller);
                }
                return;
            }

            setRunningNodeId(nodeId);
            const overwriteExisting = effectiveConfig.nodeRegenerateBehavior === "overwrite";
            const runController = startGenerationRequest(nodeId, nodeId, nodeId);
            const sourceTextContent = sourceNode?.type === CanvasNodeType.Text ? sourceNode.metadata?.content?.trim() || "" : "";
            const editingTextNode = mode === "text" && Boolean(sourceTextContent);
            const generationConnections = connectionsRef.current;
            const generationContext = await hydrateNodeGenerationContext(
                buildNodeGenerationContext(nodeId, nodesRef.current, generationConnections, editingTextNode ? t("canvas.projectPage.editTextPrompt", { source: sourceTextContent, prompt }) : prompt),
            );
            const effectivePrompt = generationContext.prompt.trim();
            if (runController.signal.aborted) {
                observer?.onSettled({ status: "stopped" });
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId(null);
                return;
            }
            if (!effectivePrompt && (mode === "text" || mode === "audio")) {
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId(null);
                return;
            }
            let pendingChildIds: string[] = [];

            try {
                if (mode === "image") {
                    const imageTaskId = isLocalComfyImageWorkflow(generationConfig) ? `image_${nanoid()}` : undefined;
                    const count = getGenerationCount(generationConfig.count);
                    const isImageNode = sourceNode?.type === CanvasNodeType.Image;
                    const isEmptyImageNode = isImageNode && !sourceNode?.metadata?.content;
                    const reuseImageNode = isImageNode && (overwriteExisting || isEmptyImageNode);
                    const imageArchive = reuseImageNode ? archiveNodeBeforeRegenerate(sourceNode, nanoid()) : null;
                    const preserveWorkflowReferences = Boolean(modelWorkflowOf(generationConfig, generationConfig.model) && generationContext.referenceImages.length);
                    const sourceReference =
                        isImageNode && sourceNode?.metadata?.content && !overwriteExisting && !preserveWorkflowReferences
                            ? [{ id: sourceNode.id, name: `${sourceNode.title || sourceNode.id}.png`, type: sourceNode.metadata.mimeType || "image/png", dataUrl: sourceNode.metadata.content, storageKey: sourceNode.metadata.storageKey }]
                            : [];
                    const referenceImages = [...new Map([...sourceReference, ...generationContext.referenceImages].map((image) => [image.id, image])).values()];
                    const missingImages = missingWorkflowImageSlots(modelWorkflowOf(generationConfig, generationConfig.model), referenceImages.length);
                    if (missingImages.length) {
                        message.warning(t("settingsPanels.missingWorkflowImages", { fields: missingImages.join(", ") }));
                        return;
                    }
                    const generationType = referenceImages.length ? ("edit" as const) : ("generation" as const);
                    const generationMetadata = buildImageGenerationMetadata(generationType, generationConfig, count, referenceImages);
                    const parentSize = { width: sourceNode?.width || NODE_DEFAULT_SIZE[CanvasNodeType.Image].width, height: sourceNode?.height || NODE_DEFAULT_SIZE[CanvasNodeType.Image].height };
                    const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
                    const parentPosition = sourceNode?.position || { x: 0, y: 0 };
                    const rootId = reuseImageNode ? nodeId : nanoid();
                    const imageIds = Array.from({ length: count }, () => nanoid());
                    pendingChildIds = [rootId];
                    observer?.onTarget(rootId);
                    const rootNode: CanvasNodeData = {
                        id: rootId,
                        type: CanvasNodeType.Image,
                        title: effectivePrompt.slice(0, 32) || "Generated Image",
                        position: {
                            x: reuseImageNode ? parentPosition.x : parentPosition.x + parentSize.width + 96,
                            y: parentPosition.y + parentSize.height / 2 - imageConfig.height / 2,
                        },
                        width: reuseImageNode ? sourceNode?.width || imageConfig.width : imageConfig.width,
                        height: reuseImageNode ? sourceNode?.height || imageConfig.height : imageConfig.height,
                        metadata: {
                            ...(imageArchive?.versions.length ? { versions: imageArchive.versions, activeVersionId: imageArchive.activeVersionId } : {}),
                            prompt: effectivePrompt,
                            status: NODE_STATUS_LOADING,
                            generationProgress: undefined,
                            errorDetails: undefined,
                            retrySourceId: nodeId,
                            inputPrompt: prompt,
                            ...(preserveWorkflowReferences ? { composerContent: prompt } : {}),
                            images: imageIds.map((id) => ({ id, status: NODE_STATUS_LOADING, content: "", naturalWidth: 0, naturalHeight: 0, bytes: 0, mimeType: "" })),
                            primaryImageId: undefined,
                            ...generationMetadata,
                            imageTaskId,
                        },
                    };

                    const placeRoot = (prev: CanvasNodeData[]) => [
                        ...prev.map((node) =>
                            node.id === nodeId && reuseImageNode
                                ? {
                                      ...node,
                                      position: rootNode.position,
                                      width: rootNode.width,
                                      height: rootNode.height,
                                      title: rootNode.title,
                                      metadata: { ...node.metadata, ...rootNode.metadata, content: undefined, storageKey: undefined, naturalWidth: undefined, naturalHeight: undefined, bytes: undefined, mimeType: undefined, errorDetails: undefined },
                                  }
                                : node,
                        ),
                        ...(reuseImageNode ? [] : [rootNode]),
                    ];
                    // Copy the inputs in submission order so the child resolves the same image labels.
                    const rootConnections = reuseImageNode ? [] : preserveWorkflowReferences
                        ? generationConnections.filter((edge) => edge.toNodeId === nodeId).map((edge) => ({ id: nanoid(), fromNodeId: edge.fromNodeId, toNodeId: rootId }))
                        : [{ id: nanoid(), fromNodeId: nodeId, toNodeId: rootId }];
                    const withRootConnections = (prev: CanvasConnection[]) => rootConnections.length ? [...prev, ...rootConnections] : prev;
                    if (imageTaskId) {
                        const nextNodes = placeRoot(nodesRef.current);
                        const nextConnections = withRootConnections(connectionsRef.current);
                        nodesRef.current = nextNodes;
                        connectionsRef.current = nextConnections;
                        setNodes(nextNodes);
                        setConnections(nextConnections);
                    } else {
                        setNodes(placeRoot);
                        if (rootConnections.length) setConnections(withRootConnections);
                    }
                    setSelectedNodeIds(new Set([nodeId]));
                    setSelectedConnectionId(null);
                    setDialogNodeId(nodeId);

                    const controller = rootId === nodeId ? runController : startGenerationRequest(rootId, nodeId, nodeId, runController);
                    if (imageTaskId) {
                        try {
                            const store = useCanvasStore.getState();
                            store.updateProject(projectId, { nodes: nodesRef.current, connections: connectionsRef.current });
                            await store.confirmSave();
                            controller.signal.throwIfAborted();
                            await submitComfyImageTask(generationConfig, imageTaskId, effectivePrompt, referenceImages, controller.signal);
                            const output = await completeComfyImageNode(rootId, generationConfig, imageTaskId, controller.signal);
                            observer?.onSettled({ status: "success", preview: { storageKey: output.storageKey, url: output.content } });
                        } finally {
                            if (rootId !== nodeId) finishGenerationRequest(rootId, controller);
                        }
                        return;
                    }
                    let hasFailure = false;
                    let hasConfirm = false;
                    let firstError = "";
                    let firstOutput: CanvasNodeImage | undefined;
                    await runImageSlots({
                        count: imageIds.length,
                        submit: async (index) => {
                            const imageId = imageIds[index];
                            const image = await requestSingleImage({ ...generationConfig, count: "1" }, effectivePrompt, referenceImages, { signal: controller.signal, onProgress: (p) => setNodes((prev) => prev.map((n) => (n.id === rootId ? { ...n, metadata: { ...n.metadata, generationProgress: p } } : n))) });
                            const uploaded = await uploadImage(image.dataUrl, { signal: controller.signal });
                            const imageSize = fitNodeSize(uploaded.width, uploaded.height, imageConfig.width, imageConfig.height);
                            const item: CanvasNodeImage = { id: imageId, status: NODE_STATUS_SUCCESS, content: uploaded.url, storageKey: uploaded.storageKey, naturalWidth: uploaded.width, naturalHeight: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType };
                            setNodes((prev) =>
                                prev.map((node) => {
                                    if (node.id !== rootId) return node;
                                    const images = node.metadata?.images?.map((image) => (image.id === imageId ? item : image)) || [];
                                    if (node.metadata?.primaryImageId) return { ...node, metadata: { ...node.metadata, images } };
                                    const center = { x: node.position.x + node.width / 2, y: node.position.y + node.height / 2 };
                                    return {
                                        ...node,
                                        position: { x: center.x - imageSize.width / 2, y: center.y - imageSize.height / 2 },
                                        ...imageSize,
                                        metadata: {
                                            ...node.metadata,
                                            content: item.content,
                                            storageKey: item.storageKey,
                                            naturalWidth: item.naturalWidth,
                                            naturalHeight: item.naturalHeight,
                                            bytes: item.bytes,
                                            mimeType: item.mimeType,
                                            images,
                                            primaryImageId: imageId,
                                        },
                                    };
                                }),
                            );
                            return item;
                        },
                        onSettled: (outcome) => {
                            if (outcome.ok) {
                                firstOutput ??= outcome.image;
                                return;
                            }
                            if (isGenerationCanceled(outcome.error)) return;
                            const errorDetails = outcome.error instanceof Error ? outcome.error.message : t("canvas.projectPage.generationFailed");
                            if (!firstError) firstError = errorDetails;
                            hasFailure = true;
                            if (retryBlockedByError(outcome.error)) hasConfirm = true;
                            const imageId = imageIds[outcome.index];
                            setNodes((prev) => prev.map((node) => (node.id === rootId ? { ...node, metadata: { ...node.metadata, images: node.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails } : image)) } } : node)));
                        },
                    });
                    if (rootId !== nodeId) finishGenerationRequest(rootId, controller);
                    if (controller.signal.aborted) return observer?.onSettled({ status: "stopped" });
                    if (hasFailure) {
                        message.error(firstOutput ? t("canvas.projectPage.partialFailed") : firstError || t("canvas.projectPage.generationFailed"));
                    }
                    setNodes((prev) => prev.map((node) => {
                        if (node.id !== rootId) return node;
                        if (!firstOutput && node.metadata?.versions?.length) return restoreNodeVersionOnFailure(node);
                        const updated: CanvasNodeData = { ...node, metadata: { ...node.metadata, status: firstOutput ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: firstOutput ? undefined : firstError || t("canvas.projectPage.allFailed"), retryBlocked: firstOutput ? undefined : hasConfirm || undefined } };
                        return firstOutput ? appendGeneratedNodeVersion(updated, nanoid()) : updated;
                    }));
                    observer?.onSettled(firstOutput
                        ? { status: "success", partial: hasFailure, preview: { storageKey: firstOutput.storageKey, url: firstOutput.content } }
                        : { status: "error", error: firstError || t("canvas.projectPage.allFailed") });
                    return;
                }

                if (mode === "video") {
                    const spec = nodeSizeFromRatio(generationConfig.size, NODE_DEFAULT_SIZE[CanvasNodeType.Video].width, NODE_DEFAULT_SIZE[CanvasNodeType.Video].height) || NODE_DEFAULT_SIZE[CanvasNodeType.Video];
                    const isEmptyVideoNode = sourceNode?.type === CanvasNodeType.Video && !sourceNode.metadata?.content;
                    const reuseVideoNode = sourceNode?.type === CanvasNodeType.Video && (overwriteExisting || isEmptyVideoNode); const videoArchive = reuseVideoNode ? archiveNodeBeforeRegenerate(sourceNode, nanoid()) : null;
                    const videoId = reuseVideoNode ? nodeId : nanoid();
                    const parent = sourceNode?.position || { x: 0, y: 0 };
                    const videoNode: CanvasNodeData = {
                        id: videoId,
                        type: CanvasNodeType.Video,
                        title: effectivePrompt.slice(0, 32) || "Generated Video",
                        position: reuseVideoNode ? sourceNode.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y },
                        width: reuseVideoNode ? sourceNode.width : spec.width,
                        height: reuseVideoNode ? sourceNode.height : spec.height,
                        metadata: {
                            ...(videoArchive?.versions.length ? { versions: videoArchive.versions, activeVersionId: videoArchive.activeVersionId } : {}),
                            prompt: effectivePrompt,
                            status: NODE_STATUS_LOADING,
                            generationProgress: undefined,
                            errorDetails: undefined,
                            retrySourceId: nodeId,
                            inputPrompt: prompt,
                            model: generationConfig.model,
                            size: generationConfig.size,
                            seconds: generationConfig.videoSeconds,
                            vquality: generationConfig.vquality,
                            generateAudio: generationConfig.videoGenerateAudio,
                            watermark: generationConfig.videoWatermark,
                            videoMode: generationConfig.videoMode,
                            references: generationReferenceUrls(generationContext),
                        },
                    };
                    pendingChildIds = [videoId];
                    observer?.onTarget(videoId);
                    setNodes((prev) => reuseVideoNode ? prev.map((node) => (node.id === nodeId ? { ...node, ...videoNode } : node)) : [...prev, videoNode]);
                    if (!reuseVideoNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: videoId }]);
                    const controller = startGenerationRequest(videoId, nodeId, nodeId, runController);
                    try {
                        await completeVideoNodeTask(videoId, generationConfig, effectivePrompt, generationContext.referenceImages, controller.signal, {
                            size: generationConfig.size,
                            seconds: generationConfig.videoSeconds,
                            vquality: generationConfig.vquality,
                            generateAudio: generationConfig.videoGenerateAudio,
                            watermark: generationConfig.videoWatermark,
                            videoMode: generationConfig.videoMode,
                            references: generationReferenceUrls(generationContext),
                        }, generationContext.referenceVideos, generationContext.referenceAudios);
                        observer?.onSettled({ status: "success" });
                    } finally {
                        finishGenerationRequest(videoId, controller);
                    }
                    return;
                }

                if (mode === "audio") {
                    const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
                    const isEmptyAudioNode = sourceNode?.type === CanvasNodeType.Audio && !sourceNode.metadata?.content;
                    const reuseAudioNode = sourceNode?.type === CanvasNodeType.Audio && (overwriteExisting || isEmptyAudioNode); const audioArchive = reuseAudioNode ? archiveNodeBeforeRegenerate(sourceNode, nanoid()) : null;
                    const audioId = reuseAudioNode ? nodeId : nanoid();
                    const parent = sourceNode?.position || { x: 0, y: 0 };
                    const audioNode: CanvasNodeData = {
                        id: audioId,
                        type: CanvasNodeType.Audio,
                        title: effectivePrompt.slice(0, 32) || "Generated Audio",
                        position: reuseAudioNode ? sourceNode.position : { x: parent.x + (sourceNode?.width || spec.width) + 96, y: parent.y + ((sourceNode?.height || spec.height) - spec.height) / 2 },
                        width: reuseAudioNode ? sourceNode.width : spec.width,
                        height: reuseAudioNode ? sourceNode.height : spec.height,
                        metadata: { ...(audioArchive?.versions.length ? { versions: audioArchive.versions, activeVersionId: audioArchive.activeVersionId } : {}), prompt: effectivePrompt, status: NODE_STATUS_LOADING, errorDetails: undefined, retrySourceId: nodeId, inputPrompt: prompt, ...buildAudioGenerationMetadata(generationConfig) },
                    };
                    pendingChildIds = [audioId];
                    observer?.onTarget(audioId);
                    setNodes((prev) => reuseAudioNode ? prev.map((node) => (node.id === nodeId ? { ...node, ...audioNode } : node)) : [...prev, audioNode]);
                    if (!reuseAudioNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: audioId }]);
                    const controller = startGenerationRequest(audioId, nodeId, nodeId, runController);
                    try {
                        const audio = await storeGeneratedAudio(await requestAudioGeneration(generationConfig, effectivePrompt, { signal: controller.signal }), generationConfig.audioFormat);
                        setNodes((prev) => prev.map((node) => (node.id === audioId ? appendGeneratedNodeVersion({ ...node, metadata: { ...node.metadata, ...audioMetadata(audio), prompt: effectivePrompt, ...buildAudioGenerationMetadata(generationConfig) } }, nanoid()) : node)));
                        observer?.onSettled({ status: "success" });
                    } finally {
                        finishGenerationRequest(audioId, controller);
                    }
                    return;
                }

                const textCount = getGenerationCount(String(sourceNode?.metadata?.textCount || 1));
                const textConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Text];
                const parentSize = { width: sourceNode?.width || textConfig.width, height: sourceNode?.height || textConfig.height };
                const parentPosition = sourceNode?.position || { x: 0, y: 0 };
                const isEmptyTextNode = sourceNode?.type === CanvasNodeType.Text && !sourceTextContent;
                const reuseTextNode = sourceNode?.type === CanvasNodeType.Text && (overwriteExisting || isEmptyTextNode);
                const textArchive = reuseTextNode ? archiveNodeBeforeRegenerate(sourceNode, nanoid()) : null;
                const rootId = reuseTextNode ? nodeId : nanoid();
                const textIds = Array.from({ length: textCount }, () => nanoid());
                const rootNode: CanvasNodeData = {
                    id: rootId,
                    type: CanvasNodeType.Text,
                    title: effectivePrompt.slice(0, 32) || "Generated Text",
                    position: reuseTextNode ? sourceNode.position : { x: parentPosition.x + parentSize.width + 96, y: parentPosition.y + parentSize.height / 2 - textConfig.height / 2 },
                    width: reuseTextNode ? sourceNode.width : textConfig.width,
                    height: reuseTextNode ? sourceNode.height : textConfig.height,
                    metadata: {
                        ...(textArchive?.versions.length ? { versions: textArchive.versions, activeVersionId: textArchive.activeVersionId } : {}),
                        prompt: effectivePrompt,
                        status: NODE_STATUS_LOADING,
                        retrySourceId: nodeId,
                        inputPrompt: prompt,
                        fontSize: 14,
                        model: generationConfig.model,
                        reasoningEffort: generationConfig.reasoningEffort,
                        textCount,
                        texts: textIds.map((id) => ({ id, status: NODE_STATUS_LOADING, content: "" })),
                        primaryTextId: textIds[0],
                    },
                };
                pendingChildIds = [rootId];
                observer?.onTarget(rootId);
                setNodes((prev) =>
                    reuseTextNode
                        ? prev.map((node) => (node.id === nodeId ? { ...node, ...rootNode } : node))
                        : [...prev, rootNode],
                );
                if (!reuseTextNode) setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: nodeId, toNodeId: rootId }]);
                setSelectedNodeIds(new Set([nodeId]));
                setSelectedConnectionId(null);
                setDialogNodeId(nodeId);

                const controller = rootId === nodeId ? runController : startGenerationRequest(rootId, nodeId, nodeId, runController);
                const streamedTexts = new Map<string, string>(); // 流会晚于停止才收口，留一份每路最后收到的文本给收尾用
                const writeText = (textId: string, text: string, status?: CanvasNodeText["status"]) => {
                    const interrupted = stoppedNodeIdsRef.current.has(rootId); // true = 已按「已停止」收尾，这次写入跳过
                    if (!interrupted) setNodes((prev) =>
                        prev.map((node) =>
                            node.id === rootId
                                ? {
                                      ...node,
                                      metadata: {
                                          ...node.metadata,
                                          ...(node.metadata?.primaryTextId === textId ? { content: text } : {}),
                                          texts: node.metadata?.texts?.map((item) => (item.id === textId ? { ...item, content: text, ...(status && { status }) } : item)),
                                      },
                                  }
                                : node,
                        ),
                    );
                    return interrupted;
                };
                const results = await Promise.all(textIds.map(async (textId): Promise<CanvasNodeText | null> => {
                        let streamed = "";
                        try {
                            const answer = await requestImageQuestion(
                                generationConfig,
                                buildNodeResponseMessages({ ...generationContext, prompt: effectivePrompt }),
                                (text) => {
                                    streamedTexts.set(textId, (streamed = text));
                                    writeText(textId, text, NODE_STATUS_LOADING);
                                },
                                { signal: controller.signal },
                            );
                            const content = answer || streamed;
                            const interrupted = writeText(textId, content, stoppedNodeIdsRef.current.has(rootId) ? NODE_STATUS_ERROR : NODE_STATUS_SUCCESS);
                            return interrupted ? null : { id: textId, status: NODE_STATUS_SUCCESS, content } satisfies CanvasNodeText; // 停止后迟到的「成功」是半截，不进完成列表。
                        } catch (error) {
                            if (isGenerationCanceled(error)) return null;
                            const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                            setNodes((prev) => prev.map((node) => (node.id === rootId ? { ...node, metadata: { ...node.metadata, texts: node.metadata?.texts?.map((item) => (item.id === textId ? { ...item, status: NODE_STATUS_ERROR, errorDetails } : item)) } } : node)));
                            return { id: textId, status: NODE_STATUS_ERROR, content: "", errorDetails } satisfies CanvasNodeText;
                        }
                }));
                if (rootId !== nodeId) finishGenerationRequest(rootId, controller); // 停止打断的是等待不是文本：这条路也会走到，要按半截收尾
                const interrupted = stoppedNodeIdsRef.current.delete(rootId);
                const settled: CanvasNodeText[] = results.map((item, index) => item ?? { id: textIds[index], status: NODE_STATUS_ERROR, content: streamedTexts.get(textIds[index]) ?? "" }); // 停止那路以 null 收尾，半截只能按槽 id 取回
                const completedTexts = settled.flatMap((item) => { // 半截文本照样进列表（retry 要看到它），只挂「已停止」而不是完成
                    const kept = item.status === NODE_STATUS_SUCCESS ? item.content : streamedTexts.get(item.id)?.trim();
                    return kept ? [{ ...item, content: kept, status: interrupted ? NODE_STATUS_ERROR : item.status, errorDetails: interrupted ? t("canvas.projectPage.stopKeptPartial") : item.errorDetails }] : [];
                });
                const failedTexts = interrupted ? [] : settled.filter((item) => item.status === NODE_STATUS_ERROR);
                const firstText = completedTexts[0];
                if (completedTexts.length <= 1) setExpandedBatchNodeIds((current) => new Set([...current].filter((id) => id !== rootId)));
                if (failedTexts.length) message.error(firstText ? t("canvas.projectPage.partialTextFailed") : failedTexts[0]?.errorDetails || t("canvas.projectPage.generationFailed"));
                setNodes((prev) =>
                    prev.map((node) => {
                        if (node.id === rootId) {
                            const primaryText = completedTexts.find((text) => text.id === node.metadata?.primaryTextId) || firstText;
                            const updated: CanvasNodeData = { ...node, metadata: { ...node.metadata, content: primaryText?.content || "", texts: completedTexts, primaryTextId: primaryText?.id, status: primaryText ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: primaryText ? undefined : failedTexts[0]?.errorDetails || t("canvas.projectPage.generationFailed") } };
                            return primaryText ? appendGeneratedNodeVersion(updated, nanoid()) : updated;
                        }
                        return node;
                    }),
                );
                observer?.onSettled(interrupted || controller.signal.aborted ? { status: "stopped" } : firstText
                    ? { status: "success", partial: failedTexts.length > 0 }
                    : { status: "error", error: failedTexts[0]?.errorDetails || t("canvas.projectPage.generationFailed") });
            } catch (error) {
                if (isGenerationCanceled(error)) return observer?.onSettled({ status: "stopped" });
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                observer?.onSettled({ status: "error", error: errorDetails });
                message.error(errorDetails);
                setNodes((prev) => prev.map((node) => pendingChildIds.includes(node.id)
                    ? (node.metadata?.versions?.length ? restoreNodeVersionOnFailure(node) : {
                          ...node,
                          metadata: { ...node.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined, ...(error instanceof ComfyImageTaskFailed ? { imageTaskId: undefined } : {}), ...(isVideoTaskFailed(error) && node.type === CanvasNodeType.Video ? { videoTaskId: undefined } : {}) },
                      })
                    : node));
            } finally {
                finishGenerationRequest(nodeId, runController);
                setRunningNodeId((current) => current === nodeId ? null : current);
            }
        },
        [completeComfyImageNode, completeVideoNodeTask, effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, pollComfyImageNode, projectId, startGenerationRequest, t],
    );
    useEffect(() => {
        generateNodeRef.current = handleGenerateNode;
    }, [handleGenerateNode]);

    const handleRetryNode = useCallback(
        async (node: CanvasNodeData, imageId?: string) => {
            if (chainRunRef.current) return;
            if (hasResumableImageTask(node)) {
                await pollComfyImageNode(node);
                return;
            }
            if (hasResumableVideoTask(node)) {
                await pollVideoNodeTask(node);
                return;
            }
            // 这一单可能已经收单：重试等于新提交一张、再扣一次钱，旧单只能去任务中心核对任务号。
            if (node.metadata?.retryBlocked) {
                message.warning(t("canvas.node.retryBlockedHint"));
                return;
            }
            // 结果节点记录发起生成的源节点（没有记录时回退到直接上游），取它的模型/尺寸与上游参考。
            const retrySourceId = typeof node.metadata?.retrySourceId === "string" ? node.metadata.retrySourceId : undefined;
            const sourceId = retrySourceId || connectionsRef.current.find((connection) => connection.toNodeId === node.id)?.fromNodeId;
            const sourceNode = (sourceId ? nodesRef.current.find((item) => item.id === sourceId) : undefined) || node;
            const savedImageMetadata = node.type === CanvasNodeType.Image ? node.metadata : undefined;
            const hasSavedImageMetadata = Boolean(savedImageMetadata?.generationType);
            const generationConfig =
                hasSavedImageMetadata && savedImageMetadata
                    ? {
                          ...effectiveConfig,
                          model: savedImageMetadata.model || effectiveConfig.imageModel || effectiveConfig.model,
                          quality: savedImageMetadata.quality || effectiveConfig.quality,
                          size: savedImageMetadata.size || effectiveConfig.size,
                          background: savedImageMetadata.background ?? effectiveConfig.background,
                          count: "1",
                      }
                    : { ...buildGenerationConfig(effectiveConfig, sourceNode, node.type === CanvasNodeType.Text ? "text" : node.type === CanvasNodeType.Video ? "video" : node.type === CanvasNodeType.Audio ? "audio" : "image"), count: "1" };
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }

            const inputPrompt = typeof node.metadata?.inputPrompt === "string" ? node.metadata.inputPrompt : "";
            const context = hasSavedImageMetadata ? null : await hydrateNodeGenerationContext(buildNodeGenerationContext(sourceNode.id, nodesRef.current, connectionsRef.current, inputPrompt || node.metadata?.prompt || sourceNode.metadata?.prompt || ""));
            const prompt = (savedImageMetadata?.prompt || context?.prompt || "").trim();
            if (!prompt) {
                message.warning(t("canvas.projectPage.retryPromptMissing"));
                return;
            }
            const generationType = savedImageMetadata?.generationType;
            const useReferenceImages = generationType ? generationType === "edit" : Boolean(context?.referenceImages.length);
            const retryReferenceImages =
                hasSavedImageMetadata && savedImageMetadata ? await resolveMetadataReferences(savedImageMetadata) : useReferenceImages ? (context?.referenceImages.length ? context.referenceImages : sourceNodeReferenceImages(sourceNode)) : [];
            if (useReferenceImages && !retryReferenceImages) {
                message.error(t("canvas.projectPage.referenceMissing"));
                setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, status: item.metadata?.content ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR, errorDetails: item.metadata?.content ? undefined : t("canvas.projectPage.referenceMissing"), images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails: t("canvas.projectPage.referenceMissing") } : image)) } } : item)));
                return;
            }
            const retryImages = retryReferenceImages || [];

            const retryArchive = !imageId ? archiveNodeBeforeRegenerate(node, nanoid()) : null;
            setRunningNodeId(node.id);
            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, metadata: { ...item.metadata, ...(retryArchive?.versions.length ? { versions: retryArchive.versions, activeVersionId: retryArchive.activeVersionId } : {}), status: NODE_STATUS_LOADING, errorDetails: undefined, images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_LOADING, errorDetails: undefined } : image)) } } : item)));
            const controller = startGenerationRequest(node.id, sourceNode.id, node.id);

            try {
                if (node.type === CanvasNodeType.Text) {
                    if (!context) return;
                    let streamed = "";
                    const answer = await requestImageQuestion(
                        generationConfig,
                        buildNodeResponseMessages({ ...context, prompt }),
                        (text) => {
                            streamed = text;
                            setNodes((prev) => prev.map((item) => (item.id === node.id ? { ...item, type: CanvasNodeType.Text, metadata: { ...item.metadata, content: text, status: NODE_STATUS_LOADING } } : item)));
                        },
                        { signal: controller.signal },
                    );
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? appendGeneratedNodeVersion({ ...item, type: CanvasNodeType.Text, metadata: { ...item.metadata, content: answer || streamed, prompt, status: NODE_STATUS_SUCCESS } }, nanoid()) : item)));
                    return;
                }
                if (node.type === CanvasNodeType.Video) {
                    await completeVideoNodeTask(node.id, generationConfig, prompt, retryImages, controller.signal, {
                        size: generationConfig.size,
                        seconds: generationConfig.videoSeconds,
                        vquality: generationConfig.vquality,
                        generateAudio: generationConfig.videoGenerateAudio,
                        watermark: generationConfig.videoWatermark,
                        videoMode: generationConfig.videoMode,
                    }, context?.referenceVideos || [], context?.referenceAudios || []);
                    return;
                }
                if (node.type === CanvasNodeType.Audio) {
                    const audio = await storeGeneratedAudio(await requestAudioGeneration(generationConfig, prompt, { signal: controller.signal }), generationConfig.audioFormat);
                    setNodes((prev) => prev.map((item) => (item.id === node.id ? appendGeneratedNodeVersion({ ...item, metadata: { ...item.metadata, ...audioMetadata(audio), prompt, ...buildAudioGenerationMetadata(generationConfig) } }, nanoid()) : item)));
                    return;
                }

                const image = await requestSingleImage(generationConfig, prompt, useReferenceImages ? retryImages : [], { signal: controller.signal, onProgress: (p) => setNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, metadata: { ...n.metadata, generationProgress: p } } : n))) });
                const uploadedImage = await uploadImage(image.dataUrl, { signal: controller.signal });
                const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
                const retryImage: CanvasNodeImage = {
                    id: imageId || node.metadata?.primaryImageId || nanoid(),
                    status: NODE_STATUS_SUCCESS,
                    content: uploadedImage.url,
                    storageKey: uploadedImage.storageKey,
                    naturalWidth: uploadedImage.width,
                    naturalHeight: uploadedImage.height,
                    bytes: uploadedImage.bytes,
                    mimeType: uploadedImage.mimeType,
                };
                const generationMetadata = savedImageMetadata?.generationType
                    ? {
                          generationType: savedImageMetadata.generationType,
                          model: generationConfig.model,
                          size: generationConfig.size,
                          quality: generationConfig.quality,
                          ...(generationConfig.background ? { background: generationConfig.background } : {}),
                          count: savedImageMetadata.count || 1,
                          references: savedImageMetadata.references,
                      }
                    : buildImageGenerationMetadata(useReferenceImages ? "edit" : "generation", generationConfig, 1, retryImages);
                setNodes((prev) =>
                    prev.map((item) => {
                        if (item.id !== node.id) return item;
                        const makePrimary = !imageId || !item.metadata?.content;
                        const edge = imageId ? Math.max(item.width, item.height) : 0;
                        const imageSize = imageId && item.metadata?.freeResize ? { width: item.width, height: item.height } : imageId ? fitNodeSize(uploadedImage.width, uploadedImage.height, edge, edge) : fitNodeSize(uploadedImage.width, uploadedImage.height, imageConfig.width, imageConfig.height);
                        const nextItem: CanvasNodeData = {
                            ...item, type: CanvasNodeType.Image,
                            ...(makePrimary ? { width: imageSize.width, height: imageSize.height, ...(imageId ? { position: { x: item.position.x + item.width / 2 - imageSize.width / 2, y: item.position.y + item.height / 2 - imageSize.height / 2 } } : {}) } : {}),
                            metadata: { ...item.metadata, ...(makePrimary ? imageMetadata(uploadedImage) : { status: NODE_STATUS_SUCCESS }), images: item.metadata?.images?.map((current) => (current.id === retryImage.id ? retryImage : current)), primaryImageId: makePrimary ? retryImage.id : item.metadata?.primaryImageId, prompt, ...generationMetadata },
                        };
                        return !imageId ? appendGeneratedNodeVersion(nextItem, nanoid()) : nextItem;
                    }),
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
                                      status: item.metadata?.content ? NODE_STATUS_SUCCESS : NODE_STATUS_ERROR,
                                      errorDetails: item.metadata?.content ? undefined : errorDetails,
                                      retryBlocked: retryBlockedByError(error) || undefined,
                                      images: item.metadata?.images?.map((image) => (image.id === imageId ? { ...image, status: NODE_STATUS_ERROR, errorDetails } : image)),
                                      ...(isVideoTaskFailed(error) && item.type === CanvasNodeType.Video ? { videoTaskId: undefined } : {}),
                                  },
                              }
                            : item,
                    ),
                );
            } finally {
                finishGenerationRequest(node.id, controller);
                setRunningNodeId(null);
            }
        },
        [completeVideoNodeTask, effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, pollComfyImageNode, pollVideoNodeTask, startGenerationRequest, t],
    );

    const deleteBatchImage = useCallback((nodeId: string, imageId: string) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if ((node?.metadata?.images?.length || 0) <= 2) setExpandedBatchNodeIds((current) => new Set([...current].filter((id) => id !== nodeId)));
        setNodes((prev) =>
            prev.map((item) => {
                if (item.id !== nodeId) return item;
                const images = item.metadata?.images?.filter((image) => image.id !== imageId) || [];
                return { ...item, metadata: { ...item.metadata, images, count: images.length, primaryImageId: item.metadata?.primaryImageId === imageId ? images[0]?.id : item.metadata?.primaryImageId } };
            }),
        );
    }, []);

    const retryBatchImage = useCallback((node: CanvasNodeData, imageId: string) => void handleRetryNode(node, imageId), [handleRetryNode]);

    const generateImageFromTextNode = useCallback(
        (node: CanvasNodeData) => {
            const prompt = (node.metadata?.content || node.metadata?.prompt || "").trim();
            if (!prompt) {
                message.warning(t("canvas.projectPage.emptyTextImage"));
                return;
            }
            const sourceNode = nodesRef.current.find((item) => item.id === node.id);
            if (!sourceNode) return;
            const nextNodes = nodesRef.current.map((item) => (item.id === sourceNode.id ? { ...item, metadata: { ...item.metadata, content: prompt, prompt, status: NODE_STATUS_SUCCESS } } : item));
            nodesRef.current = nextNodes;
            setNodes(nextNodes);
            void handleGenerateNode(sourceNode.id, "image", prompt);
        },
        [handleGenerateNode, message, t],
    );


    return {
        handleGenerateNode,
        handleRetryNode,
        deleteBatchImage,
        retryBatchImage,
        generateImageFromTextNode,
    };
}
