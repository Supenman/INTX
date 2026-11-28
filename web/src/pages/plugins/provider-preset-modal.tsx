import { useEffect, useState } from "react";
import { App, Button, Input, Modal } from "antd";
import { useTranslation } from "react-i18next";

import {
    createModelChannel,
    useConfigStore,
    type ChannelModel,
    type ChannelProviderPreset,
    type ModelChannel,
} from "@/stores/use-config-store";

const PRESET_STARTER_MODELS: Record<string, ChannelModel[]> = {
    openai: [
        { name: "gpt-image-2", capability: "image" },
        { name: "gpt-5.5", capability: "text" },
        { name: "gpt-4o-mini-tts", capability: "audio" },
    ],
    gemini: [
        { name: "gemini-2.5-flash", capability: "text" },
        { name: "imagen-3.0-generate-002", capability: "image" },
    ],
    deepseek: [
        { name: "deepseek-chat", capability: "text" },
        { name: "deepseek-reasoner", capability: "text" },
    ],
    siliconflow: [
        { name: "Qwen/Qwen2.5-72B-Instruct", capability: "text" },
        { name: "black-forest-labs/FLUX.1-schnell", capability: "image" },
    ],
    modelscope: [
        { name: "Qwen/Qwen2.5-72B-Instruct", capability: "text" },
    ],
    openrouter: [
        { name: "openai/gpt-4o", capability: "text" },
        { name: "anthropic/claude-sonnet-4", capability: "text" },
    ],
};

function normalizeOrigin(url: string) {
    return url.trim().replace(/\/+$/, "").toLowerCase();
}

export function findMatchingPresetChannel(channels: ModelChannel[], preset: ChannelProviderPreset) {
    const target = normalizeOrigin(preset.baseUrl);
    return channels.find(
        (channel) =>
            channel.apiFormat === preset.apiFormat &&
            (normalizeOrigin(channel.baseUrl) === target || channel.name.trim().toLowerCase() === preset.name.toLowerCase()),
    );
}

type ProviderPresetModalProps = {
    preset: ChannelProviderPreset | null;
    onClose: () => void;
};

export function ProviderPresetModal({ preset, onClose }: ProviderPresetModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const channels = useConfigStore((state) => state.config.channels);
    const updateConfig = useConfigStore((state) => state.updateConfig);

    const existing = preset ? findMatchingPresetChannel(channels, preset) : undefined;
    const [name, setName] = useState("");
    const [baseUrl, setBaseUrl] = useState("");
    const [apiKey, setApiKey] = useState("");

    useEffect(() => {
        if (!preset) return;
        setName(existing?.name || preset.name);
        setBaseUrl(existing?.baseUrl || preset.baseUrl);
        setApiKey(existing?.apiKey || "");
    }, [existing?.apiKey, existing?.baseUrl, existing?.name, preset]);

    const handleSave = () => {
        if (!preset) return;
        const trimmedKey = apiKey.trim();
        if (!trimmedKey) {
            message.warning(t("pluginsCenter.presetModal.apiKeyRequired"));
            return;
        }
        const trimmedUrl = baseUrl.trim() || preset.baseUrl;
        const trimmedName = name.trim() || preset.name;

        if (existing) {
            const next = channels.map((item) =>
                item.id === existing.id
                    ? { ...item, name: trimmedName, baseUrl: preset.apiFormat === "runninghub" ? item.baseUrl : trimmedUrl, apiKey: trimmedKey }
                    : item,
            );
            updateConfig("channels", next);
            message.success(t("pluginsCenter.presetModal.updated", { name: trimmedName }));
        } else {
            const starterModels = PRESET_STARTER_MODELS[preset.id] ?? [];
            const created = createModelChannel({
                name: trimmedName,
                baseUrl: trimmedUrl,
                apiKey: trimmedKey,
                apiFormat: preset.apiFormat,
                models: starterModels,
            });
            updateConfig("channels", [...channels, created]);
            message.success(t("pluginsCenter.presetModal.connected", { name: trimmedName }));
        }
        onClose();
    };

    const starterCount = preset ? (PRESET_STARTER_MODELS[preset.id]?.length ?? (preset.apiFormat === "runninghub" ? 1 : 0)) : 0;

    return (
        <Modal
            title={preset ? t("pluginsCenter.presetModal.title", { name: preset.name }) : ""}
            open={Boolean(preset)}
            onCancel={onClose}
            footer={
                <div className="flex justify-end gap-2">
                    <Button onClick={onClose}>{t("common.cancel")}</Button>
                    <Button type="primary" onClick={handleSave}>
                        {existing ? t("pluginsCenter.presetModal.saveUpdate") : t("pluginsCenter.presetModal.saveConnect")}
                    </Button>
                </div>
            }
            width={480}
            centered
            destroyOnHidden
        >
            {preset ? (
                <div className="space-y-4 pt-1">
                    <p className="typ-caption text-muted-foreground">
                        {existing
                            ? t("pluginsCenter.presetModal.existingHint", { count: existing.models.length })
                            : t("pluginsCenter.presetModal.newHint", { count: starterCount })}
                    </p>
                    <div>
                        <label className="mb-1.5 block text-xs font-medium text-foreground">{t("pluginsCenter.presetModal.channelName")}</label>
                        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={preset.name} />
                    </div>
                    <div>
                        <label className="mb-1.5 block text-xs font-medium text-foreground">{t("pluginsCenter.presetModal.baseUrl")}</label>
                        <Input
                            value={baseUrl}
                            disabled={preset.apiFormat === "runninghub"}
                            onChange={(event) => setBaseUrl(event.target.value)}
                            placeholder={preset.baseUrl}
                        />
                    </div>
                    <div>
                        <label className="mb-1.5 block text-xs font-medium text-foreground">{t("pluginsCenter.presetModal.apiKey")}</label>
                        <Input.Password
                            autoFocus
                            value={apiKey}
                            onChange={(event) => setApiKey(event.target.value)}
                            onPressEnter={handleSave}
                            placeholder={t("pluginsCenter.presetModal.apiKeyPlaceholder")}
                        />
                    </div>
                </div>
            ) : null}
        </Modal>
    );
}
