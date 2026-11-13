/**
 * MV3 service worker：图标点击开内部页、alarms 定时刷新、badge 与预警通知。
 */
import type { BillingSnapshot } from '../lib/cloudflare/types';
import { collectAlerts } from '../lib/alerts';
import { refreshAll, updateBadge } from '../lib/refresh';
import { getAccountSnapshot, getAccounts, getBudgets, getSettings } from '../lib/store';

export default defineBackground(() => {
  const ALARM_NAME = 'cfbh-refresh';
  const SNAPSHOT_KEY_PREFIX = 'cfbh:account-snapshot:';

  const openDashboard = (): void => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  };

  // 工具栏图标点击由 action popup 承接（macOS 菜单栏面板对齐）；通知点击 → 打开完整面板
  chrome.notifications.onClicked.addListener(openDashboard);

  /** 按 settings 重建 alarm（间隔变更时自动生效）。 */
  async function ensureAlarm(): Promise<void> {
    const settings = await getSettings();
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (existing && existing.periodInMinutes === settings.refreshIntervalMinutes) return;
    chrome.alarms.create(ALARM_NAME, { delayInMinutes: 1, periodInMinutes: settings.refreshIntervalMinutes });
  }

  chrome.runtime.onInstalled.addListener(() => void ensureAlarm());
  chrome.runtime.onStartup.addListener(() => void ensureAlarm());

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) return;
    void refreshAll({ reason: 'alarm' }).catch((e) => console.warn('[CFBH] 定时刷新失败', e));
  });

  // dashboard 手动刷新后让 background 重算 badge；content panel 请求打开内部页
  chrome.runtime.onMessage.addListener((message) => {
    if (message === 'cfbh:update-badge') void updateBadgeFromStorage();
    if (message === 'cfbh:open-dashboard') openDashboard();
    return false;
  });

  // 账户/令牌/快照变化时同步 alarm 与 badge
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes['cfbh:settings']) void ensureAlarm();
    const snapshotChanged = Object.keys(changes).some((key) => key.startsWith(SNAPSHOT_KEY_PREFIX));
    if (changes['cfbh:accounts'] || changes['cfbh:tokens'] || snapshotChanged) void updateBadgeFromStorage();
  });

  async function updateBadgeFromStorage(): Promise<void> {
    try {
      const accounts = await getAccounts();
      const budgets = await getBudgets();
      const snapshots: Record<string, BillingSnapshot> = {};
      for (const account of accounts) {
        const snapshot = await getAccountSnapshot(account.id);
        if (snapshot) snapshots[account.id] = snapshot;
      }
      await updateBadge(collectAlerts(snapshots, budgets));
    } catch (e) {
      console.warn('[CFBH] badge 更新失败', e);
    }
  }

  void ensureAlarm();
  void updateBadgeFromStorage();
});
