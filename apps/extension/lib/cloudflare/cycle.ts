/**
 * 账期（billing cycle）UTC 日历推导，对应 CloudflareService.swift 的 anchor 边界逻辑。
 * 所有运算基于 UTC，锚日超过月长时取当月最后一天（min(day, 月长)）。
 */

import type { Cycle } from './types';

export const DAY_MS = 86_400_000;

/** UTC 日期 → YYYY-MM-DD（对应 Swift DateFormatter yyyy-MM-dd）。 */
export function utcDateISO(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** ref 所在 UTC 月的第 `day` 日 00:00（day 超过月长取月末）。 */
export function monthBoundary(refMs: number, day: number): number {
  const d = new Date(refMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(day, len));
}

export interface CycleAnchor {
  /** billing_cycle_anchor_timestamp（决定锚日） */
  anchor: number | null;
  start: number | null;
  end: number | null;
}

/**
 * 从锚点推导当前有效的账期列表：
 * 仅取 start <= now 且 end > now（end 缺失视为远期）的锚点；
 * 候选起点若在未来则回退到上个月；按 start 升序去重。
 */
export function deriveCycles(anchors: CycleAnchor[], now: number): Cycle[] {
  const byStart = new Map<number, Cycle>();
  for (const a of anchors) {
    if (a.anchor == null || a.start == null || a.start > now) continue;
    if ((a.end ?? Number.POSITIVE_INFINITY) <= now) continue;
    const day = new Date(a.anchor).getUTCDate();
    let from = monthBoundary(now, day);
    if (from > now) {
      const d = new Date(from);
      from = monthBoundary(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1), day);
    }
    const fromMonth = new Date(from);
    const end = monthBoundary(Date.UTC(fromMonth.getUTCFullYear(), fromMonth.getUTCMonth() + 1, 1), day);
    byStart.set(from, { start: from, end });
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}

export type SubscriptionFrequency = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

/**
 * 订阅服务期按频次平移一个周期（对应 Swift shifted(_:direction:)）。
 * monthly/quarterly/yearly 以锚日为月内日界（钳制月长），并保留参考时刻的时分秒。
 */
export function shiftPeriod(referenceMs: number, frequency: SubscriptionFrequency, anchorDay: number, direction: 1 | -1): number | null {
  if (frequency === 'weekly') return referenceMs + 7 * direction * DAY_MS;
  const ref = new Date(referenceMs);
  const step = (frequency === 'yearly' ? 12 : frequency === 'quarterly' ? 3 : 1) * direction;
  const targetFirst = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + step, 1));
  const len = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0)).getUTCDate();
  const boundary = Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), Math.min(anchorDay, len));
  const shifted = new Date(boundary);
  shifted.setUTCHours(ref.getUTCHours(), ref.getUTCMinutes(), ref.getUTCSeconds(), 0);
  return shifted.getTime();
}
