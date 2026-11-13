/**
 * 工具栏弹窗（对应 macOS 菜单栏面板）：账户切换、当前费用与预计、前 3 条额度预警、
 * 上次检查时间、刷新、「打开完整面板」。
 */
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { dashboardLang, makeT } from '../../lib/i18n';
import { compareQuotaAlerts, needsAttention } from '../../lib/alerts';
import { fetchSnapshot } from '../../lib/cloudflare/service';
import { recordDailyFromSnapshot } from '../../lib/refresh';
import { formatMoney, formatDateTime } from '../../lib/format';
import { totalOf } from '../../lib/cloudflare/types';
import type { AccountProfile, BillingSnapshot } from '../../lib/cloudflare/types';
import {
  getAccountSnapshot,
  getAccounts,
  getRetryStates,
  getSelectedAccount,
  getToken,
  saveAccountSnapshot,
  setSelectedAccount,
} from '../../lib/store';
import { hasProPermissions, requestProPermissions } from '../../lib/permissions';

function notifyBadge(): void {
  try {
    void chrome.runtime.sendMessage('cfbh:update-badge');
  } catch {
    // SW 未唤醒时忽略
  }
}

export function App(): ReactNode {
  const lang = dashboardLang();
  const t = makeT(lang);
  const [accounts, setAccounts] = useState<AccountProfile[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<BillingSnapshot | null>(null);
  const [paused, setPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // null = 检测中；false = 未授权可选权限（显示开启卡片）
  const [proEnabled, setProEnabled] = useState<boolean | null>(null);
  const [enableDenied, setEnableDenied] = useState(false);

  const reload = useCallback(async (): Promise<void> => {
    const [list, current, retryStates] = await Promise.all([getAccounts(), getSelectedAccount(), getRetryStates()]);
    const id = current ?? list[0]?.id ?? null;
    setAccounts(list);
    setSelected(id);
    setPaused(id != null && retryStates[id]?.paused === true);
    setSnapshot(id ? await getAccountSnapshot(id) : null);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void reload();
    void hasProPermissions().then(setProEnabled);
  }, [reload]);

  const refresh = useCallback(async (): Promise<void> => {
    if (!selected || refreshing) return;
    setRefreshing(true);
    try {
      const token = await getToken(selected);
      if (token) {
        const next = await fetchSnapshot(selected, { token });
        await saveAccountSnapshot(next);
        await recordDailyFromSnapshot(next);
        notifyBadge();
      }
    } catch {
      // 失败保留旧快照，badge/重试由后台 alarm 链路处理
    } finally {
      setRefreshing(false);
      await reload();
    }
  }, [selected, refreshing, reload]);

  const openDashboard = (hash = ''): void => {
    void chrome.tabs.create({ url: `${chrome.runtime.getURL('dashboard.html')}${hash}` });
    window.close();
  };

  /** 申请可选权限（必须在点击回调里直接调用，前面不能有 await）。 */
  const enablePro = async (): Promise<void> => {
    const granted = await requestProPermissions();
    setProEnabled(granted);
    setEnableDenied(!granted);
  };

  const account = accounts.find((a) => a.id === selected) ?? null;
  const alerts = (snapshot?.usageQuotas ?? []).filter(needsAttention).sort(compareQuotaAlerts).slice(0, 3);
  const checkedAt = snapshot?.checkedAt ?? null;

  return (
    <div className="cfbh-popup">
      <div className="header">
        <span className="title">⚡ {t('title')}</span>
        {accounts.length > 0 && (
          <button className="btn-icon" onClick={() => void refresh()} disabled={refreshing}>
            {refreshing ? t('commonRefreshing') : t('commonRefresh')}
          </button>
        )}
      </div>

      {accounts.length > 1 && (
        <select
          className="select"
          value={selected ?? ''}
          onChange={(e) => {
            void setSelectedAccount((e.target as HTMLSelectElement).value).then(reload);
          }}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      )}

      {/* 可选权限：仅用户主动点击才申请（alarms / notifications / api.cloudflare.com） */}
      {proEnabled === false && (
        <div className="optin">
          <div className="optin-title">{t('popEnableTitle')}</div>
          <div className="optin-hint">{t('popEnableHint')}</div>
          {enableDenied ? (
            <div className="hint-warn">{t('popEnableDenied')}</div>
          ) : (
            <button className="btn-primary" onClick={() => void enablePro()}>{t('popEnableBtn')}</button>
          )}
        </div>
      )}

      {!loaded ? (
        <div className="empty">…</div>
      ) : accounts.length === 0 ? (
        <>
          <div className="empty">{t('popNoAccounts')}</div>
          <button className="btn-primary" onClick={() => openDashboard('#accounts')}>{t('popAddAccount')}</button>
        </>
      ) : (
        <>
          {paused && <div className="hint-warn">⚠ {t('popPausedHint')}</div>}

          {snapshot && snapshot.totals.length > 0 ? (
            <div className="cost">
              {snapshot.totals.map((total, i) => (
                <div key={total.currency}>
                  {i > 0 && <hr className="currency-sep" />}
                  <div className="row">
                    <span className="label">{t('ovCurrent')} · {total.currency}</span>
                    <span className="big">{totalOf(total) != null ? formatMoney(totalOf(total)!) : '—'}</span>
                  </div>
                  <div className="row">
                    <span className="label">{t('ovProjected')}</span>
                    <span className="forecast">{total.forecastCost != null ? formatMoney(total.forecastCost) : '—'}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            !paused && <div className="hint">{t('popNoData')}</div>
          )}

          {alerts.length > 0 ? (
            <div className="alerts">
              <div className="alerts-title">⚠ {t('popAlerts')}</div>
              {alerts.map((quota) => (
                <div key={`${quota.currency}:${quota.serviceName}`} className="alert-chip">
                  <strong>{quota.serviceName}</strong>
                  <em>
                    {quota.status === 'exhausted'
                      ? t('stExhausted')
                      : quota.exhaustionDate != null
                        ? `${lang === 'zh' ? '预计' : '~'} ${new Date(quota.exhaustionDate).getMonth() + 1}/${new Date(quota.exhaustionDate).getDate()}`
                        : t('stDanger')}
                  </em>
                </div>
              ))}
            </div>
          ) : (
            snapshot && <div className="all-good">✓ {t('popAllCaughtUp')}</div>
          )}

          <div className="footer">
            {checkedAt != null && (
              <span className="meta">{t('popLastCheck')}: {formatDateTime(checkedAt, lang)}</span>
            )}
            <button className="btn-primary" onClick={() => openDashboard()}>{t('popOpen')}</button>
          </div>
        </>
      )}
    </div>
  );
}
