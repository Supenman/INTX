import { nanoid } from "nanoid";

import type { CanvasAgentApplyResult, CanvasAgentOp, CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import { getNodeSpec } from "@/lib/canvas/node-registry";
import type { NativeAgentToolSchema } from "@/services/api/agent-chat";
import { CanvasNodeType, type CanvasGenerationMode, type CanvasNodeMetadata, type CanvasNodeTypeId, type Position } from "@/types/canvas";
import { buildCanvasDigest } from "./canvas-digest";

export type CanvasBridge = {
    getSnapshot: () => CanvasAgentSnapshot | null;
    applyOps: (ops: CanvasAgentOp[]) => CanvasAgentApplyResult | null;
};

export type ToolExecutionOutcome = {
    ok: boolean;
    summary: string;
    result: unknown;
    mutated?: boolean;
    awaitingConfirmation?: boolean;
    inlineGenerationRequestIds?: string[];
};

const VALID_NODE_TYPES = new Set<string>([
    CanvasNodeType.Text,
    CanvasNodeType.Image,
    CanvasNodeType.Video,
    CanvasNodeType.Audio,
]);

export const NATIVE_CANVAS_TOOLS: NativeAgentToolSchema[] = [
    {
        name: "get_canvas_state",
        description: "获取当前画布的最新状态摘要（节点 ID、标题、位置、选中状态与连线）。通常系统上下文已自动注入最新快照，仅在需要二次确认时调用。",
        parameters: { type: "object", properties: {}, required: [] },
    },
    {
        name: "create_nodes",
        description: "在画布上批量创建 1 个或多个节点（text / image / video / audio）。不传 x/y 时会自动排布在当前视口中心或选中节点右侧且避免重叠，并自动选中新节点。",
        parameters: {
            type: "object",
            properties: {
                nodes: {
                    type: "array",
                    description: "要创建的节点数组",
                    items: {
                        type: "object",
                        properties: {
                            type: { type: "string", enum: ["text", "image", "video", "audio"], description: "节点类型" },
                            title: { type: "string", description: "节点标题" },
                            prompt: { type: "string", description: "提示词（图片/视频/音频/文本生成提示）" },
                            content: { type: "string", description: "文本节点的正文内容" },
                            aspectRatio: { type: "string", enum: ["1:1", "16:9", "9:16", "4:3", "3:4"], description: "可选：图片/视频节点画面比例（如 16:9 横屏、9:16 短剧竖屏）" },
                            model: { type: "string", description: "用户指定的生成模型；省略时用当前类型的默认模型" },
                            count: { type: "integer", description: "图片张数或文本份数" },
                            seconds: { type: "string", description: "视频时长（秒）" },
                            audioVoice: { type: "string", description: "音频音色" },
                            x: { type: "number", description: "可选世界坐标 X；留空则自动在视口内排布" },
                            y: { type: "number", description: "可选世界坐标 Y；留空则自动在视口内排布" },
                            connect_from: {
                                type: "array",
                                items: { type: "string" },
                                description: "可选：创建后自动将这些已有节点 ID 连向此新节点作为上游参考",
                            },
                        },
                        required: ["type"],
                    },
                },
                focus: { type: "boolean", description: "创建后是否自动平滑移动视口聚焦到新节点，默认 true" },
                requestGeneration: { type: "boolean", description: "仅在用户明确要求生成时设为 true，把新节点的参数交给用户确认。默认只建节点。" },
            },
            required: ["nodes"],
        },
    },
    {
        name: "update_nodes",
        description: "修改已有节点的标题、提示词或文本内容。",
        parameters: {
            type: "object",
            properties: {
                updates: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            id: { type: "string", description: "节点 ID" },
                            title: { type: "string", description: "新标题" },
                            prompt: { type: "string", description: "新提示词" },
                            content: { type: "string", description: "新文本内容（仅 text 节点）" },
                        },
                        required: ["id"],
                    },
                },
            },
            required: ["updates"],
        },
    },
    {
        name: "connect_nodes",
        description: "建立节点之间的有向连接（fromNodeId -> toNodeId），将上游节点作为下游节点的参考输入。",
        parameters: {
            type: "object",
            properties: {
                edges: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            fromNodeId: { type: "string" },
                            toNodeId: { type: "string" },
                        },
                        required: ["fromNodeId", "toNodeId"],
                    },
                },
            },
            required: ["edges"],
        },
    },
    {
        name: "disconnect_nodes",
        description: "断开指定的节点连接线（按 connectionId 或 fromNodeId+toNodeId）。",
        parameters: {
            type: "object",
            properties: {
                connectionIds: { type: "array", items: { type: "string" } },
                edges: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            fromNodeId: { type: "string" },
                            toNodeId: { type: "string" },
                        },
                        required: ["fromNodeId", "toNodeId"],
                    },
                },
            },
        },
    },
    {
        name: "delete_nodes",
        description: "删除指定的画布节点及其关联连线。",
        parameters: {
            type: "object",
            properties: {
                ids: { type: "array", items: { type: "string" }, description: "要删除的节点 ID 列表" },
            },
            required: ["ids"],
        },
    },
    {
        name: "trigger_generation",
        description: "为指定节点提交生成参数供用户确认。仅在用户明确请求生成时调用，返回等待确认并不代表已下单。",
        parameters: {
            type: "object",
            properties: {
                nodeId: { type: "string", description: "目标节点 ID" },
                prompt: { type: "string", description: "可选覆盖提示词" },
            },
            required: ["nodeId"],
        },
    },
    {
        name: "focus_viewport",
        description: "将画布视口平滑聚焦到指定节点，方便用户查看。",
        parameters: {
            type: "object",
            properties: {
                nodeIds: { type: "array", items: { type: "string" }, description: "要聚焦的节点 ID 列表" },
            },
            required: ["nodeIds"],
        },
    },
    {
        name: "group_nodes",
        description: "创建一个带标题的分组框（Group），将指定的多个节点整齐归入同一个分组中。",
        parameters: {
            type: "object",
            properties: {
                title: { type: "string", description: "分组名称（例如：第1场 分镜、主角设定）" },
                nodeIds: { type: "array", items: { type: "string" }, description: "要归入该分组的节点 ID 列表（至少 1 个）" },
            },
            required: ["title", "nodeIds"],
        },
    },
    {
        name: "auto_arrange_nodes",
        description: "将指定的节点（或画布上全部非分组节点）按整齐的网格、横向或纵向重新排布，消除重叠并聚焦。",
        parameters: {
            type: "object",
            properties: {
                nodeIds: { type: "array", items: { type: "string" }, description: "可选：要整理的节点 ID 列表；留空则整理全部非分组节点" },
                layout: { type: "string", enum: ["grid", "row", "column"], description: "排布方式：grid 网格（默认）、row 横向一排、column 纵向一列" },
                columns: { type: "number", description: "可选：grid 模式下的列数（默认自动计算）" },
            },
        },
    },
];

/**
 * 为批量新建节点计算视口内、防重叠的智能坐标：
 * - 若存在锚点/选中节点，则排在其右侧（横向间距 96px）；
 * - 否则排在当前视口中心附近，避开已有节点包围盒。
 */
export function computeSmartNodePlacement(
    snapshot: CanvasAgentSnapshot,
    items: Array<{ width: number; height: number }>,
    anchorNodeId?: string,
    viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280,
    viewportHeight = typeof window !== "undefined" ? window.innerHeight : 800,
): Position[] {
    if (!items.length) return [];
    const viewport = snapshot.viewport || { x: 0, y: 0, k: 1 };
    const k = Math.max(viewport.k || 1, 0.05);
    const gapX = 72;
    const gapY = 48;

    const anchor =
        (anchorNodeId ? snapshot.nodes.find((n) => n.id === anchorNodeId) : undefined) ||
        (snapshot.selectedNodeIds.length === 1 ? snapshot.nodes.find((n) => n.id === snapshot.selectedNodeIds[0]) : undefined);

    const cols = items.length <= 2 ? items.length : Math.min(3, Math.ceil(Math.sqrt(items.length)));
    const maxW = Math.max(...items.map((item) => item.width));
    const maxH = Math.max(...items.map((item) => item.height));

    let baseX: number;
    let baseY: number;

    if (anchor) {
        baseX = Math.round(anchor.position.x + anchor.width + 96);
        baseY = Math.round(anchor.position.y);
    } else {
        const totalW = cols * maxW + (cols - 1) * gapX;
        const rows = Math.ceil(items.length / cols);
        const totalH = rows * maxH + (rows - 1) * gapY;
        const centerX = (viewportWidth / 2 - viewport.x) / k;
        const centerY = (viewportHeight / 2 - viewport.y) / k;
        baseX = Math.round(centerX - totalW / 2);
        baseY = Math.round(centerY - totalH / 2);
    }

    const overlapsExisting = (x: number, y: number, w: number, h: number) =>
        snapshot.nodes.some(
            (n) =>
                x < n.position.x + n.width + 24 &&
                x + w + 24 > n.position.x &&
                y < n.position.y + n.height + 24 &&
                y + h + 24 > n.position.y,
        );

    let shift = 0;
    while (shift < 10 && overlapsExisting(baseX, baseY + shift * (maxH + gapY), maxW, maxH)) {
        shift += 1;
    }
    baseY += shift * (maxH + gapY);

    return items.map((_, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        return {
            x: baseX + col * (maxW + gapX),
            y: baseY + row * (maxH + gapY),
        };
    });
}

function buildFocusViewportOp(
    snapshot: CanvasAgentSnapshot,
    nodeIds: string[],
    viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280,
    viewportHeight = typeof window !== "undefined" ? window.innerHeight : 800,
): CanvasAgentOp | null {
    const targets = snapshot.nodes.filter((n) => nodeIds.includes(n.id));
    if (!targets.length) return null;
    const minX = Math.min(...targets.map((n) => n.position.x));
    const minY = Math.min(...targets.map((n) => n.position.y));
    const maxX = Math.max(...targets.map((n) => n.position.x + n.width));
    const maxY = Math.max(...targets.map((n) => n.position.y + n.height));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const k = Math.max(0.25, Math.min(1, snapshot.viewport?.k || 0.8));
    // 右侧留出 Agent 面板宽度，让聚焦目标落在可见画布中央
    const visibleW = Math.max(480, viewportWidth - 440);
    return {
        type: "set_viewport",
        viewport: {
            x: Math.round(visibleW / 2 - centerX * k),
            y: Math.round(viewportHeight / 2 - centerY * k),
            k,
        },
    };
}

export function executeNativeCanvasTool(
    toolName: string,
    rawArgs: string,
    bridge: CanvasBridge,
): ToolExecutionOutcome {
    const snapshot = bridge.getSnapshot();
    if (!snapshot) {
        return { ok: false, summary: "当前未打开画布项目", result: { error: "请先打开一个画布项目。" } };
    }

    let args: Record<string, unknown> = {};
    try {
        const parsed = rawArgs?.trim() ? JSON.parse(rawArgs) : {};
        args = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
    } catch {
        return { ok: false, summary: "工具参数 JSON 解析失败", result: { error: "Invalid JSON arguments" } };
    }

    if (toolName === "get_canvas_state") {
        return {
            ok: true,
            summary: `已读取画布（${snapshot.nodes.length} 个节点，${snapshot.connections.length} 条连线）`,
            result: { digest: buildCanvasDigest(snapshot) },
        };
    }

    if (toolName === "create_nodes") {
        const rawItems = Array.isArray(args.nodes) ? (args.nodes as Array<Record<string, unknown>>) : [];
        if (!rawItems.length) {
            return { ok: false, summary: "未提供要创建的节点", result: { error: "nodes 数组不能为空" } };
        }
        const normalized = rawItems.slice(0, 12).map((item) => {
            const typeStr: CanvasGenerationMode = typeof item.type === "string" && VALID_NODE_TYPES.has(item.type) ? (item.type as CanvasGenerationMode) : CanvasNodeType.Image;
            const spec = getNodeSpec(typeStr);
            return {
                id: `${typeStr}-${nanoid(8)}`,
                type: typeStr,
                title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : spec.title,
                prompt: typeof item.prompt === "string" ? item.prompt : undefined,
                model: typeof item.model === "string" ? item.model.trim() : undefined,
                count: typeof item.count === "number" && Number.isInteger(item.count) && item.count > 0 ? item.count : undefined,
                seconds: typeof item.seconds === "string" ? item.seconds : undefined,
                audioVoice: typeof item.audioVoice === "string" ? item.audioVoice : undefined,
                content: typeof item.content === "string" ? item.content : undefined,
                x: typeof item.x === "number" && Number.isFinite(item.x) ? item.x : undefined,
                y: typeof item.y === "number" && Number.isFinite(item.y) ? item.y : undefined,
                ...(() => {
                    const ratio = typeof item.aspectRatio === "string" ? item.aspectRatio.trim() : "";
                    if (typeStr !== CanvasNodeType.Image && typeStr !== CanvasNodeType.Video) {
                        return { width: spec.width, height: spec.height, size: undefined as string | undefined };
                    }
                    if (ratio === "16:9") return { width: 400, height: 225, size: ratio };
                    if (ratio === "9:16") return { width: 240, height: 426, size: ratio };
                    if (ratio === "4:3") return { width: 360, height: 270, size: ratio };
                    if (ratio === "3:4") return { width: 270, height: 360, size: ratio };
                    if (ratio === "1:1") return { width: 320, height: 320, size: ratio };
                    return { width: spec.width, height: spec.height, size: undefined as string | undefined };
                })(),
                connectFrom: Array.isArray(item.connect_from) ? item.connect_from.filter((id): id is string => typeof id === "string") : [],
            };
        });

        const anchorId = normalized.find((n) => n.connectFrom.length)?.connectFrom[0];
        const autoPositions = computeSmartNodePlacement(snapshot, normalized, anchorId);

        const ops: CanvasAgentOp[] = [];
        const createdSummary: Array<{ id: string; type: string; title: string; x: number; y: number }> = [];

        normalized.forEach((item, idx) => {
            const pos = { x: item.x ?? autoPositions[idx].x, y: item.y ?? autoPositions[idx].y };
            const metadata: CanvasNodeMetadata = {};
            if (item.prompt) metadata.prompt = item.prompt;
            if (item.size) metadata.size = item.size;
            if (item.content && item.type === CanvasNodeType.Text) metadata.content = item.content;
            if (item.model) metadata.model = item.model;
            if (item.count && item.type === CanvasNodeType.Image) metadata.count = item.count;
            if (item.count && item.type === CanvasNodeType.Text) metadata.textCount = item.count;
            if (item.seconds && item.type === CanvasNodeType.Video) metadata.seconds = item.seconds;
            if (item.audioVoice && item.type === CanvasNodeType.Audio) metadata.audioVoice = item.audioVoice;
            ops.push({
                type: "add_node",
                id: item.id,
                nodeType: item.type,
                title: item.title,
                position: pos,
                width: item.width,
                height: item.height,
                metadata,
            });
            createdSummary.push({ id: item.id, type: item.type, title: item.title, x: pos.x, y: pos.y });
            for (const fromId of item.connectFrom) {
                ops.push({ type: "connect_nodes", fromNodeId: fromId, toNodeId: item.id });
            }
            if (args.requestGeneration === true) ops.push({ type: "run_generation", nodeId: item.id, mode: item.type });
        });

        const createdIds = createdSummary.map((n) => n.id);
        ops.push({ type: "select_nodes", ids: createdIds });

        const nextSnapshot = bridge.applyOps(ops);
        if (args.focus !== false && nextSnapshot) {
            const focusOp = buildFocusViewportOp(nextSnapshot, createdIds);
            if (focusOp) bridge.applyOps([focusOp]);
        }

        if (args.requestGeneration === true) {
            const pendingIds = nextSnapshot?.pendingGenerationNodeIds ?? [];
            const created = createdSummary.filter(({ id }) => nextSnapshot?.nodes.some((node) => node.id === id));
            if (!pendingIds.length) return { ok: false, mutated: created.length > 0, summary: "未能准备生成确认", result: { created, started: false } };
            return { ok: true, mutated: created.length > 0, awaitingConfirmation: true, inlineGenerationRequestIds: nextSnapshot?.inlineGenerationRequestIds, summary: `已准备 ${pendingIds.length} 项待确认生成`, result: { created, started: false, awaitingConfirmation: true, pendingGenerationNodeIds: pendingIds } };
        }
        return {
            ok: true,
            mutated: true,
            summary: `已创建 ${createdSummary.length} 个节点（${createdSummary.map((n) => n.title).join("、")}）`,
            result: { created: createdSummary },
        };
    }

    if (toolName === "update_nodes") {
        const updates = Array.isArray(args.updates) ? (args.updates as Array<Record<string, unknown>>) : [];
        if (!updates.length) return { ok: false, summary: "未提供更新项", result: { error: "updates 不能为空" } };

        const existingIds = new Set(snapshot.nodes.map((n) => n.id));
        const missing: string[] = [];
        const ops: CanvasAgentOp[] = [];

        for (const u of updates) {
            const id = typeof u.id === "string" ? u.id : "";
            if (!id || !existingIds.has(id)) {
                missing.push(id || "(empty)");
                continue;
            }
            const patch: Record<string, unknown> = {};
            const metadata: Record<string, unknown> = {};
            if (typeof u.title === "string") patch.title = u.title;
            if (typeof u.prompt === "string") metadata.prompt = u.prompt;
            if (typeof u.content === "string") metadata.content = u.content;
            ops.push({ type: "update_node", id, patch, metadata });
        }

        if (!ops.length) {
            return {
                ok: false,
                summary: `未找到目标节点：${missing.join(", ")}`,
                result: { error: `找不到节点 ${missing.join(", ")}`, availableNodeIds: snapshot.nodes.slice(0, 20).map((n) => ({ id: n.id, title: n.title })) },
            };
        }

        bridge.applyOps(ops);
        return {
            ok: true,
            mutated: true,
            summary: `已更新 ${ops.length} 个节点${missing.length ? `（跳过未找到的 ${missing.length} 个）` : ""}`,
            result: { updatedCount: ops.length, missing },
        };
    }

    if (toolName === "connect_nodes") {
        const edges = Array.isArray(args.edges) ? (args.edges as Array<Record<string, unknown>>) : [];
        const existingIds = new Set(snapshot.nodes.map((n) => n.id));
        const ops: CanvasAgentOp[] = [];
        const rejected: string[] = [];

        for (const e of edges) {
            const fromNodeId = typeof e.fromNodeId === "string" ? e.fromNodeId : "";
            const toNodeId = typeof e.toNodeId === "string" ? e.toNodeId : "";
            if (!fromNodeId || !toNodeId || fromNodeId === toNodeId || !existingIds.has(fromNodeId) || !existingIds.has(toNodeId)) {
                rejected.push(`${fromNodeId}->${toNodeId}`);
                continue;
            }
            ops.push({ type: "connect_nodes", fromNodeId, toNodeId });
        }

        if (!ops.length) {
            return { ok: false, summary: "没有可建立的有效连线", result: { error: "连线两端节点不存在或为同一节点", rejected } };
        }
        bridge.applyOps(ops);
        return { ok: true, mutated: true, summary: `已建立 ${ops.length} 条节点连线`, result: { connected: ops.length, rejected } };
    }

    if (toolName === "disconnect_nodes") {
        const ids = new Set<string>(
            Array.isArray(args.connectionIds) ? args.connectionIds.filter((id): id is string => typeof id === "string") : [],
        );
        const edges = Array.isArray(args.edges) ? (args.edges as Array<Record<string, unknown>>) : [];
        for (const e of edges) {
            for (const c of snapshot.connections) {
                if (c.fromNodeId === e.fromNodeId && c.toNodeId === e.toNodeId) ids.add(c.id);
            }
        }
        if (!ids.size) return { ok: false, summary: "未找到要断开的连线", result: { error: "没有匹配的连线" } };
        bridge.applyOps([{ type: "delete_connections", ids: Array.from(ids) }]);
        return { ok: true, mutated: true, summary: `已断开 ${ids.size} 条连线`, result: { disconnected: ids.size } };
    }

    if (toolName === "delete_nodes") {
        const ids = Array.isArray(args.ids) ? args.ids.filter((id): id is string => typeof id === "string") : [];
        const existing = ids.filter((id) => snapshot.nodes.some((n) => n.id === id));
        if (!existing.length) return { ok: false, summary: "未找到要删除的节点", result: { error: "节点不存在" } };
        bridge.applyOps([{ type: "delete_node", ids: existing }]);
        return { ok: true, mutated: true, summary: `已删除 ${existing.length} 个节点`, result: { deleted: existing } };
    }

    if (toolName === "trigger_generation") {
        const nodeId = typeof args.nodeId === "string" ? args.nodeId : "";
        const target = snapshot.nodes.find((n) => n.id === nodeId);
        if (!target) {
            return { ok: false, summary: `找不到要生成的节点：${nodeId}`, result: { error: `节点 ${nodeId} 不存在` } };
        }
        const mode: "text" | "image" | "video" | "audio" = target.type === CanvasNodeType.Video ? "video" : target.type === CanvasNodeType.Audio ? "audio" : target.type === CanvasNodeType.Text ? "text" : "image";
        const prompt = typeof args.prompt === "string" ? args.prompt : undefined;
        const op: CanvasAgentOp = { type: "run_generation", nodeId, mode, prompt };
        const result = bridge.applyOps([op]);
        if (!result?.pendingGenerationNodeIds?.includes(nodeId)) {
            return { ok: false, summary: `「${target.title}」当前无法提交生成确认`, result: { started: false, nodeId, mode, error: "请检查节点是否仍在生成、需取回原任务或存在重发保护。" } };
        }
        return {
            ok: true,
            awaitingConfirmation: true,
            inlineGenerationRequestIds: result.inlineGenerationRequestIds,
            summary: `「${target.title}」等待用户确认`,
            result: { started: false, awaitingConfirmation: true, nodeId, mode },
        };
    }

    if (toolName === "focus_viewport") {
        const nodeIds = Array.isArray(args.nodeIds) ? args.nodeIds.filter((id): id is string => typeof id === "string") : [];
        const op = buildFocusViewportOp(snapshot, nodeIds);
        if (!op) return { ok: false, summary: "未找到要聚焦的节点", result: { error: "没有匹配的节点" } };
        bridge.applyOps([op]);
        return { ok: true, summary: `已将视口聚焦到 ${nodeIds.length} 个节点`, result: { focused: nodeIds } };
    }

    if (toolName === "group_nodes") {
        const title = typeof args.title === "string" && args.title.trim() ? args.title.trim() : "分组";
        const nodeIds = Array.isArray(args.nodeIds) ? args.nodeIds.filter((id): id is string => typeof id === "string") : [];
        const targets = snapshot.nodes.filter((n) => nodeIds.includes(n.id) && n.type !== CanvasNodeType.Group);
        if (!targets.length) {
            return { ok: false, summary: "未找到可分组的节点", result: { error: "nodeIds 中没有有效的非分组节点" } };
        }
        const pad = 32;
        const minX = Math.min(...targets.map((n) => n.position.x)) - pad;
        const minY = Math.min(...targets.map((n) => n.position.y)) - pad;
        const maxX = Math.max(...targets.map((n) => n.position.x + n.width)) + pad;
        const maxY = Math.max(...targets.map((n) => n.position.y + n.height)) + pad;
        const groupId = `group-${nanoid(8)}`;
        const ops: CanvasAgentOp[] = [
            {
                type: "add_node",
                id: groupId,
                nodeType: CanvasNodeType.Group,
                title,
                position: { x: Math.round(minX), y: Math.round(minY) },
                width: Math.max(240, Math.round(maxX - minX)),
                height: Math.max(180, Math.round(maxY - minY)),
            },
            ...targets.map((n): CanvasAgentOp => ({ type: "update_node", id: n.id, metadata: { groupId } })),
        ];
        const nextSnapshot = bridge.applyOps(ops);
        if (nextSnapshot) {
            const focusOp = buildFocusViewportOp(nextSnapshot, [groupId]);
            if (focusOp) bridge.applyOps([focusOp]);
        }
        return {
            ok: true,
            mutated: true,
            summary: `已创建分组「${title}」（包含 ${targets.length} 个节点）`,
            result: { groupId, title, memberIds: targets.map((n) => n.id) },
        };
    }

    if (toolName === "auto_arrange_nodes") {
        const requestedIds = Array.isArray(args.nodeIds) ? args.nodeIds.filter((id): id is string => typeof id === "string") : [];
        const targets = requestedIds.length
            ? snapshot.nodes.filter((n) => requestedIds.includes(n.id) && n.type !== CanvasNodeType.Group)
            : snapshot.nodes.filter((n) => n.type !== CanvasNodeType.Group);
        if (!targets.length) {
            return { ok: false, summary: "画布上没有可整理的节点", result: { error: "没有可排布的非分组节点" } };
        }
        const layout = args.layout === "row" || args.layout === "column" ? args.layout : "grid";
        const cols =
            layout === "row"
                ? targets.length
                : layout === "column"
                  ? 1
                  : typeof args.columns === "number" && args.columns >= 1
                    ? Math.min(targets.length, Math.floor(args.columns))
                    : Math.min(4, Math.ceil(Math.sqrt(targets.length)));
        const gapX = 64;
        const gapY = 56;
        const originX = Math.round(Math.min(...targets.map((n) => n.position.x)));
        const originY = Math.round(Math.min(...targets.map((n) => n.position.y)));
        const maxW = Math.max(...targets.map((n) => n.width));
        const maxH = Math.max(...targets.map((n) => n.height));
        const ops: CanvasAgentOp[] = targets.map((node, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);
            return {
                type: "update_node",
                id: node.id,
                patch: {
                    position: {
                        x: originX + col * (maxW + gapX),
                        y: originY + row * (maxH + gapY),
                    },
                },
            };
        });
        const nextSnapshot = bridge.applyOps(ops);
        if (nextSnapshot) {
            const focusOp = buildFocusViewportOp(nextSnapshot, targets.map((n) => n.id));
            if (focusOp) bridge.applyOps([focusOp]);
        }
        return {
            ok: true,
            mutated: true,
            summary: `已按${layout === "row" ? "横向" : layout === "column" ? "纵向" : "网格"}整理 ${targets.length} 个节点`,
            result: { arranged: targets.length, layout, columns: cols },
        };
    }

    return { ok: false, summary: `未知工具：${toolName}`, result: { error: `Unknown tool: ${toolName}` } };
}
