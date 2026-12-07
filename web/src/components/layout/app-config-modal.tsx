import { useReducedMotion } from "motion/react";
import { App, Button, Dropdown, Form, Input, Modal, Popconfirm, Radio, Select, Switch, Tabs } from "antd";
import {
    AlertCircle,
    AudioLines,
    Bot,
    Bug,
    Cable,
    CheckCircle2,
    Copy,
    Cpu,
    Download,
    Ellipsis,
    Film,
    Flame,
    Globe,
    Image as ImageIcon,
    Layers,
    MessageSquare,
    MoreHorizontal,
    Network,
    Pencil,
    Plus,
    RefreshCw,
    ScanEye,
    Settings2,
    Sparkles,
    Trash2,
    Upload,
    Workflow,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useSaveNotice } from "@/hooks/use-save-file";
import { useLocation } from "react-router-dom";

import { ModelPicker } from "@/components/model-picker";
import { videoResolutionOptions } from "@/components/video-settings-panel";
import { ChannelEditorDrawer } from "@/components/layout/channel-editor-drawer";
import { ConfigComfyUI } from "@/components/layout/config-comfyui";
import { ConfigTela } from "@/components/layout/config-tela";
import { runtime } from "@/lib/runtime/capabilities";
import { ConfigLocalStorage } from "@/components/layout/config-local-storage";
import { diagnoseCapabilityCoverage, diagnoseChannel } from "@/lib/config/channel-diagnostics";
import { fetchChannelModels } from "@/services/api/image";
import { exportAppConfig, importAppConfig } from "@/services/config-file";
import { audioFormatOptions, audioVoiceOptions, normalizeAudioSpeedValue } from "@/lib/audio-generation";
import { computeMediaSize, inferMediaRatio, inferMediaScale, mediaRatioOptions, mediaScaleOptions, parseVideoResolution } from "@/lib/media-size";
import {
    createModelChannel,
    guessCapability,
    LOCAL_COMFY_CHANNEL_ID,
    LOCAL_TELA_CHANNEL_ID,
    modelOptionsFromChannels,
    normalizeChannelModels,
    normalizeModelOptionValue,
    selectableModelsByCapability,
    useConfigStore,
    type AiConfig,
    type ApiCallFormat,
    type ConfigTabKey,
    type ModelCapability,
    type ModelChannel,
} from "@/stores/use-config-store";

type ModelGroup = {
    capability: ModelCapability;
    modelKey: "imageModel" | "videoModel" | "textModel" | "assistantModel" | "multimodalModel" | "audioModel";
    labelKey: string;
    placeholderKey?: string;
    icon: ReactNode;
};

const modelGroups: ModelGroup[] = [
    { capability: "image", modelKey: "imageModel", labelKey: "config.preferences.defaultImageModel", icon: <ImageIcon className="size-4 text-muted-foreground" /> },
    { capability: "video", modelKey: "videoModel", labelKey: "config.preferences.defaultVideoModel", icon: <Film className="size-4 text-muted-foreground" /> },
    { capability: "text", modelKey: "textModel", labelKey: "config.preferences.defaultTextModel", icon: <MessageSquare className="size-4 text-muted-foreground" /> },
    { capability: "text", modelKey: "assistantModel", labelKey: "config.preferences.assistantModel", placeholderKey: "config.preferences.assistantModelPlaceholder", icon: <Bot className="size-4 text-muted-foreground" /> },
    { capability: "text", modelKey: "multimodalModel", labelKey: "config.preferences.defaultMultimodalModel", placeholderKey: "config.preferences.multimodalModelPlaceholder", icon: <ScanEye className="size-4 text-muted-foreground" /> },
    { capability: "audio", modelKey: "audioModel", labelKey: "config.preferences.defaultAudioModel", icon: <AudioLines className="size-4 text-muted-foreground" /> },
];

function channelRowIcon(channel: ModelChannel): ReactNode {
    if (channel.apiFormat === "runninghub") return <Workflow className="size-4" />;
    if (channel.apiFormat === "gemini") return <Sparkles className="size-4" />;
    const hay = `${channel.name} ${channel.baseUrl} ${channel.protocolId || ""}`.toLowerCase();
    if (hay.includes("openai")) return <Sparkles className="size-4" />;
    if (hay.includes("volc") || hay.includes("ark.") || hay.includes("火山") || hay.includes("doubao") || hay.includes("jimeng")) return <Flame className="size-4" />;
    if (hay.includes("deepseek")) return <Cpu className="size-4" />;
    if (hay.includes("siliconflow")) return <Layers className="size-4" />;
    if (hay.includes("openrouter")) return <Network className="size-4" />;
    return <Globe className="size-4" />;
}

export function AppConfigPanel({
    showDoneButton = false,
    initialTab = "channels",
    visibleTabs,
    onTabChange,
}: {
    showDoneButton?: boolean;
    initialTab?: ConfigTabKey;
    visibleTabs?: readonly ConfigTabKey[];
    onTabChange?: (tab: ConfigTabKey) => void;
}) {
    const reducedMotion = useReducedMotion();
    const { message } = App.useApp();
    const { t } = useTranslation();
    const saveNotice = useSaveNotice();
    const configInputRef = useRef<HTMLInputElement>(null);
    const [localTab, setLocalTab] = useState<ConfigTabKey>(initialTab);
    const activeTab = onTabChange ? initialTab : localTab;
    const [editorState, setEditorState] = useState<{ channel: ModelChannel; isNew: boolean; initialStep: 1 | 2 } | null>(null);
    const [fetchingChannelId, setFetchingChannelId] = useState("");
    const [fetchingAll, setFetchingAll] = useState(false);
    const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

    const config = useConfigStore((state) => state.config);
    const cloudChannels = config.channels.filter(({ id }) => id !== LOCAL_COMFY_CHANNEL_ID && id !== LOCAL_TELA_CHANNEL_ID);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const shouldPromptContinue = useConfigStore((state) => state.shouldPromptContinue);
    const setConfigDialogOpen = useConfigStore((state) => state.setConfigDialogOpen);
    const clearPromptContinue = useConfigStore((state) => state.clearPromptContinue);
    const imageResolutionOptions = mediaScaleOptions.map((value) => ({ value, label: value === "auto" ? t("settingsPanels.common.auto") : value.toUpperCase() }));
    const nodeRatioOptions = mediaRatioOptions.map((item) => ({ value: item.value, label: item.value === "auto" ? t("settingsPanels.common.auto") : item.value }));
    useEffect(() => setLocalTab(initialTab), [initialTab]);

    const saveConfig = (nextConfig: AiConfig) => {
        (Object.keys(nextConfig) as Array<keyof AiConfig>).forEach((key) => updateConfig(key, nextConfig[key]));
    };

    const finishConfig = () => {
        const ready = config.channels.some((channel) => channel.baseUrl.trim() && channel.apiKey.trim() && channel.models.length);
        setConfigDialogOpen(false);
        if (!ready) return;
        message.success(t(shouldPromptContinue ? "config.savedContinue" : "config.saved"));
        clearPromptContinue();
    };

    const loadConfigFile = async (file: File) => {
        try {
            await importAppConfig(file);
            message.success(t("config.imported"));
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("config.importFailed"));
        } finally {
            if (configInputRef.current) configInputRef.current.value = "";
        }
    };

    const updateChannels = (channels: ModelChannel[]) => saveConfig(withChannels(config, channels));

    const openAddChannel = () => {
        const draft = createModelChannel({ name: "", baseUrl: "", models: [] });
        setEditorState({ channel: draft, isNew: true, initialStep: 1 });
    };

    const openEditChannel = (channel: ModelChannel, initialStep: 1 | 2 = 1) => {
        setEditorState({ channel, isNew: false, initialStep });
    };

    const deleteChannel = (id: string) => {
        if (config.channels.length <= 1) {
            message.warning(t("config.channels.keepOne"));
            return;
        }
        updateChannels(config.channels.filter((channel) => channel.id !== id));
    };

    const saveChannel = (channel: ModelChannel) => {
        const exists = config.channels.some((item) => item.id === channel.id);
        updateChannels(exists ? config.channels.map((item) => (item.id === channel.id ? channel : item)) : [...config.channels, channel]);
    };

    const duplicateChannel = (source: ModelChannel) => {
        const copy = createModelChannel({
            ...source,
            id: undefined,
            name: `${source.name || t("config.channels.unnamed")} (${t("common.copy")})`,
            models: source.models.map((item) => ({ ...item, pricing: item.pricing ? { ...item.pricing } : undefined })),
        });
        updateChannels([...config.channels, copy]);
        setEditorState({ channel: copy, isNew: false, initialStep: 1 });
    };

    const pullChannelModels = async (channel: ModelChannel) => {
        if (!channel.baseUrl.trim() || !channel.apiKey.trim()) {
            message.error(t("config.modelSelect.missingConfig"));
            return;
        }
        setFetchingChannelId(channel.id);
        try {
            const fetched = await fetchChannelModels(channel);
            const existingMap = new Map(channel.models.map((item) => [item.name, item]));
            const merged = normalizeChannelModels([
                ...channel.models,
                ...fetched.filter((name) => !existingMap.has(name)).map((name) => ({ name, capability: guessCapability(name) })),
            ]);
            saveChannel({ ...channel, models: merged });
            message.success(t("config.modelSelect.fetched", { count: fetched.length }));
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("config.modelSelect.fetchFailed"));
        } finally {
            setFetchingChannelId("");
        }
    };

    const pullAllChannelModels = async () => {
        const targets = cloudChannels.filter(
            (channel) => channel.apiFormat !== "runninghub" && channel.baseUrl.trim() && channel.apiKey.trim(),
        );
        if (!targets.length) {
            message.info(t("config.channels.pullAllNoneReady"));
            return;
        }
        setFetchingAll(true);
        let okCount = 0;
        let failCount = 0;
        const updates = new Map<string, ModelChannel>();
        try {
            await Promise.all(
                targets.map(async (channel) => {
                    try {
                        const fetched = await fetchChannelModels(channel);
                        const existingMap = new Map(channel.models.map((item) => [item.name, item]));
                        const merged = normalizeChannelModels([
                            ...channel.models,
                            ...fetched.filter((name) => !existingMap.has(name)).map((name) => ({ name, capability: guessCapability(name) })),
                        ]);
                        updates.set(channel.id, { ...channel, models: merged });
                        okCount += 1;
                    } catch {
                        failCount += 1;
                    }
                }),
            );
            if (updates.size) {
                updateChannels(config.channels.map((channel) => updates.get(channel.id) ?? channel));
            }
            if (failCount === 0) {
                message.success(t("config.channels.pullAllDone", { ok: okCount }));
            } else {
                message.warning(t("config.channels.pullAllPartial", { ok: okCount, failed: failCount }));
            }
        } finally {
            setFetchingAll(false);
        }
    };

    const capabilityCoverage = diagnoseCapabilityCoverage({ ...config, channels: cloudChannels });

    return (
        <>
            <input ref={configInputRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => event.target.files?.[0] && void loadConfigFile(event.target.files[0])} />
            <Tabs
                activeKey={activeTab}
                more={{ icon: <Ellipsis className="size-4" /> }}
                renderTabBar={visibleTabs?.length === 1 ? () => <></> : undefined}
                animated={{ inkBar: !reducedMotion, tabPane: false }}
                className="config-tabs"
                onChange={(key) => {
                    const nextTab = key as ConfigTabKey;
                    if (onTabChange) onTabChange(nextTab);
                    else setLocalTab(nextTab);
                }}
                items={[
                    {
                        key: "channels",
                        label: t("config.tabs.channels"),
                        icon: <Globe className="size-4" />,
                        children: (
                            <div className="space-y-6 pt-1">
                                <section className="rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 sm:p-5">
                                    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                        <div>
                                            <h2 className="text-base font-semibold text-foreground">{t("config.channels.sectionTitle")}</h2>
                                            <p className="mt-1 text-sm text-muted-foreground">{t("config.channels.description")}</p>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button icon={<Bug className="size-3.5" />} onClick={() => setDiagnosticsOpen(true)}>
                                                {t("config.channels.diagnosticsButton")}
                                            </Button>
                                            <Button icon={<RefreshCw className="size-3.5" />} loading={fetchingAll} onClick={() => void pullAllChannelModels()}>
                                                {t("config.channels.pullAllButton")}
                                            </Button>
                                            <Button type="primary" icon={<Plus className="size-4" />} onClick={openAddChannel}>
                                                {t("config.channels.addService")}
                                            </Button>
                                            <Dropdown
                                                trigger={["click"]}
                                                menu={{
                                                    items: [
                                                        {
                                                            key: "import",
                                                            icon: <Upload className="size-3.5" />,
                                                            label: t("config.import"),
                                                            onClick: () => configInputRef.current?.click(),
                                                        },
                                                        {
                                                            key: "export",
                                                            icon: <Download className="size-3.5" />,
                                                            label: t("config.export"),
                                                            onClick: () => void exportAppConfig().then(saveNotice),
                                                        },
                                                    ],
                                                }}
                                            >
                                                <Button icon={<MoreHorizontal className="size-4" />} aria-label={t("common.more")} title={t("config.fileSecurity")} />
                                            </Dropdown>
                                        </div>
                                    </div>

                                    <div className="divide-y divide-border/40">
                                        {cloudChannels.map((channel) => {
                                            const diag = diagnoseChannel(channel);
                                            const capSummary = (["image", "video", "text", "audio"] as const)
                                                .filter((cap) => diag.counts[cap] > 0)
                                                .map((cap) => `${t(`config.channelEditor.capabilities.${cap}`)} ${diag.counts[cap]}`);
                                            const statusColor = diag.ready
                                                ? "text-[var(--status-success)]"
                                                : diag.status === "missing-key"
                                                  ? "text-[var(--status-warning)]"
                                                  : "text-muted-foreground";
                                            return (
                                                <div
                                                    key={channel.id}
                                                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-3 py-3 transition hover:bg-[var(--surface-card-hover)]"
                                                >
                                                    <div className="flex min-w-0 flex-1 items-center gap-3">
                                                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                                                            {channelRowIcon(channel)}
                                                        </span>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex flex-wrap items-center gap-2">
                                                                <span className="truncate text-sm font-semibold text-foreground">{channel.name || t("config.channels.unnamed")}</span>
                                                                <span className="rounded bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                                                                    {channel.protocolId || apiFormatLabel(channel.apiFormat)}
                                                                </span>
                                                            </div>
                                                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                                                <span>{t("config.channels.savedModelCount", { count: channel.models.length })}</span>
                                                                {capSummary.length ? <span>· {capSummary.join(" / ")}</span> : null}
                                                                <span className="max-w-[260px] truncate">· {channel.baseUrl || t("config.channels.missingUrl")}</span>
                                                                <span className={`inline-flex items-center gap-1 font-medium ${statusColor}`}>
                                                                    <span>•</span>
                                                                    <span>{t(`config.channels.status.${diag.status}`)}</span>
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="flex shrink-0 items-center gap-1.5">
                                                        {channel.apiFormat === "runninghub" ? null : (
                                                            <Button
                                                                size="small"
                                                                icon={<RefreshCw className="size-3.5" />}
                                                                loading={fetchingChannelId === channel.id}
                                                                disabled={!channel.baseUrl.trim() || !channel.apiKey.trim()}
                                                                onClick={() => void pullChannelModels(channel)}
                                                            >
                                                                {t("config.channels.pullModels")}
                                                            </Button>
                                                        )}
                                                        <Button size="small" icon={<Pencil className="size-3.5" />} onClick={() => openEditChannel(channel, 1)}>
                                                            {t("common.edit")}
                                                        </Button>
                                                        <Button
                                                            size="small"
                                                            type="text"
                                                            icon={<Copy className="size-3.5" />}
                                                            aria-label={t("config.channels.duplicate")}
                                                            title={t("config.channels.duplicate")}
                                                            onClick={() => duplicateChannel(channel)}
                                                        />
                                                        <Popconfirm title={t("config.channels.deleteConfirm")} okText={t("common.delete")} cancelText={t("common.cancel")} onConfirm={() => deleteChannel(channel.id)}>
                                                            <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} aria-label={t("common.delete")} />
                                                        </Popconfirm>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </section>
                            </div>
                        ),
                    },
                    {
                        key: "comfyui",
                        label: "ComfyUI",
                        icon: <Cable className="size-4" />,
                        children: <ConfigComfyUI />,
                    },
                    {
                        key: "tela",
                        label: "Tela",
                        icon: <Film className="size-4" />,
                        children: <ConfigTela />,
                    },
                    {
                        key: "preferences",
                        label: t("config.tabs.preferences"),
                        icon: <Settings2 className="size-4" />,
                        children: (
                            <Form layout="vertical" requiredMark={false} className="space-y-4">
                                <section className="rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 sm:p-5">
                                    <h2 className="mb-3 text-base font-semibold tracking-tight text-foreground">{t("config.preferences.defaultModels")}</h2>
                                    <div className="divide-y divide-border/35">
                                        {modelGroups.map((group) => (
                                            <div key={group.modelKey} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                                                <div className="flex items-center gap-2.5 text-sm font-medium text-foreground">
                                                    {group.icon}
                                                    <span>{t(group.labelKey)}</span>
                                                </div>
                                                <div className="w-full sm:w-[340px]">
                                                    <ModelPicker
                                                        config={config}
                                                        value={config[group.modelKey] || ""}
                                                        onChange={(model) => updateConfig(group.modelKey, model)}
                                                        capability={group.capability}
                                                        placeholder={group.placeholderKey ? t(group.placeholderKey) : undefined}
                                                        fullWidth
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </section>
                                <section className="rounded-xl border border-border/70 bg-[var(--surface-card)] p-4">
                                    <div className="mb-3 text-sm font-semibold">{t("config.preferences.generation")}</div>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                        <Form.Item label={t("config.preferences.canvasImageCount")} extra={t("config.preferences.canvasImageCountDescription")} className="mb-4">
                                            <Input
                                                type="number"
                                                min={1}
                                                max={15}
                                                value={config.canvasImageCount}
                                                onChange={(event) => updateConfig("canvasImageCount", event.target.value)}
                                                onBlur={(event) => updateConfig("canvasImageCount", normalizeImageCount(event.target.value))}
                                            />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.defaultNodeRatio")} className="mb-4">
                                            <Select aria-label={t("config.preferences.defaultNodeRatio")} value={inferMediaRatio(config.size, "16:9")} options={nodeRatioOptions} onChange={(ratio) => updateConfig("size", computeMediaSize(inferMediaScale(config.size), ratio))} />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.imageResolution")} className="mb-4">
                                            <Select aria-label={t("config.preferences.imageResolution")} value={inferMediaScale(config.size)} options={imageResolutionOptions} onChange={(scale) => updateConfig("size", computeMediaSize(scale, inferMediaRatio(config.size, "16:9")))} />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.videoResolution")} className="mb-4">
                                            <Select aria-label={t("config.preferences.videoResolution")} value={parseVideoResolution(config.vquality)} options={videoResolutionOptions} onChange={(value) => updateConfig("vquality", value)} />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.audioVoice")} className="mb-4">
                                            <Select aria-label={t("config.preferences.audioVoice")} value={config.audioVoice} options={audioVoiceOptions} onChange={(value) => updateConfig("audioVoice", value)} />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.audioFormat")} className="mb-4">
                                            <Select aria-label={t("config.preferences.audioFormat")} value={config.audioFormat} options={audioFormatOptions} onChange={(value) => updateConfig("audioFormat", value)} />
                                        </Form.Item>
                                        <Form.Item label={t("config.preferences.audioSpeed")} className="mb-4">
                                            <Input
                                                type="number"
                                                min={0.25}
                                                max={4}
                                                step={0.05}
                                                value={config.audioSpeed}
                                                onChange={(event) => updateConfig("audioSpeed", event.target.value)}
                                                onBlur={(event) => updateConfig("audioSpeed", normalizeAudioSpeedValue(event.target.value))}
                                            />
                                        </Form.Item>
                                    </div>
                                    <Form.Item label={t("config.preferences.audioInstructions")} className="mb-4">
                                        <Input.TextArea rows={2} value={config.audioInstructions} placeholder={t("config.preferences.audioInstructionsPlaceholder")} onChange={(event) => updateConfig("audioInstructions", event.target.value)} />
                                    </Form.Item>
                                    <Form.Item label={t("config.preferences.systemPrompt")} extra={t("config.preferences.systemPromptDescription")} className="mb-0">
                                        <Input.TextArea rows={3} value={config.systemPrompt} placeholder={t("config.preferences.systemPromptPlaceholder")} onChange={(event) => updateConfig("systemPrompt", event.target.value)} />
                                    </Form.Item>
                                </section>
                                <section className="rounded-xl border border-border/70 bg-[var(--surface-card)] p-4">
                                    <div className="mb-3 text-sm font-semibold">{t("config.preferences.canvasInteraction")}</div>
                                    <Form.Item label={t("config.preferences.regenerateBehavior")} className="mb-4">
                                        <Radio.Group value={config.nodeRegenerateBehavior} onChange={(event) => updateConfig("nodeRegenerateBehavior", event.target.value)} className="flex flex-col gap-2">
                                            <Radio value="overwrite">
                                                <span className="block text-sm font-medium">{t("config.preferences.regenerateBehaviorOverwrite")}</span>
                                                <span className="mt-0.5 block text-xs opacity-60">{t("config.preferences.regenerateBehaviorOverwriteDescription")}</span>
                                            </Radio>
                                            <Radio value="new-node">
                                                <span className="block text-sm font-medium">{t("config.preferences.regenerateBehaviorNewNode")}</span>
                                                <span className="mt-0.5 block text-xs opacity-60">{t("config.preferences.regenerateBehaviorNewNodeDescription")}</span>
                                            </Radio>
                                        </Radio.Group>
                                    </Form.Item>
                                    <Form.Item className="mb-0">
                                        <div className="flex items-center justify-between gap-3">
                                            <span className="text-sm">{t("config.preferences.autoFocusOnSelect")}</span>
                                            <Switch checked={config.autoFocusOnSelect} onChange={(checked) => updateConfig("autoFocusOnSelect", checked)} />
                                        </div>
                                    </Form.Item>
                                </section>
                            </Form>
                        ),
                    },
                    {
                        key: "local-storage",
                        label: t("config.tabs.localStorage"),
                        children: <ConfigLocalStorage active={activeTab === "local-storage"} />,
                    },
                ].filter(({ key }) => (runtime === "desktop" || (key !== "comfyui" && key !== "tela"))
                    && (!visibleTabs || visibleTabs.some((tab) => tab === key)))}
            />
            {showDoneButton ? (
                <div className="mt-4 flex justify-end">
                    <Button type="primary" onClick={finishConfig}>
                        {t("common.done")}
                    </Button>
                </div>
            ) : null}

            <ChannelEditorDrawer
                open={Boolean(editorState)}
                channel={editorState?.channel ?? null}
                isNew={editorState?.isNew ?? false}
                initialStep={editorState?.initialStep ?? 1}
                onSave={saveChannel}
                onClose={() => setEditorState(null)}
            />

            <Modal
                open={diagnosticsOpen}
                title={t("config.channels.diagnosticsTitle")}
                footer={<Button onClick={() => setDiagnosticsOpen(false)}>{t("common.close")}</Button>}
                onCancel={() => setDiagnosticsOpen(false)}
                centered
                width={560}
            >
                <div className="space-y-4 pt-2">
                    <div className="grid grid-cols-2 gap-2.5">
                        {capabilityCoverage.map((item) => (
                            <div key={item.capability} className="rounded-xl border border-border bg-[var(--surface-sunken)] px-3 py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-medium text-foreground">{t(`config.channelEditor.capabilities.${item.capability}`)}</span>
                                    {item.ready ? (
                                        <CheckCircle2 className="size-3.5 text-[var(--status-success)]" />
                                    ) : (
                                        <AlertCircle className="size-3.5 text-[var(--status-warning)]" />
                                    )}
                                </div>
                                <div className="mt-1 truncate text-xs text-muted-foreground">
                                    {item.ready ? item.configuredModel.split("::").pop() : t("config.channels.unconfigured")}
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="space-y-1.5">
                        {cloudChannels.map((channel) => {
                            const diag = diagnoseChannel(channel);
                            return (
                                <div key={channel.id} className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-xs">
                                    <div className="min-w-0 flex-1">
                                        <span className="font-medium text-foreground">{channel.name || t("config.channels.unnamed")}</span>
                                        <span className="ml-2 text-muted-foreground">{t(`config.channels.status.${diag.status}`)}</span>
                                    </div>
                                    <Button
                                        size="small"
                                        type="link"
                                        onClick={() => {
                                            setDiagnosticsOpen(false);
                                            openEditChannel(channel, 1);
                                        }}
                                    >
                                        {t("common.edit")}
                                    </Button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </Modal>
        </>
    );
}

export function AppConfigModal() {
    const { t } = useTranslation();
    const { pathname } = useLocation();
    const isConfigOpen = useConfigStore((state) => state.isConfigOpen);
    const configTab = useConfigStore((state) => state.configTab);
    const setConfigDialogOpen = useConfigStore((state) => state.setConfigDialogOpen);
    const prevPathnameRef = useRef(pathname);

    useEffect(() => {
        if (prevPathnameRef.current !== pathname) {
            prevPathnameRef.current = pathname;
            setConfigDialogOpen(false);
        }
    }, [pathname, setConfigDialogOpen]);

    return (
        <Modal
            destroyOnHidden
            title={
                <div>
                    <div className="text-lg font-semibold">{t("config.title")}</div>
                    <div className="mt-1 text-xs font-normal text-muted-foreground">{t("config.modalDescription")}</div>
                </div>
            }
            open={isConfigOpen}
            width={980}
            centered
            onCancel={() => setConfigDialogOpen(false)}
            styles={{ body: { maxHeight: "72vh", overflowY: "auto", paddingRight: 12 } }}
            footer={null}
        >
            <AppConfigPanel showDoneButton initialTab={configTab} />
        </Modal>
    );
}

function withChannels(config: AiConfig, channels: ModelChannel[]): AiConfig {
    const next: AiConfig = {
        ...config,
        channels,
        models: modelOptionsFromChannels(channels),
        baseUrl: channels[0]?.baseUrl || config.baseUrl,
        apiKey: channels[0]?.apiKey || config.apiKey,
        apiFormat: channels[0]?.apiFormat || config.apiFormat,
    };
    return {
        ...next,
        imageModel: pickDefaultModel(next, "image", config.imageModel),
        videoModel: pickDefaultModel(next, "video", config.videoModel),
        textModel: pickDefaultModel(next, "text", config.textModel),
        audioModel: pickDefaultModel(next, "audio", config.audioModel),
    };
}

function pickDefaultModel(config: AiConfig, capability: ModelCapability, current: string) {
    const options = selectableModelsByCapability(config, capability);
    const normalized = normalizeModelOptionValue(current, config.channels);
    const ready = useConfigStore.getState().isAiConfigReady;
    if (options.includes(normalized) && ready(config, normalized)) return normalized;
    const readyOption = options.find((option) => ready(config, option));
    if (readyOption) return readyOption;
    return options.includes(normalized) ? normalized : options[0] || "";
}

function normalizeImageCount(value: string) {
    return String(Math.max(1, Math.min(15, Math.floor(Math.abs(Number(value)) || 1))));
}

function apiFormatLabel(apiFormat: ApiCallFormat) {
    if (apiFormat === "runninghub") return "RunningHub";
    if (apiFormat === "gemini") return "Gemini";
    return "OpenAI";
}
