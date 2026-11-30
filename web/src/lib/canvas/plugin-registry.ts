import { PLUGIN_REGISTRY_URL } from "@/constant/env";
import i18n from "@/i18n";

// An official registry item whose entry has been resolved to an absolute URL.
export type OfficialPluginEntry = {
    id: string;
    name: string;
    version: string;
    description?: string;
    icon?: string;
    url: string;
};

type RawEntry = { id?: string; name?: string; version?: string; description?: string; icon?: string; entry?: string; url?: string };
type RawManifest = { plugins?: RawEntry[] };

// Local bundled official plugins that ship their static runtime inside web/public/ and work offline immediately.
const BUNDLED_OFFICIAL_PLUGINS: OfficialPluginEntry[] = [
    {
        id: "3d-director",
        name: "3D 导演台 (3DStudio)",
        version: "1.0.0",
        description: "基于开源 3DStudio 的三维分镜与人偶摆姿导演台：全屏 WebGL 编辑、机位定格输出、直接连线下游生图/生视频",
        icon: "🎬",
        url: "/3d-director/plugin.js",
    },
];

function withCacheBust(url: string): string {
    return `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`;
}

function mergeBundledOfficialPlugins(remote: OfficialPluginEntry[]): OfficialPluginEntry[] {
    const seen = new Set(remote.map((item) => item.id));
    const merged = [...remote];
    for (const local of BUNDLED_OFFICIAL_PLUGINS) {
        if (!seen.has(local.id)) merged.push(local);
    }
    return merged;
}

// Fetch the official registry and resolve relative entries against its URL for the existing URL installation flow.
// Always bypass browser/WebView HTTP disk caches because jsDelivr serves branch refs with long max-age headers.
export async function fetchOfficialPlugins(registryUrl: string = PLUGIN_REGISTRY_URL): Promise<OfficialPluginEntry[]> {
    try {
        const response = await fetch(withCacheBust(registryUrl), {
            cache: "no-store",
            headers: { accept: "application/json" },
        });
        if (!response.ok) throw new Error(i18n.t("canvas.pluginErrors.registryFailed", { status: response.status }));
        const data = (await response.json()) as RawManifest;
        const list = Array.isArray(data?.plugins) ? data.plugins : [];
        const remote = list
            .filter((item): item is RawEntry & { id: string } => Boolean(item && item.id && (item.entry || item.url)))
            .map((item) => ({
                id: item.id,
                name: item.name || item.id,
                version: item.version || "0.0.0",
                description: item.description,
                icon: item.icon,
                url: item.url ? item.url : new URL(item.entry as string, registryUrl).toString(),
            }));
        return mergeBundledOfficialPlugins(remote);
    } catch (error) {
        if (BUNDLED_OFFICIAL_PLUGINS.length > 0) {
            return [...BUNDLED_OFFICIAL_PLUGINS];
        }
        throw error;
    }
}

// Compare semantic versions: positive means a is newer, negative means b is newer, and zero means equal.
// Compare numeric major.minor.patch components only and ignore non-numeric parts such as prerelease labels.
function compareSemver(a: string, b: string): number {
    const parse = (v: string) => v.split(".").map((part) => parseInt(part, 10) || 0);
    const [pa, pb] = [parse(a), parse(b)];
    for (let i = 0; i < 3; i++) {
        const diff = (pa[i] || 0) - (pb[i] || 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

// Return whether the remote version is newer than the installed version.
export function hasUpgrade(installedVersion: string, remoteVersion: string): boolean {
    return compareSemver(remoteVersion, installedVersion) > 0;
}
