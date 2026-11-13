/**
 * 预警评估与聚合（对应 macOS BudgetEvaluator + quotaAlerts）。
 * - 预算阈值：实际 ≥ 80%、实际 ≥ 100%、预测 ≥ 100%
 * - 免费额度预警：danger / exhausted（warn 仅展示）
 * - 通知去重键：notice.<accountId>.<cycleStart>.<产品/币种>.<级别>
 */
import type { BillingSnapshot, UsageQuota } from './cloudflare/types';
import { totalOf } from './cloudflare/types';
import { budgetKey, type BudgetMap } from './store';

// ---- 预算 ----

export interface BudgetEvent {
  key: string;
  threshold: '80' | '100' | 'forecast';
}

export function evaluateBudget(actual: number | null, forecast: number | null, budget: number, currency: string, cycleStartMs: number): BudgetEvent[] {
  if (!(budget > 0)) return [];
  const labels: BudgetEvent['threshold'][] = [];
  if (actual != null && actual >= budget * 0.8) labels.push('80');
  if (actual != null && actual >= budget) labels.push('100');
  if (forecast != null && forecast >= budget) labels.push('forecast');
  const seconds = Math.floor(cycleStartMs / 1000);
  return labels.map((threshold) => ({ key: `${currency}:${seconds}:${threshold}`, threshold }));
}

// ---- 免费额度 ----

export function needsAttention(quota: UsageQuota): boolean {
  return quota.status === 'danger' || quota.status === 'exhausted';
}

/** exhausted 优先 → 耗尽日早者在前 → 服务名（对应 macOS quotaAlerts 排序）。 */
export function compareQuotaAlerts(a: UsageQuota, b: UsageQuota): number {
  const exhaustedDiff = (b.status === 'exhausted' ? 1 : 0) - (a.status === 'exhausted' ? 1 : 0);
  if (exhaustedDiff !== 0) return exhaustedDiff;
  const da = a.exhaustionDate ?? Number.POSITIVE_INFINITY;
  const db = b.exhaustionDate ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da - db;
  return a.serviceName < b.serviceName ? -1 : a.serviceName > b.serviceName ? 1 : 0;
}

// ---- 聚合 ----

export interface QuotaAlert {
  accountId: string;
  quota: UsageQuota;
  /** 所属账期起点（去重键用，随 asOf 变化会重复通知） */
  cycleStart: number;
}

export interface BudgetAlert {
  accountId: string;
  currency: string;
  actual: number | null;
  forecast: number | null;
  budget: number;
  events: BudgetEvent[];
}

export interface AlertSummary {
  quotaAlerts: QuotaAlert[];
  budgetAlerts: BudgetAlert[];
  /** badge 展示项（额度预警条数 + 触发预算的账户×币种数） */
  alertCount: number;
}

export function collectAlerts(snapshots: Record<string, BillingSnapshot>, budgets: BudgetMap): AlertSummary {
  const quotaAlerts: QuotaAlert[] = [];
  const budgetAlerts: BudgetAlert[] = [];
  for (const [accountId, snapshot] of Object.entries(snapshots)) {
    for (const quota of snapshot.usageQuotas ?? []) {
      if (needsAttention(quota)) quotaAlerts.push({ accountId, quota, cycleStart: snapshot.selectedCycle.start });
    }
    for (const total of snapshot.totals) {
      const entry = budgets[budgetKey(accountId, total.currency)];
      if (!entry || !entry.enabled || !(entry.amount > 0)) continue;
      const events = evaluateBudget(totalOf(total), total.forecastCost, entry.amount, total.currency, snapshot.selectedCycle.start);
      if (events.length > 0) {
        budgetAlerts.push({ accountId, currency: total.currency, actual: totalOf(total), forecast: total.forecastCost, budget: entry.amount, events });
      }
    }
  }
  quotaAlerts.sort((a, b) => compareQuotaAlerts(a.quota, b.quota));
  return { quotaAlerts, budgetAlerts, alertCount: quotaAlerts.length + budgetAlerts.length };
}

// ---- 通知去重键（与 macOS notifyQuotaIfNeeded / notifyIfNeeded 同构）----

export function quotaNoticeKey(accountId: string, quota: UsageQuota, cycleStartMs: number): string {
  return `${accountId}.quota.${Math.floor(cycleStartMs / 1000)}.${quota.currency}.${quota.serviceName}.${quota.status}`;
}

export function budgetNoticeKey(accountId: string, event: BudgetEvent): string {
  return `${accountId}.budget.${event.key}`;
}

// ---- badge ----

export interface BadgeState {
  text: string;
  title: string;
}

export function computeBadge(summary: AlertSummary, lang: 'zh' | 'en'): BadgeState {
  const base = 'Cloudflare Billing Helper';
  if (summary.alertCount === 0) return { text: '', title: base };
  const text = summary.alertCount > 9 ? '9+' : String(summary.alertCount);
  const label =
    lang === 'zh'
      ? `${summary.alertCount} 项预警（额度 ${summary.quotaAlerts.length} · 预算 ${summary.budgetAlerts.length}）`
      : `${summary.alertCount} alert(s): quota ${summary.quotaAlerts.length}, budget ${summary.budgetAlerts.length}`;
  return { text, title: `${base} — ${label}` };
}

// ---- 通知文案 ----

export function quotaNotifyText(quota: UsageQuota, lang: 'zh' | 'en'): string {
  if (quota.status === 'exhausted') {
    return lang === 'zh'
      ? `${quota.serviceName} 免费额度已用完${quota.projectedOverageCost != null ? `，预计本账期超额 ≈ $${quota.projectedOverageCost.toFixed(2)}` : ''}`
      : `${quota.serviceName} free quota exhausted${quota.projectedOverageCost != null ? `, projected overage ≈ $${quota.projectedOverageCost.toFixed(2)}` : ''}`;
  }
  const date = quota.exhaustionDate ? new Date(quota.exhaustionDate) : null;
  const when = date ? (lang === 'zh' ? `${date.getMonth() + 1}月${date.getDate()}日` : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : '';
  return lang === 'zh'
    ? `${quota.serviceName} 预计 ${when} 用完免费额度${quota.projectedOverageCost != null ? `，预计本账期超额 ≈ $${quota.projectedOverageCost.toFixed(2)}` : ''}`
    : `${quota.serviceName} will exhaust its free quota around ${when}${quota.projectedOverageCost != null ? `, projected overage ≈ $${quota.projectedOverageCost.toFixed(2)}` : ''}`;
}

export function budgetNotifyText(alert: BudgetAlert, lang: 'zh' | 'en'): string {
  const thresholds = alert.events.map((e) => e.threshold).join('/');
  const worst = alert.events.some((e) => e.threshold === '100')
    ? lang === 'zh' ? '已达到预算' : 'has reached the budget'
    : alert.events.some((e) => e.threshold === 'forecast')
      ? lang === 'zh' ? '预计将超出预算' : 'is forecast to exceed the budget'
      : lang === 'zh' ? '已用掉预算的 80%' : 'has used 80% of the budget';
  const spent = alert.actual != null ? `$${alert.actual.toFixed(2)}` : '—';
  return lang === 'zh'
    ? `${alert.currency} 花费 ${spent} ${worst}（$${alert.budget.toFixed(2)}），触发阈值：${thresholds}`
    : `${alert.currency} spending ${spent} ${worst} ($${alert.budget.toFixed(2)}), thresholds: ${thresholds}`;
}
