import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    if (typeof globalThis.localStorage === "undefined") {
        const map = new Map<string, string>();
        (globalThis as unknown as { localStorage: Storage }).localStorage = {
            getItem: (k: string) => map.get(k) ?? null,
            setItem: (k: string, v: string) => { map.set(k, v); },
            removeItem: (k: string) => { map.delete(k); },
            clear: () => { map.clear(); },
            key: () => null,
            length: 0,
        };
    }
});

import { buildComfyUpscaleGraph, extractComfyUpscaleModels, supportsReferenceImageModel } from "./comfyui-upscale";
import { encodeChannelModel, type AiConfig } from "@/stores/use-config-store";

describe("comfyui-upscale", () => {
    it("extracts upscale models from both classic and ComfyUI v3 COMBO object_info", () => {
        const classic = {
            UpscaleModelLoader: {
                input: {
                    required: {
                        model_name: [["4x-UltraSharp.pth", "RealESRGAN_x4plus_anime_6B.pth"]],
                    },
                },
            },
        };
        expect(extractComfyUpscaleModels(classic)).toEqual(["4x-UltraSharp.pth", "RealESRGAN_x4plus_anime_6B.pth"]);

        const v3 = {
            UpscaleModelLoader: {
                input: {
                    required: {
                        model_name: ["COMBO", { options: ["4x_NMKD-Siax_200k.pth"] }],
                    },
                },
            },
        };
        expect(extractComfyUpscaleModels(v3)).toEqual(["4x_NMKD-Siax_200k.pth"]);
        expect(extractComfyUpscaleModels({})).toEqual([]);
    });

    it("builds native 4-node graph for native scale and inserts lanczos ImageScale for 2k/4k targets", () => {
        const nativeGraph = buildComfyUpscaleGraph({
            imageName: "input.png",
            modelName: "4x-UltraSharp.pth",
            target: "native",
        });
        expect(Object.keys(nativeGraph.prompt)).toEqual(["1", "2", "3", "5"]);
        expect(nativeGraph.prompt["5"].inputs.images).toEqual(["3", 0]);

        const scaledGraph = buildComfyUpscaleGraph({
            imageName: "input.png",
            modelName: "4x-UltraSharp.pth",
            target: "2k",
            sourceWidth: 1000,
            sourceHeight: 500,
        });
        expect(Object.keys(scaledGraph.prompt)).toEqual(["1", "2", "3", "4", "5"]);
        expect(scaledGraph.prompt["4"].class_type).toBe("ImageScale");
        expect(scaledGraph.prompt["4"].inputs.width).toBe(2048);
        expect(scaledGraph.prompt["4"].inputs.height).toBe(1024);
        expect(scaledGraph.prompt["5"].inputs.images).toEqual(["4", 0]);
    });

    it("blocks pure T2I ComfyUI workflows from reference-image tools while allowing img2img workflows and cloud models", () => {
        const config = {
            model: "local-comfyui:krea2",
            channels: [
                {
                    id: "local-comfyui",
                    name: "Local ComfyUI",
                    baseUrl: "http://127.0.0.1:8188",
                    apiKey: "",
                    models: [
                        {
                            id: "krea2",
                            name: "krea2",
                            capability: "image",
                            workflow: {
                                direct: true,
                                fields: [{ key: "prompt", from: "prompt", type: "string" }],
                            },
                        },
                        {
                            id: "qwen_edit",
                            name: "qwen_edit",
                            capability: "image",
                            workflow: {
                                direct: true,
                                fields: [
                                    { key: "prompt", from: "prompt", type: "string" },
                                    { key: "image_1", media: "image", type: "string" },
                                ],
                            },
                        },
                    ],
                },
                {
                    id: "cloud-ark",
                    name: "Seedream",
                    baseUrl: "https://ark.example.com",
                    apiKey: "sk-test",
                    models: [{ id: "seedream-4", name: "seedream-4", capability: "image" }],
                },
            ],
        } as unknown as AiConfig;

        expect(supportsReferenceImageModel(config, encodeChannelModel("local-comfyui", "krea2"))).toBe(false);
        expect(supportsReferenceImageModel(config, encodeChannelModel("local-comfyui", "qwen_edit"))).toBe(true);
        expect(supportsReferenceImageModel(config, encodeChannelModel("cloud-ark", "seedream-4"))).toBe(true);
    });
});
