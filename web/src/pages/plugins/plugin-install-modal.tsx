import { useRef, useState } from "react";
import { App, Button, Input, Modal, Tabs } from "antd";
import { AlertTriangle, FileJson, Globe, Puzzle, RefreshCw, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import { validateProtocolManifest } from "@/domain/provider/protocol-manifest";
import { installPluginFromUrl } from "@/lib/canvas/plugin-loader";
import { syncRemoteProtocolRegistry, useProtocolPluginStore } from "@/stores/use-protocol-plugin-store";

type PluginInstallModalProps = {
    open: boolean;
    onClose: () => void;
};

export function PluginInstallModal({ open, onClose }: PluginInstallModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const upsertCustomProtocol = useProtocolPluginStore((state) => state.upsertCustomProtocol);
    const savedRegistryUrl = useProtocolPluginStore((state) => state.remoteRegistryUrl);

    const [protocolJson, setProtocolJson] = useState("");
    const [validationErrors, setValidationErrors] = useState<string[]>([]);
    const [registryUrl, setRegistryUrl] = useState(savedRegistryUrl);
    const [syncingRegistry, setSyncingRegistry] = useState(false);
    const [canvasUrl, setCanvasUrl] = useState("");
    const [installingCanvas, setInstallingCanvas] = useState(false);

    const handleImportProtocol = () => {
        const raw = protocolJson.trim();
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw) as unknown;
            const check = validateProtocolManifest(parsed);
            if (!check.ok) {
                setValidationErrors(check.errors);
                return;
            }
            upsertCustomProtocol(check.manifest);
            message.success(t("pluginsCenter.installModal.protocolImported", { name: check.manifest.name, version: check.manifest.version }));
            setProtocolJson("");
            setValidationErrors([]);
            onClose();
        } catch (error) {
            setValidationErrors([error instanceof Error ? error.message : t("pluginsCenter.installModal.invalidJson")]);
        }
    };

    const handleSyncRegistry = async () => {
        const target = registryUrl.trim();
        if (!target) return;
        setSyncingRegistry(true);
        try {
            const { count, skipped } = await syncRemoteProtocolRegistry(target);
            message.success(t("pluginsCenter.installModal.registrySynced", { count, skipped }));
            onClose();
        } catch (error) {
            message.error(t("pluginsCenter.installModal.registryFailed", { error: error instanceof Error ? error.message : String(error) }));
        } finally {
            setSyncingRegistry(false);
        }
    };

    const handleInstallCanvasUrl = async () => {
        const target = canvasUrl.trim();
        if (!target) return;
        setInstallingCanvas(true);
        try {
            const plugin = await installPluginFromUrl(target);
            message.success(t("canvas.plugins.installedPlugin", { name: plugin.name }));
            setCanvasUrl("");
            onClose();
        } catch (error) {
            message.error(t("canvas.plugins.installFailed", { error: error instanceof Error ? error.message : String(error) }));
        } finally {
            setInstallingCanvas(false);
        }
    };

    const handlePickFile = async (file?: File) => {
        if (!file) return;
        try {
            setProtocolJson(await file.text());
            setValidationErrors([]);
        } finally {
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    return (
        <Modal
            title={t("pluginsCenter.installModal.title")}
            open={open}
            onCancel={onClose}
            footer={null}
            width={580}
            centered
            destroyOnHidden
        >
            <Tabs
                defaultActiveKey="protocol-json"
                items={[
                    {
                        key: "protocol-json",
                        label: t("pluginsCenter.installModal.tabProtocolJson"),
                        children: (
                            <div className="space-y-3 pt-1">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="typ-caption text-muted-foreground">{t("pluginsCenter.installModal.protocolJsonHint")}</p>
                                    <Button size="small" icon={<Upload className="size-3.5" />} onClick={() => fileInputRef.current?.click()}>
                                        {t("pluginsCenter.installModal.loadJsonFile")}
                                    </Button>
                                </div>
                                <Input.TextArea
                                    rows={8}
                                    value={protocolJson}
                                    onChange={(event) => {
                                        setProtocolJson(event.target.value);
                                        setValidationErrors([]);
                                    }}
                                    placeholder={'{\n  "schemaVersion": "intx.protocol/v1",\n  "id": "my-video-provider",\n  "name": "My Video API",\n  "version": "1.0.0",\n  "description": "Custom video protocol",\n  "capabilities": ["video"],\n  "defaultBaseUrl": "https://api.example.com",\n  "auth": { "type": "bearer" },\n  "create": { "method": "POST", "path": "/v1/videos", "body": { "prompt": { "$ref": "request.prompt" } } },\n  "response": { "videoUrlPath": "data.url" }\n}'}
                                    className="font-mono text-xs"
                                />
                                {validationErrors.length > 0 ? (
                                    <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                        {validationErrors.map((err) => (
                                            <div key={err}>• {err}</div>
                                        ))}
                                    </div>
                                ) : null}
                                <div className="flex justify-end">
                                    <Button type="primary" disabled={!protocolJson.trim()} icon={<FileJson className="size-4" />} onClick={handleImportProtocol}>
                                        {t("pluginsCenter.installModal.importProtocol")}
                                    </Button>
                                </div>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept="application/json,.json"
                                    className="hidden"
                                    onChange={(event) => void handlePickFile(event.target.files?.[0])}
                                />
                            </div>
                        ),
                    },
                    {
                        key: "remote-registry",
                        label: t("pluginsCenter.installModal.tabRemoteRegistry"),
                        children: (
                            <div className="space-y-3 pt-1">
                                <p className="typ-caption text-muted-foreground">{t("pluginsCenter.installModal.remoteRegistryHint")}</p>
                                <div className="flex gap-2">
                                    <Input
                                        prefix={<Globe className="size-4 text-muted-foreground" />}
                                        placeholder="https://raw.githubusercontent.com/.../protocols-registry.json"
                                        value={registryUrl}
                                        onChange={(event) => setRegistryUrl(event.target.value)}
                                        onPressEnter={() => void handleSyncRegistry()}
                                        allowClear
                                    />
                                    <Button type="primary" loading={syncingRegistry} icon={<RefreshCw className="size-4" />} onClick={() => void handleSyncRegistry()}>
                                        {t("pluginsCenter.installModal.syncNow")}
                                    </Button>
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "canvas-url",
                        label: t("pluginsCenter.installModal.tabCanvasUrl"),
                        children: (
                            <div className="space-y-3 pt-1">
                                <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-5 text-foreground">
                                    <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-500" />
                                    <span>{t("canvas.plugins.warning")}</span>
                                </div>
                                <div className="flex gap-2">
                                    <Input
                                        placeholder={t("canvas.plugins.urlPlaceholder")}
                                        value={canvasUrl}
                                        onChange={(event) => setCanvasUrl(event.target.value)}
                                        onPressEnter={() => void handleInstallCanvasUrl()}
                                        allowClear
                                    />
                                    <Button type="primary" loading={installingCanvas} icon={<Puzzle className="size-4" />} onClick={() => void handleInstallCanvasUrl()}>
                                        {t("canvas.plugins.install")}
                                    </Button>
                                </div>
                            </div>
                        ),
                    },
                ]}
            />
        </Modal>
    );
}
