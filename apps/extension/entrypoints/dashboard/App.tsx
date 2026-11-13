/** 「高级版」内部页外壳：Kumo Sidebar 导航 + 五个页面（对应 macOS AppPage）。 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Loader, Sidebar } from '@cloudflare/kumo';
import { BellIcon, GaugeIcon, GearSixIcon, InfoIcon, UsersIcon } from '@phosphor-icons/react';
import { dashboardLang, makeT, type I18nKey } from '../../lib/i18n';
import { useDashboard } from './state';
import { OverviewPage } from './pages/Overview';
import { AccountsPage } from './pages/Accounts';
import { AlertsPage } from './pages/Alerts';
import { SettingsPage } from './pages/Settings';
import { AboutPage } from './pages/About';

export type Page = 'overview' | 'accounts' | 'alerts' | 'settings' | 'about';

const NAV: { key: Page; labelKey: I18nKey; icon: ReactNode }[] = [
  { key: 'overview', labelKey: 'navOverview', icon: <GaugeIcon size={18} /> },
  { key: 'accounts', labelKey: 'navAccounts', icon: <UsersIcon size={18} /> },
  { key: 'alerts', labelKey: 'navAlerts', icon: <BellIcon size={18} /> },
  { key: 'settings', labelKey: 'navSettings', icon: <GearSixIcon size={18} /> },
  { key: 'about', labelKey: 'navAbout', icon: <InfoIcon size={18} /> },
];

const PAGES: Page[] = ['overview', 'accounts', 'alerts', 'settings', 'about'];

/** 支持 dashboard.html#accounts 等 hash 直达（popup 的「添加账户」用）。 */
function initialPage(): Page {
  const hash = location.hash.replace(/^#/, '');
  return PAGES.includes(hash as Page) ? (hash as Page) : 'overview';
}

export function App(): ReactNode {
  const lang = dashboardLang();
  const t = makeT(lang);
  const { state, actions, errors, refreshing, busyAll } = useDashboard();
  const [page, setPage] = useState<Page>(initialPage);

  if (!state.ready) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 120 }}>
        <Loader size="lg" />
      </div>
    );
  }

  const shared = { state, actions, errors, refreshing, busyAll, lang, t, setPage };

  return (
    <Sidebar.Provider defaultOpen className="cfbh-shell">
      <Sidebar>
        <Sidebar.Header>
          <span style={{ fontSize: '1rem', fontWeight: 600 }}>⚡ {t('title')}</span>
        </Sidebar.Header>
        <Sidebar.Content>
          <Sidebar.Group>
            <Sidebar.Menu>
              {NAV.map((item) => (
                <Sidebar.MenuButton
                  key={item.key}
                  icon={item.icon}
                  active={page === item.key}
                  onClick={() => setPage(item.key)}
                  tooltip={t(item.labelKey)}
                >
                  {t(item.labelKey)}
                </Sidebar.MenuButton>
              ))}
            </Sidebar.Menu>
          </Sidebar.Group>
        </Sidebar.Content>
        <Sidebar.Footer>
          <span className="cfbh-muted">v{chrome.runtime.getManifest().version}</span>
        </Sidebar.Footer>
      </Sidebar>
      <main className="cfbh-main">
        {page === 'overview' && <OverviewPage {...shared} />}
        {page === 'accounts' && <AccountsPage {...shared} />}
        {page === 'alerts' && <AlertsPage {...shared} />}
        {page === 'settings' && <SettingsPage {...shared} />}
        {page === 'about' && <AboutPage {...shared} />}
      </main>
    </Sidebar.Provider>
  );
}
