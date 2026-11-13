/** 关于页（对应 macOS AboutPage）：版本、作者、捐赠、链接、商标声明。 */
import type { ReactNode } from 'react';
import { Button } from '@cloudflare/kumo';
import { HeartIcon } from '@phosphor-icons/react';
import type { PageShared } from './shared';

const AUTHOR_URL = 'https://meathill.com/about';
const DONATE_URL = 'https://buymeacoffee.com/meathill';
const SOURCE_URL = 'https://github.com/meathill/cloudflare-billing-helper';
const ISSUES_URL = 'https://github.com/meathill/cloudflare-billing-helper/issues';

export function AboutPage({ lang, t }: PageShared): ReactNode {
  let version = '';
  try {
    version = chrome.runtime.getManifest().version;
  } catch {
    version = '';
  }
  return (
    <div>
      <h1 className="cfbh-page-title">{t('navAbout')}</h1>
      <p className="cfbh-page-sub">&nbsp;</p>

      <div style={{ fontSize: '1rem', display: 'grid', gap: 12, maxWidth: 560 }}>
        <div>
          {t('abVersion')}: <strong>v{version}</strong>
        </div>

        <div style={{ borderTop: '1px solid var(--color-kumo-hairline, #e4e7ec)', paddingTop: 12 }}>
          <div className="cfbh-section-title">{t('abAuthor')}</div>
          <div style={{ fontWeight: 600 }}>Meathill</div>
          <p className="cfbh-muted" style={{ margin: '4px 0 6px' }}>{t('abAuthorBio')}</p>
          <a href={AUTHOR_URL} target="_blank" rel="noreferrer">{t('abAboutMe')} ↗</a>
        </div>

        <div style={{ borderTop: '1px solid var(--color-kumo-hairline, #e4e7ec)', paddingTop: 12 }}>
          <div className="cfbh-section-title">{t('abDonate')}</div>
          <p className="cfbh-muted" style={{ margin: '4px 0 10px' }}>{t('abDonateHint')}</p>
          <a href={DONATE_URL} target="_blank" rel="noreferrer">
            <Button variant="primary" icon={<HeartIcon size={16} weight="fill" />}>{t('abDonate')}</Button>
          </a>
        </div>

        <div style={{ borderTop: '1px solid var(--color-kumo-hairline, #e4e7ec)', paddingTop: 12 }}>
          <a href={SOURCE_URL} target="_blank" rel="noreferrer">{t('abSource')}</a>
          {' · '}
          <a href={ISSUES_URL} target="_blank" rel="noreferrer">{t('abIssues')}</a>
        </div>

        <p className="cfbh-muted">{t('abTrademark')}</p>
      </div>
    </div>
  );
}
