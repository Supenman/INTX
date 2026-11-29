export const STORYBOARD_SHEET_NODE_TYPE = "storyboard-sheet";

export type StoryboardStage = "script" | "frames" | "video" | "assemble";
export type StoryboardPromptMode = "video" | "image";
export type StoryboardSplitMode = "auto" | "lines";

export type StoryboardShot = {
    id: string;
    durationSec: number;
    videoPrompt: string;
    imagePrompt: string;
    narration: string;
    assetIds: string[];
    frameNodeId?: string;
    videoNodeId?: string;
};

export type StoryboardSheetData = {
    stage: StoryboardStage;
    promptMode: StoryboardPromptMode;
    splitMode: StoryboardSplitMode;
    defaultDurationSec: number;
    draftStory: string;
    shots: StoryboardShot[];
};

export function createEmptyShot(index: number, durationSec = 6): StoryboardShot {
    return {
        id: `shot-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        durationSec,
        videoPrompt: "",
        imagePrompt: "",
        narration: "",
        assetIds: [],
    };
}

export function createDefaultStoryboardSheet(): StoryboardSheetData {
    return {
        stage: "script",
        promptMode: "video",
        splitMode: "auto",
        defaultDurationSec: 6,
        draftStory: "",
        shots: [createEmptyShot(1, 6), createEmptyShot(2, 6), createEmptyShot(3, 6)],
    };
}

export function parseStoryboardSheet(raw?: string): StoryboardSheetData {
    if (!raw?.trim()) return createDefaultStoryboardSheet();
    try {
        const parsed = JSON.parse(raw) as Partial<StoryboardSheetData>;
        if (!parsed || typeof parsed !== "object") return createDefaultStoryboardSheet();
        const defaultDurationSec = typeof parsed.defaultDurationSec === "number" && parsed.defaultDurationSec > 0 ? Math.min(60, Math.max(1, Math.round(parsed.defaultDurationSec))) : 6;
        const shots: StoryboardShot[] = Array.isArray(parsed.shots) && parsed.shots.length > 0
            ? parsed.shots.map((item, idx) => ({
                  id: typeof item?.id === "string" && item.id ? item.id : createEmptyShot(idx + 1, defaultDurationSec).id,
                  durationSec: typeof item?.durationSec === "number" && item.durationSec > 0 ? Math.min(60, Math.max(1, Math.round(item.durationSec))) : defaultDurationSec,
                  videoPrompt: typeof item?.videoPrompt === "string" ? item.videoPrompt : "",
                  imagePrompt: typeof item?.imagePrompt === "string" ? item.imagePrompt : "",
                  narration: typeof item?.narration === "string" ? item.narration : "",
                  assetIds: Array.isArray(item?.assetIds) ? item.assetIds.filter((id): id is string => typeof id === "string") : [],
                  frameNodeId: typeof item?.frameNodeId === "string" ? item.frameNodeId : undefined,
                  videoNodeId: typeof item?.videoNodeId === "string" ? item.videoNodeId : undefined,
              }))
            : createDefaultStoryboardSheet().shots;
        const stage: StoryboardStage = parsed.stage === "frames" || parsed.stage === "video" || parsed.stage === "assemble" ? parsed.stage : "script";
        const promptMode: StoryboardPromptMode = parsed.promptMode === "image" ? "image" : "video";
        const splitMode: StoryboardSplitMode = parsed.splitMode === "lines" ? "lines" : "auto";
        return {
            stage,
            promptMode,
            splitMode,
            defaultDurationSec,
            draftStory: typeof parsed.draftStory === "string" ? parsed.draftStory : "",
            shots,
        };
    } catch {
        return createDefaultStoryboardSheet();
    }
}

export function serializeStoryboardSheet(data: StoryboardSheetData): string {
    return JSON.stringify(data);
}

export function totalStoryboardDuration(shots: StoryboardShot[]): number {
    return shots.reduce((sum, shot) => sum + (Number.isFinite(shot.durationSec) && shot.durationSec > 0 ? shot.durationSec : 0), 0);
}

export function buildAiSplitPrompt(story: string, defaultDurationSec: number): string {
    return [
        "你是专业微短剧与影视分镜导演。请将下面这段剧情/脚本拆分为连续的分镜列表，并严格只输出一个 JSON 数组（不要任何 Markdown 说明文字）。",
        `每个元素包含字段：durationSec（整数秒，默认建议 ${defaultDurationSec} 秒左右）、imagePrompt（用于生图的静态画面描述，含景别/人物动作/光影构图）、videoPrompt（用于图生视频/文生视频的镜头运动、动作变化与节奏描述）、narration（该镜头的台词或旁白，没有则留空字符串）。`,
        "原始剧情：",
        story.trim(),
    ].join("\n\n");
}

/** 容错解析 AI 返回的分镜 JSON（兼容代码块包裹与纯文本按行兜底）。 */
export function parseAiStoryboardResponse(rawText: string, defaultDurationSec = 6): StoryboardShot[] {
    const trimmed = rawText.trim();
    if (!trimmed) return [];

    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : trimmed).trim();
    const arrayStart = candidate.indexOf("[");
    const arrayEnd = candidate.lastIndexOf("]");
    if (arrayStart !== -1 && arrayEnd > arrayStart) {
        try {
            const parsed = JSON.parse(candidate.slice(arrayStart, arrayEnd + 1)) as Array<Record<string, unknown>>;
            if (Array.isArray(parsed) && parsed.length > 0) {
                return parsed
                    .map((item, idx) => {
                        const videoPrompt = String(item.videoPrompt ?? item.video_prompt ?? item.prompt ?? "").trim();
                        const imagePrompt = String(item.imagePrompt ?? item.image_prompt ?? videoPrompt).trim();
                        const narration = String(item.narration ?? item.dialogue ?? item.voiceover ?? "").trim();
                        const rawDur = Number(item.durationSec ?? item.duration ?? defaultDurationSec);
                        const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(60, Math.max(1, Math.round(rawDur))) : defaultDurationSec;
                        return {
                            ...createEmptyShot(idx + 1, durationSec),
                            videoPrompt: videoPrompt || imagePrompt,
                            imagePrompt: imagePrompt || videoPrompt,
                            narration,
                        };
                    })
                    .filter((shot) => Boolean(shot.videoPrompt || shot.imagePrompt || shot.narration));
            }
        } catch {
            // fall through to line-based parsing
        }
    }

    // 按行拆镜兜底
    return trimmed
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.、)\]]|镜\s*\d+[:：]?)\s*/, "").trim())
        .filter(Boolean)
        .map((line, idx) => ({
            ...createEmptyShot(idx + 1, defaultDurationSec),
            videoPrompt: line,
            imagePrompt: line,
            narration: "",
        }));
}

export function exportStoryboardMarkdown(title: string, shots: StoryboardShot[]): string {
    const header = `# ${title || "分镜脚本"}（${shots.length} 镜 · ${totalStoryboardDuration(shots)}s）\n\n| 序号 | 时长 | 画面提示词 | 视频提示词 | 台词/旁白 |\n| --- | --- | --- | --- | --- |`;
    const rows = shots.map((shot, idx) => {
        const esc = (v: string) => (v || "—").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
        return `| ${idx + 1} | ${shot.durationSec}s | ${esc(shot.imagePrompt)} | ${esc(shot.videoPrompt)} | ${esc(shot.narration)} |`;
    });
    return `${header}\n${rows.join("\n")}\n`;
}
