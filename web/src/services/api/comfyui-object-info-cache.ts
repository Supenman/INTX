import { extractObjectInfoSpec, type ComfyObjectInfoInputSpec } from "@/domain/comfyui/workflow-inspector";
import { fetchComfyObjectInfo, normalizeComfyBaseUrl } from "./comfyui-direct";
import type { AiConfig } from "@/stores/use-config-store";
import type { ComfyWorkflowContract } from "@/types/comfy-workflow";

const CACHE_TTL_MS = 5 * 60_000;

type CacheEntry = {
    fetchedAt: number;
    data: Record<string, unknown>;
};

const objectInfoCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<Record<string, unknown>>>();

export async function getCachedComfyObjectInfo(
    baseUrl: string,
    opts?: { apiKey?: string; proxyMode?: AiConfig["proxyMode"]; forceRefresh?: boolean },
): Promise<Record<string, unknown> | undefined> {
    const key = normalizeComfyBaseUrl(baseUrl);
    if (!opts?.forceRefresh) {
        const cached = objectInfoCache.get(key);
        if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
            return cached.data;
        }
    }
    const existing = inflightRequests.get(key);
    if (existing) return existing;

    const req = fetchComfyObjectInfo(key, { apiKey: opts?.apiKey, proxyMode: opts?.proxyMode })
        .then((data) => {
            objectInfoCache.set(key, { fetchedAt: Date.now(), data });
            return data;
        })
        .finally(() => {
            inflightRequests.delete(key);
        });
    inflightRequests.set(key, req);
    return req.catch(() => undefined);
}

/** 从 ComfyUI `/object_info` 中提取指定工作流字段的完整实时元信息（枚举、范围、步进、多行、提示）。 */
export function resolveLiveFieldSpec(
    contract: ComfyWorkflowContract | undefined,
    fieldKey: string,
    objectInfo: Record<string, unknown> | undefined,
): ComfyObjectInfoInputSpec | undefined {
    if (!contract?.promptGraph || !objectInfo) return undefined;
    const binding = contract.bindings?.find((b) => b.key === fieldKey);
    if (!binding) return undefined;
    const node = contract.promptGraph[binding.nodeId];
    if (!node?.class_type) return undefined;
    return extractObjectInfoSpec(objectInfo, node.class_type, binding.inputKey);
}

/** 从 ComfyUI `/object_info` 中提取指定工作流字段的实时下拉候选列表。 */
export function resolveLiveFieldOptions(
    contract: ComfyWorkflowContract | undefined,
    fieldKey: string,
    objectInfo: Record<string, unknown> | undefined,
): string[] | undefined {
    return resolveLiveFieldSpec(contract, fieldKey, objectInfo)?.options;
}
