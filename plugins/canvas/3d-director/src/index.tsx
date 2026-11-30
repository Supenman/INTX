// 3D 导演台画布插件（基于 MIT 开源 3DStudio）：
// - 画布常态零 WebGL 开销：展示定格后的高清机位构图（WebP/PNG）与机位/画幅元信息
// - 重型场景 JSON 独立落盘到插件 IndexedDB（ctx.storage），画布节点仅保留轻量摘要，降低存档与撤销开销
// - 双击或点击进入全屏 3D 导演台，支持上游参考图叠层、下游连线生图与资产入库
import { definePlugin, useCallback, useEffect, useMemo, useRef, useState } from "@infinite-canvas/plugin-sdk";
import type { CanvasNodeContentProps, CanvasNodeContext, CanvasNodeData } from "@infinite-canvas/plugin-sdk";

import {
    openDirectorStudioModal,
    type DirectorCapturePayload,
    type DirectorSceneSummary,
} from "./studio-modal";
import css from "./styles.css";

const NODE_TYPE = "3d-director:stage";
const OPEN_EVENT = "3d-director:open";
const SCENE_KEY_PREFIX = "scene:";

type DirectorNodeMeta = {
    content?: string;
    directorSceneKey?: string;
    directorScene?: Record<string, unknown>;
    directorSummary?: DirectorSceneSummary;
    directorUpdatedAt?: number;
};

function ClapperIcon({ size = 18 }: { size?: number }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
            <path d="m6.2 5.3 3.1 3.9" />
            <path d="m12.4 3.4 3.1 4" />
            <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
    );
}

function findUpstreamImageUrl(ctx: CanvasNodeContext): string {
    const upstream = ctx.getUpstream();
    for (const node of upstream) {
        const meta = node.metadata;
        const content = typeof meta?.content === "string" ? meta.content.trim() : "";
        if (!content) continue;
        if (
            node.type === "image" ||
            content.startsWith("data:image/") ||
            content.startsWith("blob:") ||
            /^https?:\/\/.+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(content)
        ) {
            return content;
        }
    }
    return "";
}

function fitNodeHeight(width: number, naturalWidth?: number, naturalHeight?: number): number {
    if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) return Math.round((width * 9) / 16);
    const ratio = naturalHeight / naturalWidth;
    return Math.max(200, Math.min(540, Math.round(width * ratio)));
}

function createDownstreamImageNode(ctx: CanvasNodeContext, summary?: DirectorSceneSummary) {
    const src = ctx.node;
    const targetId = `img_3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const x = Math.round(src.position.x + src.width + 96);
    const y = Math.round(src.position.y);
    const camHint = summary ? `${summary.activeCamName} (${summary.fov}°, ${summary.aspect})` : "3D 导演台构图";
    ctx.applyOps([
        {
            type: "add_node",
            id: targetId,
            nodeType: "image",
            title: `${src.title || "3D 导演台"} · 渲染出图`,
            position: { x, y },
            width: 360,
            height: 240,
            metadata: {
                composerContent: `严格遵循参考图的 3D 机位透视、人物动作与空间构图（${camHint}），渲染为电影级写实画面，自然光影与细腻材质。`,
            },
        },
        {
            type: "connect_nodes",
            fromNodeId: src.id,
            toNodeId: targetId,
        },
        {
            type: "select_nodes",
            ids: [targetId],
        },
    ]);
}

function DirectorStageNode({ ctx }: CanvasNodeContentProps) {
    const meta = (ctx.node.metadata || {}) as DirectorNodeMeta;
    const snapshotUrl = typeof meta.content === "string" ? meta.content : "";
    const summary = meta.directorSummary;
    const [studioOpen, setStudioOpen] = useState(false);
    const [savedHint, setSavedHint] = useState(false);
    const closeModalRef = useRef<(() => void) | null>(null);

    const upstreamImageUrl = useMemo(() => findUpstreamImageUrl(ctx), [ctx]);

    const handleOpenStudio = useCallback(async () => {
        const latestNode = ctx.getNode(ctx.node.id) || ctx.node;
        const latestMeta = (latestNode.metadata || {}) as DirectorNodeMeta;
        const sceneKey = latestMeta.directorSceneKey || `${SCENE_KEY_PREFIX}${latestNode.id}`;

        // 优先从插件独立 IndexedDB 读取场景 JSON，兼容旧内联字段
        let savedScene: Record<string, unknown> | null = null;
        try {
            savedScene = (await ctx.storage.get<Record<string, unknown>>(sceneKey)) || latestMeta.directorScene || null;
        } catch {
            savedScene = latestMeta.directorScene || null;
        }

        setStudioOpen(true);
        closeModalRef.current = openDirectorStudioModal({
            title: latestNode.title || "3D 导演台",
            sceneJson: savedScene,
            upstreamImageUrl: findUpstreamImageUrl(ctx),
            locale: typeof document !== "undefined" ? document.documentElement.lang || navigator.language : "zh-CN",
            onCaptured: (payload: DirectorCapturePayload) => {
                void ctx.storage.set(sceneKey, payload.sceneJson).catch(() => {});
                const nextHeight = fitNodeHeight(latestNode.width, payload.summary?.width, payload.summary?.height);
                ctx.updateMetadata({
                    content: payload.dataUrl,
                    naturalWidth: payload.summary?.width || 1280,
                    naturalHeight: payload.summary?.height || 720,
                    directorSceneKey: sceneKey,
                    directorScene: undefined,
                    directorSummary: payload.summary,
                    directorUpdatedAt: Date.now(),
                    status: "success",
                });
                if (Math.abs(nextHeight - latestNode.height) >= 12) {
                    ctx.updateNode({ height: nextHeight });
                }
            },
            onSceneSaved: (sceneJson, nextSummary) => {
                void ctx.storage.set(sceneKey, sceneJson).catch(() => {});
                ctx.updateMetadata({
                    directorSceneKey: sceneKey,
                    directorScene: undefined,
                    directorSummary: nextSummary,
                    directorUpdatedAt: Date.now(),
                });
            },
            onClose: () => {
                setStudioOpen(false);
                closeModalRef.current = null;
            },
        });
    }, [ctx]);

    useEffect(() => {
        const off = ctx.on(OPEN_EVENT, (payload) => {
            if (payload === ctx.node.id) void handleOpenStudio();
        });
        return () => {
            off();
            closeModalRef.current?.();
        };
    }, [ctx, handleOpenStudio]);

    const handleSaveAsset = useCallback(
        (event: { stopPropagation: () => void }) => {
            event.stopPropagation();
            if (!snapshotUrl || !ctx.saveAsset) return;
            ctx.saveAsset({
                kind: "image",
                title: `${ctx.node.title || "3D 导演台"}${summary?.activeCamName ? ` · ${summary.activeCamName}` : ""}`,
                url: snapshotUrl,
                tags: ["3D导演台", summary?.aspect || "16:9"],
                source: "3d-director",
            });
            setSavedHint(true);
            window.setTimeout(() => setSavedHint(false), 1800);
        },
        [ctx, snapshotUrl, summary],
    );

    const handleCreateDownstream = useCallback(
        (event: { stopPropagation: () => void }) => {
            event.stopPropagation();
            createDownstreamImageNode(ctx, summary);
        },
        [ctx, summary],
    );

    return (
        <div
            className={`d3s-node${ctx.isSelected ? " is-selected" : ""}`}
            onDoubleClick={(e) => {
                e.stopPropagation();
                void handleOpenStudio();
            }}
        >
            {snapshotUrl ? (
                <div className="d3s-preview-wrap">
                    <img className="d3s-preview-img" src={snapshotUrl} alt={ctx.node.title || "3D 导演台定格帧"} draggable={false} />
                    <div className="d3s-badge-row">
                        <span className="d3s-badge">
                            <ClapperIcon size={12} />
                            <span>{summary ? `${summary.activeCamName} · ${summary.fov}° · ${summary.aspect}` : "3D 导演台"}</span>
                        </span>
                        {summary ? (
                            <span className="d3s-badge">
                                {summary.characterCount} 角色 · {summary.cameraCount} 机位
                            </span>
                        ) : null}
                    </div>
                    <div className="d3s-hover-bar">
                        <div className="d3s-hover-actions">
                            <button
                                type="button"
                                className="d3s-btn d3s-btn-primary"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    void handleOpenStudio();
                                }}
                            >
                                {studioOpen ? "编辑中…" : "继续编辑"}
                            </button>
                            <button type="button" className="d3s-btn" onClick={handleCreateDownstream}>
                                连线生图
                            </button>
                        </div>
                        {ctx.saveAsset ? (
                            <button type="button" className="d3s-btn" onClick={handleSaveAsset}>
                                {savedHint ? "已入库" : "存资产"}
                            </button>
                        ) : null}
                    </div>
                </div>
            ) : (
                <div className="d3s-empty">
                    <div className="d3s-empty-icon">
                        <ClapperIcon size={20} />
                    </div>
                    <div className="d3s-empty-title">3D 导演台</div>
                    <div className="d3s-empty-sub">
                        全屏搭建 3D 场景、人偶 IK 摆姿与多机位构图，定格输出参考帧并直接连线下游生图/生视频。
                    </div>
                    <div className="d3s-pills">
                        <span className="d3s-pill">人偶 IK 摆姿</span>
                        <span className="d3s-pill">多机位 / 时间轴</span>
                        <span className="d3s-pill">白模道具库</span>
                        {upstreamImageUrl ? <span className="d3s-pill d3s-pill-accent">已接入上游参考图</span> : null}
                    </div>
                    <button
                        type="button"
                        className="d3s-cta"
                        onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenStudio();
                        }}
                    >
                        {studioOpen ? "导演台已打开…" : "打开 3D 导演台"}
                    </button>
                </div>
            )}
        </div>
    );
}

export default definePlugin({
    id: "3d-director",
    name: "3D 导演台 (3DStudio)",
    version: "1.0.0",
    description: "基于开源 3DStudio 的三维分镜与人偶摆姿导演台：全屏 WebGL 编辑、机位定格输出、直接连线下游生图/生视频",
    css,
    nodes: [
        {
            type: NODE_TYPE,
            title: "3D 导演台",
            icon: "clapperboard",
            description: "三维人偶摆姿、多机位运镜与白模场景导演台，定格帧可直接连线下游生图/生视频",
            defaultSize: { width: 420, height: 260 },
            defaultMetadata: {
                status: "idle",
            },
            minimapColor: "#52525b",
            showInCreateMenu: true,
            hasSourceHandle: true,
            hidePanel: true,
            keepAspectRatio: (node: CanvasNodeData) => Boolean(node.metadata?.content),
            resource: (node: CanvasNodeData) => {
                const url = typeof node.metadata?.content === "string" ? node.metadata.content : "";
                return url ? { kind: "image", url } : null;
            },
            Content: DirectorStageNode,
            onDoubleClick: (ctx: CanvasNodeContext) => {
                ctx.emit(OPEN_EVENT, ctx.node.id);
                return true;
            },
            toolbar: (ctx: CanvasNodeContext) => {
                const meta = (ctx.node.metadata || {}) as DirectorNodeMeta;
                const hasSnapshot = typeof meta.content === "string" && meta.content.length > 0;
                const items = [
                    {
                        id: "open-studio",
                        title: "打开全屏 3D 导演台编辑器",
                        label: hasSnapshot ? "编辑场景" : "打开导演台",
                        icon: "clapperboard",
                        onClick: () => ctx.emit(OPEN_EVENT, ctx.node.id),
                    },
                ];
                if (hasSnapshot) {
                    items.push({
                        id: "spawn-image",
                        title: "在右侧创建已连线的下游生图节点",
                        label: "连线生图",
                        icon: "sparkles",
                        onClick: () => createDownstreamImageNode(ctx, meta.directorSummary),
                    });
                    if (ctx.saveAsset) {
                        items.push({
                            id: "save-asset",
                            title: "将当前定格帧保存到个人资产库",
                            label: "存入资产库",
                            icon: "folder-plus",
                            onClick: () => {
                                ctx.saveAsset?.({
                                    kind: "image",
                                    title: `${ctx.node.title || "3D 导演台"}${meta.directorSummary?.activeCamName ? ` · ${meta.directorSummary.activeCamName}` : ""}`,
                                    url: meta.content as string,
                                    tags: ["3D导演台", meta.directorSummary?.aspect || "16:9"],
                                    source: "3d-director",
                                });
                            },
                        });
                    }
                }
                return items;
            },
        },
    ],
});
