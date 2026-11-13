/** 预警聚合测试：预算阈值、去重键、badge 计算、额度排序。 */
import { describe, expect, it } from 'vitest';
import {
  budgetNotifyText,
  budgetNoticeKey,
  collectAlerts,
  compareQuotaAlerts,
  computeBadge,
  evaluateBudget,
  needsAttention,
  quotaNotifyText,
  quotaNoticeKey,
} from '../lib/alerts';
import type { BillingSnapshot, CurrencyTotals, UsageQuota } from '../lib/cloudflare/types';

const CYCLE_START = Date.UTC(2026, 9, 17);

function quota(overrides: Partial<UsageQuota>): UsageQuota {
  return {
    serviceName: 'Workers CPU ms',
    currency: 'USD',
    unit: 'ms',
    used: 1,
    billable: null,
    included: 100,
    includedSource: 'catalog',
    asOf: CYCLE_START + 1000,
    dailyRate: 1,
    rateBasis: 'cycle',
    projectedTotal: 2,
    exhaustionDate: null,
    status: 'ok',
    projectedOverageCost: null,
    points: [],
    isComplete: true,
    ...overrides,
  };
}

function snapshot(overrides: Partial<BillingSnapshot> = {}): BillingSnapshot {
  return {
    accountId: 'acc1',
    cycles: [{ start: CYCLE_START, end: CYCLE_START + 31 * 86_400_000 }],
    totals: [],
    checkedAt: CYCLE_START,
    selectedCycle: { start: CYCLE_START, end: CYCLE_START + 31 * 86_400_000 },
    sourceAsOf: null,
    fixedCostIsEstimate: false,
    fixedEstimateNote: null,
    forecastIsEstimate: true,
    forecastNote: null,
    isComplete: true,
    subscriptions: [],
    issues: [],
    usageDiagnostics: [],
    usageProductTotals: [],
    usageQuotas: [],
    usageQuantities: [],
    ...overrides,
  };
}

describe('evaluateBudget', () => {
  it('80% / 100% / forecast 三档', () => {
    expect(evaluateBudget(79, 99, 100, 'USD', CYCLE_START)).toHaveLength(0);
    expect(evaluateBudget(80, 0, 100, 'USD', CYCLE_START).map((e) => e.threshold)).toEqual(['80']);
    expect(evaluateBudget(100, 0, 100, 'USD', CYCLE_START).map((e) => e.threshold)).toEqual(['80', '100']);
    expect(evaluateBudget(50, 120, 100, 'USD', CYCLE_START).map((e) => e.threshold)).toEqual(['forecast']);
    expect(evaluateBudget(120, 120, 100, 'USD', CYCLE_START).map((e) => e.threshold)).toEqual(['80', '100', 'forecast']);
  });

  it('预算为 0 或负数不触发', () => {
    expect(evaluateBudget(100, 100, 0, 'USD', CYCLE_START)).toHaveLength(0);
    expect(evaluateBudget(100, 100, -5, 'USD', CYCLE_START)).toHaveLength(0);
  });

  it('去重键包含币种、账期秒与阈值', () => {
    const events = evaluateBudget(100, 0, 100, 'USD', CYCLE_START);
    const event100 = events.find((e) => e.threshold === '100')!;
    expect(event100.key).toBe(`USD:${Math.floor(CYCLE_START / 1000)}:100`);
  });
});

describe('needsAttention / compareQuotaAlerts', () => {
  it('danger 与 exhausted 需要关注，warn 不需要', () => {
    expect(needsAttention(quota({ status: 'danger' }))).toBe(true);
    expect(needsAttention(quota({ status: 'exhausted' }))).toBe(true);
    expect(needsAttention(quota({ status: 'warn' }))).toBe(false);
    expect(needsAttention(quota({ status: 'ok' }))).toBe(false);
  });

  it('排序：exhausted 优先 → 耗尽日早者在前 → 服务名', () => {
    const dangerLate = quota({ serviceName: 'B', status: 'danger', exhaustionDate: CYCLE_START + 5000 });
    const dangerEarly = quota({ serviceName: 'A', status: 'danger', exhaustionDate: CYCLE_START + 1000 });
    const exhausted = quota({ serviceName: 'C', status: 'exhausted', exhaustionDate: CYCLE_START + 9000 });
    const sorted = [dangerLate, exhausted, dangerEarly].sort(compareQuotaAlerts);
    expect(sorted.map((q) => q.serviceName)).toEqual(['C', 'A', 'B']);
  });
});

describe('collectAlerts / computeBadge', () => {
  const totals: CurrencyTotals[] = [{ currency: 'USD', fixedCost: 5, usageCost: 10, forecastCost: 30, isComplete: true }];
  const snapshots = {
    acc1: snapshot({ usageQuotas: [quota({ status: 'danger' }), quota({ serviceName: 'Other', status: 'warn' })], totals }),
  };
  const budgets = { 'acc1:USD': { enabled: true, amount: 25 } };

  it('聚合额度预警与预算触发', () => {
    const summary = collectAlerts(snapshots, budgets);
    expect(summary.quotaAlerts).toHaveLength(1);
    expect(summary.quotaAlerts[0]!.quota.status).toBe('danger');
    expect(summary.quotaAlerts[0]!.cycleStart).toBe(CYCLE_START);
    expect(summary.budgetAlerts).toHaveLength(1); // forecast 30 ≥ 25
    expect(summary.alertCount).toBe(2);
  });

  it('禁用的预算不触发', () => {
    const summary = collectAlerts(snapshots, { 'acc1:USD': { enabled: false, amount: 25 } });
    expect(summary.budgetAlerts).toHaveLength(0);
    expect(summary.alertCount).toBe(1);
  });

  it('badge：无预警为空文本，有预警为数量', () => {
    expect(computeBadge(collectAlerts(snapshots, budgets), 'zh')).toMatchObject({ text: '2' });
    const empty = collectAlerts({ acc1: snapshot() }, budgets);
    expect(computeBadge(empty, 'zh').text).toBe('');
  });
});

describe('通知文案与去重键', () => {
  it('quota 去重键 = 账户.账期.币种.产品.级别', () => {
    const key = quotaNoticeKey('acc1', quota({ status: 'danger', serviceName: 'Workers CPU ms', currency: 'USD' }), CYCLE_START);
    expect(key).toBe(`acc1.quota.${Math.floor(CYCLE_START / 1000)}.USD.Workers CPU ms.danger`);
  });

  it('budget 去重键复用事件 key', () => {
    const event100 = evaluateBudget(100, 0, 100, 'USD', CYCLE_START).find((e) => e.threshold === '100')!;
    expect(budgetNoticeKey('acc1', event100)).toBe(`acc1.budget.USD:${Math.floor(CYCLE_START / 1000)}:100`);
  });

  it('额度通知文案含产品名与超额金额', () => {
    const text = quotaNotifyText(quota({ status: 'danger', serviceName: 'Workers CPU ms', exhaustionDate: CYCLE_START + 5 * 86_400_000, projectedOverageCost: 0.42 }), 'zh');
    expect(text).toContain('Workers CPU ms');
    expect(text).toContain('0.42');
  });

  it('预算通知文案含币种与阈值', () => {
    const [event] = evaluateBudget(100, 0, 100, 'USD', CYCLE_START);
    const text = budgetNotifyText({ accountId: 'acc1', currency: 'USD', actual: 100, forecast: null, budget: 100, events: [event!] }, 'zh');
    expect(text).toContain('USD');
    expect(text).toContain('100');
  });
});
