import { create } from "zustand";

import type { ComfyPromptGraph } from "@/types/comfy-workflow";

type ComfySyncState = {
    syncActive: boolean;
    wsConnected: boolean;
    lastCapturedPromptId: string | null;
    lastCapturedGraph: ComfyPromptGraph | null;
    setSyncActive: (active: boolean) => void;
    setWsConnected: (connected: boolean) => void;
    recordCapture: (promptId: string, graph?: ComfyPromptGraph) => void;
    clearCapture: () => void;
};

export const useComfySyncStore = create<ComfySyncState>((set) => ({
    syncActive: false,
    wsConnected: false,
    lastCapturedPromptId: null,
    lastCapturedGraph: null,
    setSyncActive: (syncActive) => set({ syncActive }),
    setWsConnected: (wsConnected) => set({ wsConnected }),
    recordCapture: (promptId, graph) =>
        set((prev) => ({
            lastCapturedPromptId: promptId,
            lastCapturedGraph: graph ?? prev.lastCapturedGraph,
        })),
    clearCapture: () => set({ lastCapturedPromptId: null, lastCapturedGraph: null }),
}));
