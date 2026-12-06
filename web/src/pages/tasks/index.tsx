import { Button, Drawer, Input, Segmented, Select, Spin, Tag } from "antd";
import dayjs from "dayjs";
import { ArrowUpRight, ClipboardList, Copy, Download, LayoutGrid, List, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";

import { ConfigTasks } from "@/components/layout/config-tasks";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { TaskGridCard } from "@/components/tasks/task-grid-card";
import { redactErrorDetail, TASK_KINDS, type Task, type TaskKind } from "@/domain/task/model";
import { isUnconfirmedSubmission, readTaskOutcome, type OutcomeReason } from "@/domain/task/outcome";
import { useCopyText } from "@/hooks/use-copy-text";
import { useSaveFile } from "@/hooks/use-save-file";
import { readViewMode, writeViewMode, type LibraryViewMode } from "@/lib/canvas/project-library";
import { cn } from "@/lib/utils";
import { readTelaSettings } from "@/services/api/tela";
import { loadTaskLog, tasksNeedingVerification, useTaskLogStore } from "@/services/generation";
import { assetCoverUrl, useAssetStore, type Asset } from "@/stores/use-asset-store";

type Bucket = "all" | "running" | "verify" | "succeeded" | "ended";

const BUCKETS: Bucket[] = ["all", "running", "verify", "succeeded", "ended"];
const SUMMARY_BUCKETS: Array<Exclude<Bucket, "verify">> = ["all", "running", "succeeded", "ended"];
const VIEW_MODE_KEY = "intx.tasks.viewMode";

function bucketOf(task: Task): Exclude<Bucket, "all" | "verify"> {
    if (task.status === "queued" || task.status === "running") return "running";
    if (task.status === "succeeded") return "succeeded";
    return "ended";
}

function durationMs(task: Task): number | null {
    const start = task.startedAt ?? task.createdAt;
    const end = task.finishedAt ?? Date.now();
    return end > start ? end - start : null;
}

function formatDuration(ms: number | null): string {
    if (ms === null) return "—";
    const seconds = ms / 1000;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m ${Math.round(seconds % 60)}s`;
}

/** 只读台账：没有重发按钮——已收单的旧单重新提交就是再买一张。 */
export default function TasksPage() {
    const { t } = useTranslation();
    const copyText = useCopyText();
    const saveFileWithNotice = useSaveFile();
    const tasks = useTaskLogStore((state) => state.tasks);
    const assets = useAssetStore((state) => state.assets);
    const assetById = useMemo(() => new Map(assets.map((item) => [item.id, item])), [assets]);
    const loading = useTaskLogStore((state) => state.loading);
    const hydrated = useTaskLogStore((state) => state.hydrated);
    const loadError = useTaskLogStore((state) => state.loadError);
    useTaskLogStore((state) => state.inFlightIds);
    const unsaved = useTaskLogStore((state) => state.unsaved);
    const [bucket, setBucket] = useState<Bucket>("all");
    const [kind, setKind] = useState<TaskKind | "all">("all");
    const [keyword, setKeyword] = useState("");
    const [viewMode, setViewMode] = useState<LibraryViewMode>(() => readViewMode(VIEW_MODE_KEY, "list"));
    const [closingTask, setClosingTask] = useState<Task | null>(null);
    const detailTriggerRef = useRef<HTMLElement | null>(null);
    const [searchParams, setSearchParams] = useSearchParams();
    const selectedId = searchParams.get("task");
    const setSelectedId = (id: string | null) => {
        const next = new URLSearchParams(searchParams);
        if (id) next.set("task", id);
        else next.delete("task");
        setSearchParams(next, { replace: true });
    };

    useEffect(() => {
        void loadTaskLog();
        void useAssetStore.getState().load();
    }, []);

    const counts = useMemo(() => {
        const out: Record<Exclude<Bucket, "verify">, number> = { all: tasks.length, running: 0, succeeded: 0, ended: 0 };
        for (const task of tasks) out[bucketOf(task)] += 1;
        return out;
    }, [tasks]);

    const matchesFilters = useCallback((task: Task) => {
        if (kind !== "all" && task.kind !== kind) return false;
        const q = keyword.trim().toLowerCase();
        return !q || [task.params.prompt, task.params.model, task.id, task.upstreamRef ?? ""].join(" ").toLowerCase().includes(q);
    }, [kind, keyword]);
    const filtered = useMemo(() => tasks.filter((task) => (bucket === "all" || bucketOf(task) === bucket) && matchesFilters(task)), [tasks, bucket, matchesFilters]);
    const verifiableIds = new Set([...tasksNeedingVerification(tasks).map((task) => task.id), ...Object.keys(unsaved)]);

    const selected = useMemo(() => tasks.find((task) => task.id === selectedId) ?? null, [tasks, selectedId]);
    const detailTask = selected ?? closingTask;
    const closeDetails = () => {
        setClosingTask(selected);
        setSelectedId(null);
    };

    const exportDiagnostics = (task: Task) => {
        const { revision: _revision, ...value } = task as Task & { revision?: number };
        const payload = {
            exportedAt: new Date().toISOString(),
            note: "本地任务台账快照；不含 API Key、Base URL 与参考图数据",
            task: value,
            outcome: readTaskOutcome(task),
        };
        void saveFileWithNotice(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), `task-${task.id}.json`);
    };

    const reasonText = (reason: OutcomeReason) => t(`tasks.reason.${reason}`, { defaultValue: reason });

    return (
        <PageShell wide>
            <main className="min-h-0 flex-1">
                <PageHeader
                    title={t("tasks.title")}
                    description={t("tasks.description")}
                />

                {tasks.length > 0 ? (
                    <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        {SUMMARY_BUCKETS.map((item) => {
                            const active = bucket === item;
                            return (
                                <button
                                    key={item}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setBucket(item)}
                                    className={cn(
                                        "focus-ring flex items-center justify-between rounded-2xl border px-4 py-3 text-left motion-safe:transition-colors",
                                        active
                                            ? "border-foreground/25 bg-[var(--surface-card-hover)] text-foreground"
                                            : "border-border/60 bg-[var(--surface-card)]/70 text-foreground hover:bg-[var(--surface-card-hover)]/70",
                                    )}
                                >
                                    <span className="typ-caption text-muted-foreground">{t(`tasks.filter.${item}`)}</span>
                                    <span className="text-base font-semibold tabular-nums">{counts[item]}</span>
                                </button>
                            );
                        })}
                    </div>
                ) : null}

                <div className="workspace-toolbar">
                    <Segmented<Bucket>
                        value={bucket}
                        onChange={(value) => setBucket(value)}
                        options={BUCKETS.map((value) => ({
                            value,
                            label: `${t(`tasks.filter.${value}`)} ${value === "verify" ? verifiableIds.size : counts[value]}`,
                        }))}
                    />
                    <div className="flex w-full flex-wrap items-center gap-2 @min-[760px]/workspace:w-auto">
                        <Input
                            allowClear
                            className="!w-auto min-w-36 flex-1 sm:!w-52"
                            aria-label={t("tasks.search")}
                            prefix={<Search className="size-4 text-muted-foreground" />}
                            placeholder={t("tasks.search")}
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                        />
                        <Select<TaskKind | "all">
                            aria-label={t("assets.type")}
                            className="w-32"
                            value={kind}
                            onChange={setKind}
                            options={[{ value: "all", label: t("tasks.allKinds") }, ...TASK_KINDS.map((value) => ({ value, label: t(`tasks.kind.${value}`) }))]}
                        />
                        {bucket !== "verify" ? (
                            <Segmented<LibraryViewMode>
                                aria-label={t("tasks.viewMode.label")}
                                value={viewMode}
                                onChange={(next) => {
                                    setViewMode(next);
                                    writeViewMode(VIEW_MODE_KEY, next);
                                }}
                                options={[
                                    { value: "list", icon: <List className="size-3.5" />, title: t("tasks.viewMode.list") },
                                    { value: "grid", icon: <LayoutGrid className="size-3.5" />, title: t("tasks.viewMode.grid") },
                                ]}
                            />
                        ) : null}
                    </div>
                </div>

                <div className="mt-4 pb-6">
                    {bucket === "verify" ? (
                        <ConfigTasks
                            matchesFilters={matchesFilters}
                            onOpenTask={(id, trigger) => {
                                detailTriggerRef.current = trigger;
                                setSelectedId(id);
                            }}
                        />
                    ) : (
                    <>
                    {loadError ? (
                        <div role="alert" className="mb-3 rounded-lg border border-red-200 px-4 py-3 text-sm text-red-600 dark:border-red-900/60 dark:text-red-400">
                            {loadError}{" "}
                            <Button size="small" onClick={() => void loadTaskLog()}>
                                {t("tasks.actions.reload")}
                            </Button>
                        </div>
                    ) : null}

                    {!hydrated && loading ? (
                        <div className="flex items-center justify-center py-16 text-sm text-muted-foreground">
                            <Spin size="small" className="mr-2" />
                            {t("tasks.loading")}
                        </div>
                    ) : filtered.length === 0 ? (
                        <EmptyState
                            icon={ClipboardList}
                            title={t(tasks.length === 0 ? "tasks.empty.none" : "tasks.empty.noMatch")}
                            description={t(tasks.length === 0 ? "tasks.empty.noneHint" : "tasks.empty.noMatchHint")}
                            action={tasks.length > 0 && <Button onClick={() => { setBucket("all"); setKind("all"); setKeyword(""); }}>{t("assets.clearFilters")}</Button>}
                        />
                    ) : viewMode === "grid" ? (
                        <div className="grid grid-cols-1 gap-4 @min-[480px]/workspace:grid-cols-2 @min-[760px]/workspace:grid-cols-3 @min-[1100px]/workspace:grid-cols-4">
                            {filtered.map((task) => {
                                const previewAsset = task.resultAssetIds.map((id) => assetById.get(id)).find((item): item is Asset => Boolean(item && (item.kind === "image" || item.kind === "video")));
                                return (
                                    <TaskGridCard
                                        key={task.id}
                                        task={task}
                                        previewAsset={previewAsset}
                                        durationLabel={formatDuration(durationMs(task))}
                                        onOpen={(trigger) => {
                                            detailTriggerRef.current = trigger;
                                            setSelectedId(task.id);
                                        }}
                                        onCopyRef={(ref) => copyText(ref, t("tasks.actions.copied"))}
                                    />
                                );
                            })}
                        </div>
                    ) : (
                        <div className="overflow-hidden rounded-2xl border border-border/70 bg-[var(--surface-card)]/70 divide-y divide-border/60">
                            {filtered.map((task) => {
                                const outcome = readTaskOutcome(task);
                                const needsConfirm = outcome?.regenerate === "confirm";
                                const unconfirmed = isUnconfirmedSubmission(task);
                                const previewAsset = task.resultAssetIds.map((id) => assetById.get(id)).find((item): item is Asset => Boolean(item && (item.kind === "image" || item.kind === "video")));
                                const previewUrl = previewAsset ? assetCoverUrl(previewAsset) : "";
                                return (
                                    <button
                                        key={task.id}
                                        type="button"
                                        onClick={(event) => {
                                            detailTriggerRef.current = event.currentTarget;
                                            setSelectedId(task.id);
                                        }}
                                        className="focus-ring block w-full px-4 py-3.5 text-left hover:bg-[var(--surface-card-hover)]/70 focus-visible:bg-[var(--surface-card-hover)]/70 motion-safe:transition-colors"
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                                            {previewAsset && previewUrl ? (
                                                <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-[var(--surface-sunken)]">
                                                    {previewAsset.kind === "video" ? (
                                                        <video src={`${previewUrl}#t=0.1`} muted playsInline preload="metadata" className="size-full object-cover" />
                                                    ) : (
                                                        <img src={previewUrl} alt="" loading="lazy" className="size-full object-cover" />
                                                    )}
                                                </div>
                                            ) : null}
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                                    <span className={`inline-block size-1.5 rounded-full ${task.status === "running" ? "bg-emerald-500" : unconfirmed ? "bg-amber-500" : task.status === "failed" ? "bg-red-500" : task.status === "canceled" ? "bg-muted-foreground/50" : task.status === "succeeded" ? "bg-muted-foreground" : "bg-amber-500"}`} />
                                                    <span>{t(`tasks.kind.${task.kind}`, { defaultValue: task.kind })}</span>
                                                    <span>·</span>
                                                    <span className="min-w-0 break-all">{task.params.model?.split("::").pop() || "—"}</span>
                                                    <span>·</span>
                                                    <span>{t(unconfirmed ? "tasks.filter.verify" : `tasks.status.${task.status}`)}</span>
                                                    {task.status === "running" && task.phase ? <span>· {t(`tasks.phase.${task.phase}`)}</span> : null}
                                                    {task.status === "running" && task.upstreamProgress != null ? <span className="tabular-nums">· {Math.round(task.upstreamProgress * 100)}%</span> : null}
                                                </div>
                                                <div className="mt-1.5 truncate text-sm text-foreground">{task.params.prompt || "—"}</div>
                                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                                    <span>{dayjs(task.createdAt).format("MM-DD HH:mm")}</span>
                                                    <span>{t("tasks.detail.duration")} {formatDuration(durationMs(task))}</span>
                                                    {task.kind === "image" && task.params.count ? <span>{t("tasks.detail.count")} {task.params.count}</span> : null}
                                                    {task.resultAssetIds.length ? <span>{t("tasks.detail.results")} {task.resultAssetIds.length}</span> : null}
                                                    {task.cost ? <span>{task.cost.amount} {task.cost.currency}</span> : null}
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 items-center gap-2">
                                                {needsConfirm && !unconfirmed ? <Tag color="gold">{t("tasks.policy.confirm")}</Tag> : null}
                                                {task.upstreamRef ? (
                                                    <Tag
                                                        className="cursor-pointer font-mono"
                                                        onClick={(event) => {
                                                            event.stopPropagation();
                                                            copyText(task.upstreamRef ?? "", t("tasks.actions.copied"));
                                                        }}
                                                    >
                                                        {task.upstreamRef.slice(0, 12)}
                                                    </Tag>
                                                ) : null}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    </>
                    )}
                </div>
            </main>

            <Drawer
                open={Boolean(selected)}
                size="large"
                onClose={closeDetails}
                afterOpenChange={(open) => {
                    if (open) return;
                    setClosingTask(null);
                    const trigger = detailTriggerRef.current;
                    detailTriggerRef.current = null;
                    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
                }}
                title={detailTask && `${t(`tasks.kind.${detailTask.kind}`, { defaultValue: detailTask.kind })} · ${t(isUnconfirmedSubmission(detailTask) ? "tasks.filter.verify" : `tasks.status.${detailTask.status}`)}`}
                destroyOnHidden
            >
                {detailTask && <TaskDetail task={detailTask} reasonText={reasonText} onCopy={copyText} onExport={exportDiagnostics} onVerify={
                    bucket !== "verify" && (!isUnconfirmedSubmission(detailTask) || unsaved[detailTask.id]) && verifiableIds.has(detailTask.id)
                        ? () => {
                            closeDetails();
                            setBucket("verify");
                            setKind("all");
                            setKeyword(detailTask.id);
                        }
                        : undefined
                } />}
            </Drawer>
        </PageShell>
    );
}

function TaskDetail({
    task,
    reasonText,
    onCopy,
    onExport,
    onVerify,
}: {
    task: Task;
    reasonText: (reason: OutcomeReason) => string;
    onCopy: (text: string, successMessage?: string) => void;
    onExport: (task: Task) => void;
    onVerify?: () => void;
}) {
    const { t } = useTranslation();
    const assets = useAssetStore((state) => state.assets);
    const outcome = readTaskOutcome(task);
    const policy = outcome?.regenerate ?? null;
    const reason = outcome?.reason ?? null;
    const unconfirmed = isUnconfirmedSubmission(task);
    const upstreamRef = task.upstreamRef?.trim();
    const saveFile = useSaveFile();
    const [telaError, setTelaError] = useState("");
    const exportTelaSettings = async (id: string) => {
        setTelaError("");
        try {
            const settings = await readTelaSettings(id);
            await saveFile(new Blob([settings], { type: "application/json" }), `tela-${id}.json`);
        } catch (error) {
            setTelaError(String(error));
        }
    };
    const copyDiagnostics = () => {
        const fields = [
            [t("tasks.detail.id"), task.id],
            [t("tasks.detail.model"), task.params.model],
            [t("tasks.detail.started"), dayjs(task.startedAt ?? task.createdAt).format("YYYY-MM-DD HH:mm:ss Z")],
            [t("tasks.detail.upstreamRef"), upstreamRef || t("tasks.detail.noUpstreamRef")],
            [t("tasks.detail.errorCode"), task.error?.code],
            [t("tasks.detail.errorMessage"), task.error && redactErrorDetail(task.error.message, 800)],
        ];
        onCopy(fields.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`).join("\n"), t("tasks.actions.copied"));
    };
    const rows: Array<[string, string]> = [
        [t("tasks.detail.id"), task.id],
        [t("tasks.detail.model"), task.params.model || "—"],
        [t("tasks.detail.status"), `${t(unconfirmed ? "tasks.filter.verify" : `tasks.status.${task.status}`)}${task.phase ? ` · ${t(`tasks.phase.${task.phase}`)}` : ""}`],
        [t("tasks.detail.attempt"), String(task.attempt)],
        [t("tasks.detail.created"), dayjs(task.createdAt).format("YYYY-MM-DD HH:mm:ss")],
        [t("tasks.detail.started"), task.startedAt ? dayjs(task.startedAt).format("YYYY-MM-DD HH:mm:ss") : "—"],
        [t("tasks.detail.finished"), task.finishedAt ? dayjs(task.finishedAt).format("YYYY-MM-DD HH:mm:ss") : "—"],
        [t("tasks.detail.duration"), formatDuration(durationMs(task))],
        [t("tasks.detail.aspect"), task.params.aspectRatio ?? "—"],
        [t("tasks.detail.count"), task.params.count ? String(task.params.count) : "—"],
        [t("tasks.detail.references"), String(task.params.inputAssetIds.length)],
        [t("tasks.detail.results"), String(task.resultAssetIds.length)],
        [t("tasks.detail.cost"), task.cost ? `${task.cost.amount} ${task.cost.currency}` : "—"],
        [t("tasks.detail.errorCode"), task.error?.code ?? "—"],
    ];

    return (
        <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-border/70 bg-[var(--surface-sunken)]/60 px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                        <div className="text-xs text-muted-foreground">{t("tasks.detail.upstreamRef")}</div>
                        <div className="mt-0.5 break-all text-foreground">{upstreamRef || t("tasks.detail.noUpstreamRef")}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {onVerify ? <Button size="small" type="primary" onClick={onVerify}>{t("tasks.actions.openVerification")}</Button> : null}
                        {upstreamRef ? <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => onCopy(upstreamRef, t("tasks.actions.copied"))}>
                            {t("tasks.actions.copyRef")}
                        </Button> : null}
                        {task.error ? <Button size="small" icon={<Copy className="size-3.5" />} onClick={copyDiagnostics}>{t("tasks.actions.copyDiagnostics")}</Button> : null}
                        {task.params.providerId === "tela" && upstreamRef ? (
                            <Button size="small" onClick={() => void exportTelaSettings(upstreamRef)}>导出 Tela 渲染参数</Button>
                        ) : null}
                        <Button size="small" icon={<Download className="size-3.5" />} onClick={() => onExport(task)}>
                            {t("tasks.actions.export")}
                        </Button>
                    </div>
                </div>
            </div>

            {telaError && <p role="status" className="break-all text-xs text-muted-foreground">{telaError}</p>}

            {policy && policy !== "allowed" ? (
                <div className={`rounded-lg border px-3 py-2 text-xs ${policy === "confirm" ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300" : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"}`}>
                    <div className="font-semibold">{t(unconfirmed ? "tasks.filter.verify" : `tasks.policy.${policy}`)}</div>
                    {unconfirmed ? <div className="mt-1">{t("tasks.detail.unconfirmedHint")}</div> : reason ? <div className="mt-1">{reasonText(reason)}</div> : null}
                    {policy === "confirm" && upstreamRef ? <div className="mt-1">{t("tasks.redLine")}</div> : null}
                </div>
            ) : null}

            <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                {rows.map(([label, value]) => (
                    <div key={label} className="contents">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="break-all font-mono text-foreground">{value}</dd>
                    </div>
                ))}
            </dl>

            {task.error?.message ? (
                <div>
                    <div className="text-xs text-muted-foreground">{t("tasks.detail.errorMessage")}</div>
                    <div className="mt-1 whitespace-pre-wrap rounded-lg border border-border px-3 py-2 text-xs text-foreground">{task.error.message}</div>
                </div>
            ) : null}

            <div>
                <div className="flex items-center justify-between gap-2">
                    <div className="text-xs text-muted-foreground">{t("tasks.detail.prompt")}</div>
                    {task.params.prompt ? (
                        <Button size="small" type="text" icon={<Copy className="size-3.5" />} onClick={() => onCopy(task.params.prompt, t("tasks.actions.copied"))}>
                            {t("tasks.actions.copyPrompt")}
                        </Button>
                    ) : null}
                </div>
                <div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border px-3 py-2 text-xs text-foreground">{task.params.prompt || "—"}</div>
            </div>

            {task.resultAssetIds.length ? (
                <div>
                    <div className="text-xs text-muted-foreground">{t("tasks.resultAssets")}</div>
                    <ul className="mt-1 space-y-1">
                        {task.resultAssetIds.map((id) => {
                            const asset = assets.find((item) => item.id === id);
                            return (
                                <li key={id}>
                                    {asset ? (
                                        <div className="overflow-hidden rounded-lg border border-border">
                                            {(asset.kind === "image" || asset.kind === "video") && assetCoverUrl(asset) ? (
                                                <div className="max-h-48 overflow-hidden bg-[var(--surface-sunken)]">
                                                    {asset.kind === "video" ? (
                                                        <video src={asset.data.url || assetCoverUrl(asset)} controls preload="metadata" playsInline className="max-h-48 w-full object-contain" />
                                                    ) : (
                                                        <img src={assetCoverUrl(asset)} alt={asset.title} loading="lazy" className="max-h-48 w-full object-contain" />
                                                    )}
                                                </div>
                                            ) : null}
                                            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                                                <Link to={`/assets?${new URLSearchParams({ asset: id })}`} className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
                                                    <span className="min-w-0 flex-1 truncate">{asset.title}</span>
                                                    <span className="shrink-0 text-xs text-muted-foreground">{t(`assets.kinds.${asset.kind}`)}</span>
                                                    <ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
                                                </Link>
                                                {asset.metadata?.canvasProjectId ? (
                                                    <Link to={`/canvas/${asset.metadata.canvasProjectId}`} className="shrink-0 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                                                        {t("tasks.openCanvas")}
                                                    </Link>
                                                ) : null}
                                            </div>
                                        </div>
                                    ) : <span className="break-all font-mono text-xs text-muted-foreground">{id}</span>}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}
