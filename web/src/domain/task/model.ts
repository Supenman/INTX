import { createId } from '../shared/id';
import { err, ok, type Result } from '../shared/result';
import type { AssetKind } from '../asset/model';

/**
 * Task —— 一次生成任务的完整生命周期。
 *
 * 三个设计要点（都是对旧实现的纠偏）：
 *
 * 1. `params` 是**快照**。旧代码直接读节点的 data 去请求，节点参数一改，
 *    历史记录就还原不出"当时到底发了什么"。这里提交那一刻冻结参数。
 *
 * 2. `upstreamProgress` 允许 null。旧代码后端写死 10→30→70→100，
 *    前端还挂着 `// Fake progress animation`，两边一起演戏。
 *    没有真进度就明确表示为"不确定"，UI 用不确定态动画。
 *
 * 3. `error.code` 是枚举。旧代码把任意异常字符串塞进 `task.error`，
 *    前端只能原样显示。有了 code，UI 才能给出对应动作：
 *    auth_failed → 去配置；rate_limited → 稍后重试；content_rejected → 改提示词。
 */

export const TASK_KINDS = ['text', 'image', 'video'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'canceled'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** 真实阶段。注意这是"阶段"不是"百分比"——阶段是离散且可信的。 */
export const TASK_PHASES = ['submitting', 'generating', 'downloading'] as const;
export type TaskPhase = (typeof TASK_PHASES)[number];

export type ErrorCode =
  | 'auth_failed'
  | 'rate_limited'
  | 'content_rejected'
  | 'timeout'
  | 'upstream_5xx'
  | 'network'
  | 'invalid_params'
  /**
   * 上游已经出图（这次已计费），但存到本机失败。
   *
   * 必须和普通 `unknown` 分开：普通失败重试是"再试一次"，这个重试是"再买一张"。
   * 归成 unknown 的时候，用户看到「未知错误，可重试」，一点就又花一次钱。
   */
  | 'local_save_failed'
  /**
   * 请求**可能**已经到了上游，只是本地没等到响应。
   *
   * 这一条是照 BeefTV 的 `submission_uncertain` 补的：提交阶段的超时/网关错误
   * 和「生成阶段超时」是两件事，前者上游可能已经出图并计费。这时直接重试会扣
   * 两次钱，所以它不是「可重试」，而是「先去确认」。
   */
  | 'submission_uncertain'
  /**
   * 上游**明确收单**了（POST 2xx、或已返回任务号），但本地没拿到产物。
   *
   * 和 submission_uncertain 的区别：那个是「没等到回复、不确定有没有到」，
   * 这个是「上游确实收了、通常已经计费」。真机实例：ModelScope 异步出图
   * POST 只回 task_id，旧适配器把「响应里没有 data 数组」当成空结果，
   * 归成 unknown → 三态 allowed → 卡片写「重置状态，原样重试是合理的」，
   * 用户点一下就再买一张。必须判 confirm，并把任务号留给用户去后台查。
   */
  | 'provider_result_pending'
  | 'unknown';

export interface TaskError {
  code: ErrorCode;
  message: string;
  /**
   * 不再带重试布尔字段。是否可重发由 `domain/task/outcome.ts` 的
   * `readTaskOutcome` 按 `code` + `phase` + `resultAssetIds` 三态推导，
   * UI 只查 `regenerate: allowed | confirm | blocked`。布尔表达不了
   * 「先确认 / 改条件后才能重发」这类中间态，正是上一轮清理掉 retryable 的原因。
   */
}

/**
 * 一次生成的成本估算。金额来自模型单价（见 ModelPricing）的本地估算，
 * 不是厂商返回的精确账单——公司内部分摊看的是相对值。
 *
 * `basis` 记录「这笔钱怎么算出来的」，审计时能回溯，而不是一个孤立的数字。
 * 没有单价可估时整条为 null，绝不编一个 0 假装「免费」。
 */
export interface CostRecord {
  amount: number;
  currency: string;
  /** 例如 'image × 1 @ demo/image' 或 'text ≈ 240 tokens @ gpt-4o-mini' */
  basis: string;
}

/** 生成参数快照。字段全部显式，不塞 unknown 开放字典。 */
export interface GenerationParams {
  kind: TaskKind;
  prompt: string;
  /** 模型标识，格式 providerId/modelName */
  model: string;
  providerId: string;
  /** 输入资产引用（顺序有意义：第一张常被厂商当主参考图） */
  inputAssetIds: readonly string[];
  aspectRatio?: string;
  resolution?: string;
  durationSec?: number;
  /**
   * 本次实际向上游请求的张数（口径=请求数，不是产物数）。
   * 全新批=格数/张数、补格=剩余格数、单格重发=1。
   * 不要拿它当 resultCount 用：部分失败时两者不相等。
   */
  count?: number;
  /** 厂商特定参数，键值对由适配器解释 */
  extras?: Readonly<Record<string, string | number | boolean>>;
}

export interface Task {
  id: string;
  /** 发起它的节点。可为 null：未来 Agent 直接建任务，不挂在节点上。 */
  nodeId: string | null;
  kind: TaskKind;
  params: GenerationParams;
  status: TaskStatus;
  phase: TaskPhase | null;
  /** 上游厂商的真实进度 0–1；拿不到就是 null，不要编造 */
  upstreamProgress: number | null;
  resultAssetIds: string[];
  error: TaskError | null;
  /** 厂商侧的任务引用，后端重启后可凭它续上轮询 */
  upstreamRef: string | null;
  attempt: number;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** 成本估算（见 CostRecord）。生成本地估算，未配置单价则为 null。 */
  cost: CostRecord | null;
}

/** 哪些状态是终态——终态之间不允许再迁移。 */
const TERMINAL: ReadonlySet<TaskStatus> = new Set(['succeeded', 'failed', 'canceled']);

/** 合法迁移表。用表驱动而不是散落的 if，新增状态时改一处。 */
const TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  queued: ['running', 'canceled'],
  running: ['succeeded', 'failed', 'canceled'],
  succeeded: [],
  failed: ['queued'], // 允许重试：回到队列
  canceled: ['queued'], // 允许重来
};

export type TaskTransitionError =
  | { code: 'illegal_transition'; from: TaskStatus; to: TaskStatus }
  | { code: 'terminal_state'; message: string }
  | { code: 'invalid_progress'; value: number };

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL.has(status);
}

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export interface CreateTaskInput {
  kind: TaskKind;
  params: GenerationParams;
  nodeId?: string | null;
  now?: number;
  id?: string;
}

export function createTask(input: CreateTaskInput): Task {
  const now = input.now ?? Date.now();
  return {
    id: input.id ?? createId('tk'),
    nodeId: input.nodeId ?? null,
    kind: input.kind,
    params: freezeParams(input.params),
    status: 'queued',
    phase: null,
    upstreamProgress: null,
    resultAssetIds: [],
    error: null,
    upstreamRef: null,
    attempt: 1,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    cost: null,
  };
}

function freezeParams(p: GenerationParams): GenerationParams {
  const out: GenerationParams = {
    kind: p.kind,
    prompt: p.prompt,
    model: p.model,
    providerId: p.providerId,
    inputAssetIds: Object.freeze([...p.inputAssetIds]),
  };
  if (p.aspectRatio !== undefined) out.aspectRatio = p.aspectRatio;
  if (p.resolution !== undefined) out.resolution = p.resolution;
  if (p.durationSec !== undefined) out.durationSec = p.durationSec;
  if (p.count !== undefined) out.count = p.count;
  if (p.extras !== undefined) out.extras = Object.freeze({ ...p.extras });
  return out;
}

export interface TransitionOptions {
  now?: number;
  upstreamRef?: string | null;
  phase?: TaskPhase | null;
  error?: TaskError | null;
  resultAssetIds?: string[];
  /** 成本估算，成功时由用例层算好传入并冻结进任务。 */
  cost?: CostRecord | null;
}

/**
 * 状态迁移的单一入口。所有状态变化都走这里，
 * 保证「终态不可再变」「非法迁移被拒绝」这两条不靠自觉。
 */
export function transition(task: Task, to: TaskStatus, opts: TransitionOptions = {}): Result<Task, TaskTransitionError> {
  const now = opts.now ?? Date.now();

  if (isTerminal(task.status) && to !== 'queued') {
    return err({
      code: 'terminal_state',
      message: `任务已处于终态 ${task.status}，不能再迁移到 ${to}`,
    });
  }
  if (!canTransition(task.status, to)) {
    return err({ code: 'illegal_transition', from: task.status, to });
  }

  const next: Task = { ...task, status: to };

  if (to === 'running') {
    next.startedAt = task.startedAt ?? now;
    next.phase = opts.phase ?? 'submitting';
    next.error = null;
  }
  if (to === 'queued') {
    // 重试路径：保留 params 快照，attempt 累加，清空上次的失败痕迹
    next.startedAt = null;
    next.finishedAt = null;
    next.phase = null;
    next.error = null;
    next.upstreamProgress = null;
    next.upstreamRef = null;
    if (isTerminal(task.status)) {
      next.attempt = task.attempt + 1;
    }
  }
  if (to === 'succeeded' || to === 'failed' || to === 'canceled') {
    next.finishedAt = now;
    next.phase = null;
  }
  if (to === 'failed') {
    next.error = opts.error ?? { code: 'unknown', message: '未知错误' };
  }
  // 取消也可以带原因（例如「应用重启，任务没跑完」）。
  // 没有原因时保持 null，别编一个。
  if (to === 'canceled' && opts.error) {
    next.error = opts.error;
  }
  if (opts.resultAssetIds) {
    next.resultAssetIds = [...opts.resultAssetIds];
  }
  if (opts.cost !== undefined) {
    next.cost = opts.cost;
  }
  if (opts.phase !== undefined && next.status === 'running') {
    next.phase = opts.phase;
  }
  if (opts.upstreamRef !== undefined) {
    next.upstreamRef = opts.upstreamRef;
  }
  return ok(next);
}

export type RecoveryError = { code: 'not_recoverable'; message: string };

/**
 * 按原单取回产物：任务早已判 failed（上游收单、本地没拿到图），事后凭任务号
 * 查单把图取回来了。
 *
 * 不走 `transition`：`failed` 是终态，正常迁移表不允许再变，那条规则保护的是
 * 「失败卡片不能被悄悄改成成功」。这里的情况相反——产物确实拿到了，继续标
 * failed 反而会让用户以为钱白花了，于是重新提交再买一张。
 *
 * 所以收窄到唯一一种情况：`error.code === 'provider_result_pending'` 且留着
 * 任务号。别的失败（鉴权、参数、审核）一律拒绝恢复，改走正常重试。
 */
export function recoverPendingResult(
  task: Task,
  opts: { resultAssetIds: readonly string[]; now?: number },
): Result<Task, RecoveryError> {
  if (!task.upstreamRef || task.error?.code !== 'provider_result_pending') {
    return err({ code: 'not_recoverable', message: '只有已收单但没取回产物的任务，才能凭原任务号恢复' });
  }
  return ok({
    ...task,
    status: 'succeeded',
    phase: null,
    error: null,
    finishedAt: opts.now ?? Date.now(),
    resultAssetIds: [...opts.resultAssetIds],
  });
}

/** 更新上游进度。非法值直接拒绝，不做静默 clamp——静默反而掩盖适配器 bug。 */
export function setProgress(task: Task, value: number | null): Result<Task, TaskTransitionError> {
  if (value === null) {
    return ok({ ...task, upstreamProgress: null });
  }
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    return err({ code: 'invalid_progress', value });
  }
  return ok({ ...task, upstreamProgress: value });
}

/** 对上游原始报错做基础脱敏，避免密钥、Token 或带凭据的链接被写入任务记录。 */
export function redactErrorDetail(text: string, maxLen = 300): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]')
    .replace(/([?&](?:api[_-]?key|(?:access|refresh)[_-]?token|token|ticket|secret|key|password)=)[^&\s"'<>}]+/gi, '$1[REDACTED]')
    .replace(/("(?:authorization|api[_-]?key|(?:access|refresh)[_-]?token|token|ticket|secret|password)"\s*:\s*")(?:[^"\\]|\\.)*"/gi, '$1[REDACTED]"')
    .trim()
    .slice(0, maxLen);
}

/**
 * 优先读取错误对象上的结构化 HTTP 状态码；其次仅匹配报错开头的 HTTP 状态前缀
 * （例如 `HTTP 502: ...` / `403 Forbidden`），避免把响应体中的 `request-id=403` 误判为状态码。
 */
function extractHttpStatus(e: unknown, statusFromMessage: number | null): number | null {
  if (e && typeof e === 'object' && 'status' in e) {
    const status = (e as { status?: unknown }).status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }
  return statusFromMessage;
}

/** 把任意异常归一化成 TaskError。适配器抛什么都能收敛到可展示的结构。 */
export function normalizeError(e: unknown, stage?: TaskPhase | null): TaskError {
  const raw = e instanceof Error ? e.message : String(e);
  const prefix = /^\s*(?:HTTP(?:\/\d(?:\.\d)?)?\s+|status[:=\s]+)?([1-5]\d\d)\b/i.exec(raw);
  const statusFromMessage = prefix ? Number(prefix[1]) : null;
  const httpStatus = extractHttpStatus(e, statusFromMessage);
  const detail = redactErrorDetail(httpStatus !== null && httpStatus !== statusFromMessage ? 'HTTP ' + httpStatus + ': ' + raw : raw);
  const classified = classifyErrorText(raw, httpStatus, detail);
  if (stage === 'submitting' && mayHaveLeftLocal(classified, raw, httpStatus)) {
    return {
      code: 'submission_uncertain',
      message: detail
        ? `可能已提交（没等到回复）。先去厂商后台确认有没有出图，直接重试可能扣两次钱（原始报错：${detail}）`
        : '可能已提交（没等到回复）。先去厂商后台确认有没有出图，直接重试可能扣两次钱',
    };
  }
  return classified;
}

/**
 * 这些信号说明请求**根本没离开本机**：端口没开、域名解析不了、路由不可达。
 * 只有这几种情况下，提交阶段失败才是可以放心重试的。
 */
const NEVER_LEFT_LOCAL = /\b(?:econnrefused|enotfound|eai_again|getaddrinfo)\b|network is unreachable/i;

/**
 * 提交阶段（`stage === 'submitting'`）的这个错误，有没有可能是「上游收到了、
 * 只是响应没回来」？
 *
 * 判断依据是**上游有没有明确表态过**：
 *  - 401/403/404/422/429/451 这类明确 4xx 是上游明确拒绝，它收到并处理了，不是不确定；
 *  - 超时、5xx（含 Cloudflare 524）、连接中途断开、未知异常，上游可能已经在跑；
 *  - 连接被拒/解析失败，请求没出去，安全。
 *  - `provider_result_pending` / `local_save_failed` 是**上游已经收单、钱已经花了**
 *    的最强表态，绝不降级成 `submission_uncertain`。
 */
function mayHaveLeftLocal(classified: TaskError, raw: string, httpStatus: number | null): boolean {
  if (classified.code === 'upstream_5xx') return true;
  if (classified.code === 'auth_failed' || classified.code === 'rate_limited' || classified.code === 'content_rejected') {
    return false;
  }
  if (classified.code === 'invalid_params') return false;
  if (classified.code === 'provider_result_pending' || classified.code === 'local_save_failed') return false;
  return httpStatus !== null || !NEVER_LEFT_LOCAL.test(raw);
}

function classifyErrorText(raw: string, httpStatus: number | null, safeRaw: string): TaskError {
  const lower = raw.toLowerCase();
  const is5xx = httpStatus !== null && httpStatus >= 500 && httpStatus <= 599;

  // HTTP 5xx 的正文描述的是上游故障，不能据此认定本机没送出请求。
  if (is5xx) {
    return { code: 'upstream_5xx', message: safeRaw ? `上游服务异常，可稍后重试（${safeRaw}）` : '上游服务异常，可稍后重试' };
  }
  if (raw.includes('上游已经收单')) {
    return { code: 'provider_result_pending', message: redactErrorDetail(raw, 600) };
  }
  if (lower.startsWith('invalid_params:') || lower.includes('invalid_params：')) {
    const stripped = redactErrorDetail(raw.replace(/^\s*invalid_params[:：]\s*/, ''));
    return {
      code: 'invalid_params',
      message: stripped || '参数不被上游接受，请调整后重试',
    };
  }
  if (httpStatus === 401 || lower.includes('unauthorized') || lower.includes('api key')) {
    return { code: 'auth_failed', message: '鉴权失败，请检查 API Key 配置' };
  }
  if (httpStatus === 403 || (httpStatus === null && lower.includes('forbidden'))) {
    return { code: 'auth_failed', message: safeRaw ? `无权限或鉴权被拒：${safeRaw}` : '无权限或鉴权被拒（HTTP 403）' };
  }
  if (httpStatus === 429 || lower.includes('rate limit')) {
    return { code: 'rate_limited', message: '请求过于频繁，请稍后重试' };
  }
  if (httpStatus === 451 || lower.includes('unsafe') || lower.includes('moderation')) {
    return {
      code: 'content_rejected',
      message: '上游安全审核拦下了这次出图（HTTP 451），改一下提示词或换个 seed 再试',
    };
  }
  if (lower.includes('content') && (lower.includes('policy') || lower.includes('reject'))) {
    return { code: 'content_rejected', message: '内容被上游拒绝，请调整提示词' };
  }
  if (lower.includes('timeout') || lower.includes('timed out')) {
    return { code: 'timeout', message: '请求超时，可重试' };
  }
  if (/\b5\d\d\b/.test(raw)) {
    return { code: 'upstream_5xx', message: safeRaw ? `上游服务异常，可稍后重试（${safeRaw}）` : '上游服务异常，可稍后重试' };
  }
  if (lower.includes('network') || lower.includes('fetch failed') || lower.includes('econnrefused')) {
    return { code: 'network', message: '网络不可达，请检查连接' };
  }
  const explicitUnsupported = /不支持|仅支持|最多支持/.test(raw);
  const paramTopic = /参数|参考(图|素材)|图片|尺寸|分辨率|比例|时长|格式|模型/.test(raw);
  const actionVerb = /更换|调整|减少|修改|去掉|缩短/.test(raw);
  const explicitHttpParamRejection =
    httpStatus === 404 ||
    httpStatus === 422 ||
    ((httpStatus === null || (httpStatus >= 400 && httpStatus < 500)) &&
      /\b(not supported|unsupported|does not support|model\s+not\s+found|invalid[_\s]+(size|resolution|param|parameter|aspect|ratio|dimension|model))\b/i.test(raw));
  if (explicitUnsupported || (paramTopic && actionVerb) || explicitHttpParamRejection) {
    return {
      code: 'invalid_params',
      message: safeRaw
        ? `上游拒绝了请求中的参数或模型（调整后可重发）：${safeRaw}`
        : '上游拒绝了请求中的参数或素材（尺寸、分辨率、参考图等），调整后可直接重发',
    };
  }
  return { code: 'unknown', message: safeRaw || '未知错误' };
}

/**
 * 审核失败之后，提示词一个字都没改就再点一次，上游必然会再拦一次。
 * 那一次是纯粹白花的钱，所以在本地就拦下，不用等它跑一趟再失败。
 *
 * 注意只比提示词，不比 seed：换成同一个 prompt 的新 seed 仍可能被拦，但
 * 有些厂商确实认 seed 差异，不能替用户做这个判断，只拦「一字未改」。
 */
export function unchangedAfterModeration(
  previous: TaskError | null | undefined,
  previousPrompt: string,
  currentPrompt: string,
): boolean {
  if (!previous || previous.code !== 'content_rejected') return false;
  return previousPrompt === currentPrompt;
}

/** 任务产出的主要资产类型。 */
export function expectedAssetKind(kind: TaskKind): AssetKind {
  return kind;
}
