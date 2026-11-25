import { Fragment, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { addDays, dayKey, formatDuration, parseDay, today as todayKey, startOfMonth } from '@/core/dates';
import * as R from '@/core/reports';
import type { Pomodoro } from '@/core/types';
import { useData, useSettings, updateSettings } from '@/data/store';
import { addPomodoro, deletePomodoro, updatePomodoro } from '@/data/actions';
import { closeModal } from '@/app/ui';
import { monthNames, t, weekdayShort } from '@/i18n';
import { Modal, Segmented, confirm, formatDay } from './common';
import { projectName } from './dialogs';

const periodOptions = () => [
  { value: 'day' as const, label: t('daily') },
  { value: 'week' as const, label: t('weekly') },
  { value: 'month' as const, label: t('monthly') },
  { value: 'year' as const, label: t('yearly') },
];

function rangeLabel(p: R.Period, anchor: string) {
  const r = R.rangeFor(p, anchor);
  if (p === 'day') return formatDay(anchor);
  if (p === 'week') return `${formatDay(r.from)} – ${formatDay(r.to)}`;
  const d = parseDay(anchor);
  return p === 'month' ? `${monthNames()[d.getMonth()]} ${d.getFullYear()}` : String(d.getFullYear());
}

function PeriodNav({ period, anchor, setAnchor }: { period: R.Period; anchor: string; setAnchor: (a: string) => void }) {
  return (
    <div className="period-nav">
      <button className="icon-btn" onClick={() => setAnchor(R.shiftAnchor(period, anchor, -1))} aria-label="prev"><ChevronLeft size={16} /></button>
      <span>{rangeLabel(period, anchor)}</span>
      <button className="icon-btn" onClick={() => setAnchor(R.shiftAnchor(period, anchor, 1))} aria-label="next"><ChevronRight size={16} /></button>
    </div>
  );
}

function usePeriod(initial: R.Period = 'week') {
  const [period, setPeriod] = useState<R.Period>(initial);
  const [anchor, setAnchor] = useState(todayKey());
  return { period, anchor, setPeriod: (p: R.Period) => { setPeriod(p); setAnchor(todayKey()); }, setAnchor };
}

export function ReportScreen({ embedded }: { embedded?: boolean }) {
  const pomosMap = useData((s) => s.pomodoros);
  const tasksMap = useData((s) => s.tasks);
  const pomos = useMemo(() => Object.values(pomosMap), [pomosMap]);
  const tasks = useMemo(() => Object.values(tasksMap), [tasksMap]);
  const today = todayKey();
  const sum = R.summary(pomos, tasks, today);
  const cards: [string, string | number, string][] = [
    [t('rpt_time_total'), formatDuration(sum.timeTotal), 'var(--accent)'],
    [t('rpt_time_week'), formatDuration(sum.timeWeek), 'var(--accent)'],
    [t('rpt_time_today'), formatDuration(sum.timeToday), 'var(--accent)'],
    [t('rpt_tsk_total'), sum.tasksTotal, '#3d9df3'],
    [t('rpt_tsk_week'), sum.tasksWeek, '#3d9df3'],
    [t('rpt_tsk_today'), sum.tasksToday, '#3d9df3'],
  ];
  const content = (
    <div className="screen-body">
      <div className="cards">
        {cards.map(([k, v, c]) => (
          <div className="card" key={k} style={{ ['--c' as string]: c }}>
            <div className="k">{k}</div>
            <div className="v">{v}</div>
          </div>
        ))}
      </div>
      <div className="small muted" style={{ margin: '-6px 0 12px' }}>
        {t('rpt_pomo_total')}: {sum.pomoTotal} · {t('rpt_pomo_week')}: {sum.pomoWeek} · {t('rpt_pomo_today')}: {sum.pomoToday}
      </div>
      <div className="report-grid">
        <Records pomos={pomos} />
        <FocusBreakdown pomos={pomos} />
        <ProjectDistribution pomos={pomos} />
        <Goal pomos={pomos} />
        <BarPanel kind="focus" pomos={pomos} />
        <BarPanel kind="task" pomos={pomos} />
      </div>
    </div>
  );
  if (embedded) return content;
  return (
    <div className="screen" role="dialog" aria-label={t('report')}>
      <div className="screen-head">
        {t('report')}
        <button className="icon-btn close" onClick={closeModal} aria-label="close"><X size={20} /></button>
      </div>
      {content}
    </div>
  );
}

// ---------- Pomodoro records (days × hours) ----------

function Records({ pomos }: { pomos: Pomodoro[] }) {
  const today = todayKey();
  const [end, setEnd] = useState(today);
  const [edit, setEdit] = useState<Pomodoro | 'new' | null>(null);
  const tasksMap = useData((s) => s.tasks);
  const days = Array.from({ length: 14 }, (_, i) => addDays(end, -i));
  const tl = R.timeline(pomos, days);
  const ROW = 22;
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{t('rpt_records')}</h3>
        <div className="period-nav">
          <button className="icon-btn" onClick={() => setEdit('new')} title={t('new_record')} aria-label={t('new_record')}><Plus size={16} /></button>
          <button className="icon-btn" onClick={() => setEnd(addDays(end, -14))} aria-label="prev"><ChevronLeft size={16} /></button>
          <button className="icon-btn" onClick={() => setEnd(addDays(end, 14) > today ? today : addDays(end, 14))} aria-label="next"><ChevronRight size={16} /></button>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '58px 1fr', fontSize: 11 }}>
        <div />
        <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-3)', paddingBottom: 4 }}>
          {[0, 4, 8, 12, 16, 20, 24].map((h) => <span key={h}>{h}:00</span>)}
        </div>
        {days.map((d) => (
          <Fragment key={d}>
            <div className="muted" style={{ height: ROW, lineHeight: ROW + 'px' }}>{formatDay(d)}</div>
            <div style={{ position: 'relative', height: ROW, borderTop: '1px solid var(--border)', background: 'repeating-linear-gradient(90deg, transparent 0, transparent calc(100%/6 - 1px), var(--border) calc(100%/6 - 1px), var(--border) calc(100%/6))' }}>
              {tl.get(d)!.map((seg) => {
                const p = pomos.find((x) => x.id === seg.id)!;
                return (
                  <button
                    key={seg.id}
                    title={`${p.taskId ? tasksMap[p.taskId]?.name ?? '' : t('record_no_task')} · ${formatDuration(p.duration)}`}
                    onClick={() => setEdit(p)}
                    style={{ position: 'absolute', top: 4, bottom: 4, left: `${(seg.from / 24) * 100}%`, width: `${Math.max(0.6, ((seg.to - seg.from) / 24) * 100)}%`, background: p.manual ? 'var(--pri-medium)' : 'var(--accent)', borderRadius: 3 }}
                  />
                );
              })}
            </div>
          </Fragment>
        ))}
      </div>
      {edit && <RecordDialog record={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function toLocalInput(ms: number) {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function RecordDialog({ record, onClose }: { record: Pomodoro | null; onClose: () => void }) {
  const st = useSettings();
  const tasksMap = useData((s) => s.tasks);
  const [taskId, setTaskId] = useState(record?.taskId ?? '');
  const [start, setStart] = useState(toLocalInput(record?.start ?? Date.now() - st.pomodoroLength * 60000));
  const [minutes, setMinutes] = useState(record ? Math.round(record.duration / 60) : st.pomodoroLength);
  const [kind, setKind] = useState<Pomodoro['kind']>(record?.kind ?? 'countdown');
  const tasks = Object.values(tasksMap).filter((x) => !x.deleted).sort((a, b) => Number(a.completed) - Number(b.completed) || b.createdAt - a.createdAt);
  const save = async () => {
    const s = new Date(start).getTime();
    if (!Number.isFinite(s) || minutes <= 0) return;
    const data = { taskId: taskId || null, start: s, end: s + minutes * 60000, duration: minutes * 60 };
    if (record) await updatePomodoro(record.id, { ...data, kind, manual: true });
    else await addPomodoro({ ...data, subtaskId: null, manual: true, kind });
    onClose();
  };
  return (
    <Modal
      title={record ? t('edit_record') : t('new_record')}
      onClose={onClose}
      actions={
        <>
          {record && (
            <button className="btn danger" style={{ marginRight: 'auto' }} onClick={async () => {
              if (await confirm({ title: t('delete_record_title'), message: t('delete_record_prompt'), buttons: [{ label: t('delete'), value: 'd', danger: true }] })) {
                await deletePomodoro(record.id);
                onClose();
              }
            }}>{t('delete')}</button>
          )}
          <button className="btn" onClick={onClose}>{t('cancel')}</button>
          <button className="btn primary" onClick={save}>{t('save')}</button>
        </>
      }
    >
      <div className="modal-body">
        <label className="field">
          <span>{t('record_task')}</span>
          <select className="select" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">{t('record_no_task')}</option>
            {tasks.map((x) => <option key={x.id} value={x.id}>{x.completed ? '✓ ' : ''}{x.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{t('record_start')}</span>
          <input className="input" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('record_length')}</span>
          <input className="input" type="number" min={1} max={720} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
        </label>
        <label className="field">
          <span>{t('record_kind')}</span>
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Pomodoro['kind'])}>
            <option value="countdown">{t('record_kind_pomo')}</option>
            <option value="stopwatch">{t('record_kind_focus')}</option>
          </select>
        </label>
      </div>
    </Modal>
  );
}

// ---------- donut ----------

function Donut({ slices, size = 150 }: { slices: R.Slice[]; size?: number }) {
  const total = slices.reduce((a, s) => a + s.seconds, 0);
  const r = 52;
  const c = 2 * Math.PI * r;
  let off = 0;
  return (
    <svg width={size} height={size} viewBox="0 0 140 140" role="img" aria-label="chart">
      <circle cx={70} cy={70} r={r} fill="none" stroke="var(--hover)" strokeWidth={18} />
      {total > 0 &&
        slices.map((s) => {
          const len = (s.seconds / total) * c;
          const el = <circle key={s.key} cx={70} cy={70} r={r} fill="none" stroke={s.color} strokeWidth={18} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
          off += len;
          return el;
        })}
      <text x={70} y={74} textAnchor="middle" fontSize={13} fill="var(--text)">{formatDuration(total)}</text>
    </svg>
  );
}

const topN = (slices: R.Slice[], n = 6): R.Slice[] => {
  if (slices.length <= n) return slices;
  const rest = slices.slice(n - 1).reduce((a, s) => a + s.seconds, 0);
  return [...slices.slice(0, n - 1), { key: 'others', label: t('others'), color: '#c8c8d0', seconds: rest }];
};

const TASK_COLORS = ['#f05b4b', '#f6893a', '#f4c430', '#7cc36b', '#2fb4a5', '#3d9df3', '#8e62e0', '#e663a8'];

function FocusBreakdown({ pomos }: { pomos: Pomodoro[] }) {
  const p = usePeriod('day');
  const [by, setBy] = useState<R.Breakdown>('task');
  const tasks = Object.values(useData((s) => s.tasks));
  const projects = Object.values(useData((s) => s.projects)).map((x) => ({ ...x, name: projectName(x) }));
  const tags = Object.values(useData((s) => s.tags));
  let slices = R.focusBreakdown(by, R.rangeFor(p.period, p.anchor), pomos, tasks, projects, tags, { noTask: t('record_no_task'), noProject: t('no_project'), noTag: t('no_tag') });
  if (by === 'task') slices = slices.map((s, i) => ({ ...s, color: s.key === 'none' ? '#bbb' : TASK_COLORS[i % TASK_COLORS.length] }));
  const shown = topN(slices);
  const total = slices.reduce((a, s) => a + s.seconds, 0);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{t('focus_time')}</h3>
        <Segmented value={by} options={[{ value: 'task', label: t('show_tasks') }, { value: 'project', label: t('show_projects') }, { value: 'tag', label: t('show_tags') }]} onChange={setBy} />
      </div>
      <div className="panel-head">
        <Segmented value={p.period} options={periodOptions()} onChange={p.setPeriod} />
        <PeriodNav {...p} />
      </div>
      <div className="small muted" style={{ marginBottom: 8 }}>{t('total_focus', formatDuration(total))}</div>
      {total === 0 ? (
        <div className="empty" style={{ padding: 20 }}>{t('no_data')}</div>
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
          <Donut slices={shown} />
          <div className="legend" style={{ flex: 1, minWidth: 0 }}>
            {shown.map((s) => (
              <div key={s.key}>
                <span className="proj-dot" style={{ background: s.color, width: 9, height: 9 }} />
                <span className="n">{s.label}</span>
                <span className="muted">{formatDuration(s.seconds)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProjectDistribution({ pomos }: { pomos: Pomodoro[] }) {
  const p = usePeriod('week');
  const tasks = Object.values(useData((s) => s.tasks));
  const projects = Object.values(useData((s) => s.projects)).map((x) => ({ ...x, name: projectName(x) }));
  const slices = R.focusBreakdown('project', R.rangeFor(p.period, p.anchor), pomos, tasks, projects, [], { noTask: '', noProject: t('no_project'), noTag: '' });
  const max = Math.max(1, ...slices.map((s) => s.seconds));
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{t('rpt_project_dist')}</h3>
      </div>
      <div className="panel-head">
        <Segmented value={p.period} options={periodOptions()} onChange={p.setPeriod} />
        <PeriodNav {...p} />
      </div>
      {!slices.length && <div className="empty" style={{ padding: 20 }}>{t('no_data')}</div>}
      <div className="bar-list">
        {slices.map((s) => (
          <div className="row" key={s.key}>
            <span style={{ width: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.label}</span>
            <div className="bar"><i style={{ width: `${(s.seconds / max) * 100}%`, background: s.color }} /></div>
            <span className="muted" style={{ width: 60, textAlign: 'right' }}>{formatDuration(s.seconds)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Goal({ pomos }: { pomos: Pomodoro[] }) {
  const st = useSettings();
  const [month, setMonth] = useState(startOfMonth(todayKey()));
  const daily = useMemo(() => R.dailyFocus(pomos), [pomos]);
  const range = R.rangeFor('month', month);
  const g = R.goalStats(range, daily, st.dailyGoalHours);
  const lead = (parseDay(month).getDay() + 6) % 7;
  const days: (string | null)[] = [...Array(lead).fill(null)];
  for (let k = range.from; k <= range.to; k = addDays(k, 1)) days.push(k);
  const wds = weekdayShort();
  const goalSec = st.dailyGoalHours * 3600;
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{t('goal')}</h3>
        <select className="select" style={{ width: 110, height: 30 }} value={st.dailyGoalHours} onChange={(e) => void updateSettings({ dailyGoalHours: Number(e.target.value) })} aria-label={t('goal_hours')}>
          {[0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12].map((h) => <option key={h} value={h}>{t('goal_target', h)}</option>)}
        </select>
      </div>
      <div className="small muted" style={{ marginBottom: 8 }}>{t('goal_desc', g.focusDays, g.goalDays, g.rate)}</div>
      <div className="panel-head" style={{ justifyContent: 'center' }}>
        <PeriodNav period="month" anchor={month} setAnchor={setMonth} />
      </div>
      <div className="goal-cal">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="muted">{wds[d]}</div>)}
        {days.map((d, i) => {
          if (!d) return <div key={'x' + i} />;
          const s = daily.get(d) ?? 0;
          return <div key={d} className={'d' + (s >= goalSec ? ' hit' : s > 0 ? ' part' : '')} title={formatDuration(s)}>{Number(d.slice(8))}</div>;
        })}
      </div>
    </div>
  );
}

function BarPanel({ kind, pomos }: { kind: 'focus' | 'task'; pomos: Pomodoro[] }) {
  const p = usePeriod('week');
  const tasks = Object.values(useData((s) => s.tasks));
  const bs = kind === 'focus' ? R.focusChart(p.period, p.anchor, pomos) : R.taskChart(p.period, p.anchor, tasks);
  const max = Math.max(...bs.map((b) => b.value), kind === 'focus' ? 3600 : 1);
  const nonZero = bs.filter((b) => b.value > 0);
  const top = Math.max(0, ...bs.map((b) => b.value));
  const avg = nonZero.length ? nonZero.reduce((a, b) => a + b.value, 0) / nonZero.length : 0;
  const fmt = (v: number) => (kind === 'focus' ? formatDuration(v) : String(Math.round(v * 10) / 10));
  const W = 100 / bs.length;
  const today = todayKey();
  const labelFor = (b: R.Bucket) => (p.period === 'year' ? monthNames()[Number(b.from.slice(5, 7)) - 1] : p.period === 'month' ? b.label : weekdayShort()[parseDay(b.from).getDay()]);
  return (
    <div className="panel">
      <div className="panel-head">
        <h3>{kind === 'focus' ? t('rpt_focus_chart') : t('rpt_task_chart')}</h3>
      </div>
      <div className="panel-head">
        <Segmented value={p.period} options={periodOptions()} onChange={p.setPeriod} />
        <PeriodNav {...p} />
      </div>
      <div className="small muted" style={{ marginBottom: 6 }}>
        {kind === 'focus' ? t('rpt_focus_summary', fmt(top), fmt(avg)) : t('rpt_task_summary', fmt(top), fmt(avg))}
      </div>
      <svg viewBox="0 0 100 60" preserveAspectRatio="none" style={{ width: '100%', height: 170 }} role="img" aria-label="bar chart">
        {[0.25, 0.5, 0.75].map((y) => <line key={y} x1={0} x2={100} y1={50 * y} y2={50 * y} stroke="var(--border)" strokeWidth={0.2} />)}
        {bs.map((b, i) => {
          const h = (b.value / max) * 48;
          return (
            <rect key={b.from} x={i * W + W * 0.2} width={W * 0.6} y={50 - h} height={Math.max(h, b.value ? 0.6 : 0)} rx={0.6} fill={b.from <= today && b.to >= today ? 'var(--accent)' : kind === 'focus' ? 'color-mix(in srgb, var(--accent) 55%, transparent)' : 'color-mix(in srgb, #3d9df3 60%, transparent)'}>
              <title>{`${b.from}: ${fmt(b.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <div style={{ display: 'flex', fontSize: 10, color: 'var(--text-3)' }}>
        {bs.map((b, i) => (
          <span key={b.from} style={{ width: `${W}%`, textAlign: 'center', visibility: bs.length > 12 && i % 3 !== 0 ? 'hidden' : 'visible' }}>{labelFor(b)}</span>
        ))}
      </div>
    </div>
  );
}

export { dayKey };
