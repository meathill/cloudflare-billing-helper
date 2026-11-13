/** 后台刷新编排测试：成功写入、退避、令牌失效暂停/恢复、缺令牌。 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { backoffDelayMs } from '../lib/store';
import type { BillingSnapshot } from '../lib/cloudflare/types';
import type { BillingTransport } from '../lib/cloudflare/api';

/** 内存版 chrome.storage.local（vitest 环境无 chrome 全局） */
const mem = new Map<string, unknown>();
(globalThis as { chrome?: unknown }).chrome = {
  storage: {
    local: {
      get: async (key: string) => (mem.has(key) ? { [key]: structuredClone(mem.get(key)) } : {}),
      set: async (obj: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(obj)) mem.set(k, v);
      },
      remove: async (keys: string | string[]) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) mem.delete(k);
      },
    },
  },
};

function snapshotFixture(accountId: string): BillingSnapshot {
  const cycleStart = Date.UTC(2026, 9, 17);
  return {
    accountId,
    cycles: [{ start: cycleStart, end: cycleStart + 31 * 86_400_000 }],
    totals: [{ currency: 'USD', fixedCost: 5, usageCost: 10, forecastCost: 30, isComplete: true }],
    checkedAt: Date.UTC(2026, 10, 5),
    selectedCycle: { start: cycleStart, end: cycleStart + 31 * 86_400_000 },
    sourceAsOf: Date.UTC(2026, 10, 4),
    fixedCostIsEstimate: false,
    fixedEstimateNote: null,
    forecastIsEstimate: true,
    forecastNote: null,
    isComplete: true,
    subscriptions: [],
    issues: [],
    usageDiagnostics: [],
    usageProductTotals: [{ serviceName: 'Workers CPU ms', currency: 'USD', cost: 10, source: 'cumulative', isComplete: true, rawServiceNames: ['Workers CPU ms'] }],
    usageQuotas: [],
    usageQuantities: [{ serviceName: 'Workers CPU ms', currency: 'USD', consumed: 1234 }],
  };
}

const NOW = Date.UTC(2026, 10, 5);

beforeEach(() => {
  mem.clear();
  vi.resetModules();
});

describe('backoffDelayMs', () => {
  it('300s × 2^(n-1)，封顶 6 小时', () => {
    expect(backoffDelayMs(1)).toBe(300_000);
    expect(backoffDelayMs(2)).toBe(600_000);
    expect(backoffDelayMs(3)).toBe(1_200_000);
    expect(backoffDelayMs(9)).toBe(6 * 3_600_000);
  });
});

describe('refreshAll', () => {
  async function seedAccount(accountId: string, token?: string): Promise<void> {
    const { saveAccounts, setToken } = await import('../lib/store');
    await saveAccounts([{ id: accountId, name: 'Prod', addedAt: NOW }]);
    if (token) await setToken(accountId, token);
  }

  it('成功：写入账户快照与每日序列，清除重试状态', async () => {
    await seedAccount('acc1', 'tok');
    const transport: BillingTransport = async () => {
      throw new Error('should not fetch'); // fetchSnapshot 被 mock，transport 不应被用到
    };
    vi.doMock('../lib/cloudflare/service', () => ({
      fetchSnapshot: vi.fn(async (accountId: string) => snapshotFixture(accountId)),
    }));
    const { refreshAll: refresh } = await import('../lib/refresh');
    const results = await refresh({ reason: 'test', now: NOW, transport, silent: true });
    expect(results).toEqual([{ accountId: 'acc1', outcome: 'ok' }]);
    expect(mem.get('cfbh:account-snapshot:acc1')).toMatchObject({ accountId: 'acc1' });
    expect(mem.get('cfbh:retry')).toMatchObject({});
    // 每日快照：u=1234（Workers CPU ms → workers-cpu-ms）
    const store = mem.get('cfbh:snapshots:acc1') as Record<string, Record<string, Record<string, { u?: number; c?: number }>>>;
    const cycleKey = '2026-10-17';
    expect(store[cycleKey]).toBeDefined();
    const day = Object.values(store[cycleKey]!)[0]!;
    const value = Object.values(day)[0]!;
    expect(value.u).toBe(1234);
    expect(value.c).toBe(10);
  });

  it('invalidToken：暂停自动刷新，第二次跳过', async () => {
    await seedAccount('acc1', 'tok');
    // 与被测模块同一实例代际（vi.resetModules 后 instanceof 需要同一类）
    const { BillingApiError: ApiError } = await import('../lib/cloudflare/api');
    const fetchMock = vi.fn(async () => {
      throw new ApiError('invalidToken', 'bad token');
    });
    vi.doMock('../lib/cloudflare/service', () => ({ fetchSnapshot: fetchMock }));
    const { refreshAll: refresh } = await import('../lib/refresh');
    const first = await refresh({ reason: 'test', now: NOW, silent: true });
    expect(first[0]).toMatchObject({ outcome: 'failed', errorKind: 'invalidToken' });
    expect(mem.get('cfbh:retry')).toMatchObject({ acc1: { paused: true, failures: 1 } });
    const second = await refresh({ reason: 'test', now: NOW + 1000, silent: true });
    expect(second[0]).toMatchObject({ outcome: 'paused' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('普通失败走退避：next 之前 skipped，到期后重试', async () => {
    await seedAccount('acc1', 'tok');
    const { BillingApiError: ApiError } = await import('../lib/cloudflare/api');
    let calls = 0;
    const fetchMock = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new ApiError('httpStatus', 'HTTP 500', { status: 500 });
      return snapshotFixture('acc1');
    });
    vi.doMock('../lib/cloudflare/service', () => ({ fetchSnapshot: fetchMock }));
    const { refreshAll: refresh } = await import('../lib/refresh');
    const first = await refresh({ reason: 'test', now: NOW, silent: true });
    expect(first[0]).toMatchObject({ outcome: 'failed', errorKind: 'httpStatus' });
    const retry = (mem.get('cfbh:retry') as Record<string, { failures: number; next: number; paused: boolean }>).acc1!;
    expect(retry.paused).toBe(false);
    expect(retry.next).toBe(NOW + 300_000);
    const second = await refresh({ reason: 'test', now: NOW + 1000, silent: true });
    expect(second[0]).toMatchObject({ outcome: 'skipped' });
    const third = await refresh({ reason: 'test', now: retry.next + 1, silent: true });
    expect(third[0]).toMatchObject({ outcome: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('缺令牌：missingToken 并暂停', async () => {
    await seedAccount('acc1');
    const fetchMock = vi.fn();
    vi.doMock('../lib/cloudflare/service', () => ({ fetchSnapshot: fetchMock }));
    const { refreshAll: refresh } = await import('../lib/refresh');
    const results = await refresh({ reason: 'test', now: NOW, silent: true });
    expect(results[0]).toMatchObject({ outcome: 'missingToken' });
    expect(mem.get('cfbh:retry')).toMatchObject({ acc1: { paused: true } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('无账户时直接返回空', async () => {
    const { refreshAll: refresh } = await import('../lib/refresh');
    await expect(refresh({ reason: 'test', now: NOW, silent: true })).resolves.toEqual([]);
  });
});
