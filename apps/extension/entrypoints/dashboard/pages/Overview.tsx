/** 费用概览（对应 macOS OverviewPage）：费用汇总、账期进度、额度与明细合并表、订阅、诊断。 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Banner, Button, Empty, Select } from '@cloudflare/kumo';
import { ArrowsClockwiseIcon } from '@phosphor-icons/react';
import { matchProduct, FAMILY_LABEL, type ProductFamily, type ProductSpec } from '../../../lib/products';
import { formatMoney } from '../../../lib/format';
import { getSnapshotStore, seriesFromStore } from '../../../lib/cache';
import type { TrendPoint } from '../../../lib/trend';
import { toDailySeries } from '../../../lib/trend';
import { totalOf } from '../../../lib/cloudflare/types';
import type { BillingSnapshot, UsageProductTotal, UsageQuota } from '../../../lib/cloudflare/types';
import { utcDateISO } from '../../../lib/cloudflare/cycle';
import { cycleLabel, dailySeries, formatDateTime, issueToText, quotaColor, SparklineSvg, StatusBadge, QuotaBar } from '../components/bits';
import type { PageShared } from './shared';

const DAY_MS = 86_400_000;

const FAMILY_ORDER: ProductFamily[] = ['workers', 'kv', 'r2', 'd1', 'do', 'other'];

/** 合并行：一个产品（ serviceName × 币种 ）的额度 + 费用 + 趋势。 */
interface MergedRow {
  key: string;
  serviceName: string;
  currency: string;
  spec: ProductSpec | null;
  total: UsageProductTotal | null;
  quota: UsageQuota | null;
}

type SortMode = 'amount' | 'category';

/** 当前已用比例（included 缺失/为 0 → null）。 */
function usedFrac(quota: UsageQuota): number | null {
  return quota.included != null && quota.included > 0 ? quota.used / quota.included : null;
}

/** 预计账期结束比例。 */
function projectedFrac(quota: UsageQuota): number | null {
  return quota.included != null && quota.included > 0 ? quota.projectedTotal / quota.included : null;
}

function fmtPct(frac: number | null): string {
  if (frac == null) return '—';
  const pct = frac * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}

function fmtCount(n: number): string {
  return Math.round(n).toLocaleString();
}

export function OverviewPage({ state, actions, errors, refreshing, busyAll, lang, t, setPage }: PageShared): ReactNode {
  const selectedId = state.selected;
  const account = state.accounts.find((a) => a.id === selectedId) ?? null;
  const snapshot: BillingSnapshot | null = selectedId ? (state.snapshots[selectedId] ?? null) : null;
  const [seriesByProduct, setSeriesByProduct] = useState<Record<string, TrendPoint[]>>({});
  const [sortMode, setSortMode] = useState<SortMode>('amount');
  const now = useMemo(() => Date.now(), [snapshot?.checkedAt]);

  // 当前账期各产品的每日序列（与 content panel 同一快照存储）
  useEffect(() => {
    if (!selectedId || !snapshot) return;
    const cycleKey = utcDateISO(snapshot.selectedCycle.start);
    let cancelled = false;
    void (async () => {
      const store = await getSnapshotStore(selectedId);
      const next: Record<string, TrendPoint[]> = {};
      for (const total of snapshot.usageProductTotals) {
        const key = matchProduct(total.serviceName)?.key ?? `unknown:${total.serviceName}`;
        next[key] = seriesFromStore(store, cycleKey, key, 'u');
      }
      if (!cancelled) setSeriesByProduct(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, snapshot]);

  // 合并额度与产品费用（serviceName × 币种）
  const mergedRows = useMemo<MergedRow[]>(() => {
    if (!snapshot) return [];
    const map = new Map<string, MergedRow>();
    const put = (serviceName: string, currency: string): MergedRow => {
      const key = `${currency}\u0000${serviceName}`;
      let row = map.get(key);
      if (!row) {
        row = { key, serviceName, currency, spec: matchProduct(serviceName), total: null, quota: null };
        map.set(key, row);
      }
      return row;
    };
    for (const total of snapshot.usageProductTotals) put(total.serviceName, total.currency).total = total;
    for (const quota of snapshot.usageQuotas) put(quota.serviceName, quota.currency).quota = quota;
    return [...map.values()];
  }, [snapshot]);

  const sortedRows = useMemo(() => {
    const familyRank = (row: MergedRow): number => FAMILY_ORDER.indexOf(row.spec?.family ?? 'other');
    const rows = [...mergedRows].sort((a, b) => {
      if (sortMode === 'category') {
        const diff = familyRank(a) - familyRank(b);
        if (diff !== 0) return diff;
      }
      // 金额：预估超额降序 → 当前费用降序 → 已用比例降序 → 名称
      const overageA = a.quota?.projectedOverageCost ?? -1;
      const overageB = b.quota?.projectedOverageCost ?? -1;
      if (overageA !== overageB) return overageB - overageA;
      const costA = a.total?.cost ?? -1;
      const costB = b.total?.cost ?? -1;
      if (costA !== costB) return costB - costA;
      const fracA = a.quota ? (usedFrac(a.quota) ?? -1) : -1;
      const fracB = b.quota ? (usedFrac(b.quota) ?? -1) : -1;
      if (fracA !== fracB) return fracB - fracA;
      return a.serviceName < b.serviceName ? -1 : a.serviceName > b.serviceName ? 1 : 0;
    });
    return rows;
  }, [mergedRows, sortMode]);

  if (state.accounts.length === 0 || !account) {
    return (
      <div>
        <h1 className="cfbh-page-title">{t('navOverview')}</h1>
        <Empty
          title={t('navOverview')}
          description={t('ovNoAccounts')}
          contents={<Button variant="primary" onClick={() => setPage('accounts')}>{t('ovGoAccounts')}</Button>}
        />
      </div>
    );
  }

  const paused = state.retryStates[account.id]?.paused === true;
  const errorMessage = errors[account.id];

  const cycleItems: Record<string, string> = {};
  for (const cycle of snapshot?.cycles ?? []) cycleItems[String(cycle.start)] = cycleLabel(cycle, lang);

  const cycle = snapshot?.selectedCycle ?? null;
  const cyclePct = cycle && cycle.end > cycle.start ? Math.min(1, Math.max(0, (now - cycle.start) / (cycle.end - cycle.start))) : 0;
  const daysPassed = cycle ? Math.max(0, Math.floor((Math.min(now, cycle.end) - cycle.start) / DAY_MS)) : 0;
  const daysTotal = cycle ? Math.round((cycle.end - cycle.start) / DAY_MS) : 0;

  const borderStyle = { borderBottom: '1px solid var(--color-kumo-hairline, #e4e7ec)' } as const;

  return (
    <div>
      <h1 className="cfbh-page-title">{t('navOverview')}</h1>
      {snapshot?.checkedAt ? <p className="cfbh-page-sub">{t('ovLastChecked')}: {formatDateTime(snapshot.checkedAt, lang)}{snapshot.sourceAsOf != null ? ` · ${t('ovAsOf')} ${formatDateTime(snapshot.sourceAsOf, lang)}` : ''}</p> : <p className="cfbh-page-sub">&nbsp;</p>}

      <div className="cfbh-toolbar">
        <Select
          aria-label={t('ovSelectAccount')}
          className="cfbh-select"
          value={selectedId ?? undefined}
          onValueChange={(v) => void actions.selectAccount(v ?? '')}
          items={Object.fromEntries(state.accounts.map((a) => [a.id, a.name]))}
        />
        {snapshot && Object.keys(cycleItems).length > 0 && (
          <Select
            aria-label={t('ovSelectCycle')}
            className="cfbh-select"
            value={String(snapshot.selectedCycle.start)}
            onValueChange={(v) => {
              const next = snapshot.cycles.find((c) => String(c.start) === v);
              if (next) void actions.refreshAccount(account.id, next);
            }}
            items={cycleItems}
          />
        )}
        <Button icon={<ArrowsClockwiseIcon size={14} />} loading={refreshing[account.id] === true || busyAll} onClick={() => void actions.refreshAccount(account.id)} title={t('ovRefreshHint')}>
          {t('commonRefresh')}
        </Button>
      </div>

      {(paused || errorMessage) && (
        <Banner variant="error" title={t('acPaused')} description={errorMessage ?? t('acPausedHint')} style={{ marginBottom: 12 }} />
      )}

      {!snapshot ? (
        <Empty title={t('navOverview')} description={t('ovNoData')} contents={<Button variant="primary" loading={refreshing[account.id] === true} onClick={() => void actions.refreshAccount(account.id)}>{t('commonRefresh')}</Button>} />
      ) : (
        <>
          {/* 费用汇总（每币种一组） */}
          <div className="cfbh-cards">
            {snapshot.totals.map((total) => (
              <div key={total.currency} className="cfbh-card">
                <div className="label">{t('ovCurrent')} · {total.currency}</div>
                <div className="value">{totalOf(total) != null ? formatMoney(totalOf(total)!) : '—'}</div>
                <div className="sub">{t('ovFixed')}: {total.fixedCost != null ? formatMoney(total.fixedCost) : '—'} · {t('ovUsage')}: {total.usageCost != null ? formatMoney(total.usageCost) : '—'}</div>
                <div style={{ borderTop: '1px solid var(--color-kumo-hairline, #e4e7ec)', margin: '8px 0 6px' }} />
                <div className="sub" style={{ fontWeight: 600, color: 'var(--text-color-kumo-default, #1f2429)' }}>
                  {t('ovProjected')}: {total.forecastCost != null ? formatMoney(total.forecastCost) : '—'}
                </div>
                {snapshot.fixedCostIsEstimate && <div className="sub">≈ {t('ovFixedEstimateNote')}</div>}
                {total.forecastCost == null && snapshot.forecastNote && <div className="sub">{t('ovForecastUnavailable')}</div>}
              </div>
            ))}
            {cycle && (
              <div className="cfbh-card">
                <div className="label">{t('ovCycleProgress')}</div>
                <div className="value">{daysPassed} / {daysTotal}</div>
                <QuotaBar pct={cyclePct} color="#f6821f" />
                {snapshot.issues.length > 0 && (
                  <div className="sub" style={{ marginTop: 8 }}>
                    {t('ovIssues')}: {snapshot.issues.length}
                  </div>
                )}
              </div>
            )}
          </div>

          {snapshot.issues.length > 0 && (
            <div className="cfbh-section">
              <Banner
                variant="alert"
                title={t('ovIssues')}
                description={[...new Set(snapshot.issues.map((issue) => issueToText(issue, t)))].join(' ')}
              />
            </div>
          )}

          {/* 额度与明细（合并宽表） */}
          <div className="cfbh-section">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div className="cfbh-section-title" style={{ margin: 0 }}>{t('ovQuotaProducts')}</div>
              <Select
                aria-label={t('ovSort')}
                className="cfbh-select-sm"
                value={sortMode}
                onValueChange={(v) => setSortMode(v === 'category' ? 'category' : 'amount')}
                items={{ amount: t('ovSortAmount'), category: t('ovSortCategory') }}
              />
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ color: 'var(--text-color-kumo-subtle, #6b7280)', fontSize: '0.8125rem', textAlign: 'left' }}>
                  <th style={{ padding: '6px 8px 6px 0', fontWeight: 500 }}>{t('product')}</th>
                  <th style={{ padding: 6, fontWeight: 500, width: 150 }}>{t('quota')}</th>
                  <th style={{ padding: 6, fontWeight: 500, whiteSpace: 'nowrap' }}>{t('exhaustion')}</th>
                  <th style={{ padding: 6, fontWeight: 500 }}>{t('trend')}</th>
                  <th style={{ padding: 6, fontWeight: 500, textAlign: 'right' }}>{t('projectedCost')}</th>
                  <th style={{ padding: 6, fontWeight: 500, textAlign: 'right' }}>{t('ovOverage')}</th>
                  <th style={{ padding: 6, fontWeight: 500, textAlign: 'right' }}>{t('ovStatus')}</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.map((row, index) => {
                  const spec = row.spec;
                  const family = spec?.family ?? 'other';
                  const showFamilyHeader = sortMode === 'category' && (index === 0 || (sortedRows[index - 1]!.spec?.family ?? 'other') !== family);
                  const quota = row.quota;
                  const currentFrac = quota ? usedFrac(quota) : null;
                  const projected = quota ? projectedFrac(quota) : null;
                  const productKey = spec?.key ?? `unknown:${row.serviceName}`;
                  const series = seriesByProduct[productKey] ?? [];
                  const cost = row.total?.cost;
                  const overage = quota?.projectedOverageCost ?? null;
                  return (
                    <Fragment key={row.key}>
                      {showFamilyHeader && (
                        <tr>
                          <td colSpan={7} style={{ ...borderStyle, padding: '12px 8px 4px 0', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-color-kumo-subtle, #6b7280)' }}>
                            {FAMILY_LABEL[family][lang]}
                          </td>
                        </tr>
                      )}
                      <tr style={borderStyle}>
                        <td style={{ padding: '8px 8px 8px 0' }}>
                          <span style={{ color: spec?.color ?? 'inherit', fontWeight: 600 }}>●</span> {row.serviceName}
                          {row.total != null && !row.total.isComplete && <span className="cfbh-muted" style={{ marginLeft: 6 }}>· {t('ovIncomplete')}</span>}
                          <div className="cfbh-muted" style={{ fontSize: '0.75rem' }}>{FAMILY_LABEL[family][lang]}{row.total?.source === 'cumulative' ? ` · ${t('ovCostCumulative')}` : row.total?.source === 'period-sum' ? ` · ${t('ovCostPeriodSum')}` : row.total?.source === 'mixed' ? ` · ${t('ovCostMixed')}` : ''}</div>
                        </td>
                        <td style={{ padding: 8, width: 150 }}>
                          {quota ? <QuotaBar pct={currentFrac ?? undefined} markerPct={projected ?? undefined} color={quotaColor(quota.status)} /> : <span className="cfbh-muted">—</span>}
                        </td>
                        <td style={{ padding: 8, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                          {quota ? (
                            <span title={`${fmtCount(quota.used)} / ${fmtCount(quota.included ?? 0)} → ${fmtCount(quota.projectedTotal)}`}>
                              {fmtPct(currentFrac)} → <strong>{fmtPct(projected)}</strong>
                            </span>
                          ) : (
                            <span className="cfbh-muted">—</span>
                          )}
                        </td>
                        <td style={{ padding: 6, width: 110 }}>
                          <SparklineSvg points={dailySeries(series, spec, utcDateISO(snapshot.selectedCycle.start))} color={spec?.color ?? '#888'} unit={spec?.unit ?? ''} />
                        </td>
                        <td className="cfbh-right" style={{ padding: 8 }}>
                          {cost != null ? formatMoney(cost) : '—'}
                        </td>
                        <td className="cfbh-right" style={{ padding: 8 }}>
                          {overage != null && overage > 0 ? <span style={{ color: '#dc2626' }}>≈ {formatMoney(overage)}</span> : <span className="cfbh-muted">—</span>}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {quota ? <StatusBadge status={quota.status} t={t} /> : <span className="cfbh-muted">—</span>}
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 固定订阅 */}
          {snapshot.subscriptions.length > 0 && (
            <div className="cfbh-section">
              <div className="cfbh-section-title">{t('ovSubscriptions')}</div>
              {snapshot.subscriptions.map((sub, i) => (
                <details key={`${sub.id}:${i}`} style={{ borderBottom: '1px solid var(--color-kumo-hairline, #e4e7ec)', padding: '6px 0' }}>
                  <summary style={{ cursor: 'pointer' }}>
                    {sub.name || sub.id} · {sub.currency} {sub.price != null ? formatMoney(sub.price) : '—'} · {cycleLabel(sub.period, lang)}
                  </summary>
                  <div className="cfbh-muted" style={{ padding: '4px 0 6px 8px' }}>{sub.id}</div>
                </details>
              ))}
            </div>
          )}

          <p className="cfbh-muted" style={{ marginTop: 24 }}>{t('ovDisclaimer')}</p>
        </>
      )}
    </div>
  );
}
