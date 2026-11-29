import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { nanoid } from "nanoid";
import { App, Button, Dropdown, InputNumber, Modal, Popover, Select, Tooltip } from "antd";
import {
    Clapperboard,
    Download,
    Film,
    Image as ImageIcon,
    Link2,
    Maximize2,
    MoreHorizontal,
    Plus,
    Scissors,
    Send,
    Sparkles,
    Trash2,
} from "lucide-react";

import {
    buildAiSplitPrompt,
    createDefaultStoryboardSheet,
    createEmptyShot,
    exportStoryboardMarkdown,
    parseAiStoryboardResponse,
    parseStoryboardSheet,
    serializeStoryboardSheet,
    totalStoryboardDuration,
    type StoryboardSheetData,
    type StoryboardShot,
    type StoryboardStage,
} from "@/domain/node/storyboard-sheet";
import { saveFile } from "@/lib/runtime/save-file";
import { requestImageQuestion } from "@/services/api/image";
import { assetCoverUrl, useAssetStore } from "@/stores/use-asset-store";
import { modelOptionName, selectableModelsByCapability, useConfigStore } from "@/stores/use-config-store";
import type { CanvasAgentOp } from "@/lib/canvas/canvas-agent-ops";
import { CanvasNodeType } from "@/types/canvas";
import type { CanvasNodeContext } from "@/types/canvas-plugin";

export const STORYBOARD_ACTION_EVENT = "intx:storyboard-sheet-action";

export type StoryboardSheetActionDetail =
    | { kind: "spawn-images"; sourceNodeId: string; shots: StoryboardShot[] }
    | { kind: "spawn-videos"; sourceNodeId: string; shots: StoryboardShot[] }
    | { kind: "open-editing-studio"; sourceNodeId: string };

const STAGE_ITEMS: Array<{ key: StoryboardStage; label: string }> = [
    { key: "script", label: "分镜" },
    { key: "frames", label: "分镜图（可选）" },
    { key: "video", label: "视频" },
    { key: "assemble", label: "合并成片" },
];

export function StoryboardSheetNode({ ctx }: { ctx: CanvasNodeContext }) {
    const { message } = App.useApp();
    const navigate = useNavigate();
    const config = useConfigStore((state) => state.config);
    const assets = useAssetStore((state) => state.assets);
    const [fullscreen, setFullscreen] = useState(false);
    const [splitting, setSplitting] = useState(false);
    const [selectedTextModel, setSelectedTextModel] = useState(() => config.textModel || "");

    const sheet = useMemo(() => parseStoryboardSheet(ctx.node.metadata?.content), [ctx.node.metadata?.content]);
    const textModels = useMemo(() => selectableModelsByCapability(config, "text"), [config]);
    const activeTextModel = selectedTextModel || config.textModel || textModels[0] || "";
    const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

    const commitSheet = (next: StoryboardSheetData) => {
        ctx.updateMetadata({ content: serializeStoryboardSheet(next) });
    };

    const updateShot = (shotId: string, patch: Partial<StoryboardShot>) => {
        commitSheet({
            ...sheet,
            shots: sheet.shots.map((shot) => (shot.id === shotId ? { ...shot, ...patch } : shot)),
        });
    };

    const addShot = () => {
        commitSheet({
            ...sheet,
            shots: [...sheet.shots, createEmptyShot(sheet.shots.length + 1, sheet.defaultDurationSec)],
        });
    };

    const removeShot = (shotId: string) => {
        const nextShots = sheet.shots.filter((shot) => shot.id !== shotId);
        commitSheet({
            ...sheet,
            shots: nextShots.length > 0 ? nextShots : [createEmptyShot(1, sheet.defaultDurationSec)],
        });
    };

    const handleExportMarkdown = async () => {
        const md = exportStoryboardMarkdown(ctx.node.title || "分镜脚本", sheet.shots);
        const fileName = `${(ctx.node.title || "分镜脚本").replace(/[\\/:*?"<>|]/g, "_")}.md`;
        const outcome = await saveFile(new Blob([md], { type: "text/markdown;charset=utf-8" }), fileName);
        if (outcome.status === "saved") message.success("已导出分镜 Markdown");
        else if (outcome.status === "failed") message.error("导出分镜 Markdown 失败");
    };

    const handleSplitStory = async () => {
        const text = sheet.draftStory.trim();
        if (!text) {
            message.warning("请先在底部输入剧情或脚本");
            return;
        }
        if (sheet.splitMode === "lines") {
            const parsed = parseAiStoryboardResponse(text, sheet.defaultDurationSec);
            if (!parsed.length) return;
            commitSheet({ ...sheet, shots: parsed, stage: "script" });
            message.success(`已按行拆分为 ${parsed.length} 个镜头`);
            return;
        }
        if (!activeTextModel) {
            message.warning("请先在模型配置中配置文本模型，或切换为「按行拆分」");
            return;
        }
        setSplitting(true);
        let accumulated = "";
        try {
            await requestImageQuestion(
                { ...config, model: activeTextModel, textModel: activeTextModel },
                [{ role: "user", content: buildAiSplitPrompt(text, sheet.defaultDurationSec) }],
                (delta) => {
                    accumulated += delta;
                },
            );
            const shots = parseAiStoryboardResponse(accumulated, sheet.defaultDurationSec);
            if (!shots.length) {
                message.warning("模型未返回可识别的分镜内容，请重试");
                return;
            }
            commitSheet({ ...sheet, shots, stage: "script" });
            message.success(`AI 已自动拆分为 ${shots.length} 个镜头`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "AI 拆镜失败");
        } finally {
            setSplitting(false);
        }
    };

    const dispatchAction = (detail: StoryboardSheetActionDetail) => {
        if (detail.kind === "open-editing-studio") {
            navigate("/editing-studio");
            return;
        }
        const ops: CanvasAgentOp[] = [];
        const baseX = ctx.node.position.x;
        const isVideo = detail.kind === "spawn-videos";
        const colGap = 440;
        const createdIds: string[] = [];
        const updatedShots = sheet.shots.map((shot) => ({ ...shot }));

        // 若镜头关联了资产库角色/场景图，自动在分镜表下方先创建参考图节点并与对应镜头连线
        const assetNodeIdByAssetId = new Map<string, string>();
        const uniqueAssetIds: string[] = [];
        for (const shot of detail.shots) {
            for (const aid of shot.assetIds) {
                if (!uniqueAssetIds.includes(aid) && assetMap.has(aid)) uniqueAssetIds.push(aid);
            }
        }
        const assetRowY = ctx.node.position.y + ctx.node.height + 56;
        let assetCol = 0;
        for (const aid of uniqueAssetIds) {
            const asset = assetMap.get(aid);
            if (!asset) continue;
            const cover = assetCoverUrl(asset);
            if (!cover) continue;
            const assetNodeId = nanoid();
            assetNodeIdByAssetId.set(aid, assetNodeId);
            ops.push({
                type: "add_node",
                id: assetNodeId,
                nodeType: CanvasNodeType.Image,
                title: asset.title || "参考资产",
                position: { x: baseX + assetCol * 320, y: assetRowY },
                width: 280,
                height: 220,
                metadata: {
                    content: cover,
                    storageKey: "storageKey" in asset.data ? asset.data.storageKey : undefined,
                    status: "success",
                },
            });
            assetCol += 1;
        }

        const assetRowOffset = assetCol > 0 ? 280 : 0;
        const baseY = ctx.node.position.y + ctx.node.height + assetRowOffset + (isVideo ? 520 : 64);

        detail.shots.forEach((shot, index) => {
            const newId = nanoid();
            createdIds.push(newId);
            const promptText = isVideo ? (shot.videoPrompt || shot.imagePrompt) : (shot.imagePrompt || shot.videoPrompt);
            const fullPrompt = shot.narration ? `${promptText}\n台词/旁白：${shot.narration}` : promptText;
            const posX = baseX + index * colGap;
            ops.push({
                type: "add_node",
                id: newId,
                nodeType: isVideo ? CanvasNodeType.Video : CanvasNodeType.Image,
                title: `镜 ${index + 1}${isVideo ? " · 视频" : " · 分镜图"}`,
                position: { x: posX, y: baseY },
                metadata: {
                    prompt: fullPrompt,
                    inputPrompt: fullPrompt,
                    ...(isVideo ? { seconds: String(shot.durationSec) } : {}),
                },
            });

            const idxInSheet = updatedShots.findIndex((s) => s.id === shot.id);
            if (isVideo && shot.frameNodeId && ctx.getNode(shot.frameNodeId)) {
                ops.push({ type: "connect_nodes", fromNodeId: shot.frameNodeId, toNodeId: newId });
            } else {
                ops.push({ type: "connect_nodes", fromNodeId: ctx.node.id, toNodeId: newId });
            }
            for (const aid of shot.assetIds) {
                const refNodeId = assetNodeIdByAssetId.get(aid);
                if (refNodeId) ops.push({ type: "connect_nodes", fromNodeId: refNodeId, toNodeId: newId });
            }
            if (idxInSheet !== -1) {
                if (isVideo) updatedShots[idxInSheet].videoNodeId = newId;
                else updatedShots[idxInSheet].frameNodeId = newId;
            }
        });

        if (createdIds.length > 0) {
            ops.push({ type: "select_nodes", ids: createdIds });
            ctx.applyOps(ops);
            commitSheet({ ...sheet, shots: updatedShots });
            message.success(`已在画布创建 ${createdIds.length} 个${isVideo ? "视频" : "分镜图"}节点`);
        }
    };

    const validShots = useMemo(
        () => sheet.shots.filter((s) => Boolean(s.videoPrompt.trim() || s.imagePrompt.trim() || s.narration.trim())),
        [sheet.shots],
    );

    const totalSec = totalStoryboardDuration(sheet.shots);

    const renderBody = (isModal: boolean) => (
        <div
            onWheel={(e) => e.stopPropagation()}
            className={`flex h-full w-full flex-col overflow-hidden text-xs ${isModal ? "h-[74vh]" : ""}`}
            style={{ background: ctx.theme.node.panel, color: ctx.theme.node.text }}
        >
            {/* 顶部栏（非全屏态可按住直接拖动整个分镜节点） */}
            <div
                className={`flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2.5 ${isModal ? "" : "cursor-grab active:cursor-grabbing"}`}
                style={{ borderColor: ctx.theme.toolbar.border }}
            >
                <div className="flex min-w-0 items-center gap-2">
                    <Clapperboard className="size-4 shrink-0 opacity-80" />
                    <span className="truncate font-semibold">{ctx.node.title || "分镜脚本"}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                    <span className="mr-1 tabular-nums text-[length:var(--fs-label)] opacity-65">
                        {sheet.shots.length} 镜 · {totalSec}s
                    </span>
                    <Tooltip title="导出 Markdown">
                        <button
                            type="button"
                            onClick={handleExportMarkdown}
                            className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            aria-label="导出分镜"
                        >
                            <Download className="size-3.5" />
                        </button>
                    </Tooltip>
                    {!isModal ? (
                        <Tooltip title="全屏编辑">
                            <button
                                type="button"
                                onClick={() => setFullscreen(true)}
                                className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                aria-label="全屏编辑"
                            >
                                <Maximize2 className="size-3.5" />
                            </button>
                        </Tooltip>
                    ) : null}
                    <Dropdown
                        trigger={["click"]}
                        menu={{
                            items: [
                                {
                                    key: "reset",
                                    label: "重置为空白 3 镜",
                                    onClick: () => commitSheet(createDefaultStoryboardSheet()),
                                },
                            ],
                        }}
                    >
                        <button
                            type="button"
                            className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            aria-label="更多操作"
                        >
                            <MoreHorizontal className="size-3.5" />
                        </button>
                    </Dropdown>
                </div>
            </div>

            <div data-canvas-no-zoom onPointerDown={(e) => e.stopPropagation()} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* 四阶段流程条 */}
            <div
                className="flex shrink-0 items-center justify-center gap-2 border-b px-4 py-2"
                style={{ borderColor: ctx.theme.toolbar.border, background: ctx.theme.node.fill }}
            >
                {STAGE_ITEMS.map((item, idx) => {
                    const active = sheet.stage === item.key;
                    return (
                        <div key={item.key} className="flex items-center gap-2">
                            {idx > 0 ? <span className="h-px w-6 opacity-25" style={{ background: ctx.theme.node.text }} /> : null}
                            <button
                                type="button"
                                onClick={() => commitSheet({ ...sheet, stage: item.key })}
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-0.5 text-[length:var(--fs-label)] transition hover:opacity-100"
                                style={{
                                    color: active ? ctx.theme.node.text : ctx.theme.node.muted,
                                    fontWeight: active ? 600 : 400,
                                    background: active ? ctx.theme.toolbar.activeBg : "transparent",
                                }}
                            >
                                <span
                                    className="size-1.5 rounded-full"
                                    style={{ background: active ? ctx.theme.node.text : ctx.theme.node.muted }}
                                />
                                <span>{item.label}</span>
                            </button>
                        </div>
                    );
                })}
            </div>

            {/* 非分镜阶段快捷执行栏 */}
            {sheet.stage !== "script" ? (
                <div
                    className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2"
                    style={{ borderColor: ctx.theme.toolbar.border, background: ctx.theme.toolbar.activeBg }}
                >
                    {sheet.stage === "frames" ? (
                        <>
                            <span className="text-[length:var(--fs-label)] opacity-80">
                                将当前 {validShots.length} 个有效分镜一键展开为画布图片节点（自动带入画面提示词与关联参考图）
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<ImageIcon className="size-3.5" />}
                                disabled={!validShots.length}
                                onClick={() => dispatchAction({ kind: "spawn-images", sourceNodeId: ctx.node.id, shots: validShots })}
                            >
                                批量创建分镜图节点 ({validShots.length})
                            </Button>
                        </>
                    ) : sheet.stage === "video" ? (
                        <>
                            <span className="text-[length:var(--fs-label)] opacity-80">
                                将当前 {validShots.length} 个有效分镜一键展开为画布视频节点（自动带入视频提示词与单镜时长）
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<Film className="size-3.5" />}
                                disabled={!validShots.length}
                                onClick={() => dispatchAction({ kind: "spawn-videos", sourceNodeId: ctx.node.id, shots: validShots })}
                            >
                                批量创建视频节点 ({validShots.length})
                            </Button>
                        </>
                    ) : (
                        <>
                            <span className="text-[length:var(--fs-label)] opacity-80">
                                分镜素材就绪后，可直接进入 INTX 剪辑台按时间线拼接、配音并导出成片
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<Scissors className="size-3.5" />}
                                onClick={() => dispatchAction({ kind: "open-editing-studio", sourceNodeId: ctx.node.id })}
                            >
                                打开 INTX 剪辑台
                            </Button>
                        </>
                    )}
                </div>
            ) : null}

            {/* 可编辑分镜表 */}
            <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto">
                <table className="w-full border-collapse text-left">
                    <thead
                        className="sticky top-0 z-10 border-b text-[length:var(--fs-label)]"
                        style={{ background: ctx.theme.node.panel, borderColor: ctx.theme.toolbar.border, color: ctx.theme.node.muted }}
                    >
                        <tr>
                            <th className="w-10 px-2.5 py-2 font-medium">序号</th>
                            <th className="w-20 px-2 py-2 font-medium">时长</th>
                            <th className="px-2 py-2 font-medium">
                                <button
                                    type="button"
                                    onClick={() => commitSheet({ ...sheet, promptMode: sheet.promptMode === "video" ? "image" : "video" })}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium transition hover:opacity-100"
                                    style={{ color: ctx.theme.node.text }}
                                    title="点击切换视频提示词 / 画面提示词"
                                >
                                    <span>{sheet.promptMode === "video" ? "视频提示词" : "画面提示词"}</span>
                                    <span className="text-[length:var(--fs-micro)] opacity-55">⇄</span>
                                </button>
                            </th>
                            <th className="w-40 px-2 py-2 font-medium">台词/旁白</th>
                            <th className="w-28 px-2 py-2 font-medium">关联资产</th>
                            <th className="w-8 px-1 py-2" />
                        </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: ctx.theme.toolbar.border }}>
                        {sheet.shots.map((shot, idx) => {
                            const promptValue = sheet.promptMode === "video" ? shot.videoPrompt : shot.imagePrompt;
                            const linkedAssets = shot.assetIds.map((id) => assetMap.get(id)).filter((a): a is NonNullable<typeof a> => Boolean(a));
                            return (
                                <tr key={shot.id} className="align-top transition-colors hover:bg-[var(--surface-card-hover)]/40" style={{ borderColor: ctx.theme.toolbar.border }}>
                                    <td className="px-2.5 py-2 font-mono text-[length:var(--fs-label)] tabular-nums opacity-60">{idx + 1}</td>
                                    <td className="px-2 py-1.5">
                                        <div className="flex items-center gap-1">
                                            <InputNumber
                                                size="small"
                                                min={1}
                                                max={60}
                                                controls={false}
                                                className="!w-11"
                                                value={shot.durationSec}
                                                onChange={(val) => updateShot(shot.id, { durationSec: typeof val === "number" && val > 0 ? Math.round(val) : 6 })}
                                            />
                                            <span className="text-[length:var(--fs-label)] opacity-55">秒</span>
                                        </div>
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <textarea
                                            rows={2}
                                            value={promptValue}
                                            onChange={(e) =>
                                                updateShot(
                                                    shot.id,
                                                    sheet.promptMode === "video"
                                                        ? { videoPrompt: e.target.value, ...(!shot.imagePrompt ? { imagePrompt: e.target.value } : {}) }
                                                        : { imagePrompt: e.target.value, ...(!shot.videoPrompt ? { videoPrompt: e.target.value } : {}) },
                                                )
                                            }
                                            placeholder={sheet.promptMode === "video" ? "描述视频运动、镜头和动作..." : "描述画面构图、景别和光影..."}
                                            className="w-full resize-none bg-transparent text-xs leading-4.5 outline-none placeholder:text-muted-foreground/60"
                                        />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <textarea
                                            rows={2}
                                            value={shot.narration}
                                            onChange={(e) => updateShot(shot.id, { narration: e.target.value })}
                                            placeholder="台词或旁白"
                                            className="w-full resize-none bg-transparent text-xs leading-4.5 outline-none placeholder:text-muted-foreground/60"
                                        />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <Popover
                                            trigger="click"
                                            placement="bottomRight"
                                            content={
                                                <div className="w-56 space-y-2" data-canvas-no-zoom>
                                                    <div className="text-xs font-medium">选择关联资产</div>
                                                    <Select
                                                        mode="multiple"
                                                        className="w-full"
                                                        placeholder="从资产库选择角色/场景"
                                                        value={shot.assetIds}
                                                        onChange={(ids) => updateShot(shot.id, { assetIds: ids })}
                                                        options={assets.map((a) => ({ value: a.id, label: a.title }))}
                                                    />
                                                </div>
                                            }
                                        >
                                            <button
                                                type="button"
                                                className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[length:var(--fs-label)] transition hover:bg-[var(--surface-card-hover)]"
                                                style={{ color: linkedAssets.length ? ctx.theme.node.text : ctx.theme.node.muted }}
                                            >
                                                {linkedAssets.length > 0 ? (
                                                    <>
                                                        {assetCoverUrl(linkedAssets[0]) ? (
                                                            <img src={assetCoverUrl(linkedAssets[0])} alt="" className="size-4 shrink-0 rounded object-cover" />
                                                        ) : (
                                                            <Link2 className="size-3 shrink-0" />
                                                        )}
                                                        <span className="truncate">
                                                            {linkedAssets[0].title}
                                                            {linkedAssets.length > 1 ? ` +${linkedAssets.length - 1}` : ""}
                                                        </span>
                                                    </>
                                                ) : (
                                                    <span>未关联</span>
                                                )}
                                            </button>
                                        </Popover>
                                    </td>
                                    <td className="px-1 py-1.5">
                                        <button
                                            type="button"
                                            onClick={() => removeShot(shot.id)}
                                            className="grid size-6 cursor-pointer place-items-center rounded opacity-40 transition hover:bg-destructive/15 hover:text-destructive hover:opacity-100"
                                            aria-label="删除行"
                                        >
                                            <Trash2 className="size-3" />
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                <button
                    type="button"
                    onClick={addShot}
                    className="flex w-full cursor-pointer items-center justify-center gap-1 border-t py-2 text-[length:var(--fs-label)] opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                    style={{ borderColor: ctx.theme.toolbar.border }}
                >
                    <Plus className="size-3.5" />
                    <span>添加行</span>
                </button>
            </div>

            {/* 底部 AI 自动拆镜输入栏 */}
            <div
                className="shrink-0 border-t p-2.5"
                style={{ borderColor: ctx.theme.toolbar.border, background: ctx.theme.node.fill }}
            >
                <textarea
                    rows={2}
                    value={sheet.draftStory}
                    onChange={(e) => commitSheet({ ...sheet, draftStory: e.target.value })}
                    placeholder="输入剧本或剧情，以及总时长等要求，自动拆分为镜头..."
                    className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none placeholder:text-muted-foreground/60"
                    style={{ background: ctx.theme.node.panel, borderColor: ctx.theme.toolbar.border, color: ctx.theme.node.text }}
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Select
                            size="small"
                            className="w-36"
                            value={activeTextModel || undefined}
                            placeholder="选择文本模型"
                            onChange={(val) => setSelectedTextModel(val)}
                            options={textModels.map((m) => ({ value: m, label: modelOptionName(m) }))}
                        />
                        <Select
                            size="small"
                            className="w-24"
                            value={sheet.splitMode}
                            onChange={(val) => commitSheet({ ...sheet, splitMode: val })}
                            options={[
                                { value: "auto", label: "AI 自动拆分" },
                                { value: "lines", label: "按行拆分" },
                            ]}
                        />
                        <Select
                            size="small"
                            className="w-24"
                            value={sheet.defaultDurationSec}
                            onChange={(val) => commitSheet({ ...sheet, defaultDurationSec: val })}
                            options={[4, 5, 6, 8, 10].map((sec) => ({ value: sec, label: `单镜 ${sec}s` }))}
                        />
                    </div>
                    <Button
                        size="small"
                        type="primary"
                        loading={splitting}
                        icon={sheet.splitMode === "auto" ? <Sparkles className="size-3.5" /> : <Send className="size-3.5" />}
                        onClick={() => void handleSplitStory()}
                    >
                        {sheet.splitMode === "auto" ? "AI 拆镜" : "拆为分镜"}
                    </Button>
                </div>
            </div>
            </div>
        </div>
    );

    return (
        <>
            {renderBody(false)}
            <Modal
                open={fullscreen}
                onCancel={() => setFullscreen(false)}
                footer={null}
                width="min(1080px, 92vw)"
                centered
                destroyOnHidden
                styles={{ body: { padding: 0, overflow: "hidden", borderRadius: "var(--r-xl)" } }}
            >
                {renderBody(true)}
            </Modal>
        </>
    );
}
