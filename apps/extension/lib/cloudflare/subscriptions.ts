/**
 * 固定订阅处理（对应 CloudflareService.swift 中 fixed 订阅闭包）：
 * 状态过滤、有效期裁剪、按重叠比例分摊，以及覆盖不满整期时的频次递推补齐（≤120 期，fixedEstimate）。
 */
import type { Cycle, FixedSubscription } from './types';
import { lenientNumber, parseIso } from './api';
import { shiftPeriod, type SubscriptionFrequency } from './cycle';

export const KNOWN_SUBSCRIPTION_STATES = ['Trial', 'Provisioned', 'Paid', 'AwaitingPayment', 'Cancelled', 'Expired'];
const KNOWN_FREQUENCIES: SubscriptionFrequency[] = ['weekly', 'monthly', 'quarterly', 'yearly'];

export interface RawSubscription {
  id?: string | null;
  currency?: string | null;
  price?: number | string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  state?: string | null;
  frequency?: string | null;
  initial_period_start?: string | null;
  rate_plan?: { id?: string | null; currency?: string | null; externally_managed?: boolean | null } | null;
}

/** billable-usage/info 返回的账期锚点（时间戳已解析为 epoch ms）。 */
export interface AnchorInfo {
  id: string | null;
  anchor: number | null;
  start: number | null;
  end: number | null;
}

export interface SubscriptionInput {
  item: RawSubscription;
  /** 展示名：账户订阅为 "Account"，zone 订阅为 zone 名 */
  name: string;
  /** 诊断来源标记 */
  source: string;
}

export interface FixedResult {
  /** 展示用原始订阅（价格可能缺失） */
  fixed: FixedSubscription[];
  /** 参与费用计算的已分摊片段 */
  calculationFixed: FixedSubscription[];
  /** 是否使用了递推补齐（当前价推算相邻服务期） */
  fixedEstimate: boolean;
}

/** 订阅字段缺失/异常的诊断字符串（与 Swift subscriptionDiagnostic 一致）。 */
export function subscriptionDiagnostic(item: RawSubscription, source: string): string {
  const missing = ([['id', item.id == null], ['state', item.state == null], ['frequency', item.frequency == null], ['currency', item.currency == null], ['current_period_start', item.current_period_start == null], ['current_period_end', item.current_period_end == null], ['price', item.price == null]] as const).filter(([, bad]) => bad).map(([key]) => key);
  const invalidDates = ([['current_period_start', item.current_period_start != null && parseIso(item.current_period_start) == null], ['current_period_end', item.current_period_end != null && parseIso(item.current_period_end) == null]] as const).filter(([, bad]) => bad).map(([key]) => key);
  const plan = item.rate_plan?.id ? (['free', 'partners_free'].includes(item.rate_plan.id) ? 'free' : 'other') : 'missing';
  const price = item.price == null ? 'missing' : lenientNumber(item.price) === 0 ? 'zero' : 'nonzero';
  const state = item.state == null ? 'missing' : KNOWN_SUBSCRIPTION_STATES.includes(item.state) ? item.state : 'other';
  const frequency = item.frequency == null ? 'missing' : [...KNOWN_FREQUENCIES, 'not-applicable'].includes(item.frequency) ? item.frequency : 'other';
  return `Incomplete subscription: ${source}; missing=${missing.join(',')}; invalid_dates=${invalidDates.join(',')}; plan=${plan}; price=${price}; state=${state}; frequency=${frequency}; rate_plan_present=${item.rate_plan != null}; plan_currency_present=${item.rate_plan?.currency != null}`;
}

const FOREVER = Number.POSITIVE_INFINITY;

export function collectFixedSubscriptions(inputs: SubscriptionInput[], anchors: AnchorInfo[], cycle: Cycle, issues: string[]): FixedResult {
  const fixed: FixedSubscription[] = [];
  const calculationFixed: FixedSubscription[] = [];
  let fixedEstimate = false;

  for (const { item, name, source } of inputs) {
    const state = item.state ?? null;
    // 已终止且最后服务期在本账期开始前结束的订阅不再贡献（即使其他历史字段缺失）
    if (state === 'Expired' || state === 'Cancelled') {
      const anchorEnd = anchors.find((a) => a.id === item.id)?.end ?? null;
      const ended = anchorEnd ?? parseIso(item.current_period_end);
      if (ended != null && ended <= cycle.start) continue;
    }
    if (state == null) {
      issues.push(subscriptionDiagnostic(item, source));
      continue;
    }
    if (state === 'Failed') continue;
    if (state === 'Expired') {
      issues.push(`Expired subscription coverage unavailable: ${source}`);
      continue;
    }
    if (!KNOWN_SUBSCRIPTION_STATES.includes(state)) {
      issues.push(`Unknown subscription state: ${source}`);
      continue;
    }
    // 明确零价、非循环的付费计划不产生固定费；价格缺失或 externally managed 仍视为未知
    if (state === 'Paid' && item.frequency === 'not-applicable' && lenientNumber(item.price) === 0 && item.rate_plan?.externally_managed !== true) continue;

    const { id, currency } = item;
    const start = parseIso(item.current_period_start);
    const end = parseIso(item.current_period_end);
    if (!id || !currency || start == null || end == null) {
      issues.push(subscriptionDiagnostic(item, source));
      continue;
    }
    const price = lenientNumber(item.price);
    if (price == null) issues.push(subscriptionDiagnostic(item, source));
    const original: FixedSubscription = { id, currency, price, period: { start, end }, name };

    const anchor = anchors.find((a) => a.id === id) ?? null;
    const validStart = parseIso(item.initial_period_start) ?? anchor?.start ?? null;
    const validEnd = anchor?.end ?? null;
    if (state === 'Cancelled' && validEnd == null) issues.push(`Cancelled subscription end unavailable: ${source}`);

    // 当前服务期与账期的重叠部分按比例分摊
    const clippedStart = Math.max(start, validStart ?? start);
    const clippedEnd = Math.min(end, validEnd ?? end);
    if (clippedStart < clippedEnd && end > start) {
      const fraction = (clippedEnd - clippedStart) / (end - start);
      calculationFixed.push({ id, currency, price: price != null ? price * fraction : null, period: { start: clippedStart, end: clippedEnd }, name });
    } else if (end <= start) {
      issues.push(`Invalid subscription period: ${source}`);
    }

    // 服务期未覆盖整个账期时，尝试按频次向前/后递推补齐
    const needsBefore = cycle.start < start && (validStart == null || validStart < start);
    const needsAfter = cycle.end > end && (validEnd == null || validEnd > end);
    if (needsBefore || needsAfter) {
      const frequency = item.frequency;
      // 该端点只返回历史/当前期价格；API 未标明起点时绝不臆测有效期
      const canRecur = validStart != null && validEnd == null && state !== 'Cancelled' && state !== 'Expired' && frequency != null && KNOWN_FREQUENCIES.includes(frequency as SubscriptionFrequency);
      if (!canRecur) {
        issues.push(`Subscription coverage incomplete: ${source}`);
        fixed.push(original);
        continue;
      }
      const freq = frequency as SubscriptionFrequency;
      const origin = anchor?.anchor ?? start;
      const anchorDay = new Date(origin).getUTCDate();
      const addSegment = (a: number, b: number): void => {
        const lower = Math.max(a, validStart!);
        const upper = Math.min(b, validEnd ?? FOREVER);
        if (lower < upper && lower < cycle.end && upper > cycle.start) {
          calculationFixed.push({ id, currency, price: price != null ? price * ((upper - lower) / (b - a)) : null, period: { start: lower, end: upper }, name });
          fixedEstimate = true;
        }
      };
      let left = start;
      let right = end;
      for (let i = 0; i < 120; i++) {
        if (left <= cycle.start || left <= validStart!) break;
        const prior = shiftPeriod(left, freq, anchorDay, -1);
        if (prior == null || prior >= left) {
          issues.push(`Cannot calculate subscription recurrence: ${source}`);
          break;
        }
        addSegment(prior, left);
        left = prior;
      }
      for (let i = 0; i < 120; i++) {
        if (right >= cycle.end) break;
        const next = shiftPeriod(right, freq, anchorDay, 1);
        if (next == null || next <= right) {
          issues.push(`Cannot calculate subscription recurrence: ${source}`);
          break;
        }
        addSegment(right, next);
        right = next;
      }
      if (left > Math.max(cycle.start, validStart!) || right < cycle.end) {
        issues.push(`Subscription recurrence limit reached: ${source}`);
      }
    }
    fixed.push(original);
  }

  return { fixed, calculationFixed, fixedEstimate };
}
