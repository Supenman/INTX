import type { ProtocolCapability, ProtocolResponseSpec } from "./protocol-manifest";

export const OMIT = Symbol("INTX_PROTOCOL_OMIT");

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isEmptyValue(value: unknown): boolean {
    if (value === undefined || value === null || value === OMIT) return true;
    if (typeof value === "string") return value.trim().length === 0;
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

/**
 * 按路径取值，支持点号、数组下标与 `*` 通配展开：
 * - `"data.0.url"` / `"data[0].url"`
 * - `"data.*.url"` -> 返回匹配值数组
 */
export function getByPath(data: unknown, path: string): unknown {
    if (!path) return data;
    const segments = path
        .replace(/\[(\d+|\*)\]/g, ".$1")
        .split(".")
        .filter(Boolean);

    const step = (current: unknown, index: number): unknown => {
        if (current === undefined || current === null) return undefined;
        if (index >= segments.length) return current;
        const seg = segments[index];
        if (seg === "*") {
            if (!Array.isArray(current)) return undefined;
            const results: unknown[] = [];
            for (const item of current) {
                const sub = step(item, index + 1);
                if (sub !== undefined && sub !== null) {
                    if (Array.isArray(sub)) results.push(...sub);
                    else results.push(sub);
                }
            }
            return results;
        }
        if (Array.isArray(current)) {
            if (seg === "length") return step(current.length, index + 1);
            const idx = Number(seg);
            if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) return undefined;
            return step(current[idx], index + 1);
        }
        if (typeof current === "string" && seg === "length") {
            return step(current.length, index + 1);
        }
        if (typeof current === "object") {
            return step((current as Record<string, unknown>)[seg], index + 1);
        }
        return undefined;
    };

    return step(data, 0);
}

export function firstByPaths(data: unknown, paths?: string | string[]): unknown {
    if (!paths) return undefined;
    const list = Array.isArray(paths) ? paths : [paths];
    for (const path of list) {
        const value = getByPath(data, path);
        if (!isEmptyValue(value)) return value;
    }
    return undefined;
}

export function renderStringTemplate(template: string, context: Record<string, unknown>, encodeVars = false): string {
    return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawPath: string) => {
        const value = getByPath(context, rawPath.trim());
        if (value === undefined || value === null || value === OMIT) return "";
        const text = String(value);
        return encodeVars ? encodeURIComponent(text) : text;
    });
}

/**
 * 纯函数声明式模板求值引擎：
 * 支持 `$ref` / `$coalesce` / `$omitEmpty` / `$if` / `$eq` / `$ne` / `$gt` /
 * `$map` / `$filter` / `$concat` / `$number` / `$string` / `$boolean` / `$stripDataUrl`
 * 以及字符串内 `{{path}}` 插值。
 */
export function evaluateTemplate(node: unknown, context: Record<string, unknown>): unknown {
    if (node === null || node === undefined || typeof node === "number" || typeof node === "boolean") {
        return node;
    }
    if (typeof node === "string") {
        return node.includes("{{") ? renderStringTemplate(node, context, false) : node;
    }
    if (Array.isArray(node)) {
        const out: unknown[] = [];
        for (const item of node) {
            const evaluated = evaluateTemplate(item, context);
            if (evaluated !== OMIT) out.push(evaluated);
        }
        return out;
    }
    if (!isRecord(node)) return node;

    const keys = Object.keys(node);
    if (keys.length === 1 && keys[0].startsWith("$")) {
        const op = keys[0];
        const arg = node[op];

        switch (op) {
            case "$ref":
                return typeof arg === "string" ? getByPath(context, arg) : undefined;
            case "$coalesce": {
                if (!Array.isArray(arg)) return undefined;
                for (const candidate of arg) {
                    const value = evaluateTemplate(candidate, context);
                    if (!isEmptyValue(value)) return value;
                }
                return undefined;
            }
            case "$omitEmpty": {
                const value = evaluateTemplate(arg, context);
                return isEmptyValue(value) ? OMIT : value;
            }
            case "$if": {
                if (!isRecord(arg)) return undefined;
                const test = evaluateTemplate(arg.test, context);
                const truthy = !isEmptyValue(test) && test !== false && test !== 0;
                if (truthy) return evaluateTemplate(arg.then, context);
                return "else" in arg ? evaluateTemplate(arg.else, context) : OMIT;
            }
            case "$eq": {
                if (!Array.isArray(arg) || arg.length < 2) return false;
                return evaluateTemplate(arg[0], context) === evaluateTemplate(arg[1], context);
            }
            case "$ne": {
                if (!Array.isArray(arg) || arg.length < 2) return true;
                return evaluateTemplate(arg[0], context) !== evaluateTemplate(arg[1], context);
            }
            case "$gt": {
                if (!Array.isArray(arg) || arg.length < 2) return false;
                return Number(evaluateTemplate(arg[0], context)) > Number(evaluateTemplate(arg[1], context));
            }
            case "$map": {
                if (!isRecord(arg)) return [];
                const source = evaluateTemplate(arg.from, context);
                if (!Array.isArray(source)) return [];
                const varName = typeof arg.as === "string" && arg.as ? arg.as : "item";
                const mapped: unknown[] = [];
                for (let index = 0; index < source.length; index += 1) {
                    const nextCtx = { ...context, [varName]: source[index], index };
                    const val = evaluateTemplate(arg.in, nextCtx);
                    if (val !== OMIT) mapped.push(val);
                }
                return mapped;
            }
            case "$filter": {
                if (!isRecord(arg)) return [];
                const source = evaluateTemplate(arg.from, context);
                if (!Array.isArray(source)) return [];
                const varName = typeof arg.as === "string" && arg.as ? arg.as : "item";
                return source.filter((item, index) => {
                    const nextCtx = { ...context, [varName]: item, index };
                    const cond = evaluateTemplate(arg.where, nextCtx);
                    return Boolean(cond) && cond !== OMIT;
                });
            }
            case "$concat": {
                if (!Array.isArray(arg)) return "";
                return arg
                    .map((part) => {
                        const val = evaluateTemplate(part, context);
                        return val === undefined || val === null || val === OMIT ? "" : String(val);
                    })
                    .join("");
            }
            case "$number": {
                const val = evaluateTemplate(arg, context);
                if (isEmptyValue(val)) return OMIT;
                const num = Number(val);
                return Number.isFinite(num) ? num : OMIT;
            }
            case "$string": {
                const val = evaluateTemplate(arg, context);
                if (isEmptyValue(val)) return OMIT;
                return String(val);
            }
            case "$boolean": {
                const val = evaluateTemplate(arg, context);
                if (val === undefined || val === null || val === OMIT) return OMIT;
                if (typeof val === "string") return val.toLowerCase() === "true" || val === "1";
                return Boolean(val);
            }
            case "$stripDataUrl": {
                const val = evaluateTemplate(arg, context);
                if (typeof val !== "string" || !val.trim()) return OMIT;
                const comma = val.indexOf(",");
                return val.startsWith("data:") && comma >= 0 ? val.slice(comma + 1) : val;
            }
            default:
                break;
        }
    }

    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
        const evaluated = evaluateTemplate(value, context);
        if (evaluated !== OMIT) {
            result[key] = evaluated;
        }
    }
    return result;
}

export function extractProtocolError(payload: unknown, spec: ProtocolResponseSpec): string | null {
    if (!payload || typeof payload !== "object") return null;
    const rawCode = firstByPaths(payload, spec.errorCodePath);
    const rawMsg = firstByPaths(payload, spec.errorMessagePath);

    if (rawCode !== undefined && rawCode !== null && rawCode !== "") {
        const okCodes = spec.successCodes ?? [];
        const isSuccess = okCodes.some((ok) => String(ok) === String(rawCode));
        if (!isSuccess) {
            const msg = typeof rawMsg === "string" && rawMsg.trim() ? rawMsg.trim() : `Error code ${String(rawCode)}`;
            return `${String(rawCode)}: ${msg}`;
        }
    }

    if (typeof rawMsg === "string" && rawMsg.trim() && !spec.errorCodePath) {
        return rawMsg.trim();
    }

    return null;
}

export type ExtractedProtocolResult = {
    text?: string;
    images?: string[];
    videoUrl?: string;
    audioUrl?: string;
    audioBase64?: string;
};

export function extractProtocolResult(
    payload: unknown,
    capability: ProtocolCapability,
    spec: ProtocolResponseSpec,
): ExtractedProtocolResult {
    if (capability === "text") {
        const raw = firstByPaths(payload, spec.textPath);
        if (Array.isArray(raw)) {
            const joined = raw.filter((item): item is string => typeof item === "string" && item.length > 0).join("");
            return { text: joined };
        }
        return { text: typeof raw === "string" ? raw : "" };
    }

    if (capability === "image") {
        const raw = firstByPaths(payload, spec.imagesPath);
        const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
        const images: string[] = [];
        for (const item of list) {
            if (typeof item === "string" && item.trim()) {
                images.push(item.trim());
                continue;
            }
            if (isRecord(item)) {
                const url = spec.imageUrlField ? getByPath(item, spec.imageUrlField) : item.url;
                if (typeof url === "string" && url.trim()) {
                    images.push(url.trim());
                    continue;
                }
                const b64 = spec.imageBase64Field ? getByPath(item, spec.imageBase64Field) : item.b64_json ?? item.base64;
                if (typeof b64 === "string" && b64.trim()) {
                    images.push(b64.startsWith("data:") ? b64 : `data:image/png;base64,${b64}`);
                }
            }
        }
        return { images };
    }

    if (capability === "video") {
        const raw = firstByPaths(payload, spec.videoUrlPath);
        const url = Array.isArray(raw) ? raw.find((item): item is string => typeof item === "string" && item.trim().length > 0) : raw;
        return { videoUrl: typeof url === "string" ? url.trim() : undefined };
    }

    const rawUrl = firstByPaths(payload, spec.audioUrlPath);
    const rawB64 = firstByPaths(payload, spec.audioBase64Path);
    return {
        audioUrl: typeof rawUrl === "string" ? rawUrl.trim() : undefined,
        audioBase64: typeof rawB64 === "string" ? rawB64.trim() : undefined,
    };
}
