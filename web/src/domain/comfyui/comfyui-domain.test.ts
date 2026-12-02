import { describe, expect, it } from "vitest";
import { extractComfyWorkflowFromPng, parseComfyWorkflowJson } from "./png-workflow";
import { extractComfyGraphParamGroups, inspectComfyWorkflow, makeNodeParamKey } from "./workflow-inspector";
import { compileComfyPromptGraph, isWorkflowImageFieldRequired, missingWorkflowImageSlots } from "./workflow-compiler";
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

const kreaLikeGraph: ComfyPromptGraph = {
    "1": { class_type: "UNETLoader", inputs: { unet_name: "krea2-turbo.safetensors", weight_dtype: "default" } },
    "2": { class_type: "CLIPTextEncode", inputs: { text: "正面主提示词原文", clip: ["1", 0] }, _meta: { title: "起点主提示词" } },
    "3": { class_type: "easy cleanGpuUsed", inputs: { anything: ["2", 0] }, _meta: { title: "清理1: 卸载 Qwen3-VL" } },
    "4": { class_type: "ConditioningZeroOut", inputs: { conditioning: ["2", 0] }, _meta: { title: "空白条件" } },
    "5": {
        class_type: "ResolutionSelector",
        inputs: { aspect_ratio: "4:3 (Standard)", megapixels: 16, multiple: 16 },
        _meta: { title: "分辨率选择器" },
    },
    "6": { class_type: "EmptyFlux2LatentImage", inputs: { width: ["5", 0], height: ["5", 1], batch_size: 1 }, _meta: { title: "空Latent图像 (Flux2)" } },
    "7": {
        class_type: "KSampler",
        inputs: {
            model: ["1", 0],
            positive: ["3", 0],
            negative: ["4", 0],
            latent_image: ["6", 0],
            seed: 12345,
            steps: 8,
            cfg: 1,
            sampler_name: "euler",
            scheduler: "simple",
            denoise: 1,
        },
    },
    "8": { class_type: "VAEDecodeTiled", inputs: { samples: ["7", 0], tile_size: 512, overlap: 64 }, _meta: { title: "Qwen VAE 解码出图" } },
    "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "Krea2_" } },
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

    it("skips ConditioningZeroOut, traverses pass-through nodes, and auto-exposes upstream resolution selector params", () => {
        const objectInfo = {
            ResolutionSelector: {
                input: {
                    required: {
                        aspect_ratio: [["1:1 (Square)", "4:3 (Standard)", "16:9 (Widescreen)"]],
                        megapixels: ["FLOAT", { min: 0.5, max: 32, step: 0.5 }],
                        multiple: ["INT", { min: 8, max: 64, step: 8 }],
                    },
                },
            },
            VAEDecodeTiled: {
                input: { required: { tile_size: ["INT", { min: 64, max: 4096, step: 64 }], overlap: ["INT", { min: 0, max: 256, step: 8 }] } },
            },
        };
        const inspection = inspectComfyWorkflow(kreaLikeGraph, { objectInfo });
        const keys = inspection.contract.fields.map((f) => f.key);

        // 正向提示词穿透清理节点正确绑定，且绝不把主提示词误绑为负面提示词
        expect(keys).toContain("prompt");
        expect(keys).not.toContain("negative");
        const promptBinding = inspection.contract.bindings?.find((b) => b.key === "prompt");
        expect(promptBinding?.nodeId).toBe("2");

        // 上游分辨率选择器参数自动暴露并带原生枚举和数值范围
        const ratioKey = makeNodeParamKey("5", "aspect_ratio");
        const mpKey = makeNodeParamKey("5", "megapixels");
        expect(keys).toEqual(expect.arrayContaining([ratioKey, mpKey, makeNodeParamKey("5", "multiple")]));
        const ratioField = inspection.contract.fields.find((f) => f.key === ratioKey);
        expect(ratioField?.options).toEqual(["1:1 (Square)", "4:3 (Standard)", "16:9 (Widescreen)"]);
        const mpField = inspection.contract.fields.find((f) => f.key === mpKey);
        expect(mpField?.min).toBe(0.5);
        expect(mpField?.step).toBe(0.5);

        // 全图节点参数树能列出未置顶的 VAEDecodeTiled / EmptyFlux2LatentImage 参数
        const groups = extractComfyGraphParamGroups(kreaLikeGraph, inspection.contract, objectInfo);
        const vaeGroup = groups.find((g) => g.nodeId === "8");
        expect(vaeGroup?.title).toBe("Qwen VAE 解码出图");
        const tileParam = vaeGroup?.params.find((p) => p.inputKey === "tile_size");
        expect(tileParam?.pinned).toBe(false);
        expect(tileParam?.step).toBe(64);
    });

    it("compiles runtime prompt, size, uploaded reference images, workflowValues, and unpinned node:* overrides", () => {
        const { contract } = inspectComfyWorkflow(sampleImageGraph);
        const compiled = compileComfyPromptGraph(contract, {
            prompt: "cinematic portrait",
            negative: "lowres",
            width: 1280,
            height: 720,
            uploadedImages: ["uploaded_ref_01.png"],
            values: {
                steps: 28,
                cfg: 6,
                [makeNodeParamKey("4", "batch_size")]: 4,
                [makeNodeParamKey("7", "filename_prefix")]: "CustomPrefix",
            },
            randomSeed: () => 999888,
        });

        expect(compiled["2"].inputs.text).toBe("cinematic portrait");
        expect(compiled["3"].inputs.text).toBe("lowres");
        expect(compiled["4"].inputs.width).toBe(1280);
        expect(compiled["4"].inputs.height).toBe(720);
        expect(compiled["4"].inputs.batch_size).toBe(4);
        expect(compiled["5"].inputs.image).toBe("uploaded_ref_01.png");
        expect(compiled["6"].inputs.steps).toBe(28);
        expect(compiled["6"].inputs.cfg).toBe(6);
        expect(compiled["6"].inputs.seed).toBe(999888);
        expect(compiled["7"].inputs.filename_prefix).toBe("CustomPrefix");
    });

    it("distinguishes strictly required reference slots from optional multi-ref slots and prunes unused LoadImage nodes", () => {
        const wiredGraph: ComfyPromptGraph = {
            ...sampleImageGraph,
            "6": {
                ...sampleImageGraph["6"],
                inputs: { ...sampleImageGraph["6"].inputs, latent_image: ["5", 0] },
            },
        };
        // With objectInfo confirming KSampler.latent_image is required, slot 1 is strictly required
        const { contract: strictContract } = inspectComfyWorkflow(wiredGraph, {
            objectInfo: { KSampler: { input: { required: { latent_image: ["LATENT"] } } } },
        });
        expect(isWorkflowImageFieldRequired(strictContract, "image")).toBe(true);
        expect(missingWorkflowImageSlots(strictContract, 0)).toEqual(["角色参考图"]);
        expect(missingWorkflowImageSlots(strictContract, 1)).toEqual([]);
        expect(() =>
            compileComfyPromptGraph(strictContract, {
                prompt: "portrait",
                uploadedImages: [],
                requireBoundImages: true,
            }),
        ).toThrow(/invalid_params:.*角色参考图/);
        expect(compileComfyPromptGraph(strictContract, { uploadedImages: ["input.png"], requireBoundImages: true })["5"].inputs.image).toBe("input.png");

        const disabled = { ...strictContract, bindings: strictContract.bindings?.map((binding) => binding.key === "image" ? { ...binding, enabled: false } : binding) };
        expect(isWorkflowImageFieldRequired(disabled, "image")).toBe(false);
        expect(missingWorkflowImageSlots(disabled, 0)).toEqual([]);
        expect(compileComfyPromptGraph(disabled, { requireBoundImages: true })["5"].inputs.image).toBe("ref.png");

        // Multi-reference workflow without strict required ports: allows 0..N images and prunes unfilled LoadImage nodes
        const multiRefGraph: ComfyPromptGraph = {
            "1": { class_type: "LoadImage", inputs: { image: "tpl1.png" }, _meta: { title: "参考图 1" } },
            "2": { class_type: "LoadImage", inputs: { image: "tpl2.png" }, _meta: { title: "参考图 2" } },
            "3": { class_type: "ImageScaleToTotalPixels", inputs: { image: ["2", 0], megapixels: 1 } },
            "4": { class_type: "MultiRefSampler", inputs: { image1: ["1", 0], image2: ["3", 0], prompt: "scene" } },
            "5": { class_type: "SaveImage", inputs: { images: ["4", 0], filename_prefix: "out" } },
        };
        const { contract: multiContract } = inspectComfyWorkflow(multiRefGraph, {
            objectInfo: {
                ImageScaleToTotalPixels: { input: { required: { image: ["IMAGE"] } } },
                MultiRefSampler: { input: { optional: { image1: ["IMAGE"], image2: ["IMAGE"] } } },
            },
        });
        expect(isWorkflowImageFieldRequired(multiContract, "image")).toBe(false);
        expect(isWorkflowImageFieldRequired(multiContract, "image_2")).toBe(false);
        expect(missingWorkflowImageSlots(multiContract, 0)).toEqual([]);
        const compiledOne = compileComfyPromptGraph(multiContract, {
            prompt: "cinematic shot",
            uploadedImages: ["user_ref_1.png"],
            requireBoundImages: true,
        });
        expect(compiledOne["1"].inputs.image).toBe("user_ref_1.png");
        expect(compiledOne["2"]).toBeUndefined();
        expect(compiledOne["3"]).toBeUndefined();
        expect(compiledOne["4"].inputs.image2).toBeUndefined();
    });

    it("traces prompt through SamplerCustomAdvanced -> CFGGuider -> Switch/Rewriter subgraph into Text (user_prompt) and parses colon subgraph IDs", () => {
        const subgraphWorkflow: ComfyPromptGraph = {
            "12:1": { class_type: "PrimitiveStringMultiline", inputs: { value: "default plush fox prompt" }, _meta: { title: "Text (user_prompt)" } },
            "12:2": { class_type: "QwenCoRewriter", inputs: { user_prompt: ["12:1", 0], system_prompt: "rewrite carefully" }, _meta: { title: "Co-Rewriter" } },
            "12:3": { class_type: "SwitchAny", inputs: { condition: true, on_true: ["12:2", 0], on_false: ["12:1", 0] }, _meta: { title: "enable_rf switch" } },
            "12:4": { class_type: "CLIPTextEncode", inputs: { text: ["12:3", 0], clip: ["12:9", 0] } },
            "12:5": { class_type: "ConditioningZeroOut", inputs: { conditioning: ["12:4", 0] } },
            "12:6": { class_type: "CFGGuider", inputs: { positive: ["12:4", 0], negative: ["12:5", 0] } },
            "12:7": { class_type: "SamplerCustomAdvanced", inputs: { guider: ["12:6", 0], noise_seed: 47 } },
            "10": { class_type: "SaveImage", inputs: { images: ["12:7", 0], filename_prefix: "minimax_h3" } },
        };

        const inspected = inspectComfyWorkflow(subgraphWorkflow);
        const promptBinding = inspected.contract.bindings?.find((b) => b.key === "prompt");
        expect(promptBinding?.nodeId).toBe("12:1");
        expect(promptBinding?.inputKey).toBe("value");

        const compiled = compileComfyPromptGraph(inspected.contract, {
            prompt: "雨夜城市天台上的兜帽男子",
            values: { [makeNodeParamKey("12:3", "condition")]: false },
            randomSeed: () => 777777,
        });
        expect(compiled["12:1"].inputs.value).toBe("雨夜城市天台上的兜帽男子");
        expect(compiled["12:3"].inputs.condition).toBe(false);
        expect(compiled["12:7"].inputs.noise_seed).toBe(777777);

        // 模拟旧版已导入的存量工作流（bindings 中缺失 prompt），编译时自动自愈注入提示词
        const staleContract = {
            ...inspected.contract,
            fields: inspected.contract.fields.filter((f) => f.key !== "prompt"),
            bindings: (inspected.contract.bindings || []).filter((b) => b.key !== "prompt"),
        };
        const healed = compileComfyPromptGraph(staleContract, { prompt: "自动自愈的中文提示词" });
        expect(healed["12:1"].inputs.value).toBe("自动自愈的中文提示词");

        // 即使节点 values 里残留了之前手改的 node:12:1:value，也不能反盖主提示词框的新输入
        const protectedGraph = compileComfyPromptGraph(staleContract, {
            prompt: "全新的主提示词",
            values: { [makeNodeParamKey("12:1", "value")]: "上次手填的旧提示词" },
        });
        expect(protectedGraph["12:1"].inputs.value).toBe("全新的主提示词");
    });

    it("never mis-binds system_prompt as negative and heals legacy wrong prompt bindings to the real user_prompt primitive", () => {
        const h3LikeWorkflow: ComfyPromptGraph = {
            "20:1": {
                class_type: "PrimitiveStringMultiline",
                inputs: { value: "You are a caption-expansion and canvas-selection assistant." },
                _meta: { title: "String (Multiline)" },
            },
            "20:2": {
                class_type: "PrimitiveStringMultiline",
                inputs: { value: "The image is a cheerful toy-packaging poster built around a handmade plush fox" },
                _meta: { title: "String (Multiline)" },
            },
            "20:3": {
                class_type: "QwenCoRewriter",
                inputs: { system_prompt: ["20:1", 0], user_prompt: ["20:2", 0], text: "" },
                _meta: { title: "Co-Rewriter" },
            },
            "20:4": { class_type: "CLIPTextEncode", inputs: { text: ["20:3", 0], clip: ["20:9", 0] } },
            "20:5": { class_type: "ConditioningZeroOut", inputs: { conditioning: ["20:4", 0] } },
            "20:6": { class_type: "CFGGuider", inputs: { positive: ["20:4", 0], negative: ["20:5", 0] } },
            "20:7": { class_type: "SamplerCustomAdvanced", inputs: { guider: ["20:6", 0], noise_seed: 12 } },
            "10": { class_type: "SaveImage", inputs: { images: ["20:7", 0], filename_prefix: "h3" } },
        };

        const inspected = inspectComfyWorkflow(h3LikeWorkflow);
        const promptBinding = inspected.contract.bindings?.find((b) => b.key === "prompt");
        const negBinding = inspected.contract.bindings?.find((b) => b.key === "negative");
        expect(promptBinding?.nodeId).toBe("20:2");
        expect(promptBinding?.inputKey).toBe("value");
        expect(negBinding).toBeUndefined();

        // 模拟旧版本误把 prompt 绑到中间节点 20:3.text、把 negative 绑到系统提示词 20:1.value
        const legacyMisboundContract = {
            ...inspected.contract,
            bindings: [
                { key: "prompt", nodeId: "20:3", inputKey: "text", label: "提示词", enabled: true },
                { key: "negative", nodeId: "20:1", inputKey: "value", label: "负面提示词", enabled: true },
            ],
        };
        const healed = compileComfyPromptGraph(legacyMisboundContract, {
            prompt: "写实电影角色肖像，竖幅 3:4",
            negative: "lowres",
            values: { [makeNodeParamKey("20:2", "value")]: "The image is a cheerful toy-packaging poster" },
        });
        expect(healed["20:2"].inputs.value).toBe("写实电影角色肖像，竖幅 3:4");
        expect(healed["20:1"].inputs.value).toBe("You are a caption-expansion and canvas-selection assistant.");
    });
});
