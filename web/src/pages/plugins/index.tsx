import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { App, Button, Input, Popconfirm, Select, Switch } from "antd";
import {
    Code2,
    Download,
    Globe,
    Plus,
    Puzzle,
    RefreshCw,
    Search,
    Settings2,
    Share2,
    Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { installPluginFromUrl, setPluginEnabled, uninstallPlugin, updatePlugin } from "@/lib/canvas/plugin-loader";
import { fetchOfficialPlugins, hasUpgrade, type OfficialPluginEntry } from "@/lib/canvas/plugin-registry";
import { cn } from "@/lib/utils";
import { usePluginStore, type InstalledPlugin } from "@/stores/canvas/use-plugin-store";
import {
    CHANNEL_PROVIDER_PRESETS,
    useConfigStore,
    type ChannelModel,
    type ChannelProviderPreset,
    type ModelChannel,
} from "@/stores/use-config-store";
import { PluginInstallModal } from "@/pages/plugins/plugin-install-modal";
import { findMatchingPresetChannel, ProviderPresetModal } from "@/pages/plugins/provider-preset-modal";

type PluginCategory = "all" | "canvas" | "presets" | "scripts";
type StatusFilter = "all" | "active" | "inactive";

type UnifiedCanvasPlugin = {
    id: string;
    name: string;
    version: string;
    remoteVersion?: string;
    description?: string;
    icon?: string;
    source: "official" | "local" | "third-party";
    record?: InstalledPlugin;
    officialEntry?: OfficialPluginEntry;
    upgradable: boolean;
};

type CustomScriptEntry = {
    id: string;
    channel: ModelChannel;
    model: ChannelModel;
    lineCount: number;
};

function formatHost(url: string) {
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}

export default function PluginsPage() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const installedPlugins = usePluginStore((state) => state.plugins);
    const channels = useConfigStore((state) => state.config.channels);

    const [category, setCategory] = useState<PluginCategory>("all");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [keyword, setKeyword] = useState("");
    const [official, setOfficial] = useState<OfficialPluginEntry[]>([]);
    const [loadingOfficial, setLoadingOfficial] = useState(false);
    const [officialError, setOfficialError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [installOpen, setInstallOpen] = useState(false);
    const [activePreset, setActivePreset] = useState<ChannelProviderPreset | null>(null);

    const loadOfficial = useCallback(async () => {
        setLoadingOfficial(true);
        setOfficialError(null);
        try {
            setOfficial(await fetchOfficialPlugins());
        } catch (error) {
            setOfficialError(error instanceof Error ? error.message : String(error));
        } finally {
            setLoadingOfficial(false);
        }
    }, []);

    useEffect(() => {
        void loadOfficial();
    }, [loadOfficial]);

    const canvasPluginItems = useMemo<UnifiedCanvasPlugin[]>(() => {
        const recordById = new Map(installedPlugins.map((item) => [item.id, item]));
        const seen = new Set<string>();
        const list: UnifiedCanvasPlugin[] = [];

        for (const entry of official) {
            seen.add(entry.id);
            const record = recordById.get(entry.id);
            list.push({
                id: entry.id,
                name: entry.name,
                version: record?.version || entry.version,
                remoteVersion: entry.version,
                description: entry.description || record?.description,
                icon: entry.icon,
                source: "official",
                record,
                officialEntry: entry,
                upgradable: Boolean(record && hasUpgrade(record.version, entry.version)),
            });
        }

        for (const record of installedPlugins) {
            if (seen.has(record.id)) continue;
            list.push({
                id: record.id,
                name: record.name,
                version: record.version,
                description: record.description || record.url,
                source: record.local ? "local" : record.official ? "official" : "third-party",
                record,
                upgradable: false,
            });
        }
        return list;
    }, [installedPlugins, official]);

    const presetItems = useMemo(
        () =>
            CHANNEL_PROVIDER_PRESETS.map((preset) => {
                const matched = findMatchingPresetChannel(channels, preset);
                const connected = Boolean(matched?.apiKey?.trim());
                return { preset, matched, connected };
            }),
        [channels],
    );

    const scriptItems = useMemo<CustomScriptEntry[]>(() => {
        const entries: CustomScriptEntry[] = [];
        for (const channel of channels) {
            for (const model of channel.models) {
                if (!model.script?.trim()) continue;
                entries.push({
                    id: `${channel.id}::${model.name}`,
                    channel,
                    model,
                    lineCount: model.script.trim().split(/\r?\n/).length,
                });
            }
        }
        return entries;
    }, [channels]);

    const needle = keyword.trim().toLowerCase();
    const matchesKeyword = (...parts: Array<string | undefined>) =>
        !needle || parts.some((part) => part?.toLowerCase().includes(needle));

    const filteredCanvasPlugins = useMemo(
        () =>
            canvasPluginItems.filter((item) => {
                if (!matchesKeyword(item.name, item.description, item.id)) return false;
                const active = Boolean(item.record?.enabled);
                if (statusFilter === "active" && !active) return false;
                if (statusFilter === "inactive" && active) return false;
                return true;
            }),
        [canvasPluginItems, needle, statusFilter],
    );

    const filteredPresets = useMemo(
        () =>
            presetItems.filter(({ preset, connected }) => {
                if (!matchesKeyword(preset.name, preset.baseUrl, preset.apiFormat)) return false;
                if (statusFilter === "active" && !connected) return false;
                if (statusFilter === "inactive" && connected) return false;
                return true;
            }),
        [needle, presetItems, statusFilter],
    );

    const filteredScripts = useMemo(
        () =>
            scriptItems.filter((item) => {
                if (!matchesKeyword(item.model.label, item.model.name, item.channel.name, item.model.capability)) return false;
                const active = Boolean(item.channel.apiKey?.trim());
                if (statusFilter === "active" && !active) return false;
                if (statusFilter === "inactive" && active) return false;
                return true;
            }),
        [needle, scriptItems, statusFilter],
    );

    const runPluginAction = async (id: string, action: () => Promise<void>, successText: string) => {
        setBusyId(id);
        try {
            await action();
            message.success(successText);
        } catch (error) {
            message.error(error instanceof Error ? error.message : String(error));
        } finally {
            setBusyId(null);
        }
    };

    const exportChannelPackage = (channel: ModelChannel) => {
        const payload = {
            name: channel.name,
            baseUrl: channel.baseUrl,
            apiFormat: channel.apiFormat,
            models: channel.models,
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${channel.name.replace(/[^\w\u4e00-\u9fa5-]+/g, "-") || "channel"}-preset.json`;
        anchor.click();
        URL.revokeObjectURL(url);
        message.success(t("pluginsCenter.exportedPackage", { name: channel.name }));
    };

    const totalCount = canvasPluginItems.length + presetItems.length + scriptItems.length;
    const categoryTabs: Array<{ key: PluginCategory; label: string; count: number }> = [
        { key: "all", label: t("pluginsCenter.tabs.all"), count: totalCount },
        { key: "canvas", label: t("pluginsCenter.tabs.canvas"), count: canvasPluginItems.length },
        { key: "presets", label: t("pluginsCenter.tabs.presets"), count: presetItems.length },
        { key: "scripts", label: t("pluginsCenter.tabs.scripts"), count: scriptItems.length },
    ];

    const showCanvas = category === "all" || category === "canvas";
    const showPresets = category === "all" || category === "presets";
    const showScripts = category === "all" || category === "scripts";
    const hasAnyVisible =
        (showCanvas && filteredCanvasPlugins.length > 0) ||
        (showPresets && filteredPresets.length > 0) ||
        (showScripts && filteredScripts.length > 0);

    return (
        <PageShell wide>
            <main className="min-h-0 flex-1 overflow-y-auto">
                <div className="pb-8">
                    <PageHeader
                        title={t("pluginsCenter.title")}
                        description={t("pluginsCenter.description")}
                        actions={
                            <>
                                <Button type="primary" icon={<Plus className="size-4" />} onClick={() => setInstallOpen(true)}>
                                    {t("pluginsCenter.installButton")}
                                </Button>
                                <Button icon={<RefreshCw className={cn("size-4", loadingOfficial && "animate-spin")} />} loading={loadingOfficial} onClick={() => void loadOfficial()}>
                                    {t("pluginsCenter.refresh")}
                                </Button>
                            </>
                        }
                    />

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                        {categoryTabs.map((tab) => {
                            const active = category === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    type="button"
                                    onClick={() => setCategory(tab.key)}
                                    className={cn(
                                        "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
                                        active
                                            ? "border-foreground/20 bg-[color-mix(in_srgb,var(--foreground)_12%,var(--surface-card))] text-foreground"
                                            : "border-transparent bg-transparent text-muted-foreground hover:bg-[var(--surface-card)] hover:text-foreground",
                                    )}
                                >
                                    <span>{tab.label}</span>
                                    <span className="text-muted-foreground">{tab.count}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Input
                            allowClear
                            className="!w-64"
                            prefix={<Search className="size-4 text-muted-foreground" />}
                            placeholder={t("pluginsCenter.searchPlaceholder")}
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                        />
                        <Select<StatusFilter>
                            className="w-36"
                            value={statusFilter}
                            onChange={setStatusFilter}
                            options={[
                                { value: "all", label: t("pluginsCenter.statusFilter.all") },
                                { value: "active", label: t("pluginsCenter.statusFilter.active") },
                                { value: "inactive", label: t("pluginsCenter.statusFilter.inactive") },
                            ]}
                        />
                    </div>

                    {officialError && showCanvas ? (
                        <div className="mt-4 rounded-xl border border-border/70 bg-[var(--surface-card)] px-3.5 py-2.5 text-xs text-muted-foreground">
                            {t("canvas.plugins.loadFailed", { error: officialError })}
                        </div>
                    ) : null}

                    <div className="mt-5 space-y-7">
                        {showPresets && filteredPresets.length > 0 ? (
                            <section>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <span className="grid size-8 place-items-center rounded-lg bg-[var(--surface-card)] text-muted-foreground">
                                            <Globe aria-hidden className="size-4" />
                                        </span>
                                        <div>
                                            <h2 className="text-sm font-semibold text-foreground">{t("pluginsCenter.sections.presetsTitle")}</h2>
                                            <p className="typ-caption text-muted-foreground">{t("pluginsCenter.sections.presetsDesc")}</p>
                                        </div>
                                    </div>
                                    <span className="typ-caption text-muted-foreground">{filteredPresets.length}</span>
                                </div>
                                <div className="grid grid-cols-1 gap-4 @min-[560px]/workspace:grid-cols-2 @min-[920px]/workspace:grid-cols-3 @min-[1280px]/workspace:grid-cols-4">
                                    {filteredPresets.map(({ preset, matched, connected }) => (
                                        <article
                                            key={preset.id}
                                            className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 transition-colors hover:border-border"
                                        >
                                            <div>
                                                <div className="flex items-start gap-3">
                                                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                                                        <Globe aria-hidden className="size-4" />
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <h3 className="truncate text-sm font-semibold text-foreground">{preset.name}</h3>
                                                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                            <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                                                {t("pluginsCenter.badges.systemPreset")}
                                                            </span>
                                                            <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs uppercase text-muted-foreground">
                                                                {preset.apiFormat}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <p className="typ-caption mt-3 truncate text-muted-foreground" title={preset.baseUrl}>
                                                    {formatHost(preset.baseUrl)}
                                                    {matched ? ` · ${t("pluginsCenter.modelCount", { count: matched.models.length })}` : ""}
                                                </p>
                                            </div>
                                            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                                                <span className={cn("inline-flex items-center gap-1.5 text-xs", connected ? "text-green-500" : "text-muted-foreground")}>
                                                    <span className={cn("size-1.5 rounded-full", connected ? "bg-green-500" : "bg-muted-foreground/50")} />
                                                    {t(connected ? "pluginsCenter.status.connected" : "pluginsCenter.status.unconfigured")}
                                                </span>
                                                <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => setActivePreset(preset)}>
                                                    {t(connected ? "pluginsCenter.actions.configure" : "pluginsCenter.actions.quickConnect")}
                                                </Button>
                                            </div>
                                        </article>
                                    ))}
                                </div>
                            </section>
                        ) : null}

                        {showCanvas && filteredCanvasPlugins.length > 0 ? (
                            <section>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <span className="grid size-8 place-items-center rounded-lg bg-[var(--surface-card)] text-muted-foreground">
                                            <Puzzle aria-hidden className="size-4" />
                                        </span>
                                        <div>
                                            <h2 className="text-sm font-semibold text-foreground">{t("pluginsCenter.sections.canvasTitle")}</h2>
                                            <p className="typ-caption text-muted-foreground">{t("pluginsCenter.sections.canvasDesc")}</p>
                                        </div>
                                    </div>
                                    <span className="typ-caption text-muted-foreground">{filteredCanvasPlugins.length}</span>
                                </div>
                                <div className="grid grid-cols-1 gap-4 @min-[560px]/workspace:grid-cols-2 @min-[920px]/workspace:grid-cols-3 @min-[1280px]/workspace:grid-cols-4">
                                    {filteredCanvasPlugins.map((item) => {
                                        const isBusy = busyId === item.id;
                                        const isEnabled = Boolean(item.record?.enabled);
                                        return (
                                            <article
                                                key={item.id}
                                                className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 transition-colors hover:border-border"
                                            >
                                                <div>
                                                    <div className="flex items-start gap-3">
                                                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-base text-foreground">
                                                            {item.icon || <Puzzle aria-hidden className="size-4" />}
                                                        </span>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <h3 className="truncate text-sm font-semibold text-foreground">{item.name}</h3>
                                                                <span className="shrink-0 text-xs text-muted-foreground">
                                                                    v{item.upgradable && item.remoteVersion ? `${item.version}→${item.remoteVersion}` : item.version}
                                                                </span>
                                                            </div>
                                                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                                <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                                                    {t(`pluginsCenter.badges.${item.source}`)}
                                                                </span>
                                                                <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                                                    {t("pluginsCenter.badges.canvasNode")}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {item.description ? (
                                                        <p className="typ-caption mt-3 line-clamp-2 text-muted-foreground">{item.description}</p>
                                                    ) : null}
                                                </div>

                                                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                                                    <span className={cn("inline-flex items-center gap-1.5 text-xs", isEnabled ? "text-green-500" : "text-muted-foreground")}>
                                                        <span className={cn("size-1.5 rounded-full", isEnabled ? "bg-green-500" : "bg-muted-foreground/50")} />
                                                        {t(
                                                            item.record
                                                                ? isEnabled
                                                                    ? "pluginsCenter.status.enabled"
                                                                    : "pluginsCenter.status.disabled"
                                                                : "pluginsCenter.status.notInstalled",
                                                        )}
                                                    </span>
                                                    <div className="flex items-center gap-1.5">
                                                        {item.record ? (
                                                            <>
                                                                <Switch
                                                                    size="small"
                                                                    checked={item.record.enabled}
                                                                    loading={isBusy}
                                                                    onChange={(checked) =>
                                                                        void runPluginAction(
                                                                            item.id,
                                                                            () => setPluginEnabled(item.record!, checked),
                                                                            t(checked ? "canvas.plugins.enabled" : "canvas.plugins.disabled"),
                                                                        )
                                                                    }
                                                                />
                                                                {!item.record.local ? (
                                                                    <>
                                                                        <Button
                                                                            size="small"
                                                                            type={item.upgradable ? "primary" : "text"}
                                                                            icon={<RefreshCw className="size-3.5" />}
                                                                            loading={isBusy}
                                                                            title={t(item.upgradable ? "canvas.plugins.upgradeAvailable" : "canvas.plugins.updateFromSource")}
                                                                            onClick={() =>
                                                                                void runPluginAction(
                                                                                    item.id,
                                                                                    async () => void (await updatePlugin(item.record!)),
                                                                                    t("canvas.plugins.updated"),
                                                                                )
                                                                            }
                                                                        />
                                                                        <Popconfirm
                                                                            title={t("canvas.plugins.uninstallTitle")}
                                                                            okText={t("canvas.plugins.uninstall")}
                                                                            cancelText={t("common.cancel")}
                                                                            onConfirm={() => uninstallPlugin(item.record!.id)}
                                                                        >
                                                                            <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} title={t("canvas.plugins.uninstall")} />
                                                                        </Popconfirm>
                                                                    </>
                                                                ) : null}
                                                            </>
                                                        ) : item.officialEntry ? (
                                                            <Button
                                                                size="small"
                                                                type="primary"
                                                                icon={<Download className="size-3.5" />}
                                                                loading={isBusy}
                                                                onClick={() =>
                                                                    void runPluginAction(
                                                                        item.id,
                                                                        async () => void (await installPluginFromUrl(item.officialEntry!.url, { official: true })),
                                                                        t("canvas.plugins.installed", { name: item.name }),
                                                                    )
                                                                }
                                                            >
                                                                {t("canvas.plugins.install")}
                                                            </Button>
                                                        ) : null}
                                                    </div>
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            </section>
                        ) : null}

                        {showScripts ? (
                            <section>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <span className="grid size-8 place-items-center rounded-lg bg-[var(--surface-card)] text-muted-foreground">
                                            <Code2 aria-hidden className="size-4" />
                                        </span>
                                        <div>
                                            <h2 className="text-sm font-semibold text-foreground">{t("pluginsCenter.sections.scriptsTitle")}</h2>
                                            <p className="typ-caption text-muted-foreground">{t("pluginsCenter.sections.scriptsDesc")}</p>
                                        </div>
                                    </div>
                                    <span className="typ-caption text-muted-foreground">{filteredScripts.length}</span>
                                </div>
                                {filteredScripts.length > 0 ? (
                                    <div className="grid grid-cols-1 gap-4 @min-[560px]/workspace:grid-cols-2 @min-[920px]/workspace:grid-cols-3 @min-[1280px]/workspace:grid-cols-4">
                                        {filteredScripts.map((item) => {
                                            const connected = Boolean(item.channel.apiKey?.trim());
                                            return (
                                                <article
                                                    key={item.id}
                                                    className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 transition-colors hover:border-border"
                                                >
                                                    <div>
                                                        <div className="flex items-start gap-3">
                                                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                                                                <Code2 aria-hidden className="size-4" />
                                                            </span>
                                                            <div className="min-w-0 flex-1">
                                                                <h3 className="truncate text-sm font-semibold text-foreground">{item.model.label || item.model.name}</h3>
                                                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                                                    <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                                                        {item.channel.name}
                                                                    </span>
                                                                    <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                                                        {t(`tasks.kind.${item.model.capability}`)}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <p className="typ-caption mt-3 text-muted-foreground">
                                                            {t("pluginsCenter.scriptLines", { count: item.lineCount })}
                                                        </p>
                                                    </div>
                                                    <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                                                        <span className={cn("inline-flex items-center gap-1.5 text-xs", connected ? "text-green-500" : "text-muted-foreground")}>
                                                            <span className={cn("size-1.5 rounded-full", connected ? "bg-green-500" : "bg-muted-foreground/50")} />
                                                            {t(connected ? "pluginsCenter.status.connected" : "pluginsCenter.status.unconfigured")}
                                                        </span>
                                                        <div className="flex items-center gap-1.5">
                                                            <Button
                                                                size="small"
                                                                type="text"
                                                                icon={<Share2 className="size-3.5" />}
                                                                title={t("pluginsCenter.actions.exportPackage")}
                                                                onClick={() => exportChannelPackage(item.channel)}
                                                            />
                                                            <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => navigate("/config?tab=channels")}>
                                                                {t("pluginsCenter.actions.configure")}
                                                            </Button>
                                                        </div>
                                                    </div>
                                                </article>
                                            );
                                        })}
                                    </div>
                                ) : category === "scripts" ? (
                                    <EmptyState
                                        icon={Code2}
                                        title={t("pluginsCenter.emptyScriptsTitle")}
                                        description={t("pluginsCenter.emptyScriptsDesc")}
                                        action={
                                            <div className="flex flex-wrap justify-center gap-2">
                                                <Button type="primary" onClick={() => navigate("/config?tab=channels")}>
                                                    {t("pluginsCenter.actions.openModelConfig")}
                                                </Button>
                                                <Button onClick={() => setInstallOpen(true)}>
                                                    {t("pluginsCenter.installModal.tabChannelJson")}
                                                </Button>
                                            </div>
                                        }
                                    />
                                ) : null}
                            </section>
                        ) : null}

                        {!hasAnyVisible && category !== "scripts" ? (
                            <EmptyState
                                icon={Puzzle}
                                title={t("pluginsCenter.emptyResults")}
                                action={
                                    <Button
                                        onClick={() => {
                                            setKeyword("");
                                            setStatusFilter("all");
                                            setCategory("all");
                                        }}
                                    >
                                        {t("assets.clearFilters")}
                                    </Button>
                                }
                            />
                        ) : null}
                    </div>
                </div>

                <PluginInstallModal open={installOpen} onClose={() => setInstallOpen(false)} />
                <ProviderPresetModal preset={activePreset} onClose={() => setActivePreset(null)} />
            </main>
        </PageShell>
    );
}
