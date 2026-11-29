import { describe, expect, it } from "vitest";

import { AGENT_COLD_START_RETRY_DELAYS_MS, planAgentReconnect } from "./agent-reconnect";

describe("planAgentReconnect", () => {
    it("retries desktop cold-start failures with increasing backoff before giving up", () => {
        const first = planAgentReconnect({ attempt: 0, isDesktop: true, wasConnected: false });
        expect(first).toEqual({
            shouldRetry: true,
            delayMs: AGENT_COLD_START_RETRY_DELAYS_MS[0],
            nextAttempt: 1,
            maxAttempts: AGENT_COLD_START_RETRY_DELAYS_MS.length,
        });

        const exhausted = planAgentReconnect({
            attempt: AGENT_COLD_START_RETRY_DELAYS_MS.length,
            isDesktop: true,
            wasConnected: false,
        });
        expect(exhausted).toEqual({
            shouldRetry: false,
            maxAttempts: AGENT_COLD_START_RETRY_DELAYS_MS.length,
        });
    });

    it("uses shorter retry budget for unconfigured browser sessions but full budget after disconnect", () => {
        expect(planAgentReconnect({ attempt: 1, isDesktop: false, wasConnected: false }).shouldRetry).toBe(true);
        expect(planAgentReconnect({ attempt: 2, isDesktop: false, wasConnected: false }).shouldRetry).toBe(false);
        expect(planAgentReconnect({ attempt: 2, isDesktop: false, wasConnected: true }).shouldRetry).toBe(true);
    });
});
