import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { App, Button, Input, Popconfirm, Select, Switch } from "antd";
import {
    AudioLines,
    BadgeCheck,
    Code2,
    Download,
    Film,
    Image as ImageIcon,
    MessageSquare,
    Plus,
    Puzzle,
    RefreshCw,
    Search,
    Settings2,
    Share2,
    Terminal,
    Trash2,
    type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProtocolCapability, ProtocolPluginManifest } from "@/domain/provider/protocol-manifest";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader, PageShell } from "@/components/layout/page-header";
import { installPluginFromUrl, setPluginEnabled, uninstallPlugin, updatePlugin } from "@/lib/canvas/plugin-loader";
import { renderPluginIcon } from "@/lib/canvas/plugin-icon";
import { fetchOfficialPlugins, hasUpgrade, type OfficialPluginEntry } from "@/lib/canvas/plugin-registry";
import { cn } from "@/lib/utils";
import { usePluginStore, type InstalledPlugin } from "@/stores/canvas/use-plugin-store";
import { useConfigStore, type ChannelModel, type ModelChannel } from "@/stores/use-config-store";
import {
    selectAllProtocolPlugins,
    syncRemoteProtocolRegistry,
    useProtocolPluginStore,
    type ProtocolPluginRecord,
} from "@/stores/use-protocol-plugin-store";
import { PluginInstallModal } from "@/pages/plugins/plugin-install-modal";
import { findMatchingProtocolChannel, ProtocolConfigModal } from "@/pages/plugins/protocol-config-modal";
import { ProtocolDryRunModal } from "@/pages/plugins/protocol-dry-run-modal";

type PluginCategory = "all" | "official" | ProtocolCapability | "canvas" | "scripts";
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

const CAPABILITY_META: Array<{ key: ProtocolCapability; icon: LucideIcon }> = [
    { key: "text", icon: MessageSquare },
    { key: "image", icon: ImageIcon },
    { key: "video", icon: Film },
    { key: "audio", icon: AudioLines },
];

function downloadJsonFile(filename: string, payload: unknown) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
}

export default function PluginsPage() {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const navigate = useNavigate();
    const installedCanvasPlugins = usePluginStore((state) => state.plugins);
    const channels = useConfigStore((state) => state.config.channels);
    const disabledIds = useProtocolPluginStore((state) => state.disabledIds);
    const customProtocols = useProtocolPluginStore((state) => state.customProtocols);
    const remoteProtocols = useProtocolPluginStore((state) => state.remoteProtocols);
    const remoteRegistryUrl = useProtocolPluginStore((state) => state.remoteRegistryUrl);
    const setProtocolEnabled = useProtocolPluginStore((state) => state.setProtocolEnabled);
    const removeCustomProtocol = useProtocolPluginStore((state) => state.removeCustomProtocol);

    const [category, setCategory] = useState<PluginCategory>("all");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [keyword, setKeyword] = useState("");
    const [official, setOfficial] = useState<OfficialPluginEntry[]>([]);
    const [refreshing, setRefreshing] = useState(false);
    const [officialError, setOfficialError] = useState<string | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [installOpen, setInstallOpen] = useState(false);
    const [activeProtocol, setActiveProtocol] = useState<ProtocolPluginManifest | null>(null);
    const [dryRunProtocol, setDryRunProtocol] = useState<ProtocolPluginManifest | null>(null);

    const protocolRecords = useMemo(
        () => selectAllProtocolPlugins({ disabledIds, customProtocols, remoteProtocols }),
        [customProtocols, disabledIds, remoteProtocols],
    );

    const refreshAll = useCallback(async () => {
        setRefreshing(true);
        setOfficialError(null);
        try {
            const [entries] = await Promise.all([
                fetchOfficialPlugins().catch((err) => {
                    setOfficialError(err instanceof Error ? err.message : String(err));
                    return null;
                }),
                remoteRegistryUrl ? syncRemoteProtocolRegistry(remoteRegistryUrl).catch(() => null) : Promise.resolve(null),
            ]);
            if (entries) setOfficial(entries);
        } finally {
            setRefreshing(false);
        }
    }, [remoteRegistryUrl]);

    useEffect(() => {
        void refreshAll();
    }, [refreshAll]);

    const canvasPluginItems = useMemo<UnifiedCanvasPlugin[]>(() => {
        const recordById = new Map(installedCanvasPlugins.map((item) => [item.id, item]));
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
        for (const record of installedCanvasPlugins) {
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
    }, [installedCanvasPlugins, official]);

    const scriptItems = useMemo<CustomScriptEntry[]>(() => {
        const entries: CustomScriptEntry[] = [];
        for (const channel of channels) {
            for (const model of channel.models) {
                if (!model.script?.trim()) continue;
                entries.push({ id: `${channel.id}::${model.name}`, channel, model, lineCount: model.script.trim().split(/\r?\n/).length });
            }
        }
        return entries;
    }, [channels]);

    const needle = keyword.trim().toLowerCase();
    const matchesKeyword = (...parts: Array<string | undefined>) => !needle || parts.some((part) => part?.toLowerCase().includes(needle));

    const filterProtocols = (cap: ProtocolCapability) =>
        protocolRecords.filter((item) => {
            if (!item.manifest.capabilities.includes(cap)) return false;
            if (category === "official" && item.source !== "builtin") return false;
            if (!matchesKeyword(item.manifest.name, item.manifest.description, item.manifest.id, item.manifest.defaultBaseUrl)) return false;
            if (statusFilter === "active" && !item.enabled) return false;
            if (statusFilter === "inactive" && item.enabled) return false;
            return true;
        });

    const filteredCanvasPlugins = useMemo(
        () =>
            canvasPluginItems.filter((item) => {
                if (category === "official" && item.source !== "official") return false;
                if (!matchesKeyword(item.name, item.description, item.id)) return false;
                const active = Boolean(item.record?.enabled);
                if (statusFilter === "active" && !active) return false;
                if (statusFilter === "inactive" && active) return false;
                return true;
            }),
        [canvasPluginItems, category, needle, statusFilter],
    );

    const filteredScripts = useMemo(
        () =>
            scriptItems.filter((item) => {
                if (!matchesKeyword(item.model.label, item.model.name, item.channel.name)) return false;
                const active = Boolean(item.channel.apiKey?.trim());
                if (statusFilter === "active" && !active) return false;
                if (statusFilter === "inactive" && active) return false;
                return true;
            }),
        [needle, scriptItems, statusFilter],
    );

    const runCanvasAction = async (id: string, action: () => Promise<void>, successText: string) => {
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

    const countByCap = (cap: ProtocolCapability) => protocolRecords.filter((item) => item.manifest.capabilities.includes(cap)).length;
    const totalCount = protocolRecords.length + canvasPluginItems.length + scriptItems.length;
    const officialCount = canvasPluginItems.filter((item) => item.source === "official").length + protocolRecords.filter((item) => item.source === "builtin").length;

    const categoryTabs: Array<{ key: PluginCategory; label: string; count: number; icon: LucideIcon }> = [
        { key: "all", label: t("pluginsCenter.tabs.all"), count: totalCount, icon: Puzzle },
        { key: "official", label: t("pluginsCenter.tabs.official"), count: officialCount, icon: BadgeCheck },
        { key: "text", label: t("pluginsCenter.tabs.text"), count: countByCap("text"), icon: MessageSquare },
        { key: "image", label: t("pluginsCenter.tabs.image"), count: countByCap("image"), icon: ImageIcon },
        { key: "video", label: t("pluginsCenter.tabs.video"), count: countByCap("video"), icon: Film },
        { key: "audio", label: t("pluginsCenter.tabs.audio"), count: countByCap("audio"), icon: AudioLines },
        { key: "canvas", label: t("pluginsCenter.tabs.canvas"), count: canvasPluginItems.length, icon: Puzzle },
        { key: "scripts", label: t("pluginsCenter.tabs.scripts"), count: scriptItems.length, icon: Code2 },
    ];

    const renderProtocolCard = (record: ProtocolPluginRecord, Icon: LucideIcon) => {
        const { manifest } = record;
        const boundChannel = findMatchingProtocolChannel(channels, manifest);
        const connected = Boolean(boundChannel?.apiKey?.trim());
        return (
            <article key={manifest.id} className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 transition-colors hover:border-border">
                <div>
                    <div className="flex items-start gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                            <Icon aria-hidden className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                                <h3 className="truncate text-sm font-semibold text-foreground">{manifest.name}</h3>
                                <span className="shrink-0 text-xs text-muted-foreground">v{manifest.version}</span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                    {t(`pluginsCenter.badges.${record.source}`)}
                                </span>
                                <span className="rounded-md bg-[var(--surface-sunken)] px-1.5 py-0.5 text-xs text-muted-foreground">
                                    {t("pluginsCenter.badges.modelChannel")}
                                </span>
                                {connected ? (
                                    <span className="rounded-md bg-green-500/15 px-1.5 py-0.5 text-xs text-green-500">
                                        {t("pluginsCenter.status.connected")}
                                    </span>
                                ) : null}
                            </div>
                        </div>
                    </div>
                    <p className="typ-caption mt-3 line-clamp-2 text-muted-foreground">{manifest.description}</p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                    <span className={cn("inline-flex items-center gap-1.5 text-xs", record.enabled ? "text-green-500" : "text-muted-foreground")}>
                        <span className={cn("size-1.5 rounded-full", record.enabled ? "bg-green-500" : "bg-muted-foreground/50")} />
                        {t(record.enabled ? "pluginsCenter.status.enabled" : "pluginsCenter.status.disabled")}
                    </span>
                    <div className="flex items-center gap-1.5">
                        <Switch size="small" checked={record.enabled} onChange={(checked) => setProtocolEnabled(manifest.id, checked)} />
                        <Button size="small" type="text" icon={<Terminal className="size-3.5" />} title={t("pluginsCenter.dryRun.button")} onClick={() => setDryRunProtocol(manifest)} />
                        <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => setActiveProtocol(manifest)}>
                            {t("pluginsCenter.actions.configure")}
                        </Button>
                        <Button
                            size="small"
                            type="text"
                            icon={<Share2 className="size-3.5" />}
                            title={t("pluginsCenter.actions.exportProtocol")}
                            onClick={() => {
                                downloadJsonFile(`${manifest.id}.protocol.json`, manifest);
                                message.success(t("pluginsCenter.exportedProtocol", { name: manifest.name }));
                            }}
                        />
                        {record.source !== "builtin" ? (
                            <Popconfirm
                                title={t("canvas.plugins.uninstallTitle")}
                                okText={t("canvas.plugins.uninstall")}
                                cancelText={t("common.cancel")}
                                onConfirm={() => removeCustomProtocol(manifest.id)}
                            >
                                <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} title={t("canvas.plugins.uninstall")} />
                            </Popconfirm>
                        ) : null}
                    </div>
                </div>
            </article>
        );
    };

    const visibleProtocolSections = CAPABILITY_META.filter(({ key }) => category === "all" || category === "official" || category === key)
        .map(({ key, icon }) => ({ key, icon, items: filterProtocols(key) }))
        .filter((sec) => sec.items.length > 0);
    const showCanvas = category === "all" || category === "official" || category === "canvas";
    const showScripts = category === "all" || category === "scripts";
    const hasAnyVisible =
        visibleProtocolSections.length > 0 ||
        (showCanvas && filteredCanvasPlugins.length > 0) ||
        (showScripts && filteredScripts.length > 0);

    return (
        <PageShell wide>
            <main className="min-h-0 flex-1">
                <div className="pb-8">
                    <PageHeader
                        title={t("pluginsCenter.title")}
                        description={t("pluginsCenter.description")}
                        actions={
                            <>
                                <Button type="primary" icon={<Plus className="size-4" />} onClick={() => setInstallOpen(true)}>
                                    {t("pluginsCenter.installButton")}
                                </Button>
                                <Button icon={<RefreshCw className={cn("size-4", refreshing && "animate-spin")} />} loading={refreshing} onClick={() => void refreshAll()}>
                                    {t("pluginsCenter.refresh")}
                                </Button>
                            </>
                        }
                    />

                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                        {categoryTabs.map((tab) => {
                            const Icon = tab.icon;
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
                                    <Icon aria-hidden className="size-3.5" />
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
                        {visibleProtocolSections.map(({ key, icon: Icon, items }) => (
                            <section key={key}>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5">
                                        <span className="grid size-8 place-items-center rounded-lg bg-[var(--surface-card)] text-muted-foreground">
                                            <Icon aria-hidden className="size-4" />
                                        </span>
                                        <div>
                                            <h2 className="text-sm font-semibold text-foreground">{t(`pluginsCenter.sections.${key}Title`)}</h2>
                                            <p className="typ-caption text-muted-foreground">{t(`pluginsCenter.sections.${key}Desc`)}</p>
                                        </div>
                                    </div>
                                    <span className="typ-caption text-muted-foreground">{items.length}</span>
                                </div>
                                <div className="grid grid-cols-1 gap-4 @min-[560px]/workspace:grid-cols-2 @min-[920px]/workspace:grid-cols-3 @min-[1280px]/workspace:grid-cols-4">
                                    {items.map((record) => renderProtocolCard(record, Icon))}
                                </div>
                            </section>
                        ))}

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
                                            <article key={item.id} className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 transition-colors hover:border-border">
                                                <div>
                                                    <div className="flex items-start gap-3">
                                                        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-base text-foreground">
                                                            {renderPluginIcon(item.id, item.name, "size-4")}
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
                                                    {item.description ? <p className="typ-caption mt-3 line-clamp-2 text-muted-foreground">{item.description}</p> : null}
                                                </div>
                                                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/50 pt-3">
                                                    <span className={cn("inline-flex items-center gap-1.5 text-xs", isEnabled ? "text-green-500" : "text-muted-foreground")}>
                                                        <span className={cn("size-1.5 rounded-full", isEnabled ? "bg-green-500" : "bg-muted-foreground/50")} />
                                                        {t(item.record ? (isEnabled ? "pluginsCenter.status.enabled" : "pluginsCenter.status.disabled") : "pluginsCenter.status.notInstalled")}
                                                    </span>
                                                    <div className="flex items-center gap-1.5">
                                                        {item.record ? (
                                                            <>
                                                                <Switch
                                                                    size="small"
                                                                    checked={item.record.enabled}
                                                                    loading={isBusy}
                                                                    onChange={(checked) => void runCanvasAction(item.id, () => setPluginEnabled(item.record!, checked), t(checked ? "canvas.plugins.enabled" : "canvas.plugins.disabled"))}
                                                                />
                                                                {!item.record.local ? (
                                                                    <>
                                                                        <Button size="small" type={item.upgradable ? "primary" : "text"} icon={<RefreshCw className="size-3.5" />} loading={isBusy} onClick={() => void runCanvasAction(item.id, async () => void (await updatePlugin(item.record!)), t("canvas.plugins.updated"))} />
                                                                        <Popconfirm title={t("canvas.plugins.uninstallTitle")} okText={t("canvas.plugins.uninstall")} cancelText={t("common.cancel")} onConfirm={() => uninstallPlugin(item.record!.id)}>
                                                                            <Button size="small" type="text" danger icon={<Trash2 className="size-3.5" />} />
                                                                        </Popconfirm>
                                                                    </>
                                                                ) : null}
                                                            </>
                                                        ) : item.officialEntry ? (
                                                            <Button size="small" type="primary" icon={<Download className="size-3.5" />} loading={isBusy} onClick={() => void runCanvasAction(item.id, async () => void (await installPluginFromUrl(item.officialEntry!.url, { official: true })), t("canvas.plugins.installed", { name: item.name }))}>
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

                        {showScripts && (filteredScripts.length > 0 || category === "scripts") ? (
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
                                        {filteredScripts.map((item) => (
                                            <article key={item.id} className="flex flex-col justify-between rounded-xl border border-border/70 bg-[var(--surface-card)] p-4">
                                                <div>
                                                    <h3 className="truncate text-sm font-semibold text-foreground">{item.model.label || item.model.name}</h3>
                                                    <p className="typ-caption mt-1 text-muted-foreground">{item.channel.name} · {t("pluginsCenter.scriptLines", { count: item.lineCount })}</p>
                                                </div>
                                                <div className="mt-4 flex justify-end border-t border-border/50 pt-3">
                                                    <Button size="small" icon={<Settings2 className="size-3.5" />} onClick={() => navigate("/config?tab=channels")}>
                                                        {t("pluginsCenter.actions.configure")}
                                                    </Button>
                                                </div>
                                            </article>
                                        ))}
                                    </div>
                                ) : (
                                    <EmptyState
                                        icon={Code2}
                                        title={t("pluginsCenter.emptyScriptsTitle")}
                                        description={t("pluginsCenter.emptyScriptsDesc")}
                                        action={<Button type="primary" onClick={() => navigate("/config?tab=channels")}>{t("pluginsCenter.actions.openModelConfig")}</Button>}
                                    />
                                )}
                            </section>
                        ) : null}

                        {!hasAnyVisible && category !== "scripts" ? (
                            <EmptyState
                                icon={Puzzle}
                                title={t("pluginsCenter.emptyResults")}
                                action={<Button onClick={() => { setKeyword(""); setStatusFilter("all"); setCategory("all"); }}>{t("assets.clearFilters")}</Button>}
                            />
                        ) : null}
                    </div>
                </div>

                <PluginInstallModal open={installOpen} onClose={() => setInstallOpen(false)} />
                <ProtocolConfigModal manifest={activeProtocol} onClose={() => setActiveProtocol(null)} />
                <ProtocolDryRunModal manifest={dryRunProtocol} onClose={() => setDryRunProtocol(null)} />
            </main>
        </PageShell>
    );
}
