export type AtlasCollection = "pose" | "costume" | "face";

export type Trilingual = { zh: string; en: string; ja: string };

export type PoseVariant = {
    angle: string;
    thumb: string;
    full: string;
};

export type PoseEntry = {
    id: string;
    series: string;
    category: string;
    no: string;
    names: Trilingual;
    variants: PoseVariant[];
};

export type PoseDataset = {
    angles: Array<{ key: string; names: Trilingual }>;
    series: Array<{ key: string; names: Trilingual; short?: Trilingual; poseCount: number }>;
    categories: Array<{ key: string; names: Trilingual }>;
    poses: PoseEntry[];
};

export type CostumeEntry = {
    id: string;
    cat: string;
    group: string;
    color: string;
    main: string;
    tags: string[];
    thumb: string;
    image: string;
};

export type CostumeDataset = {
    categories: Array<{ key: string; names: Trilingual; count: number }>;
    groups: Array<{ key: string; names: Trilingual; count: number }>;
    colors: Array<{ key: string; count: number }>;
    costumes: CostumeEntry[];
};

export type FaceEntry = {
    id: string;
    sec: string;
    hair: string;
    style?: string;
    w?: number;
    h?: number;
    thumb: string;
    full: string;
    thumb_remote?: string;
    full_remote?: string;
};

export type FaceDataset = {
    sections: Array<{ key: string; names: Trilingual; count: number }>;
    hairs: Array<{ key: string; names: Trilingual; count: number }>;
    images: FaceEntry[];
};

export const DEFAULT_ATLAS_BASE_URL = "https://hruiccc.github.io/RuiC-PoseAtlas";
export const ATLAS_SOURCE_STORAGE_KEY = "pose-atlas-base-url";

export function normalizeAtlasBaseUrl(raw?: string | null): string {
    const cleaned = (raw || "").trim().replace(/\/+$/, "");
    if (!cleaned || !/^https?:\/\//i.test(cleaned)) return DEFAULT_ATLAS_BASE_URL;
    return cleaned;
}

export function resolveAssetUrl(baseUrl: string, path: string): string {
    if (!path) return "";
    if (/^https?:\/\//i.test(path)) return path;
    return `${normalizeAtlasBaseUrl(baseUrl)}/${path.replace(/^\/+/, "")}`;
}

type CacheMap = {
    pose: Map<string, Promise<PoseDataset>>;
    costume: Map<string, Promise<CostumeDataset>>;
    face: Map<string, Promise<FaceDataset>>;
};

const cache: CacheMap = {
    pose: new Map(),
    costume: new Map(),
    face: new Map(),
};

async function fetchJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
}

export function loadPoseDataset(baseUrl: string): Promise<PoseDataset> {
    const base = normalizeAtlasBaseUrl(baseUrl);
    let pending = cache.pose.get(base);
    if (!pending) {
        pending = fetchJson<PoseDataset>(`${base}/data/poses.json`).catch((err) => {
            cache.pose.delete(base);
            throw err;
        });
        cache.pose.set(base, pending);
    }
    return pending;
}

export function loadCostumeDataset(baseUrl: string): Promise<CostumeDataset> {
    const base = normalizeAtlasBaseUrl(baseUrl);
    let pending = cache.costume.get(base);
    if (!pending) {
        pending = fetchJson<CostumeDataset>(`${base}/data/costumes.json`).catch((err) => {
            cache.costume.delete(base);
            throw err;
        });
        cache.costume.set(base, pending);
    }
    return pending;
}

export function loadFaceDataset(baseUrl: string): Promise<FaceDataset> {
    const base = normalizeAtlasBaseUrl(baseUrl);
    let pending = cache.face.get(base);
    if (!pending) {
        pending = fetchJson<FaceDataset>(`${base}/data/faces.json`).catch((err) => {
            cache.face.delete(base);
            throw err;
        });
        cache.face.set(base, pending);
    }
    return pending;
}

export function isLocalBaseUrl(baseUrl: string): boolean {
    return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?/i.test(baseUrl);
}
