/** 预警页（对应 macOS BudgetPage）：免费额度预警开关、通知开关、预算表。 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Input, Select, Switch } from '@cloudflare/kumo';
import { TrashIcon } from '@phosphor-icons/react';
import { budgetKey, type BudgetEntry } from '../../../lib/store';
import { requestProPermissions } from '../../../lib/permissions';
import type { PageShared } from './shared';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CNY', 'JPY', 'CAD', 'AUD'];

export function AlertsPage({ state, actions, lang, t }: PageShared): ReactNode {
  const [budgetAccount, setBudgetAccount] = useState<string>(state.selected ?? state.accounts[0]?.id ?? '');
  const [budgetCurrency, setBudgetCurrency] = useState('USD');
  const [budgetAmount, setBudgetAmount] = useState('');

  const accountName = (accountId: string): string => state.accounts.find((a) => a.id === accountId)?.name ?? accountId;
  const budgetList = Object.entries(state.budgets).sort(([a], [b]) => a.localeCompare(b));

  const addBudget = async (): Promise<void> => {
    const amount = Number(budgetAmount);
    if (!budgetAccount || !Number.isFinite(amount) || amount <= 0) return;
    await actions.saveBudget(budgetAccount, budgetCurrency, amount);
    setBudgetAmount('');
  };

  const toggleBudget = async (accountId: string, currency: string, entry: BudgetEntry): Promise<void> => {
    await actions.saveBudget(accountId, currency, entry.amount, !entry.enabled);
  };

  return (
    <div>
      <h1 className="cfbh-page-title">{t('navAlerts')}</h1>
      <p className="cfbh-page-sub">{t('alBudgetHint')}</p>

      <div className="cfbh-section" style={{ display: 'grid', gap: 12, maxWidth: 520 }}>
        <Switch label={t('alQuotaToggle')} labelTooltip={t('alQuotaHint')} checked={state.settings.quotaAlertsEnabled} onCheckedChange={(checked) => void actions.patchSettings({ quotaAlertsEnabled: checked === true })} />
        <Switch
          label={t('alNotifyToggle')}
          labelTooltip={t('alNotifyHint')}
          checked={state.settings.notificationsEnabled}
          onCheckedChange={(checked) => {
            void (async () => {
              // 打开通知前申请可选权限（notifications/alarms/api host）
              if (checked === true) {
                const granted = await requestProPermissions();
                if (!granted) return;
              }
              await actions.patchSettings({ notificationsEnabled: checked === true });
            })();
          }}
        />
      </div>

      <div className="cfbh-section">
        <div className="cfbh-section-title">{t('alBudget')}</div>

        {state.accounts.length === 0 ? (
          <p className="cfbh-muted">{t('ovNoAccounts')}</p>
        ) : (
          <>
            <div className="cfbh-toolbar">
              <Select
                aria-label={t('ovSelectAccount')}
                className="cfbh-select"
                value={budgetAccount || state.accounts[0]?.id}
                onValueChange={(v) => setBudgetAccount(v ?? '')}
                items={Object.fromEntries(state.accounts.map((a) => [a.id, a.name]))}
              />
              <Select
                aria-label="currency"
                className="cfbh-select"
                value={budgetCurrency}
                onValueChange={(v) => setBudgetCurrency(v ?? 'USD')}
                items={Object.fromEntries(CURRENCIES.map((c) => [c, c]))}
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                placeholder={t('alAmount')}
                value={budgetAmount}
                onChange={(e) => setBudgetAmount((e.target as HTMLInputElement).value)}
                style={{ width: 140 }}
              />
              <Button variant="primary" onClick={() => void addBudget()} disabled={!Number.isFinite(Number(budgetAmount)) || Number(budgetAmount) <= 0}>
                {t('commonAdd')}
              </Button>
            </div>

            {budgetList.length === 0 ? (
              <p className="cfbh-muted">{t('alNoBudget')}</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', maxWidth: 640 }}>
                <tbody>
                  {budgetList.map(([key, entry]) => {
                    const sep = key.indexOf(':');
                    const accountId = key.slice(0, sep);
                    const currency = key.slice(sep + 1);
                    return (
                      <tr key={key} style={{ borderBottom: '1px solid var(--color-kumo-hairline, #e4e7ec)' }}>
                        <td style={{ padding: 8 }}>{accountName(accountId)}</td>
                        <td style={{ padding: 8 }}>{currency}</td>
                        <td className="cfbh-right" style={{ padding: 8 }}>{entry.amount.toLocaleString()}</td>
                        <td style={{ padding: 8 }}>
                          <Switch size="sm" checked={entry.enabled} onCheckedChange={() => void toggleBudget(accountId, currency, entry)} label={t('alEnable')} />
                        </td>
                        <td className="cfbh-right" style={{ padding: 8 }}>
                          <Button size="sm" variant="ghost" icon={<TrashIcon size={14} />} onClick={() => void actions.saveBudget(accountId, currency, null)} title={t('commonRemove')} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
            {state.selected != null && state.budgets[budgetKey(state.selected, budgetCurrency)] && (
              <p className="cfbh-muted" style={{ marginTop: 8 }}>
                {lang === 'zh' ? '同一账户 × 币种重复添加会覆盖原预算。' : 'Adding the same account × currency overwrites the existing budget.'}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
