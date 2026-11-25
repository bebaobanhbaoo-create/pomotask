import { useCallback, useEffect, useState } from 'react';
import { Copy, HelpCircle, LogOut, Plus, RefreshCw, Search, Send, Sun, User, UserMinus, Users, X, Reply, Crown } from 'lucide-react';
import { api, useAuth } from '@/data/api';
import { closeModal, openModal, toast } from '@/app/ui';
import { collect, useForest } from '@/forest/forestStore';
import { DAILY_COLLECT_CAP, dropStatus, nextRipeIn, treeStage, type SunDrop } from '@/core/forest';
import { dayKey, formatDuration } from '@/core/dates';
import { t, type Key } from '@/i18n';
import { Modal, confirm, relativeTime } from './common';
import { errText } from './Account';

function NeedSignIn() {
  return (
    <div className="empty">
      <div className="art"><User size={44} /></div>
      <b>{t('need_sign_in')}</b>
      <button className="btn primary" style={{ marginTop: 12 }} onClick={() => openModal('login')}>{t('sign_in_up')}</button>
    </div>
  );
}

function Avatar({ src, size = 34 }: { src: string | null; size?: number }) {
  return <div className="avatar" style={{ width: size, height: size }}>{src ? <img src={src} alt="" /> : <User size={size * 0.55} />}</div>;
}

// ---------------- ranking ----------------

interface RankRow { rank: number; name: string; avatar: string | null; seconds: number; me: boolean }

export function RankingModal() {
  const auth = useAuth((s) => s.auth);
  const [range, setRange] = useState<'30' | 'all'>('30');
  const [data, setData] = useState<{ top: RankRow[]; me: { rank: number | null; seconds: number } } | null>(null);
  const [err, setErr] = useState('');
  const [tips, setTips] = useState(false);
  useEffect(() => {
    if (!auth) return;
    setData(null);
    setErr('');
    api<{ top: RankRow[]; me: { rank: number | null; seconds: number } }>(`/ranking?range=${range}`).then(setData, (e) => setErr(errText(e)));
  }, [auth, range]);
  return (
    <Modal title={t('ranking')} onClose={closeModal}>
      <div className="modal-body" style={{ minHeight: 420 }}>
        {!auth ? <NeedSignIn /> : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div className="segmented">
                <button className={range === '30' ? 'on' : ''} onClick={() => setRange('30')}>{t('rank_30')}</button>
                <button className={range === 'all' ? 'on' : ''} onClick={() => setRange('all')}>{t('rank_all')}</button>
              </div>
              <button className="icon-btn" onClick={() => setTips(!tips)} aria-label="tips"><HelpCircle size={17} /></button>
            </div>
            {tips && <p className="small muted card">{t('rank_tips')}</p>}
            {err && <div className="error">{err}</div>}
            {data && (
              <>
                <div className="rank-row me" style={{ padding: '0 8px', marginBottom: 8 }}>
                  <span className="n">{data.me.rank ?? '–'}</span>
                  <Avatar src={auth.avatar} />
                  <span style={{ flex: 1 }}>{t('rank_me')}</span>
                  <span>{data.me.rank ? formatDuration(data.me.seconds) : t('rank_none')}</span>
                </div>
                {data.top.map((r) => (
                  <div key={r.rank} className={'rank-row' + (r.me ? ' me' : '')} style={{ padding: '0 8px' }}>
                    <span className={'n' + (r.rank <= 3 ? ` g${r.rank}` : '')}>{r.rank <= 3 ? <Crown size={16} /> : r.rank}</span>
                    <Avatar src={r.avatar} />
                    <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
                    <span className="muted">{formatDuration(r.seconds)}</span>
                  </div>
                ))}
                {!data.top.length && <div className="empty">{t('no_data')}</div>}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------- forest ----------------

const SOURCE_LABEL: Record<SunDrop['source'], Key> = { login: 'act_login', streak: 'act_streak', task: 'act_task', pomodoro: 'act_pomodoro' };

function Tree({ stage }: { stage: number }) {
  // A simple procedural sapling that grows with the stage (0–11).
  const h = 30 + stage * 11;
  const crown = 10 + stage * 6;
  return (
    <svg width={220} height={200} viewBox="0 0 220 200" aria-label={t('tree_stage', stage + 1)}>
      <rect x={107} y={190 - h} width={6 + stage * 0.6} height={h} rx={3} fill="#7a5230" />
      {stage >= 1 && <ellipse cx={110} cy={190 - h} rx={crown} ry={crown * 0.85} fill="#4f9a45" />}
      {stage >= 4 && <ellipse cx={110 - crown * 0.6} cy={200 - h + crown * 0.2} rx={crown * 0.6} ry={crown * 0.5} fill="#5fae52" />}
      {stage >= 4 && <ellipse cx={110 + crown * 0.6} cy={200 - h + crown * 0.25} rx={crown * 0.6} ry={crown * 0.5} fill="#468c3d" />}
      {stage >= 8 && <ellipse cx={110} cy={185 - h - crown * 0.5} rx={crown * 0.55} ry={crown * 0.45} fill="#6cbf5c" />}
      {stage === 0 && <path d="M110 160 q-14 -10 -18 -24 q14 4 18 20 q4 -16 18 -20 q-4 14 -18 24z" fill="#5fae52" />}
    </svg>
  );
}

interface ForestRankRow { rank: number; name: string; avatar: string | null; grams: number; me: boolean }

function ForestRanking() {
  const auth = useAuth((s) => s.auth);
  const [data, setData] = useState<{ top: ForestRankRow[]; me: { rank: number | null; grams: number } } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (auth) api<{ top: ForestRankRow[]; me: { rank: number | null; grams: number } }>('/ranking/forest').then(setData, (e) => setErr(errText(e)));
  }, [auth]);
  if (!auth) return <NeedSignIn />;
  return (
    <>
      <p className="small muted" style={{ marginTop: 0 }}>{t('forest_ranking_tip')}</p>
      {err && <div className="error">{err}</div>}
      {data && (
        <>
          <div className="rank-row me" style={{ padding: '0 8px', marginBottom: 8 }}>
            <span className="n">{data.me.rank ?? '–'}</span>
            <Avatar src={auth.avatar} />
            <span style={{ flex: 1 }}>{t('rank_me')}</span>
            <span>{data.me.rank ? `${data.me.grams}g` : t('rank_none')}</span>
          </div>
          {data.top.map((r) => (
            <div key={r.rank} className={'rank-row' + (r.me ? ' me' : '')} style={{ padding: '0 8px' }}>
              <span className={'n' + (r.rank <= 3 ? ` g${r.rank}` : '')}>{r.rank <= 3 ? <Crown size={16} /> : r.rank}</span>
              <Avatar src={r.avatar} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.name}</span>
              <span className="muted"><Sun size={12} style={{ verticalAlign: 'middle' }} /> {r.grams}g</span>
            </div>
          ))}
          {!data.top.length && <div className="empty">{t('no_data')}</div>}
        </>
      )}
    </>
  );
}

export function ForestModal() {
  const [tab, setTab] = useState<'forest' | 'ranking'>('forest');
  return (
    <Modal title={t('forest')} onClose={closeModal}>
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 12 }}>
        <div className="segmented">
          <button className={tab === 'forest' ? 'on' : ''} onClick={() => setTab('forest')}>{t('forest')}</button>
          <button className={tab === 'ranking' ? 'on' : ''} onClick={() => setTab('ranking')}>{t('forest_ranking')}</button>
        </div>
      </div>
      {tab === 'forest' ? <ForestBody /> : <div className="modal-body" style={{ minHeight: 360 }}><ForestRanking /></div>}
    </Modal>
  );
}

function ForestBody() {
  const { forest } = useForest();
  const [now, setNow] = useState(Date.now());
  const [guide, setGuide] = useState(false);
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(i);
  }, []);
  const stage = treeStage(forest.collected);
  const ready = forest.drops.filter((d) => dropStatus(d, now) === 'ready').reduce((a, d) => a + d.grams, 0);
  const todayCollected = forest.collectedByDay[dayKey(now)] ?? 0;
  const ripe = nextRipeIn(forest, now);
  const drops = [...forest.drops].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <div className="modal-body">
        <div className="forest-hero">
          <Tree stage={stage} />
          <div style={{ position: 'absolute', top: 10, left: 12, fontSize: 12, color: '#2b4a1f' }}>
            <div>{t('tree_stage', stage + 1)}</div>
            <div>{t('total_sun', forest.collected)}</div>
            <div>{t('streak_days', forest.streak)}</div>
          </div>
          <button className="icon-btn" style={{ position: 'absolute', top: 6, right: 6, color: '#2b4a1f' }} onClick={() => setGuide(!guide)} aria-label={t('forest_guide')}><HelpCircle size={18} /></button>
        </div>
        {guide && <p className="card small" style={{ whiteSpace: 'pre-line', marginTop: 10 }}>{t('forest_rules')}</p>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '12px 0' }}>
          <Sun size={22} color="#f4b400" />
          <div style={{ flex: 1 }}>
            <div>{t('collected_today', todayCollected, DAILY_COLLECT_CAP)}</div>
            {ripe !== null && !ready && <div className="small muted">{t('sun_growing', formatDuration(ripe / 1000))}</div>}
          </div>
          <button className="btn primary" disabled={!ready} onClick={async () => { const g = await collect(); if (g) toast(`☀️ +${g}g`); }}>
            {t('collect')} {ready ? `${ready}g` : ''}
          </button>
        </div>
        <div className="set-title">{t('activities')}</div>
        {drops.slice(0, 40).map((d) => {
          const s = dropStatus(d, now);
          return (
            <div key={d.id} className="drop">
              <Sun size={16} color={s === 'ready' ? '#f4b400' : 'var(--text-3)'} />
              <span style={{ flex: 1 }}>{t(SOURCE_LABEL[d.source])}<div className="small muted">{relativeTime(d.createdAt)}</div></span>
              <span>{t('sun_generated', d.grams)}</span>
              <span className="small muted" style={{ width: 90, textAlign: 'right' }}>
                {s === 'growing' ? t('sun_growing', formatDuration((d.createdAt + 86400000 - now) / 1000)) : t(`sun_${s}` as Key)}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------------- groups ----------------

interface GroupSummary { id: string; code: string; name: string; description: string; private: boolean; leaderId: string; membersCount: number; totalSeconds: number; updatedAt: number }
interface Member { id: string; name: string; avatar: string | null; todaySeconds: number; weekSeconds: number; focusing: boolean; leader: boolean }
interface Message { id: string; text: string; replyTo: string | null; createdAt: number; userId: string; name: string; avatar: string | null }

export function GroupScreen() {
  const auth = useAuth((s) => s.auth);
  const [mine, setMine] = useState<GroupSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'create' | 'join' | 'discover' | null>(null);
  const load = useCallback(async () => {
    try {
      const g = await api<GroupSummary[]>('/groups');
      setMine(g);
      setSelected((s) => (s && g.some((x) => x.id === s) ? s : g[0]?.id ?? null));
    } catch (e) {
      toast(errText(e));
    }
  }, []);
  useEffect(() => {
    if (auth) void load();
  }, [auth, load]);

  return (
    <div className="screen" role="dialog" aria-label={t('group')}>
      <div className="screen-head">
        {t('group')}
        <button className="icon-btn close" onClick={closeModal} aria-label="close"><X size={20} /></button>
      </div>
      {!auth ? <NeedSignIn /> : (
        <div className="group-layout" style={{ flex: 1, minHeight: 0 }}>
          <div className="group-list">
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <button className="btn primary" style={{ flex: 1 }} onClick={() => setDialog('create')}><Plus size={14} style={{ verticalAlign: 'middle' }} /> {t('create_group')}</button>
              <button className="btn" onClick={() => setDialog('join')} title={t('join_group')} aria-label={t('join_group')}><Users size={15} /></button>
              <button className="btn" onClick={() => setDialog('discover')} title={t('discover_groups')} aria-label={t('discover_groups')}><Search size={15} /></button>
            </div>
            <div className="nav-section"><span>{t('my_groups')}</span><button onClick={() => void load()} aria-label={t('refresh')}><RefreshCw size={13} /></button></div>
            {!mine.length && <p className="small muted" style={{ padding: 8 }}>{t('group_none')}</p>}
            {mine.map((g) => (
              <div key={g.id} className={'nav-item' + (g.id === selected ? ' active' : '')} style={{ height: 'auto', padding: 8 }} onClick={() => setSelected(g.id)}>
                <div className="avatar" style={{ width: 36, height: 36, background: 'var(--accent-soft)', color: 'var(--accent)' }}><Users size={18} /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="label">{g.name}</div>
                  <div className="small muted">{t('group_members', g.membersCount)} · {t('group_total', formatDuration(g.totalSeconds))}</div>
                </div>
              </div>
            ))}
          </div>
          {selected ? <GroupDetail key={selected} id={selected} onLeft={load} /> : <div className="group-detail" />}
        </div>
      )}
      {dialog === 'create' && <CreateGroup onClose={() => setDialog(null)} onDone={(g) => { setDialog(null); void load().then(() => setSelected(g.id)); }} />}
      {dialog === 'join' && <JoinGroup onClose={() => setDialog(null)} onDone={(g) => { setDialog(null); void load().then(() => setSelected(g.id)); }} />}
      {dialog === 'discover' && <DiscoverGroups onClose={() => setDialog(null)} onDone={(g) => { setDialog(null); void load().then(() => setSelected(g.id)); }} />}
    </div>
  );
}

function GroupDetail({ id, onLeft }: { id: string; onLeft: () => Promise<void> }) {
  const auth = useAuth((s) => s.auth)!;
  const [g, setG] = useState<(GroupSummary & { members: Member[] }) | null>(null);
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [reply, setReply] = useState<Message | null>(null);
  const [edit, setEdit] = useState(false);
  const load = useCallback(async () => {
    try {
      const [d, m] = await Promise.all([api<GroupSummary & { members: Member[] }>(`/groups/${id}?tz=${new Date().getTimezoneOffset()}`), api<Message[]>(`/groups/${id}/messages`)]);
      setG(d);
      setMsgs(m);
    } catch (e) {
      toast(errText(e));
    }
  }, [id]);
  useEffect(() => {
    void load();
    const i = setInterval(() => void load(), 30_000);
    return () => clearInterval(i);
  }, [load]);
  if (!g) return <div className="group-detail" />;
  const isLeader = g.leaderId === auth.userId;
  const send = async () => {
    if (!text.trim()) return;
    try {
      await api(`/groups/${id}/messages`, { body: { text, replyTo: reply?.id ?? null } });
      setText('');
      setReply(null);
      await load();
    } catch (e) {
      toast(errText(e));
    }
  };
  const byId = new Map(msgs.map((m) => [m.id, m]));
  const members = [...g.members].sort((a, b) => b.todaySeconds - a.todaySeconds);
  return (
    <div className="group-detail">
      <div className="group-col">
        <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <b style={{ flex: 1 }}>{g.name}</b>
            {isLeader && <button className="btn" onClick={() => setEdit(true)}>{t('edit')}</button>}
            <button className="icon-btn" title={t('leave_group')} aria-label={t('leave_group')} onClick={async () => {
              if (await confirm({ title: t('leave_group'), message: t('leave_group_confirm'), buttons: [{ label: t('leave_group'), value: 'l', danger: true }] })) {
                await api(`/groups/${id}/leave`, { body: {} }).catch((e) => toast(errText(e)));
                await onLeft();
              }
            }}><LogOut size={16} /></button>
          </div>
          {g.description && <div className="small muted" style={{ marginTop: 4 }}>{g.description}</div>}
          <div className="small muted" style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
            {t('group_code')}: <b>{g.code}</b>
            <button onClick={() => { void navigator.clipboard?.writeText(g.code); toast(t('copied')); }} aria-label="copy"><Copy size={12} /></button>
            {g.private && <span>· {t('group_private')}</span>}
          </div>
        </div>
        <div className="scroll">
          <div className="nav-section"><span>{t('members')} ({members.length})</span></div>
          {members.map((m) => (
            <div key={m.id} className="member">
              <Avatar src={m.avatar} />
              <div className="info">
                <div>{m.name} {m.leader && <span className="small" style={{ color: 'var(--accent)' }}>· {t('leader')}</span>}</div>
                <div className="small muted">{m.focusing ? <span style={{ color: 'var(--accent)' }}>{t('focusing_now')}</span> : `${t('today')}: ${formatDuration(m.todaySeconds)} · ${t('this_week')}: ${formatDuration(m.weekSeconds)}`}</div>
              </div>
              {isLeader && !m.leader && (
                <button className="icon-btn" aria-label={t('remove_member')} onClick={async () => {
                  if (await confirm({ title: t('remove_member'), message: t('remove_member_confirm', m.name), buttons: [{ label: t('remove'), value: 'r', danger: true }] })) {
                    await api(`/groups/${id}/members/${m.id}`, { method: 'DELETE' }).catch((e) => toast(errText(e)));
                    await load();
                  }
                }}><UserMinus size={15} /></button>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="group-col">
        <div className="scroll" style={{ background: 'var(--bg)' }}>
          {!msgs.length && <div className="empty">{t('no_messages')}</div>}
          {msgs.map((m) => (
            <div key={m.id} className="msg">
              <Avatar src={m.avatar} size={28} />
              <div style={{ minWidth: 0 }}>
                <div className="small muted">{m.name} · {relativeTime(m.createdAt)} <button onClick={() => setReply(m)} aria-label="reply"><Reply size={11} /></button></div>
                <div className="bubble">
                  {m.replyTo && byId.get(m.replyTo) && <div className="quote">{byId.get(m.replyTo)!.name}: {byId.get(m.replyTo)!.text.slice(0, 80)}</div>}
                  {m.text}
                </div>
              </div>
            </div>
          ))}
        </div>
        {reply && <div className="small muted" style={{ padding: '6px 10px', display: 'flex' }}><span style={{ flex: 1 }}>{t('reply_to', reply.name)}</span><button onClick={() => setReply(null)}><X size={12} /></button></div>}
        <div className="composer">
          <input className="input" placeholder={t('write_message')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && send()} />
          <button className="btn primary" onClick={send} aria-label="send"><Send size={15} /></button>
        </div>
      </div>
      {edit && <EditGroup g={g} onClose={() => setEdit(false)} onDone={() => { setEdit(false); void load(); }} />}
    </div>
  );
}

function GroupForm({ title, init, onClose, submit }: { title: string; init?: GroupSummary; onClose: () => void; submit: (v: { name: string; description: string; private: boolean }) => Promise<void> }) {
  const [name, setName] = useState(init?.name ?? '');
  const [desc, setDesc] = useState(init?.description ?? '');
  const [priv, setPriv] = useState(init?.private ?? false);
  const [err, setErr] = useState('');
  return (
    <Modal title={title} onClose={onClose} actions={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" disabled={!name.trim()} onClick={() => submit({ name, description: desc, private: priv }).catch((e) => setErr(errText(e)))}>{t('save')}</button></>}>
      <div className="modal-body">
        <label className="field"><span>{t('group_name')}</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field"><span>{t('group_desc')}</span><textarea className="input" value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
        <label className="set-row" style={{ border: 0 }}><span className="k">{t('group_private')}</span><input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} /></label>
        <div className="error">{err}</div>
      </div>
    </Modal>
  );
}

function CreateGroup({ onClose, onDone }: { onClose: () => void; onDone: (g: GroupSummary) => void }) {
  return <GroupForm title={t('create_group')} onClose={onClose} submit={async (v) => onDone(await api<GroupSummary>('/groups', { body: v }))} />;
}

function EditGroup({ g, onClose, onDone }: { g: GroupSummary; onClose: () => void; onDone: () => void }) {
  return <GroupForm title={g.name} init={g} onClose={onClose} submit={async (v) => { await api(`/groups/${g.id}`, { method: 'PATCH', body: v }); onDone(); }} />;
}

function JoinGroup({ onClose, onDone }: { onClose: () => void; onDone: (g: GroupSummary) => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const join = async () => {
    try {
      onDone(await api<GroupSummary>('/groups/join', { body: { code: code.trim() } }));
    } catch (e) {
      setErr(errText(e));
    }
  };
  return (
    <Modal title={t('join_group')} onClose={onClose} actions={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" disabled={!code.trim()} onClick={join}>{t('join')}</button></>}>
      <div className="modal-body">
        <input className="input" autoFocus placeholder={t('group_code')} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && join()} />
        <div className="error">{err}</div>
      </div>
    </Modal>
  );
}

function DiscoverGroups({ onClose, onDone }: { onClose: () => void; onDone: (g: GroupSummary) => void }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState<GroupSummary[]>([]);
  useEffect(() => {
    const h = setTimeout(() => void api<GroupSummary[]>(`/groups/discover?q=${encodeURIComponent(q)}`).then(setList, () => setList([])), 250);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <Modal title={t('discover_groups')} onClose={onClose}>
      <div className="modal-body">
        <input className="input" autoFocus placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {list.map((g) => (
          <div key={g.id} className="member">
            <div className="info"><div>{g.name}</div><div className="small muted">{t('group_members', g.membersCount)} · {t('group_total', formatDuration(g.totalSeconds))}</div></div>
            <button className="btn" onClick={() => api<GroupSummary>('/groups/join', { body: { code: g.code } }).then(onDone, (e) => toast(errText(e)))}>{t('join')}</button>
          </div>
        ))}
      </div>
    </Modal>
  );
}
