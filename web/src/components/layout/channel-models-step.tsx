import { Button, Checkbox, Input, InputNumber, Segmented, Select } from "antd";
import { Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { guessCapability, type ChannelModel, type ModelCapability, type ModelChannel } from "@/stores/use-config-store";

type CapabilityFilter = "all" | ModelCapability;

export type ChannelModelsStepProps = {
    draft: ModelChannel;
    fetchedModels: string[];
    fetching: boolean;
    onFetchModels: () => void;
    onChangeModels: (models: ChannelModel[]) => void;
    onOpenScript: (target: { name: string; capability: ModelCapability; value: string }) => void;
};

export function ChannelModelsStep({
    draft,
    fetchedModels,
    fetching,
    onFetchModels,
    onChangeModels,
    onOpenScript,
}: ChannelModelsStepProps) {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");
    const [manualName, setManualName] = useState("");
    const [capabilityFilter, setCapabilityFilter] = useState<CapabilityFilter>("all");
    const [viewMode, setViewMode] = useState<"selected" | "fetched">(fetchedModels.length ? "fetched" : "selected");
    const runningHub = draft.apiFormat === "runninghub";

    const capabilityOptions: Array<{ label: string; value: ModelCapability }> = [
        { label: t("config.channelEditor.capabilities.image"), value: "image" },
        { label: t("config.channelEditor.capabilities.video"), value: "video" },
        { label: t("config.channelEditor.capabilities.text"), value: "text" },
        { label: t("config.channelEditor.capabilities.audio"), value: "audio" },
    ];
    const filterOptions: Array<{ label: string; value: CapabilityFilter }> = [
        { label: t("common.all"), value: "all" },
        ...capabilityOptions,
    ];

    const selectedSet = useMemo(() => new Set(draft.models.map((item) => item.name)), [draft.models]);
    const keyword = search.trim().toLowerCase();

    const filteredSelected = useMemo(
        () =>
            draft.models.filter((item) => {
                if (capabilityFilter !== "all" && item.capability !== capabilityFilter) return false;
                return !keyword || item.name.toLowerCase().includes(keyword);
            }),
        [capabilityFilter, draft.models, keyword],
    );

    const filteredFetched = useMemo(
        () =>
            fetchedModels.filter((name) => {
                if (capabilityFilter !== "all" && guessCapability(name) !== capabilityFilter) return false;
                return !keyword || name.toLowerCase().includes(keyword);
            }),
        [capabilityFilter, fetchedModels, keyword],
    );

    const toggleFetchedModel = (name: string, checked: boolean) => {
        if (checked) {
            if (selectedSet.has(name)) return;
            onChangeModels([...draft.models, { name, capability: guessCapability(name) }]);
        } else {
            onChangeModels(draft.models.filter((item) => item.name !== name));
        }
    };

    const selectAllVisibleFetched = (checked: boolean) => {
        if (checked) {
            const additions = filteredFetched
                .filter((name) => !selectedSet.has(name))
                .map((name) => ({ name, capability: guessCapability(name) }));
            if (additions.length) onChangeModels([...draft.models, ...additions]);
        } else {
            const visibleSet = new Set(filteredFetched);
            onChangeModels(draft.models.filter((item) => !visibleSet.has(item.name)));
        }
    };

    const addManualModel = () => {
        const name = manualName.trim();
        if (!name || selectedSet.has(name)) {
            setManualName("");
            return;
        }
        onChangeModels([{ name, capability: guessCapability(name) }, ...draft.models]);
        setManualName("");
        setViewMode("selected");
    };

    const setCapability = (name: string, capability: ModelCapability) =>
        onChangeModels(draft.models.map((item) => (item.name === name ? { ...item, capability } : item)));

    const setPricing = (name: string, pricePatch: { amount?: number | null; currency?: string }) =>
        onChangeModels(
            draft.models.map((item) => {
                if (item.name !== name) return item;
                const amount = pricePatch.amount === undefined ? item.pricing?.perImage : pricePatch.amount ?? undefined;
                const currency = pricePatch.currency ?? item.pricing?.currency ?? "CNY";
                const valid = typeof amount === "number" && Number.isFinite(amount) && amount > 0;
                return { ...item, pricing: valid ? { perImage: amount, currency } : undefined };
            }),
        );

    const removeModel = (name: string) => onChangeModels(draft.models.filter((item) => item.name !== name));

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Segmented
                    size="small"
                    value={viewMode}
                    onChange={(value) => setViewMode(value as "selected" | "fetched")}
                    options={[
                        { label: t("config.modelSelect.existingTab", { count: draft.models.length }), value: "selected" },
                        ...(runningHub ? [] : [{ label: t("config.modelSelect.fetchedTab", { count: fetchedModels.length }), value: "fetched" }]),
                    ]}
                />
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        size="small"
                        className="w-44"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder={t("config.modelSelect.search")}
                        prefix={<Search className="size-3.5 text-muted-foreground" />}
                        allowClear
                    />
                    <Segmented size="small" value={capabilityFilter} options={filterOptions} onChange={(value) => setCapabilityFilter(value as CapabilityFilter)} />
                    {runningHub ? null : (
                        <Button size="small" icon={<RefreshCw className="size-3.5" />} loading={fetching} onClick={onFetchModels}>
                            {t("config.modelSelect.fetch")}
                        </Button>
                    )}
                </div>
            </div>

            {!runningHub ? (
                <div className="flex items-center gap-2">
                    <Input
                        size="small"
                        className="flex-1"
                        value={manualName}
                        placeholder={t("config.channelEditor.quickAddPlaceholder")}
                        onChange={(event) => setManualName(event.target.value)}
                        onPressEnter={addManualModel}
                    />
                    <Button size="small" icon={<Plus className="size-3.5" />} disabled={!manualName.trim()} onClick={addManualModel}>
                        {t("config.modelSelect.add")}
                    </Button>
                </div>
            ) : null}

            {viewMode === "fetched" ? (
                <div className="rounded-[var(--r-lg)] border border-border bg-[var(--surface-sunken)] p-3">
                    <div className="mb-2.5 flex items-center justify-between text-xs text-muted-foreground">
                        <span>
                            {t("config.modelSelect.visibleSelected", {
                                selected: filteredFetched.filter((name) => selectedSet.has(name)).length,
                                total: filteredFetched.length,
                            })}
                        </span>
                        <div className="flex gap-2">
                            <Button size="small" type="text" disabled={!filteredFetched.length} onClick={() => selectAllVisibleFetched(true)}>
                                {t("config.modelSelect.selectVisible")}
                            </Button>
                            <Button size="small" type="text" disabled={!filteredFetched.some((name) => selectedSet.has(name))} onClick={() => selectAllVisibleFetched(false)}>
                                {t("config.modelSelect.clearVisible")}
                            </Button>
                        </div>
                    </div>
                    {filteredFetched.length ? (
                        <div className="grid max-h-[300px] grid-cols-1 gap-x-5 gap-y-2 overflow-y-auto pr-1 sm:grid-cols-2">
                            {filteredFetched.map((name) => {
                                const inferred = guessCapability(name);
                                return (
                                    <Checkbox key={name} checked={selectedSet.has(name)} onChange={(event) => toggleFetchedModel(name, event.target.checked)}>
                                        <span className="inline-flex max-w-full items-center gap-1.5">
                                            <span className="truncate text-sm" title={name}>
                                                {name}
                                            </span>
                                            <span className="shrink-0 rounded bg-[var(--surface-card)] px-1.5 py-0.5 text-[length:var(--fs-label)] text-muted-foreground">
                                                {t(`config.channelEditor.capabilities.${inferred}`)}
                                            </span>
                                        </span>
                                    </Checkbox>
                                );
                            })}
                        </div>
                    ) : (
                        <div className="py-10 text-center text-sm text-muted-foreground">{t("config.modelSelect.fetchedEmpty")}</div>
                    )}
                </div>
            ) : (
                <div className="max-h-[340px] space-y-1.5 overflow-y-auto rounded-[var(--r-lg)] border border-border bg-[var(--surface-sunken)] p-2">
                    {filteredSelected.length ? (
                        filteredSelected.map((model) => (
                            <div key={model.name} className="flex flex-wrap items-center gap-2.5 rounded-lg px-2.5 py-2 transition hover:bg-[var(--surface-card-hover)]">
                                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground" title={model.name}>
                                    {model.name}
                                </span>
                                <div className="flex shrink-0 flex-wrap items-center gap-2">
                                    <Segmented disabled={runningHub} size="small" value={model.capability} options={capabilityOptions} onChange={(value) => setCapability(model.name, value as ModelCapability)} />
                                    {model.capability === "image" || model.capability === "video" ? (
                                        <div className="flex items-center gap-1">
                                            <InputNumber
                                                size="small"
                                                className="w-20"
                                                min={0}
                                                step={0.01}
                                                placeholder={t("config.channelEditor.price")}
                                                title={t("config.channelEditor.priceHint")}
                                                value={model.pricing?.perImage}
                                                onChange={(value) => setPricing(model.name, { amount: typeof value === "number" ? value : null })}
                                            />
                                            <Select
                                                size="small"
                                                className="w-[4.25rem]"
                                                value={model.pricing?.currency ?? "CNY"}
                                                options={[{ value: "CNY" }, { value: "USD" }]}
                                                onChange={(currency) => setPricing(model.name, { currency })}
                                            />
                                        </div>
                                    ) : null}
                                    {runningHub ? null : (
                                        <Button size="small" type={model.script ? "primary" : "default"} ghost={Boolean(model.script)} onClick={() => onOpenScript({ name: model.name, capability: model.capability, value: model.script || "" })}>
                                            {t(model.script ? "config.channelEditor.scriptReady" : "config.channelEditor.script")}
                                        </Button>
                                    )}
                                    {runningHub ? null : <Button size="small" danger type="text" icon={<Trash2 className="size-3.5" />} onClick={() => removeModel(model.name)} />}
                                </div>
                            </div>
                        ))
                    ) : (
                        <div className="px-2 py-10 text-center text-sm text-muted-foreground">
                            {draft.models.length ? t("config.channelEditor.noMatchingModels") : t("config.channelEditor.empty")}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
