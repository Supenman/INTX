import { describe, expect, it } from "vitest";
import { extractComfyWorkflowFromPng, parseComfyWorkflowJson } from "./png-workflow";
import { inspectComfyWorkflow } from "./workflow-inspector";
import { compileComfyPromptGraph } from "./workflow-compiler";
import type { ComfyPromptGraph } from "@/types/comfy-workflow";

function buildMinimalPngWithText(chunks: Array<{ type: "tEXt" | "iTXt"; keyword: string; value: string }>): Uint8Array {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    const parts: number[] = [...signature];
    const pushChunk = (type: string, data: Uint8Array) => {
        const len = data.length;
        parts.push((len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
        for (let i = 0; i < 4; i += 1) parts.push(type.charCodeAt(i));
        for (const b of data) parts.push(b);
        parts.push(0, 0, 0, 0); // dummy CRC (not checked by parser)
    };
    const encoder = new TextEncoder();
    for (const chunk of chunks) {
        const keyBytes = encoder.encode(chunk.keyword);
        const valBytes = encoder.encode(chunk.value);
        if (chunk.type === "tEXt") {
            const data = new Uint8Array(keyBytes.length + 1 + valBytes.length);
            data.set(keyBytes, 0);
            data[keyBytes.length] = 0;
            data.set(valBytes, keyBytes.length + 1);
            pushChunk("tEXt", data);
        } else {
            // keyword \0 compressionFlag(0) compressionMethod(0) lang\0 trans\0 text
            const data = new Uint8Array(keyBytes.length + 5 + valBytes.length);
            data.set(keyBytes, 0);
            data.set(valBytes, keyBytes.length + 5);
            pushChunk("iTXt", data);
        }
    }
    pushChunk("IEND", new Uint8Array(0));
    return new Uint8Array(parts);
}

const sampleImageGraph: ComfyPromptGraph = {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "flux1-dev.safetensors" } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: "default prompt", clip: ["1", 1] }, _meta: { title: "Positive" } },
    "3": { class_type: "CLIPTextEncode", inputs: { text: "blurry", clip: ["1", 1] }, _meta: { title: "Negative" } },
    "4": { class_type: "EmptyLatentImage", inputs: { width: 1024, height: 1024, batch_size: 1 } },
    "5": { class_type: "LoadImage", inputs: { image: "ref.png" }, _meta: { title: "角色参考图" } },
    "6": {
        class_type: "KSampler",
        inputs: {
            model: ["1", 0],
            positive: ["2", 0],
            negative: ["3", 0],
            latent_image: ["4", 0],
            seed: 42,
            steps: 20,
            cfg: 7.5,
            sampler_name: "euler",
            scheduler: "normal",
            denoise: 1,
        },
    },
    "7": { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: "INTX" } },
};

describe("domain/comfyui", () => {
    it("extracts API prompt workflow directly from ComfyUI PNG tEXt and iTXt chunks", () => {
        const pngText = buildMinimalPngWithText([{ type: "tEXt", keyword: "prompt", value: JSON.stringify(sampleImageGraph) }]);
        const res1 = extractComfyWorkflowFromPng(pngText);
        expect(res1.ok).toBe(true);
        if (res1.ok) {
            expect(res1.source).toBe("png-prompt");
            expect(Object.keys(res1.graph)).toHaveLength(7);
        }

        const pngITxt = buildMinimalPngWithText([{ type: "iTXt", keyword: "prompt", value: JSON.stringify(sampleImageGraph) }]);
        const res2 = extractComfyWorkflowFromPng(pngITxt);
        expect(res2.ok).toBe(true);
    });

    it("rejects ComfyUI UI format JSON with explicit UI_FORMAT_UNSUPPORTED error", () => {
        const res = parseComfyWorkflowJson({ nodes: [{ id: 1 }], links: [] });
        expect(res).toEqual({ ok: false, code: "UI_FORMAT_UNSUPPORTED" });
    });

    it("inspects workflow slots, capability, and missing nodes/models against objectInfo", () => {
        const inspection = inspectComfyWorkflow(sampleImageGraph, {
            objectInfo: {
                CheckpointLoaderSimple: { input: { required: { ckpt_name: [["sdxl.safetensors"]] } } },
                CLIPTextEncode: {},
                EmptyLatentImage: {},
                LoadImage: {},
                KSampler: { input: { required: { sampler_name: [["euler", "dpmpp_2m"]] } } },
            },
        });

        expect(inspection.capability).toBe("image");
        expect(inspection.contract.direct).toBe(true);
        expect(inspection.contract.outputNodes).toEqual(["7"]);
        expect(inspection.contract.fields.map((f) => f.key)).toEqual(
            expect.arrayContaining(["prompt", "negative", "image", "width", "height", "steps", "cfg", "seed", "denoise", "sampler", "scheduler", "checkpoint"]),
        );
        expect(inspection.missingNodes).toEqual(["SaveImage"]);
        expect(inspection.missingModels).toEqual([{ nodeId: "1", inputKey: "ckpt_name", modelName: "flux1-dev.safetensors" }]);
    });

    it("compiles runtime prompt, size, uploaded reference images, workflowValues, and random seed", () => {
        const { contract } = inspectComfyWorkflow(sampleImageGraph);
        const compiled = compileComfyPromptGraph(contract, {
            prompt: "cinematic portrait",
            negative: "lowres",
            width: 1280,
            height: 720,
            uploadedImages: ["uploaded_ref_01.png"],
            values: { steps: 28, cfg: 6 },
            randomSeed: () => 999888,
        });

        expect(compiled["2"].inputs.text).toBe("cinematic portrait");
        expect(compiled["3"].inputs.text).toBe("lowres");
        expect(compiled["4"].inputs.width).toBe(1280);
        expect(compiled["4"].inputs.height).toBe(720);
        expect(compiled["5"].inputs.image).toBe("uploaded_ref_01.png");
        expect(compiled["6"].inputs.steps).toBe(28);
        expect(compiled["6"].inputs.cfg).toBe(6);
        expect(compiled["6"].inputs.seed).toBe(999888);
    });
});
