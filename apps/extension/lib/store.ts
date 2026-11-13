/**
 * Token 管线的本地状态存储（chrome.storage.local，cfbh: 前缀）。
 * 令牌仅存本地、仅用于调用 Cloudflare API；对应 macOS 端的 UserDefaults + Keychain 组合
 * （扩展没有 Keychain，令牌存 cfbh:tokens）。
 */
import type { AccountProfile, BillingSnapshot } from './cloudflare/types';

const PREFIX = 'cfbh:';

async function localGet<T>(key: string): Promise<T | undefined> {
  try {
    const raw = await chrome.storage.local.get(key);
    return raw[key] as T | undefined;
  } catch {
    return undefined;
  }
}

async function localSet(key: string, value: unknown): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch {
    // 超配额等场景静默降级
  }
}

async function localRemove(key: string): Promise<void> {
  try {
    await chrome.storage.local.remove(key);
  } catch {
    // 忽略
  }
}

// ---- 账户与令牌 ----

export async function getAccounts(): Promise<AccountProfile[]> {
  return (await localGet<AccountProfile[]>(`${PREFIX}accounts`)) ?? [];
}

export async function saveAccounts(accounts: AccountProfile[]): Promise<void> {
  await localSet(`${PREFIX}accounts`, accounts);
}

export async function getTokens(): Promise<Record<string, string>> {
  return (await localGet<Record<string, string>>(`${PREFIX}tokens`)) ?? {};
}

export async function setToken(accountId: string, token: string): Promise<void> {
  const tokens = await getTokens();
  tokens[accountId] = token;
  await localSet(`${PREFIX}tokens`, tokens);
}

export async function getToken(accountId: string): Promise<string | null> {
  return (await getTokens())[accountId] ?? null;
}

export async function deleteToken(accountId: string): Promise<void> {
  const tokens = await getTokens();
  delete tokens[accountId];
  await localSet(`${PREFIX}tokens`, tokens);
}

export async function getSelectedAccount(): Promise<string | null> {
  return (await localGet<string>(`${PREFIX}selected`)) ?? null;
}

export async function setSelectedAccount(accountId: string | null): Promise<void> {
  if (accountId == null) await localRemove(`${PREFIX}selected`);
  else await localSet(`${PREFIX}selected`, accountId);
}

// ---- 设置 ----

export interface Settings {
  /** 后台刷新间隔（分钟） */
  refreshIntervalMinutes: number;
  /** 免费额度预警（badge + 通知） */
  quotaAlertsEnabled: boolean;
  /** 浏览器通知开关（预算 + 额度预警共用） */
  notificationsEnabled: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  refreshIntervalMinutes: 60,
  quotaAlertsEnabled: true,
  notificationsEnabled: true,
};

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await localGet<Partial<Settings>>(`${PREFIX}settings`)) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await localSet(`${PREFIX}settings`, next);
  return next;
}

// ---- 预算（每账户 × 币种）----

export interface BudgetEntry {
  enabled: boolean;
  amount: number;
}

export type BudgetMap = Record<string, BudgetEntry>;

export const budgetKey = (accountId: string, currency: string): string => `${accountId}:${currency}`;

export async function getBudgets(): Promise<BudgetMap> {
  return (await localGet<BudgetMap>(`${PREFIX}budgets`)) ?? {};
}

export async function setBudget(accountId: string, currency: string, entry: BudgetEntry | null): Promise<void> {
  const budgets = await getBudgets();
  const key = budgetKey(accountId, currency);
  if (entry == null) delete budgets[key];
  else budgets[key] = entry;
  await localSet(`${PREFIX}budgets`, budgets);
}

// ---- 通知去重（对应 macOS notice.<...> 键）----

const NOTICES_KEY = `${PREFIX}notices`;

export async function hasNotice(key: string): Promise<boolean> {
  const notices = (await localGet<Record<string, boolean>>(NOTICES_KEY)) ?? {};
  return notices[key] === true;
}

export async function markNotice(key: string): Promise<void> {
  const notices = (await localGet<Record<string, boolean>>(NOTICES_KEY)) ?? {};
  notices[key] = true;
  // 简单防膨胀：超过 1000 键时整体清空（去重键含账期，跨账期自然过期）
  const keys = Object.keys(notices);
  await localSet(NOTICES_KEY, keys.length > 1000 ? { [key]: true } : notices);
}

// ---- 重试退避（对应 macOS retry.<accountID>）----

export interface RetryState {
  failures: number;
  /** 下次允许尝试的 epoch ms；null = 立即 */
  next: number | null;
  /** 令牌失效等场景暂停自动刷新 */
  paused: boolean;
}

export async function getRetryStates(): Promise<Record<string, RetryState>> {
  return (await localGet<Record<string, RetryState>>(`${PREFIX}retry`)) ?? {};
}

export async function saveRetryState(accountId: string, state: RetryState): Promise<void> {
  const all = await getRetryStates();
  all[accountId] = state;
  await localSet(`${PREFIX}retry`, all);
}

export async function clearRetryState(accountId: string): Promise<void> {
  const all = await getRetryStates();
  delete all[accountId];
  await localSet(`${PREFIX}retry`, all);
}

/** 退避延迟：min(6h, 300s · 2^(n-1))，n 从 1 起。 */
export function backoffDelayMs(failures: number): number {
  return Math.min(6 * 3_600_000, 300_000 * 2 ** Math.max(0, failures - 1));
}

// ---- 结构化快照缓存（最近一次拉取结果）----

export async function getAccountSnapshot(accountId: string): Promise<BillingSnapshot | null> {
  return (await localGet<BillingSnapshot>(`${PREFIX}account-snapshot:${accountId}`)) ?? null;
}

export async function saveAccountSnapshot(snapshot: BillingSnapshot): Promise<void> {
  await localSet(`${PREFIX}account-snapshot:${snapshot.accountId}`, snapshot);
}

export async function deleteAccountSnapshot(accountId: string): Promise<void> {
  await localRemove(`${PREFIX}account-snapshot:${accountId}`);
}

/** 缓存是否过期（对应 macOS Freshness.isStale 的 6 小时口径，可由设置覆盖）。 */
export function isStale(checkedAt: number, now: number, stalenessMs = 6 * 3_600_000): boolean {
  return now - checkedAt >= stalenessMs;
}
