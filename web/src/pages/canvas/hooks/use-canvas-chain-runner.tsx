import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { flushSync } from "react-dom";
import type { App } from "antd";
import type { TFunction } from "i18next";

import { buildNodeGenerationContext, buildNodeResponseMessages, hydrateNodeGenerationContext } from "@/components/canvas/canvas-node-generation";
import { estimateGenerationCost } from "@/domain/cost";
import { chainStepDisposition, orderUpstreamChains } from "@/domain/node/chain";
import { confirmedOps, planAgentOps } from "@/lib/canvas/agent-permissions";
import { buildGenerationConfig, getGenerationCount } from "@/lib/canvas/canvas-generation-helpers";
import { fitNodeSize } from "@/lib/canvas/canvas-node-size";
import { applyGeneratedVideo } from "@/lib/canvas/canvas-project-helpers";
import { generateNodeImages } from "@/lib/canvas/comfy-image-runner";
import { requestImageQuestion } from "@/services/api/image";
import { createVideoGenerationTask, storeGeneratedVideo, waitForVideoGenerationTask } from "@/services/api/video";
import { browserTaskLog, useTaskLogStore } from "@/services/generation";
import { runChainSteps, type ChainRunStep } from "@/services/generation/run-chain";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { findChannelModelPricing, modelOptionLabel, resolveModelRequestConfig, resolveModelScript, useConfigStore, type AiConfig } from "@/stores/use-config-store";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData } from "@/types/canvas";

const NODE_STATUS_LOADING = "loading" as const;
const NODE_STATUS_SUCCESS = "success" as const;
const NODE_STATUS_ERROR = "error" as const;

type MessageInstance = ReturnType<typeof App.useApp>["message"];
type ModalInstance = ReturnType<typeof App.useApp>["modal"];

export type UseCanvasChainRunnerParams = {
    projectId: string;
    effectiveConfig: AiConfig;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    connectionsRef: MutableRefObject<CanvasConnection[]>;
    selectedNodeIdsRef: MutableRefObject<Set<string>>;
    generationRequestsRef: MutableRefObject<Map<string, unknown>>;
    chainRunRef: MutableRefObject<AbortController | null>;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    loadTaskLog: () => Promise<void>;
    message: MessageInstance;
    modal: ModalInstance;
    t: TFunction;
};

/**
 * 画布上游链路预览与批量按序执行 Hook。
 * 从 `project.tsx` 抽出以降低画布主页面复杂度，保持行为与并发锁完全一致。
 */
export function useCanvasChainRunner({
    projectId,
    effectiveConfig,
    nodesRef,
    connectionsRef,
    selectedNodeIdsRef,
    generationRequestsRef,
    chainRunRef,
    setNodes,
    loadTaskLog,
    message,
    modal,
    t,
}: UseCanvasChainRunnerParams) {
    const previewChain = async () => {
        if (chainRunRef.current) return;
        const ids = selectedNodeIdsRef.current;
        const endIds = nodesRef.current.filter((node) => ids.has(node.id)).map((node) => node.id);
        if (!endIds.length) return;
        const path = window.location.pathname;
        await loadTaskLog();
        if (window.location.pathname !== path || endIds.some((id) => !selectedNodeIdsRef.current.has(id))) return;
        const log = useTaskLogStore.getState();
        if (log.loadError || !log.hydrated) {
            message.error(t("canvas.chain.ledgerUnavailable"));
            return;
        }
        const currentNodes = nodesRef.current;
        const groups = new Set(currentNodes.filter((node) => node.type === CanvasNodeType.Group).map((node) => node.id));
        const connections = connectionsRef.current;
        const edges = [
            ...connections,
            ...currentNodes.flatMap((node) =>
                node.metadata?.groupId && groups.has(node.metadata.groupId) ? [{ fromNodeId: node.id, toNodeId: node.metadata.groupId }] : [],
            ),
        ];
        const chain = orderUpstreamChains(currentNodes, edges, endIds);
        if (!chain.ok) {
            message.warning(t(`canvas.chain.${chain.issue}`));
            return;
        }
        const totals = new Map<string, number>();
        const steps: (ChainRunStep & { node: CanvasNodeData; config: AiConfig })[] = [];
        let unknown = 0;
        const rows = chain.nodes.map((node) => {
            const meta = node.metadata;
            const matches = (task: { nodeId: string | null; upstreamRef: string | null }) =>
                task.nodeId === node.id || Boolean(meta?.videoTaskId && meta.videoTaskId === task.upstreamRef);
            const lastTask = log.tasks.filter(matches).reduce<(typeof log.tasks)[number] | undefined>(
                (latest, task) => (!latest || task.createdAt > latest.createdAt ? task : latest),
                undefined,
            );
            const unresolved = Object.values(log.unsaved).some(({ desired, evidence }) => matches(desired) || matches(evidence));
            const state =
                unresolved ||
                meta?.retryBlocked ||
                (meta?.videoTaskId && !meta.content) ||
                (meta?.status === NODE_STATUS_ERROR && !lastTask) ||
                (lastTask && log.pendingCommits[lastTask.id]) ||
                meta?.status === NODE_STATUS_LOADING ||
                generationRequestsRef.current.has(node.id)
                    ? "blocked"
                    : chainStepDisposition(Boolean(meta?.content?.trim() || node.type === CanvasNodeType.Group), lastTask);
            if (state !== "generate") return { node, state };

            const kind = node.type;
            if (kind !== CanvasNodeType.Image && kind !== CanvasNodeType.Video && kind !== CanvasNodeType.Text) {
                return { node, state: "unsupported" };
            }
            const mode = kind === CanvasNodeType.Image ? "image" : kind === CanvasNodeType.Video ? "video" : "text";
            const config = buildGenerationConfig(effectiveConfig, node, mode);
            if (!useConfigStore.getState().isAiConfigReady(config, config.model)) return { node, state: "configuration" };
            const count = mode === "image" ? getGenerationCount(config.count) : mode === "text" ? getGenerationCount(String(meta?.textCount || 1)) : 1;
            if (count !== 1 || resolveModelScript(config, config.model)) return { node, state: "unsupported" };
            const prompt = meta?.inputPrompt ?? meta?.prompt ?? "";
            steps.push({
                node,
                config,
                nodeId: node.id,
                params: {
                    kind: mode,
                    prompt,
                    model: config.model,
                    count,
                    inputAssetIds: [],
                    providerId: resolveModelRequestConfig(config, config.model).apiFormat,
                    extras: { chainStep: true },
                },
            });
            const pricing = findChannelModelPricing(config, config.model);
            const cost = mode === "text" ? null : estimateGenerationCost({ pricing, kind: mode, outputCount: count, modelId: config.model });
            if (cost) totals.set(cost.currency, (totals.get(cost.currency) ?? 0) + cost.amount);
            else unknown += 1;
            return { node, state, model: modelOptionLabel(config, config.model) };
        });
        const numberFormat = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 });
        const price = [...totals].map(([currency, amount]) => `${currency} ${numberFormat.format(amount)}`).join(" + ");
        const permission = planAgentOps(
            steps.map(({ nodeId, params }) => ({
                type: "run_generation",
                nodeId,
                mode: params.kind,
                prompt: params.prompt,
            })),
            "automatic",
        );
        const approvedIds = new Set(confirmedOps(permission).flatMap((op) => (op.type === "run_generation" ? [op.nodeId] : [])));
        const runnable = steps.length > 0 && approvedIds.size === steps.length && rows.every(({ state }) => state === "generate" || state === "reuse");
        const content = (
            <div className="space-y-3">
                <p>{t("canvas.chain.ordered")}</p>
                <ol className="max-h-[45vh] list-decimal space-y-1 overflow-y-auto pl-5">
                    {rows.map(({ node, state, model }) => (
                        <li key={node.id} className="break-words">
                            <strong>{node.title}</strong> · {t(`canvas.chain.${state}`)}
                            {model ? ` · ${model}` : ""}
                        </li>
                    ))}
                </ol>
                {price ? <p>{t("canvas.chain.estimate", { price })}</p> : null}
                {unknown ? <p>{t("canvas.chain.unknown", { count: unknown })}</p> : null}
            </div>
        );
        if (!runnable) {
            modal.info({ title: t("canvas.chain.preview"), width: 520, content });
            return;
        }
        let activeController: AbortController | undefined;
        const dialog = modal.confirm({
            title: t("canvas.chain.preview"),
            width: 520,
            content,
            okText: t("canvas.chain.run"),
            mask: { closable: false },
            keyboard: false,
            onCancel: () => activeController?.abort(),
            onOk: async () => {
                if (chainRunRef.current) return;
                const controller = new AbortController();
                activeController = controller;
                chainRunRef.current = controller;
                const expected = new Map(chain.nodes.map((node) => [node.id, node]));
                function check() {
                    controller.signal.throwIfAborted();
                    if (
                        window.location.pathname !== path ||
                        generationRequestsRef.current.size ||
                        connectionsRef.current !== connections ||
                        [...expected].some(([id, node]) => nodesRef.current.find((current) => current.id === id) !== node)
                    ) {
                        throw new Error(t("canvas.chain.changed"));
                    }
                }
                async function saveNode(id: string, update: (node: CanvasNodeData) => CanvasNodeData) {
                    check();
                    const updated = update(expected.get(id)!);
                    const next = nodesRef.current.map((node) => (node.id === id ? updated : node));
                    expected.set(id, updated);
                    flushSync(() => setNodes(next));
                    const store = useCanvasStore.getState();
                    if (store.openProject(projectId)?.nodes !== next) store.updateProject(projectId, { nodes: next });
                    await store.confirmSave();
                }
                async function saveResult(id: string, update: (node: CanvasNodeData) => CanvasNodeData) {
                    await saveNode(id, (node) => {
                        const next = update(node);
                        return { ...next, metadata: { ...next.metadata, retryBlocked: undefined, errorDetails: undefined } };
                    });
                }
                const run = async () => {
                    check();
                    await useCanvasStore.getState().confirmSave();
                    const result = await runChainSteps({
                        steps: steps.filter(({ nodeId }) => approvedIds.has(nodeId)),
                        log: browserTaskLog,
                        check,
                        onProgress: (completed) => dialog.update({ title: t("canvas.chain.progress", { completed, total: steps.length }) }),
                        prepare: async ({ nodeId, params, config }) => {
                            const context = await hydrateNodeGenerationContext(buildNodeGenerationContext(nodeId, nodesRef.current, connections, params.prompt));
                            check();
                            if (!context.prompt.trim() && !context.imageCount && !context.videoCount && !context.audioCount) {
                                throw new Error(t("canvas.chain.missingInput"));
                            }
                            return async () => {
                                await saveNode(nodeId, (node) => ({
                                    ...node,
                                    metadata: { ...node.metadata, status: NODE_STATUS_LOADING, retryBlocked: true },
                                }));
                                check();
                                const options = { signal: controller.signal };
                                if (params.kind === "image") {
                                    const generated = await generateNodeImages(config, context.prompt, context.referenceImages, controller.signal, (taskId) =>
                                        saveNode(nodeId, (node) => ({
                                            ...node,
                                            metadata: { ...node.metadata, imageTaskId: taskId, model: config.model, status: NODE_STATUS_LOADING },
                                        })),
                                    );
                                    await saveResult(nodeId, (node) => {
                                        const dimensions = fitNodeSize(generated.first.width, generated.first.height, node.width, node.height);
                                        return { ...node, ...dimensions, metadata: { ...node.metadata, ...generated.metadataPatch, model: config.model } };
                                    });
                                } else if (params.kind === "video") {
                                    const task = await createVideoGenerationTask(config, context.prompt, context.referenceImages, {
                                        ...options,
                                        videos: context.referenceVideos,
                                        audios: context.referenceAudios,
                                    });
                                    const { provider } = task;
                                    if (provider !== "plugin")
                                        await saveNode(nodeId, (node) => ({
                                            ...node,
                                            metadata: { ...node.metadata, videoTaskId: task.id, videoTaskProvider: provider, model: config.model, status: NODE_STATUS_LOADING },
                                        }));
                                    const video = await storeGeneratedVideo(await waitForVideoGenerationTask(config, task, options));
                                    if (!video.storageKey) throw new Error(t("apiErrors.videoDownloadFailed"));
                                    await saveResult(nodeId, (node) => applyGeneratedVideo(node, video, { model: config.model }));
                                } else {
                                    const answer = await requestImageQuestion(config, buildNodeResponseMessages(context), () => {}, options);
                                    if (!answer.trim() || answer === t("apiErrors.noContent")) throw new Error(t("apiErrors.noContent"));
                                    await saveResult(nodeId, (node) => ({
                                        ...node,
                                        metadata: { ...node.metadata, content: answer, status: NODE_STATUS_SUCCESS, model: config.model },
                                    }));
                                }
                            };
                        },
                    });
                    if (result.ok) message.success(t("canvas.chain.finished", { count: result.completed }));
                    else {
                        const title = expected.get(result.nodeId)?.title ?? result.nodeId;
                        const detail = result.error instanceof Error ? result.error.message : String(result.error);
                        const node = expected.get(result.nodeId);
                        if (node?.metadata?.retryBlocked) {
                            await saveNode(node.id, (item) => ({
                                ...item,
                                metadata: { ...item.metadata, status: NODE_STATUS_ERROR, errorDetails: detail },
                            })).catch(() => {
                                /* 保留已落盘的拦截状态，避免误重发。 */
                            });
                        }
                        message.error(t("canvas.chain.stopped", { title, detail }));
                    }
                };
                try {
                    if (navigator.locks) {
                        await navigator.locks.request(`intx-chain-${projectId}`, { ifAvailable: true }, async (lock) => {
                            if (!lock) throw new Error(t("canvas.chain.busy"));
                            await run();
                        });
                    } else await run();
                } catch (error) {
                    message.error(error instanceof Error ? error.message : String(error));
                } finally {
                    chainRunRef.current = null;
                }
            },
        });
    };

    return { previewChain };
}
