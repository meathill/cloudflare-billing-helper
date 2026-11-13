/** dashboard 共享小组件与格式化助手。 */
import type { ReactNode } from 'react';
import { Badge } from '@cloudflare/kumo';
import { detectAnomalies, toDailySeries, type TrendPoint } from '../../../lib/trend';
import type { ProductSpec } from '../../../lib/products';
import { formatQty } from '../../../lib/format';
export { formatDateTime } from '../../../lib/format';
import type { Cycle, QuotaStatusValue, UsageQuota } from '../../../lib/cloudflare/types';
import type { I18nKey } from '../../../lib/i18n';

export type T = (key: I18nKey) => string;

// ---- 状态徽标 ----

const STATUS_VARIANT: Record<QuotaStatusValue, 'success' | 'warning' | 'error' | 'neutral' | 'info'> = {
  ok: 'success',
  warn: 'warning',
  danger: 'error',
  exhausted: 'error',
  unknown: 'neutral',
};

export function StatusBadge({ status, t }: { status: QuotaStatusValue; t: T }): ReactNode {
  const key: I18nKey = status === 'ok' ? 'stOk' : status === 'warn' ? 'stWarn' : status === 'danger' ? 'stDanger' : status === 'exhausted' ? 'stExhausted' : 'stUnknown';
  return (
    <Badge variant={STATUS_VARIANT[status]}>{t(key)}</Badge>
  );
}

// ---- 免费额度用量条（与 content panel 同配色：70% 黄、超量红）----

const STATUS_COLOR: Record<QuotaStatusValue, string> = {
  ok: '#16a34a',
  warn: '#d97706',
  danger: '#dc2626',
  exhausted: '#dc2626',
  unknown: '#9aa0a6',
};

export function quotaColor(status: QuotaStatusValue): string {
  return STATUS_COLOR[status];
}

export function QuotaBar({ pct, color, markerPct }: { pct: number | undefined; color: string; markerPct?: number | undefined }): ReactNode {
  const clamped = pct == null || !Number.isFinite(pct) ? 0 : Math.max(0, Math.min(1, pct));
  const marker = markerPct == null || !Number.isFinite(markerPct) ? null : Math.max(0, Math.min(1, markerPct));
  return (
    <div style={{ position: 'relative', background: 'var(--color-kumo-fill, #eceef1)', borderRadius: 999, height: 6, width: 140, overflow: 'visible' }}>
      <div style={{ background: color, borderRadius: 999, height: '100%', width: `${clamped * 100}%`, overflow: 'hidden' }} />
      {marker != null && (
        <div
          title={undefined}
          style={{
            position: 'absolute',
            left: `${marker * 100}%`,
            top: -3,
            width: 2,
            height: 12,
            borderRadius: 1,
            background: 'var(--text-color-kumo-subtle, #6b7280)',
          }}
        />
      )}
    </div>
  );
}

// ---- 迷你折线（Sparkline.vue 的 React 复刻）----

const W = 96;
const H = 26;
const PAD = 3;
const MAX_POINTS = 30;
const ANOMALY_RATIO = 2;

export function SparklineSvg({ points, color, unit }: { points: TrendPoint[]; color: string; unit: string }): ReactNode {
  if (points.length < 2) return <span className="cfbh-muted">—</span>;
  const visible = points.slice(-MAX_POINTS);
  const yMax = Math.max(0, ...visible.map((p) => p.value)) || 1;
  const x = (i: number): number => PAD + (i / Math.max(1, visible.length - 1)) * (W - PAD * 2);
  const y = (v: number): number => H - PAD - (Math.min(v, yMax) / yMax) * (H - PAD * 2);
  const path = visible.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const last = visible[visible.length - 1]!;
  const anomalies = detectAnomalies(visible, { ratio: ANOMALY_RATIO });
  const marks = anomalies
    .map((a) => {
      const i = visible.findIndex((p) => p.date === a.date);
      return i >= 0 ? { key: a.date, cx: x(i), cy: y(a.value) } : null;
    })
    .filter((m): m is { key: string; cx: number; cy: number } => m != null);
  let title = `${last.date}: ${formatQty(last.value, unit)}/day`;
  const latest = anomalies[anomalies.length - 1];
  if (latest && latest.date === last.date && Number.isFinite(latest.ratio)) {
    title += ` (${latest.ratio >= 1 ? '+' : ''}${Math.round((latest.ratio - 1) * 100)}%)`;
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="cfbh-spark" role="img">
      <title>{title}</title>
      <path d={path} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(visible.length - 1)} cy={y(last.value)} r={1.8} fill={color} />
      {marks.map((m) => (
        <circle key={m.key} cx={m.cx} cy={m.cy} r={2.1} fill="#dc2626" />
      ))}
    </svg>
  );
}

/** 累计序列 → 每日值（供 SparklineSvg）。 */
export function dailySeries(series: TrendPoint[], spec: ProductSpec | null, cycleStartISO?: string): TrendPoint[] {
  return toDailySeries(series, spec?.kind ?? 'cumulative', cycleStartISO);
}

// ---- 文案助手 ----

/** 账期标签：起始 – 结束（含当日，减 1 秒展示）。 */
export function cycleLabel(cycle: Cycle, lang: 'zh' | 'en'): string {
  const locale = lang === 'zh' ? 'zh-CN' : 'en-US';
  const f = (ms: number): string => new Date(ms).toLocaleDateString(locale, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  return `${f(cycle.start)} – ${f(cycle.end - 1000)}`;
}

/** "数据不完整原因" → 面向用户的建议（对应 macOS issueDescription）。 */
export function issueToText(issue: string, t: T): string {
  if (issue.includes('Zone')) return t('issueZone');
  if (/subscription/i.test(issue)) return t('issueSubscription');
  return t('issueGeneric');
}
