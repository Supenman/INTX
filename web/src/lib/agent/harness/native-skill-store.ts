export type NativeAgentSkill = {
    id: string;
    name: string;
    description: string;
    prompt: string;
    builtin?: boolean;
};

const STORAGE_KEY = "intx:native-agent-skills:v1";

export const BUILTIN_NATIVE_SKILLS: NativeAgentSkill[] = [
    {
        id: "builtin-character-sheet",
        name: "角色设定三视图",
        description: "基于参考图或文字设定，生成完整角色设定卡 + 三视图生图节点并自动连线",
        prompt: "请结合当前画布和引用的参考图，先创建一个「角色设定卡」文本节点（包含外貌、服装、配色、光线与镜头语言），再在其右侧创建一个「角色三视图」16:9 图片节点并连线，写好高精度中文/英文生图提示词。",
        builtin: true,
    },
    {
        id: "builtin-storyboard",
        name: "短剧分镜拆解",
        description: "按 9:16 竖屏或 16:9 横屏拆出 4 个连贯分镜节点并整齐排布成组",
        prompt: "请根据当前画布内容拆解 4 个节奏紧凑、景别递进的分镜图片节点（含画面主体、景别运镜、光影氛围提示词），自动排布整齐并用一个分组框包起来。",
        builtin: true,
    },
    {
        id: "builtin-prompt-polish",
        name: "画面诊断与提示词精修",
        description: "分析选中图片或提示词短板，直接改写升级节点提示词",
        prompt: "请分析当前选中或引用的图片/节点，从构图、光影、材质质感、人物神态四个维度指出可提升点，并直接帮我把该节点的提示词改写为更细腻的电影级版本。",
        builtin: true,
    },
    {
        id: "builtin-variants",
        name: "多角度 / 变体延展",
        description: "基于选中主图创建 3 个不同景别与光影的衍生变体节点并连线",
        prompt: "请基于当前选中或引用的主图节点，在其右侧创建 3 个衍生变体图片节点（分别对应特写情绪、中景动作、广角环境），全部从主图连线过去并写好各自提示词。",
        builtin: true,
    },
    {
        id: "builtin-tidy-canvas",
        name: "画布一键整理分组",
        description: "自动对齐当前画布凌乱节点并按逻辑主题归类排布",
        prompt: "请查看当前画布的所有节点，帮我按合理的网格顺序自动整理排布位置，避免节点重叠，并在整理完成后把视口聚焦到整理好的区域。",
        builtin: true,
    },
];

export function loadCustomNativeSkills(): NativeAgentSkill[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (item): item is NativeAgentSkill =>
                Boolean(item && typeof item.id === "string" && typeof item.name === "string" && typeof item.prompt === "string"),
        );
    } catch {
        return [];
    }
}

export function loadAllNativeSkills(): NativeAgentSkill[] {
    return [...BUILTIN_NATIVE_SKILLS, ...loadCustomNativeSkills()];
}

export function saveCustomNativeSkill(input: Omit<NativeAgentSkill, "id" | "builtin"> & { id?: string }): NativeAgentSkill[] {
    const existing = loadCustomNativeSkills();
    const id = input.id?.trim() || `custom-${Date.now()}`;
    const nextItem: NativeAgentSkill = {
        id,
        name: input.name.trim(),
        description: input.description.trim(),
        prompt: input.prompt.trim(),
        builtin: false,
    };
    const next = existing.some((s) => s.id === id)
        ? existing.map((s) => (s.id === id ? nextItem : s))
        : [nextItem, ...existing];
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore quota errors
    }
    return [...BUILTIN_NATIVE_SKILLS, ...next];
}

export function deleteCustomNativeSkill(id: string): NativeAgentSkill[] {
    const next = loadCustomNativeSkills().filter((item) => item.id !== id);
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
        // ignore
    }
    return [...BUILTIN_NATIVE_SKILLS, ...next];
}
