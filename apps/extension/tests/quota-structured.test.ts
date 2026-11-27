/** 结构化额度投影测试（移植 Swift UsageQuotaTests 关键用例）。 */
import { describe, expect, it } from 'vitest';
import { buildUsageQuotas, RECENT_WINDOW_MS, WARN_FRACTION, type QuantityObservation } from '../lib/quota';
import { DAY_MS } from '../lib/cloudflare/cycle';

const CYCLE = { start: Date.UTC(2026, 9, 17), end: Date.UTC(2026, 10, 17) };

/** 生成第 i 天（从账期起）一行观察；consumed 为该日用量。 */
function dayRow(dayIndex: number, consumed: number | null, extra: Partial<QuantityObservation> = {}): QuantityObservation {
  const start = CYCLE.start + dayIndex * DAY_MS;
  return {
    dimensionKey: 'dim1',
    serviceName: 'Workers CPU ms',
    currency: 'USD',
    period: { start, end: start + DAY_MS },
    consumed,
    cumulativeBillable: null,
    cost: consumed != null ? consumed * 2e-8 : null,
    ...extra,
  };
}

describe('buildUsageQuotas', () => {
  it('近期速率优先（recent basis），支持 7 天窗口加速', () => {
    const rows: QuantityObservation[] = [];
    for (let i = 0; i < 10; i++) rows.push(dayRow(i, 10)); // 10-17 ~ 10-26
    rows.push(dayRow(10, 40)); // 10-27 突增
    const now = CYCLE.start + 11 * DAY_MS; // 10-28
    const [quota] = buildUsageQuotas(CYCLE, now, rows);
    expect(quota).toBeDefined();
    expect(quota!.rateBasis).toBe('recent');
    expect(quota!.used).toBe(140);
    // recent = ends > asOf-7d → 10-21~10-27 七行：6×10 + 40 = 100 / 7 天
    expect(quota!.dailyRate).toBeCloseTo(100 / 7, 9);
    expect(quota!.projectedTotal).toBeCloseTo(140 + (100 / 7) * 20, 6); // 剩余 20 天
    expect(quota!.includedSource).toBe('catalog');
    expect(quota!.included).toBe(30_000_000);
    expect(quota!.status).toBe('ok');
  });

  it('观测不足整个账期才用 recent，否则 cycle 平均', () => {
    // 仅一天观测（第一天）：recentStart = cycle.start → cycle basis
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.start + DAY_MS, [dayRow(0, 10)]);
    expect(quota!.rateBasis).toBe('cycle');
    expect(quota!.dailyRate).toBeCloseTo(10, 9);
  });

  it('≥70% 且不在本账期内耗尽 → warn', () => {
    const rows: QuantityObservation[] = [];
    for (let i = 0; i < 25; i++) rows.push(dayRow(i, 880_000)); // 25 天 × 88 万 = 2200 万
    const now = CYCLE.start + 25 * DAY_MS; // 11-11，剩 6 天
    const [quota] = buildUsageQuotas(CYCLE, now, rows);
    expect(quota!.used).toBe(22_000_000);
    expect(quota!.used / quota!.included!).toBeGreaterThanOrEqual(WARN_FRACTION);
    expect(quota!.status).toBe('warn');
    expect(quota!.exhaustionDate).toBeNull(); // 剩余速率外推超出账期末
  });

  it('按当前速率将在账期内用尽 → danger + 耗尽日', () => {
    const rows: QuantityObservation[] = [];
    for (let i = 0; i < 25; i++) rows.push(dayRow(i, 1_000_000)); // 2500 万
    const now = CYCLE.start + 25 * DAY_MS; // 11-11
    const [quota] = buildUsageQuotas(CYCLE, now, rows);
    expect(quota!.status).toBe('danger');
    // 每日 100 万，剩 500 万 → 5 天后耗尽（11-16，仍在账期内）
    expect(quota!.exhaustionDate).toBe(CYCLE.start + 30 * DAY_MS);
    expect(quota!.projectedOverageCost).toBeGreaterThan(0);
  });

  it('API 反推额度（used - billable）优先于 catalog', () => {
    const rows = [dayRow(0, 100, { cumulativeBillable: 30 }), dayRow(1, 50, { cumulativeBillable: 80 })];
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.start + 2 * DAY_MS, rows);
    expect(quota!.includedSource).toBe('api');
    expect(quota!.included).toBe(70); // 150 - 80
    expect(quota!.status).toBe('exhausted');
  });

  it('任一维度缺累计可计量值时 billable 整体为 null', () => {
    const rows = [
      dayRow(0, 100, { dimensionKey: 'a', cumulativeBillable: 30 }),
      dayRow(0, 10, { dimensionKey: 'b', cumulativeBillable: null }),
    ];
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.start + DAY_MS, rows);
    expect(quota!.billable).toBeNull();
    expect(quota!.includedSource).toBe('catalog');
  });

  it('超额按 billingBlock 整块向上取整（DO Duration：略超 1M → 计 2 块）', () => {
    const rows = [{ ...dayRow(30, 1_407_000), serviceName: 'Durable Objects Compute Duration' }];
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.end, rows);
    // 超额 1,007,000 → 2 × 1M × $12.50/M = $25，而非未取整的 ~$12.59
    expect(quota!.included).toBe(400_000);
    expect(quota!.projectedTotal - 400_000).toBe(1_007_000);
    expect(quota!.projectedOverageCost).toBeCloseTo(25, 8);
  });

  it('超额恰为整块时不多计（恰好 1M → $12.50）', () => {
    const rows = [{ ...dayRow(30, 1_400_000), serviceName: 'Durable Objects Compute Duration' }];
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.end, rows);
    expect(quota!.projectedTotal - 400_000).toBe(1_000_000);
    expect(quota!.projectedOverageCost).toBeCloseTo(12.5, 8);
  });

  it('gauge（存储水位）与未知产品跳过', () => {
    const kv: QuantityObservation[] = [{ ...dayRow(0, 0.5), serviceName: 'KV Storage' }];
    const unknown: QuantityObservation[] = [{ ...dayRow(0, 5), serviceName: 'Mystery Product' }];
    expect(buildUsageQuotas(CYCLE, CYCLE.start + DAY_MS, kv)).toHaveLength(0);
    expect(buildUsageQuotas(CYCLE, CYCLE.start + DAY_MS, unknown)).toHaveLength(0);
  });

  it('consumed 缺失标记 isComplete=false，且不计入 used', () => {
    const rows = [dayRow(0, 10), dayRow(1, null)];
    const [quota] = buildUsageQuotas(CYCLE, CYCLE.start + 2 * DAY_MS, rows);
    expect(quota!.isComplete).toBe(false);
    expect(quota!.used).toBe(10);
  });

  it('RECENT_WINDOW_MS 为 7 天', () => {
    expect(RECENT_WINDOW_MS).toBe(7 * DAY_MS);
  });
});
