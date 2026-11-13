/**
 * 令牌账户发现（对应 BillingCore AccountDiscovery.swift）：
 * 分页拉取 /accounts，严格校验分页一致性与账户 ID 格式，防止响应异常导致误导入。
 * 浏览器 fetch 在跨源重定向时会自动剥离 Authorization 头（且 api.ts 使用 redirect: 'error'），
 * 与 macOS 端 DiscoveryRedirectBlocker 等价。
 */
import { defaultTransport, type BillingTransport } from './api';
import type { AccountProfile } from './types';

export type DiscoveryErrorKind = 'invalidToken' | 'insufficientPermissions' | 'noAccounts' | 'invalidResponse' | 'networkError' | 'httpStatus';

export class AccountDiscoveryError extends Error {
  readonly kind: DiscoveryErrorKind;
  readonly status?: number;
  constructor(kind: DiscoveryErrorKind, message?: string, status?: number) {
    super(message ?? kind);
    this.name = 'AccountDiscoveryError';
    this.kind = kind;
    this.status = status;
  }
}

interface DiscoveryResponse {
  success?: boolean;
  result?: { id?: string; name?: string }[] | null;
  result_info?: { page?: number; per_page?: number; total_count?: number; count?: number; total_pages?: number } | null;
}

const HEX = /^[0-9a-zA-Z]+$/;

export async function discoverAccounts(token: string, transport: BillingTransport = defaultTransport): Promise<AccountProfile[]> {
  if (!token || token !== token.trim() || /\s/.test(token)) throw new AccountDiscoveryError('invalidToken');
  const addedAt = Date.now();
  let page = 1;
  let expectedTotal: number | null = null;
  const seen = new Set<string>();
  const result: AccountProfile[] = [];
  for (;;) {
    const url = `https://api.cloudflare.com/client/v4/accounts?page=${page}&per_page=50`;
    let res;
    try {
      res = await transport(url, { method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'error' });
    } catch {
      throw new AccountDiscoveryError('networkError');
    }
    if (res.status === 401) throw new AccountDiscoveryError('invalidToken');
    if (res.status === 403) throw new AccountDiscoveryError('insufficientPermissions');
    if (!(res.status >= 200 && res.status <= 299)) throw new AccountDiscoveryError('httpStatus', `HTTP ${res.status}`, res.status);

    let envelope: DiscoveryResponse;
    try {
      envelope = JSON.parse(res.text) as DiscoveryResponse;
    } catch {
      throw new AccountDiscoveryError('invalidResponse');
    }
    const info = envelope.result_info;
    const accounts = envelope.result;
    if (!envelope.success || !Array.isArray(accounts) || !info || info.page !== page) throw new AccountDiscoveryError('invalidResponse');
    const perPage = info.per_page;
    const total = info.total_count;
    if (perPage == null || !(perPage >= 1 && perPage <= 50) || total == null || total < 0) throw new AccountDiscoveryError('invalidResponse');
    if (accounts.length > perPage || (info.count != null && info.count !== accounts.length)) throw new AccountDiscoveryError('invalidResponse');
    if (expectedTotal != null && expectedTotal !== total) throw new AccountDiscoveryError('invalidResponse');
    expectedTotal = total;

    const totalPages = Math.max(1, Math.floor(total / perPage) + (total % perPage === 0 ? 0 : 1));
    if (
      page > totalPages ||
      (info.total_pages != null && info.total_pages !== totalPages && !(total === 0 && info.total_pages === 0)) ||
      (page !== totalPages && accounts.length !== perPage) ||
      (page === totalPages && accounts.length !== total - (page - 1) * perPage)
    ) {
      throw new AccountDiscoveryError('invalidResponse');
    }
    for (const account of accounts) {
      const id = account.id ?? '';
      const name = account.name ?? '';
      // 32 位字母数字；名称非空白
      if (id.length !== 32 || !HEX.test(id) || !name.trim()) throw new AccountDiscoveryError('invalidResponse');
      if (!seen.has(id)) {
        seen.add(id);
        result.push({ id, name, addedAt });
      }
    }
    if (page === totalPages) break;
    page += 1;
  }
  if (result.length === 0) throw new AccountDiscoveryError('noAccounts');
  return result;
}
