import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type CanvasNodeMetadata } from "@/types/canvas";

/** 版本标签只用 A-Z；到 Z 后不再递增，避免生成非法标签。 */
const LABEL_A = "A".charCodeAt(0);
const LABEL_Z = "Z".charCodeAt(0);
const VERSION_SUFFIX = /\s·\s[A-Z]$/;

/** 快照只保留媒体内容、生成参数和版本族关系，剥掉会把旧版本渲染成运行中/失败的运行态字段。 */
const RUNTIME_KEYS = [
    "status",
    "errorDetails",
    "retryBlocked",
    "imageTaskId",
    "videoTaskId",
    "videoTaskProvider",
    "primaryImageId",
    "imageBatchExpanded",
    "isBatchRoot",
    "batchRootId",
    "batchChildIds",
    "generationOutputNodeIds",
    "batchFailedCount",
    "generationErrorCode",
    "generationErrorSummary",
    "generationProviderCode",
    "taskId",
    "taskStatus",
    "taskProgress",
    "taskStage",
    "taskCreatedAt",
    "taskUpdatedAt",
    "taskFailureDiagnostics",
    "taskProviderRequestId",
    "failedPromptFingerprint",
    "failedInputFingerprint",
] as const;

export function versionRootIdOf(node: CanvasNodeData): string {
    return node.metadata?.versionOfNodeId || node.id;
}

export function compareGroupRootIdOf(node: CanvasNodeData): string {
    if (node.metadata?.versionOfNodeId) return node.metadata.versionOfNodeId;
    const batchRoot = (node.metadata as Record<string, unknown> | undefined)?.batchRootId;
    if (typeof batchRoot === "string" && batchRoot) return batchRoot;
    return node.id;
}

export function hasCompareCandidates(node: CanvasNodeData): boolean {
    const meta = node.metadata as Record<string, unknown> | undefined;
    return Boolean((node.metadata?.versions?.length ?? 0) > 1 || node.metadata?.versionLabel || meta?.isBatchRoot || meta?.batchRootId);
}

export function nextVersionLabel(nodes: readonly CanvasNodeData[], rootId: string): string {
    const labels = nodes.filter((node) => versionRootIdOf(node) === rootId).map((node) => node.metadata?.versionLabel).filter((label): label is string => Boolean(label));
    if (!labels.length) return "A";
    const highest = Math.max(...labels.map((label) => label.charCodeAt(0) || LABEL_A), LABEL_A);
    return String.fromCharCode(Math.min(LABEL_Z, Math.max(LABEL_A, highest + 1)));
}

export function stripVersionSuffix(title: string): string {
    return title.replace(VERSION_SUFFIX, "");
}

export function clearVersionFields(metadata: CanvasNodeMetadata | undefined): CanvasNodeMetadata | undefined {
    if (!metadata) return undefined;
    const next = { ...metadata } as CanvasNodeMetadata & Record<string, unknown>;
    delete next.versionOfNodeId;
    delete next.versionLabel;
    delete next.versionPrimary;
    return next;
}

function snapshotMetadata(metadata: CanvasNodeMetadata | undefined, rootId: string, label: string): CanvasNodeMetadata {
    const snapshot = { ...metadata } as CanvasNodeMetadata & Record<string, unknown>;
    for (const key of RUNTIME_KEYS) delete snapshot[key];
    snapshot.versionOfNodeId = rootId;
    snapshot.versionLabel = label;
    snapshot.versionPrimary = false;
    snapshot.status = snapshot.content || (Array.isArray(snapshot.images) && snapshot.images.some((image) => image.content)) ? "success" : "idle";
    if (Array.isArray(snapshot.images)) {
        snapshot.images = snapshot.images.map((image) => ({ ...image, status: image.content ? "success" : "idle", errorDetails: undefined }));
    }
    return snapshot;
}

export type MediaVersionPlan = {
    nodes: CanvasNodeData[];
    currentMetadata: CanvasNodeMetadata;
    versionRootId: string;
    versionLabel: string;
    snapshotLabel: string | null;
    snapshotId: string | null;
};

/**
 * 为「原地重新生成」准备版本族：旧媒体另存为快照，当前节点保留稳定 ID 并升到下一版。
 * 空节点没有旧媒体可保存，只建立版本族。函数纯计算，ID 由调用方传入。
 */
export function prepareMediaGenerationVersion(nodes: readonly CanvasNodeData[], nodeId: string, snapshotId: string, offset = 36): MediaVersionPlan | null {
    const source = nodes.find((node) => node.id === nodeId);
    if (!source) return null;
    const versionRootId = versionRootIdOf(source);
    const sourceLabel = source.metadata?.versionLabel || "A";
    const hasMedia = [CanvasNodeType.Image, CanvasNodeType.Video, CanvasNodeType.Audio].includes(source.type as CanvasNodeType) && Boolean(source.metadata?.content || source.metadata?.images?.some((image) => image.content));
    const labels = nodes.filter((node) => versionRootIdOf(node) === versionRootId).map((node) => (node.id === nodeId ? sourceLabel : node.metadata?.versionLabel)).filter((label): label is string => Boolean(label));
    const highest = Math.max(...labels.map((label) => label.charCodeAt(0) || LABEL_A), LABEL_A);
    const versionLabel = hasMedia || source.metadata?.versionLabel ? String.fromCharCode(Math.min(LABEL_Z, Math.max(LABEL_A, highest + 1))) : sourceLabel;
    const currentMetadata: CanvasNodeMetadata = { ...source.metadata, versionOfNodeId: versionRootId, versionLabel, versionPrimary: true };
    const updated = nodes.map((node) => {
        if (versionRootIdOf(node) !== versionRootId) return node;
        if (node.id === nodeId) return { ...node, metadata: currentMetadata };
        return { ...node, metadata: { ...node.metadata, versionPrimary: false } };
    });
    if (!hasMedia) return { nodes: updated, currentMetadata, versionRootId, versionLabel, snapshotLabel: null, snapshotId: null };
    const snapshot: CanvasNodeData = {
        ...source,
        id: snapshotId,
        title: `${stripVersionSuffix(source.title)} · ${sourceLabel}`,
        position: { x: source.position.x + offset, y: source.position.y + offset },
        metadata: snapshotMetadata(source.metadata, versionRootId, sourceLabel),
    };
    return { nodes: [...updated, snapshot], currentMetadata, versionRootId, versionLabel, snapshotLabel: sourceLabel, snapshotId };
}

export function listMediaVersions(nodes: readonly CanvasNodeData[], rootId: string): CanvasNodeData[] {
    const versionMatches = nodes
        .filter((node) => versionRootIdOf(node) === rootId && Boolean(node.metadata?.versionLabel))
        .sort((a, b) => (a.metadata?.versionLabel || "").localeCompare(b.metadata?.versionLabel || ""));
    if (versionMatches.length > 0) return versionMatches;
    const batchMatches = nodes.filter((node) => node.id === rootId || (node.metadata as Record<string, unknown> | undefined)?.batchRootId === rootId);
    return batchMatches.length > 1 ? batchMatches : [];
}

export function setPrimaryMediaVersion(nodes: readonly CanvasNodeData[], nodeId: string): CanvasNodeData[] {
    const target = nodes.find((node) => node.id === nodeId);
    if (!target) return [...nodes];
    const rootId = versionRootIdOf(target);
    return nodes.map((node) => (versionRootIdOf(node) === rootId ? { ...node, metadata: { ...node.metadata, versionPrimary: node.id === nodeId } } : node));
}

export type AdoptMediaVersionResult = {
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    adoptedNodeId: string;
    removedCount: number;
};

/**
 * 抽卡选优收口：将选中的候选版本提升为根节点主内容，保留根节点稳定 ID 与上下游连线，
 * 同时清理其余未选中的同族候选节点及其悬空连线。纯函数，便于画布撤销栈完整回退。
 */
export function adoptPrimaryMediaVersion(
    nodes: readonly CanvasNodeData[],
    connections: readonly CanvasConnection[],
    nodeId: string,
): AdoptMediaVersionResult {
    const target = nodes.find((node) => node.id === nodeId);
    if (!target) return { nodes: [...nodes], connections: [...connections], adoptedNodeId: nodeId, removedCount: 0 };

    const isVersionFamily = Boolean(target.metadata?.versionOfNodeId || target.metadata?.versionLabel);
    const batchRoot = (target.metadata as Record<string, unknown> | undefined)?.batchRootId;
    const rootId = isVersionFamily ? versionRootIdOf(target) : (typeof batchRoot === "string" && batchRoot ? batchRoot : target.id);
    const siblings = nodes.filter((node) =>
        isVersionFamily
            ? versionRootIdOf(node) === rootId && Boolean(node.metadata?.versionLabel)
            : node.id === rootId || (node.metadata as Record<string, unknown> | undefined)?.batchRootId === rootId,
    );
    if (siblings.length <= 1) {
        return { nodes: [...nodes], connections: [...connections], adoptedNodeId: target.id, removedCount: 0 };
    }

    const rootNode = nodes.find((node) => node.id === rootId) || target;
    const siblingIds = new Set(siblings.map((node) => node.id));
    siblingIds.delete(rootNode.id);

    const nextMeta = clearVersionFields({
        ...rootNode.metadata,
        ...target.metadata,
    }) as CanvasNodeMetadata & Record<string, unknown>;
    delete nextMeta.isBatchRoot;
    delete nextMeta.batchRootId;
    delete nextMeta.batchChildIds;
    delete nextMeta.imageBatchExpanded;
    if (nextMeta.content) {
        delete nextMeta.images;
        delete nextMeta.primaryImageId;
        nextMeta.count = 1;
        nextMeta.status = "success";
    }

    const adoptedRoot: CanvasNodeData = {
        ...rootNode,
        title: stripVersionSuffix(rootNode.title),
        width: target.width || rootNode.width,
        height: target.height || rootNode.height,
        metadata: nextMeta,
    };

    const nextNodes = nodes
        .filter((node) => !siblingIds.has(node.id))
        .map((node) => (node.id === rootNode.id ? adoptedRoot : node));

    const nextConnections = connections.filter(
        (conn) => !siblingIds.has(conn.fromNodeId) && !siblingIds.has(conn.toNodeId),
    );

    return {
        nodes: nextNodes,
        connections: nextConnections,
        adoptedNodeId: rootNode.id,
        removedCount: siblingIds.size,
    };
}
