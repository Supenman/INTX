import { useCallback, type Dispatch, type DragEvent as ReactDragEvent, type MutableRefObject, type RefObject, type SetStateAction } from "react";
import type { App } from "antd";
import type { TFunction } from "i18next";

import type { InsertAssetPayload } from "@/components/canvas/asset-picker-modal";
import { detectCanvasMediaFileKind, extractCanvasTextFromFile, type StagedCanvasMediaItem } from "@/components/canvas/canvas-add-media-modal";
import { NODE_DEFAULT_SIZE } from "@/constant/canvas";
import { audioMetadata, createCanvasNode, imageMetadata, videoMetadata } from "@/lib/canvas/canvas-node-factory";
import { placeAssetNodes, revealNodesInViewport } from "@/lib/canvas/canvas-node-geometry";
import { fitNodeSize } from "@/lib/canvas/canvas-node-size";
import { readImageMeta } from "@/lib/image-utils";
import { uploadMediaFile } from "@/services/file-storage";
import { ensureImagePreview, uploadImage } from "@/services/image-storage";
import { CanvasNodeType, type CanvasNodeData, type ContextMenuState, type Position } from "@/types/canvas";

const VIDEO_NODE_MAX_WIDTH = 420;
const VIDEO_NODE_MAX_HEIGHT = 420;
const NODE_STATUS_SUCCESS = "success" as const;

type MessageInstance = ReturnType<typeof App.useApp>["message"];

export type AddMediaTarget = { nodeId?: string; position?: Position } | null;

export type UseCanvasMediaIngestParams = {
    containerRef: RefObject<HTMLDivElement | null>;
    assetPickerPositionRef: MutableRefObject<Position | null>;
    size: { width: number; height: number };
    addMediaTarget: AddMediaTarget;
    setAddMediaTarget: Dispatch<SetStateAction<AddMediaTarget>>;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setSelectedNodeIds: Dispatch<SetStateAction<Set<string>>>;
    setSelectedConnectionId: Dispatch<SetStateAction<string | null>>;
    setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
    setDialogNodeId: Dispatch<SetStateAction<string | null>>;
    setViewport: Dispatch<SetStateAction<{ x: number; y: number; k: number }>>;
    getCanvasCenter: () => Position;
    screenToCanvas: (clientX: number, clientY: number) => Position;
    message: MessageInstance;
    t: TFunction;
};

/**
 * 画布媒体导入、拖放、系统剪贴板粘贴与资产库插入 Hook。
 * 从 `project.tsx` 抽出以降低主文件体积，保持所有节点创建与定位逻辑不变。
 */
export function useCanvasMediaIngest({
    containerRef,
    assetPickerPositionRef,
    size,
    addMediaTarget,
    setAddMediaTarget,
    setNodes,
    setSelectedNodeIds,
    setSelectedConnectionId,
    setContextMenu,
    setDialogNodeId,
    setViewport,
    getCanvasCenter,
    screenToCanvas,
    message,
    t,
}: UseCanvasMediaIngestParams) {
    const createImageFileNode = useCallback(async (file: File, position: Position) => {
        const image = await uploadImage(file);
        const nodeSize = fitNodeSize(image.width, image.height);
        const id = `image-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const newNode: CanvasNodeData = {
            id,
            type: CanvasNodeType.Image,
            title: file.name,
            position: { x: position.x - nodeSize.width / 2, y: position.y - nodeSize.height / 2 },
            width: nodeSize.width,
            height: nodeSize.height,
            metadata: imageMetadata(image),
        };

        setNodes((prev) => [...prev, newNode]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, [setDialogNodeId, setNodes, setSelectedConnectionId, setSelectedNodeIds]);

    const createVideoFileNode = useCallback(async (file: File, position: Position) => {
        const video = await uploadMediaFile(file, "video");
        const nodeSize = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
        const id = `video-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setNodes((prev) => [
            ...prev,
            {
                id,
                type: CanvasNodeType.Video,
                title: file.name,
                position: { x: position.x - nodeSize.width / 2, y: position.y - nodeSize.height / 2 },
                width: nodeSize.width,
                height: nodeSize.height,
                metadata: videoMetadata(video),
            },
        ]);
        setSelectedNodeIds(new Set([id]));
        setSelectedConnectionId(null);
        setDialogNodeId(id);
    }, [setDialogNodeId, setNodes, setSelectedConnectionId, setSelectedNodeIds]);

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
    }, [setNodes, setSelectedConnectionId, setSelectedNodeIds]);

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
        [getCanvasCenter, setContextMenu, setDialogNodeId, setNodes, setSelectedConnectionId, setSelectedNodeIds, t],
    );

    const pasteSystemClipboard = useCallback(
        async (position = getCanvasCenter()) => {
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
        },
        [createImageFileNode, createTextNodeFromClipboard, getCanvasCenter, message, t],
    );

    const createOnlineMediaNode = useCallback(
        (url: string, kind: "image" | "video" | "audio", position: Position) => {
            const title = url.split("/").pop()?.split("?")[0] || url;
            const type = kind === "video" ? CanvasNodeType.Video : kind === "audio" ? CanvasNodeType.Audio : CanvasNodeType.Image;
            const node = { ...createCanvasNode(type, position, { content: url, status: NODE_STATUS_SUCCESS }), title };
            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
        },
        [setNodes, setSelectedConnectionId, setSelectedNodeIds],
    );

    const createTextFileNode = useCallback(
        async (file: File, position: Position) => {
            const content = await extractCanvasTextFromFile(file);
            if (!content) return;
            const node = { ...createCanvasNode(CanvasNodeType.Text, position, { content, status: NODE_STATUS_SUCCESS }), title: file.name };
            setNodes((prev) => [...prev, node]);
            setSelectedNodeIds(new Set([node.id]));
            setSelectedConnectionId(null);
        },
        [setNodes, setSelectedConnectionId, setSelectedNodeIds],
    );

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
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? { ...node, type, title, metadata: { ...node.metadata, content: first.url, storageKey: undefined, status: NODE_STATUS_SUCCESS, errorDetails: undefined } }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "audio") {
                    const audio = await uploadMediaFile(first.file, "audio");
                    const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Audio,
                                      title: first.file.name,
                                      position: { x: node.position.x + node.width / 2 - spec.width / 2, y: node.position.y + node.height / 2 - spec.height / 2 },
                                      width: spec.width,
                                      height: spec.height,
                                      metadata: { ...node.metadata, ...audioMetadata(audio), errorDetails: undefined },
                                  }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "video") {
                    const video = await uploadMediaFile(first.file, "video");
                    const nextSize = fitNodeSize(video.width || 1280, video.height || 720, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Video,
                                      title: first.file.name,
                                      position: { x: node.position.x + node.width / 2 - nextSize.width / 2, y: node.position.y + node.height / 2 - nextSize.height / 2 },
                                      width: nextSize.width,
                                      height: nextSize.height,
                                      metadata: { ...node.metadata, ...videoMetadata(video), errorDetails: undefined },
                                  }
                                : node,
                        ),
                    );
                    setSelectedNodeIds(new Set([target.nodeId]));
                    setSelectedConnectionId(null);
                } else if (first.kind === "text") {
                    await createTextFileNode(first.file, basePosition);
                } else {
                    const image = await uploadImage(first.file);
                    const s = fitNodeSize(image.width, image.height);
                    setNodes((prev) =>
                        prev.map((node) =>
                            node.id === target.nodeId
                                ? {
                                      ...node,
                                      type: CanvasNodeType.Image,
                                      title: first.file.name,
                                      width: s.width,
                                      height: s.height,
                                      metadata: {
                                          ...node.metadata,
                                          ...imageMetadata(image),
                                          errorDetails: undefined,
                                          freeResize: false,
                                          images: undefined,
                                          generationType: undefined,
                                          model: undefined,
                                          size: undefined,
                                          quality: undefined,
                                          count: undefined,
                                          references: undefined,
                                          primaryImageId: undefined,
                                      },
                                  }
                                : node,
                        ),
                    );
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
        [addMediaTarget, containerRef, createAudioFileNode, createImageFileNode, createOnlineMediaNode, createTextFileNode, createVideoFileNode, screenToCanvas, setAddMediaTarget, setNodes, setSelectedConnectionId, setSelectedNodeIds, size.height, size.width],
    );

    const insertAssets = useCallback(
        async (payloads: InsertAssetPayload[], position?: Position) => {
            if (!payloads.length) return;
            const newNodes = await Promise.all(
                payloads.map(async (payload): Promise<CanvasNodeData> => {
                    const origin = { x: 0, y: 0 };
                    if (payload.kind === "text") {
                        return { ...createCanvasNode(CanvasNodeType.Text, origin, { content: payload.content, status: NODE_STATUS_SUCCESS }), title: payload.title };
                    }
                    if (payload.kind === "video") {
                        const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Video];
                        const nextSize = fitNodeSize(payload.width || spec.width, payload.height || spec.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                        const node = createCanvasNode(CanvasNodeType.Video, origin, {
                            content: payload.url,
                            storageKey: payload.storageKey,
                            status: NODE_STATUS_SUCCESS,
                            naturalWidth: payload.width,
                            naturalHeight: payload.height,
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
                }),
            );

            const placed = placeAssetNodes(newNodes, position ?? getCanvasCenter());
            setNodes((prev) => [...prev, ...placed]);
            setSelectedNodeIds(new Set(placed.map((node) => node.id)));
            setSelectedConnectionId(null);
            setDialogNodeId(placed.length === 1 && placed[0].type === CanvasNodeType.Image ? placed[0].id : null);
            setViewport((current) => revealNodesInViewport(current, placed, size));
        },
        [getCanvasCenter, setDialogNodeId, setNodes, setSelectedConnectionId, setSelectedNodeIds, setViewport, size],
    );

    const handleAssetInsert = useCallback(
        (payload: InsertAssetPayload) => {
            void insertAssets([payload]).catch(() => message.error(t("canvas.assetPicker.insertFailed")));
        },
        [insertAssets, message, t],
    );

    const handleDrop = useCallback(
        (event: ReactDragEvent<HTMLDivElement>) => {
            event.preventDefault();
            const assetRaw = event.dataTransfer.getData("application/x-intx-asset");
            if (assetRaw) {
                try {
                    assetPickerPositionRef.current = screenToCanvas(event.clientX, event.clientY);
                    void insertAssets([JSON.parse(assetRaw) as InsertAssetPayload]);
                } catch {
                    /* ignore */
                }
                return;
            }
            const files = Array.from(event.dataTransfer.files).filter((item) => Boolean(detectCanvasMediaFileKind(item)));
            if (!files.length) return;
            const basePos = screenToCanvas(event.clientX, event.clientY);
            files.forEach((f, i) => {
                const pos = { x: basePos.x + i * 40, y: basePos.y + i * 40 };
                const kind = detectCanvasMediaFileKind(f);
                if (kind === "audio") void createAudioFileNode(f, pos);
                else if (kind === "video") void createVideoFileNode(f, pos);
                else if (kind === "text") void createTextFileNode(f, pos);
                else void createImageFileNode(f, pos);
            });
        },
        [assetPickerPositionRef, createAudioFileNode, createImageFileNode, createTextFileNode, createVideoFileNode, insertAssets, screenToCanvas],
    );

    return {
        pasteSystemClipboard,
        handleAddMediaConfirm,
        insertAssets,
        handleAssetInsert,
        handleDrop,
    };
}
