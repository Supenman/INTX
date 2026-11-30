import { useEffect, useMemo } from "react";
import { Alert, Select } from "antd";
import { useTranslation } from "react-i18next";

import { supportsReferenceImageModel } from "@/services/api/comfyui-upscale";
import { modelOptionLabel, selectableModelsByCapability, useConfigStore, type AiConfig } from "@/stores/use-config-store";

const REF_MODEL_STORAGE_KEY = "intx:ref-image-model:v1";

function readSavedRefModel(): string {
    try {
        return window.localStorage.getItem(REF_MODEL_STORAGE_KEY) || "";
    } catch {
        return "";
    }
}

function writeSavedRefModel(model: string) {
    try {
        if (model) window.localStorage.setItem(REF_MODEL_STORAGE_KEY, model);
    } catch {
        // Ignore storage write errors.
    }
}

export function listReferenceImageModels(config: AiConfig): string[] {
    return selectableModelsByCapability(config, "image").filter((modelValue) =>
        supportsReferenceImageModel(config, modelValue),
    );
}

/**
 * 为依赖原图参考的功能（图片预设、AI 多角度、局部编辑）解析可用的支持参考图生图模型：
 * 优先使用节点自身模型（若支持参考图），其次用户上次在同类弹窗选过的模型，
 * 再次全局默认模型，最后自动回退到首个支持参考图的模型，避免纯文生图工作流挡路。
 */
export function resolveReferenceImageModel(config: AiConfig, preferredModel?: string): string {
    const candidates = listReferenceImageModels(config);
    if (!candidates.length) return "";
    if (preferredModel && candidates.includes(preferredModel)) return preferredModel;
    const saved = readSavedRefModel();
    if (saved && candidates.includes(saved)) return saved;
    if (config.model && candidates.includes(config.model)) return config.model;
    return candidates[0] || "";
}

export function ReferenceModelSelect({
    open,
    preferredModel,
    value,
    onChange,
}: {
    open: boolean;
    preferredModel?: string;
    value: string;
    onChange: (model: string) => void;
}) {
    const { t } = useTranslation();
    const config = useConfigStore((state) => state.config);

    const options = useMemo(
        () =>
            listReferenceImageModels(config).map((modelValue) => ({
                value: modelValue,
                label: modelOptionLabel(config, modelValue),
            })),
        [config],
    );

    useEffect(() => {
        if (!open) return;
        const resolved = resolveReferenceImageModel(config, preferredModel);
        if (resolved !== value) onChange(resolved);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, preferredModel, config]);

    if (!options.length) {
        return (
            <Alert
                type="warning"
                showIcon
                title={t("canvas.superResolveDialog.noRefModelTitle")}
                description={t("canvas.superResolveDialog.noRefModelDesc")}
            />
        );
    }

    return (
        <div className="flex items-center justify-between gap-3">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {t("canvas.superResolveDialog.aiModelLabel")}
            </span>
            <Select
                className="min-w-0 flex-1"
                size="middle"
                value={value || undefined}
                options={options}
                showSearch
                optionFilterProp="label"
                onChange={(next) => {
                    writeSavedRefModel(next);
                    onChange(next);
                }}
            />
        </div>
    );
}
