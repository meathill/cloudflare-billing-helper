/** Token 管线服务测试：账期推算、错误分类、重试、摊配递推、LenientNumber、免费 zone 静默。 */
import { describe, expect, it } from 'vitest';
import { fetchSnapshot } from '../lib/cloudflare/service';
import { BillingApiError, safeErrorSummary, type BillingTransport } from '../lib/cloudflare/api';
import { deriveCycles, shiftPeriod } from '../lib/cloudflare/cycle';

const ACCOUNT = 'a'.repeat(32);

interface Route {
  match: (pathname: string) => boolean;
  status?: number;
  body: unknown;
  headers?: Record<string, string>;
}

function transportOf(routes: Route[]): { transport: BillingTransport; calls: string[] } {
  const calls: string[] = [];
  const transport: BillingTransport = async (url) => {
    calls.push(url);
    const u = new URL(url);
    // 去掉 /client/v4 前缀，路由按 API 路径书写
    const path = u.pathname.replace(/^\/client\/v4/, '') || '/';
    const route = routes.find((r) => r.match(path));
    if (!route) throw new Error(`unmatched: ${path}`);
    return {
      text: JSON.stringify(route.body),
      status: route.status ?? 200,
      headers: new Headers(route.headers),
    };
  };
  return { transport, calls };
}

function envelope(result: unknown, extra: Record<string, unknown> = {}): unknown {
  return { success: true, result, result_info: { page: 1, per_page: 50, total_pages: 1, ...extra } };
}

const NOW = Date.UTC(2026, 10, 5); // 2026-11-05 UTC

const INFO_RESULT = [
  { id: 'anchor1', billing_cycle_anchor_timestamp: '2026-03-17T00:00:00Z', start_timestamp: '2026-10-17T00:00:00Z', end_timestamp: null },
];

/** anchor 日 17 → 当前账期 10-17 ~ 11-17（UTC）。 */
function baseRoutes(usageRows: unknown[], subscriptions: unknown[] = []): Route[] {
  return [
    { match: (p) => p === '/zones', body: envelope([], { total_pages: 1 }) },
    { match: (p) => p.endsWith('/billable-usage/info'), body: envelope({ covered: true, subscriptions: INFO_RESULT }) },
    { match: (p) => p.endsWith('/billable-usage'), body: envelope(usageRows) },
    { match: (p) => p.endsWith('/subscriptions'), body: envelope(subscriptions) },
  ];
}

function usageRow(overrides: Record<string, unknown>): unknown {
  return {
    BillingCurrency: 'USD',
    ContractedCost: 0.01,
    CumulatedContractedCost: 0.01,
    ConsumedQuantity: 10,
    CumulatedPricingQuantity: null,
    ChargePeriodStart: '2026-10-17T00:00:00Z',
    ChargePeriodEnd: '2026-10-18T00:00:00Z',
    ServiceName: 'Workers CPU ms',
    ServiceFamilyName: 'Workers',
    SubscriptionId: null,
    ZoneId: null,
    BillingPeriodStart: '2026-10-17T00:00:00Z',
    PricingUnit: 'ms',
    ConsumedUnit: 'ms',
    ChargeDescription: 'Workers CPU',
    ...overrides,
  };
}

describe('deriveCycles', () => {
  it('按锚日推算账期，31 号锚点在 30 天月份取月末', () => {
    const anchors = [{ anchor: Date.UTC(2026, 0, 31), start: Date.UTC(2026, 0, 31), end: null }];
    const cycles = deriveCycles(anchors, Date.UTC(2026, 10, 5));
    expect(cycles).toHaveLength(1);
    expect(cycles[0]!.start).toBe(Date.UTC(2026, 9, 31)); // 2026-10-31
    expect(cycles[0]!.end).toBe(Date.UTC(2026, 10, 30)); // 2026-11-30
  });

  it('候选起点在未来时回退上个月', () => {
    const anchors = [{ anchor: Date.UTC(2026, 2, 17), start: Date.UTC(2026, 2, 17), end: null }];
    const cycles = deriveCycles(anchors, Date.UTC(2026, 10, 5)); // 11-05，17 号未到
    expect(cycles[0]!.start).toBe(Date.UTC(2026, 9, 17));
    expect(cycles[0]!.end).toBe(Date.UTC(2026, 10, 17));
  });

  it('已结束的锚点不产生账期', () => {
    const anchors = [{ anchor: Date.UTC(2026, 2, 17), start: Date.UTC(2026, 2, 17), end: Date.UTC(2026, 5, 17) }];
    expect(deriveCycles(anchors, Date.UTC(2026, 10, 5))).toHaveLength(0);
  });

  it('shiftPeriod 月递推钳制月长并保留时分秒', () => {
    const ref = Date.UTC(2026, 0, 31, 8, 30);
    const next = shiftPeriod(ref, 'monthly', 31, 1);
    expect(new Date(next!).getUTCMonth()).toBe(1);
    expect(new Date(next!).getUTCDate()).toBe(28); // 2 月无 31 号
    expect(new Date(next!).getUTCHours()).toBe(8);
  });
});

describe('fetchSnapshot', () => {
  it('covered=false 抛 unsupportedAccount', async () => {
    const { transport } = transportOf([{ match: (p) => p.endsWith('/billable-usage/info'), body: envelope({ covered: false, subscriptions: [] }) }]);
    await expect(fetchSnapshot(ACCOUNT, { token: 't', now: NOW, transport })).rejects.toMatchObject({ kind: 'unsupportedAccount' });
  });

  it('401 → invalidToken，403 → insufficientPermissions', async () => {
    const { transport } = transportOf([{ match: () => true, status: 401, body: { success: false, errors: [] } }]);
    await expect(fetchSnapshot(ACCOUNT, { token: 't', now: NOW, transport })).rejects.toMatchObject({ kind: 'invalidToken' });
    const { transport: t403 } = transportOf([{ match: () => true, status: 403, body: { success: false, errors: [] } }]);
    await expect(fetchSnapshot(ACCOUNT, { token: 't', now: NOW, transport: t403 })).rejects.toMatchObject({ kind: 'insufficientPermissions' });
  });

  it('5xx 按 Retry-After 重试后成功', async () => {
    const rows = [usageRow({})];
    const normal = transportOf(baseRoutes(rows));
    let infoCalls = 0;
    const transport: BillingTransport = async (url, init) => {
      if (new URL(url).pathname.endsWith('/billable-usage/info')) {
        infoCalls += 1;
        if (infoCalls === 1) {
          return { text: JSON.stringify(envelope({ covered: true, subscriptions: INFO_RESULT })), status: 500, headers: new Headers({ 'Retry-After': '0.01' }) };
        }
      }
      return normal.transport(url, init);
    };
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 18), transport });
    expect(infoCalls).toBe(2);
    expect(snapshot.cycles).toHaveLength(1);
    expect(snapshot.cycles[0]!.start).toBe(Date.UTC(2026, 9, 17));
  });

  it('LenientNumber 接受字符串数量；billable 反推不成立时退回 catalog 额度', async () => {
    const rows = [
      usageRow({ ChargePeriodStart: '2026-10-17T00:00:00Z', ChargePeriodEnd: '2026-10-18T00:00:00Z', ConsumedQuantity: '10', CumulatedPricingQuantity: 6, CumulatedContractedCost: 0.01 }),
      usageRow({ ChargePeriodStart: '2026-10-18T00:00:00Z', ChargePeriodEnd: '2026-10-19T00:00:00Z', ConsumedQuantity: 40, CumulatedPricingQuantity: 60, CumulatedContractedCost: 0.05 }),
    ];
    const { transport } = transportOf(baseRoutes(rows));
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 19), transport });
    const quota = snapshot.usageQuotas.find((q) => q.serviceName === 'Workers CPU ms');
    expect(quota).toBeDefined();
    expect(quota!.used).toBe(50); // '10' 字符串也被解析
    expect(quota!.billable).toBe(60);
    expect(quota!.used).toBeLessThan(quota!.billable!); // 反推不成立
    expect(quota!.includedSource).toBe('catalog');
    expect(quota!.included).toBe(30_000_000);
    expect(quota!.status).toBe('ok');
  });

  it('API 反推（used > billable）覆盖 catalog 额度，回放耗尽日', async () => {
    const rows = [
      usageRow({ ChargePeriodStart: '2026-10-17T00:00:00Z', ChargePeriodEnd: '2026-10-18T00:00:00Z', ConsumedQuantity: '100', CumulatedPricingQuantity: 20, CumulatedContractedCost: 0.01 }),
      usageRow({ ChargePeriodStart: '2026-10-18T00:00:00Z', ChargePeriodEnd: '2026-10-19T00:00:00Z', ConsumedQuantity: 40, CumulatedPricingQuantity: 60, CumulatedContractedCost: 0.05 }),
    ];
    const { transport } = transportOf(baseRoutes(rows));
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 19), transport });
    const quota = snapshot.usageQuotas.find((q) => q.serviceName === 'Workers CPU ms');
    expect(quota!.includedSource).toBe('api');
    expect(quota!.included).toBe(80); // 140 - 60
    expect(quota!.status).toBe('exhausted');
    expect(quota!.exhaustionDate).toBe(Date.UTC(2026, 9, 18)); // 首日累计 100 ≥ 80
    expect(quota!.projectedOverageCost).toBeGreaterThan(0); // (projectedTotal - 80) × 2e-8
  });

  it('免费 zone（404 + 1207 + no active subscription）静默跳过，不产生 issue', async () => {
    const rows = [usageRow({})];
    const routes = baseRoutes(rows).filter((r) => !r.match('/zones'));
    routes.unshift({ match: (p) => p === '/zones', body: envelope([{ id: 'z1', name: 'example.com' }], { total_pages: 1 }) });
    routes.push({
      match: (p) => p === '/zones/z1/subscription',
      status: 404,
      body: { success: false, errors: [{ code: 1207, message: 'Account does not have an active subscription.' }] },
    });
    const { transport } = transportOf(routes);
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 18), transport });
    expect(snapshot.issues).toHaveLength(0);
  });

  it('订阅固定费按重叠分摊 + 月频递推补齐（fixedEstimate）', async () => {
    const rows = [usageRow({})];
    const subscriptions = [
      {
        id: 'sub1',
        currency: 'USD',
        price: 10,
        current_period_start: '2026-10-10T00:00:00Z',
        current_period_end: '2026-11-10T00:00:00Z',
        state: 'Paid',
        frequency: 'monthly',
        initial_period_start: '2025-10-10T00:00:00Z',
        rate_plan: { id: 'pro', currency: 'USD', externally_managed: false },
      },
    ];
    const { transport } = transportOf(baseRoutes(rows, subscriptions));
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 18), transport });
    expect(snapshot.fixedCostIsEstimate).toBe(true);
    // 期内重叠 10-17 ~ 11-10 = 24 天 / 31 天 × $10 + 递推段 11-10 ~ 11-17 = 7 天 / 30 天 × $10
    expect(snapshot.totals[0]!.fixedCost).toBeCloseTo(10 * (24 / 31) + 10 * (7 / 30), 6);
    expect(snapshot.subscriptions).toHaveLength(1);
  });

  it('有免费额度的产品按额度投影计费 forecast（而非直线外推已发生费用）', async () => {
    const rows: unknown[] = [];
    for (let day = 0; day < 10; day += 1) {
      rows.push(
        usageRow({
          ChargePeriodStart: `2026-10-${17 + day}T00:00:00Z`,
          ChargePeriodEnd: `2026-10-${18 + day}T00:00:00Z`,
          ConsumedQuantity: 7_000_000,
          CumulatedPricingQuantity: Math.max(0, 7 * (day + 1) - 30) * 1_000_000,
          // 每日 0.30 ≫ billable×unitPrice（40M×2e-8=0.80 累计），模拟取整后的偏高计费
          ContractedCost: 0.3,
          CumulatedContractedCost: null,
        }),
      );
    }
    rows.push(
      usageRow({
        ServiceName: 'Mystery Service',
        ChargeDescription: 'Mystery',
        ChargePeriodStart: '2026-10-17T00:00:00Z',
        ChargePeriodEnd: '2026-10-22T00:00:00Z',
        ContractedCost: 0.7,
        CumulatedContractedCost: null,
        ConsumedQuantity: 5,
        CumulatedPricingQuantity: null,
      }),
    );
    const subscriptions = [
      {
        id: 'sub1',
        currency: 'USD',
        price: 31,
        current_period_start: '2026-10-17T00:00:00Z',
        current_period_end: '2026-11-17T00:00:00Z',
        state: 'Paid',
        frequency: 'monthly',
        initial_period_start: '2025-10-17T00:00:00Z',
        rate_plan: { id: 'pro', currency: 'USD', externally_managed: false },
      },
    ];
    const { transport } = transportOf(baseRoutes(rows, subscriptions));
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 29), transport });
    expect(snapshot.isComplete).toBe(true);
    const quota = snapshot.usageQuotas.find((q) => q.serviceName === 'Workers CPU ms');
    expect(quota).toBeDefined();
    // used 70M + 7M/天 × 21 天 = 217M；超额 187M × 2e-8 = 3.74
    expect(quota!.projectedOverageCost).toBeCloseTo(3.74, 8);
    const cpuIncurred = 10 * 0.3;
    const unknownForecast = 0.7 * (31 / 5); // 未知产品仍按直线外推
    const expected = 31 + Math.max(cpuIncurred, quota!.projectedOverageCost!) + unknownForecast;
    expect(snapshot.totals[0]!.forecastCost).toBeCloseTo(expected, 8);
    // 旧的直线外推会把 CPU 产品放大到 3 × 31/10 = 9.3
    const oldStraightLine = 31 + cpuIncurred * (31 / 10) + unknownForecast;
    expect(snapshot.totals[0]!.forecastCost!).toBeLessThan(oldStraightLine);
  });

  it('缺少账期标记的用量行记 issue 且快照不完整', async () => {
    const routes = baseRoutes([usageRow({ BillingPeriodStart: null })]);
    const { transport } = transportOf(routes);
    const snapshot = await fetchSnapshot(ACCOUNT, { token: 't', now: Date.UTC(2026, 9, 18), transport });
    expect(snapshot.issues.some((i) => i.startsWith('Missing usage billing period'))).toBe(true);
    expect(snapshot.isComplete).toBe(false);
  });
});

describe('safeErrorSummary', () => {
  it('脱敏 token、URL、邮箱、金额并截断', () => {
    const token = 'secret-token-abc123XYZ';
    const summary = safeErrorSummary([`GET https://api.cloudflare.com/client/v4/zones failed for user@x.com: cost $12.50 token ${token}`], token);
    expect(summary).not.toContain(token);
    expect(summary).not.toContain('https://');
    expect(summary).not.toContain('user@x.com');
    expect(summary).not.toContain('12.50');
    expect(summary).toContain('[redacted]');
  });
});

describe('BillingApiError', () => {
  it('kind 字段可用于分支', () => {
    const e = new BillingApiError('invalidToken', 'bad');
    expect(e.kind).toBe('invalidToken');
  });
});
