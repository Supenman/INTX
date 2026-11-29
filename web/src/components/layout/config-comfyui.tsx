import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, App, Button, Checkbox, Input, Modal, Popconfirm, Select } from "antd";
import { CheckCircle2, ChevronDown, Cpu, FileUp, KeyRound, Pencil, PlugZap, RefreshCw, Trash2, TriangleAlert } from "lucide-react";

import { extractComfyWorkflowFromPng, parseComfyWorkflowJson } from "@/domain/comfyui/png-workflow";
import { inspectComfyWorkflow, type ComfyCapability, type ComfyInspectionResult } from "@/domain/comfyui/workflow-inspector";
import {
    DEFAULT_COMFYUI_BASE_URL,
    fetchComfyObjectInfo,
    normalizeComfyBaseUrl,
    probeComfyServer,
    type ComfyServerProbeResult,
} from "@/services/api/comfyui-direct";
import { LOCAL_COMFY_CHANNEL_ID, useConfigStore, type ChannelModel, type ModelCapability } from "@/stores/use-config-store";
import type { ComfyWorkflowContract } from "@/types/comfy-workflow";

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

function capLabel(cap: ModelCapability): string {
    if (cap === "video") return "视频";
    if (cap === "audio") return "音频";
    if (cap === "text") return "文本";
    return "图片";
}

function parseErrorText(code: string): string {
    if (code === "UI_FORMAT_UNSUPPORTED") {
        return "这是 ComfyUI 普通界面格式（nodes/links），无法直接执行。请直接拖入 ComfyUI 生成的 PNG 原图，或在 ComfyUI 中开启 Dev Mode 后导出 API JSON。";
    }
    if (code === "PNG_NO_PROMPT") {
        return "这张 PNG 未包含 ComfyUI 内嵌工作流（prompt 元数据）。请使用 ComfyUI 直接保存的原图（未经过微信/浏览器二次压缩）。";
    }
    if (code === "NOT_A_PNG") return "无法识别的文件格式，请拖入 .png 原图或 .json 工作流文件。";
    if (code === "EMPTY_GRAPH") return "工作流中未检测到有效节点。";
    return "JSON 解析失败，请检查文件是否完整。";
}

function toSavedModel(item: PendingImport): ChannelModel {
    const cleanLabel = item.name.trim() || "ComfyUI 工作流";
    const slug = item.editingSlug || `comfy-${cleanLabel.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, "-").replace(/^-|-$/g, "") || Date.now().toString(36)}`;
    const baseContract = item.inspection.contract;
    const filteredContract: ComfyWorkflowContract = {
        ...baseContract,
        fields: baseContract.fields.filter((f) => f.from === "prompt" || f.media === "image" || item.enabledKeys.has(f.key)),
        bindings: (baseContract.bindings || []).map((b) => ({
            ...b,
            enabled: b.key === "prompt" || baseContract.fields.some((f) => f.key === b.key && f.media === "image") || item.enabledKeys.has(b.key),
        })),
    };
    return { name: slug, label: cleanLabel, capability: item.capability, workflow: filteredContract };
}

export function ConfigComfyUI() {
    const { message } = App.useApp();
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const syncLocalComfyChannel = useConfigStore((state) => state.syncLocalComfyChannel);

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
    const [expanded, setExpanded] = useState(() => savedModels.length > 0);
    const [probing, setProbing] = useState(false);
    const [probeResult, setProbeResult] = useState<ComfyServerProbeResult | null>(null);
    const [objectInfo, setObjectInfo] = useState<Record<string, unknown> | undefined>(undefined);
    const [draggingFile, setDraggingFile] = useState(false);
    const [importError, setImportError] = useState("");
    const [importQueue, setImportQueue] = useState<PendingImport[]>([]);
    const autoProbedRef = useRef(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const pendingImport = importQueue[0] ?? null;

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
            const normalizedUrl = normalizeComfyBaseUrl(baseUrlInput);
            if (!silent) setBaseUrlInput(normalizedUrl);
            setProbing(true);
            if (!silent) setImportError("");
            try {
                const result = await probeComfyServer(normalizedUrl, { apiKey: apiKeyInput, proxyMode: "direct" });
                setProbeResult(result);
                if (result.ok) {
                    updateConfig("comfyBaseUrl", normalizedUrl);
                    updateConfig("comfyApiKey", apiKeyInput.trim());
                    if (savedModels.length > 0) {
                        syncLocalComfyChannel(savedModels, { baseUrl: normalizedUrl, apiKey: apiKeyInput.trim() || "local", proxyMode: "direct" });
                    }
                    const info = await fetchComfyObjectInfo(normalizedUrl, { apiKey: apiKeyInput, proxyMode: "direct" }).catch(() => undefined);
                    setObjectInfo(info);
                    if (!silent) message.success("ComfyUI 连接成功");
                } else if (!silent) {
                    message.error(`连接失败：${result.error || "请确认 ComfyUI 已启动"}`);
                }
            } finally {
                setProbing(false);
            }
        },
        [apiKeyInput, baseUrlInput, message, savedModels, syncLocalComfyChannel, updateConfig],
    );

    // 展开面板时自动静默测活一次，免去手动点「测试连接」
    useEffect(() => {
        if (!expanded || autoProbedRef.current) return;
        autoProbedRef.current = true;
        void runProbe(true);
    }, [expanded, runProbe]);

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
                        errors.push(`${file.name}：${parseErrorText(parsed.code)}`);
                        continue;
                    }
                    const inspection = inspectComfyWorkflow(parsed.graph, { objectInfo });
                    const defaultName = file.name.replace(/\.(png|json)$/i, "").trim() || "ComfyUI 工作流";
                    queued.push({
                        fileName: file.name,
                        name: defaultName,
                        capability: inspection.capability,
                        source: parsed.source,
                        inspection,
                        enabledKeys: new Set(inspection.contract.fields.map((f) => f.key)),
                    });
                } catch (error) {
                    errors.push(`${file.name}：${error instanceof Error ? error.message : String(error)}`);
                }
            }
            if (errors.length) setImportError(errors.join("；"));
            if (queued.length) setImportQueue((prev) => [...prev, ...queued]);
        },
        [objectInfo],
    );

    const handleConfirmImport = useCallback(() => {
        if (!pendingImport) return;
        const nextModel = toSavedModel(pendingImport);
        const nextModels = [...savedModels.filter((m) => m.name !== nextModel.name), nextModel];
        persistChannel(nextModels);
        setImportQueue((prev) => prev.slice(1));
        setExpanded(true);
        message.success(`已保存工作流「${nextModel.label || nextModel.name}」，现在可在画布节点中直接选用`);
    }, [message, pendingImport, persistChannel, savedModels]);

    const handleConfirmAllQueued = useCallback(() => {
        if (!importQueue.length) return;
        const bySlug = new Map(savedModels.map((m) => [m.name, m]));
        for (const item of importQueue) {
            const model = toSavedModel(item);
            bySlug.set(model.name, model);
        }
        persistChannel(Array.from(bySlug.values()));
        const count = importQueue.length;
        setImportQueue([]);
        setExpanded(true);
        message.success(`已批量导入 ${count} 个 ComfyUI 工作流`);
    }, [importQueue, message, persistChannel, savedModels]);

    const handleEditWorkflow = useCallback(
        (model: ChannelModel) => {
            if (!model.workflow?.promptGraph) {
                message.warning("该工作流为旧版网关导入，请重新拖入 PNG 原图或 API JSON 以启用直连编辑");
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
        [message, objectInfo],
    );

    const handleDeleteWorkflow = useCallback(
        (modelName: string) => {
            const nextModels = savedModels.filter((m) => m.name !== modelName);
            persistChannel(nextModels);
            message.success("已移除工作流");
        },
        [message, persistChannel, savedModels],
    );

    const statusBadge = useMemo(() => {
        if (probeResult?.ok) {
            const gpu = probeResult.devices[0];
            const gpuText = gpu ? `${gpu.name}${gpu.vramTotal ? ` (${formatVram(gpu.vramTotal)})` : ""}` : "";
            return {
                ok: true,
                text: `已直连${probeResult.comfyVersion ? ` · v${probeResult.comfyVersion}` : ""}${gpuText ? ` · ${gpuText}` : ""}`,
            };
        }
        if (probeResult && !probeResult.ok) {
            return { ok: false, text: `未连通（${probeResult.error || "连接失败"}）` };
        }
        if (savedModels.length > 0) {
            return { ok: true, text: `直连就绪 · 已导入 ${savedModels.length} 个工作流` };
        }
        return { ok: false, text: "可选 · 支持本机 / 局域网 / 云端 ComfyUI 直连" };
    }, [probeResult, savedModels.length]);

    const canCollapse = savedModels.length === 0;
    const isCollapsed = canCollapse && !expanded;

    if (isCollapsed) {
        return (
            <button
                type="button"
                onClick={() => setExpanded(true)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border/70 bg-[var(--surface-card)]/60 px-4 py-3 text-left transition hover:bg-[var(--surface-card-hover)]/70"
            >
                <div className="flex min-w-0 items-center gap-2.5">
                    <PlugZap className="size-4 shrink-0 text-muted-foreground" />
                    <span className="text-sm font-medium text-foreground">ComfyUI 原生直连</span>
                    <span className="truncate text-xs text-muted-foreground">{statusBadge.text}</span>
                </div>
                <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            </button>
        );
    }

    return (
        <section className="rounded-2xl border border-border/70 bg-[var(--surface-card)]/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--surface-sunken)] text-foreground">
                        <PlugZap className="size-4" />
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">ComfyUI 原生直连</span>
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
                            直连任意本机、局域网或云端 ComfyUI 地址，拖入 PNG 原图或 API JSON 即可自动转为画布可用模型。
                        </p>
                    </div>
                </div>
                {canCollapse ? (
                    <Button type="text" size="small" onClick={() => setExpanded(false)}>
                        收起
                    </Button>
                ) : null}
            </div>

            {/* 连接地址与一键测活（远程鉴权 Token 收在折叠高级项里） */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
                <Input
                    className="min-w-52 flex-1"
                    value={baseUrlInput}
                    onChange={(e) => setBaseUrlInput(e.target.value)}
                    placeholder={DEFAULT_COMFYUI_BASE_URL}
                    aria-label="ComfyUI 服务地址"
                />
                <Button
                    icon={<RefreshCw className={`size-3.5 ${probing ? "animate-spin" : ""}`} />}
                    loading={probing}
                    onClick={() => void runProbe(false)}
                >
                    测试连接
                </Button>
                <Button
                    type="text"
                    icon={<KeyRound className="size-3.5" />}
                    onClick={() => setShowAdvancedAuth((v) => !v)}
                >
                    {showAdvancedAuth ? "收起认证" : "远程认证"}
                </Button>
            </div>

            {showAdvancedAuth ? (
                <div className="mt-2.5 flex items-center gap-2">
                    <Input.Password
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder="远程 / 反代 ComfyUI 所需的 Bearer Token（本机免密留空即可）"
                        aria-label="ComfyUI 认证 Token"
                    />
                </div>
            ) : null}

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
                        <div className="text-xs font-medium text-foreground">拖入一个或多个 ComfyUI PNG 原图 / API 工作流 JSON</div>
                        <div className="mt-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                            自动提取内嵌工作流并识别提示词、参考图槽位、宽高与采样参数
                        </div>
                    </div>
                </div>
                <Button size="small" type="default" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
                    选择文件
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
                                            {capLabel(model.capability)}
                                        </span>
                                        {imageSlots > 0 ? (
                                            <span className="text-[length:var(--fs-label)] text-muted-foreground">{imageSlots} 张参考图槽位</span>
                                        ) : null}
                                        {tunableCount > 0 ? (
                                            <span className="text-[length:var(--fs-label)] text-muted-foreground">{tunableCount} 项可调参数</span>
                                        ) : null}
                                        {hasMissing ? (
                                            <span className="inline-flex items-center gap-1 text-[length:var(--fs-label)] text-amber-500">
                                                <TriangleAlert className="size-3" />
                                                缺少 {healthCheck!.missingNodes.length} 节点 / {healthCheck!.missingModels.length} 模型
                                            </span>
                                        ) : healthCheck ? (
                                            <span className="inline-flex items-center gap-1 text-[length:var(--fs-label)] text-emerald-500">
                                                <CheckCircle2 className="size-3" />
                                                依赖就绪
                                            </span>
                                        ) : null}
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                    <Button type="text" size="small" icon={<Pencil className="size-3.5" />} aria-label="编辑工作流参数" onClick={() => handleEditWorkflow(model)} />
                                    <Popconfirm
                                        title={`移除工作流「${model.label || model.name}」？`}
                                        okText="移除"
                                        cancelText="取消"
                                        onConfirm={() => handleDeleteWorkflow(model.name)}
                                    >
                                        <Button type="text" size="small" danger icon={<Trash2 className="size-3.5" />} aria-label="删除工作流" />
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
                        ? "编辑 ComfyUI 工作流"
                        : importQueue.length > 1
                          ? `导入 ComfyUI 工作流（剩余 ${importQueue.length} 个）`
                          : "导入 ComfyUI 工作流"
                }
                onCancel={() => setImportQueue([])}
                footer={
                    <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button onClick={() => setImportQueue((prev) => prev.slice(1))}>
                            {importQueue.length > 1 ? "跳过当前" : "取消"}
                        </Button>
                        {importQueue.length > 1 ? (
                            <Button onClick={handleConfirmAllQueued}>全部按默认导入 ({importQueue.length})</Button>
                        ) : null}
                        <Button type="primary" onClick={handleConfirmImport}>
                            保存并启用
                        </Button>
                    </div>
                }
                destroyOnHidden
            >
                {pendingImport ? (
                    <div className="space-y-4 pt-2 text-xs">
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                            <div>
                                <div className="mb-1 text-muted-foreground">工作流显示名称</div>
                                <Input
                                    value={pendingImport.name}
                                    onChange={(e) =>
                                        setImportQueue((prev) => prev.map((item, idx) => (idx === 0 ? { ...item, name: e.target.value } : item)))
                                    }
                                    placeholder="例如：Flux 写实人像"
                                />
                            </div>
                            <div>
                                <div className="mb-1 text-muted-foreground">节点类型</div>
                                <Select<ComfyCapability>
                                    className="w-full"
                                    value={pendingImport.capability}
                                    onChange={(value) =>
                                        setImportQueue((prev) => prev.map((item, idx) => (idx === 0 ? { ...item, capability: value } : item)))
                                    }
                                    options={[
                                        { value: "image", label: "图片" },
                                        { value: "video", label: "视频" },
                                        { value: "audio", label: "音频" },
                                    ]}
                                />
                            </div>
                        </div>

                        <div className="rounded-xl bg-[var(--surface-sunken)] px-3 py-2.5 text-muted-foreground">
                            来源：{pendingImport.source === "png-prompt" ? "PNG 原图内嵌工作流" : "API JSON 工作流"} · 共识别{" "}
                            <span className="font-medium text-foreground">{pendingImport.inspection.requiredNodes.length}</span> 类节点、
                            <span className="font-medium text-foreground">
                                {pendingImport.inspection.contract.fields.filter((f) => f.media === "image").length}
                            </span>{" "}
                            个参考图输入口。
                        </div>

                        {pendingImport.inspection.missingNodes.length > 0 || pendingImport.inspection.missingModels.length > 0 ? (
                            <Alert
                                type="warning"
                                showIcon
                                message="当前 ComfyUI 服务缺少部分依赖"
                                description={
                                    <div className="space-y-1 text-xs">
                                        {pendingImport.inspection.missingNodes.length > 0 ? (
                                            <div>缺失节点：{pendingImport.inspection.missingNodes.join("、")}</div>
                                        ) : null}
                                        {pendingImport.inspection.missingModels.length > 0 ? (
                                            <div>缺失模型：{pendingImport.inspection.missingModels.map((m) => m.modelName).join("、")}</div>
                                        ) : null}
                                    </div>
                                }
                            />
                        ) : null}

                        <div>
                            <div className="mb-2 font-medium text-foreground">勾选需要在画布参数面板中暴露的选项</div>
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
                    </div>
                ) : null}
            </Modal>
        </section>
    );
}
