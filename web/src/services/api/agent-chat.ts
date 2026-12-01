import { redactErrorDetail } from "@/domain/task/model";
import { createProviderTransport } from "@/services/api/provider-transport";
import { defaultConfig, findChannelModel, type AiConfig } from "@/stores/use-config-store";

export type NativeAgentToolSchema = { name: string; description: string; parameters: Record<string, unknown> };
export type NativeAgentToolCall = { id: string; name: string; arguments: string; thoughtSignature?: string };
export type NativeAgentMessagePart = { type: "text"; text: string } | { type: "image_url"; url: string };
export type NativeAgentMessage =
    | { role: "system"; content: string }
    | { role: "user"; content: string | NativeAgentMessagePart[] }
    | { role: "assistant"; content: string; toolCalls?: NativeAgentToolCall[] }
    | { role: "tool"; toolCallId: string; name: string; content: string };

export type NativeAgentTurnResult = {
    content: string;
    toolCalls: NativeAgentToolCall[];
    usage?: { input: number; cached: number; output: number };
};

const IDLE_STREAM_TIMEOUT_MS = 45_000;

function resolveAgentChannel(config: AiConfig, modelValue?: string) {
    const target = modelValue || config.textModel || config.model;
    const match = target ? findChannelModel(config, target) : null;
    if (match) {
        return {
            baseUrl: match.channel.baseUrl.trim().replace(/\/+$/, ""),
            apiKey: match.channel.apiKey.trim(),
            apiFormat: match.channel.apiFormat,
            proxyMode: match.channel.proxyMode,
            model: match.model.name,
        };
    }
    return {
        baseUrl: (config.baseUrl || defaultConfig.baseUrl).trim().replace(/\/+$/, ""),
        apiKey: (config.apiKey || "").trim(),
        apiFormat: config.apiFormat || "openai",
        proxyMode: config.proxyMode,
        model: target || config.model,
    };
}

function buildOpenAiChatUrl(baseUrl: string): string {
    if (baseUrl.endsWith("/chat/completions")) return baseUrl;
    if (/\/v\d+(?:alpha|beta)?$/i.test(baseUrl)) return `${baseUrl}/chat/completions`;
    return `${baseUrl}/v1/chat/completions`;
}

function buildGeminiStreamUrl(baseUrl: string, model: string): string {
    const normalized = (baseUrl || defaultConfig.baseUrl).replace(/\/+$/, "");
    const cleanModel = model.replace(/^models\//, "");
    const prefix = /\/v\d+(?:alpha|beta)?$/i.test(normalized) ? normalized : `${normalized}/v1beta`;
    return `${prefix}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
}

function safeJsonParse(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return raw;
    }
}

function toOpenAiMessages(messages: NativeAgentMessage[]) {
    return messages.map((msg) => {
        if (msg.role === "system") return { role: "system", content: msg.content };
        if (msg.role === "user") {
            if (typeof msg.content === "string") return { role: "user", content: msg.content };
            return {
                role: "user",
                content: msg.content.map((part) =>
                    part.type === "text" ? { type: "text", text: part.text } : { type: "image_url", image_url: { url: part.url } },
                ),
            };
        }
        if (msg.role === "tool") return { role: "tool", tool_call_id: msg.toolCallId, content: msg.content };
        return {
            role: "assistant",
            content: msg.content || null,
            ...(msg.toolCalls?.length
                ? { tool_calls: msg.toolCalls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: call.arguments || "{}" } })) }
                : {}),
        };
    });
}

function toGeminiPayload(messages: NativeAgentMessage[], tools: NativeAgentToolSchema[]) {
    const systemText = messages
        .filter((msg): msg is Extract<NativeAgentMessage, { role: "system" }> => msg.role === "system")
        .map((msg) => msg.content)
        .filter(Boolean)
        .join("\n\n");

    const contents: Array<{ role: "user" | "model"; parts: unknown[] }> = [];
    for (const msg of messages) {
        if (msg.role === "system") continue;
        if (msg.role === "user") {
            const parts =
                typeof msg.content === "string"
                    ? [{ text: msg.content }]
                    : msg.content.map((part) => {
                          if (part.type === "text") return { text: part.text };
                          const match = part.url.match(/^data:([^;,]+);base64,(.+)$/);
                          return match ? { inlineData: { mimeType: match[1], data: match[2] } } : { fileData: { fileUri: part.url, mimeType: "image/png" } };
                      });
            contents.push({ role: "user", parts });
        } else if (msg.role === "assistant") {
            const parts: unknown[] = [];
            if (msg.content) parts.push({ text: msg.content });
            for (const call of msg.toolCalls || []) {
                const parsedArgs = safeJsonParse(call.arguments || "{}");
                parts.push({
                    functionCall: { name: call.name, args: parsedArgs && typeof parsedArgs === "object" && !Array.isArray(parsedArgs) ? parsedArgs : {} },
                    ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
                });
            }
            if (parts.length) contents.push({ role: "model", parts });
        } else if (msg.role === "tool") {
            const responsePart = { functionResponse: { name: msg.name, response: { result: safeJsonParse(msg.content) } } };
            const prev = contents[contents.length - 1];
            if (prev && prev.role === "user" && prev.parts.every((p) => typeof p === "object" && p !== null && "functionResponse" in p)) {
                prev.parts.push(responsePart);
            } else {
                contents.push({ role: "user", parts: [responsePart] });
            }
        }
    }

    return {
        contents,
        ...(systemText ? { systemInstruction: { parts: [{ text: systemText }] } } : {}),
        ...(tools.length
            ? {
                  tools: [{ functionDeclarations: tools.map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters })) }],
                  toolConfig: { functionCallingConfig: { mode: "AUTO" } },
              }
            : {}),
    };
}

async function consumeSseWithIdleTimeout(
    body: ReadableStream<Uint8Array>,
    onLine: (line: string) => void,
    signal?: AbortSignal,
) {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
        let timer: ReturnType<typeof setTimeout> | null = null;
        const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("模型响应流超时无输出，已自动中断，请重试。")), IDLE_STREAM_TIMEOUT_MS);
        });
        const onAbort = () => {
            void reader.cancel().catch(() => undefined);
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        try {
            const { done, value } = await Promise.race([reader.read(), timeoutPromise]);
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            lines.forEach(onLine);
        } finally {
            if (timer) clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
        }
    }
    const tail = buffer + decoder.decode();
    if (tail.trim()) onLine(tail);
}

async function requestGeminiAgentTurn(
    resolved: ReturnType<typeof resolveAgentChannel>,
    messages: NativeAgentMessage[],
    tools: NativeAgentToolSchema[],
    options?: { signal?: AbortSignal; onDelta?: (delta: string) => void },
): Promise<NativeAgentTurnResult> {
    const transport = createProviderTransport(resolved.proxyMode);
    const response = await transport.stream({
        method: "POST",
        url: buildGeminiStreamUrl(resolved.baseUrl, resolved.model),
        headers: { "Content-Type": "application/json", "x-goog-api-key": resolved.apiKey },
        body: JSON.stringify(toGeminiPayload(messages, tools)),
        signal: options?.signal,
    });
    if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(`模型请求失败 (HTTP ${response.status})${errText ? `: ${redactErrorDetail(errText, 800)}` : ""}`);
    }

    let content = "";
    const toolCalls: NativeAgentToolCall[] = [];
    let usage: NativeAgentTurnResult["usage"];

    if (response.body) {
        await consumeSseWithIdleTimeout(
            response.body,
            (rawLine) => {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) return;
                const data = line.slice(5).trim();
                if (!data || data === "[DONE]") return;
                try {
                    const payload = JSON.parse(data) as {
                        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thoughtSignature?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }> } }>;
                        usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number };
                    };
                    if (payload.usageMetadata) {
                        usage = {
                            input: payload.usageMetadata.promptTokenCount || 0,
                            cached: payload.usageMetadata.cachedContentTokenCount || 0,
                            output: payload.usageMetadata.candidatesTokenCount || 0,
                        };
                    }
                    for (const part of payload.candidates?.[0]?.content?.parts || []) {
                        if (part.text) {
                            content += part.text;
                            options?.onDelta?.(part.text);
                        }
                        if (part.functionCall?.name) {
                            toolCalls.push({
                                id: `gem-call-${toolCalls.length + 1}-${Date.now()}`,
                                name: part.functionCall.name,
                                arguments: JSON.stringify(part.functionCall.args || {}),
                                thoughtSignature: part.thoughtSignature,
                            });
                        }
                    }
                } catch {
                    // Ignore partial SSE lines.
                }
            },
            options?.signal,
        );
    }
    return { content, toolCalls, usage };
}

async function requestOpenAiAgentTurn(
    resolved: ReturnType<typeof resolveAgentChannel>,
    messages: NativeAgentMessage[],
    tools: NativeAgentToolSchema[],
    options?: { signal?: AbortSignal; onDelta?: (delta: string) => void },
): Promise<NativeAgentTurnResult> {
    const transport = createProviderTransport(resolved.proxyMode);
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
    if (resolved.apiKey) headers.Authorization = `Bearer ${resolved.apiKey}`;

    const body: Record<string, unknown> = {
        model: resolved.model,
        messages: toOpenAiMessages(messages),
        stream: true,
        stream_options: { include_usage: true },
        ...(tools.length
            ? {
                  tools: tools.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters } })),
                  tool_choice: "auto",
              }
            : {}),
    };

    const response = await transport.stream({
        method: "POST",
        url: buildOpenAiChatUrl(resolved.baseUrl),
        headers,
        body: JSON.stringify(body),
        signal: options?.signal,
    });
    if (!response.ok) {
        const errText = await response.text().catch(() => "");
        throw new Error(`模型请求失败 (HTTP ${response.status})${errText ? `: ${redactErrorDetail(errText, 800)}` : ""}`);
    }

    let content = "";
    let usage: NativeAgentTurnResult["usage"];
    const toolCallMap = new Map<number, NativeAgentToolCall>();

    if (response.body) {
        await consumeSseWithIdleTimeout(
            response.body,
            (rawLine) => {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) return;
                const data = line.slice(5).trim();
                if (!data || data === "[DONE]") return;
                try {
                    const payload = JSON.parse(data) as {
                        choices?: Array<{ delta?: { content?: string; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> } }>;
                        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
                    };
                    if (payload.usage) {
                        usage = {
                            input: payload.usage.prompt_tokens || 0,
                            cached: payload.usage.prompt_tokens_details?.cached_tokens || 0,
                            output: payload.usage.completion_tokens || 0,
                        };
                    }
                    const delta = payload.choices?.[0]?.delta;
                    if (delta?.content) {
                        content += delta.content;
                        options?.onDelta?.(delta.content);
                    }
                    for (const tc of delta?.tool_calls || []) {
                        const idx = tc.index ?? 0;
                        const existing = toolCallMap.get(idx) || { id: tc.id || `call_${idx}_${Date.now()}`, name: "", arguments: "" };
                        if (tc.id) existing.id = tc.id;
                        if (tc.function?.name) existing.name += tc.function.name;
                        if (tc.function?.arguments) existing.arguments += tc.function.arguments;
                        toolCallMap.set(idx, existing);
                    }
                } catch {
                    // Ignore partial SSE lines.
                }
            },
            options?.signal,
        );
    }

    const toolCalls = Array.from(toolCallMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, call]) => call)
        .filter((call) => Boolean(call.name));

    return { content, toolCalls, usage };
}

/** 原生内置 Agent 单轮模型调用（支持 OpenAI 兼容 Chat Completions 与 Gemini SSE 流式 Function Calling）。 */
export async function requestNativeAgentTurn(
    config: AiConfig,
    modelValue: string,
    messages: NativeAgentMessage[],
    tools: NativeAgentToolSchema[],
    options?: { signal?: AbortSignal; onDelta?: (delta: string) => void },
): Promise<NativeAgentTurnResult> {
    const resolved = resolveAgentChannel(config, modelValue);
    if (!resolved.model) throw new Error("请先在左下角或设置中选择一个可用的文本模型。");
    if (!resolved.apiKey && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(resolved.baseUrl)) {
        throw new Error("当前模型渠道尚未配置 API Key，请先在「模型配置」中补齐。");
    }
    return resolved.apiFormat === "gemini"
        ? requestGeminiAgentTurn(resolved, messages, tools, options)
        : requestOpenAiAgentTurn(resolved, messages, tools, options);
}
