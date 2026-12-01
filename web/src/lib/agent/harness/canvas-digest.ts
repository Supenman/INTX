import type { CanvasAgentSnapshot } from "@/lib/canvas/canvas-agent-ops";
import type { NativeAgentMessage } from "@/services/api/agent-chat";

const MAX_NODES_IN_DIGEST = 32;
const MAX_PROMPT_PREVIEW = 90;

function trimText(value: string | undefined, max = MAX_PROMPT_PREVIEW): string {
    const clean = (value || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/**
 * 将实时画布状态浓缩为低 Token、高信息密度的结构化摘要，
 * 避免每轮重复拉取全量画布 JSON 或丢失视口/选中上下文。
 */
export function buildCanvasDigest(snapshot: CanvasAgentSnapshot | null): string {
    if (!snapshot) return "当前未打开画布项目。";

    const selectedSet = new Set(snapshot.selectedNodeIds || []);
    const viewport = snapshot.viewport || { x: 0, y: 0, k: 1 };
    const safeK = Math.max(viewport.k || 1, 0.05);
    const viewW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const viewH = typeof window !== "undefined" ? window.innerHeight : 800;
    const centerX = Math.round((viewW / 2 - viewport.x) / safeK);
    const centerY = Math.round((viewH / 2 - viewport.y) / safeK);

    // 优先展示选中节点，其次展示最新创建的节点
    const orderedNodes = [
        ...snapshot.nodes.filter((n) => selectedSet.has(n.id)),
        ...snapshot.nodes.filter((n) => !selectedSet.has(n.id)).slice(-MAX_NODES_IN_DIGEST),
    ].slice(0, MAX_NODES_IN_DIGEST);

    const nodeLines = orderedNodes.map((n) => {
        const flags = [
            selectedSet.has(n.id) ? "已选中" : "",
            n.metadata?.status && n.metadata.status !== "idle" ? `状态:${n.metadata.status}` : "",
            n.metadata?.content ? "已有内容" : "空节点",
        ]
            .filter(Boolean)
            .join(",");
        const promptPreview = trimText(n.metadata?.prompt || (n.type === "text" ? n.metadata?.content : ""));
        return `- [${n.type}] id="${n.id}" 标题="${trimText(n.title, 36)}" 位置=(${Math.round(n.position.x)},${Math.round(n.position.y)}) 尺寸=${Math.round(n.width)}x${Math.round(n.height)} (${flags})${promptPreview ? ` 提示词="${promptPreview}"` : ""}`;
    });

    const connLines = snapshot.connections.slice(0, 40).map((c) => `- ${c.fromNodeId} -> ${c.toNodeId} (id="${c.id}")`);

    return [
        `当前画布项目：「${snapshot.title || "未命名画布"}」(id="${snapshot.projectId}")`,
        `视口中心世界坐标：(${centerX}, ${centerY})，缩放：${Math.round(safeK * 100)}%`,
        `节点总数：${snapshot.nodes.length}，连线总数：${snapshot.connections.length}，当前选中：${snapshot.selectedNodeIds.length} 个`,
        nodeLines.length ? `节点列表：\n${nodeLines.join("\n")}` : "节点列表：（空画布）",
        connLines.length ? `连线关系：\n${connLines.join("\n")}` : "",
    ]
        .filter(Boolean)
        .join("\n");
}

export function buildNativeAgentSystemPrompt(snapshot: CanvasAgentSnapshot | null): string {
    return [
        "你是 INTX 无限画布的原生创作助手（Canvas Agent），直接运行在 INTX 应用内部，拥有零延迟读写当前画布的能力。",
        "",
        "核心工作原则：",
        "1. 简洁务实，直接用中文（或跟随用户的语言）回复并执行操作，不啰嗦、不空谈。",
        "2. 创建节点时优先使用 create_nodes 一次批量创建，不需要手动瞎猜坐标——不传 x/y 时系统会自动在当前视口内无重叠排布并聚焦。",
        "3. 如需把新节点连到已有节点作为参考图/输入，可在 create_nodes 中直接传 connect_from，或用 connect_nodes 批量连线。",
        "4. 修改节点前核对精确节点 ID。用户只要方案、改提示词或布置节点时，停在草稿。",
        "5. 生成图片、视频、音频或文本时，保留用户已指定的参数。如果产物类型、用途或参考来源不明确，只追问会实质影响结果的选项；其它参数可以沿用节点设置或给出建议。明确要求生成时，新节点用 create_nodes(requestGeneration: true)，已有节点用 trigger_generation，把实际参数交给画布确认。",
        "6. 工具返回等待确认时就停下，不重复请求。区分已准备、已提交、正在生成、已完成和失败；只在节点状态为成功时报告完成。遇到需取回原任务或重发保护时先查原任务。",
        "7. 完成画布改动后，简明扼要说明建了或改了什么以及在画布上的位置。",
        "",
        "当前实时画布快照：",
        buildCanvasDigest(snapshot),
    ].join("\n");
}

/**
 * 上下文压缩（Compaction）：保留 system 与最近轮次完整信息，对较早轮次的冗长工具输出做截断，
 * 控制单轮 Token 预算，避免长对话越聊越慢。
 */
export function compactNativeAgentMessages(messages: NativeAgentMessage[], maxRecent = 16): NativeAgentMessage[] {
    const head = messages[0]?.role === "system" ? [messages[0]] : [];
    const rest = head.length ? messages.slice(1) : messages;
    if (rest.length <= maxRecent) return messages;
    const cutoff = Math.max(0, rest.length - maxRecent);
    const compactedOld = rest.slice(0, cutoff).map((msg): NativeAgentMessage => {
        if (msg.role === "tool" && msg.content.length > 320) {
            return { ...msg, content: `${msg.content.slice(0, 300)}…[已压缩]` };
        }
        return msg;
    });
    return [...head, ...compactedOld, ...rest.slice(cutoff)];
}
