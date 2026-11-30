export type WorkflowValue = string | number | boolean;
export type WorkflowValues = Record<string, Record<string, WorkflowValue>>;

export type ComfyPromptNode = {
    class_type: string;
    inputs: Record<string, unknown>;
    _meta?: { title?: string };
};

export type ComfyPromptGraph = Record<string, ComfyPromptNode>;

export type ComfyFieldBinding = {
    key: string;
    nodeId: string;
    inputKey: string;
    label?: string;
    enabled?: boolean;
};

export type ComfyWorkflowField = {
    key: string;
    from: string;
    required?: boolean;
    media?: string;
    frameRole?: "firstFrame" | "lastFrame";
    array?: boolean;
    imageIndex?: number;
    videoIndex?: number;
    min?: number;
    max?: number;
    step?: number;
    multiline?: boolean;
    tooltip?: string;
    type: string;
    default?: WorkflowValue;
    transform?: string;
    options?: string[];
    label?: string;
};

export type ComfyWorkflowContract = {
    fields: ComfyWorkflowField[];
    outputNodes: string[];
    asyncImages?: boolean;
    /** 原生直连 ComfyUI 标记（绕开旧 8190 网关，直接调用 ComfyUI 原生 API）。 */
    direct?: boolean;
    /** 完整 API 格式工作流节点图。 */
    promptGraph?: ComfyPromptGraph;
    /** 参数键到工作流节点输入槽位的精确绑定。 */
    bindings?: ComfyFieldBinding[];
};
