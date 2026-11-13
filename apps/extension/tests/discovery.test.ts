/** 账户发现测试：分页一致性校验、hex ID 校验、错误映射。 */
import { describe, expect, it } from 'vitest';
import { AccountDiscoveryError, discoverAccounts } from '../lib/cloudflare/discovery';
import type { BillingTransport, TransportResponse } from '../lib/cloudflare/api';

const ID1 = 'a'.repeat(32);
const ID2 = 'b'.repeat(32);

function ok(text: string): TransportResponse {
  return { text, status: 200, headers: new Headers() };
}

function pageResponse(accounts: { id: string; name: string }[], info: Record<string, number>): TransportResponse {
  return ok(JSON.stringify({ success: true, result: accounts, result_info: { page: 1, per_page: 50, count: accounts.length, total_count: accounts.length, total_pages: 1, ...info } }));
}

describe('discoverAccounts', () => {
  it('令牌格式校验：空白即 invalidToken', async () => {
    await expect(discoverAccounts('')).rejects.toMatchObject({ kind: 'invalidToken' });
    await expect(discoverAccounts(' abc ')).rejects.toMatchObject({ kind: 'invalidToken' });
    await expect(discoverAccounts('a\nb')).rejects.toMatchObject({ kind: 'invalidToken' });
  });

  it('401/403 映射', async () => {
    const transport: BillingTransport = async () => ({ text: '', status: 401, headers: new Headers() });
    await expect(discoverAccounts('token', transport)).rejects.toMatchObject({ kind: 'invalidToken' });
    const t403: BillingTransport = async () => ({ text: '', status: 403, headers: new Headers() });
    await expect(discoverAccounts('token', t403)).rejects.toMatchObject({ kind: 'insufficientPermissions' });
  });

  it('单页结果返回账户列表', async () => {
    const transport: BillingTransport = async () => pageResponse([{ id: ID1, name: 'Prod' }, { id: ID2, name: 'Staging' }], {});
    const accounts = await discoverAccounts('token', transport);
    expect(accounts.map((a) => a.id)).toEqual([ID1, ID2]);
    expect(accounts[0]).toMatchObject({ name: 'Prod' });
  });

  it('两页翻页：page 与 per_page 严格校验', async () => {
    // 60 个唯一 32 位 ID
    const ids = Array.from({ length: 60 }, (_, i) => 'd'.repeat(30) + '0123456789abcdef'[Math.floor(i / 16)] + '0123456789abcdef'[i % 16]);
    const responses = new Map<number, TransportResponse>([
      [1, pageResponse(ids.slice(0, 50).map((id, i) => ({ id, name: `A${i}` })), { page: 1, total_count: 60, total_pages: 2, count: 50 })],
      [2, pageResponse(ids.slice(50).map((id, i) => ({ id, name: `B${i}` })), { page: 2, total_count: 60, total_pages: 2, count: 10 })],
    ]);
    const transport: BillingTransport = async (url) => {
      const page = Number(new URL(url).searchParams.get('page'));
      return responses.get(page) ?? ok(JSON.stringify({ success: false }));
    };
    const accounts = await discoverAccounts('token', transport);
    expect(accounts).toHaveLength(60);
  });

  it('分页不一致（总数与页内容矛盾）拒绝', async () => {
    // total_count=60 但只有一页且不满 per_page
    const transport: BillingTransport = async () => pageResponse([{ id: ID1, name: 'Prod' }], { total_count: 60, total_pages: 1 });
    await expect(discoverAccounts('token', transport)).rejects.toMatchObject({ kind: 'invalidResponse' });
  });

  it('账户 ID 非 32 位拒绝', async () => {
    const transport: BillingTransport = async () => pageResponse([{ id: 'short-id', name: 'Prod' }], {});
    await expect(discoverAccounts('token', transport)).rejects.toMatchObject({ kind: 'invalidResponse' });
  });

  it('空结果 → noAccounts', async () => {
    const transport: BillingTransport = async () => pageResponse([], {});
    await expect(discoverAccounts('token', transport)).rejects.toMatchObject({ kind: 'noAccounts' });
  });

  it('重复 ID 去重', async () => {
    const transport: BillingTransport = async () => pageResponse([{ id: ID1, name: 'Prod' }, { id: ID1, name: 'Prod copy' }], {});
    const accounts = await discoverAccounts('token', transport);
    expect(accounts).toHaveLength(1);
  });

  it('success=false 拒绝', async () => {
    const transport: BillingTransport = async () => ok(JSON.stringify({ success: false, result: [], result_info: {} }));
    await expect(discoverAccounts('token', transport)).rejects.toMatchObject({ kind: 'invalidResponse' });
  });

  it('错误类型可匹配', () => {
    expect(new AccountDiscoveryError('noAccounts').kind).toBe('noAccounts');
  });
});
