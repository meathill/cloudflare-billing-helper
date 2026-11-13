/** 五个页面共享的 props。 */
import type { DashboardActions, DashboardState } from '../state';
import type { T } from '../components/bits';
import type { Page } from '../App';

export interface PageShared {
  state: DashboardState;
  actions: DashboardActions;
  errors: Record<string, string>;
  refreshing: Record<string, boolean>;
  busyAll: boolean;
  lang: 'zh' | 'en';
  t: T;
  setPage: (page: Page) => void;
}
