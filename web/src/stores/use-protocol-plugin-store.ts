import { create } from "zustand";
import { persist } from "zustand/middleware";

import {
    validateProtocolManifest,
    type ProtocolPluginManifest,
} from "@/domain/provider/protocol-manifest";
import { BUILTIN_PROTOCOL_PLUGINS } from "@/lib/plugins/builtin-protocols";

export type ProtocolPluginRecord = {
    manifest: ProtocolPluginManifest;
    source: "builtin" | "custom" | "remote";
    enabled: boolean;
    overridesBuiltin: boolean;
};

type ProtocolPluginStore = {
    disabledIds: string[];
    customProtocols: ProtocolPluginManifest[];
    remoteProtocols: ProtocolPluginManifest[];
    remoteRegistryUrl: string;
    lastSyncedAt: string | null;
    setProtocolEnabled: (id: string, enabled: boolean) => void;
    upsertCustomProtocol: (manifest: ProtocolPluginManifest) => void;
    removeCustomProtocol: (id: string) => void;
    setRemoteRegistryUrl: (url: string) => void;
    applyRemoteProtocols: (manifests: ProtocolPluginManifest[]) => void;
};

export const PROTOCOL_PLUGIN_STORE_KEY = "infinite-canvas:protocol_plugins_store";

export const useProtocolPluginStore = create<ProtocolPluginStore>()(
    persist(
        (set) => ({
            disabledIds: [],
            customProtocols: [],
            remoteProtocols: [],
            remoteRegistryUrl: "",
            lastSyncedAt: null,
            setProtocolEnabled: (id, enabled) =>
                set((state) => ({
                    disabledIds: enabled
                        ? state.disabledIds.filter((item) => item !== id)
                        : state.disabledIds.includes(id)
                          ? state.disabledIds
                          : [...state.disabledIds, id],
                })),
            upsertCustomProtocol: (manifest) =>
                set((state) => ({
                    customProtocols: [
                        ...state.customProtocols.filter((item) => item.id !== manifest.id),
                        manifest,
                    ],
                    disabledIds: state.disabledIds.filter((item) => item !== manifest.id),
                })),
            removeCustomProtocol: (id) =>
                set((state) => ({
                    customProtocols: state.customProtocols.filter((item) => item.id !== id),
                    remoteProtocols: state.remoteProtocols.filter((item) => item.id !== id),
                })),
            setRemoteRegistryUrl: (url) => set({ remoteRegistryUrl: url.trim() }),
            applyRemoteProtocols: (manifests) =>
                set({
                    remoteProtocols: manifests,
                    lastSyncedAt: new Date().toISOString(),
                }),
        }),
        {
            name: PROTOCOL_PLUGIN_STORE_KEY,
        },
    ),
);

/**
 * 合并内置、远程热更新与本地自定义协议：
 * 优先级：本地自定义 > 远程热更新 > 内置系统协议。
 */
export function selectAllProtocolPlugins(
    state: Pick<ProtocolPluginStore, "disabledIds" | "customProtocols" | "remoteProtocols"> = useProtocolPluginStore.getState(),
): ProtocolPluginRecord[] {
    const builtinIds = new Set(BUILTIN_PROTOCOL_PLUGINS.map((item) => item.id));
    const merged = new Map<string, { manifest: ProtocolPluginManifest; source: "builtin" | "custom" | "remote" }>();

    for (const manifest of BUILTIN_PROTOCOL_PLUGINS) {
        merged.set(manifest.id, { manifest, source: "builtin" });
    }
    for (const manifest of state.remoteProtocols) {
        merged.set(manifest.id, { manifest, source: "remote" });
    }
    for (const manifest of state.customProtocols) {
        merged.set(manifest.id, { manifest, source: "custom" });
    }

    const disabled = new Set(state.disabledIds);
    return [...merged.values()].map(({ manifest, source }) => ({
        manifest,
        source,
        enabled: !disabled.has(manifest.id),
        overridesBuiltin: source !== "builtin" && builtinIds.has(manifest.id),
    }));
}

export function getProtocolPluginById(id?: string): ProtocolPluginRecord | undefined {
    if (!id) return undefined;
    return selectAllProtocolPlugins().find((item) => item.manifest.id === id);
}

/** 从远程 JSON 清单拉取协议包热更新（支持 `{ protocols: [...] }` 或直接数组）。 */
export async function syncRemoteProtocolRegistry(registryUrl: string): Promise<{ count: number; skipped: number }> {
    const target = registryUrl.trim();
    if (!target) return { count: 0, skipped: 0 };
    const response = await fetch(target, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()) as unknown;
    const rawList = Array.isArray(data)
        ? data
        : data && typeof data === "object" && Array.isArray((data as { protocols?: unknown[] }).protocols)
          ? (data as { protocols: unknown[] }).protocols
          : [];
    const valid: ProtocolPluginManifest[] = [];
    let skipped = 0;
    for (const item of rawList) {
        const result = validateProtocolManifest(item);
        if (result.ok) valid.push(result.manifest);
        else skipped += 1;
    }
    useProtocolPluginStore.getState().setRemoteRegistryUrl(target);
    useProtocolPluginStore.getState().applyRemoteProtocols(valid);
    return { count: valid.length, skipped };
}
