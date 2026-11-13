/**
 * 后台刷新编排：遍历账户拉取快照、记录每日序列、评估预警、发通知（去重）、更新 badge。
 * 对应 macOS AppModel 的 refreshStale / notifyQuotaIfNeeded / notifyIfNeeded。
 */
import { matchProduct } from './products';
import { recordSnapshot, type SnapshotValue } from './cache';
import { localDateISO } from './format';
import { fetchSnapshot, type FetchSnapshotOptions } from './cloudflare/service';
import { utcDateISO } from './cloudflare/cycle';
import { BillingApiError, type BillingTransport } from './cloudflare/api';
import type { BillingSnapshot } from './cloudflare/types';
import { collectAlerts, budgetNoticeKey, computeBadge, quotaNotifyText, budgetNotifyText, quotaNoticeKey } from './alerts';
import {
  backoffDelayMs,
  clearRetryState,
  getAccountSnapshot,
  getAccounts,
  getBudgets,
  getRetryStates,
  getSettings,
  getToken,
  hasNotice,
  markNotice,
  saveAccountSnapshot,
  saveRetryState,
} from './store';

export type RefreshOutcome = 'ok' | 'failed' | 'paused' | 'skipped' | 'missingToken';

export interface RefreshResult {
  accountId: string;
  outcome: RefreshOutcome;
  errorKind?: string;
  errorMessage?: string;
}

/** badge 通知语言（无 DOM 的上下文里按浏览器语言）。 */
export function uiLang(): 'zh' | 'en' {
  return navigator.language?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

/** 通知图标（public/icon 打包后的路径）。 */
export function notificationIconUrl(): string {
  try {
    return chrome.runtime.getURL('/icon/128.png');
  } catch {
    return '/icon/128.png';
  }
}

/** 把结构化快照合并进每日快照 store（u=累计消耗、c=累计费用），与 DOM 管线同一存储。 */
export async function recordDailyFromSnapshot(snapshot: BillingSnapshot): Promise<void> {
  const cycleKey = utcDateISO(snapshot.selectedCycle.start);
  const dayISO = localDateISO(new Date(snapshot.checkedAt));
  const values: Record<string, SnapshotValue> = {};
  for (const quantity of snapshot.usageQuantities) {
    if (quantity.consumed == null) continue;
    const baseKey = matchProduct(quantity.serviceName)?.key ?? `unknown:${quantity.serviceName}`;
    const storeKey = quantity.currency.toUpperCase() === 'USD' ? baseKey : `${baseKey}@${quantity.currency}`;
    const cost = snapshot.usageProductTotals.find((t) => t.serviceName === quantity.serviceName && t.currency === quantity.currency)?.cost;
    values[storeKey] = cost != null ? { u: quantity.consumed, c: cost } : { u: quantity.consumed };
  }
  if (Object.keys(values).length > 0) {
    await recordSnapshot(snapshot.accountId, cycleKey, dayISO, values);
  }
}

export interface RefreshOptions {
  reason: string;
  now?: number;
  transport?: BillingTransport;
  /** 跳过通知与 badge（测试用） */
  silent?: boolean;
}

export async function refreshAll(options: RefreshOptions): Promise<RefreshResult[]> {
  const now = options.now ?? Date.now();
  const accounts = await getAccounts();
  if (accounts.length === 0) return [];
  const settings = await getSettings();
  const retryStates = await getRetryStates();
  const fetchOptionsBase: Pick<FetchSnapshotOptions, 'now' | 'transport'> = { now, transport: options.transport };

  const snapshots: Record<string, BillingSnapshot> = {};
  const results: RefreshResult[] = [];

  for (const account of accounts) {
    const retry = retryStates[account.id] ?? { failures: 0, next: null, paused: false };
    const token = await getToken(account.id);
    if (!token) {
      await saveRetryState(account.id, { failures: retry.failures, next: null, paused: true });
      results.push({ accountId: account.id, outcome: 'missingToken' });
      continue;
    }
    if (retry.paused) {
      results.push({ accountId: account.id, outcome: 'paused' });
      continue;
    }
    if (retry.next != null && retry.next > now) {
      results.push({ accountId: account.id, outcome: 'skipped' });
      continue;
    }
    try {
      const snapshot = await fetchSnapshot(account.id, { ...fetchOptionsBase, token });
      await saveAccountSnapshot(snapshot);
      await clearRetryState(account.id);
      await recordDailyFromSnapshot(snapshot);
      snapshots[account.id] = snapshot;
      results.push({ accountId: account.id, outcome: 'ok' });
    } catch (error) {
      const kind = error instanceof BillingApiError ? error.kind : 'network';
      const failures = retry.failures + 1;
      // 令牌失效/权限不足时暂停自动刷新，等用户更新令牌（对应 macOS paused）
      const paused = kind === 'invalidToken' || kind === 'insufficientPermissions';
      await saveRetryState(account.id, { failures, next: now + backoffDelayMs(failures), paused });
      results.push({ accountId: account.id, outcome: 'failed', errorKind: kind, errorMessage: error instanceof Error ? error.message : String(error) });
    }
  }

  // 已有快照 + 本次新快照一起参与预警评估
  for (const account of accounts) {
    if (snapshots[account.id]) continue;
    const existing = await getAccountSnapshot(account.id);
    if (existing) snapshots[account.id] = existing;
  }

  if (!options.silent) {
    const budgets = await getBudgets();
    const summary = collectAlerts(snapshots, budgets);
    await deliverNotifications(summary, settings.notificationsEnabled, settings.quotaAlertsEnabled);
    await updateBadge(summary);
  }

  return results;
}

/** 发送预警通知（每账户×账期×产品/币种×级别一次）。未授权 notifications 时静默跳过。 */
export async function deliverNotifications(summary: ReturnType<typeof collectAlerts>, notificationsEnabled: boolean, quotaAlertsEnabled: boolean): Promise<void> {
  if (!notificationsEnabled || !chrome.notifications) return;
  const lang = uiLang();
  const icon = notificationIconUrl();
  const send = async (id: string, title: string, message: string): Promise<void> => {
    if (await hasNotice(id)) return;
    await markNotice(id);
    try {
      await chrome.notifications.create(id, { type: 'basic', iconUrl: icon, title, message });
    } catch {
      // 通知不可用（权限被收回等）静默忽略
    }
  };
  if (quotaAlertsEnabled) {
    for (const alert of summary.quotaAlerts) {
      await send(quotaNoticeKey(alert.accountId, alert.quota, alert.cycleStart), 'Cloudflare Billing Helper', quotaNotifyText(alert.quota, lang));
    }
  }
  for (const alert of summary.budgetAlerts) {
    for (const event of alert.events) {
      await send(budgetNoticeKey(alert.accountId, event), 'Cloudflare Billing Helper', budgetNotifyText(alert, lang));
    }
  }
}

/** 更新工具栏 badge。 */
export async function updateBadge(summary: ReturnType<typeof collectAlerts>): Promise<void> {
  const badge = computeBadge(summary, uiLang());
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
    await chrome.action.setBadgeText({ text: badge.text });
    await chrome.action.setTitle({ title: badge.title });
  } catch {
    // action API 不可用时忽略
  }
}
