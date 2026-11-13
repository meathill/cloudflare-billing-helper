/** 设置页（对应 macOS GeneralPage）：刷新间隔、隐私说明。 */
import type { ReactNode } from 'react';
import { Banner, Select } from '@cloudflare/kumo';
import type { PageShared } from './shared';

const INTERVALS = [15, 30, 60, 120, 240];

export function SettingsPage({ state, actions, lang, t }: PageShared): ReactNode {
  return (
    <div>
      <h1 className="cfbh-page-title">{t('navSettings')}</h1>
      <p className="cfbh-page-sub">&nbsp;</p>

      <div className="cfbh-toolbar">
        <label style={{ fontSize: '1rem' }}>{t('seInterval')}</label>
        <Select
          aria-label={t('seInterval')}
          className="cfbh-select"
          value={String(state.settings.refreshIntervalMinutes)}
          onValueChange={(v) => void actions.patchSettings({ refreshIntervalMinutes: Number(v ?? 60) })}
          items={Object.fromEntries(INTERVALS.map((m) => [String(m), lang === 'zh' ? `${m} 分钟` : `${m} min`]))}
        />
      </div>

      <div className="cfbh-section" style={{ maxWidth: 640 }}>
        <Banner variant="secondary" title={t('sePrivacy')} description={t('sePrivacyBody')} />
      </div>
    </div>
  );
}
