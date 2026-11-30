export const AGENT_COLD_START_RETRY_DELAYS_MS = [800, 1400, 2200, 3500, 5000] as const;

export type AgentReconnectDecision =
    | { shouldRetry: true; delayMs: number; nextAttempt: number; maxAttempts: number }
    | { shouldRetry: false; maxAttempts: number };

/**
 * Decide whether the frontend should automatically retry connecting to the local canvas-agent sidecar.
 * Desktop cold starts often spawn the Node sidecar asynchronously (1-4s), so failing permanently on
 * the very first ECONNREFUSED creates false "connection failed" errors.
 */
export function planAgentReconnect(params: {
    attempt: number;
    isDesktop: boolean;
    wasConnected: boolean;
}): AgentReconnectDecision {
    const maxAttempts = params.wasConnected
        ? AGENT_COLD_START_RETRY_DELAYS_MS.length
        : params.isDesktop
          ? AGENT_COLD_START_RETRY_DELAYS_MS.length
          : 2;
    if (params.attempt >= maxAttempts) {
        return { shouldRetry: false, maxAttempts };
    }
    const delayMs = AGENT_COLD_START_RETRY_DELAYS_MS[Math.min(params.attempt, AGENT_COLD_START_RETRY_DELAYS_MS.length - 1)];
    return {
        shouldRetry: true,
        delayMs,
        nextAttempt: params.attempt + 1,
        maxAttempts,
    };
}

export function createAgentEventStream(params: {
    url: string;
    isDesktop: boolean;
    onHello: (event: MessageEvent, close: () => void) => void;
    onAgentEvent: (event: MessageEvent) => void;
    onToolCall?: (event: MessageEvent) => void;
    onRetrying: (attempt: number, maxAttempts: number) => void;
    onExhausted: () => void;
}): () => void {
    let disposed = false;
    let activeSource: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;
    let hadConnectedOnce = false;

    const openStream = () => {
        if (disposed) return;
        activeSource?.close();
        const source = new EventSource(params.url);
        activeSource = source;

        source.addEventListener("hello", (event) => {
            if (disposed || activeSource !== source) return;
            retryAttempt = 0;
            hadConnectedOnce = true;
            params.onHello(event as MessageEvent, () => source.close());
        });

        source.addEventListener("agent_event", (event) => {
            if (disposed || activeSource !== source) return;
            params.onAgentEvent(event as MessageEvent);
        });

        source.addEventListener("tool_call", (event) => {
            if (disposed || activeSource !== source) return;
            params.onToolCall?.(event as MessageEvent);
        });

        source.onerror = () => {
            if (disposed || activeSource !== source) return;
            source.close();
            const plan = planAgentReconnect({
                attempt: retryAttempt,
                isDesktop: params.isDesktop,
                wasConnected: hadConnectedOnce,
            });
            if (plan.shouldRetry) {
                retryAttempt = plan.nextAttempt;
                params.onRetrying(plan.nextAttempt, plan.maxAttempts);
                retryTimer = setTimeout(openStream, plan.delayMs);
                return;
            }
            params.onExhausted();
        };
    };

    openStream();
    return () => {
        disposed = true;
        if (retryTimer) clearTimeout(retryTimer);
        activeSource?.close();
    };
}
