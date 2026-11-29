import type { WorkflowValue } from "@/types/comfy-workflow";

export type WorkflowParamMap = Record<string, WorkflowValue>;

export type WorkflowPreset = {
    id: string;
    name: string;
    values: WorkflowParamMap;
    updatedAt: number;
};

const STORAGE_KEY = "intx:comfy-workflow-presets:v1";

function sanitizeValues(values: WorkflowParamMap | undefined): WorkflowParamMap {
    const clean: WorkflowParamMap = {};
    if (!values) return clean;
    for (const [key, val] of Object.entries(values)) {
        if (val !== undefined && val !== null && val !== "") {
            clean[key] = val;
        }
    }
    return clean;
}

function readAllPresets(storage?: Pick<Storage, "getItem">): Record<string, WorkflowPreset[]> {
    const target = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!target) return {};
    try {
        const raw = target.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        return parsed as Record<string, WorkflowPreset[]>;
    } catch {
        return {};
    }
}

function writeAllPresets(data: Record<string, WorkflowPreset[]>, storage?: Pick<Storage, "setItem">): void {
    const target = storage ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    if (!target) return;
    try {
        target.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
        // Ignore storage quota errors in private/restricted environments.
    }
}

export function loadWorkflowPresets(modelKey: string, storage?: Pick<Storage, "getItem">): WorkflowPreset[] {
    if (!modelKey) return [];
    const all = readAllPresets(storage);
    const list = all[modelKey];
    if (!Array.isArray(list)) return [];
    return list
        .filter((item): item is WorkflowPreset => Boolean(item && typeof item.id === "string" && typeof item.name === "string" && item.values && typeof item.values === "object"))
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function saveWorkflowPreset(
    modelKey: string,
    name: string,
    values: WorkflowParamMap,
    storage?: Pick<Storage, "getItem" | "setItem">,
): WorkflowPreset[] {
    const trimmed = name.trim();
    if (!modelKey || !trimmed) return loadWorkflowPresets(modelKey, storage);
    const all = readAllPresets(storage);
    const existing = Array.isArray(all[modelKey]) ? all[modelKey] : [];
    const now = Date.now();
    const cleanValues = sanitizeValues(values);
    const matchIndex = existing.findIndex((item) => item.name.trim().toLowerCase() === trimmed.toLowerCase());
    let nextList: WorkflowPreset[];
    if (matchIndex >= 0) {
        const updated: WorkflowPreset = { ...existing[matchIndex], name: trimmed, values: cleanValues, updatedAt: now };
        nextList = [updated, ...existing.filter((_, i) => i !== matchIndex)];
    } else {
        const created: WorkflowPreset = {
            id: `preset_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            name: trimmed,
            values: cleanValues,
            updatedAt: now,
        };
        nextList = [created, ...existing];
    }
    all[modelKey] = nextList;
    writeAllPresets(all, storage);
    return nextList;
}

export function deleteWorkflowPreset(
    modelKey: string,
    presetId: string,
    storage?: Pick<Storage, "getItem" | "setItem">,
): WorkflowPreset[] {
    if (!modelKey || !presetId) return loadWorkflowPresets(modelKey, storage);
    const all = readAllPresets(storage);
    const existing = Array.isArray(all[modelKey]) ? all[modelKey] : [];
    const nextList = existing.filter((item) => item.id !== presetId);
    if (nextList.length) all[modelKey] = nextList;
    else delete all[modelKey];
    writeAllPresets(all, storage);
    return nextList;
}

export function findMatchingWorkflowPreset(
    presets: readonly WorkflowPreset[],
    currentValues: WorkflowParamMap | undefined,
    fieldKeys: readonly string[],
): WorkflowPreset | null {
    const current = sanitizeValues(currentValues);
    for (const preset of presets) {
        const target = sanitizeValues(preset.values);
        const matches = fieldKeys.every((key) => Object.is(current[key], target[key]));
        if (matches) return preset;
    }
    return null;
}
