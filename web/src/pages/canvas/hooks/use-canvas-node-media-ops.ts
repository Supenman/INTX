import { resolveReferenceImageModel } from "@/components/canvas/reference-model-select";
import { useCallback, type Dispatch, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import type { MessageInstance } from "antd/es/message/interface";
import type { TFunction } from "i18next";
import type { NavigateFunction } from "react-router-dom";
import type { CanvasProject } from "@/stores/canvas/use-canvas-store";
import type { Asset } from "@/stores/use-asset-store";
import type { useSaveFile } from "@/hooks/use-save-file";
import { Group, Video } from "lucide-react";
import { generateNodeImages } from "@/lib/canvas/comfy-image-runner";
import { findChannelModelPricing, modelOptionLabel, modelWorkflowOf, resolveModelRequestConfig, resolveModelScript, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { ensureImagePreview, uploadImage } from "@/services/image-storage";
import { uploadMediaFile, type UploadedFile } from "@/services/file-storage";
import { nanoid } from "nanoid";
import { getDataUrlByteSize, readImageMeta } from "@/lib/image-utils";
import { imageReferenceLabel } from "@/lib/image-reference-prompt";
import { useAssetStore } from "@/stores/use-asset-store";
import { archivedCanvasNodeIds, canvasNodeToAsset, importCanvasMediaToAssets } from "@/application/canvas/canvas-assets";
import { cropDataUrl, splitDataUrl, upscaleDataUrl } from "@/lib/canvas/canvas-image-data";
import { fitNodeSize, nodeSizeFromRatio } from "@/lib/canvas/canvas-node-size";
import { resolveImagePreset, type ImagePresetId } from "@/lib/canvas/image-presets";
import { captureVideoFrame, type VideoFramePosition } from "@/lib/canvas/canvas-video-frame";
import { extractVideoAudio } from "@/lib/canvas/extract-video-audio";
import { NODE_DEFAULT_SIZE } from "@/constant/canvas";
import type { CanvasImageAngleParams } from "@/components/canvas/canvas-node-angle-dialog";
import type { CanvasImageCropRect } from "@/components/canvas/canvas-node-crop-dialog";
import type { CanvasImageMaskEditPayload } from "@/components/canvas/canvas-node-mask-edit-dialog";
import type { CanvasImageSplitParams } from "@/components/canvas/canvas-node-split-dialog";
import type { CanvasImageUpscaleParams } from "@/components/canvas/canvas-node-upscale-dialog";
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
import {
    executeDirectComfyUpscale,
    resolveLocalComfyConnection,
    supportsReferenceImageModel,
    type SuperResolveFidelity,
    type SuperResolvePayload,
} from "@/services/api/comfyui-upscale";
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

const VIDEO_NODE_MAX_WIDTH = 420;
const VIDEO_NODE_MAX_HEIGHT = 420;
const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

type UseCanvasNodeMediaOpsParams = {
    projectId: string;
    currentProject: CanvasProject | undefined;
    nodes: CanvasNodeData[];
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    selectedNodeIds: Set<string>;
    containerRef: RefObject<HTMLDivElement | null>;
    size: { width: number; height: number };
    effectiveConfig: AiConfig;
    isAiConfigReady: (config: AiConfig, model: string) => boolean;
    libraryAssets: Asset[];
    addAsset: ReturnType<typeof useAssetStore.getState>["addAsset"];
    openConfigDialog: (open?: boolean) => void;
    saveFileWithNotice: ReturnType<typeof useSaveFile>;
    navigate: NavigateFunction;
    message: MessageInstance;
    t: TFunction;
    startGenerationRequest: (targetNodeId: string, originNodeId: string, runningId?: string, controller?: AbortController) => AbortController;
    finishGenerationRequest: (targetNodeId: string, controller: AbortController) => void;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setConnections: Dispatch<SetStateAction<CanvasConnection[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setRunningNodeId: Dispatch<SetStateAction<string | null>>;
    setCropNodeId: Dispatch<SetStateAction<string | null>>;
    setSplitNodeId: Dispatch<SetStateAction<string | null>>;
    setMaskEditNodeId: Dispatch<SetStateAction<string | null>>;
    setUpscaleNodeId: Dispatch<SetStateAction<string | null>>;
    setSuperResolveNodeId: Dispatch<SetStateAction<string | null>>;
    setAngleNodeId: Dispatch<SetStateAction<string | null>>;
    setPresetNodeId: Dispatch<SetStateAction<string | null>>;
};

export function useCanvasNodeMediaOps(params: UseCanvasNodeMediaOpsParams) {
    const {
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
    } = params;

    const downloadNodeImage = useCallback(
        (node: CanvasNodeData) => {
            if ((node.type !== CanvasNodeType.Image && node.type !== CanvasNodeType.Video && node.type !== CanvasNodeType.Audio) || !node.metadata?.content) return;
            void saveFileWithNotice(
                node.metadata.content,
                `canvas-${node.type}-${node.id}.${node.type === CanvasNodeType.Video ? "mp4" : node.type === CanvasNodeType.Audio ? audioExtension(node.metadata.mimeType) : imageExtension(node.metadata.content)}`,
            );
        },
        [saveFileWithNotice],
    );

    const downloadBatchImage = useCallback(
        (node: CanvasNodeData, imageId: string) => {
            const image = node.metadata?.images?.find((item) => item.id === imageId);
            if (!image?.content) return;
            void saveFileWithNotice(image.content, `canvas-image-${node.id}-${image.id}.${imageExtension(image.content)}`);
        },
        [saveFileWithNotice],
    );

    const captureVideoNodeFrame = useCallback(
        async (nodeId: string, position: VideoFramePosition) => {
            setContextMenu(null);
            const node = nodesRef.current.find((item) => item.id === nodeId);
            const video = Array.from(containerRef.current!.querySelectorAll<HTMLVideoElement>("video[data-canvas-video]")).find((item) => item.dataset.canvasVideo === nodeId);
            if (node?.type !== CanvasNodeType.Video || !node.metadata?.content || !video) return message.error(t("canvas.videoFrames.failed"));
            try {
                const image = await uploadImage(await captureVideoFrame(node.metadata.content, position, video.currentTime));
                const size = fitNodeSize(image.width, image.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                const id = nanoid();
                const x = node.position.x + node.width + 96;
                let y = node.position.y + node.height / 2 - size.height / 2;
                while (nodesRef.current.some((item) => item.id !== node.id && item.position.x < x + size.width && item.position.x + item.width > x && item.position.y < y + size.height && item.position.y + item.height > y)) y += size.height + 24;
                const child: CanvasNodeData = {
                    id,
                    type: CanvasNodeType.Image,
                    title: t(`canvas.videoFrames.${position}Title`, { name: node.title || t("assets.kinds.video") }),
                    position: { x, y },
                    ...size,
                    metadata: imageMetadata(image),
                };
                setNodes((prev) => [...prev, child]);
                setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: id }]);
                setSelectedNodeIds(new Set([id]));
                setSelectedConnectionId(null);
                setDialogNodeId(id);
                message.success(t("canvas.videoFrames.captured"));
            } catch {
                message.error(t("canvas.videoFrames.failed"));
            }
        },
        [message, t],
    );

    const extractAudioNode = useCallback(async (nodeId: string) => {
        setContextMenu(null);
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if (node?.type !== CanvasNodeType.Video || !node.metadata?.content) return;
        try {
            const audio = await uploadMediaFile(await extractVideoAudio(node), "audio");
            const child = createCanvasNode(CanvasNodeType.Audio, { x: node.position.x + node.width / 2, y: node.position.y + node.height + 100 }, audioMetadata(audio));
            child.title = `${node.title || t("assets.kinds.video")} · ${t("canvas.node.audio")}`;
            setNodes((previous) => [...previous, child]);
            setConnections((previous) => [...previous, { id: nanoid(), fromNodeId: node.id, toNodeId: child.id }]);
            setSelectedNodeIds(new Set([child.id]));
            setSelectedConnectionId(null);
            message.success(t("canvas.videoFrames.audioExtracted"));
        } catch (error) {
            message.error(error instanceof Error && error.message === "no-audio-track" ? t("canvas.videoFrames.noAudioTrack") : t("canvas.videoFrames.extractAudioFailed"));
        }
    }, [message, t]);

    const saveNodeAsset = useCallback(
        async (node: CanvasNodeData) => {
            const confirmAsset = async () => {
                try {
                    await useAssetStore.getState().confirmSave();
                    message.success(t("common.addedToAssets"));
                } catch {
                    message.error(t("common.saveToLocalFailed"));
                }
            };
            if (node.type === CanvasNodeType.Text) {
                const content = node.metadata?.content?.trim();
                if (!content) return message.error(t("canvas.projectPage.noTextToSave"));
                addAsset({ kind: "text", title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasText"), coverUrl: "", tags: [], source: "Canvas", data: { content }, metadata: { source: "canvas", nodeId: node.id } });
                await confirmAsset();
                return;
            }
            if (node.type === CanvasNodeType.Video) {
                if (!node.metadata?.content) return message.error(t("canvas.projectPage.noVideoToSave"));
                addAsset({
                    kind: "video",
                    title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasVideo"),
                    coverUrl: "",
                    tags: [],
                    source: "Canvas",
                    data: { url: node.metadata.content, storageKey: node.metadata.storageKey, width: node.width, height: node.height, bytes: node.metadata.bytes || 0, mimeType: node.metadata.mimeType || "video/mp4" },
                    metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt },
                });
                await confirmAsset();
                return;
            }
            if (!node.metadata?.content) return message.error(t("canvas.projectPage.noImageToSave"));
            const dataUrl = node.metadata.storageKey ? "" : node.metadata.content;
            addAsset({
                kind: "image",
                title: node.metadata?.prompt?.slice(0, 24) || t("canvas.projectPage.canvasImage"),
                coverUrl: node.metadata.content,
                tags: [],
                source: "Canvas",
                data: {
                    dataUrl,
                    storageKey: node.metadata.storageKey,
                    width: node.metadata.naturalWidth || node.width,
                    height: node.metadata.naturalHeight || node.height,
                    bytes: node.metadata.bytes || getDataUrlByteSize(dataUrl),
                    mimeType: node.metadata.mimeType || "image/png",
                },
                metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt },
            });
            await confirmAsset();
        },
        [addAsset, message, t],
    );

    // 批量归档：剪辑台只读资产库，进剪辑台前把画布里的图片/视频一次性落成资产。
    const saveCanvasMediaToAssets = useCallback(async () => {
        const result = importCanvasMediaToAssets({
            canvasProjectId: projectId,
            nodes,
            selectedNodeIds,
            archivedNodeIds: archivedCanvasNodeIds(libraryAssets),
            addAsset,
        });
        try {
            await useAssetStore.getState().confirmSave();
        } catch {
            message.error(t("common.saveToLocalFailed"));
            return;
        }
        if (!result.imported) {
            message.info(result.skipped ? t("canvas.projectPage.assetsAlreadyArchived", { count: result.skipped }) : t("canvas.projectPage.noMediaToArchive"));
            return;
        }
        message.success(t("canvas.projectPage.archivedToAssets", { count: result.imported }));
    }, [addAsset, libraryAssets, message, nodes, projectId, selectedNodeIds, t]);

    const openEditingStudio = useCallback(() => {
        const params = new URLSearchParams({ from: projectId });
        if (currentProject?.title) params.set("title", currentProject.title);
        navigate(`/editing-studio?${params.toString()}`);
    }, [currentProject?.title, navigate, projectId]);

    const createImageReversePromptNodes = useCallback(
        (node: CanvasNodeData) => {
            if (node.type !== CanvasNodeType.Image || !node.metadata?.content) {
                message.warning(t("canvas.projectPage.emptyReverse"));
                return;
            }

            const gap = 96;
            const textSpec = NODE_DEFAULT_SIZE[CanvasNodeType.Text];
            const centerY = node.position.y + node.height / 2;
            const textNode = {
                ...createCanvasNode(CanvasNodeType.Text, { x: node.position.x + node.width + gap + textSpec.width / 2, y: centerY }, { prompt: t("canvas.projectPage.reversePreset") }),
                title: t("canvas.projectPage.reverseTitle"),
            };

            setNodes((prev) => [...prev, textNode]);
            setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: textNode.id }]);
            setSelectedNodeIds(new Set([textNode.id]));
            setSelectedConnectionId(null);
            setDialogNodeId(textNode.id);
            setContextMenu(null);
        },
        [message, t],
    );

    const cropImageNode = useCallback(async (node: CanvasNodeData, crop: CanvasImageCropRect) => {
        if (!node.metadata?.content) return;
        const cropped = await cropDataUrl(node.metadata.content, crop);
        const image = await uploadImage(cropped);
        const width = Math.min(node.width, Math.max(220, image.width));
        const childId = nanoid();
        const child: CanvasNodeData = {
            id: childId,
            type: CanvasNodeType.Image,
            title: "Cropped Image",
            position: { x: node.position.x + node.width + 96, y: node.position.y },
            width,
            height: width * (image.height / image.width),
            metadata: {
                ...imageMetadata(image),
                prompt: node.metadata?.prompt,
            },
        };
        setNodes((prev) => [...prev, child]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
        setSelectedNodeIds(new Set([childId]));
        setDialogNodeId(childId);
        setCropNodeId(null);
    }, []);

    const splitImageNode = useCallback(
        async (node: CanvasNodeData, params: CanvasImageSplitParams) => {
            if (!node.metadata?.content) return;
            setSplitNodeId(null);
            const pieces = await splitDataUrl(node.metadata.content, params);
            const gap = 16;
            const cellWidth = node.width / params.columns;
            const cellHeight = node.height / params.rows;
            const startX = node.position.x + node.width + 96;
            const startY = node.position.y;
            const childNodes = await Promise.all(
                pieces.map(async (piece) => {
                    const image = await uploadImage(piece.dataUrl);
                    const id = nanoid();
                    return {
                        id,
                        type: CanvasNodeType.Image,
                        title: t("canvas.projectPage.splitTitle", { name: node.title || t("assets.kinds.image"), row: piece.row + 1, column: piece.column + 1 }),
                        position: { x: startX + piece.column * (cellWidth + gap), y: startY + piece.row * (cellHeight + gap) },
                        width: cellWidth,
                        height: cellHeight,
                        metadata: {
                            ...imageMetadata(image),
                            prompt: node.metadata?.prompt,
                        },
                    } satisfies CanvasNodeData;
                }),
            );
            setNodes((prev) => [...prev, ...childNodes]);
            setConnections((prev) => [...prev, ...childNodes.map((child) => ({ id: nanoid(), fromNodeId: node.id, toNodeId: child.id }))]);
            setSelectedNodeIds(new Set(childNodes.map((child) => child.id)));
            setSelectedConnectionId(null);
            setDialogNodeId(null);
            message.success(t("canvas.projectPage.splitSuccess", { count: childNodes.length }));
        },
        [message, t],
    );

    const maskEditImageNode = useCallback(
        async (node: CanvasNodeData, payload: CanvasImageMaskEditPayload) => {
            if (!node.metadata?.content) return;
            const baseMaskConfig = buildGenerationConfig(effectiveConfig, node, "image");
            const resolvedMaskModel = payload.model || resolveReferenceImageModel(effectiveConfig, baseMaskConfig.model) || baseMaskConfig.model;
            const generationConfig = { ...baseMaskConfig, model: resolvedMaskModel, count: "1", size: node.metadata?.size || "auto" };
            if (payload.generate && !isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }
            if (payload.generate && !supportsReferenceImageModel(generationConfig, generationConfig.model)) {
                message.warning(t("canvas.superResolveDialog.t2iBlockedWarning"));
                return;
            }
            const userPrompt = payload.prompt.trim();
            const prompt = t("canvas.projectPage.maskPrompt", { source: imageReferenceLabel(0), mask: imageReferenceLabel(1), prompt: userPrompt });
            setMaskEditNodeId(null);
            const maskImage = await uploadImage(payload.maskDataUrl);
            const maskNodeId = nanoid();
            const childId = nanoid();
            const source = { id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey };
            const maskSource = { id: maskNodeId, name: "mask.png", type: maskImage.mimeType || "image/png", dataUrl: maskImage.url, storageKey: maskImage.storageKey };
            const references = [source, maskSource];
            const generationMetadata = buildImageGenerationMetadata("edit", generationConfig, 1, references);
            const childMetadata = payload.generate ? { prompt, status: NODE_STATUS_LOADING, ...generationMetadata } : { prompt };
            setNodes((prev) => [
                ...prev,
                {
                    id: maskNodeId,
                    type: CanvasNodeType.Image,
                    title: t("canvas.projectPage.maskNodeTitle"),
                    position: { x: node.position.x, y: node.position.y + node.height + 96 },
                    width: node.width,
                    height: node.height,
                    metadata: imageMetadata(maskImage),
                },
                {
                    id: childId,
                    type: CanvasNodeType.Image,
                    title: userPrompt.slice(0, 32) || t("canvas.projectPage.maskResult"),
                    position: { x: node.position.x + node.width + 96, y: node.position.y },
                    width: node.width,
                    height: node.height,
                    metadata: childMetadata,
                },
            ]);
            setConnections((prev) => [
                ...prev,
                { id: nanoid(), fromNodeId: node.id, toNodeId: childId },
                { id: nanoid(), fromNodeId: maskNodeId, toNodeId: childId },
            ]);
            setSelectedNodeIds(new Set([childId]));
            setSelectedConnectionId(null);
            setDialogNodeId(childId);
            if (!payload.generate) return;
            setRunningNodeId(childId);
            const controller = startGenerationRequest(childId, node.id, childId);
            try {
                const generated = await generateNodeImages(generationConfig, prompt, references, controller.signal);
                const size = fitNodeSize(generated.first.width, generated.first.height, node.width, node.height);
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...generated.metadataPatch, prompt, ...generationMetadata } } : item)));
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.maskFailed");
                message.error(errorDetails);
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined } } : item)));
            } finally {
                finishGenerationRequest(childId, controller);
                setRunningNodeId(null);
            }
        },
        [effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, startGenerationRequest, t],
    );

    const upscaleImageNode = useCallback(async (node: CanvasNodeData, params: CanvasImageUpscaleParams) => {
        if (!node.metadata?.content) return;
        setUpscaleNodeId(null);
        const upscaled = await upscaleDataUrl(node.metadata.content, params);
        const image = await uploadImage(upscaled);
        const size = fitNodeSize(image.width, image.height);
        const childId = nanoid();
        const child: CanvasNodeData = {
            id: childId,
            type: CanvasNodeType.Image,
            title: "Upscaled Image",
            position: { x: node.position.x + node.width + 96, y: node.position.y },
            width: size.width,
            height: size.height,
            metadata: {
                ...imageMetadata(image),
                prompt: node.metadata?.prompt,
            },
        };
        setNodes((prev) => [...prev, child]);
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
        setSelectedNodeIds(new Set([childId]));
        setDialogNodeId(childId);
    }, []);

    const superResolveImageNode = useCallback(async (node: CanvasNodeData, payload: SuperResolvePayload) => {
        if (!node.metadata?.content) return;
        setSuperResolveNodeId(null);
        const childId = nanoid();

        if (payload.engine === "comfy-native") {
            const comfyConn = resolveLocalComfyConnection(effectiveConfig);
            const shortModel = payload.comfyModel.replace(/\.(pth|pt|safetensors|onnx)$/i, "");
            setNodes((previous) => [...previous, {
                id: childId,
                type: CanvasNodeType.Image,
                title: `${t("canvas.projectPage.superResolveResult")} · ${shortModel}`.slice(0, 32),
                position: { x: node.position.x + node.width + 96, y: node.position.y },
                width: node.width,
                height: node.height,
                metadata: { status: NODE_STATUS_LOADING, model: payload.comfyModel, prompt: node.metadata?.prompt },
            }]);
            setConnections((previous) => [...previous, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
            setSelectedNodeIds(new Set([childId]));
            setSelectedConnectionId(null);
            setDialogNodeId(childId);
            setRunningNodeId(childId);
            const controller = startGenerationRequest(childId, node.id, childId);
            try {
                const { dataUrl } = await executeDirectComfyUpscale({
                    baseUrl: comfyConn.baseUrl,
                    apiKey: comfyConn.apiKey,
                    proxyMode: comfyConn.proxyMode,
                    sourceUrl: node.metadata.content,
                    modelName: payload.comfyModel,
                    target: payload.target,
                    sourceWidth: node.metadata.naturalWidth,
                    sourceHeight: node.metadata.naturalHeight,
                    signal: controller.signal,
                });
                const uploaded = await uploadImage(dataUrl);
                const size = fitNodeSize(uploaded.width, uploaded.height, node.width, node.height);
                setNodes((previous) => previous.map((item) => item.id === childId ? {
                    ...item,
                    width: size.width,
                    height: size.height,
                    metadata: { ...item.metadata, ...imageMetadata(uploaded), status: "success", model: payload.comfyModel, prompt: node.metadata?.prompt },
                } : item));
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                message.error(errorDetails);
                setNodes((previous) => previous.map((item) => item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails } } : item));
            } finally {
                finishGenerationRequest(childId, controller);
                setRunningNodeId(null);
            }
            return;
        }

        const generationConfig = { ...buildGenerationConfig(effectiveConfig, node, "image"), model: payload.aiModel, count: "1" };
        if (!isAiConfigReady(generationConfig, generationConfig.model)) {
            openConfigDialog(true);
            return;
        }
        if (!supportsReferenceImageModel(generationConfig, generationConfig.model)) {
            message.warning(t("canvas.superResolveDialog.t2iBlockedWarning"));
            return;
        }
        const fidelityPromptKey: Record<SuperResolveFidelity, string> = {
            faithful: "canvas.superResolveDialog.promptFaithful",
            balanced: "canvas.projectPage.superResolvePrompt",
            detailed: "canvas.superResolveDialog.promptDetailed",
        };
        const prompt = t(fidelityPromptKey[payload.fidelity]);
        const reference = [{ id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey }];
        const generationMetadata = buildImageGenerationMetadata("edit", generationConfig, 1, reference);
        setNodes((previous) => [...previous, {
            id: childId, type: CanvasNodeType.Image, title: t("canvas.projectPage.superResolveResult"),
            position: { x: node.position.x + node.width + 96, y: node.position.y }, width: node.width, height: node.height,
            metadata: { prompt, status: NODE_STATUS_LOADING, ...generationMetadata },
        }]);
        setConnections((previous) => [...previous, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
        setSelectedNodeIds(new Set([childId]));
        setSelectedConnectionId(null);
        setDialogNodeId(childId);
        setRunningNodeId(childId);
        const controller = startGenerationRequest(childId, node.id, childId);
        try {
            const generated = await generateNodeImages(generationConfig, prompt, reference, controller.signal);
            const size = fitNodeSize(generated.first.width, generated.first.height, node.width, node.height);
            setNodes((previous) => previous.map((item) => item.id === childId ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...generated.metadataPatch, prompt, ...generationMetadata } } : item));
        } catch (error) {
            if (isGenerationCanceled(error)) return;
            const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
            message.error(errorDetails);
            setNodes((previous) => previous.map((item) => item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined } } : item));
        } finally {
            finishGenerationRequest(childId, controller);
            setRunningNodeId(null);
        }
    }, [effectiveConfig, finishGenerationRequest, isAiConfigReady, message, openConfigDialog, startGenerationRequest, t]);

    const generateAngleNode = useCallback(
        async (node: CanvasNodeData, params: CanvasImageAngleParams) => {
            if (!node.metadata?.content) return;
            const baseAngleConfig = buildGenerationConfig(effectiveConfig, node, "image");
            const resolvedAngleModel = params.model || resolveReferenceImageModel(effectiveConfig, baseAngleConfig.model) || baseAngleConfig.model;
            const generationConfig = { ...baseAngleConfig, model: resolvedAngleModel, count: "1" };
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }
            if (!supportsReferenceImageModel(generationConfig, generationConfig.model)) {
                message.warning(t("canvas.superResolveDialog.t2iBlockedWarning"));
                return;
            }
            const childId = nanoid();
            const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
            const title = buildAngleLabel(params);
            const prompt = buildAnglePrompt(params);
            const generationMetadata = buildImageGenerationMetadata("edit", generationConfig, 1, [
                { id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey },
            ]);
            setAngleNodeId(null);
            setRunningNodeId(childId);
            setNodes((prev) => [
                ...prev,
                {
                    id: childId,
                    type: CanvasNodeType.Image,
                    title,
                    position: { x: node.position.x + node.width + 96, y: node.position.y },
                    width: imageConfig.width,
                    height: imageConfig.height,
                    metadata: { prompt, status: NODE_STATUS_LOADING, ...generationMetadata },
                },
            ]);
            setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
            setSelectedNodeIds(new Set([childId]));
            setDialogNodeId(childId);
            const controller = startGenerationRequest(childId, node.id, childId);
            try {
                const generated = await generateNodeImages(generationConfig, prompt, [{ id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey }], controller.signal);
                const size = fitNodeSize(generated.first.width, generated.first.height, imageConfig.width, imageConfig.height);
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...generated.metadataPatch, prompt, ...generationMetadata } } : item)));
            } catch (error) {
                if (isGenerationCanceled(error)) return;
                const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined } } : item)));
            } finally {
                finishGenerationRequest(childId, controller);
                setRunningNodeId(null);
            }
        },
        [effectiveConfig, finishGenerationRequest, openConfigDialog, startGenerationRequest, t],
    );

    /**
     * 待确认生成的预估费用。只算「花钱的那几条」，按各自节点当前的张数算。
     * 任一模型没填单价就整体返回 null——报个小数比不报更糟。
     */

    const generatePresetNode = useCallback(
        async (node: CanvasNodeData, presetId: ImagePresetId, modelOverride?: string) => {
            if (!node.metadata?.content) return;
            const preset = resolveImagePreset(presetId);
            // 先收起预设框：配置没填完时不该让它压在配置弹窗底下。
            setPresetNodeId(null);
            // 尺寸由预设固定：三视图的等宽格子被渠道的 1:1 一压就变形，不能跟着节点设置走。
            const basePresetConfig = buildGenerationConfig(effectiveConfig, node, "image");
            const resolvedPresetModel = modelOverride || resolveReferenceImageModel(effectiveConfig, basePresetConfig.model) || basePresetConfig.model;
            const generationConfig = { ...basePresetConfig, model: resolvedPresetModel, count: "1", size: preset.size };
            if (!isAiConfigReady(generationConfig, generationConfig.model)) {
                openConfigDialog(true);
                return;
            }
            if (!supportsReferenceImageModel(generationConfig, generationConfig.model)) {
                message.warning(t("canvas.superResolveDialog.t2iBlockedWarning"));
                return;
            }
            const reference = [{ id: node.id, name: `${node.title || node.id}.png`, type: node.metadata.mimeType || "image/png", dataUrl: node.metadata.content, storageKey: node.metadata.storageKey }];
            const imageConfig = NODE_DEFAULT_SIZE[CanvasNodeType.Image];
            const originX = node.position.x + node.width + 96;
            const stepY = imageConfig.height + 24;

            // 串行而不是并发：四张同时发容易撞厂商限流，账单也不好看清是哪张失败。
            for (const [index, prompt] of preset.prompts.entries()) {
                const childId = nanoid();
                const title = preset.prompts.length > 1 ? `${preset.title} ${index + 1}` : preset.title;
                const generationMetadata = buildImageGenerationMetadata("edit", generationConfig, 1, reference);
                setNodes((prev) => [
                    ...prev,
                    {
                        id: childId,
                        type: CanvasNodeType.Image,
                        title,
                        position: { x: originX, y: node.position.y + index * stepY },
                        width: imageConfig.width,
                        height: imageConfig.height,
                        metadata: { prompt, status: NODE_STATUS_LOADING, ...generationMetadata },
                    },
                ]);
                setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: childId }]);
                setSelectedNodeIds(new Set([childId]));
                const controller = startGenerationRequest(childId, node.id, childId);
                setRunningNodeId(childId);
                try {
                    const generated = await generateNodeImages(generationConfig, prompt, reference, controller.signal);
                    const size = fitNodeSize(generated.first.width, generated.first.height, imageConfig.width, imageConfig.height);
                    setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, width: size.width, height: size.height, metadata: { ...item.metadata, ...generated.metadataPatch, prompt, ...generationMetadata } } : item)));
                } catch (error) {
                    // 用户取消就停手：后面几张还没买，不该继续花。
                    if (isGenerationCanceled(error)) break;
                    const errorDetails = error instanceof Error ? error.message : t("canvas.projectPage.generationFailed");
                    setNodes((prev) => prev.map((item) => (item.id === childId ? { ...item, metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails, retryBlocked: retryBlockedByError(error) || undefined } } : item)));
                } finally {
                    finishGenerationRequest(childId, controller);
                    setRunningNodeId(null);
                }
            }
        },
        [effectiveConfig, finishGenerationRequest, openConfigDialog, startGenerationRequest, t],
    );


    return {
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
    };
}
