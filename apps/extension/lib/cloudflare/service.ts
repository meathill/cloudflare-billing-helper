/**
 * 账单快照拉取与计算（BillingCore CloudflareService.swift 的 TS 移植）。
 * 流程：billable-usage/info（covered + 账期锚点）→ billable-usage（用量行）→
 * 账户/zone 订阅 → 固定费分摊 → 用量归一化 → 币种汇总 → 免费额度投影。
 */
import { matchProduct } from '../products';
import { buildUsageQuotas, type QuantityObservation } from '../quota';
import { apiGet, diagnosticIssue, isBillingError, lenientNumber, parseIso, BillingApiError, type BillingTransport } from './api';
import { deriveCycles, utcDateISO, DAY_MS } from './cycle';
import { collectFixedSubscriptions, type AnchorInfo, type RawSubscription, type SubscriptionInput } from './subscriptions';
import type { BillingSnapshot, CurrencyTotals, Cycle, FixedSubscription, UsageCharge, UsageProductTotal, UsageQuota, UsageSourceDiagnostic } from './types';

interface RawAnchor {
  id?: string;
  billing_cycle_anchor_timestamp?: string;
  start_timestamp?: string;
  end_timestamp?: string | null;
}
interface RawInfo {
  covered?: boolean;
  subscriptions?: RawAnchor[];
}
interface RawUsage {
  BillingCurrency?: string | null;
  ContractedCost?: number | string | null;
  CumulatedContractedCost?: number | string | null;
  ConsumedQuantity?: number | string | null;
  CumulatedPricingQuantity?: number | string | null;
  ChargePeriodStart?: string | null;
  ChargePeriodEnd?: string | null;
  ServiceName?: string | null;
  SubscriptionId?: string | null;
  ZoneId?: string | null;
  BillingPeriodStart?: string | null;
  PricingUnit?: string | null;
  ConsumedUnit?: string | null;
  ChargeDescription?: string | null;
  ServiceFamilyName?: string | null;
}
interface RawZone {
  id: string;
  name: string;
}

/** 一个 API 维度（去重键的组成部分）。 */
interface UsageDimension {
  subscription: string | null;
  zone: string | null;
  currency: string | null;
  service: string | null;
  family: string | null;
  description: string | null;
  pricingUnit: string | null;
  consumedUnit: string | null;
  billingStart: string | null;
}

function dimensionKey(d: UsageDimension): string {
  return JSON.stringify([d.subscription, d.zone, d.currency, d.service, d.family, d.description, d.pricingUnit, d.consumedUnit, d.billingStart]);
}

export interface FetchSnapshotOptions {
  token: string;
  /** 指定账期（内部页的账期选择器）；缺省用最近一个 */
  selectedCycle?: Cycle;
  now?: number;
  transport?: BillingTransport;
}

/** 币种费用汇总（对应 BillingCalculator.calculate）。 */
export function calculateTotals(cycle: Cycle, subscriptions: FixedSubscription[], usage: UsageCharge[], now: number, complete: boolean): CurrencyTotals[] {
  const currencies = [...new Set([...subscriptions.map((s) => s.currency), ...usage.map((u) => u.currency)])].sort();
  return currencies.map((currency) => {
    let fixed = 0;
    let metered = 0;
    let knownFixed = true;
    let knownUsage = true;
    const seenFixed = new Map<string, number | null>();
    const seenUsage = new Map<string, string>();
    for (const item of subscriptions) {
      if (item.currency !== currency) continue;
      const key = `${item.id}|${item.period.start}|${item.period.end}`;
      if (seenFixed.has(key)) {
        if (seenFixed.get(key) !== item.price) knownFixed = false;
        continue;
      }
      seenFixed.set(key, item.price);
      const length = item.period.end - item.period.start;
      const overlap = Math.max(0, Math.min(cycle.end, item.period.end) - Math.max(cycle.start, item.period.start));
      if (length <= 0) {
        knownFixed = false;
        continue;
      }
      if (overlap === 0) continue;
      if (item.price == null) {
        knownFixed = false;
        continue;
      }
      fixed += item.price * (overlap / length);
    }
    for (const item of usage) {
      if (item.currency !== currency) continue;
      const signature = JSON.stringify([item.currency, item.period.start, item.period.end, item.cost, item.serviceName]);
      if (seenUsage.has(item.id)) {
        if (seenUsage.get(item.id) !== signature) knownUsage = false;
        continue;
      }
      seenUsage.set(item.id, signature);
      if (item.period.end <= cycle.start || item.period.start >= cycle.end) continue;
      if (!(item.period.start >= cycle.start && item.period.end <= cycle.end && item.period.end > item.period.start) || item.cost == null) {
        knownUsage = false;
        continue;
      }
      metered += item.cost;
    }
    const elapsed = Math.min(Math.max(now - cycle.start, 0), cycle.end - cycle.start);
    const duration = cycle.end - cycle.start;
    const forecast = knownFixed && knownUsage && elapsed > 0 && duration > 0 ? fixed + metered * (duration / elapsed) : null;
    return { currency, fixedCost: fixed, usageCost: metered, forecastCost: complete ? forecast : null, isComplete: complete && knownFixed && knownUsage };
  });
}

/** 对应 CloudflareService.projectedUsage：有可用免费额度投影的产品按额度估算，其余直线外推；不可预测返回 null。 */
function projectedUsage(cycle: Cycle, charges: UsageCharge[], quotas: UsageQuota[]): number | null {
  const groups = new Map<string, UsageCharge[]>();
  for (const charge of charges) {
    const key = `${charge.serviceName}\u0000${charge.currency}`;
    const list = groups.get(key) ?? [];
    list.push(charge);
    groups.set(key, list);
  }
  let sum = 0;
  for (const rows of groups.values()) {
    const serviceName = rows[0].serviceName;
    const quota = quotas.find((q) => q.serviceName === serviceName && q.currency === rows[0].currency);
    if (
      quota != null && quota.isComplete && quota.included != null && quota.projectedOverageCost != null &&
      matchProduct(serviceName)?.unitPrice != null && rows.every((r) => r.cost != null && r.period.end > cycle.start)
    ) {
      const incurred = rows.reduce((acc, r) => acc + (r.cost ?? 0), 0);
      sum += Math.max(incurred, quota.projectedOverageCost);
      continue;
    }
    for (const charge of rows) {
      const end = charge.period.end;
      if (!(end > cycle.start)) return null;
      const part = calculateTotals(cycle, [], [charge], end, true)[0];
      if (!part || !part.isComplete || part.forecastCost == null) return null;
      sum += part.forecastCost;
    }
  }
  return sum;
}

/** 对应 CloudflareService.swift 中 totals 的逐 charge 精化 forecast。 */
function refineForecasts(cycle: Cycle, normalized: UsageCharge[], charges: UsageCharge[], rawTotals: CurrencyTotals[], now: number, quotas: UsageQuota[]): CurrencyTotals[] {
  return rawTotals.map((total) => {
    const relevant = normalized.filter((u) => u.currency === total.currency);
    const canForecast = total.isComplete && relevant.length > 0 && charges.filter((c) => c.currency === total.currency).every((c) => c.period.end <= now);
    const projected = canForecast ? projectedUsage(cycle, relevant, quotas) : null;
    return { ...total, forecastCost: projected != null && total.fixedCost != null ? total.fixedCost + projected : null };
  });
}

export async function fetchSnapshot(accountId: string, options: FetchSnapshotOptions): Promise<BillingSnapshot> {
  const { token } = options;
  const now = options.now ?? Date.now();
  const transport = options.transport;
  const base = `/accounts/${accountId}`;

  const info = await apiGet<RawInfo>(`${base}/billable-usage/info`, token, { transport });
  if (!info.result.covered) throw new BillingApiError('unsupportedAccount', 'account is not covered by billable usage');
  const anchors: AnchorInfo[] = (info.result.subscriptions ?? []).map((a) => ({
    id: a.id ?? null,
    anchor: parseIso(a.billing_cycle_anchor_timestamp),
    start: parseIso(a.start_timestamp),
    end: parseIso(a.end_timestamp),
  }));
  const cycles = deriveCycles(anchors, now);
  const cycle = options.selectedCycle ?? cycles[cycles.length - 1];
  if (!cycle) throw new BillingApiError('noBillingCycle', 'no billing cycle available');

  const records = await apiGet<RawUsage[]>(`${base}/billable-usage`, token, {
    transport,
    query: [
      ['from', utcDateISO(cycle.start)],
      ['to', utcDateISO(Math.min(cycle.end, now))],
    ],
  });

  const issues: string[] = [];
  const all: SubscriptionInput[] = [];

  // 账户级订阅；除令牌问题外失败仅记诊断
  try {
    const accountSubscriptions = await apiGet<RawSubscription[]>(`${base}/subscriptions`, token, { transport, diagnostic: true });
    for (const item of accountSubscriptions.result) all.push({ item, name: 'Account', source: 'account' });
  } catch (error) {
    if (isBillingError(error, 'invalidToken')) throw error;
    issues.push(diagnosticIssue('account subscriptions', error));
  }

  // zone 订阅：分页拉取 zones，逐 zone 查询订阅（免费 zone 404+1207 静默跳过）
  try {
    let page = 1;
    for (;;) {
      const zones = await apiGet<RawZone[]>('/zones', token, {
        transport,
        query: [
          ['account.id', accountId],
          ['page', String(page)],
          ['per_page', '50'],
        ],
      });
      for (const zone of zones.result) {
        try {
          const subscription = await apiGet<RawSubscription | null>(`/zones/${zone.id}/subscription`, token, { transport, diagnostic: true });
          if (subscription.result) all.push({ item: subscription.result, name: zone.name, source: 'zone' });
        } catch (error) {
          if (isBillingError(error, 'invalidToken')) throw error;
          if (
            error instanceof BillingApiError &&
            error.kind === 'requestFailure' &&
            error.status === 404 &&
            (error.codes ?? []).length === 1 &&
            (error.codes ?? [])[0] === 1207 &&
            error.noActiveSubscription === true
          ) {
            // Cloudflare 明确表示该 zone 没有活动订阅（免费计划）
          } else {
            issues.push(diagnosticIssue('zone subscription', error));
          }
        }
      }
      const totalPages = zones.pageInfo?.total_pages;
      if (totalPages == null) {
        issues.push('Zone pagination unavailable');
        break;
      }
      if (page >= totalPages) break;
      page += 1;
    }
  } catch (error) {
    if (isBillingError(error, 'invalidToken')) throw error;
    issues.push(diagnosticIssue('zones', error));
  }

  const { fixed, calculationFixed, fixedEstimate } = collectFixedSubscriptions(all, anchors, cycle, issues);

  // ---- 用量行 ----
  const nonUsageIssueCount = issues.length;
  const usageKeys = new Set<string>();
  const dimensions = new Map<string, UsageDimension>();
  const cumulativeCosts = new Map<string, number | null>();
  const quantities = new Map<string, { consumed: number | null; billable: number | null }>();
  const charges: UsageCharge[] = [];
  records.result.forEach((item, index) => {
    const billingStartRaw = item.BillingPeriodStart;
    if (billingStartRaw != null) {
      const parsed = parseIso(billingStartRaw);
      if (parsed == null) {
        issues.push(`Invalid usage billing period: ${index}`);
        return;
      }
      if (parsed !== cycle.start) return;
    } else {
      issues.push(`Missing usage billing period: ${index}`);
    }
    const currency = item.BillingCurrency;
    const start = parseIso(item.ChargePeriodStart);
    const end = parseIso(item.ChargePeriodEnd);
    if (currency == null || start == null || end == null) {
      issues.push(`Incomplete usage row ${index}`);
      return;
    }
    if (item.ContractedCost == null) issues.push(`Missing usage cost: ${index}`);
    const identity = JSON.stringify([
      item.SubscriptionId ?? null,
      item.ZoneId ?? null,
      item.ServiceName ?? null,
      item.ServiceFamilyName ?? null,
      item.ChargeDescription ?? null,
      item.PricingUnit ?? null,
      item.ConsumedUnit ?? null,
      item.BillingCurrency ?? null,
      item.BillingPeriodStart ?? null,
      item.ChargePeriodStart ?? null,
      item.ChargePeriodEnd ?? null,
    ]);
    if (!usageKeys.has(identity)) {
      usageKeys.add(identity);
      dimensions.set(identity, {
        subscription: item.SubscriptionId ?? null,
        zone: item.ZoneId ?? null,
        currency: item.BillingCurrency ?? null,
        service: item.ServiceName ?? null,
        family: item.ServiceFamilyName ?? null,
        description: item.ChargeDescription ?? null,
        pricingUnit: item.PricingUnit ?? null,
        consumedUnit: item.ConsumedUnit ?? null,
        billingStart: item.BillingPeriodStart ?? null,
      });
      cumulativeCosts.set(identity, lenientNumber(item.CumulatedContractedCost));
      quantities.set(identity, { consumed: lenientNumber(item.ConsumedQuantity), billable: lenientNumber(item.CumulatedPricingQuantity) });
    } else {
      issues.push(`Ambiguous duplicate usage dimensions: ${index}`);
    }
    const serviceName = item.ServiceName ?? '';
    charges.push({
      id: identity,
      currency,
      cost: lenientNumber(item.ContractedCost),
      period: { start, end },
      serviceName: matchProduct(serviceName)?.name ?? serviceName,
    });
  });

  // KV 存储用量来源诊断（校准累计字段可信度）
  const usageDiagnostics: UsageSourceDiagnostic[] = [];
  const kvRows = records.result.filter((row) => {
    const name = (row.ServiceName ?? '').toLowerCase();
    if (!name.includes('kv storage')) return false;
    const billingStart = parseIso(row.BillingPeriodStart);
    return billingStart != null && billingStart === cycle.start;
  });
  if (kvRows.length > 0) {
    const groups = new Map<string, RawUsage[]>();
    for (const row of kvRows) {
      const key = [row.SubscriptionId, row.ZoneId, row.BillingCurrency, row.ServiceName, row.ServiceFamilyName, row.ChargeDescription, row.PricingUnit, row.ConsumedUnit].map((v) => v ?? '').join('|');
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    let comparable = true;
    let differs = false;
    for (const rows of groups.values()) {
      const ordered = [...rows].sort((a, b) => (parseIso(a.ChargePeriodEnd) ?? Number.NEGATIVE_INFINITY) - (parseIso(b.ChargePeriodEnd) ?? Number.NEGATIVE_INFINITY));
      const ends = ordered.map((r) => parseIso(r.ChargePeriodEnd)).filter((v): v is number => v != null);
      const last = ordered[ordered.length - 1];
      const cumulative = last ? lenientNumber(last.CumulatedContractedCost) : null;
      const allCostsPresent = rows.every((r) => lenientNumber(r.ContractedCost) != null);
      if (!(ends.length === rows.length && new Set(ends).size === ends.length && cumulative != null && allCostsPresent)) {
        comparable = false;
        continue;
      }
      const sum = rows.reduce((acc, r) => acc + (lenientNumber(r.ContractedCost) ?? 0), 0);
      if (sum !== cumulative) differs = true;
    }
    const dayStart = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
    usageDiagnostics.push({
      kind: 'kv-storage',
      allCumulativePresent: kvRows.every((r) => lenientNumber(r.CumulatedContractedCost) != null),
      periodSumDiffersFromLatestCumulative: comparable ? differs : null,
      includesCurrentUTCDay: kvRows.some((row) => {
        const start = parseIso(row.ChargePeriodStart);
        return start != null && start >= dayStart && start <= now;
      }),
      hasFuturePeriodEnd: kvRows.some((row) => {
        const end = parseIso(row.ChargePeriodEnd);
        return end != null && end > now;
      }),
    });
  }

  // ---- 用量归一化：优先累计费用，否则期内求和 ----
  const firstByID = new Map<string, UsageCharge>();
  for (const charge of charges) if (!firstByID.has(charge.id)) firstByID.set(charge.id, charge);

  const dimensionGroups = new Map<string, [UsageDimension, UsageCharge][]>();
  for (const charge of firstByID.values()) {
    const dimension = dimensions.get(charge.id);
    if (!dimension) continue;
    const key = dimensionKey(dimension);
    const list = dimensionGroups.get(key) ?? [];
    list.push([dimension, charge]);
    dimensionGroups.set(key, list);
  }

  const normalized: UsageCharge[] = [];
  const sources = new Map<string, string>();
  for (const pairs of dimensionGroups.values()) {
    const group = pairs.map(([, charge]) => charge).sort((a, b) => a.period.end - b.period.end);
    const eligibleRows = group.filter((c) => c.period.start >= cycle.start && c.period.end <= Math.min(now, cycle.end) && c.period.end > c.period.start);
    for (let i = 0; i + 1 < eligibleRows.length; i++) {
      const prior = eligibleRows[i];
      const next = eligibleRows[i + 1];
      if (next.period.start < prior.period.end || next.period.end === prior.period.end) {
        issues.push('Ambiguous overlapping usage periods');
      }
    }
    if (eligibleRows.length !== group.length) issues.push('Usage outside observable cycle coverage');
    const latest = eligibleRows[eligibleRows.length - 1];
    if (!latest) continue;
    const cumulative = cumulativeCosts.get(latest.id) ?? null;
    const known = eligibleRows.every((c) => c.cost != null);
    const amount = cumulative != null ? cumulative : known ? eligibleRows.reduce((acc, c) => acc + (c.cost ?? 0), 0) : null;
    sources.set(latest.id, cumulative != null ? 'cumulative' : 'period-sum');
    normalized.push({ id: latest.id, currency: latest.currency, cost: amount, period: { start: cycle.start, end: latest.period.end }, serviceName: latest.serviceName });
  }

  // ---- 产品汇总与币种合计 ----
  const productGroups = new Map<string, UsageCharge[]>();
  for (const charge of normalized) {
    const key = `${charge.serviceName}\u0000${charge.currency}`;
    const list = productGroups.get(key) ?? [];
    list.push(charge);
    productGroups.set(key, list);
  }
  const sourceAsOf = normalized.length > 0 ? Math.min(...normalized.map((c) => c.period.end)) : null;
  const products: UsageProductTotal[] = [...productGroups.values()].map((rows) => {
    const valid = rows.every((r) => r.cost != null) && issues.length === nonUsageIssueCount;
    const sourceSet = new Set(rows.map((r) => sources.get(r.id)).filter((s): s is string => s != null));
    const serviceName = rows[0].serviceName;
    const currency = rows[0].currency;
    const rawServiceNames = [...new Set(rows.map((r) => dimensions.get(r.id)?.service ?? '').filter(Boolean))].sort();
    return {
      serviceName,
      currency,
      cost: rows.reduce((acc, r) => acc + (r.cost ?? 0), 0),
      source: sourceSet.size === 1 ? (sourceSet.values().next().value as string) : 'mixed',
      isComplete: valid,
      rawServiceNames,
    };
  }).sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : a.serviceName < b.serviceName ? -1 : a.serviceName > b.serviceName ? 1 : 0));

  if (fixed.length === 0 && charges.length === 0) issues.push('No currency or charge data available');

  // ---- 免费额度投影输入（每 API 维度一行）----
  const quantityRows: QuantityObservation[] = [];
  for (const charge of firstByID.values()) {
    const dimension = dimensions.get(charge.id);
    if (!dimension) continue;
    const quantity = quantities.get(charge.id);
    quantityRows.push({
      dimensionKey: dimensionKey(dimension),
      serviceName: charge.serviceName,
      currency: charge.currency,
      period: charge.period,
      consumed: quantity?.consumed ?? null,
      cumulativeBillable: quantity?.billable ?? null,
      cost: charge.cost,
    });
  }
  const usageQuotas = buildUsageQuotas(cycle, now, quantityRows);

  const rawTotals = calculateTotals(cycle, calculationFixed, normalized, sourceAsOf ?? cycle.start, issues.length === 0);
  const totals = refineForecasts(cycle, normalized, charges, rawTotals, now, usageQuotas);

  // 每产品消耗合计（与 quota.used 同口径：仅账期内已观察行），供每日快照/趋势
  const quantityGroups = new Map<string, QuantityObservation[]>();
  for (const row of quantityRows) {
    if (!(row.period.start >= cycle.start && row.period.end <= Math.min(now, cycle.end) && row.period.end > row.period.start)) continue;
    const key = `${row.serviceName}\u0000${row.currency}`;
    const list = quantityGroups.get(key) ?? [];
    list.push(row);
    quantityGroups.set(key, list);
  }
  const usageQuantities = [...quantityGroups.entries()].map(([key, list]) => {
    const [serviceName, currency] = key.split('\u0000');
    const anyValue = list.some((r) => r.consumed != null);
    return { serviceName, currency, consumed: anyValue ? list.reduce((acc, r) => acc + (r.consumed ?? 0), 0) : null };
  });

  const isComplete = issues.length === 0 && totals.every((t) => t.isComplete && t.fixedCost != null && t.usageCost != null);
  const forecastNote = sourceAsOf == null
    ? 'No observed usage period end is available for forecasting.'
    : totals.some((t) => t.forecastCost == null)
      ? 'Forecast unavailable for incomplete or unobserved usage.'
      : null;

  return {
    accountId,
    cycles,
    totals,
    checkedAt: now,
    selectedCycle: cycle,
    sourceAsOf,
    fixedCostIsEstimate: fixedEstimate,
    fixedEstimateNote: fixedEstimate ? 'Adjacent service periods use the current subscription price; historical or future prices may differ.' : null,
    forecastIsEstimate: true,
    forecastNote,
    isComplete,
    subscriptions: fixed,
    issues,
    usageDiagnostics,
    usageProductTotals: products,
    usageQuotas,
    usageQuantities,
  };
}
