import { describe, expect, it } from "vitest";

import { projectSnapshotCodec } from "@/infrastructure/storage/snapshot-storage";
import { CanvasNodeType, type CanvasNodeData } from "@/types/canvas";
import {
    appendGeneratedNodeVersion,
    archiveNodeBeforeRegenerate,
    deleteNodeVersion,
    extractNodeVersionAsNewNode,
    getNodeVersionsInfo,
    keepOnlyNodeVersion,
    restoreNodeVersionOnFailure,
    stepNodeVersion,
    switchNodeVersion,
} from "./node-versions";

function makeImageNode(overrides: Partial<CanvasNodeData> = {}): CanvasNodeData {
    return {
        id: "node-1",
        type: CanvasNodeType.Image,
        title: "Portrait",
        position: { x: 100, y: 200 },
        width: 320,
        height: 400,
        metadata: {
            content: "blob:v1",
            storageKey: "image:k1",
            naturalWidth: 1024,
            naturalHeight: 1024,
            bytes: 12000,
            mimeType: "image/png",
            prompt: "sunset portrait",
            model: "comfy-flux",
            size: "1024x1024",
            status: "success",
            workflowValues: { "comfy-flux": { seed: 42, steps: 20 } },
        },
        ...overrides,
    };
}

describe("domain/node/node-versions", () => {
    it("archives existing content into v1 before regenerate and appends v2 on completion", () => {
        const node = makeImageNode();
        const archived = archiveNodeBeforeRegenerate(node, "ver-1");
        expect(archived.versions).toHaveLength(1);
        expect(archived.versions[0].label).toBe("v1");
        expect(archived.versions[0].seed).toBe(42);
        expect(archived.versions[0].workflowParams).toEqual({ steps: 20 });

        const regenerating: CanvasNodeData = {
            ...node,
            metadata: {
                ...node.metadata,
                versions: archived.versions,
                activeVersionId: archived.activeVersionId,
                content: "blob:v2",
                storageKey: "image:k2",
                prompt: "neon portrait",
                workflowValues: { "comfy-flux": { seed: 99, steps: 28 } },
            },
        };
        const committed = appendGeneratedNodeVersion(regenerating, "ver-2");
        const info = getNodeVersionsInfo(committed);
        expect(info.count).toBe(2);
        expect(info.activeIndex).toBe(1);
        expect(info.activeVersion?.label).toBe("v2");
        expect(info.activeVersion?.storageKey).toBe("image:k2");
        expect(committed.metadata?.content).toBe("blob:v2");
    });

    it("switches and steps between versions while syncing top-level content and storageKey", () => {
        const base = makeImageNode();
        const archived = archiveNodeBeforeRegenerate(base, "ver-1");
        const withTwo = appendGeneratedNodeVersion(
            {
                ...base,
                metadata: {
                    ...base.metadata,
                    versions: archived.versions,
                    activeVersionId: archived.activeVersionId,
                    content: "blob:v2",
                    storageKey: "image:k2",
                    prompt: "second prompt",
                },
            },
            "ver-2",
        );

        const prev = stepNodeVersion(withTwo, -1);
        expect(prev.metadata?.activeVersionId).toBe("ver-1");
        expect(prev.metadata?.content).toBe("blob:v1");
        expect(prev.metadata?.storageKey).toBe("image:k1");
        expect(prev.metadata?.prompt).toBe("sunset portrait");

        const switched = switchNodeVersion(prev, "ver-2");
        expect(switched.metadata?.activeVersionId).toBe("ver-2");
        expect(switched.metadata?.content).toBe("blob:v2");
        expect(switched.metadata?.storageKey).toBe("image:k2");
    });

    it("deletes a version, keeps only active version, and extracts a version to a standalone node", () => {
        const base = makeImageNode();
        const archived = archiveNodeBeforeRegenerate(base, "ver-1");
        const withTwo = appendGeneratedNodeVersion(
            { ...base, metadata: { ...base.metadata, versions: archived.versions, activeVersionId: archived.activeVersionId, content: "blob:v2", storageKey: "image:k2" } },
            "ver-2",
        );
        const withThree = appendGeneratedNodeVersion(
            { ...withTwo, metadata: { ...withTwo.metadata, content: "blob:v3", storageKey: "image:k3" } },
            "ver-3",
        );

        const extracted = extractNodeVersionAsNewNode(withThree, "ver-2", "node-extracted");
        expect(extracted?.id).toBe("node-extracted");
        expect(extracted?.title).toBe("Portrait (v2)");
        expect(extracted?.metadata?.content).toBe("blob:v2");
        expect(extracted?.metadata?.versions).toBeUndefined();
        expect(extracted?.position).toEqual({ x: 164, y: 248 });

        const afterDelete = deleteNodeVersion(withThree, "ver-3");
        expect(afterDelete.metadata?.versions).toHaveLength(2);
        expect(afterDelete.metadata?.activeVersionId).toBe("ver-2");
        expect(afterDelete.metadata?.content).toBe("blob:v2");

        const { node: kept, removedCount } = keepOnlyNodeVersion(afterDelete, "ver-1");
        expect(removedCount).toBe(1);
        expect(kept.metadata?.versions).toBeUndefined();
        expect(kept.metadata?.activeVersionId).toBeUndefined();
        expect(kept.metadata?.content).toBe("blob:v1");
        expect(kept.metadata?.storageKey).toBe("image:k1");
    });

    it("produces snapshot-codec-valid metadata with no illegal nested undefined fields", () => {
        const sparseNode: CanvasNodeData = {
            id: "node-sparse",
            type: CanvasNodeType.Image,
            title: "Sparse",
            position: { x: 0, y: 0 },
            width: 300,
            height: 400,
            metadata: {
                content: "blob:v1",
                status: "success",
                images: [{ id: "img-1", status: "success", content: "blob:v1", naturalWidth: 512, naturalHeight: 512, bytes: 100, mimeType: "image/png", errorDetails: undefined }],
            },
        };
        const archived = archiveNodeBeforeRegenerate(sparseNode, "ver-1");
        const withTwo = appendGeneratedNodeVersion(
            { ...sparseNode, metadata: { ...sparseNode.metadata, versions: archived.versions, activeVersionId: archived.activeVersionId, content: "blob:v2" } },
            "ver-2",
        );
        const encoded = projectSnapshotCodec.copy({
            projects: [{ id: "p1", title: "Demo", nodes: [withTwo], connections: [], chatSessions: [], activeChatId: null, backgroundMode: "dots", showImageInfo: false, viewport: { x: 0, y: 0, k: 1 }, createdAt: "2026-01-01", updatedAt: "2026-01-01" }],
            deletedProjects: [],
        });
        expect(encoded.ok).toBe(true);
    });

    it("restores archived v1 content when v2 generation fails so the node never goes blank", () => {
        const node = makeImageNode();
        const archived = archiveNodeBeforeRegenerate(node, "ver-1");
        const failedNode: CanvasNodeData = {
            ...node,
            metadata: {
                ...node.metadata,
                versions: archived.versions,
                activeVersionId: archived.activeVersionId,
                content: undefined,
                storageKey: undefined,
                status: "error",
                errorDetails: "CUDA out of memory",
            },
        };
        const restored = restoreNodeVersionOnFailure(failedNode);
        expect(restored.metadata?.status).toBe("success");
        expect(restored.metadata?.content).toBe("blob:v1");
        expect(restored.metadata?.storageKey).toBe("image:k1");
        expect(restored.metadata?.versions).toBeUndefined();
    });
});
