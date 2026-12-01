import type { CanvasNodeData, CanvasNodeMetadata, CanvasNodeVersion } from "@/types/canvas";
import type { WorkflowValues } from "@/types/comfy-workflow";
import { clearVersionFields } from "./media-version";

export type NodeVersionsInfo = {
    versions: CanvasNodeVersion[];
    activeIndex: number;
    activeVersion: CanvasNodeVersion | undefined;
    count: number;
};

/** 从节点当前模型的 workflowValues 中提取种子和少量关键参数，供对比弹窗展示差异。 */
export function extractWorkflowParamSnapshot(
    workflowValues: WorkflowValues | undefined,
    model: string | undefined,
): { seed?: number | string; workflowParams?: Record<string, string | number | boolean> } {
    if (!workflowValues || !model) return {};
    const raw = workflowValues[model];
    if (!raw || typeof raw !== "object") return {};
    let seed: number | string | undefined;
    const params: Record<string, string | number | boolean> = {};
    let count = 0;
    for (const [key, val] of Object.entries(raw)) {
        if (val === undefined || val === null || val === "") continue;
        if (/seed/i.test(key) && seed === undefined && (typeof val === "number" || typeof val === "string")) {
            seed = val;
            continue;
        }
        if (count < 8 && (typeof val === "string" || typeof val === "number" || typeof val === "boolean")) {
            params[key] = val;
            count += 1;
        }
    }
    return {
        ...(seed !== undefined ? { seed } : {}),
        ...(Object.keys(params).length > 0 ? { workflowParams: params } : {}),
    };
}

function hasUsableNodeContent(node: CanvasNodeData): boolean {
    const meta = node.metadata;
    if (!meta) return false;
    if (typeof meta.content === "string" && meta.content.trim().length > 0) return true;
    if (meta.images?.some((img) => Boolean(img.content))) return true;
    if (meta.texts?.some((txt) => Boolean(txt.content?.trim()))) return true;
    return false;
}

function nextVersionLabelFrom(versions: readonly CanvasNodeVersion[]): string {
    let maxNum = 0;
    for (const item of versions) {
        const match = /^v(\d+)$/i.exec(item.label.trim());
        if (match) maxNum = Math.max(maxNum, Number(match[1]));
    }
    return `v${Math.max(maxNum, versions.length) + 1}`;
}

/** 把当前节点的媒体与参数打包成一条版本快照。 */
export function snapshotCurrentNodeVersion(node: CanvasNodeData, id: string, label = "v1"): CanvasNodeVersion | null {
    if (!hasUsableNodeContent(node)) return null;
    const meta = node.metadata || {};
    const { seed, workflowParams } = extractWorkflowParamSnapshot(meta.workflowValues, meta.model);
    const primaryImage = meta.images?.find((img) => img.id === meta.primaryImageId) || meta.images?.find((img) => Boolean(img.content));
    const primaryText = meta.texts?.find((txt) => txt.id === meta.primaryTextId) || meta.texts?.find((txt) => Boolean(txt.content));
    const storageKey = meta.storageKey ?? primaryImage?.storageKey;
    const naturalWidth = meta.naturalWidth ?? primaryImage?.naturalWidth;
    const naturalHeight = meta.naturalHeight ?? primaryImage?.naturalHeight;
    const bytes = meta.bytes ?? primaryImage?.bytes;
    const mimeType = meta.mimeType ?? primaryImage?.mimeType;
    const cleanImage = (img: NonNullable<CanvasNodeMetadata["images"]>[number]) =>
        Object.fromEntries(Object.entries(img).filter(([, v]) => v !== undefined)) as NonNullable<CanvasNodeMetadata["images"]>[number];
    const cleanText = (txt: NonNullable<CanvasNodeMetadata["texts"]>[number]) =>
        Object.fromEntries(Object.entries(txt).filter(([, v]) => v !== undefined)) as NonNullable<CanvasNodeMetadata["texts"]>[number];
    return {
        id,
        label,
        createdAt: new Date().toISOString(),
        content: meta.content || primaryImage?.content || primaryText?.content || "",
        ...(storageKey !== undefined ? { storageKey } : {}),
        ...(naturalWidth !== undefined ? { naturalWidth } : {}),
        ...(naturalHeight !== undefined ? { naturalHeight } : {}),
        ...(bytes !== undefined ? { bytes } : {}),
        ...(mimeType !== undefined ? { mimeType } : {}),
        ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
        ...(meta.images?.length ? { images: meta.images.map(cleanImage), ...(meta.primaryImageId !== undefined ? { primaryImageId: meta.primaryImageId } : {}) } : {}),
        ...(meta.texts?.length ? { texts: meta.texts.map(cleanText), ...(meta.primaryTextId !== undefined ? { primaryTextId: meta.primaryTextId } : {}) } : {}),
        ...(meta.prompt !== undefined ? { prompt: meta.prompt } : {}),
        ...(meta.inputPrompt !== undefined ? { inputPrompt: meta.inputPrompt } : {}),
        ...(meta.model !== undefined ? { model: meta.model } : {}),
        ...(meta.size !== undefined ? { size: meta.size } : {}),
        ...(seed !== undefined ? { seed } : {}),
        ...(workflowParams ? { workflowParams } : {}),
    };
}

/**
 * 原地重生成开始前调用：将当前已有结果归档到 `versions` 列表，
 * 确保即使本次新生成失败，旧版本仍安全保留在节点内。
 */
export function archiveNodeBeforeRegenerate(
    node: CanvasNodeData | undefined,
    snapshotId: string,
): { versions: CanvasNodeVersion[]; activeVersionId?: string } {
    if (!node) return { versions: [] };
    const existing = node.metadata?.versions ? [...node.metadata.versions] : [];
    if (existing.length > 0) {
        const activeId = node.metadata?.activeVersionId || existing[existing.length - 1]?.id;
        if (activeId && hasUsableNodeContent(node)) {
            const idx = existing.findIndex((item) => item.id === activeId);
            if (idx >= 0) {
                const updated = snapshotCurrentNodeVersion(node, activeId, existing[idx].label);
                if (updated) existing[idx] = { ...existing[idx], ...updated, createdAt: existing[idx].createdAt };
            }
        }
        return { versions: existing, activeVersionId: activeId };
    }
    const first = snapshotCurrentNodeVersion(node, snapshotId, "v1");
    if (!first) return { versions: [] };
    return { versions: [first], activeVersionId: first.id };
}

/**
 * 原地重生成成功后调用：若节点已存在归档版本，则将刚落盘的新内容追加为最新版本并激活。
 * 首次生成（无归档版本）时保持单版本状态，避免无谓冗余。
 */
export function appendGeneratedNodeVersion(node: CanvasNodeData, versionId: string): CanvasNodeData {
    const existing = node.metadata?.versions;
    if (!existing || existing.length === 0) return node;
    if (!hasUsableNodeContent(node)) return node;
    const label = nextVersionLabelFrom(existing);
    const created = snapshotCurrentNodeVersion(node, versionId, label);
    if (!created) return node;
    return {
        ...node,
        metadata: {
            ...node.metadata,
            versions: [...existing, created],
            activeVersionId: created.id,
        },
    };
}

function applyVersionToMetadata(meta: CanvasNodeMetadata | undefined, version: CanvasNodeVersion, versions: CanvasNodeVersion[] | undefined, activeVersionId: string | undefined): CanvasNodeMetadata {
    return {
        ...meta,
        content: version.content,
        storageKey: version.storageKey,
        naturalWidth: version.naturalWidth,
        naturalHeight: version.naturalHeight,
        bytes: version.bytes,
        mimeType: version.mimeType,
        durationMs: version.durationMs,
        images: version.images ? version.images.map((img) => ({ ...img })) : undefined,
        primaryImageId: version.primaryImageId,
        texts: version.texts ? version.texts.map((txt) => ({ ...txt })) : undefined,
        primaryTextId: version.primaryTextId,
        ...(version.prompt !== undefined ? { prompt: version.prompt } : {}),
        ...(version.inputPrompt !== undefined ? { inputPrompt: version.inputPrompt } : {}),
        ...(version.model !== undefined ? { model: version.model } : {}),
        ...(version.size !== undefined ? { size: version.size } : {}),
        status: "success",
        errorDetails: undefined,
        retryBlocked: undefined,
        versions,
        activeVersionId,
    };
}

export function getNodeVersionsInfo(node: CanvasNodeData | undefined): NodeVersionsInfo {
    const versions = node?.metadata?.versions || [];
    if (versions.length === 0) {
        return { versions: [], activeIndex: -1, activeVersion: undefined, count: 0 };
    }
    const foundIdx = node?.metadata?.activeVersionId
        ? versions.findIndex((item) => item.id === node.metadata?.activeVersionId)
        : -1;
    const activeIndex = foundIdx >= 0 ? foundIdx : versions.length - 1;
    return {
        versions,
        activeIndex,
        activeVersion: versions[activeIndex],
        count: versions.length,
    };
}

/** 切换节点当前激活版本，并同步顶层媒体字段（下游连线自动读取新版本）。 */
export function switchNodeVersion(node: CanvasNodeData, targetVersionId: string): CanvasNodeData {
    const versions = node.metadata?.versions;
    if (!versions || versions.length === 0) return node;
    const target = versions.find((item) => item.id === targetVersionId);
    if (!target) return node;
    return {
        ...node,
        metadata: applyVersionToMetadata(node.metadata, target, versions, target.id),
    };
}

/** 节点角标左右箭头快切版本（支持循环）。 */
export function stepNodeVersion(node: CanvasNodeData, delta: -1 | 1): CanvasNodeData {
    const { versions, activeIndex } = getNodeVersionsInfo(node);
    if (versions.length <= 1) return node;
    const nextIdx = (activeIndex + delta + versions.length) % versions.length;
    const target = versions[nextIdx];
    return target ? switchNodeVersion(node, target.id) : node;
}

/** 删除节点内的单条历史版本；若只剩 1 条则自动收起版本栈。 */
export function deleteNodeVersion(node: CanvasNodeData, targetVersionId: string): CanvasNodeData {
    const versions = node.metadata?.versions;
    if (!versions || versions.length <= 1) return node;
    const idx = versions.findIndex((item) => item.id === targetVersionId);
    if (idx < 0) return node;
    const remaining = versions.filter((item) => item.id !== targetVersionId);
    const wasActive = (node.metadata?.activeVersionId || versions[versions.length - 1]?.id) === targetVersionId;
    const nextActive = wasActive
        ? remaining[Math.min(idx, remaining.length - 1)]
        : remaining.find((item) => item.id === node.metadata?.activeVersionId) || remaining[remaining.length - 1];
    if (!nextActive) return node;
    if (remaining.length === 1) {
        return {
            ...node,
            metadata: applyVersionToMetadata(node.metadata, nextActive, undefined, undefined),
        };
    }
    return {
        ...node,
        metadata: applyVersionToMetadata(node.metadata, nextActive, remaining, nextActive.id),
    };
}

/** 仅保留指定版本并清理节点内其余历史废稿。 */
export function keepOnlyNodeVersion(
    node: CanvasNodeData,
    targetVersionId: string,
): { node: CanvasNodeData; removedCount: number } {
    const versions = node.metadata?.versions;
    if (!versions || versions.length <= 1) return { node, removedCount: 0 };
    const target = versions.find((item) => item.id === targetVersionId) || versions[versions.length - 1];
    if (!target) return { node, removedCount: 0 };
    return {
        node: {
            ...node,
            metadata: applyVersionToMetadata(node.metadata, target, undefined, undefined),
        },
        removedCount: versions.length - 1,
    };
}

/** 将节点内某个版本拆出为画布上的独立节点（方便往后接不同分支）。 */
export function extractNodeVersionAsNewNode(
    node: CanvasNodeData,
    targetVersionId: string,
    newNodeId: string,
    offset = { x: 64, y: 48 },
): CanvasNodeData | null {
    const versions = node.metadata?.versions;
    if (!versions || versions.length === 0) return null;
    const target = versions.find((item) => item.id === targetVersionId);
    if (!target) return null;
    const baseMeta = clearVersionFields(applyVersionToMetadata(node.metadata, target, undefined, undefined));
    return {
        ...node,
        id: newNodeId,
        title: `${node.title} (${target.label})`,
        position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
        metadata: baseMeta,
    };
}

/**
 * 原地重生成失败时：若节点内有归档的上一版且顶层媒体已被清空，
 * 立即将画面恢复回上一版（避免好图变空白报错框且无入口切回）。
 */
export function restoreNodeVersionOnFailure(node: CanvasNodeData): CanvasNodeData {
    const versions = node.metadata?.versions;
    if (!versions || versions.length === 0) return node;
    const active = versions.find((item) => item.id === node.metadata?.activeVersionId) || versions[versions.length - 1];
    if (!active) return node;
    const nextVersions = versions.length === 1 ? undefined : versions;
    const nextActiveId = versions.length === 1 ? undefined : active.id;
    return {
        ...node,
        metadata: applyVersionToMetadata(node.metadata, active, nextVersions, nextActiveId),
    };
}
