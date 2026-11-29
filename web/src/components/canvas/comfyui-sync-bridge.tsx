import { useEffect, useRef } from "react";
import { App, Button } from "antd";
import { useTranslation } from "react-i18next";

import { inspectComfyWorkflow } from "@/domain/comfyui/workflow-inspector";
import {
    DEFAULT_COMFYUI_BASE_URL,
    subscribeComfyExternalExecutions,
    type ComfyExternalExecutionResult,
} from "@/services/api/comfyui-direct";
import { getCachedComfyObjectInfo } from "@/services/api/comfyui-object-info-cache";
import { uploadMediaFile } from "@/services/file-storage";
import { useComfySyncStore } from "@/stores/use-comfy-sync-store";
import { LOCAL_COMFY_CHANNEL_ID, useConfigStore } from "@/stores/use-config-store";

export function ComfySyncBridge({
    onInsertOutput,
}: {
    onInsertOutput: (item: { kind: "image" | "video"; dataUrl: string; storageKey?: string; title: string }) => void;
}) {
    const { t } = useTranslation();
    const { message, notification } = App.useApp();
    const syncActive = useComfySyncStore((s) => s.syncActive);
    const setWsConnected = useComfySyncStore((s) => s.setWsConnected);
    const recordCapture = useComfySyncStore((s) => s.recordCapture);
    const config = useConfigStore((s) => s.config);
    const syncLocalComfyChannel = useConfigStore((s) => s.syncLocalComfyChannel);
    const comfyChannel = config.channels.find((ch) => ch.id === LOCAL_COMFY_CHANNEL_ID);
    const baseUrl = (config.comfyBaseUrl || comfyChannel?.baseUrl || DEFAULT_COMFYUI_BASE_URL).trim();
    const apiKey = config.comfyApiKey || comfyChannel?.apiKey;
    const onInsertRef = useRef(onInsertOutput);
    onInsertRef.current = onInsertOutput;

    useEffect(() => {
        if (!syncActive) {
            setWsConnected(false);
            return;
        }
        return subscribeComfyExternalExecutions(baseUrl, {
            apiKey,
            proxyMode: "direct",
            onStatusChange: setWsConnected,
            onCompleted: (result: ComfyExternalExecutionResult) => {
                recordCapture(result.promptId, result.graph);
                void (async () => {
                    for (let idx = 0; idx < result.outputs.length; idx += 1) {
                        const out = result.outputs[idx];
                        const title = out.file.filename || `ComfyUI #${idx + 1}`;
                        if (out.file.mediaType === "video" && out.blob) {
                            const stored = await uploadMediaFile(out.blob, "video");
                            onInsertRef.current({ kind: "video", dataUrl: stored.url, storageKey: stored.storageKey, title });
                        } else {
                            onInsertRef.current({ kind: out.file.mediaType === "video" ? "video" : "image", dataUrl: out.dataUrl, title });
                        }
                    }
                })();
                const graph = result.graph;
                if (graph) {
                    notification.info({
                        key: `comfy-sync-${result.promptId}`,
                        message: t("config.comfyuiDirect.syncCapturedTitle"),
                        description: t("config.comfyuiDirect.syncCapturedDesc", { count: result.outputs.length }),
                        duration: 8,
                        btn: (
                            <Button
                                size="small"
                                type="primary"
                                onClick={() => {
                                    void (async () => {
                                        const info = await getCachedComfyObjectInfo(baseUrl, { apiKey, proxyMode: "direct" });
                                        const inspection = inspectComfyWorkflow(graph, { objectInfo: info });
                                        const label = `ComfyUI ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
                                        const slug = `comfy-sync-${Date.now().toString(36)}`;
                                        const currentModels = useConfigStore
                                            .getState()
                                            .config.channels.find((ch) => ch.id === LOCAL_COMFY_CHANNEL_ID)?.models ?? [];
                                        syncLocalComfyChannel(
                                            [
                                                ...currentModels,
                                                {
                                                    name: slug,
                                                    label,
                                                    capability: inspection.capability,
                                                    workflow: inspection.contract,
                                                },
                                            ],
                                            { baseUrl, apiKey: apiKey || "local", proxyMode: "direct" },
                                        );
                                        notification.destroy(`comfy-sync-${result.promptId}`);
                                        message.success(t("config.comfyuiDirect.savedWorkflow", { name: label }));
                                    })();
                                }}
                            >
                                {t("config.comfyuiDirect.syncSaveAsModel")}
                            </Button>
                        ),
                    });
                } else {
                    message.success(t("config.comfyuiDirect.syncCapturedDesc", { count: result.outputs.length }));
                }
            },
        });
    }, [apiKey, baseUrl, message, notification, recordCapture, setWsConnected, syncActive, syncLocalComfyChannel, t]);

    return null;
}
