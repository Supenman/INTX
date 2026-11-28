import { App, Button, Input, Modal, Select } from "antd";
import {
    ArrowLeft,
    Check,
    CheckCircle2,
    ChevronDown,
    Cpu,
    Flame,
    Globe,
    KeyRound,
    Layers,
    Network,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Wifi,
    Workflow,
    XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
    CHANNEL_PROVIDER_PRESETS,
    createModelChannel,
    defaultBaseUrlForApiFormat,
    normalizeChannelModels,
    type ApiCallFormat,
    type ChannelModel,
    type ChannelProviderPreset,
    type ModelCapability,
    type ModelChannel,
} from "@/stores/use-config-store";
import { isRunningHubEndpoint } from "@/domain/provider/endpoints";
import { fetchChannelModels } from "@/services/api/image";
import { selectAllProtocolPlugins, useProtocolPluginStore } from "@/stores/use-protocol-plugin-store";
import { ChannelModelsStep } from "./channel-models-step";
import { ModelScriptEditor } from "./model-script-editor";

type ScriptTarget = { name: string; capability: ModelCapability; value: string };
type ConnectionTestState =
    | { status: "idle" }
    | { status: "ok"; count: number; ms: number }
    | { status: "error"; message: string };

type ProviderItem = {
    id: string;
    name: string;
    subtitleKey: string;
    descriptionKey: string;
    icon: ReactNode;
    preset?: ChannelProviderPreset;
};

function providerIcon(id: string): ReactNode {
    switch (id) {
        case "openai":
            return <Sparkles className="size-4" />;
        case "gemini":
            return <Sparkles className="size-4" />;
        case "volcengine":
            return <Flame className="size-4" />;
        case "deepseek":
            return <Cpu className="size-4" />;
        case "siliconflow":
            return <Layers className="size-4" />;
        case "openrouter":
            return <Network className="size-4" />;
        case "runninghub":
            return <Workflow className="size-4" />;
        default:
            return <Globe className="size-4" />;
    }
}

export function ChannelEditorDrawer({
    open,
    channel,
    isNew = false,
    initialStep = 1,
    onSave,
    onClose,
}: {
    open: boolean;
    channel: ModelChannel | null;
    isNew?: boolean;
    initialStep?: 1 | 2;
    onSave: (channel: ModelChannel) => void;
    onClose: () => void;
}) {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const [draft, setDraft] = useState<ModelChannel | null>(channel);
    const [step, setStep] = useState<1 | 2>(initialStep);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    const [fetchedModels, setFetchedModels] = useState<string[]>([]);
    const [fetching, setFetching] = useState(false);
    const [scriptTarget, setScriptTarget] = useState<ScriptTarget | null>(null);
    const [testing, setTesting] = useState(false);
    const [testState, setTestState] = useState<ConnectionTestState>({ status: "idle" });

    const disabledProtocolIds = useProtocolPluginStore((state) => state.disabledIds);
    const customProtocols = useProtocolPluginStore((state) => state.customProtocols);
    const remoteProtocols = useProtocolPluginStore((state) => state.remoteProtocols);
    const enabledProtocols = useMemo(
        () => selectAllProtocolPlugins({ disabledIds: disabledProtocolIds, customProtocols, remoteProtocols }).filter((item) => item.enabled),
        [customProtocols, disabledProtocolIds, remoteProtocols],
    );

    const protocolSelectOptions = useMemo(
        () => [
            {
                label: t("config.channelEditor.builtinFormats"),
                options: [
                    { label: "OpenAI", value: "openai" },
                    { label: "Gemini", value: "gemini" },
                    { label: "RunningHub", value: "runninghub" },
                ],
            },
            ...(enabledProtocols.length
                ? [
                      {
                          label: t("config.channelEditor.protocolPlugins"),
                          options: enabledProtocols.map((item) => ({ label: item.manifest.name, value: `protocol:${item.manifest.id}` })),
                      },
                  ]
                : []),
        ],
        [enabledProtocols, t],
    );

    const providerItems = useMemo<ProviderItem[]>(
        () => [
            {
                id: "custom",
                name: t("config.channelEditor.providers.custom.name"),
                subtitleKey: "config.channelEditor.providers.custom.subtitle",
                descriptionKey: "config.channelEditor.providers.custom.description",
                icon: <Globe className="size-4" />,
            },
            ...CHANNEL_PROVIDER_PRESETS.map((preset) => ({
                id: preset.id,
                name: preset.name,
                subtitleKey: `config.channelEditor.providers.${preset.id}.subtitle`,
                descriptionKey: `config.channelEditor.providers.${preset.id}.description`,
                icon: providerIcon(preset.id),
                preset,
            })),
        ],
        [t],
    );

    useEffect(() => {
        if (open && channel) {
            setDraft(channel);
            setStep(initialStep);
            setAdvancedOpen(Boolean(channel.protocolId));
            setFetchedModels([]);
            setTestState({ status: "idle" });
        }
    }, [open, channel, initialStep]);

    const activeProviderId = useMemo(() => {
        if (!draft) return "custom";
        const normalizedUrl = draft.baseUrl.trim().replace(/\/+$/, "");
        const matched = CHANNEL_PROVIDER_PRESETS.find((preset) => preset.apiFormat === draft.apiFormat && normalizedUrl === preset.baseUrl.replace(/\/+$/, ""));
        return matched ? matched.id : "custom";
    }, [draft]);

    const activeProvider = providerItems.find((item) => item.id === activeProviderId) ?? providerItems[0];

    if (!draft) return null;
    const runningHub = draft.apiFormat === "runninghub";

    const patch = (value: Partial<ModelChannel>) => {
        setDraft((current) => (current ? { ...current, ...value } : current));
        if ("baseUrl" in value || "apiKey" in value || "apiFormat" in value || "protocolId" in value || "proxyMode" in value) {
            setTestState({ status: "idle" });
        }
    };

    const selectProvider = (item: ProviderItem) => {
        if (!item.preset) {
            patch({
                apiFormat: "openai",
                protocolId: undefined,
                baseUrl: runningHub ? "" : draft.baseUrl,
                ...(runningHub ? { apiKey: "", models: [] } : {}),
            });
            return;
        }
        const preset = item.preset;
        if (preset.apiFormat === "runninghub") {
            patch(
                createModelChannel({
                    ...draft,
                    name: isNew || !draft.name.trim() ? preset.name : draft.name,
                    apiFormat: "runninghub",
                    protocolId: undefined,
                    baseUrl: defaultBaseUrlForApiFormat("runninghub"),
                    apiKey: isRunningHubEndpoint(draft.baseUrl) ? draft.apiKey : "",
                }),
            );
            return;
        }
        patch({
            name: isNew || !draft.name.trim() || CHANNEL_PROVIDER_PRESETS.some((p) => p.name === draft.name) ? preset.name : draft.name,
            apiFormat: preset.apiFormat,
            protocolId: undefined,
            baseUrl: preset.baseUrl,
            ...(runningHub ? { apiKey: "", models: [] } : {}),
        });
    };

    const changeProtocol = (selected: string) => {
        if (selected.startsWith("protocol:")) {
            const id = selected.slice("protocol:".length);
            const found = enabledProtocols.find((item) => item.manifest.id === id)?.manifest;
            if (!found) return;
            const starterModels =
                draft.models.length === 0 && found.defaultModels?.length
                    ? found.defaultModels.map((m) => ({ name: m.name, label: m.label, capability: m.capability }))
                    : draft.models;
            patch({
                apiFormat: "openai",
                protocolId: found.id,
                baseUrl: found.defaultBaseUrl,
                ...(runningHub ? { apiKey: "" } : {}),
                models: starterModels,
            });
            return;
        }
        const apiFormat = selected as ApiCallFormat;
        if (apiFormat === "runninghub") {
            patch(
                createModelChannel({
                    ...draft,
                    apiFormat,
                    protocolId: undefined,
                    baseUrl: defaultBaseUrlForApiFormat(apiFormat),
                    apiKey: isRunningHubEndpoint(draft.baseUrl) ? draft.apiKey : "",
                }),
            );
            return;
        }
        const baseUrl =
            !draft.baseUrl.trim() || draft.baseUrl.trim() === defaultBaseUrlForApiFormat(draft.apiFormat) || Boolean(draft.protocolId)
                ? defaultBaseUrlForApiFormat(apiFormat)
                : draft.baseUrl;
        patch(runningHub ? { apiFormat, protocolId: undefined, baseUrl, apiKey: "", models: [] } : { apiFormat, protocolId: undefined, baseUrl });
    };

    const testConnection = async () => {
        if (!draft.baseUrl.trim() || !draft.apiKey.trim()) {
            message.error(t("config.modelSelect.missingConfig"));
            return;
        }
        setTesting(true);
        const startedAt = performance.now();
        try {
            const models = await fetchChannelModels(draft);
            const ms = Math.max(1, Math.round(performance.now() - startedAt));
            setTestState({ status: "ok", count: models.length, ms });
            setFetchedModels(models);
            message.success(t("config.channelEditor.testSuccess", { count: models.length, ms }));
        } catch (error) {
            const detail = error instanceof Error ? error.message : t("config.modelSelect.fetchFailed");
            setTestState({ status: "error", message: detail });
            message.error(detail);
        } finally {
            setTesting(false);
        }
    };

    const fetchAndContinue = async (advanceStep: boolean) => {
        if (runningHub) {
            setStep(2);
            return;
        }
        if (!draft.baseUrl.trim() || !draft.apiKey.trim()) {
            message.error(t("config.modelSelect.missingConfig"));
            return;
        }
        setFetching(true);
        try {
            const models = await fetchChannelModels(draft);
            setFetchedModels(models);
            message.success(t("config.modelSelect.fetched", { count: models.length }));
            if (advanceStep) setStep(2);
        } catch (error) {
            message.error(error instanceof Error ? error.message : t("config.modelSelect.fetchFailed"));
        } finally {
            setFetching(false);
        }
    };

    const setModels = (models: ChannelModel[]) => patch({ models });
    const setScript = (name: string, script: string) =>
        setModels(draft.models.map((model) => (model.name === name ? { ...model, script: script || undefined } : model)));

    const save = () => {
        onSave({ ...draft, name: draft.name.trim() || activeProvider.name || t("config.channels.unnamed"), models: normalizeChannelModels(draft.models) });
        onClose();
    };

    return (
        <>
            <Modal
                open={open}
                width={860}
                centered
                destroyOnHidden
                footer={null}
                onCancel={onClose}
                styles={{
                    container: { padding: 0, overflow: "hidden", borderRadius: "var(--r-xl)" },
                    body: { padding: 0 },
                }}
            >
                <div className="flex flex-col bg-[var(--surface-card)] text-foreground">
                    {/* Header + 2-step stepper */}
                    <div className="border-b border-border/70 px-6 pt-5 pb-4">
                        <div className="pr-8 text-lg font-semibold tracking-tight">
                            {t(isNew ? "config.channelEditor.connectTitle" : "config.channelEditor.editTitle")}
                        </div>
                        <div className="mt-3 flex items-center gap-5 text-xs">
                            <button
                                type="button"
                                onClick={() => setStep(1)}
                                className={`flex cursor-pointer items-center gap-2 transition ${step === 1 ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                            >
                                <span
                                    className={`inline-flex size-5 items-center justify-center rounded-full text-[length:var(--fs-label)] font-semibold ${
                                        step === 1 ? "bg-foreground text-background" : "bg-[var(--surface-sunken)] text-muted-foreground"
                                    }`}
                                >
                                    1
                                </span>
                                <span>{t("config.channelEditor.steps.connect")}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setStep(2)}
                                className={`flex cursor-pointer items-center gap-2 transition ${step === 2 ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                            >
                                <span
                                    className={`inline-flex size-5 items-center justify-center rounded-full text-[length:var(--fs-label)] font-semibold ${
                                        step === 2 ? "bg-foreground text-background" : "bg-[var(--surface-sunken)] text-muted-foreground"
                                    }`}
                                >
                                    2
                                </span>
                                <span>{t("config.channelEditor.steps.selectModels")}</span>
                                {draft.models.length > 0 ? (
                                    <span className="rounded-full bg-[var(--surface-sunken)] px-1.5 py-0.5 text-[length:var(--fs-micro)] text-muted-foreground">
                                        {draft.models.length}
                                    </span>
                                ) : null}
                            </button>
                        </div>
                    </div>

                    {step === 1 ? (
                        <div className="grid min-h-[440px] grid-cols-1 sm:grid-cols-[232px_minmax(0,1fr)]">
                            {/* Left Provider Sidebar */}
                            <div className="flex flex-col justify-between border-b border-border/60 bg-[var(--surface-sunken)] p-3 sm:border-r sm:border-b-0">
                                <div>
                                    <div className="px-2.5 pt-1 pb-2 text-[length:var(--fs-label)] font-medium text-muted-foreground">
                                        {t("config.channelEditor.selectProvider")}
                                    </div>
                                    <div className="max-h-[340px] space-y-1 overflow-y-auto pr-0.5">
                                        {providerItems.map((item) => {
                                            const active = item.id === activeProviderId;
                                            return (
                                                <button
                                                    key={item.id}
                                                    type="button"
                                                    onClick={() => selectProvider(item)}
                                                    className={`focus-ring flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                                                        active
                                                            ? "bg-[var(--surface-card-hover)] text-foreground shadow-xs"
                                                            : "text-muted-foreground hover:bg-[var(--surface-card)] hover:text-foreground"
                                                    }`}
                                                >
                                                    <span
                                                        className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${
                                                            active ? "bg-foreground/10 text-foreground" : "bg-[var(--surface-card)] text-muted-foreground"
                                                        }`}
                                                    >
                                                        {item.icon}
                                                    </span>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block truncate text-xs font-medium text-foreground">{item.name}</span>
                                                        <span className="block truncate text-[length:var(--fs-label)] text-muted-foreground">{t(item.subtitleKey)}</span>
                                                    </span>
                                                    {active ? <Check className="size-3.5 shrink-0 text-foreground" /> : null}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                                <div className="mt-3 flex items-start gap-2 border-t border-border/50 px-2 pt-3 text-[length:var(--fs-label)] leading-relaxed text-muted-foreground">
                                    <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
                                    <span>{t("config.channelEditor.localKeyNotice")}</span>
                                </div>
                            </div>

                            {/* Right Connection Form */}
                            <div className="flex flex-col justify-between p-6">
                                <div className="space-y-4">
                                    <div className="flex items-start gap-3">
                                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-sunken)] text-foreground">
                                            {activeProvider.icon}
                                        </span>
                                        <div className="min-w-0">
                                            <div className="text-sm font-semibold text-foreground">{activeProvider.name}</div>
                                            <div className="mt-0.5 text-xs text-muted-foreground">{t(activeProvider.descriptionKey)}</div>
                                        </div>
                                    </div>

                                    <label className="block">
                                        <span className="mb-1.5 block text-xs font-medium text-foreground">{t("config.channelEditor.connectionName")}</span>
                                        <Input
                                            size="large"
                                            value={draft.name}
                                            placeholder={t("config.channelEditor.connectionNamePlaceholder")}
                                            onChange={(event) => patch({ name: event.target.value })}
                                        />
                                    </label>

                                    <label className="block">
                                        <span className="mb-1.5 block text-xs font-medium text-foreground">API Key</span>
                                        <Input.Password
                                            size="large"
                                            prefix={<KeyRound className="mr-1 size-4 text-muted-foreground" />}
                                            value={draft.apiKey}
                                            onChange={(event) => patch({ apiKey: event.target.value })}
                                            placeholder={t("config.channelEditor.apiKeyPlaceholder")}
                                        />
                                        <span className="mt-1 block text-[length:var(--fs-label)] text-muted-foreground">
                                            {runningHub ? t("config.channelEditor.runningHubKey") : t("config.channelEditor.apiKeyHint")}
                                        </span>
                                    </label>

                                    <label className="block">
                                        <span className="mb-1.5 block text-xs font-medium text-foreground">{t("config.channelEditor.serviceUrl")}</span>
                                        <Input
                                            size="large"
                                            value={draft.baseUrl}
                                            readOnly={runningHub}
                                            onChange={(event) => patch({ baseUrl: event.target.value })}
                                            placeholder="https://api.example.com/v1"
                                        />
                                    </label>

                                    <div>
                                        <button
                                            type="button"
                                            onClick={() => setAdvancedOpen((prev) => !prev)}
                                            className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground transition hover:text-foreground"
                                        >
                                            <SlidersHorizontal className="size-3.5" />
                                            <span>{t("config.channelEditor.advancedSettings")}</span>
                                            <ChevronDown className={`size-3.5 transition-transform ${advancedOpen ? "rotate-180" : ""}`} />
                                        </button>

                                        {advancedOpen ? (
                                            <div className="mt-3 space-y-3 rounded-xl border border-border/70 bg-[var(--surface-sunken)] p-3.5">
                                                <label className="block">
                                                    <span className="mb-1.5 block text-xs font-medium text-foreground">{t("config.channelEditor.protocol")}</span>
                                                    <Select
                                                        className="w-full"
                                                        value={draft.protocolId ? `protocol:${draft.protocolId}` : draft.apiFormat}
                                                        options={protocolSelectOptions}
                                                        onChange={changeProtocol}
                                                    />
                                                </label>
                                                {runningHub ? null : (
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex min-w-0 items-center gap-1.5 text-xs">
                                                            {testState.status === "ok" ? (
                                                                <>
                                                                    <CheckCircle2 className="size-3.5 shrink-0 text-[var(--status-success)]" />
                                                                    <span className="truncate text-foreground">{t("config.channelEditor.testSuccess", { count: testState.count, ms: testState.ms })}</span>
                                                                </>
                                                            ) : testState.status === "error" ? (
                                                                <>
                                                                    <XCircle className="size-3.5 shrink-0 text-destructive" />
                                                                    <span className="truncate text-destructive" title={testState.message}>
                                                                        {testState.message}
                                                                    </span>
                                                                </>
                                                            ) : (
                                                                <span className="text-muted-foreground">{t("config.channelEditor.testIdleHint")}</span>
                                                            )}
                                                        </div>
                                                        <Button
                                                            size="small"
                                                            icon={<Wifi className="size-3.5" />}
                                                            loading={testing}
                                                            disabled={!draft.baseUrl.trim() || !draft.apiKey.trim()}
                                                            onClick={() => void testConnection()}
                                                        >
                                                            {t("config.channelEditor.testConnection")}
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>
                                        ) : null}
                                    </div>
                                </div>

                                <div className="mt-6 flex flex-wrap items-center justify-end gap-2 pt-2">
                                    {!isNew ? (
                                        <Button onClick={save}>{t("common.save")}</Button>
                                    ) : null}
                                    <Button type="text" onClick={() => setStep(2)}>
                                        {t("config.channelEditor.manualAddModels")}
                                    </Button>
                                    <Button type="primary" loading={fetching} onClick={() => void fetchAndContinue(true)}>
                                        {runningHub ? t("config.channelEditor.nextStep") : t("config.channelEditor.readModels")}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="flex flex-col justify-between p-6">
                            <ChannelModelsStep
                                draft={draft}
                                fetchedModels={fetchedModels}
                                fetching={fetching}
                                onFetchModels={() => void fetchAndContinue(false)}
                                onChangeModels={setModels}
                                onOpenScript={setScriptTarget}
                            />
                            <div className="mt-5 flex items-center justify-between border-t border-border/60 pt-4">
                                <Button icon={<ArrowLeft className="size-3.5" />} onClick={() => setStep(1)}>
                                    {t("config.channelEditor.prevStep")}
                                </Button>
                                <div className="flex items-center gap-2">
                                    <Button onClick={onClose}>{t("common.cancel")}</Button>
                                    <Button type="primary" onClick={save}>
                                        {t("config.channelEditor.saveService")}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </Modal>

            <ModelScriptEditor
                open={Boolean(scriptTarget)}
                capability={scriptTarget?.capability || "text"}
                modelName={scriptTarget?.name || ""}
                value={scriptTarget?.value || ""}
                onSave={(script) => scriptTarget && setScript(scriptTarget.name, script)}
                onClose={() => setScriptTarget(null)}
            />
        </>
    );
}
