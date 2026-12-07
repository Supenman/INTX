import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { nanoid } from "nanoid";
import { App, Button, Dropdown, InputNumber, Modal, Popover, Select, Tooltip } from "antd";
import { useTranslation } from "react-i18next";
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

const STAGE_ITEMS: Array<{ key: StoryboardStage; labelKey: string }> = [
    { key: "script", labelKey: "canvas.storyboardSheet.stageScript" },
    { key: "frames", labelKey: "canvas.storyboardSheet.stageFrames" },
    { key: "video", labelKey: "canvas.storyboardSheet.stageVideo" },
    { key: "assemble", labelKey: "canvas.storyboardSheet.stageAssemble" },
];

export function StoryboardSheetNode({ ctx }: { ctx: CanvasNodeContext }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const { id: projectId } = useParams();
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
        const md = exportStoryboardMarkdown(ctx.node.title || t("canvas.storyboardSheet.title"), sheet.shots);
        const fileName = `${(ctx.node.title || t("canvas.storyboardSheet.title")).replace(/[\\/:*?"<>|]/g, "_")}.md`;
        const outcome = await saveFile(new Blob([md], { type: "text/markdown;charset=utf-8" }), fileName);
        if (outcome.status === "saved") message.success(t("canvas.storyboardSheet.exportedSuccess"));
        else if (outcome.status === "failed") message.error(t("canvas.storyboardSheet.exportedFailed"));
    };

    const handleSplitStory = async () => {
        const text = sheet.draftStory.trim();
        if (!text) {
            message.warning(t("canvas.storyboardSheet.needStory"));
            return;
        }
        if (sheet.splitMode === "lines") {
            const parsed = parseAiStoryboardResponse(text, sheet.defaultDurationSec);
            if (!parsed.length) return;
            commitSheet({ ...sheet, shots: parsed, stage: "script" });
            message.success(t("canvas.storyboardSheet.splitLinesSuccess", { count: parsed.length }));
            return;
        }
        if (!activeTextModel) {
            message.warning(t("canvas.storyboardSheet.needTextModel"));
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
                message.warning(t("canvas.storyboardSheet.aiNoShots"));
                return;
            }
            commitSheet({ ...sheet, shots, stage: "script" });
            message.success(t("canvas.storyboardSheet.aiSplitSuccess", { count: shots.length }));
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("canvas.storyboardSheet.aiSplitFailed"));
        } finally {
            setSplitting(false);
        }
    };

    const dispatchAction = (detail: StoryboardSheetActionDetail) => {
        if (detail.kind === "open-editing-studio") {
            const params = new URLSearchParams({ from: projectId || "", storyboard: detail.sourceNodeId });
            navigate(`/editing-studio?${params}`);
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
                title: asset.title || t("canvas.storyboardSheet.refAssetFallback"),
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
            const fullPrompt = shot.narration ? `${promptText}\n${t("canvas.storyboardSheet.narrationPrefix")}${shot.narration}` : promptText;
            const posX = baseX + index * colGap;
            ops.push({
                type: "add_node",
                id: newId,
                nodeType: isVideo ? CanvasNodeType.Video : CanvasNodeType.Image,
                title: t(isVideo ? "canvas.storyboardSheet.shotVideoTitle" : "canvas.storyboardSheet.shotImageTitle", { index: index + 1 }),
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
            message.success(t(isVideo ? "canvas.storyboardSheet.spawnVideosSuccess" : "canvas.storyboardSheet.spawnImagesSuccess", { count: createdIds.length }));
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
                    <span className="truncate font-semibold">{ctx.node.title || t("canvas.storyboardSheet.title")}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                    <span className="mr-1 tabular-nums text-[length:var(--fs-label)] opacity-65">
                        {t("canvas.storyboardSheet.shotSummary", { count: sheet.shots.length, seconds: totalSec })}
                    </span>
                    <Tooltip title={t("canvas.storyboardSheet.exportMarkdown")}>
                        <button
                            type="button"
                            onClick={handleExportMarkdown}
                            className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            aria-label={t("canvas.storyboardSheet.exportAria")}
                        >
                            <Download className="size-3.5" />
                        </button>
                    </Tooltip>
                    {!isModal ? (
                        <Tooltip title={t("canvas.storyboardSheet.fullscreen")}>
                            <button
                                type="button"
                                onClick={() => setFullscreen(true)}
                                className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                                aria-label={t("canvas.storyboardSheet.fullscreen")}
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
                                    label: t("canvas.storyboardSheet.resetThreeShots"),
                                    onClick: () => commitSheet(createDefaultStoryboardSheet()),
                                },
                            ],
                        }}
                    >
                        <button
                            type="button"
                            className="grid size-6 cursor-pointer place-items-center rounded-md opacity-70 transition hover:bg-[var(--surface-card-hover)] hover:opacity-100"
                            aria-label={t("canvas.storyboardSheet.moreActions")}
                        >
                            <MoreHorizontal className="size-3.5" />
                        </button>
                    </Dropdown>
                </div>
            </div>

            <div data-canvas-no-zoom data-canvas-no-drag onPointerDown={(e) => e.stopPropagation()} className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
                                <span>{t(item.labelKey)}</span>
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
                                {t("canvas.storyboardSheet.framesBarHint", { count: validShots.length })}
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<ImageIcon className="size-3.5" />}
                                disabled={!validShots.length}
                                onClick={() => dispatchAction({ kind: "spawn-images", sourceNodeId: ctx.node.id, shots: validShots })}
                            >
                                {t("canvas.storyboardSheet.spawnImagesBtn", { count: validShots.length })}
                            </Button>
                        </>
                    ) : sheet.stage === "video" ? (
                        <>
                            <span className="text-[length:var(--fs-label)] opacity-80">
                                {t("canvas.storyboardSheet.videoBarHint", { count: validShots.length })}
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<Film className="size-3.5" />}
                                disabled={!validShots.length}
                                onClick={() => dispatchAction({ kind: "spawn-videos", sourceNodeId: ctx.node.id, shots: validShots })}
                            >
                                {t("canvas.storyboardSheet.spawnVideosBtn", { count: validShots.length })}
                            </Button>
                        </>
                    ) : (
                        <>
                            <span className="text-[length:var(--fs-label)] opacity-80">
                                {t("canvas.storyboardSheet.assembleBarHint")}
                            </span>
                            <Button
                                size="small"
                                type="primary"
                                icon={<Scissors className="size-3.5" />}
                                onClick={() => dispatchAction({ kind: "open-editing-studio", sourceNodeId: ctx.node.id })}
                            >
                                {t("canvas.storyboardSheet.openEditingStudio")}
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
                            <th className="w-10 px-2.5 py-2 font-medium">{t("canvas.storyboardSheet.colIndex")}</th>
                            <th className="w-20 px-2 py-2 font-medium">{t("canvas.storyboardSheet.colDuration")}</th>
                            <th className="px-2 py-2 font-medium">
                                <button
                                    type="button"
                                    onClick={() => commitSheet({ ...sheet, promptMode: sheet.promptMode === "video" ? "image" : "video" })}
                                    className="inline-flex cursor-pointer items-center gap-1 font-medium transition hover:opacity-100"
                                    style={{ color: ctx.theme.node.text }}
                                    title={t("canvas.storyboardSheet.togglePromptModeHint")}
                                >
                                    <span>{t(sheet.promptMode === "video" ? "canvas.storyboardSheet.colVideoPrompt" : "canvas.storyboardSheet.colImagePrompt")}</span>
                                    <span className="text-[length:var(--fs-micro)] opacity-55">⇄</span>
                                </button>
                            </th>
                            <th className="w-40 px-2 py-2 font-medium">{t("canvas.storyboardSheet.colNarration")}</th>
                            <th className="w-28 px-2 py-2 font-medium">{t("canvas.storyboardSheet.colAssets")}</th>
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
                                            <span className="text-[length:var(--fs-label)] opacity-55">{t("canvas.storyboardSheet.secUnit")}</span>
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
                                            placeholder={t(sheet.promptMode === "video" ? "canvas.storyboardSheet.videoPromptPlaceholder" : "canvas.storyboardSheet.imagePromptPlaceholder")}
                                            className="w-full resize-none bg-transparent text-xs leading-4.5 outline-none placeholder:text-muted-foreground/60"
                                        />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <textarea
                                            rows={2}
                                            value={shot.narration}
                                            onChange={(e) => updateShot(shot.id, { narration: e.target.value })}
                                            placeholder={t("canvas.storyboardSheet.narrationPlaceholder")}
                                            className="w-full resize-none bg-transparent text-xs leading-4.5 outline-none placeholder:text-muted-foreground/60"
                                        />
                                    </td>
                                    <td className="px-2 py-1.5">
                                        <Popover
                                            trigger="click"
                                            placement="bottomRight"
                                            content={
                                                <div className="w-56 space-y-2" data-canvas-no-zoom>
                                                    <div className="text-xs font-medium">{t("canvas.storyboardSheet.pickAssetsTitle")}</div>
                                                    <Select
                                                        mode="multiple"
                                                        className="w-full"
                                                        placeholder={t("canvas.storyboardSheet.pickAssetsPlaceholder")}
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
                                                    <span>{t("canvas.storyboardSheet.unlinked")}</span>
                                                )}
                                            </button>
                                        </Popover>
                                    </td>
                                    <td className="px-1 py-1.5">
                                        <button
                                            type="button"
                                            onClick={() => removeShot(shot.id)}
                                            className="grid size-6 cursor-pointer place-items-center rounded opacity-40 transition hover:bg-destructive/15 hover:text-destructive hover:opacity-100"
                                            aria-label={t("canvas.storyboardSheet.deleteRow")}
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
                    <span>{t("canvas.storyboardSheet.addRow")}</span>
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
                    placeholder={t("canvas.storyboardSheet.draftPlaceholder")}
                    className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none placeholder:text-muted-foreground/60"
                    style={{ background: ctx.theme.node.panel, borderColor: ctx.theme.toolbar.border, color: ctx.theme.node.text }}
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                        <Select
                            size="small"
                            className="w-36"
                            value={activeTextModel || undefined}
                            placeholder={t("canvas.storyboardSheet.selectTextModel")}
                            onChange={(val) => setSelectedTextModel(val)}
                            options={textModels.map((m) => ({ value: m, label: modelOptionName(m) }))}
                        />
                        <Select
                            size="small"
                            className="w-24"
                            value={sheet.splitMode}
                            onChange={(val) => commitSheet({ ...sheet, splitMode: val })}
                            options={[
                                { value: "auto", label: t("canvas.storyboardSheet.splitModeAuto") },
                                { value: "lines", label: t("canvas.storyboardSheet.splitModeLines") },
                            ]}
                        />
                        <Select
                            size="small"
                            className="w-24"
                            value={sheet.defaultDurationSec}
                            onChange={(val) => commitSheet({ ...sheet, defaultDurationSec: val })}
                            options={[4, 5, 6, 8, 10].map((sec) => ({ value: sec, label: t("canvas.storyboardSheet.shotDurationOption", { sec }) }))}
                        />
                    </div>
                    <Button
                        size="small"
                        type="primary"
                        loading={splitting}
                        icon={sheet.splitMode === "auto" ? <Sparkles className="size-3.5" /> : <Send className="size-3.5" />}
                        onClick={() => void handleSplitStory()}
                    >
                        {t(sheet.splitMode === "auto" ? "canvas.storyboardSheet.aiSplitBtn" : "canvas.storyboardSheet.lineSplitBtn")}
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
