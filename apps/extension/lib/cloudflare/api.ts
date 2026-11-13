/**
 * Cloudflare client API（api.cloudflare.com/client/v4）底层客户端。
 * 对应 BillingCore CloudflareService 的 get<T>：Bearer 认证、429/5xx 退避重试、
 * 错误分类与脱敏诊断。transport 可注入以便测试。
 */

const BASE = 'https://api.cloudflare.com/client/v4';

export type BillingErrorKind =
  | 'invalidToken'
  | 'insufficientPermissions'
  | 'httpStatus'
  | 'requestFailure'
  | 'decoding'
  | 'invalidResponse'
  | 'apiFailure'
  | 'unsupportedAccount'
  | 'noBillingCycle'
  | 'network';

export class BillingApiError extends Error {
  readonly kind: BillingErrorKind;
  readonly status?: number;
  readonly codes?: number[];
  readonly noSubscriptionMessage?: boolean;
  readonly notFoundMessage?: boolean;
  readonly messageWords?: string[];
  readonly noActiveSubscription?: boolean;
  readonly safeSummary?: string;

  constructor(kind: BillingErrorKind, message: string, fields: Partial<Pick<BillingApiError, 'status' | 'codes' | 'noSubscriptionMessage' | 'notFoundMessage' | 'messageWords' | 'noActiveSubscription' | 'safeSummary'>> = {}) {
    super(message);
    this.name = 'BillingApiError';
    this.kind = kind;
    Object.assign(this, fields);
  }
}

export function isBillingError(e: unknown, kind: BillingErrorKind): boolean {
  return e instanceof BillingApiError && e.kind === kind;
}

export interface TransportResponse {
  text: string;
  status: number;
  headers: Headers;
}

/** 请求 transport；测试注入替身。redirect: 'error' 与 macOS 端的重定向拦截器同义（绝不跟随重定向转发 Bearer）。 */
export type BillingTransport = (url: string, init: RequestInit) => Promise<TransportResponse>;

export const defaultTransport: BillingTransport = async (url, init) => {
  const res = await fetch(url, { ...init, redirect: 'error' });
  return { text: await res.text(), status: res.status, headers: res.headers };
};

/** ISO8601 → epoch 毫秒；解析失败为 null（对应 Swift date(_:)）。 */
export function parseIso(s?: string | null): number | null {
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

/** LenientNumber：数量字段接受数字或数字字符串，解析失败为 null 而不让整个响应失败。 */
export function lenientNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

interface APIStatusItem {
  code?: number;
  message?: string;
}
interface APIStatus {
  success?: boolean;
  errors?: APIStatusItem[];
}
interface PageInfo {
  page?: number;
  total_pages?: number;
}
export interface Envelope<T> {
  result: T;
  pageInfo: PageInfo | null;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 错误消息脱敏摘要：先替换 token，再抹掉 URL/邮箱/域名/UUID/长 hex/长标识符/金额，
 * 只保留 ASCII，截断 240 字符。与 Swift safeErrorSummary 同 pattern 集。
 */
export function safeErrorSummary(messages: string[], token: string): string {
  let value = messages.join(' | ');
  if (token) value = value.split(token).join('[redacted]');
  // 本地诊断只保留 ASCII；控制字符归一为空格
  let ascii = '';
  for (const ch of value) ascii += ch.charCodeAt(0) < 128 ? ch : ' ';
  const patterns = [
    /\b(?:https?|ftp):\/\/[^\s<>"']+/gi,
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    /\b(?:[A-Z0-9-]+\.)+[A-Z]{2,}\b/gi,
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    /\b[0-9a-f]{16,}\b/gi,
    /\b[A-Za-z0-9_-]{16,}\b/g,
    /\b[A-Za-z0-9_]+-[A-Za-z0-9_-]+\b/g,
    /[$€£]?[-+]?\d[\d,.]*%?/g,
  ];
  for (const re of patterns) ascii = ascii.replace(re, '[redacted]');
  return ascii.split(/\s+/).filter(Boolean).join(' ').slice(0, 240);
}

const ALLOWED_WORDS = new Set(['zone', 'subscription', 'not', 'does', 'have', 'has', 'a', 'an', 'active', 'find', 'could', 'unable', 'missing', 'found', 'no', 'available', 'for', 'to', 'the', 'is', 'this', 'requested', 'resource', 'exist', 'was', 'with', 'of', 's', 't', 'paid', 'free', 'legacy', 'billing', 'plan', 'contract', 'current', 'currently', 'subscriptions', 'valid', 'any', 'such', 'been']);

function requestFailure(status: number, statusBody: APIStatus, path: string, token: string): BillingApiError {
  const messages = (statusBody.errors ?? []).map((e) => (e.message ?? '').toLowerCase());
  const codes = (statusBody.errors ?? []).map((e) => e.code).filter((c): c is number => typeof c === 'number');
  const noSubscription = messages.some((message) => message.includes('subscription') && ['no subscription', 'no active subscription', 'not found', 'does not exist', 'does not have', 'has no', 'could not find', 'unable to find', "doesn't have"].some((phrase) => message.includes(phrase)));
  const notFound = messages.some((message) => message.includes('not found'));
  const noActiveSubscription = messages.some((message) => {
    const normalized = message.split(/[^a-z]+/).join(' ');
    return ['no active subscription', 'does not have an active subscription', 'has no active subscription', "doesn t have an active subscription", 'does not have an active core subscription', 'no active core subscription'].some((phrase) => normalized.includes(phrase));
  });
  const words = messages.flatMap((message) => message.split(/[^a-z]+/)).map((w) => (ALLOWED_WORDS.has(w) ? w : '_')).slice(0, 40);
  const isFreeZone = status === 404 && codes.length === 1 && codes[0] === 1207 && path.startsWith('/zones/') && path.endsWith('/subscription');
  const summary = isFreeZone ? safeErrorSummary((statusBody.errors ?? []).map((e) => e.message ?? ''), token) : undefined;
  return new BillingApiError('requestFailure', `request failed: HTTP ${status}`, { status, codes, noSubscriptionMessage: noSubscription, notFoundMessage: notFound, messageWords: words, noActiveSubscription, safeSummary: summary });
}

interface GetOptions {
  query?: [string, string][];
  /** diagnostic=true：非 2xx 或 success=false 时不重试，抛出带诊断字段的 requestFailure（免费 zone 静默跳过由调用方判断）。 */
  diagnostic?: boolean;
  transport?: BillingTransport;
}

/** envelope 请求；对应 Swift get<T>，含最多 3 次尝试与 Retry-After 退避（≤30s）。 */
export async function apiGet<T>(path: string, token: string, options: GetOptions = {}): Promise<Envelope<T>> {
  const transport = options.transport ?? defaultTransport;
  const qs = options.query && options.query.length > 0 ? '?' + options.query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&') : '';
  const url = BASE + path + qs;
  const init: RequestInit = {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    let res: TransportResponse;
    try {
      res = await transport(url, init);
    } catch {
      throw new BillingApiError('network', 'network error');
    }
    if (res.status === 401) throw new BillingApiError('invalidToken', 'invalid API token');
    let statusBody: APIStatus = {};
    try {
      statusBody = JSON.parse(res.text) as APIStatus;
    } catch {
      statusBody = {};
    }
    if (options.diagnostic && (!(res.status >= 200 && res.status <= 299) || statusBody.success === false)) {
      throw requestFailure(res.status, statusBody, path, token);
    }
    if (res.status === 403) throw new BillingApiError('insufficientPermissions', 'insufficient permissions');
    if (res.status === 429 || (res.status >= 500 && res.status <= 599)) {
      if (attempt < 2) {
        const retryAfter = Number(res.headers.get('Retry-After'));
        const delay = Math.min(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 2 ** attempt, 30);
        await sleep(delay * 1000);
        continue;
      }
    }
    if (!(res.status >= 200 && res.status <= 299)) throw new BillingApiError('httpStatus', `HTTP ${res.status}`, { status: res.status });
    let envelope: { success?: boolean; result?: unknown; result_info?: PageInfo };
    try {
      envelope = JSON.parse(res.text) as { success?: boolean; result?: unknown; result_info?: PageInfo };
    } catch {
      throw new BillingApiError('decoding', `decoding failed: ${path}`);
    }
    if (!envelope.success) throw new BillingApiError('apiFailure', 'API reported failure');
    return { result: envelope.result as T, pageInfo: envelope.result_info ?? null };
  }
  throw new BillingApiError('invalidResponse', 'unreachable after retries');
}

/** 诊断字符串（与 Swift diagnosticIssue 一致，展示在"数据不完整的原因"）。 */
export function diagnosticIssue(source: string, error: unknown): string {
  if (error instanceof BillingApiError) {
    switch (error.kind) {
      case 'requestFailure':
        return `${source} unavailable: HTTP ${error.status}, codes=${(error.codes ?? []).join(',')}, no_subscription_message=${error.noSubscriptionMessage}, not_found_message=${error.notFoundMessage}, no_active_subscription=${error.noActiveSubscription}, message_words=${(error.messageWords ?? []).join(',')}${error.safeSummary ? `, summary=${error.safeSummary}` : ''}`;
      case 'decoding':
        return `${source} unavailable: decoding path=${error.message.replace('decoding failed: ', '')}`;
      case 'insufficientPermissions':
        return `${source} unavailable: HTTP 403`;
      case 'httpStatus':
        return `${source} unavailable: HTTP ${error.status}`;
      default:
        return `${source} unavailable: network or invalid response`;
    }
  }
  return `${source} unavailable: network or invalid response`;
}
