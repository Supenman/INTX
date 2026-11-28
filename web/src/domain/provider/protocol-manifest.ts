export type ProtocolCapability = "text" | "image" | "video" | "audio";

export type ProtocolAuthSpec =
    | { type: "bearer"; headerName?: string; prefix?: string; extraHeaders?: Record<string, string> }
    | { type: "header"; headerName: string; prefix?: string; extraHeaders?: Record<string, string> }
    | { type: "query"; queryParam: string; extraHeaders?: Record<string, string> }
    | { type: "none"; extraHeaders?: Record<string, string> };

export type ProtocolRequestSpec = {
    method?: "POST" | "GET";
    path: string;
    contentType?: "json" | "binary";
    headers?: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: unknown;
};

export type ProtocolPollSpec = {
    method?: "GET" | "POST";
    path: string;
    headers?: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: unknown;
    intervalMs?: number;
    timeoutMs?: number;
    statusPath: string | string[];
    succeededValues: string[];
    failedValues: string[];
    pendingValues?: string[];
};

export type ProtocolResponseSpec = {
    taskIdPath?: string | string[];
    textPath?: string | string[];
    reasoningPath?: string | string[];
    imagesPath?: string | string[];
    imageUrlField?: string;
    imageBase64Field?: string;
    videoUrlPath?: string | string[];
    audioUrlPath?: string | string[];
    audioBase64Path?: string | string[];
    binaryAudio?: boolean;
    errorCodePath?: string | string[];
    errorMessagePath?: string | string[];
    /** 业务成功码（例如 0 / "0" / 200）；存在 errorCodePath 且值不在此列表内时视为业务失败。 */
    successCodes?: Array<string | number>;
};

export type ProtocolModelsSpec = {
    path: string;
    itemsPath?: string;
    idField?: string;
    labelField?: string;
};

export type ProtocolStarterModel = {
    name: string;
    label?: string;
    capability: ProtocolCapability;
};

export type ProtocolPluginManifest = {
    schemaVersion: "intx.protocol/v1";
    id: string;
    name: string;
    version: string;
    description: string;
    author?: string;
    docsUrl?: string;
    capabilities: ProtocolCapability[];
    defaultBaseUrl: string;
    defaultModels?: ProtocolStarterModel[];
    auth: ProtocolAuthSpec;
    create: ProtocolRequestSpec;
    poll?: ProtocolPollSpec;
    response: ProtocolResponseSpec;
    models?: ProtocolModelsSpec;
};

export type ProtocolManifestValidationResult =
    | { ok: true; manifest: ProtocolPluginManifest }
    | { ok: false; errors: string[] };

const VALID_CAPABILITIES = new Set<ProtocolCapability>(["text", "image", "video", "audio"]);
const VALID_AUTH_TYPES = new Set(["bearer", "header", "query", "none"]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isStringOrStringArray(value: unknown): value is string | string[] {
    if (isNonEmptyString(value)) return true;
    return Array.isArray(value) && value.length > 0 && value.every(isNonEmptyString);
}

export function validateProtocolManifest(input: unknown): ProtocolManifestValidationResult {
    const errors: string[] = [];
    if (!isRecord(input)) {
        return { ok: false, errors: ["Manifest must be a JSON object."] };
    }

    if (input.schemaVersion !== "intx.protocol/v1") {
        errors.push('schemaVersion must be "intx.protocol/v1".');
    }
    if (!isNonEmptyString(input.id) || !/^[a-z0-9][a-z0-9._-]{1,63}$/i.test(input.id.trim())) {
        errors.push("id must be 2-64 characters using letters, numbers, '.', '_' or '-'.");
    }
    if (!isNonEmptyString(input.name)) {
        errors.push("name is required.");
    }
    if (!isNonEmptyString(input.version)) {
        errors.push("version is required.");
    }
    if (typeof input.description !== "string") {
        errors.push("description must be a string.");
    }
    if (!Array.isArray(input.capabilities) || input.capabilities.length === 0 || !input.capabilities.every((cap) => typeof cap === "string" && VALID_CAPABILITIES.has(cap as ProtocolCapability))) {
        errors.push('capabilities must be a non-empty array of "text" | "image" | "video" | "audio".');
    }
    if (!isNonEmptyString(input.defaultBaseUrl) || !/^https?:\/\//i.test(input.defaultBaseUrl.trim())) {
        errors.push("defaultBaseUrl must be a valid http(s) URL.");
    }

    if (!isRecord(input.auth) || typeof input.auth.type !== "string" || !VALID_AUTH_TYPES.has(input.auth.type)) {
        errors.push('auth.type must be one of "bearer" | "header" | "query" | "none".');
    } else {
        if (input.auth.type === "header" && !isNonEmptyString(input.auth.headerName)) {
            errors.push('auth.headerName is required when auth.type is "header".');
        }
        if (input.auth.type === "query" && !isNonEmptyString(input.auth.queryParam)) {
            errors.push('auth.queryParam is required when auth.type is "query".');
        }
    }

    if (!isRecord(input.create) || !isNonEmptyString(input.create.path)) {
        errors.push("create.path is required.");
    }

    if (input.poll !== undefined) {
        if (!isRecord(input.poll)) {
            errors.push("poll must be an object when provided.");
        } else {
            if (!isNonEmptyString(input.poll.path)) errors.push("poll.path is required.");
            if (!isStringOrStringArray(input.poll.statusPath)) errors.push("poll.statusPath is required.");
            if (!Array.isArray(input.poll.succeededValues) || input.poll.succeededValues.length === 0) {
                errors.push("poll.succeededValues must be a non-empty string array.");
            }
            if (!Array.isArray(input.poll.failedValues) || input.poll.failedValues.length === 0) {
                errors.push("poll.failedValues must be a non-empty string array.");
            }
        }
    }

    if (!isRecord(input.response)) {
        errors.push("response mapping object is required.");
    }

    if (errors.length > 0) {
        return { ok: false, errors };
    }

    return { ok: true, manifest: input as ProtocolPluginManifest };
}
