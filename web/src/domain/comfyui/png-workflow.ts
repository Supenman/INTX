import type { ComfyPromptGraph, ComfyPromptNode } from "@/types/comfy-workflow";

export type ComfyWorkflowParseResult =
    | { ok: true; graph: ComfyPromptGraph; source: "api-json" | "png-prompt" }
    | { ok: false; code: "INVALID_JSON" | "UI_FORMAT_UNSUPPORTED" | "NOT_A_PNG" | "PNG_NO_PROMPT" | "EMPTY_GRAPH" };

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function isPromptNode(value: unknown): value is ComfyPromptNode {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    return typeof record.class_type === "string" && record.class_type.trim().length > 0 && Boolean(record.inputs) && typeof record.inputs === "object" && !Array.isArray(record.inputs);
}

/** 校验并规整 ComfyUI API 格式工作流（明确拦截 UI 格式）。 */
export function parseComfyWorkflowJson(raw: unknown, source: "api-json" | "png-prompt" = "api-json"): ComfyWorkflowParseResult {
    let parsed = raw;
    if (typeof raw === "string") {
        try {
            parsed = JSON.parse(raw) as unknown;
        } catch {
            return { ok: false, code: "INVALID_JSON" };
        }
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, code: "INVALID_JSON" };
    }
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.nodes) && Array.isArray(record.links)) {
        return { ok: false, code: "UI_FORMAT_UNSUPPORTED" };
    }
    // 兼容部分工具导出时多包一层 { prompt: { ... } }
    const candidate = record.prompt && typeof record.prompt === "object" && !Array.isArray(record.prompt)
        ? (record.prompt as Record<string, unknown>)
        : record;

    const graph: ComfyPromptGraph = {};
    for (const [nodeId, nodeValue] of Object.entries(candidate)) {
        if (!isPromptNode(nodeValue)) continue;
        graph[nodeId] = {
            class_type: nodeValue.class_type.trim(),
            inputs: { ...nodeValue.inputs },
            ...(nodeValue._meta ? { _meta: { ...nodeValue._meta } } : {}),
        };
    }
    if (Object.keys(graph).length === 0) {
        return { ok: false, code: "EMPTY_GRAPH" };
    }
    return { ok: true, graph, source };
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
    return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function decodeLatin1(bytes: Uint8Array, start: number, end: number): string {
    let out = "";
    for (let i = start; i < end; i += 1) out += String.fromCharCode(bytes[i]);
    return out;
}

function decodeUtf8(bytes: Uint8Array, start: number, end: number): string {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(start, end));
}

/**
 * 零依赖解析 PNG 二进制块（tEXt / iTXt），提取 ComfyUI 内嵌的 `prompt` API 工作流。
 * ComfyUI 生成的 PNG 默认会把 API 格式节点图写入 `tEXt` 块的 `prompt` 键。
 */
export function extractComfyWorkflowFromPng(bytes: Uint8Array): ComfyWorkflowParseResult {
    if (bytes.length < 16) return { ok: false, code: "NOT_A_PNG" };
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
        if (bytes[i] !== PNG_SIGNATURE[i]) return { ok: false, code: "NOT_A_PNG" };
    }

    let offset = 8;
    let promptText = "";
    let hasUiWorkflowOnly = false;

    while (offset + 12 <= bytes.length) {
        const length = readUint32BE(bytes, offset);
        const type = decodeLatin1(bytes, offset + 4, offset + 8);
        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > bytes.length) break;

        if (type === "tEXt") {
            let nul = dataStart;
            while (nul < dataEnd && bytes[nul] !== 0) nul += 1;
            if (nul < dataEnd) {
                const keyword = decodeLatin1(bytes, dataStart, nul);
                if (keyword === "prompt") {
                    promptText = decodeUtf8(bytes, nul + 1, dataEnd);
                    break;
                }
                if (keyword === "workflow") hasUiWorkflowOnly = true;
            }
        } else if (type === "iTXt") {
            let nul = dataStart;
            while (nul < dataEnd && bytes[nul] !== 0) nul += 1;
            if (nul + 3 < dataEnd) {
                const keyword = decodeLatin1(bytes, dataStart, nul);
                const compressionFlag = bytes[nul + 1];
                if (compressionFlag === 0) {
                    // 跳过 compressionFlag(1) + compressionMethod(1) + languageTag\0 + translatedKeyword\0
                    let pos = nul + 3;
                    while (pos < dataEnd && bytes[pos] !== 0) pos += 1;
                    pos += 1;
                    while (pos < dataEnd && bytes[pos] !== 0) pos += 1;
                    pos += 1;
                    if (pos <= dataEnd) {
                        if (keyword === "prompt") {
                            promptText = decodeUtf8(bytes, pos, dataEnd);
                            break;
                        }
                        if (keyword === "workflow") hasUiWorkflowOnly = true;
                    }
                }
            }
        } else if (type === "IEND") {
            break;
        }
        offset = dataEnd + 4;
    }

    if (!promptText) {
        return { ok: false, code: hasUiWorkflowOnly ? "UI_FORMAT_UNSUPPORTED" : "PNG_NO_PROMPT" };
    }
    return parseComfyWorkflowJson(promptText, "png-prompt");
}
