import { buildNodeGenerationContext, nodeGenerationMode } from "@/components/canvas/canvas-node-generation";
import { missingWorkflowImageSlots } from "@/domain/comfyui/workflow-compiler";
import { estimateGenerationCost } from "@/domain/cost";
import i18n from "@/i18n";
import { findChannelModelPricing, modelOptionLabel, modelWorkflowOf, useConfigStore, type AiConfig } from "@/stores/use-config-store";
import { CanvasNodeType } from "@/types/canvas";
import { buildGenerationConfig, getGenerationCount, hasResumableImageTask, hasResumableVideoTask, sourceNodeReferenceImages } from "./canvas-generation-helpers";
import type { CanvasAgentOp, CanvasAgentSnapshot } from "./canvas-agent-ops";
import { missingWorkflowFields } from "./canvas-workflow";

type GenerationOp = Extract<CanvasAgentOp, { type: "run_generation" }>;

export function reviewAgentGeneration(op: GenerationOp, snapshot: CanvasAgentSnapshot, defaults: AiConfig) {
    const node = snapshot.nodes.find((item) => item.id === op.nodeId);
    if (!node || node.metadata?.status === "loading" || node.metadata?.retryBlocked || hasResumableImageTask(node) || hasResumableVideoTask(node)) return null;

    const mode = op.mode ?? node.metadata?.generationMode ?? nodeGenerationMode(node.type);
    const config = buildGenerationConfig(defaults, node, mode);
    const prompt = op.prompt?.trim() ? op.prompt : (node.metadata?.composerContent ?? node.metadata?.prompt ?? "");
    const sourceText = mode === "text" && node.type === CanvasNodeType.Text ? node.metadata?.content?.trim() : "";
    const context = buildNodeGenerationContext(node.id, snapshot.nodes, snapshot.connections, sourceText ? i18n.t("canvas.projectPage.editTextPrompt", { source: sourceText, prompt }) : prompt);
    const workflow = modelWorkflowOf(config, config.model);
    const source = mode === "image" && config.nodeRegenerateBehavior !== "overwrite" && !(workflow && context.imageCount) ? sourceNodeReferenceImages(node) : [];
    const images = [...new Map([...source, ...context.referenceImages].map((image) => [image.id, image])).values()];
    const media = mode === "audio" ? [] : [...images, ...(mode === "video" ? [...context.referenceVideos, ...context.referenceAudios] : [])];
    const workflowFields = missingWorkflowFields(workflow, config.workflowValues?.[config.model]);
    const missingImages = mode === "image" || mode === "video" ? missingWorkflowImageSlots(workflow, images.length) : [];
    const problem = !useConfigStore.getState().isAiConfigReady(config, config.model)
        ? i18n.t("workbench.configFirst")
        : missingImages.length ? i18n.t("settingsPanels.missingWorkflowImages", { fields: missingImages.join(", ") })
        : workflowFields.length ? i18n.t("settingsPanels.workflow.requiredField", { field: workflowFields.map((key) => i18n.t(`settingsPanels.workflow.fieldLabels.${key}`, { defaultValue: key })).join("、") })
        : (mode === "text" || mode === "audio") && !context.prompt.trim() ? i18n.t("agent.siteTools.promptRequired") : "";
    const count = mode === "image" ? getGenerationCount(config.count) : mode === "text" ? getGenerationCount(String(node.metadata?.textCount || 1)) : 1;
    const parameters = {
        image: { size: config.size, quality: config.quality, background: config.background },
        video: { size: config.size, resolution: config.vquality, seconds: config.videoSeconds, videoMode: config.videoMode, generateAudio: config.videoGenerateAudio, watermark: config.videoWatermark },
        audio: { voice: config.audioVoice, format: config.audioFormat, speed: config.audioSpeed, instructions: config.audioInstructions },
        text: { reasoningEffort: config.reasoningEffort },
    }[mode];
    const cost = mode === "audio" ? null : estimateGenerationCost({ pricing: findChannelModelPricing(config, config.model), kind: mode, outputCount: count, modelId: config.model });
    return {
        nodeId: node.id, title: node.title, mode, model: modelOptionLabel(config, config.model), count, parameters, prompt: context.prompt.trim(),
        references: media.map((item) => item.name), cost, problem,
        // Keep request inputs private. Comparing strings directly avoids serializing full media data URLs.
        inputs: [config.model, mode, count, context.prompt,
            workflow ? JSON.stringify(config.workflowValues?.[config.model]) : undefined, ...Object.values(parameters),
            ...media.flatMap((item) => [item.id, item.storageKey, "dataUrl" in item ? item.dataUrl : item.url])],
    };
}

export type AgentGenerationReview = NonNullable<ReturnType<typeof reviewAgentGeneration>>;

export function matchesAgentGenerationReview(original: AgentGenerationReview, current: AgentGenerationReview | null) {
    return current?.problem === "" && original.inputs.length === current.inputs.length && original.inputs.every((input, index) => input === current.inputs[index]);
}
