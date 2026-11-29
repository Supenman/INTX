import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Modal, Segmented, Select, Tooltip } from "antd";
import { Cpu, RefreshCw, Settings, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { restoreCanvasFocus } from "@/lib/canvas/canvas-node-focus";
import { getCachedComfyObjectInfo } from "@/services/api/comfyui-object-info-cache";
import {
    extractComfyUpscaleModels,
    resolveLocalComfyConnection,
    supportsReferenceImageModel,
    type ComfyUpscaleTarget,
    type SuperResolveEngine,
    type SuperResolveFidelity,
    type SuperResolvePayload,
} from "@/services/api/comfyui-upscale";
import { modelOptionLabel, selectableModelsByCapability, type AiConfig } from "@/stores/use-config-store";

const PREFS_STORAGE_KEY = "intx:super-resolve-prefs:v1";

type SavedSuperResolvePrefs = {
    engine?: SuperResolveEngine;
    comfyModel?: string;
    comfyTarget?: ComfyUpscaleTarget;
    aiModel?: string;
    fidelity?: SuperResolveFidelity;
};

function readPrefs(): SavedSuperResolvePrefs {
    try {
        const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        return parsed && typeof parsed === "object" ? (parsed as SavedSuperResolvePrefs) : {};
    } catch {
        return {};
    }
}

function writePrefs(prefs: SavedSuperResolvePrefs) {
    try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage write errors.
    }
}

export function CanvasNodeSuperResolveDialog({
    open,
    config,
    defaultAiModel,
    onClose,
    onOpenSettings,
    onConfirm,
}: {
    open: boolean;
    config: AiConfig;
    defaultAiModel: string;
    onClose: () => void;
    onOpenSettings: () => void;
    onConfirm: (payload: SuperResolvePayload) => void;
}) {
    const { t } = useTranslation();
    const saved = useMemo(() => (open ? readPrefs() : {}), [open]);

    const refCapableModels = useMemo(
        () =>
            selectableModelsByCapability(config, "image")
                .filter((modelValue) => supportsReferenceImageModel(config, modelValue))
                .map((value) => ({ value, label: modelOptionLabel(config, value) })),
        [config],
    );

    const [engine, setEngine] = useState<SuperResolveEngine>(saved.engine || "comfy-native");
    const [comfyModels, setComfyModels] = useState<string[]>([]);
    const [comfyLoading, setComfyLoading] = useState(false);
    const [comfyProbeFailed, setComfyProbeFailed] = useState(false);
    const [comfyModel, setComfyModel] = useState<string>(saved.comfyModel || "");
    const [comfyTarget, setComfyTarget] = useState<ComfyUpscaleTarget>(saved.comfyTarget || "native");
    const [aiModel, setAiModel] = useState<string>("");
    const [fidelity, setFidelity] = useState<SuperResolveFidelity>(saved.fidelity || "faithful");

    const comfyConn = useMemo(() => resolveLocalComfyConnection(config), [config]);

    const probeComfyUpscalers = async (forceRefresh = false) => {
        setComfyLoading(true);
        setComfyProbeFailed(false);
        try {
            const info = await getCachedComfyObjectInfo(comfyConn.baseUrl, {
                apiKey: comfyConn.apiKey,
                proxyMode: comfyConn.proxyMode,
                forceRefresh,
            });
            if (!info) {
                setComfyModels([]);
                setComfyProbeFailed(true);
                return;
            }
            const models = extractComfyUpscaleModels(info);
            setComfyModels(models);
            if (models.length > 0) {
                setComfyModel((prev) => (prev && models.includes(prev) ? prev : saved.comfyModel && models.includes(saved.comfyModel) ? saved.comfyModel : models[0]));
            } else {
                setComfyModel("");
            }
        } catch {
            setComfyModels([]);
            setComfyProbeFailed(true);
        } finally {
            setComfyLoading(false);
        }
    };

    useEffect(() => {
        if (!open) return;
        const prefs = readPrefs();
        const fallbackAi =
            (prefs.aiModel && refCapableModels.some((item) => item.value === prefs.aiModel) ? prefs.aiModel : "") ||
            (defaultAiModel && refCapableModels.some((item) => item.value === defaultAiModel) ? defaultAiModel : "") ||
            refCapableModels[0]?.value ||
            "";
        setAiModel(fallbackAi);
        setComfyTarget(prefs.comfyTarget || "native");
        setFidelity(prefs.fidelity || "faithful");
        setEngine(prefs.engine || "comfy-native");
        void probeComfyUpscalers(false);
    }, [open, defaultAiModel, refCapableModels]);

    const canConfirm = engine === "comfy-native" ? Boolean(comfyModel) : Boolean(aiModel);

    const handleConfirm = () => {
        if (!canConfirm) return;
        const nextPrefs: SavedSuperResolvePrefs = {
            engine,
            comfyModel: comfyModel || undefined,
            comfyTarget,
            aiModel: aiModel || undefined,
            fidelity,
        };
        writePrefs(nextPrefs);
        if (engine === "comfy-native") {
            onConfirm({ engine: "comfy-native", comfyModel, target: comfyTarget });
        } else {
            onConfirm({ engine: "ai-redraw", aiModel, fidelity });
        }
    };

    return (
        <Modal
            destroyOnHidden
            title={t("canvas.superResolveDialog.title")}
            open={open}
            centered
            width={520}
            onCancel={onClose}
            afterClose={restoreCanvasFocus}
            footer={
                <div className="flex items-center justify-end gap-2">
                    <Button onClick={onClose}>{t("common.cancel")}</Button>
                    <Button type="primary" disabled={!canConfirm} onClick={handleConfirm}>
                        {t("canvas.projectPage.superResolveConfirmed")}
                    </Button>
                </div>
            }
        >
            <div className="space-y-4 py-2">
                <Segmented<SuperResolveEngine>
                    block
                    value={engine}
                    onChange={setEngine}
                    options={[
                        {
                            value: "comfy-native",
                            icon: <Cpu className="size-3.5" />,
                            label: t("canvas.superResolveDialog.engineComfy"),
                        },
                        {
                            value: "ai-redraw",
                            icon: <Sparkles className="size-3.5" />,
                            label: t("canvas.superResolveDialog.engineRedraw"),
                        },
                    ]}
                />

                {engine === "comfy-native" ? (
                    <div className="space-y-3">
                        <p className="text-xs leading-relaxed opacity-70">{t("canvas.superResolveDialog.comfyHint")}</p>
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-medium">{t("canvas.superResolveDialog.comfyModelLabel")}</span>
                                <Tooltip title={t("config.comfyui.refresh")}>
                                    <Button
                                        type="text"
                                        size="small"
                                        icon={<RefreshCw className={`size-3.5 ${comfyLoading ? "animate-spin" : ""}`} />}
                                        onClick={() => void probeComfyUpscalers(true)}
                                    >
                                        {t("canvas.superResolveDialog.refreshModels")}
                                    </Button>
                                </Tooltip>
                            </div>
                            <Select
                                showSearch
                                className="w-full"
                                loading={comfyLoading}
                                value={comfyModel || undefined}
                                placeholder={t("canvas.superResolveDialog.comfyModelPlaceholder")}
                                options={comfyModels.map((name) => ({ value: name, label: name }))}
                                onChange={setComfyModel}
                            />
                        </div>

                        {!comfyLoading && comfyModels.length === 0 ? (
                            <Alert
                                type="warning"
                                showIcon
                                message={comfyProbeFailed ? t("canvas.superResolveDialog.comfyOfflineTitle") : t("canvas.superResolveDialog.comfyEmptyTitle")}
                                description={
                                    <div className="space-y-2 text-xs">
                                        <div>
                                            {comfyProbeFailed
                                                ? t("canvas.superResolveDialog.comfyOfflineDesc", { url: comfyConn.baseUrl })
                                                : t("canvas.superResolveDialog.comfyEmptyDesc")}
                                        </div>
                                        {refCapableModels.length > 0 ? (
                                            <Button size="small" onClick={() => setEngine("ai-redraw")}>
                                                {t("canvas.superResolveDialog.switchToRedraw")}
                                            </Button>
                                        ) : null}
                                    </div>
                                }
                            />
                        ) : null}

                        <div className="space-y-1.5">
                            <span className="text-xs font-medium">{t("canvas.superResolveDialog.targetLabel")}</span>
                            <Segmented<ComfyUpscaleTarget>
                                block
                                value={comfyTarget}
                                onChange={setComfyTarget}
                                options={[
                                    { value: "native", label: t("canvas.superResolveDialog.targetNative") },
                                    { value: "2k", label: "2K (2048px)" },
                                    { value: "4k", label: "4K (3840px)" },
                                ]}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="space-y-3">
                        <p className="text-xs leading-relaxed opacity-70">{t("canvas.superResolveDialog.redrawHint")}</p>
                        <div className="space-y-1.5">
                            <span className="text-xs font-medium">{t("canvas.superResolveDialog.aiModelLabel")}</span>
                            <Select
                                showSearch
                                className="w-full"
                                value={aiModel || undefined}
                                placeholder={t("canvas.superResolveDialog.aiModelPlaceholder")}
                                options={refCapableModels}
                                onChange={setAiModel}
                            />
                        </div>

                        {refCapableModels.length === 0 ? (
                            <Alert
                                type="warning"
                                showIcon
                                message={t("canvas.superResolveDialog.noRefModelTitle")}
                                description={
                                    <div className="space-y-2 text-xs">
                                        <div>{t("canvas.superResolveDialog.noRefModelDesc")}</div>
                                        <Button
                                            size="small"
                                            icon={<Settings className="size-3.5" />}
                                            onClick={() => {
                                                onClose();
                                                onOpenSettings();
                                            }}
                                        >
                                            {t("canvas.superResolveDialog.openSettings")}
                                        </Button>
                                    </div>
                                }
                            />
                        ) : null}

                        <div className="space-y-1.5">
                            <span className="text-xs font-medium">{t("canvas.superResolveDialog.fidelityLabel")}</span>
                            <Segmented<SuperResolveFidelity>
                                block
                                value={fidelity}
                                onChange={setFidelity}
                                options={[
                                    { value: "faithful", label: t("canvas.superResolveDialog.fidelityFaithful") },
                                    { value: "balanced", label: t("canvas.superResolveDialog.fidelityBalanced") },
                                    { value: "detailed", label: t("canvas.superResolveDialog.fidelityDetailed") },
                                ]}
                            />
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
}
