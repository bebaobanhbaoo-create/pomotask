import { useState } from 'react';
import { Cloud, RefreshCw, User, MonitorSmartphone } from 'lucide-react';
import { ApiError, setServerUrl, useAuth } from '@/data/api';
import { requestPasswordReset, changePassword, deleteAccount, deleteCloudData, signIn, signOut, signUp, syncNow, unsyncedChanges, updateProfile, useSync } from '@/data/sync';
import { closeModal, openModal, toast } from '@/app/ui';
import { syncForest } from '@/forest/forestStore';
import { t, type Key } from '@/i18n';
import { Modal, confirm, formatDateTime } from './common';

export function errText(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'network') return t('err_network');
    const k = e.code as Key;
    const s = t(k);
    return s === k ? t('err_unknown') : s;
  }
  return t('err_unknown');
}

export function LoginModal() {
  const serverUrl = useAuth((s) => s.serverUrl);
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [server, setServer] = useState(serverUrl);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState<'form' | 'sent' | null>(null);

  const sendReset = async () => {
    setErr('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr(t('err_acct_format'));
    setBusy(true);
    try {
      if (server !== serverUrl) await setServerUrl(server);
      await requestPasswordReset(email.trim());
      setForgot('sent');
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  if (forgot)
    return (
      <Modal title={t('reset_password')} onClose={closeModal} onBack={() => { setForgot(null); setErr(''); }}>
        <div className="modal-body">
          {forgot === 'sent' ? (
            <p>{t('reset_sent')}</p>
          ) : (
            <>
              <p className="small muted" style={{ marginTop: 0 }}>{t('reset_prompt')}</p>
              <label className="field">
                <span>{t('email')}</span>
                <input className="input" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendReset()} />
              </label>
              <div className="error" role="alert">{err}</div>
              <button className="btn primary block" disabled={busy} onClick={sendReset}>{t('send')}</button>
            </>
          )}
          <div style={{ textAlign: 'center', marginTop: 12 }}>
            <button className="small" style={{ color: 'var(--accent)' }} onClick={() => { setForgot(null); setErr(''); }}>{t('back')}</button>
          </div>
        </div>
      </Modal>
    );

  const submit = async () => {
    setErr('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setErr(t('err_acct_format'));
    if (pw.length < 6 || pw.length > 18) return setErr(t('err_pwd_format'));
    if (mode === 'up' && pw !== pw2) return setErr(t('err_pwd_diff'));
    setBusy(true);
    try {
      if (server !== serverUrl) await setServerUrl(server);
      if (mode === 'in') await signIn(email.trim(), pw);
      else await signUp(email.trim(), pw);
      void syncForest();
      closeModal();
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={mode === 'in' ? t('sign_in') : t('sign_up')} onClose={closeModal}>
      <div className="modal-body">
        <p className="small muted" style={{ marginTop: 0 }}>{t('sign_in_benefits')}</p>
        <label className="field">
          <span>{t('email')}</span>
          <input className="input" type="email" autoComplete="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('password')} ({t('password_hint')})</span>
          <input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && mode === 'in' && submit()} />
        </label>
        {mode === 'up' && (
          <label className="field">
            <span>{t('repeat_password')}</span>
            <input className="input" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </label>
        )}
        <details style={{ marginBottom: 10 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>{t('server_url')}</summary>
          <input className="input" style={{ marginTop: 6 }} value={server} onChange={(e) => setServer(e.target.value)} />
        </details>
        <div className="error" role="alert">{err}</div>
        <button className="btn primary block" disabled={busy} onClick={submit}>
          {mode === 'in' ? t('sign_in') : t('sign_up')}
        </button>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12 }}>
          {mode === 'in' ? (
            <button className="small muted" onClick={() => { setForgot('form'); setErr(''); }}>{t('forgot_password')}</button>
          ) : (
            <span />
          )}
          <button className="small" style={{ color: 'var(--accent)' }} onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>
            {mode === 'in' ? t('sign_up') : t('sign_in')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function AccountPanel() {
  const auth = useAuth((s) => s.auth);
  const sync = useSync();
  const [name, setName] = useState(auth?.name ?? '');
  const [pwOpen, setPwOpen] = useState(false);
  if (!auth)
    return (
      <div style={{ textAlign: 'center', padding: '30px 0' }}>
        <div className="avatar" style={{ width: 64, height: 64, margin: '0 auto 14px' }}><User size={32} /></div>
        <p>{t('sign_in_benefits')}</p>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 30, margin: '18px 0', color: 'var(--text-2)' }}>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Cloud size={18} /> {t('cloud_backup')}</span>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><MonitorSmartphone size={18} /> {t('all_platform_sync')}</span>
        </div>
        <button className="btn primary" onClick={() => openModal('login')}>{t('sign_in_up')}</button>
      </div>
    );

  const onAvatar = async (file: File) => {
    if (!/image\/(png|jpeg|webp)/.test(file.type) || file.size > 200_000) return toast(t('usr_avatar_invalid'));
    const data = await new Promise<string>((res) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result));
      r.readAsDataURL(file);
    });
    try {
      await updateProfile({ avatar: data });
    } catch (e) {
      toast(errText(e));
    }
  };

  const status = sync.status === 'syncing' ? t('syncing') : sync.status === 'offline' ? t('sync_offline') : sync.status === 'error' ? t('sync_error') : sync.lastSyncAt ? t('last_synced', formatDateTime(sync.lastSyncAt)) : t('never_synced');

  return (
    <div>
      <div className="set-row">
        <label className="avatar" style={{ width: 52, height: 52, cursor: 'pointer' }} title={t('upload')}>
          {auth.avatar ? <img src={auth.avatar} alt="" /> : <User size={26} />}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => e.target.files?.[0] && onAvatar(e.target.files[0])} />
        </label>
        <div className="k">
          <input className="input" style={{ height: 32, maxWidth: 240 }} value={name} aria-label={t('display_name')} onChange={(e) => setName(e.target.value)} onBlur={() => name !== auth.name && void updateProfile({ name }).catch((e) => toast(errText(e)))} />
          <small>{auth.email}</small>
        </div>
      </div>
      <div className="set-row">
        <span className="k">{t('sync_now')}<small>{status}</small></span>
        <button className="btn" onClick={() => void syncNow().then(syncForest)} disabled={sync.status === 'syncing'}>
          <RefreshCw size={14} style={{ verticalAlign: 'middle' }} /> {t('sync_now')}
        </button>
      </div>
      <div className="set-row">
        <span className="k">{t('server_url')}<small>{auth.serverUrl}</small></span>
      </div>
      <div className="set-row" onClick={() => setPwOpen(true)} style={{ cursor: 'pointer' }}>
        <span className="k">{t('change_password')}</span>
      </div>
      <div className="set-title">{t('account_management')}</div>
      <div className="set-row">
        <span className="k">{t('delete_data')}<small>{t('delete_data_prompt')}</small></span>
        <button className="btn danger" onClick={async () => {
          if (await confirm({ title: t('delete_data'), message: t('delete_data_prompt'), buttons: [{ label: t('delete'), value: 'd', danger: true }] })) await deleteCloudData().catch((e) => toast(errText(e)));
        }}>{t('delete')}</button>
      </div>
      <div className="set-row">
        <span className="k">{t('delete_account')}<small>{t('delete_account_prompt')}</small></span>
        <button className="btn danger" onClick={async () => {
          if (await confirm({ title: t('delete_account'), message: t('delete_account_prompt'), buttons: [{ label: t('delete'), value: 'd', danger: true }] })) await deleteAccount().catch((e) => toast(errText(e)));
        }}>{t('delete')}</button>
      </div>
      <div style={{ marginTop: 24 }}>
        <button className="btn block danger" onClick={async () => {
          const msg = unsyncedChanges() ? t('sign_out_unsynced') : t('sign_out_confirm');
          if (await confirm({ title: t('sign_out'), message: msg, buttons: [{ label: t('sign_out'), value: 'o', danger: true }] })) await signOut();
        }}>{t('sign_out')}</button>
      </div>
      {pwOpen && <ChangePassword onClose={() => setPwOpen(false)} />}
    </div>
  );
}

function ChangePassword({ onClose }: { onClose: () => void }) {
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [c, setC] = useState('');
  const [err, setErr] = useState('');
  const save = async () => {
    if (b.length < 6 || b.length > 18) return setErr(t('err_pwd_format'));
    if (b !== c) return setErr(t('err_pwd_diff'));
    try {
      await changePassword(a, b);
      onClose();
      toast('✓');
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title={t('change_password')} onClose={onClose} actions={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" onClick={save}>{t('save')}</button></>}>
      <div className="modal-body">
        <label className="field"><span>{t('current_password')}</span><input className="input" type="password" value={a} onChange={(e) => setA(e.target.value)} /></label>
        <label className="field"><span>{t('new_password')}</span><input className="input" type="password" value={b} onChange={(e) => setB(e.target.value)} /></label>
        <label className="field"><span>{t('repeat_password')}</span><input className="input" type="password" value={c} onChange={(e) => setC(e.target.value)} /></label>
        <div className="error">{err}</div>
      </div>
    </Modal>
  );
}
