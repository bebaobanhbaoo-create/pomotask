/**
 * Connector keys: let an AI assistant reach this account over MCP, so it can
 * read the user's workload and plan tasks into it. The key is shown once.
 */
import { useEffect, useState } from 'react';
import { Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { api, useAuth } from '@/data/api';
import { toast } from '@/app/ui';
import { t } from '@/i18n';
import { confirm, relativeTime } from './common';
import { errText } from './Account';

interface TokenRow {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** The URL an assistant is pointed at: the sync server without its /api suffix. */
export const mcpUrl = () => useAuth.getState().serverUrl.replace(/\/api\/?$/, '') + '/mcp';

export function Connectors() {
  const auth = useAuth((s) => s.auth);
  const [rows, setRows] = useState<TokenRow[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = () => {
    if (!auth) return;
    api<{ tokens: TokenRow[] }>('/connectors').then(
      (r) => setRows(r.tokens),
      (e) => setErr(errText(e)),
    );
  };
  useEffect(load, [auth]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('copied'));
    } catch {
      setErr(text);
    }
  };

  const make = async () => {
    setBusy(true);
    try {
      const r = await api<{ token: string }>('/connectors', { method: 'POST', body: { name: 'AI' } });
      setFresh(r.token);
      load();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (row: TokenRow) => {
    if (!(await confirm({ title: t('connector_revoke'), message: t('connector_revoke_ask'), buttons: [{ label: t('connector_revoke'), value: 'x', danger: true }] }))) return;
    try {
      await api(`/connectors/${row.id}`, { method: 'DELETE' });
    } catch (e) {
      return setErr(errText(e));
    }
    if (fresh) setFresh(null);
    load();
  };

  if (!auth) return <p className="muted small">{t('connector_need_signin')}</p>;

  return (
    <div className="connectors">
      <p className="muted small">{t('connector_hint')}</p>
      <div className="set-row">
        <span className="k">{t('connector_url')}</span>
        <button className="btn" onClick={() => void copy(mcpUrl())}>
          <Copy size={15} /> {t('export_copy')}
        </button>
      </div>
      <code className="mcp-url">{mcpUrl()}</code>

      {fresh && (
        <div className="fresh-key">
          <b>{t('connector_new_key')}</b>
          <code>{fresh}</code>
          <div className="row-btns">
            <button className="btn primary" onClick={() => void copy(fresh)}>
              <Copy size={15} /> {t('export_copy')}
            </button>
          </div>
          <p className="small warn">{t('connector_once')}</p>
        </div>
      )}

      <div className="row-btns">
        <button className="btn primary" disabled={busy} onClick={() => void make()}>
          <Plus size={15} /> {t('connector_create')}
        </button>
      </div>

      {err && <p className="small err">{err}</p>}
      {rows && rows.length > 0 && (
        <div className="key-list">
          {rows.map((r) => (
            <div className="key-row" key={r.id}>
              <KeyRound size={16} />
              <span className="nm">
                {r.name || 'AI'}
                <small className="muted">{r.lastUsedAt ? t('connector_used', relativeTime(r.lastUsedAt)) : t('connector_unused')}</small>
              </span>
              <button className="icon-btn" aria-label={t('connector_revoke')} onClick={() => void revoke(r)}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="muted small">{t('connector_steps')}</p>
    </div>
  );
}
