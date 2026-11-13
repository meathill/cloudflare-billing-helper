/** 账户页（对应 macOS AccountsPage）：令牌连接三步向导 + 账户管理。 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Badge, Banner, Button, Dialog, SensitiveInput } from '@cloudflare/kumo';
import { ArrowSquareOutIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import type { AccountProfile } from '../../../lib/cloudflare/types';
import { tokenTemplateURL } from '../../../lib/cloudflare/token-url';
import { requestProPermissions } from '../../../lib/permissions';
import type { PageShared } from './shared';

export function AccountsPage({ state, actions, errors, refreshing, lang, t }: PageShared): ReactNode {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [token, setToken] = useState('');
  const [discovered, setDiscovered] = useState<AccountProfile[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [tokenDialogFor, setTokenDialogFor] = useState<string | null>(null);
  const [replaceToken, setReplaceToken] = useState('');
  const [replaceError, setReplaceError] = useState(false);

  const knownIds = new Set(state.accounts.map((a) => a.id));

  const resetFlow = (): void => {
    setToken('');
    setDiscovered(null);
    setPicked(new Set());
    setBusy(false);
    setFlowError(null);
  };

  const runDiscover = async (): Promise<void> => {
    setBusy(true);
    setFlowError(null);
    try {
      const list = await actions.discover(token.trim());
      setDiscovered(list);
      setPicked(new Set(list.filter((a) => !knownIds.has(a.id)).map((a) => a.id)));
    } catch (error) {
      const key = error instanceof Error && error.message.startsWith('ac') ? (error.message as Parameters<typeof t>[0]) : 'acDiscoverFail';
      setFlowError(t(key));
    } finally {
      setBusy(false);
    }
  };

  const importPicked = async (): Promise<void> => {
    if (!discovered) return;
    setBusy(true);
    try {
      await actions.addAccounts(discovered.filter((a) => picked.has(a.id)), token.trim());
      setDialogOpen(false);
      resetFlow();
    } finally {
      setBusy(false);
    }
  };

  const saveReplaceToken = async (): Promise<void> => {
    if (!tokenDialogFor) return;
    setBusy(true);
    setReplaceError(false);
    try {
      const ok = await actions.updateAccountToken(tokenDialogFor, replaceToken.trim());
      if (ok) {
        setTokenDialogFor(null);
        setReplaceToken('');
      } else {
        setReplaceError(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const statusOf = (accountId: string): { label: string; variant: 'success' | 'error' | 'neutral' } => {
    if (state.retryStates[accountId]?.paused === true) return { label: t('acPaused'), variant: 'error' };
    if (state.snapshots[accountId]) return { label: t('acOk'), variant: 'success' };
    return { label: t('acUnchecked'), variant: 'neutral' };
  };

  return (
    <div>
      <h1 className="cfbh-page-title">{t('navAccounts')}</h1>
      <p className="cfbh-page-sub">{t('acPermissionHint')}</p>

      <div className="cfbh-toolbar">
        <Button variant="primary" icon={<PlusIcon size={14} />} onClick={() => { resetFlow(); setDialogOpen(true); }}>
          {t('acAdd')}
        </Button>
      </div>

      {state.accounts.length === 0 ? (
        <p className="cfbh-muted">{t('ovNoAccounts')}</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            {state.accounts.map((account) => {
              const status = statusOf(account.id);
              const paused = state.retryStates[account.id]?.paused === true;
              return (
                <tr key={account.id} style={{ borderBottom: '1px solid var(--color-kumo-hairline, #e4e7ec)' }}>
                  <td style={{ padding: '10px 8px 10px 0' }}>
                    <strong>{account.name}</strong>
                    <div className="cfbh-muted" style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '0.75rem' }}>{account.id}</div>
                  </td>
                  <td style={{ padding: 8 }}>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </td>
                  <td style={{ padding: 8 }}>
                    {errors[account.id] != null && <span className="cfbh-muted">{errors[account.id]}</span>}
                  </td>
                  <td style={{ padding: 8 }}>
                    <div className="cfbh-row-actions">
                      <Button size="sm" variant="ghost" loading={refreshing[account.id] === true} onClick={() => void actions.refreshAccount(account.id)}>
                        {t('commonRefresh')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => { setTokenDialogFor(account.id); setReplaceToken(''); setReplaceError(false); }}>
                        {t('acUpdateToken')}
                      </Button>
                      {state.selected !== account.id && (
                        <Button size="sm" variant="ghost" onClick={() => void actions.selectAccount(account.id)}>
                          {t('acSetCurrent')}
                        </Button>
                      )}
                      {state.selected === account.id && <Badge variant="info">{t('acCurrent')}</Badge>}
                      <Button
                        size="sm"
                        variant="ghost"
                        title={t('acRemoveHint')}
                        onClick={() => {
                          if (window.confirm(t('acRemoveHint'))) void actions.removeAccount(account.id);
                        }}
                      >
                        {t('commonRemove')}
                      </Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {state.accounts.some((a) => state.retryStates[a.id]?.paused === true) && (
        <div className="cfbh-section">
          <Banner variant="alert" title={t('acPaused')} description={t('acPausedHint')} />
        </div>
      )}

      {/* 添加账户（发现式三步向导 + 高级手动） */}
      <Dialog.Root open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open === true); if (!open) resetFlow(); }}>
        <Dialog className="cfbh-dialog" style={{ width: 540, maxWidth: '92vw' }}>
          <Dialog.Close render={<Button variant="secondary" shape="square" size="sm" className="cfbh-dialog-close" icon={<XIcon size={14} />} aria-label={t('commonCancel')} />} />
          <Dialog.Title style={{ fontSize: '1.25rem', fontWeight: 600 }}>{t('acAdd')}</Dialog.Title>
          <Dialog.Description className="cfbh-muted">
            {t('acPermissionHint')}
          </Dialog.Description>

          <div className="cfbh-steps">
            <span className="cfbh-step"><span className="n">1</span>{t('acStep1')}</span>
            <span className="cfbh-step"><span className="n">2</span>{t('acStep2')}</span>
            <span className="cfbh-step"><span className="n">3</span>{t('acStep3')}</span>
          </div>

          <p style={{ fontSize: '1rem', margin: '0 0 8px' }}>
            <a href={tokenTemplateURL()} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ArrowSquareOutIcon size={13} /> {t('acOpenTokenPage')}
            </a>
          </p>

          <SensitiveInput placeholder={t('acTokenPlaceholder')} value={token} onChange={(e) => { setToken((e.target as HTMLInputElement).value); setDiscovered(null); }} />

          <div className="cfbh-toolbar" style={{ marginTop: 10 }}>
            <Button
              variant="primary"
              loading={busy}
              disabled={!token.trim()}
              onClick={() => {
                // 添加账户需要访问 api.cloudflare.com：顺带申请可选权限（不阻塞流程）
                void requestProPermissions();
                void runDiscover();
              }}
            >
              {busy && !discovered ? t('acDiscovering') : t('acDiscover')}
            </Button>
          </div>

          {flowError && <Banner variant="error" title={flowError} style={{ marginTop: 8 }} />}

          {discovered && (
            <div>
              <div className="cfbh-discovered">
                {discovered.map((account) => (
                  <label key={account.id} className="cfbh-discovered-row" title={account.name}>
                    <input
                      type="checkbox"
                      checked={picked.has(account.id)}
                      onChange={(e) => {
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if ((e.target as HTMLInputElement).checked) next.add(account.id);
                          else next.delete(account.id);
                          return next;
                        });
                      }}
                    />
                    <span className="name">{account.name}</span>
                    <span className="id">{account.id}</span>
                    {knownIds.has(account.id) && <Badge variant="neutral">{lang === 'zh' ? '已添加' : 'added'}</Badge>}
                  </label>
                ))}
              </div>
              <Button variant="primary" loading={busy} disabled={picked.size === 0} onClick={() => void importPicked()}>
                {t('acImport')} ({picked.size})
              </Button>
            </div>
          )}
        </Dialog>
      </Dialog.Root>

      {/* 更新令牌 */}
      <Dialog.Root open={tokenDialogFor != null} onOpenChange={(open) => { if (!open) { setTokenDialogFor(null); setReplaceToken(''); setReplaceError(false); } }}>
        <Dialog className="cfbh-dialog" style={{ width: 440, maxWidth: '92vw' }}>
          <Dialog.Close render={<Button variant="secondary" shape="square" size="sm" className="cfbh-dialog-close" icon={<XIcon size={14} />} aria-label={t('commonCancel')} />} />
          <Dialog.Title style={{ fontSize: '1.25rem', fontWeight: 600 }}>{t('acUpdateToken')}</Dialog.Title>
          <Dialog.Description className="cfbh-muted">
            {state.accounts.find((a) => a.id === tokenDialogFor)?.name ?? ''}
          </Dialog.Description>
          <SensitiveInput placeholder={t('acTokenPlaceholder')} value={replaceToken} onChange={(e) => setReplaceToken((e.target as HTMLInputElement).value)} />
          {replaceError && <Banner variant="error" title={t('acVerifyFailed')} size="sm" style={{ marginTop: 8 }} />}
          <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <Button variant="primary" loading={busy} disabled={!replaceToken.trim()} onClick={() => void saveReplaceToken()}>
              {t('commonSave')}
            </Button>
            <Button variant="ghost" onClick={() => setTokenDialogFor(null)}>{t('commonCancel')}</Button>
          </div>
        </Dialog>
      </Dialog.Root>
    </div>
  );
}
