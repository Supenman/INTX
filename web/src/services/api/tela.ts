import { invoke } from "@tauri-apps/api/core";

import { telaVideoSpec } from "@/lib/media-size";
import { dataUrlToFile } from "@/lib/image-utils";
import { imageToDataUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import type { VideoGenerationTaskState } from "./video";

export type TelaFileRole = "checkpoint" | "textEncoder" | "videoVae" | "audioVae";

export type TelaOptions = Partial<Record<TelaFileRole, string>> & {
    referenceCheckpoint?: string;
    quantization?: "int8" | "int4";
    ffmpegDir?: string;
    cacheDir?: string;
    mode?: "frames" | "reference";
    preset?: string;
};

export type TelaProfile = {
    id: string;
    name: string;
    mode: "frames" | "reference";
    preset: string;
    ready: boolean;
};

export type TelaCheck = {
    ready: boolean;
    gpu: string | null;
    problems: string[];
    arguments?: string[];
    media?: { source: "bundled" | "custom" | "system"; directory: string | null } | null;
    files: { role: TelaFileRole | "videoVaeEncoder"; path: string; problem: string | null }[];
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
    videos?: File[];
    audios?: File[];
    size: string | null;
    seconds: string;
    audio: boolean;
    signal?: AbortSignal;
    onReserved?: (id: string) => void;
}) {
    const imageFiles = await Promise.all(input.references.map(async (image) => {
        const dataUrl = await imageToDataUrl(image, { signal: input.signal });
        return dataUrlToFile({ ...image, dataUrl });
    }));
    const media = await Promise.all([
        ...imageFiles.map((file) => ({ file, kind: "image" })),
        ...(input.videos ?? []).map((file) => ({ file, kind: "video" })),
        ...(input.audios ?? []).map((file) => ({ file, kind: "audio" })),
    ].map(async ({ file, kind }) => ({
        kind, extension: ({
            "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "video/x-matroska": "mkv",
            "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/ogg": "ogg",
            "audio/flac": "flac", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
        } as Record<string, string>)[file.type] ?? file.name.split(".").at(-1)?.toLowerCase() ?? "",
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
    })));
    if (input.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    input.onReserved?.(input.id);
    await invoke("submit_tela", {
        request: {
            id: input.id, models: input.models, options: input.options, prompt: input.prompt, media,
            ...telaVideoSpec(input.size, input.seconds), audio: input.audio,
        },
    }).catch((error: unknown) => { throw new Error(String(error)); });
}

export function readTelaSettings(id: string) {
    return invoke<string>("read_tela_settings", { id });
}

export async function pollTelaVideo(id: string): Promise<VideoGenerationTaskState> {
    const state = await invoke<{ status: "completed" } | Exclude<VideoGenerationTaskState, { status: "completed" }>>("poll_tela", { id });
    if (state.status !== "completed") return state;
    const bytes = await invoke<ArrayBuffer>("read_tela_video", { id });
    return { status: "completed", result: { blob: new Blob([bytes], { type: "video/mp4" }), telaTaskId: id } };
}
