import { useRef, useState } from "react";
import { App, Button, Input, Modal, Tabs } from "antd";
import { AlertTriangle, FileJson, Puzzle, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";

import { installPluginFromUrl } from "@/lib/canvas/plugin-loader";
import { createModelChannel, useConfigStore, type ApiCallFormat, type ChannelModel } from "@/stores/use-config-store";

type ChannelPackagePayload = {
    name?: string;
    baseUrl?: string;
    apiFormat?: ApiCallFormat;
    models?: ChannelModel[];
};

type PluginInstallModalProps = {
    open: boolean;
    onClose: () => void;
};

export function PluginInstallModal({ open, onClose }: PluginInstallModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const channels = useConfigStore((state) => state.config.channels);
    const updateConfig = useConfigStore((state) => state.updateConfig);

    const [url, setUrl] = useState("");
    const [installingUrl, setInstallingUrl] = useState(false);
    const [packageJson, setPackageJson] = useState("");

    const handleInstallUrl = async () => {
        const target = url.trim();
        if (!target) return;
        setInstallingUrl(true);
        try {
            const plugin = await installPluginFromUrl(target);
            message.success(t("canvas.plugins.installedPlugin", { name: plugin.name }));
            setUrl("");
            onClose();
        } catch (error) {
            message.error(t("canvas.plugins.installFailed", { error: error instanceof Error ? error.message : String(error) }));
        } finally {
            setInstallingUrl(false);
        }
    };

    const handleImportChannelJson = () => {
        const raw = packageJson.trim();
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw) as ChannelPackagePayload;
            if (!parsed || typeof parsed !== "object" || (!parsed.baseUrl && !parsed.name)) {
                throw new Error(t("pluginsCenter.installModal.invalidJson"));
            }
            const created = createModelChannel({
                name: parsed.name || t("pluginsCenter.installModal.importedChannel"),
                baseUrl: parsed.baseUrl,
                apiFormat: parsed.apiFormat,
                apiKey: "",
                models: Array.isArray(parsed.models) ? parsed.models : [],
            });
            updateConfig("channels", [...channels, created]);
            message.success(t("pluginsCenter.installModal.channelImported", { name: created.name }));
            setPackageJson("");
            onClose();
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("pluginsCenter.installModal.invalidJson"));
        }
    };

    const handlePickFile = async (file?: File) => {
        if (!file) return;
        try {
            setPackageJson(await file.text());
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
            width={560}
            centered
            destroyOnHidden
        >
            <Tabs
                defaultActiveKey="canvas-url"
                items={[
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
                                        autoFocus
                                        placeholder={t("canvas.plugins.urlPlaceholder")}
                                        value={url}
                                        onChange={(event) => setUrl(event.target.value)}
                                        onPressEnter={() => void handleInstallUrl()}
                                        allowClear
                                    />
                                    <Button type="primary" loading={installingUrl} icon={<Puzzle className="size-4" />} onClick={() => void handleInstallUrl()}>
                                        {t("canvas.plugins.install")}
                                    </Button>
                                </div>
                            </div>
                        ),
                    },
                    {
                        key: "channel-json",
                        label: t("pluginsCenter.installModal.tabChannelJson"),
                        children: (
                            <div className="space-y-3 pt-1">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="typ-caption text-muted-foreground">{t("pluginsCenter.installModal.channelJsonHint")}</p>
                                    <Button size="small" icon={<Upload className="size-3.5" />} onClick={() => fileInputRef.current?.click()}>
                                        {t("pluginsCenter.installModal.loadJsonFile")}
                                    </Button>
                                </div>
                                <Input.TextArea
                                    rows={7}
                                    value={packageJson}
                                    onChange={(event) => setPackageJson(event.target.value)}
                                    placeholder={'{\n  "name": "My Provider",\n  "baseUrl": "https://api.example.com",\n  "apiFormat": "openai",\n  "models": [{ "name": "model-id", "capability": "image" }]\n}'}
                                    className="font-mono text-xs"
                                />
                                <div className="flex justify-end">
                                    <Button type="primary" disabled={!packageJson.trim()} icon={<FileJson className="size-4" />} onClick={handleImportChannelJson}>
                                        {t("pluginsCenter.installModal.importChannel")}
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
                ]}
            />
        </Modal>
    );
}
