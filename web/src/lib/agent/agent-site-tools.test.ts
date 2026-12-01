import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    addAsset: vi.fn(() => 'asset-1'),
    confirmSave: vi.fn(),
    updateConfig: vi.fn(),
}));

vi.mock('@/i18n', () => ({ default: { t: (key: string) => key } }));
vi.mock('@/services/image-storage', () => ({ uploadImage: vi.fn() }));
vi.mock('@/components/image-settings-panel', () => ({ imageAspectOptions: [], imageQualityOptions: [], imageScaleOptions: [] }));
vi.mock('@/components/video-settings-panel', () => ({ videoResolutionOptions: [], videoSecondsRange: [1, 10], videoSizeOptions: [] }));
vi.mock('@/stores/use-asset-store', () => ({ useAssetStore: { getState: () => ({ addAsset: mocks.addAsset, confirmSave: mocks.confirmSave }) } }));
vi.mock('@/stores/canvas/use-canvas-store', () => ({ useCanvasStore: { getState: () => ({}) } }));
vi.mock('@/stores/use-config-store', () => ({
    useConfigStore: { getState: () => ({ config: { channels: [] }, updateConfig: mocks.updateConfig }) },
    modelOptionLabel: vi.fn(),
    modelOptionName: vi.fn(),
    normalizeModelOptionValue: vi.fn(),
    selectableModelsByCapability: vi.fn(() => []),
}));

import { runSiteTool } from './agent-site-tools';
import type { AgentCanvasContext } from '@/stores/use-agent-store';
import { CanvasNodeType } from '@/types/canvas';

const navigate = vi.fn() as never;

describe('Agent 素材工具确认边界', () => {
    it('assets_add 只在素材事务确认后返回成功', async () => {
        mocks.confirmSave.mockResolvedValueOnce(undefined);
        await expect(runSiteTool('assets_add', { kind: 'text', title: '素材', content: '内容' }, navigate)).resolves.toMatchObject({ ok: true, id: 'asset-1' });
        expect(mocks.confirmSave).toHaveBeenCalledTimes(1);
    });

    it('素材事务失败时不返回成功', async () => {
        mocks.confirmSave.mockRejectedValueOnce(new Error('fixture write failed'));
        await expect(runSiteTool('assets_add', { kind: 'text', title: '素材', content: '内容' }, navigate)).rejects.toThrow('agent.siteTools.assetSaveFailed');
    });
});

describe('Agent 工作台兼容工具', () => {
    it.each([
        ['workbench_image_generate', { count: 2 }, { count: 2 }],
        ['workbench_video_generate', { resolution: '720', generateAudio: false }, { vquality: '720', generateAudio: 'false' }],
    ] as const)('%s 只请求当前画布审批', async (tool, params, metadata) => {
        const snapshot = { projectId: 'p1', title: '测试画布', nodes: [], connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 } };
        const applyOps = vi.fn<AgentCanvasContext['applyOps']>((ops) => ({ ...snapshot, pendingGenerationNodeIds: (ops ?? []).flatMap((op) => op.type === 'run_generation' ? [op.nodeId] : []) }));
        const result = await runSiteTool(tool, { prompt: '肖像', model: 'fixture', size: '3:4', ...params }, navigate, { canvasContext: { snapshot, applyOps, canUndo: false, undoOps: () => null } });
        expect(result).toMatchObject({ projectId: 'p1', started: false, awaitingConfirmation: true });
        expect(applyOps).toHaveBeenCalledWith([expect.objectContaining({ type: 'add_node', metadata: expect.objectContaining({ size: '3:4', model: 'fixture', ...metadata }) }), expect.objectContaining({ type: 'run_generation' })]);
        expect(mocks.updateConfig).not.toHaveBeenCalled();
    });

    it('requires an open canvas before requesting approval', async () => {
        await expect(runSiteTool('workbench_image_generate', { prompt: 'test' }, navigate)).rejects.toThrow('agent.runtime.openCanvasFirst');
    });

    it('reports a pending review separately from upstream generation', async () => {
        const snapshot = {
            projectId: 'p1', title: '测试画布', connections: [], selectedNodeIds: [], viewport: { x: 0, y: 0, k: 1 },
            nodes: [{ id: 'n1', title: '肖像', type: CanvasNodeType.Image, position: { x: 0, y: 0 }, width: 320, height: 320, metadata: { status: 'idle' as const } }],
        };
        const canvasContext = { snapshot, isGenerationPending: (id: string) => id === 'n1', applyOps: () => snapshot, canUndo: false, undoOps: () => null };
        await expect(runSiteTool('generation_get_status', { scope: 'image', nodeIds: ['n1'] }, navigate, { canvasContext })).resolves.toMatchObject({
            summary: { awaiting_confirmation: 1, running: 0 }, tasks: [{ id: 'n1', status: 'awaiting_confirmation' }],
        });
    });
});
