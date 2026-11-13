/**
 * Token 管线数据模型（与 BillingCore 的 CloudflareService.swift 同构）。
 * 日期一律用 UTC epoch 毫秒（JSON 序列化友好）；金额/数量用 number（lenient 解析，缺失为 null）。
 */

export interface Cycle {
  start: number;
  end: number;
}

export interface FixedSubscription {
  id: string;
  currency: string;
  price: number | null;
  period: Cycle;
  name: string;
}

export interface UsageCharge {
  id: string;
  currency: string;
  cost: number | null;
  period: Cycle;
  serviceName: string;
}

export interface CurrencyTotals {
  currency: string;
  fixedCost: number | null;
  usageCost: number | null;
  forecastCost: number | null;
  isComplete: boolean;
}

export function totalOf(t: CurrencyTotals): number | null {
  return t.isComplete && t.fixedCost != null && t.usageCost != null ? t.fixedCost + t.usageCost : null;
}

export interface UsageProductTotal {
  serviceName: string;
  currency: string;
  cost: number | null;
  /** "cumulative" | "period-sum" | "mixed" */
  source: string;
  isComplete: boolean;
  rawServiceNames: string[];
}

export type QuotaStatusValue = 'ok' | 'warn' | 'danger' | 'exhausted' | 'unknown';

/** 一个观察点：某计费周期结束时的日均用量。 */
export interface UsageQuotaPoint {
  at: number;
  perDay: number;
}

/** 免费额度消耗与投影（对应 Swift UsageQuota）。 */
export interface UsageQuota {
  serviceName: string;
  currency: string;
  unit: string | null;
  /** 本账期截至 asOf 的已消耗量 */
  used: number;
  /** Cloudflare 已计价的部分（免费额度之外） */
  billable: number | null;
  included: number | null;
  /** "api" = used - billable 反推；"catalog" = 内置目录额度 */
  includedSource: 'api' | 'catalog' | null;
  asOf: number;
  dailyRate: number;
  /** "recent" = 近 7 天速率；"cycle" = 全账期平均 */
  rateBasis: 'recent' | 'cycle';
  projectedTotal: number;
  /** 预计（或已实际）耗尽免费额度的日期 */
  exhaustionDate: number | null;
  status: QuotaStatusValue;
  projectedOverageCost: number | null;
  points: UsageQuotaPoint[];
  isComplete: boolean;
}

/** 与金额无关的 API 覆盖面诊断（不含 ID 与成本）。 */
export interface UsageSourceDiagnostic {
  kind: string;
  allCumulativePresent: boolean;
  periodSumDiffersFromLatestCumulative: boolean | null;
  includesCurrentUTCDay: boolean;
  hasFuturePeriodEnd: boolean;
}

/** 一次完整拉取的快照（持久化到 cfbh:account-snapshot:<accountId>）。 */
export interface BillingSnapshot {
  accountId: string;
  cycles: Cycle[];
  totals: CurrencyTotals[];
  checkedAt: number;
  selectedCycle: Cycle;
  sourceAsOf: number | null;
  fixedCostIsEstimate: boolean;
  fixedEstimateNote: string | null;
  forecastIsEstimate: boolean;
  forecastNote: string | null;
  isComplete: boolean;
  subscriptions: FixedSubscription[];
  issues: string[];
  usageDiagnostics: UsageSourceDiagnostic[];
  usageProductTotals: UsageProductTotal[];
  usageQuotas: UsageQuota[];
  /** 每产品账期内已消耗量（含 gauge/未知产品，供每日快照与趋势使用） */
  usageQuantities: { serviceName: string; currency: string; consumed: number | null }[];
}

export interface AccountProfile {
  id: string;
  name: string;
  addedAt: number;
}
