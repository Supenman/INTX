import { invoke } from "@tauri-apps/api/core";

import { telaVideoSpec } from "@/lib/media-size";
import { dataUrlToFile } from "@/lib/image-utils";
import { imageToDataUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import type { VideoGenerationTaskState } from "./video";

export type TelaFileRole = "checkpoint" | "textEncoder" | "videoVae" | "audioVae";

export type TelaOptions = Partial<Record<TelaFileRole, string>> & {
    quantization?: "int8" | "int4";
    ffmpegDir?: string;
};

export type TelaCheck = {
    ready: boolean;
    gpu: string | null;
    problems: string[];
    files: { role: TelaFileRole; path: string; problem: string | null }[];
};

export function checkTela(models: string, options: TelaOptions) {
    return invoke<TelaCheck>("check_tela", { models, options });
}

export async function submitTelaVideo(input: {
    id: string;
    models: string;
    options?: TelaOptions;
    prompt: string;
    references: ReferenceImage[];
    size: string | null;
    seconds: string;
    audio: boolean;
    signal?: AbortSignal;
    onReserved?: (id: string) => void;
}) {
    const [firstFrame, lastFrame] = await Promise.all(input.references.map(async (image) => {
        const dataUrl = await imageToDataUrl(image, { signal: input.signal });
        const bytes = await dataUrlToFile({ ...image, dataUrl }).arrayBuffer();
        return Array.from(new Uint8Array(bytes));
    }));
    if (input.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    input.onReserved?.(input.id);
    await invoke("submit_tela", {
        request: {
            id: input.id, models: input.models, options: input.options, prompt: input.prompt, firstFrame, lastFrame,
            ...telaVideoSpec(input.size, input.seconds), audio: input.audio,
        },
    }).catch((error: unknown) => { throw new Error(String(error)); });
}

export async function pollTelaVideo(id: string): Promise<VideoGenerationTaskState> {
    const state = await invoke<{ status: "completed" } | Exclude<VideoGenerationTaskState, { status: "completed" }>>("poll_tela", { id });
    if (state.status !== "completed") return state;
    const bytes = await invoke<ArrayBuffer>("read_tela_video", { id });
    return { status: "completed", result: { blob: new Blob([bytes], { type: "video/mp4" }), telaTaskId: id } };
}
