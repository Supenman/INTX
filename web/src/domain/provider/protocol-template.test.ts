import { describe, expect, it } from "vitest";

import { validateProtocolManifest } from "./protocol-manifest";
import { evaluateTemplate, extractProtocolError, extractProtocolResult, getByPath, renderStringTemplate } from "./protocol-template";

describe("protocol-manifest validation", () => {
    it("accepts a valid declarative protocol manifest", () => {
        const result = validateProtocolManifest({
            schemaVersion: "intx.protocol/v1",
            id: "anthropic-messages",
            name: "Anthropic Messages",
            version: "1.0.0",
            description: "Claude Messages API",
            capabilities: ["text"],
            defaultBaseUrl: "https://api.anthropic.com",
            auth: { type: "header", headerName: "x-api-key", extraHeaders: { "anthropic-version": "2023-06-01" } },
            create: { method: "POST", path: "/v1/messages", body: { model: { $ref: "request.model" } } },
            response: { textPath: "content.*.text" },
        });
        expect(result.ok).toBe(true);
    });

    it("rejects malformed manifests with actionable field errors", () => {
        const result = validateProtocolManifest({
            schemaVersion: "wrong",
            id: "x",
            capabilities: [],
            defaultBaseUrl: "ftp://bad",
            auth: { type: "header" },
        });
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.length).toBeGreaterThanOrEqual(4);
        }
    });
});

describe("protocol-template evaluator", () => {
    it("supports path lookup with wildcards and string interpolation", () => {
        const payload = { content: [{ type: "text", text: "Hello " }, { type: "text", text: "INTX" }] };
        expect(getByPath(payload, "content.*.text")).toEqual(["Hello ", "INTX"]);
        expect(renderStringTemplate("/v1/tasks/{{taskId}}?model={{model}}", { taskId: "a/b", model: "kling-v2" }, true)).toBe(
            "/v1/tasks/a%2Fb?model=kling-v2",
        );
    });

    it("evaluates $filter, $map, $omitEmpty, $coalesce, $if, and $stripDataUrl", () => {
        const template = {
            model: { $ref: "request.model" },
            max_tokens: { $coalesce: [{ $ref: "request.maxTokens" }, 4096] },
            system: { $omitEmpty: { $ref: "request.systemPrompt" } },
            image: { $stripDataUrl: { $ref: "request.images.0" } },
            duration: { $number: { $ref: "request.params.seconds" } },
            mode: {
                $if: {
                    test: { $gt: [{ $ref: "request.images.length" }, 0] },
                    then: "img2vid",
                    else: "txt2vid",
                },
            },
            messages: {
                $map: {
                    from: {
                        $filter: {
                            from: { $ref: "request.messages" },
                            as: "m",
                            where: { $ne: [{ $ref: "m.role" }, "system"] },
                        },
                    },
                    as: "m",
                    in: { role: { $ref: "m.role" }, content: { $ref: "m.content" } },
                },
            },
        };

        const rendered = evaluateTemplate(template, {
            request: {
                model: "claude-sonnet-4-20250514",
                systemPrompt: "",
                images: ["data:image/png;base64,AAAA"],
                params: { seconds: "5" },
                messages: [
                    { role: "system", content: "be concise" },
                    { role: "user", content: "hi" },
                ],
            },
        });

        expect(rendered).toEqual({
            model: "claude-sonnet-4-20250514",
            max_tokens: 4096,
            image: "AAAA",
            duration: 5,
            mode: "img2vid",
            messages: [{ role: "user", content: "hi" }],
        });
    });

    it("extracts business errors and multi-modal results cleanly", () => {
        expect(
            extractProtocolError(
                { code: 1004, message: "Insufficient balance" },
                { errorCodePath: "code", errorMessagePath: "message", successCodes: [0] },
            ),
        ).toBe("1004: Insufficient balance");

        expect(
            extractProtocolError(
                { code: 0, data: { task_id: "t1" } },
                { errorCodePath: "code", errorMessagePath: "message", successCodes: [0] },
            ),
        ).toBeNull();

        expect(
            extractProtocolResult(
                { data: { images: [{ url: "https://cdn.example.com/1.png" }, { b64_json: "BBBB" }] } },
                "image",
                { imagesPath: "data.images", imageUrlField: "url", imageBase64Field: "b64_json" },
            ),
        ).toEqual({
            images: ["https://cdn.example.com/1.png", "data:image/png;base64,BBBB"],
        });
    });
});
