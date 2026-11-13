/** dashboard 全局状态：一次读盘 + 手动刷新动作（React hook，页面上下文直接取数）。 */
import { useCallback, useEffect, useState } from 'react';
import type { AccountProfile, BillingSnapshot, Cycle } from '../../lib/cloudflare/types';
import { fetchSnapshot } from '../../lib/cloudflare/service';
import { recordDailyFromSnapshot } from '../../lib/refresh';
import {
  clearRetryState,
  deleteAccountSnapshot,
  deleteToken,
  getAccountSnapshot,
  getAccounts,
  getBudgets,
  getRetryStates,
  getSelectedAccount,
  getSettings,
  getToken,
  getTokens,
  saveAccountSnapshot,
  saveAccounts,
  saveSettings,
  setBudget,
  setSelectedAccount,
  setToken,
  type BudgetMap,
  type RetryState,
  type Settings,
} from '../../lib/store';
import { discoverAccounts, AccountDiscoveryError } from '../../lib/cloudflare/discovery';
import { BillingApiError } from '../../lib/cloudflare/api';

export interface DashboardState {
  ready: boolean;
  accounts: AccountProfile[];
  selected: string | null;
  snapshots: Record<string, BillingSnapshot>;
  retryStates: Record<string, RetryState>;
  budgets: BudgetMap;
  settings: Settings;
  hasToken: Record<string, boolean>;
}

export interface DashboardActions {
  reload: () => Promise<void>;
  selectAccount: (accountId: string) => Promise<void>;
  refreshAccount: (accountId: string, cycle?: Cycle) => Promise<void>;
  refreshAllAccounts: () => Promise<void>;
  discover: (token: string) => Promise<AccountProfile[]>;
  addAccounts: (profiles: AccountProfile[], token: string) => Promise<void>;
  updateAccountToken: (accountId: string, token: string) => Promise<boolean>;
  removeAccount: (accountId: string) => Promise<void>;
  saveBudget: (accountId: string, currency: string, amount: number | null, enabled?: boolean) => Promise<void>;
  patchSettings: (patch: Partial<Settings>) => Promise<void>;
}

export interface DashboardError {
  accountId: string;
  text: string;
}

const EMPTY: DashboardState = {
  ready: false,
  accounts: [],
  selected: null,
  snapshots: {},
  retryStates: {},
  budgets: {},
  settings: { refreshIntervalMinutes: 60, quotaAlertsEnabled: true, notificationsEnabled: true },
  hasToken: {},
};

function notifyBadge(): void {
  try {
    void chrome.runtime.sendMessage('cfbh:update-badge');
  } catch {
    // SW 未唤醒时忽略（alarm 会兜底）
  }
}

export function useDashboard(): { state: DashboardState; actions: DashboardActions; errors: Record<string, string>; refreshing: Record<string, boolean>; busyAll: boolean } {
  const [state, setState] = useState<DashboardState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refreshing, setRefreshing] = useState<Record<string, boolean>>({});
  const [busyAll, setBusyAll] = useState(false);

  const reload = useCallback(async (): Promise<void> => {
    const [accounts, selected, budgets, settings, retryStates, tokens] = await Promise.all([
      getAccounts(),
      getSelectedAccount(),
      getBudgets(),
      getSettings(),
      getRetryStates(),
      getTokens(),
    ]);
    const snapshots: Record<string, BillingSnapshot> = {};
    const hasToken: Record<string, boolean> = {};
    for (const account of accounts) {
      const snapshot = await getAccountSnapshot(account.id);
      if (snapshot) snapshots[account.id] = snapshot;
      hasToken[account.id] = Boolean(tokens[account.id]);
    }
    setState({
      ready: true,
      accounts,
      selected: selected ?? accounts[0]?.id ?? null,
      snapshots,
      retryStates,
      budgets,
      settings,
      hasToken,
    });
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const refreshAccount = useCallback(
    async (accountId: string, cycle?: Cycle): Promise<void> => {
      setRefreshing((prev) => ({ ...prev, [accountId]: true }));
      try {
        const token = await getToken(accountId);
        if (!token) throw new BillingApiError('invalidToken', 'missing token');
        const snapshot = await fetchSnapshot(accountId, { token, selectedCycle: cycle });
        await saveAccountSnapshot(snapshot);
        await recordDailyFromSnapshot(snapshot);
        notifyBadge();
        setErrors((prev) => {
          const next = { ...prev };
          delete next[accountId];
          return next;
        });
      } catch (error) {
        setErrors((prev) => ({ ...prev, [accountId]: error instanceof Error ? error.message : String(error) }));
      } finally {
        setRefreshing((prev) => ({ ...prev, [accountId]: false }));
        await reload();
      }
    },
    [reload],
  );

  const actions: DashboardActions = {
    reload,
    selectAccount: async (accountId) => {
      await setSelectedAccount(accountId);
      await reload();
    },
    refreshAccount: refreshAccount,
    refreshAllAccounts: async () => {
      setBusyAll(true);
      try {
        for (const account of state.accounts) {
          await refreshAccount(account.id);
        }
      } finally {
        setBusyAll(false);
      }
    },
    discover: async (token) => {
      try {
        return await discoverAccounts(token);
      } catch (error) {
        if (error instanceof AccountDiscoveryError) {
          const text =
            error.kind === 'invalidToken'
              ? 'acInvalidToken'
              : error.kind === 'insufficientPermissions'
                ? 'acNoPermission'
                : error.kind === 'noAccounts'
                  ? 'acDiscoverFail'
                  : 'acDiscoverFail';
          throw new Error(text);
        }
        throw new Error('acDiscoverFail');
      }
    },
    addAccounts: async (profiles, token) => {
      const existing = await getAccounts();
      const known = new Set(existing.map((a) => a.id));
      const merged = [...existing];
      for (const profile of profiles) {
        // 重新导入已有账户时更新令牌（对应 macOS 的令牌恢复流程）
        await setToken(profile.id, token);
        await clearRetryState(profile.id);
        if (!known.has(profile.id)) merged.push(profile);
      }
      await saveAccounts(merged);
      if (merged.length > 0) await setSelectedAccount(merged[0].id);
      notifyBadge();
      await reload();
    },
    updateAccountToken: async (accountId, token) => {
      try {
        const snapshot = await fetchSnapshot(accountId, { token });
        await setToken(accountId, token);
        // 令牌更新后恢复自动刷新（清除暂停与退避）
        await clearRetryState(accountId);
        await saveAccountSnapshot(snapshot);
        notifyBadge();
        await reload();
        return true;
      } catch {
        return false;
      }
    },
    removeAccount: async (accountId) => {
      const existing = await getAccounts();
      await saveAccounts(existing.filter((a) => a.id !== accountId));
      await deleteToken(accountId);
      await deleteAccountSnapshot(accountId);
      if (state.selected === accountId) await setSelectedAccount(existing.find((a) => a.id !== accountId)?.id ?? null);
      notifyBadge();
      await reload();
    },
    saveBudget: async (accountId, currency, amount, enabled) => {
      if (amount == null) await setBudget(accountId, currency, null);
      else {
        const prev = (await getBudgets())[`${accountId}:${currency}`];
        await setBudget(accountId, currency, { amount, enabled: enabled ?? prev?.enabled ?? true });
      }
      notifyBadge();
      await reload();
    },
    patchSettings: async (patch) => {
      await saveSettings(patch);
      await reload();
    },
  };

  return { state, actions, errors, refreshing, busyAll };
}
