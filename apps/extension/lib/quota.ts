/**
 * 免费额度消耗与投影（BillingCore UsageQuota.swift 的 TS 移植，结构化输入版）。
 * 与 lib/math.ts 并存：math.ts 服务 DOM 管线（页面行），这里服务 Token 管线
 * （/billable-usage 的 ConsumedQuantity / CumulatedPricingQuantity）。
 */
import { matchProduct } from './products';
import { DAY_MS } from './cloudflare/cycle';
import type { Cycle, QuotaStatusValue, UsageQuota, UsageQuotaPoint } from './cloudflare/types';

export const RECENT_WINDOW_MS = 7 * DAY_MS;
export const WARN_FRACTION = 0.7;

/** 一个 API 维度在某个计费周期的观察行。 */
export interface QuantityObservation {
  /** 维度去重键（subscription/zone/service/description/unit/账期起止等组合） */
  dimensionKey: string;
  serviceName: string;
  currency: string;
  period: { start: number; end: number };
  consumed: number | null;
  cumulativeBillable: number | null;
  cost: number | null;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k) ?? [];
    list.push(item);
    map.set(k, list);
  }
  return map;
}

export function buildUsageQuotas(cycle: Cycle, now: number, observations: QuantityObservation[]): UsageQuota[] {
  const cutoff = Math.min(cycle.end, now);
  const grouped = groupBy(observations, (row) => `${row.serviceName}\u0000${row.currency}`);
  const result: UsageQuota[] = [];
  for (const [key, rows] of grouped) {
    const [serviceName, currency] = key.split('\u0000');
    const spec = matchProduct(serviceName);
    if (!spec || spec.kind === 'gauge') continue; // 存储类水位不做外推
    const eligible = rows.filter((r) => r.period.start >= cycle.start && r.period.end <= cutoff && r.period.end > r.period.start);
    if (eligible.length === 0) continue;
    const asOf = Math.max(...eligible.map((r) => r.period.end));
    const complete = eligible.length === rows.length && eligible.every((r) => r.consumed != null);
    const used = eligible.reduce((acc, r) => acc + (r.consumed ?? 0), 0);

    // 每个维度取最新一行的累计可计量；任一缺失则整体未知
    let billable: number | null = 0;
    for (const dimensionRows of groupBy(eligible, (r) => r.dimensionKey).values()) {
      const latest = dimensionRows.reduce((a, b) => (b.period.end > a.period.end ? b : a));
      if (billable == null) break;
      if (latest.cumulativeBillable == null) {
        billable = null;
        break;
      }
      billable += latest.cumulativeBillable;
    }

    // 免费额度：API 反推（used - billable）优先，其次目录内置
    let included: number | null;
    let includedSource: 'api' | 'catalog' | null;
    if (billable != null && billable > 0 && used > billable) {
      included = used - billable;
      includedSource = 'api';
    } else if (spec.included != null) {
      included = spec.included;
      includedSource = 'catalog';
    } else {
      included = null;
      includedSource = null;
    }

    // 每个计费周期结束点的日均用量（回放耗尽日与近期速率都用它）
    const byEnd = groupBy(eligible, (r) => String(r.period.end));
    const endsAscending = [...byEnd.keys()].map(Number).sort((a, b) => a - b);
    const points: UsageQuotaPoint[] = endsAscending.map((end) => ({
      at: end,
      perDay: (byEnd.get(String(end)) as QuantityObservation[]).reduce((acc, r) => acc + (r.consumed ?? 0) / Math.max((r.period.end - r.period.start) / DAY_MS, 1e-9), 0),
    }));

    const observedDays = (asOf - cycle.start) / DAY_MS;
    const recent = eligible.filter((r) => r.period.end > asOf - RECENT_WINDOW_MS);
    const recentStart = recent.length > 0 ? Math.min(...recent.map((r) => r.period.start)) : cycle.start;
    const recentDays = (asOf - recentStart) / DAY_MS;
    const rateBasis: 'recent' | 'cycle' = recentStart > cycle.start ? 'recent' : 'cycle';
    const rate = rateBasis === 'recent' && recentDays > 0 ? recent.reduce((acc, r) => acc + (r.consumed ?? 0), 0) / recentDays : observedDays > 0 ? used / observedDays : 0;
    const remainingDays = Math.max(0, (cycle.end - asOf) / DAY_MS);
    const projectedTotal = used + rate * remainingDays;

    let status: QuotaStatusValue = 'unknown';
    let exhaustionDate: number | null = null;
    if (included != null && included > 0) {
      if (used >= included) {
        status = 'exhausted';
        // 回放每日累计，找到首次到达额度的日期
        let running = 0;
        for (const end of endsAscending) {
          running += (byEnd.get(String(end)) as QuantityObservation[]).reduce((acc, r) => acc + (r.consumed ?? 0), 0);
          if (running >= included) {
            exhaustionDate = end;
            break;
          }
        }
      } else {
        const date = rate > 0 ? asOf + ((included - used) / rate) * DAY_MS : null;
        if (date != null && date <= cycle.end) {
          status = 'danger';
          exhaustionDate = date;
        } else {
          status = used / included >= WARN_FRACTION ? 'warn' : 'ok';
        }
      }
    }

    // 预计超额费用：目录价优先，且按 billingBlock 整块向上取整（起始计费单位）；cost÷billable 兜底不取整
    let projectedOverageCost: number | null = null;
    if (included != null) {
      const cost = eligible.reduce((acc, r) => acc + (r.cost ?? 0), 0);
      let price: number | null;
      let catalogPrice = false;
      if (spec.unitPrice != null) { price = spec.unitPrice; catalogPrice = true; }
      else if (billable != null && billable > 0 && cost > 0) price = cost / billable;
      else price = null;
      if (price != null) {
        const overage = Math.max(0, projectedTotal - included);
        const block = catalogPrice && spec.billingBlock != null && spec.billingBlock > 0 ? spec.billingBlock : null;
        const billed = block != null ? Math.max(0, Math.ceil(overage / block - 1e-9)) * block : overage;
        projectedOverageCost = billed * price;
      }
    }

    result.push({ serviceName, currency, unit: spec.unit, used, billable, included, includedSource, asOf, dailyRate: rate, rateBasis, projectedTotal, exhaustionDate, status, projectedOverageCost, points, isComplete: complete });
  }
  return result.sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : a.serviceName < b.serviceName ? -1 : a.serviceName > b.serviceName ? 1 : 0));
}
