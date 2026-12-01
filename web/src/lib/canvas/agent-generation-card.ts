import type { CanvasGenerationMode } from "@/types/canvas";
import type { AgentGenerationReview } from "./agent-generation-review";

export type CanvasGenerationOutcome =
    | { status: "success"; preview?: { storageKey?: string; url: string }; partial?: boolean }
    | { status: "error"; error: string }
    | { status: "stopped" };

export type CanvasGenerateNode = (
    nodeId: string, mode: CanvasGenerationMode, prompt: string,
    observer?: { onTarget: (id: string) => void; onSettled: (outcome: CanvasGenerationOutcome) => void },
) => Promise<void>;

export type AgentGenerationCardState =
    | { status: "pending"; review: AgentGenerationReview; revision: number }
    | ({ title: string; targetId?: string } & ({ status: "running" | "canceled" | "expired" } | CanvasGenerationOutcome));
