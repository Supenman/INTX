import { useEffect, useState } from "react";
import { App, Button, Input, Modal } from "antd";
import { useTranslation } from "react-i18next";

import type { ProtocolPluginManifest } from "@/domain/provider/protocol-manifest";
import { createModelChannel, useConfigStore, type ModelChannel } from "@/stores/use-config-store";

export function findMatchingProtocolChannel(channels: ModelChannel[], manifest: ProtocolPluginManifest) {
    return channels.find((channel) => channel.protocolId === manifest.id);
}

type ProtocolConfigModalProps = {
    manifest: ProtocolPluginManifest | null;
    onClose: () => void;
};

export function ProtocolConfigModal({ manifest, onClose }: ProtocolConfigModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const channels = useConfigStore((state) => state.config.channels);
    const updateConfig = useConfigStore((state) => state.updateConfig);

    const existing = manifest ? findMatchingProtocolChannel(channels, manifest) : undefined;
    const [name, setName] = useState("");
    const [baseUrl, setBaseUrl] = useState("");
    const [apiKey, setApiKey] = useState("");

    useEffect(() => {
        if (!manifest) return;
        setName(existing?.name || manifest.name);
        setBaseUrl(existing?.baseUrl || manifest.defaultBaseUrl);
        setApiKey(existing?.apiKey || "");
    }, [existing?.apiKey, existing?.baseUrl, existing?.name, manifest]);

    const handleSave = () => {
        if (!manifest) return;
        const trimmedKey = apiKey.trim();
        if (manifest.auth.type !== "none" && !trimmedKey) {
            message.warning(t("pluginsCenter.presetModal.apiKeyRequired"));
            return;
        }
        const trimmedUrl = baseUrl.trim() || manifest.defaultBaseUrl;
        const trimmedName = name.trim() || manifest.name;

        if (existing) {
            const next = channels.map((item) =>
                item.id === existing.id
                    ? { ...item, name: trimmedName, baseUrl: trimmedUrl, apiKey: trimmedKey, protocolId: manifest.id }
                    : item,
            );
            updateConfig("channels", next);
            message.success(t("pluginsCenter.presetModal.updated", { name: trimmedName }));
        } else {
            const created = createModelChannel({
                name: trimmedName,
                baseUrl: trimmedUrl,
                apiKey: trimmedKey,
                apiFormat: "openai",
                protocolId: manifest.id,
                models: (manifest.defaultModels ?? []).map((item) => ({
                    name: item.name,
                    label: item.label,
                    capability: item.capability,
                })),
            });
            updateConfig("channels", [...channels, created]);
            message.success(t("pluginsCenter.presetModal.connected", { name: trimmedName }));
        }
        onClose();
    };

    const starterCount = manifest?.defaultModels?.length ?? 0;

    return (
        <Modal
            title={manifest ? t("pluginsCenter.presetModal.title", { name: manifest.name }) : ""}
            open={Boolean(manifest)}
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
            {manifest ? (
                <div className="space-y-4 pt-1">
                    <p className="typ-caption text-muted-foreground">
                        {existing
                            ? t("pluginsCenter.presetModal.existingHint", { count: existing.models.length })
                            : t("pluginsCenter.presetModal.newHint", { count: starterCount })}
                    </p>
                    <div>
                        <label className="mb-1.5 block text-xs font-medium text-foreground">{t("pluginsCenter.presetModal.channelName")}</label>
                        <Input value={name} onChange={(event) => setName(event.target.value)} placeholder={manifest.name} />
                    </div>
                    <div>
                        <label className="mb-1.5 block text-xs font-medium text-foreground">{t("pluginsCenter.presetModal.baseUrl")}</label>
                        <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder={manifest.defaultBaseUrl} />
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
