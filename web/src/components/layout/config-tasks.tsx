import { App, Button } from "antd";
import dayjs from "dayjs";
import { ClipboardCheck, Copy, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Task } from "@/domain/task/model";
import { isUnconfirmedSubmission } from "@/domain/task/outcome";
import { useCopyText } from "@/hooks/use-copy-text";
import { commitRecoveryAtomically } from "@/infrastructure/storage/atomic-commit";
import { createModelScopeTransport } from "@/services/api/modelscope-transport";
import { pollVideoGenerationTask, storeGeneratedVideo } from "@/services/api/video";
import { assetDrafts, adoptCommittedTask, browserTaskLog, commitRecovered, forgetPendingCommit, forgetRecoveredAssets, loadTaskLog, planDraftRecovery, planRecoveredTask, recoveredAssetIds, rememberPendingCommit, rememberRecoveredAssets, retryTaskSave, TaskPersistenceError, pollModelScopeTask, tasksNeedingVerification, useTaskLogStore, videoHandleFromTask } from "@/services/generation";
import { pickModelScopeChannel, recoveryAction, type RecoveryChannelView } from "@/services/generation/taskRecovery";
import { uploadImage } from "@/services/image-storage";
import { useAssetStore } from "@/stores/use-asset-store";
import { useConfigStore } from "@/stores/use-config-store";

/**
 * 待核实任务：有任务号时可以查原单，没有任务号时提供排查信息。
 *
 * 这里只有「查单」和「复制任务号」，**没有重发**——旧单去厂商后台按任务号核对，
 * 重新提交就是再买一张。主台账已确认的任务号刷新后仍在；主台账写失败时，
 * 2.2b 的本机证据会在重启后还原成「只重试本地保存」，同样不允许重发。
 * 2.2c-1：产物已取回并确认保存后落盘证据，任务核销前重启只会「补写任务记录」，
 * 不重新查单、不下载、不重复创建素材。
 * 2.2c-2：Blob 已下载、素材元数据未确认时就先落证据，重启后只用**已下载的
 * Blob**补建素材，再补写任务记录；不重新查单、不重新下载、不产生孤儿文件。
 */
export function ConfigTasks({ matchesFilters, onOpenTask }: {
    matchesFilters: (task: Task) => boolean;
    onOpenTask: (id: string, trigger: HTMLElement) => void;
}) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const copyText = useCopyText();
    const tasks = useTaskLogStore((state) => state.tasks);
    const unsaved = useTaskLogStore((state) => state.unsaved);
    const loading = useTaskLogStore((state) => state.loading);
    const hydrated = useTaskLogStore((state) => state.hydrated);
    const loadError = useTaskLogStore((state) => state.loadError);
    const pendingCommits = useTaskLogStore((state) => state.pendingCommits);
    useTaskLogStore((state) => state.inFlightIds);
    useEffect(() => { void loadTaskLog(); }, []);
    const config = useConfigStore((state) => state.config);
    const addAsset = useAssetStore((state) => state.addAsset);
    const [busyId, setBusyId] = useState("");
    const modelscopeChannel = pickModelScopeChannel(config.channels);
    const verificationTasks = tasksNeedingVerification(tasks);
    const pending = verificationTasks.filter((task) => !unsaved[task.id] && matchesFilters(task));
    const unsavedTasks = Object.values(unsaved).filter(({ evidence }) => matchesFilters(evidence));
    const savePending = async (id: string) => {
        if (busyId) return;
        setBusyId(id);
        try { await retryTaskSave(id); }
        catch (error) { message.error(error instanceof Error ? error.message : t("config.tasks.queryFailed")); }
        finally { setBusyId(""); }
    };

    const titleOf = (task: Task) => task.params.prompt.slice(0, 32) || task.params.model;

    const saveImageAssets = async (task: Task, images: readonly { dataUrl: string }[]) => {
        const assetIds: string[] = [];
        for (const image of images) {
            const uploaded = await uploadImage(image.dataUrl);
            assetIds.push(
                addAsset({
                    kind: "image",
                    title: titleOf(task),
                    coverUrl: uploaded.url,
                    tags: [],
                    source: t("config.tasks.source"),
                    // 和画布「保存到素材」一致：有 storageKey 就不把 blob 地址再写进 dataUrl。
                    data: { dataUrl: uploaded.storageKey ? "" : uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width, height: uploaded.height, bytes: uploaded.bytes, mimeType: uploaded.mimeType },
                    metadata: { source: "task-recovery", taskId: task.id, upstreamRef: task.upstreamRef },
                }),
            );
        }
        return assetIds;
    };

    const recoverImage = async (task: Task, channel: RecoveryChannelView | null) => {
        if (!channel || !task.upstreamRef) return null;
        const images = await pollModelScopeTask(createModelScopeTransport(channel.proxyMode), { baseUrl: channel.baseUrl, apiKey: channel.apiKey }, task.upstreamRef);
        return saveImageAssets(task, images);
    };

    const recoverVideo = async (task: Task) => {
        const handle = videoHandleFromTask(task);
        if (!handle) return null;
        const state = await pollVideoGenerationTask(config, handle);
        if (state.status === "pending") {
            message.info(t("config.tasks.stillRunning"));
            return null;
        }
        if (state.status === "failed") throw new Error(state.error);
        const stored = await storeGeneratedVideo(state.result);
        if (!stored.storageKey) throw new Error(t("apiErrors.videoSaveFailed"));
        const assetId = addAsset({
            kind: "video",
            title: titleOf(task),
            coverUrl: "",
            tags: [],
            source: t("config.tasks.source"),
            data: { url: stored.url, storageKey: stored.storageKey, width: stored.width || 0, height: stored.height || 0, bytes: stored.bytes, mimeType: stored.mimeType },
            metadata: { source: "task-recovery", taskId: task.id, upstreamRef: task.upstreamRef },
        });
        return [assetId];
    };

    const query = async (task: Task) => {
        const action = recoveryAction(task, modelscopeChannel);
        if (busyId || unsaved[task.id]) return;
        const pendingCommit = pendingCommits[task.id];
        const commitOnly = Boolean(pendingCommit && pendingCommit.upstreamRef === (task.upstreamRef ?? ""));
        // 补写任务记录不需要查单协议，所以 manual 只在没有落盘证据时才拦住。
        if (!commitOnly && action === "manual") return;
        setBusyId(task.id);
        try {
            if (commitOnly && pendingCommit) {
                // 2.2c-1/2：产物已取回，只补写本地记录，不查单、不下载、不重复创建素材。
                await useAssetStore.getState().load();
                let assetIds = pendingCommit.assetIds;
                if (pendingCommit.drafts?.length) {
                    // 阶段 A：Blob 已下载但素材元数据没确认。按 id / storageKey 幂等复用，
                    // 缺的才用已下载好的 Blob 补建素材；全程不碰查单接口，也不写媒体文件。
                    const drafts = pendingCommit.drafts;
                    const plan = planDraftRecovery(drafts, useAssetStore.getState().assets);
                    assetIds = plan.map((id, index) => id ?? useAssetStore.getState().addAsset(drafts[index].asset));
                    try {
                        await useAssetStore.getState().confirmSave();
                    } catch (error) {
                        message.error(t("config.tasks.assetSaveFailed", { message: error instanceof Error ? error.message : t("config.tasks.queryFailed") }));
                        return; // 证据保持阶段 A，下次按 storageKey 复用，不会重复创建素材。
                    }
                    // 素材已确认：升级为阶段 B，后续崩溃只需补写任务记录。
                    await rememberPendingCommit({
                        taskId: pendingCommit.taskId,
                        upstreamRef: pendingCommit.upstreamRef,
                        assetIds: [...assetIds],
                        savedAt: Date.now(),
                    });
                }
                const assets = useAssetStore.getState().assets;
                if (assetIds.some((id) => !assets.some((asset) => asset.id === id))) {
                    message.error(t("config.tasks.recoveredAssetsMissing"));
                    return;
                }
                const fresh = await browserTaskLog.get(task.id);
                if (!fresh || fresh.upstreamRef !== pendingCommit.upstreamRef) throw new Error(t("config.tasks.queryFailed"));
                await commitRecovered(browserTaskLog, fresh, assetIds);
                forgetPendingCommit(task.id);
                message.success(t("config.tasks.recovered", { count: assetIds.length }));
                return;
            }
            const known = recoveredAssetIds(task.id, task.upstreamRef);
            const reusable = known.length > 0 && known.every((id) => useAssetStore.getState().assets.some((asset) => asset.id === id));
            if (known.length && !reusable) forgetRecoveredAssets(task.id);
            const assetIds = reusable ? known : action === "modelscope" ? await recoverImage(task, modelscopeChannel) : await recoverVideo(task);
            if (!assetIds) return;
            if (!reusable) rememberRecoveredAssets(task.id, task.upstreamRef, assetIds);
            // 2.2c-2：Blob 已写入、素材元数据未确认，先落阶段 A 证据。
            // 写失败只退回当前进程内存，不中断已下载好的产物；取不到草稿时退回 2.2c-1 行为。
            const drafts = assetDrafts(useAssetStore.getState().assets, assetIds);
            if (assetIds.length && drafts.length === assetIds.length) {
                await rememberPendingCommit({ taskId: task.id, upstreamRef: task.upstreamRef ?? "", assetIds: [], drafts, savedAt: Date.now() });
            }
            try {
                const fresh = await browserTaskLog.get(task.id);
                if (!fresh) throw new Error(t("config.tasks.queryFailed"));
                const planned = planRecoveredTask(fresh, assetIds);
                if (!planned.ok) throw new TaskPersistenceError(planned.error, fresh);
                // 2.2c-3：素材快照与任务台账在同一个 IndexedDB 事务里提交，不再分两次写。
                const assetsSnapshot = { assets: useAssetStore.getState().assets };
                const assetsRevision = useAssetStore.getState().persistence.revision ?? 0;
                const committed = await commitRecoveryAtomically({ task: planned.value, taskRevision: fresh.revision, assets: assetsSnapshot, assetsRevision });
                if (!committed.ok) throw new TaskPersistenceError(committed.error, fresh);
                useAssetStore.getState().adoptSaved(assetsSnapshot.assets, committed.value.assets.revision);
                adoptCommittedTask({ ...committed.value.task.value, revision: committed.value.task.revision });
                // 任务已核销：清内存证据并清磁盘证据，下次启动不会重复补写。
                forgetPendingCommit(task.id);
                forgetRecoveredAssets(task.id);
            } catch (error) {
                message.error(t("config.tasks.taskSaveFailed", { message: error instanceof Error ? error.message : t("config.tasks.queryFailed") }));
                return;
            }
            message.success(t("config.tasks.recovered", { count: assetIds.length }));
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("config.tasks.queryFailed"));
        } finally {
            setBusyId("");
        }
    };

    return (
        <div>
            <div className="mb-4 text-xs text-muted-foreground">{t("config.tasks.description")}</div>
            {loadError ? (
                <div role="alert" className="mb-3 text-sm">
                    {loadError} <Button size="small" onClick={() => void loadTaskLog()}>{t("config.tasks.reload")}</Button>
                </div>
            ) : null}
            {unsavedTasks.map(({ evidence: task, error }) => (
                <div key={task.id} role="alert" className="mb-2 rounded-lg border border-border px-4 py-3">
                    <div className="text-sm font-semibold">{task.params.model} · {t("config.tasks.unsaved")}</div>
                    <div className="mt-1 text-xs">{error} · {task.error?.message}</div>
                    <div className="mt-2 flex gap-2">
                        {task.upstreamRef ? <Button size="small" onClick={() => copyText(task.upstreamRef!)}>{task.upstreamRef}</Button> : null}
                        <Button size="small" disabled={Boolean(busyId)} onClick={() => void savePending(task.id)}>{t("config.tasks.retrySave")}</Button>
                    </div>
                </div>
            ))}
            {pending.length ? (
                <div className="space-y-2">
                    {pending.map((task) => {
                        const action = recoveryAction(task, modelscopeChannel);
                        const pendingCommit = pendingCommits[task.id];
                        const commitOnly = Boolean(pendingCommit && pendingCommit.upstreamRef === (task.upstreamRef ?? ""));
                        const draftOnly = Boolean(pendingCommit?.drafts?.length);
                        const unconfirmed = isUnconfirmedSubmission(task);
                        return (
                            <div key={task.id} className="rounded-lg border border-border px-4 py-3">
                                <div className="flex flex-wrap items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <div className="truncate text-sm font-semibold">
                                            {t(`tasks.kind.${task.kind}`)} · {task.params.model?.split("::").pop() || t("config.tasks.unknownModel")}
                                        </div>
                                        <div className="mt-1 truncate text-xs text-muted-foreground">{task.params.prompt || "—"}</div>
                                        <div className="mt-1 text-xs text-muted-foreground">
                                            {dayjs(task.createdAt).format("MM-DD HH:mm")} · {unconfirmed ? t("tasks.detail.noUpstreamRef") : task.error?.message || t("config.tasks.runningHint")}
                                        </div>
                                        {commitOnly ? (
                                            <div className="mt-1 text-xs text-muted-foreground">{t(draftOnly ? "config.tasks.recoveredDraftHint" : "config.tasks.recoveredHint")}</div>
                                        ) : null}
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                                        <Button size="small" onClick={(event) => onOpenTask(task.id, event.currentTarget)}>{t("tasks.actions.openDetails")}</Button>
                                        {task.upstreamRef ? <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => copyText(task.upstreamRef || "", t("config.tasks.copied"))}>
                                            {t("tasks.actions.copyRef")}
                                        </Button> : null}
                                        {commitOnly || action !== "manual" ? <Button size="small" type="primary" icon={commitOnly ? <ClipboardCheck className="size-3.5" /> : <RefreshCw className="size-3.5" />} disabled={Boolean(busyId) || !hydrated || Boolean(loadError)} loading={busyId === task.id} onClick={() => void query(task)}>
                                            {commitOnly ? t(draftOnly ? "config.tasks.commitDraftOnly" : "config.tasks.commitOnly") : t("config.tasks.query")}
                                        </Button> : null}
                                    </div>
                                </div>
                                {action === "manual" && !commitOnly ? (
                                    <div className="mt-2 text-xs text-muted-foreground">
                                        {unconfirmed ? t("tasks.detail.unconfirmedHint") : t(task.params.extras?.endpoint === "modelscope" ? "config.tasks.noModelscopeChannel" : "config.tasks.manual")}
                                    </div>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            ) : hydrated && !loading && !loadError && !unsavedTasks.length ? (
                <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                    <ClipboardCheck className="mx-auto mb-2 size-5" />
                    {t(verificationTasks.length || Object.keys(unsaved).length ? "tasks.empty.noMatch" : "config.tasks.empty")}
                </div>
            ) : loading ? <div>{t("config.tasks.loading")}</div> : null}
            <div className="mt-4 text-xs text-muted-foreground">{t("config.tasks.footer")}</div>
        </div>
    );
}
