import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, App, Button, Checkbox, Input, Modal, Popconfirm, Select } from "antd";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ChevronDown, ChevronRight, Cpu, Eraser, ExternalLink, FileUp, KeyRound, Pencil, PlugZap, RefreshCw, Trash2, TriangleAlert } from "lucide-react";

import { extractComfyWorkflowFromPng, parseComfyWorkflowJson } from "@/domain/comfyui/png-workflow";
import { openNativeComfyWindow } from "@/lib/comfyui/native-window";
import { useComfySyncStore } from "@/stores/use-comfy-sync-store";
import { extractComfyGraphParamGroups, extractObjectInfoSpec, inspectComfyWorkflow, type ComfyCapability, type ComfyGraphParamGroup, type ComfyInspectionResult } from "@/domain/comfyui/workflow-inspector";
import {
    DEFAULT_COMFYUI_BASE_URL,
    freeComfyServer,
    normalizeComfyBaseUrl,
    probeComfyServer,
    type ComfyServerProbeResult,
} from "@/services/api/comfyui-direct";
import { getCachedComfyObjectInfo } from "@/services/api/comfyui-object-info-cache";
import { LOCAL_COMFY_CHANNEL_ID, useConfigStore, type ChannelModel, type ComfyAutoCleanupMode, type ModelCapability } from "@/stores/use-config-store";
import type { ComfyFieldBinding, ComfyWorkflowContract, ComfyWorkflowField } from "@/types/comfy-workflow";

type PendingImport = {
    editingSlug?: string;
    fileName: string;
    name: string;
    capability: ComfyCapability;
    source: "api-json" | "png-prompt";
    inspection: ComfyInspectionResult;
    enabledKeys: Set<string>;
};

function formatVram(bytes?: number): string {
    if (!bytes || bytes <= 0) return "";
    return `${(bytes / 1024 / 1024 / 1024).toFixed(0)} GB`;
}

function capLabelKey(cap: ModelCapability): string {
    if (cap === "video") return "config.comfyuiDirect.capVideo";
    if (cap === "audio") return "config.comfyuiDirect.capAudio";
    if (cap === "text") return "config.comfyuiDirect.capText";
    return "config.comfyuiDirect.capImage";
}

function parseErrorKey(code: string): string {
    if (code === "UI_FORMAT_UNSUPPORTED") return "config.comfyuiDirect.errUiFormat";
    if (code === "PNG_NO_PROMPT") return "config.comfyuiDirect.errPngNoPrompt";
    if (code === "NOT_A_PNG") return "config.comfyuiDirect.errNotPng";
    if (code === "EMPTY_GRAPH") return "config.comfyuiDirect.errEmptyGraph";
    return "config.comfyuiDirect.errInvalidJson";
}

function toSavedModel(item: PendingImport, fallbackName: string, objectInfo?: Record<string, unknown>): ChannelModel {
    const cleanLabel = item.name.trim() || fallbackName;
    const slug = item.editingSlug || `comfy-${cleanLabel.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").replace(/^-|-$/g, "") || Date.now().toString(36)}`;
    const baseContract = item.inspection.contract;
    const fields: ComfyWorkflowField[] = baseContract.fields.filter((f) => f.from === "prompt" || f.media === "image" || item.enabledKeys.has(f.key));
    const bindings: ComfyFieldBinding[] = (baseContract.bindings || []).map((b) => ({
        ...b,
        enabled: b.key === "prompt" || baseContract.fields.some((f) => f.key === b.key && f.media === "image") || item.enabledKeys.has(b.key),
    }));
    const existingKeys = new Set(fields.map((f) => f.key));
    const existingBindingKeys = new Set(bindings.map((b) => b.key));

    if (baseContract.promptGraph) {
        const allGroups = extractComfyGraphParamGroups(baseContract.promptGraph, baseContract, objectInfo);
        for (const group of allGroups) {
            for (const param of group.params) {
                if (!item.enabledKeys.has(param.key) || existingKeys.has(param.key)) continue;
                fields.push({
                    key: param.key,
                    from: param.key,
                    type: param.type,
                    default: param.default,
                    label: param.label,
                    ...(param.options?.length ? { options: param.options } : {}),
                    ...(param.min !== undefined ? { min: param.min } : {}),
                    ...(param.max !== undefined ? { max: param.max } : {}),
                    ...(param.step !== undefined ? { step: param.step } : {}),
                    ...(param.multiline ? { multiline: true } : {}),
                    ...(param.tooltip ? { tooltip: param.tooltip } : {}),
                });
                existingKeys.add(param.key);
                if (!existingBindingKeys.has(param.key)) {
                    bindings.push({ key: param.key, nodeId: param.nodeId, inputKey: param.inputKey, label: param.label, enabled: true });
                    existingBindingKeys.add(param.key);
                }
            }
        }
    }

    const filteredContract: ComfyWorkflowContract = { ...baseContract, fields, bindings };
    return { name: slug, label: cleanLabel, capability: item.capability, workflow: filteredContract };
}

export function ConfigComfyUI() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const syncLocalComfyChannel = useConfigStore((state) => state.syncLocalComfyChannel);
    const syncActive = useComfySyncStore((state) => state.syncActive);
    const setSyncActive = useComfySyncStore((state) => state.setSyncActive);

    const comfyChannel = useMemo(
        () => config.channels.find((ch) => ch.id === LOCAL_COMFY_CHANNEL_ID),
        [config.channels],
    );
    const savedModels = useMemo(() => comfyChannel?.models ?? [], [comfyChannel]);

    const [baseUrlInput, setBaseUrlInput] = useState(
        () => config.comfyBaseUrl?.trim() || (comfyChannel?.baseUrl && !comfyChannel.baseUrl.includes(":8190") ? comfyChannel.baseUrl : DEFAULT_COMFYUI_BASE_URL),
    );
    const [apiKeyInput, setApiKeyInput] = useState(() => config.comfyApiKey || "");
    const [showAdvancedAuth, setShowAdvancedAuth] = useState(() => Boolean((config.comfyApiKey || "").trim()));
    const [probing, setProbing] = useState(false);
    const [freeingVram, setFreeingVram] = useState(false);
    const cleanupMode: ComfyAutoCleanupMode = config.comfyAutoCleanup ?? "cache";

    const handleManualFreeVram = useCallback(async () => {
        if (freeingVram) return;
        setFreeingVram(true);
        try {
            const ok = await freeComfyServer(baseUrlInput, {
                apiKey: apiKeyInput.trim() || undefined,
                proxyMode: "direct",
                unloadModels: true,
                freeMemory: true,
            });
            if (ok) message.success(t("config.comfyuiDirect.vramFreed"));
            else message.error(t("config.comfyuiDirect.vramFreeFailed"));
        } finally {
            setFreeingVram(false);
        }
    }, [apiKeyInput, baseUrlInput, freeingVram, message, t]);
    const [probeResult, setProbeResult] = useState<ComfyServerProbeResult | null>(null);
    const probeSequence = useRef(0);
    const [objectInfo, setObjectInfo] = useState<Record<string, unknown> | undefined>(undefined);
    const [draggingFile, setDraggingFile] = useState(false);
    const [importError, setImportError] = useState("");
    const [importQueue, setImportQueue] = useState<PendingImport[]>([]);
    const [showAllNodeParams, setShowAllNodeParams] = useState(false);
    const autoProbedRef = useRef(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const pendingImport = importQueue[0] ?? null;
    const pendingExtraGroups = useMemo<ComfyGraphParamGroup[]>(() => {
        if (!pendingImport?.inspection.contract.promptGraph) return [];
        const baseKeys = new Set(pendingImport.inspection.contract.fields.map((f) => f.key));
        return extractComfyGraphParamGroups(pendingImport.inspection.contract.promptGraph, pendingImport.inspection.contract, objectInfo)
            .map((g) => ({ ...g, params: g.params.filter((p) => !baseKeys.has(p.key)) }))
            .filter((g) => g.params.length > 0);
    }, [objectInfo, pendingImport]);

    const persistChannel = useCallback(
        (models: ChannelModel[], urlOverride?: string, keyOverride?: string) => {
            const normalizedUrl = normalizeComfyBaseUrl(urlOverride ?? baseUrlInput);
            const cleanKey = (keyOverride ?? apiKeyInput).trim();
            updateConfig("comfyBaseUrl", normalizedUrl);
            updateConfig("comfyApiKey", cleanKey);
            syncLocalComfyChannel(models, { baseUrl: normalizedUrl, apiKey: cleanKey || "local", proxyMode: "direct" });
        },
        [apiKeyInput, baseUrlInput, syncLocalComfyChannel, updateConfig],
    );

    const runProbe = useCallback(
        async (silent: boolean) => {
            const sequence = ++probeSequence.current;
            setObjectInfo(undefined);
            const normalizedUrl = normalizeComfyBaseUrl(baseUrlInput);
            if (!silent) setBaseUrlInput(normalizedUrl);
            setProbing(true);
            if (!silent) setImportError("");
            try {
                const result = await probeComfyServer(normalizedUrl, { apiKey: apiKeyInput, proxyMode: "direct" });
                if (sequence !== probeSequence.current) return;
                setProbeResult(result);
                if (result.ok) {
                    updateConfig("comfyBaseUrl", normalizedUrl);
                    updateConfig("comfyApiKey", apiKeyInput.trim());
                    if (savedModels.length > 0) {
                        syncLocalComfyChannel(savedModels, { baseUrl: normalizedUrl, apiKey: apiKeyInput.trim() || "local", proxyMode: "direct" });
                    }
                    if (!silent) message.success(t("config.comfyuiDirect.connectSuccess"));
                    // 后台预热 /object_info 缓存，不阻塞「测试连接」按钮与成功提示
                    void getCachedComfyObjectInfo(normalizedUrl, { apiKey: apiKeyInput, proxyMode: "direct", forceRefresh: !silent }).then((info) => {
                        if (info && sequence === probeSequence.current) setObjectInfo(info);
                    });
                } else if (!silent) {
                    message.error(t("config.comfyuiDirect.connectFailed", { error: result.error || t("config.comfyuiDirect.ensureStarted") }));
                }
            } finally {
                if (sequence === probeSequence.current) setProbing(false);
            }
        },
        [apiKeyInput, baseUrlInput, message, savedModels, syncLocalComfyChannel, t, updateConfig],
    );

    // 首次打开 ComfyUI 标签时静默测活一次。
    useEffect(() => {
        if (autoProbedRef.current) return;
        autoProbedRef.current = true;
        void runProbe(true);
    }, [runProbe]);

    const handleReadWorkflowFiles = useCallback(
        async (fileList: FileList | File[] | null | undefined) => {
            const files = Array.from(fileList || []);
            if (!files.length) return;
            setImportError("");
            const queued: PendingImport[] = [];
            const errors: string[] = [];
            for (const file of files) {
                const lower = file.name.toLowerCase();
                try {
                    const parsed =
                        lower.endsWith(".png") || file.type === "image/png"
                            ? extractComfyWorkflowFromPng(new Uint8Array(await file.arrayBuffer()))
                            : parseComfyWorkflowJson(await file.text(), "api-json");
                    if (!parsed.ok) {
                        errors.push(`${file.name}: ${t(parseErrorKey(parsed.code))}`);
                        continue;
                    }
                    const inspection = inspectComfyWorkflow(parsed.graph, { objectInfo });
                    const defaultName = file.name.replace(/\.(png|json)$/i, "").trim() || t("config.comfyuiDirect.defaultWorkflowName");
                    queued.push({
                        fileName: file.name,
                        name: defaultName,
                        capability: inspection.capability,
                        source: parsed.source,
                        inspection,
                        enabledKeys: new Set(inspection.contract.fields.map((f) => f.key)),
                    });
                } catch (error) {
                    errors.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            if (errors.length) setImportError(errors.join("; "));
            if (queued.length) setImportQueue((prev) => [...prev, ...queued]);
        },
        [objectInfo, t],
    );

    const handleConfirmImport = useCallback(() => {
        if (!pendingImport) return;
        const nextModel = toSavedModel(pendingImport, t("config.comfyuiDirect.defaultWorkflowName"), objectInfo);
        const nextModels = [...savedModels.filter((m) => m.name !== nextModel.name), nextModel];
        persistChannel(nextModels);
        setImportQueue((prev) => prev.slice(1));
        message.success(t("config.comfyuiDirect.savedWorkflow", { name: nextModel.label || nextModel.name }));
    }, [message, pendingImport, persistChannel, savedModels, t]);

    const handleConfirmAllQueued = useCallback(() => {
        if (!importQueue.length) return;
        const bySlug = new Map(savedModels.map((m) => [m.name, m]));
        for (const item of importQueue) {
            const model = toSavedModel(item, t("config.comfyuiDirect.defaultWorkflowName"), objectInfo);
            bySlug.set(model.name, model);
        }
        persistChannel(Array.from(bySlug.values()));
        const count = importQueue.length;
        setImportQueue([]);
        message.success(t("config.comfyuiDirect.batchImported", { count }));
    }, [importQueue, message, persistChannel, savedModels, t]);

    const handleEditWorkflow = useCallback(
        (model: ChannelModel) => {
            if (!model.workflow?.promptGraph) {
                message.warning(t("config.comfyuiDirect.legacyWorkflowWarning"));
                return;
            }
            const inspection = inspectComfyWorkflow(model.workflow.promptGraph, { objectInfo });
            const existingKeys = new Set((model.workflow.fields || []).map((f) => f.key));
            setImportQueue([
                {
                    editingSlug: model.name,
                    fileName: model.label || model.name,
                    name: model.label || model.name,
                    capability: model.capability === "video" || model.capability === "audio" ? model.capability : "image",
                    source: "api-json",
                    inspection,
                    enabledKeys: existingKeys,
                },
            ]);
        },
        [message, objectInfo, t],
    );

    const rebindModel = (nodeId: string, inputKey: string, filename: string) => {
        setImportQueue((queue) => {
            const item = queue[0];
            const graph = item?.inspection.contract.promptGraph;
            const node = graph?.[nodeId];
            if (!item || !graph || !node) return queue;
            const nextGraph = { ...graph, [nodeId]: { ...node, inputs: { ...node.inputs, [inputKey]: filename } } };
            const inspection = inspectComfyWorkflow(nextGraph, { objectInfo });
            return [{ ...item, inspection }, ...queue.slice(1)];
        });
    };

    const handleDeleteWorkflow = useCallback(
        (modelName: string) => {
            const nextModels = savedModels.filter((m) => m.name !== modelName);
            persistChannel(nextModels);
            message.success(t("config.comfyuiDirect.removedWorkflow"));
        },
        [message, persistChannel, savedModels, t],
    );

    const statusBadge = useMemo(() => {
        if (probeResult?.ok) {
            const gpu = probeResult.devices[0];
            const gpuText = gpu ? `${gpu.name}${gpu.vramTotal ? ` (${formatVram(gpu.vramTotal)})` : ""}` : "";
            return {
                ok: true,
                text: `${t("config.comfyuiDirect.statusConnected")}${probeResult.comfyVersion ? ` · v${probeResult.comfyVersion}` : ""}${gpuText ? ` · ${gpuText}` : ""}`,
            };
        }
        if (probeResult && !probeResult.ok) {
            return { ok: false, text: t("config.comfyuiDirect.statusDisconnected", { error: probeResult.error || t("config.comfyuiDirect.statusConnectErrorFallback") }) };
        }
        if (savedModels.length > 0) {
            return { ok: true, text: t("config.comfyuiDirect.statusReadyCount", { count: savedModels.length }) };
        }
        return { ok: false, text: t("config.comfyuiDirect.statusOptional") };
    }, [probeResult, savedModels.length, t]);

    return (
        <section className="rounded-xl border border-border/70 bg-[var(--surface-card)]/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--surface-sunken)] text-foreground">
                        <PlugZap className="size-4" />
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">{t("config.comfyuiDirect.title")}</span>
                            <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[length:var(--fs-label)] font-medium ${
                                    statusBadge.ok ? "bg-emerald-500/15 text-emerald-500" : "bg-[var(--surface-sunken)] text-muted-foreground"
                                }`}
                            >
                                {statusBadge.ok ? <CheckCircle2 className="size-3" /> : <Cpu className="size-3" />}
                                {statusBadge.text}
                            </span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                            {t("config.comfyuiDirect.subtitle")}
                        </p>
                    </div>
                </div>
            </div>

            {/* 连接地址与一键测活（远程鉴权 Token 收在折叠高级项里） */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
                <Input
                    className="min-w-52 flex-1"
                    value={baseUrlInput}
                    onChange={(e) => setBaseUrlInput(e.target.value)}
                    placeholder={DEFAULT_COMFYUI_BASE_URL}
                    aria-label={t("config.comfyuiDirect.serverUrlLabel")}
                />
                <Button
                    icon={<RefreshCw className={`size-3.5 ${probing ? "animate-spin" : ""}`} />}
                    loading={probing}
                    onClick={() => void runProbe(false)}
                >
                    {t("config.comfyuiDirect.testConnection")}
                </Button>
                <Button
                    icon={<ExternalLink className="size-3.5" />}
                    onClick={() => void openNativeComfyWindow(baseUrlInput).catch((err) => message.error(err instanceof Error ? err.message : String(err)))}
                >
                    {t("config.comfyuiDirect.openNativeWindow")}
                </Button>
                <Button
                    type="text"
                    icon={<KeyRound className="size-3.5" />}
                    onClick={() => setShowAdvancedAuth((v) => !v)}
                >
                    {t(showAdvancedAuth ? "config.comfyuiDirect.hideAuth" : "config.comfyuiDirect.showAuth")}
                </Button>
            </div>

            {showAdvancedAuth ? (
                <div className="mt-2.5 space-y-1">
                    <Input.Password
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder={t("config.comfyuiDirect.authPlaceholder")}
                        aria-label={t("config.comfyuiDirect.authLabel")}
                    />
                    <p className="text-[length:var(--fs-label)] text-muted-foreground">{t("config.comfyuiDirect.authPollingHint")}</p>
                </div>
            ) : null}

            {/* 显存与执行缓存清理策略 + 手动一键释放 */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-[var(--surface-sunken)]/40 px-3 py-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                    <span className="font-medium text-foreground">{t("config.comfyuiDirect.cleanupLabel")}</span>
                    <Select
                        size="small"
                        className="min-w-44"
                        value={cleanupMode}
                        onChange={(val: ComfyAutoCleanupMode) => updateConfig("comfyAutoCleanup", val)}
                        options={[
                            { value: "cache", label: t("config.comfyuiDirect.cleanupCache") },
                            { value: "unload", label: t("config.comfyuiDirect.cleanupUnload") },
                            { value: "none", label: t("config.comfyuiDirect.cleanupNone") },
                        ]}
                    />
                    <span className="text-[length:var(--fs-label)] text-muted-foreground">{t("config.comfyuiDirect.cleanupHint")}</span>
                </div>
                <Button
                    size="small"
                    icon={<Eraser className="size-3.5" />}
                    loading={freeingVram}
                    onClick={() => void handleManualFreeVram()}
                >
                    {t("config.comfyuiDirect.freeVramNow")}
                </Button>
            </div>

            {/* PNG 原图 / API JSON 批量拖入导入区 */}
            <div
                onDragOver={(e) => {
                    e.preventDefault();
                    setDraggingFile(true);
                }}
                onDragLeave={() => setDraggingFile(false)}
                onDrop={(e) => {
                    e.preventDefault();
                    setDraggingFile(false);
                    void handleReadWorkflowFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`mt-3.5 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 transition ${
                    draggingFile
                        ? "border-foreground/50 bg-[var(--surface-card-hover)]"
                        : "border-border/80 bg-[var(--surface-sunken)]/50 hover:border-foreground/30 hover:bg-[var(--surface-sunken)]"
                }`}
            >
                <div className="flex min-w-0 items-center gap-3">
                    <FileUp className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                        <div className="text-xs font-medium text-foreground">{t("config.comfyuiDirect.dropTitle")}</div>
                        <div className="mt-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                            {t("config.comfyuiDirect.dropSubtitle")}
                        </div>
                    </div>
                </div>
                <Button size="small" type="default" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
                    {t("config.comfyuiDirect.chooseFiles")}
                </Button>
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".png,.json,image/png,application/json"
                    className="hidden"
                    onChange={(e) => {
                        void handleReadWorkflowFiles(e.target.files);
                        e.target.value = "";
                    }}
                />
            </div>

            {syncActive ? <div className="mt-2.5 flex items-center justify-between gap-2 text-[length:var(--fs-label)] text-emerald-500"><span className="inline-flex items-center gap-1.5"><span className="size-1.5 rounded-full bg-emerald-500" /><span>{t("config.comfyuiDirect.syncActiveLabel")}</span></span><button type="button" onClick={() => setSyncActive(false)} className="cursor-pointer text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">{t("common.close")}</button></div> : null}
            {importError ? <Alert className="mt-3" type="warning" showIcon message={importError} closable onClose={() => setImportError("")} /> : null}

            {/* 已导入的工作流列表 */}
            {savedModels.length > 0 ? (
                <div className="mt-4 overflow-hidden rounded-xl border border-border/60 divide-y divide-border/60">
                    {savedModels.map((model) => {
                        const fields = model.workflow?.fields || [];
                        const imageSlots = fields.filter((f) => f.media === "image").length;
                        const tunableCount = fields.filter((f) => !f.media && f.from !== "prompt").length;
                        const healthCheck = model.workflow?.promptGraph && objectInfo ? inspectComfyWorkflow(model.workflow.promptGraph, { objectInfo }) : null;
                        const hasMissing = Boolean(healthCheck && (healthCheck.missingNodes.length > 0 || healthCheck.missingModels.length > 0));
                        return (
                            <div key={model.name} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="truncate font-semibold text-foreground">{model.label || model.name}</span>
                                        <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                                            {t(capLabelKey(model.capability))}
                                        </span>
                                        {imageSlots > 0 ? (
                                            <span className="text-[length:var(--fs-label)] text-muted-foreground">{t("config.comfyuiDirect.imageSlots", { count: imageSlots })}</span>
                                        ) : null}
                                        {tunableCount > 0 ? (
                                            <span className="text-[length:var(--fs-label)] text-muted-foreground">{t("config.comfyuiDirect.tunableParams", { count: tunableCount })}</span>
                                        ) : null}
                                        {hasMissing ? (
                                            <span className="inline-flex items-center gap-1 text-[length:var(--fs-label)] text-amber-500">
                                                <TriangleAlert className="size-3" />
                                                {t("config.comfyuiDirect.missingDeps", { nodes: healthCheck!.missingNodes.length, models: healthCheck!.missingModels.length })}
                                            </span>
                                        ) : healthCheck ? (
                                            <span className="inline-flex items-center gap-1 text-[length:var(--fs-label)] text-emerald-500">
                                                <CheckCircle2 className="size-3" />
                                                {t("config.comfyuiDirect.depsReady")}
                                            </span>
                                        ) : null}
                                    </div>
                                    {healthCheck && hasMissing && (
                                        <ul className="mt-2 space-y-1 break-all text-muted-foreground">
                                            {healthCheck.missingNodes.map((name) => <li key={name}>{name}</li>)}
                                            {healthCheck.missingModels.map(({ nodeId, inputKey, modelName }) => (
                                                <li key={`${nodeId}:${inputKey}`}>#{nodeId} · {inputKey} · {modelName}</li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                    <Button type="text" size="small" icon={<Pencil className="size-3.5" />} aria-label={t("config.comfyuiDirect.editParamsAria")} onClick={() => handleEditWorkflow(model)} />
                                    <Popconfirm
                                        title={t("config.comfyuiDirect.deleteConfirmTitle", { name: model.label || model.name })}
                                        okText={t("config.comfyuiDirect.removeBtn")}
                                        cancelText={t("config.comfyuiDirect.cancelBtn")}
                                        onConfirm={() => handleDeleteWorkflow(model.name)}
                                    >
                                        <Button type="text" size="small" danger icon={<Trash2 className="size-3.5" />} aria-label={t("config.comfyuiDirect.deleteAria")} />
                                    </Popconfirm>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : null}

            {/* 导入确认与参数勾选暴露弹窗（支持多文件队列与一键全部导入） */}
            <Modal
                open={Boolean(pendingImport)}
                title={
                    pendingImport?.editingSlug
                        ? t("config.comfyuiDirect.modalEditTitle")
                        : importQueue.length > 1
                          ? t("config.comfyuiDirect.modalImportQueueTitle", { count: importQueue.length })
                          : t("config.comfyuiDirect.modalImportTitle")
                }
                onCancel={() => setImportQueue([])}
                footer={
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button onClick={() => setImportQueue((prev) => prev.slice(1))}>
                            {t(importQueue.length > 1 ? "config.comfyuiDirect.skipCurrent" : "config.comfyuiDirect.cancelBtn")}
                        </Button>
                        {importQueue.length > 1 ? (
                            <Button onClick={handleConfirmAllQueued}>{t("config.comfyuiDirect.importAllDefault", { count: importQueue.length })}</Button>
                        ) : null}
                        <Button type="primary" onClick={handleConfirmImport}>
                            {t("config.comfyuiDirect.saveAndEnable")}
                        </Button>
                    </div>
                }
                destroyOnHidden
            >
                {pendingImport ? (
                    <div className="space-y-4 pt-2 text-xs">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                            <div>
                                <div className="mb-1 text-muted-foreground">{t("config.comfyuiDirect.displayNameLabel")}</div>
                                <Input
                                    value={pendingImport.name}
                                    onChange={(e) =>
                                        setImportQueue((prev) => prev.map((item, idx) => (idx === 0 ? { ...item, name: e.target.value } : item)))
                                    }
                                    placeholder={t("config.comfyuiDirect.displayNamePlaceholder")}
                                />
                            </div>
                            <div>
                                <div className="mb-1 text-muted-foreground">{t("config.comfyuiDirect.nodeTypeLabel")}</div>
                                <Select<ComfyCapability>
                                    className="w-full"
                                    value={pendingImport.capability}
                                    onChange={(value) =>
                                        setImportQueue((prev) => prev.map((item, idx) => (idx === 0 ? { ...item, capability: value } : item)))
                                    }
                                    options={[
                                        { value: "image", label: t("config.comfyuiDirect.capImage") },
                                        { value: "video", label: t("config.comfyuiDirect.capVideo") },
                                        { value: "audio", label: t("config.comfyuiDirect.capAudio") },
                                    ]}
                                />
                            </div>
                        </div>

                        <div className="rounded-xl bg-[var(--surface-sunken)] px-3 py-2.5 text-muted-foreground">
                            {t("config.comfyuiDirect.sourcePrefix")}
                            {t(pendingImport.source === "png-prompt" ? "config.comfyuiDirect.sourcePng" : "config.comfyuiDirect.sourceJson")} ·{" "}
                            {t("config.comfyuiDirect.detectedSummary", {
                                nodes: pendingImport.inspection.requiredNodes.length,
                                images: pendingImport.inspection.contract.fields.filter((f) => f.media === "image").length,
                            })}
                        </div>

                        {pendingImport.inspection.missingNodes.length > 0 || pendingImport.inspection.missingModels.length > 0 ? (
                            <Alert
                                type="warning"
                                showIcon
                                message={t("config.comfyuiDirect.missingDepsAlertTitle")}
                                description={
                                    <div className="space-y-1 text-xs">
                                        {pendingImport.inspection.missingNodes.length > 0 ? (
                                            <div>{t("config.comfyuiDirect.missingNodesLabel", { items: pendingImport.inspection.missingNodes.join(", ") })}</div>
                                        ) : null}
                                        {pendingImport.inspection.missingModels.length > 0 ? (
                                            <ul className="space-y-2">
                                                {pendingImport.inspection.missingModels.map(({ nodeId, inputKey, modelName }) => {
                                                    const node = pendingImport.inspection.contract.promptGraph?.[nodeId];
                                                    const options = node ? extractObjectInfoSpec(objectInfo, node.class_type, inputKey)?.options ?? [] : [];
                                                    return (
                                                        <li key={`${nodeId}:${inputKey}`} className="space-y-1 break-all">
                                                            <div>#{nodeId} · {inputKey} · {modelName}</div>
                                                            <Select className="w-full" size="small" showSearch disabled={!options.length}
                                                                aria-label={`${inputKey} · ${modelName}`}
                                                                placeholder={t(options.length ? "config.comfyuiDirect.replaceWeight" : "config.comfyuiDirect.noWeight")}
                                                                options={options.map((value) => ({ value, label: value }))}
                                                                onChange={(filename) => rebindModel(nodeId, inputKey, filename)} />
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        ) : null}
                                    </div>
                                }
                            />
                        ) : null}

                        <div>
                            <div className="mb-2 font-medium text-foreground">{t("config.comfyuiDirect.exposeParamsTitle")}</div>
                            <div className="grid grid-cols-2 gap-2">
                                {pendingImport.inspection.contract.fields
                                    .filter((f) => f.from !== "prompt" && f.media !== "image")
                                    .map((field) => {
                                        const checked = pendingImport.enabledKeys.has(field.key);
                                        return (
                                            <Checkbox
                                                key={field.key}
                                                checked={checked}
                                                onChange={(e) => {
                                                    const next = new Set(pendingImport.enabledKeys);
                                                    if (e.target.checked) next.add(field.key);
                                                    else next.delete(field.key);
                                                    setImportQueue((prev) => prev.map((item, idx) => (idx === 0 ? { ...item, enabledKeys: next } : item)));
                                                }}
                                            >
                                                <span className="text-xs text-foreground">{field.label || field.key}</span>
                                                {field.default !== undefined ? (
                                                    <span className="ml-1 text-[length:var(--fs-label)] text-muted-foreground">({String(field.default)})</span>
                                                ) : null}
                                            </Checkbox>
                                        );
                                    })}
                            </div>
                        </div>

                        {pendingExtraGroups.length > 0 ? (
                            <div className="rounded-xl border border-border/60">
                                <button
                                    type="button"
                                    onClick={() => setShowAllNodeParams((prev) => !prev)}
                                    className="flex w-full cursor-pointer items-center justify-between px-3 py-2 text-left text-xs font-medium text-foreground transition hover:bg-[var(--surface-card-hover)]"
                                >
                                    <span className="inline-flex items-center gap-1.5">
                                        {showAllNodeParams ? <ChevronDown className="size-3.5 opacity-65" /> : <ChevronRight className="size-3.5 opacity-65" />}
                                        <span>{t("config.comfyuiDirect.moreNodeParamsTitle", { count: pendingExtraGroups.length })}</span>
                                    </span>
                                    <span className="text-[length:var(--fs-label)] text-muted-foreground">{t("config.comfyuiDirect.moreNodeParamsHint")}</span>
                                </button>
                                {showAllNodeParams ? (
                                    <div className="thin-scrollbar max-h-56 space-y-2.5 overflow-y-auto border-t border-border/60 p-3">
                                        {pendingExtraGroups.map((group) => (
                                            <div key={group.nodeId} className="space-y-1.5">
                                                <div className="text-[length:var(--fs-label)] font-semibold text-muted-foreground">
                                                    {group.title}
                                                </div>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    {group.params.map((param) => {
                                                        const checked = pendingImport.enabledKeys.has(param.key);
                                                        return (
                                                            <Checkbox
                                                                key={param.key}
                                                                checked={checked}
                                                                onChange={(e) => {
                                                                    const next = new Set(pendingImport.enabledKeys);
                                                                    if (e.target.checked) next.add(param.key);
                                                                    else next.delete(param.key);
                                                                    setImportQueue((prev) =>
                                                                        prev.map((item, idx) => (idx === 0 ? { ...item, enabledKeys: next } : item)),
                                                                    );
                                                                }}
                                                            >
                                                                <span className="text-xs text-foreground">{param.label}</span>
                                                                <span className="ml-1 text-[length:var(--fs-label)] text-muted-foreground">
                                                                    ({String(param.default)})
                                                                </span>
                                                            </Checkbox>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : null}
                            </div>
                        ) : null}
                    </div>
                ) : null}
            </Modal>
        </section>
    );
}
