import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, Check, ChevronLeft, ChevronRight, Flag, FolderOpen, Minus, Play, Plus, Repeat, Timer, Trash2, X, PanelRightClose, Sun, Tag as TagIcon } from 'lucide-react';
import { listTitle } from './Sidebar';
import type { Priority, RepeatRule, RepeatUnit, Task } from '@/core/types';
import { dayKey, formatDuration, today as todayKey } from '@/core/dates';
import { describeRepeat, nextOccurrence } from '@/core/repeat';
import { useData, useSettings } from '@/data/store';
import { createSubtask, deleteSubtask, setToday, uncompleteTask, updateSubtask, updateTask } from '@/data/actions';
import { completeTaskFx } from '@/app/effects';
import { selectTask } from '@/app/ui';
import { startFocus } from '@/timer/timerStore';
import { useUI } from '@/app/ui';
import { t, weekdayShort, weekdayMid } from '@/i18n';
import { Calendar, MenuItem, Popover, confirm, formatDateTime, formatDay, usePopover } from './common';
import { projectName } from './dialogs';
import { PRIORITY_COLORS, askDeleteTask } from './TaskMenu';

export function TaskDetail({ taskId }: { taskId: string }) {
  const task = useData((s) => s.tasks[taskId]);
  if (!task || task.deleted) return null;
  return <DetailInner key={task.id} task={task} />;
}

function DetailInner({ task }: { task: Task }) {
  const st = useSettings();
  const project = useData((s) => s.projects[task.projectId]);
  const projectsMap = useData((s) => s.projects);
  const tagsMap = useData((s) => s.tags);
  const subsMap = useData((s) => s.subtasks);
  const pomosMap = useData((s) => s.pomodoros);
  const [name, setName] = useState(task.name);
  const [note, setNote] = useState(task.note);
  const [newSub, setNewSub] = useState('');
  const pri = usePopover();
  const due = usePopover();
  const proj = usePopover();
  const rem = usePopover();
  const rep = usePopover();
  const tagPop = usePopover();
  const lenPop = usePopover();

  useEffect(() => setName(task.name), [task.name]);
  useEffect(() => setNote(task.note), [task.note]);
  // Save the note while typing, not only on blur, so closing or reloading never loses it.
  useEffect(() => {
    if (note === task.note) return;
    const id = setTimeout(() => void set({ note }), 150);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, task.note]);
  // Auto-grow the title so long names wrap instead of being cut off.
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [name]);
  // Phones: swipe right from the left edge to go back.
  const edge = useRef<{ x: number; y: number } | null>(null);
  const swipeBack = {
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      edge.current = p.clientX < 28 ? { x: p.clientX, y: p.clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = edge.current;
      const p = e.changedTouches[0];
      if (s && p.clientX - s.x > 80 && Math.abs(p.clientY - s.y) < 60) close();
      edge.current = null;
    },
  };

  const subs = Object.values(subsMap).filter((x) => !x.deleted && x.taskId === task.id).sort((a, b) => a.order - b.order);
  const pomos = Object.values(pomosMap).filter((p) => !p.deleted && p.taskId === task.id);
  const actual = pomos.filter((p) => p.kind === 'countdown').length;
  const spentSec = pomos.reduce((a, p) => a + p.duration, 0);
  const len = task.pomodoroLength ?? st.pomodoroLength;
  const tags = task.tagIds.map((id) => tagsMap[id]).filter((x) => x && !x.deleted);
  const today = todayKey();
  const set = (c: Partial<Task>) => void updateTask(task.id, c);
  const close = () => selectTask(null);

  const saveName = () => {
    const v = name.trim();
    if (v && v !== task.name) set({ name: v });
    else setName(task.name);
  };

  return (
    <aside className="detail" aria-label="task detail" {...swipeBack}>
      <div className="detail-nav">
        <button className="back-btn" onClick={close} aria-label={t('back')}>
          <ChevronLeft size={22} />
          <span>{listTitle(useUI.getState().list)}</span>
        </button>
        <button className="icon-btn" onClick={() => void askDeleteTask(task)} aria-label={t('delete_task')}>
          <Trash2 size={19} />
        </button>
      </div>
      <div className="detail-head">
        <button className={`check p${task.priority}` + (task.completed ? ' on' : '')} style={{ marginTop: 3 }} onClick={() => void (task.completed ? uncompleteTask(task.id) : completeTaskFx(task.id))} aria-label={t('mark_complete')}>
          {task.completed && <Check size={12} strokeWidth={3} />}
        </button>
        {!task.completed && (
          <button className="play" style={{ marginTop: 1 }} onClick={() => { void startFocus(task.id); useUI.setState({ timerOpen: true }); }} aria-label={t('start_timer')}>
            <Play size={12} fill="currentColor" />
          </button>
        )}
        <textarea ref={titleRef} className="title" rows={1} value={name} enterKeyHint="done" onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur(); } }} />
        <button className="icon-btn" style={{ width: 28, height: 28 }} onClick={pri.open} aria-label={t('priority')} title={t('priority')}>
          <Flag size={16} color={PRIORITY_COLORS[task.priority]} fill={task.priority ? PRIORITY_COLORS[task.priority] : 'none'} />
        </button>
      </div>
      <div style={{ padding: '0 14px 8px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {tags.map((tg) => (
          <span key={tg.id} className="tag-pill" style={{ background: `color-mix(in srgb, ${tg.color} 15%, transparent)`, color: tg.color }}>
            {tg.name}
            <button onClick={() => set({ tagIds: task.tagIds.filter((x) => x !== tg.id) })} aria-label="remove tag"><X size={10} /></button>
          </span>
        ))}
        <button className="tag-pill" style={{ border: '1px solid var(--border)', color: 'var(--text-3)' }} onClick={tagPop.open}>
          <Plus size={10} /> {t('tags')}
        </button>
      </div>
      <div className="detail-scroll">
        <div className="detail-row" style={{ cursor: 'default' }}>
          <Timer size={17} />
          <span className="k">
            {t('pomodoro')}
            <small className="muted">{t('est_line', formatDuration(task.estimatedPomodoros * len * 60), formatDuration(spentSec))}</small>
          </span>
          <span className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="pomo-count" title={t('estimated_pomodoros')}>
              <i className="tomato" /> {actual}
              <span className="muted">/ {task.estimatedPomodoros}</span>
            </span>
            <span className="stepper">
              <button onClick={() => set({ estimatedPomodoros: Math.max(0, task.estimatedPomodoros - 1) })} aria-label="-1" disabled={!task.estimatedPomodoros}><Minus size={13} /></button>
              <button onClick={() => set({ estimatedPomodoros: task.estimatedPomodoros + 1 })} aria-label="+1"><Plus size={13} /></button>
            </span>
          </span>
        </div>
        <div className="detail-row" onClick={due.open}>
          <CalendarDays size={17} />
          <span className="k">{t('due_date')}</span>
          <span className={'v' + (task.dueDate ? (task.dueDate < today && !task.completed ? ' hl' : '') : ' muted')}>{formatDay(task.dueDate)}</span>
        </div>
        <div className="detail-row" onClick={() => void setToday(task.id, !task.isToday)}>
          <Sun size={17} />
          <span className="k">{task.isToday ? t('remove_from_today') : t('add_to_today')}</span>
          {task.isToday && <Check size={15} color="var(--accent)" />}
        </div>
        <div className="detail-row" onClick={proj.open}>
          <FolderOpen size={17} />
          <span className="k">{t('project')}</span>
          <span className="v">{projectName(project)}</span>
        </div>
        <div className="detail-row" onClick={rem.open}>
          <Bell size={17} />
          <span className="k">{t('reminder')}</span>
          <span className={'v' + (task.reminderAt ? (task.reminderAt < Date.now() ? ' hl' : '') : ' muted')}>{task.reminderAt ? formatDateTime(task.reminderAt) : t('none')}</span>
        </div>
        <div className="detail-row" onClick={rep.open}>
          <Repeat size={17} />
          <span className="k">{t('repeat')}</span>
          <span className={'v' + (task.repeat ? '' : ' muted')} style={{ maxWidth: 170 }}>
            {task.repeat ? describeRepeat(task.repeat, (k, ...a) => repeatText(k, ...a), weekdayMid()) : t('none')}
            {task.repeat && <div className="small muted">{t('next_occurrence', formatDay(nextOccurrence(task.repeat, task.dueDate ?? today)))}</div>}
          </span>
        </div>

        <div style={{ marginTop: 6 }}>
          {subs.map((sb) => (
            <SubtaskRow key={sb.id} id={sb.id} taskId={task.id} />
          ))}
          <div className="subtask">
            <Plus size={16} color="var(--text-3)" />
            <input
              placeholder={t('add_subtask')}
              value={newSub}
              onChange={(e) => setNewSub(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newSub.trim() && !e.nativeEvent.isComposing) {
                  void createSubtask(task.id, newSub);
                  setNewSub('');
                }
              }}
            />
          </div>
        </div>
        <textarea className="note" placeholder={t('add_note')} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== task.note && set({ note })} />
      </div>
      <div className="detail-foot">
        <button className="icon-btn" onClick={close} aria-label="close" title="close">
          <PanelRightClose size={17} />
        </button>
        <span className="grow">{task.completed && task.completedAt ? t('completed_on', formatDay(dayKey(task.completedAt))) : t('created_on', formatDay(dayKey(task.createdAt)))}</span>
        <button className="icon-btn" onClick={lenPop.open} title={t('task_pomo_length')} aria-label={t('task_pomo_length')}>
          <Timer size={17} color={task.pomodoroLength ? 'var(--accent)' : undefined} />
        </button>
        <button className="icon-btn" onClick={() => void askDeleteTask(task)} aria-label={t('delete_task')} title={t('delete_task')}>
          <Trash2 size={17} />
        </button>
      </div>

      {pri.anchor && (
        <Popover anchor={pri.anchor} onClose={pri.close} align="right">
          {([3, 2, 1, 0] as Priority[]).map((p) => (
            <MenuItem key={p} icon={<Flag size={16} color={PRIORITY_COLORS[p]} fill={p ? PRIORITY_COLORS[p] : 'none'} />} label={t((['priority_none', 'priority_low', 'priority_medium', 'priority_high'] as const)[p])} checked={task.priority === p} onClick={() => { pri.close(); set({ priority: p }); }} />
          ))}
        </Popover>
      )}
      {due.anchor && (
        <Popover anchor={due.anchor} onClose={due.close} align="right">
          <Calendar value={task.dueDate} onPick={(d) => { due.close(); set({ dueDate: d }); }} onClear={() => { due.close(); set({ dueDate: null }); }} />
        </Popover>
      )}
      {proj.anchor && (
        <Popover anchor={proj.anchor} onClose={proj.close} align="right">
          {Object.values(projectsMap).filter((p) => !p.deleted && !p.hidden).sort((a, b) => a.order - b.order).map((p) => (
            <MenuItem key={p.id} icon={<span className="proj-dot" style={{ background: p.color }} />} label={projectName(p)} checked={p.id === task.projectId} onClick={() => { proj.close(); set({ projectId: p.id }); }} />
          ))}
        </Popover>
      )}
      {tagPop.anchor && (
        <Popover anchor={tagPop.anchor} onClose={tagPop.close}>
          {Object.values(tagsMap).filter((x) => !x.deleted).map((tg) => {
            const on = task.tagIds.includes(tg.id);
            return <MenuItem key={tg.id} icon={<TagIcon size={15} color={tg.color} />} label={tg.name} checked={on} onClick={() => set({ tagIds: on ? task.tagIds.filter((x) => x !== tg.id) : [...task.tagIds, tg.id] })} />;
          })}
          {!Object.values(tagsMap).some((x) => !x.deleted) && <div className="muted small" style={{ padding: 10 }}>{t('new_tag')}: ＋ ({t('tags')})</div>}
        </Popover>
      )}
      {rem.anchor && (
        <Popover anchor={rem.anchor} onClose={rem.close} align="right">
          <ReminderPicker value={task.reminderAt} defaultDay={task.dueDate ?? today} onChange={(v) => { rem.close(); set({ reminderAt: v }); }} />
        </Popover>
      )}
      {rep.anchor && (
        <Popover anchor={rep.anchor} onClose={rep.close} align="right">
          <RepeatEditor value={task.repeat} dueDate={task.dueDate} onChange={(r) => { rep.close(); set(r && !task.dueDate ? { repeat: r, dueDate: today } : { repeat: r }); }} />
        </Popover>
      )}
      {lenPop.anchor && (
        <Popover anchor={lenPop.anchor} onClose={lenPop.close} align="right">
          <div className="small muted" style={{ padding: '6px 10px' }}>{t('task_pomo_length')}</div>
          <MenuItem label={t('use_default', st.pomodoroLength)} checked={task.pomodoroLength === null} onClick={() => { lenPop.close(); set({ pomodoroLength: null }); }} />
          {[5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 90, 120].map((m) => (
            <MenuItem key={m} label={t('n_minutes', m)} checked={task.pomodoroLength === m} onClick={() => { lenPop.close(); set({ pomodoroLength: m }); }} />
          ))}
        </Popover>
      )}
    </aside>
  );
}

function repeatText(k: string, ...a: (string | number)[]): string {
  const map: Record<string, string> = {
    tsk_every_day: t('every_day'),
    tsk_every_week: t('every_week_on', ...a),
    tsk_every_weeks: t('every_n_weeks_on', ...a),
    tsk_every_month: t('every_month'),
    tsk_every_year: t('every_year'),
    tsk_every: t('every'),
    tsk_days: t('unit_day'),
    tsk_months: t('unit_month'),
    tsk_years: t('unit_year'),
  };
  return map[k] ?? k;
}

function SubtaskRow({ id, taskId }: { id: string; taskId: string }) {
  const sb = useData((s) => s.subtasks[id]);
  const timer = useUIRunning(taskId, id);
  const focusSec = useData((s) => Object.values(s.pomodoros).reduce((a, p) => a + (!p.deleted && p.subtaskId === id ? p.duration : 0), 0));
  const [name, setName] = useState(sb.name);
  useEffect(() => setName(sb.name), [sb.name]);
  return (
    <div className={'subtask' + (sb.completed ? ' done' : '')}>
      <button className={'check' + (sb.completed ? ' on' : '')} style={{ width: 16, height: 16 }} onClick={() => void updateSubtask(id, { completed: !sb.completed })} aria-label="toggle subtask">
        {sb.completed && <Check size={10} strokeWidth={3} />}
      </button>
      <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== sb.name && void updateSubtask(id, { name: name.trim() })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      {focusSec > 0 && <span className="small muted" title={t('focus_of_subtask', formatDuration(focusSec))}>{formatDuration(focusSec)}</span>}
      {!sb.completed && (
        <button className={'play' + (timer ? ' running' : '')} onClick={() => { void startFocus(taskId, id); useUI.setState({ timerOpen: true }); }} aria-label={t('start_timer')}>
          <Play size={10} fill="currentColor" />
        </button>
      )}
      <button
        className="x icon-btn"
        style={{ width: 24, height: 24 }}
        aria-label={t('delete')}
        onClick={async () => {
          if (await confirm({ title: t('delete'), message: t('delete_subtask_prompt'), buttons: [{ label: t('delete'), value: 'd', danger: true }] })) void deleteSubtask(id);
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

import { useTimer } from '@/timer/timerStore';
function useUIRunning(taskId: string, subId: string) {
  return useTimer((s) => s.s.taskId === taskId && s.s.subtaskId === subId && s.s.phase === 'work');
}

function ReminderPicker({ value, defaultDay, onChange }: { value: number | null; defaultDay: string; onChange: (v: number | null) => void }) {
  const init = value ? new Date(value) : null;
  const [day, setDay] = useState(init ? dayKey(init) : defaultDay);
  const [time, setTime] = useState(init ? `${String(init.getHours()).padStart(2, '0')}:${String(init.getMinutes()).padStart(2, '0')}` : '09:00');
  const apply = () => {
    const [y, m, d] = day.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    onChange(new Date(y, m - 1, d, hh, mm).getTime());
  };
  return (
    <div>
      <Calendar value={day} quick={false} onPick={setDay} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 6 }}>
        <span className="small muted">{t('set_time')}</span>
        <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={{ height: 32, flex: 1 }} />
      </div>
      <div style={{ display: 'flex', gap: 6, padding: 6 }}>
        <button className="btn" style={{ flex: 1 }} onClick={() => onChange(null)}>{t('clear')}</button>
        <button className="btn primary" style={{ flex: 1 }} onClick={apply}>{t('ok')}</button>
      </div>
    </div>
  );
}

function RepeatEditor({ value, dueDate, onChange }: { value: RepeatRule | null; dueDate: string | null; onChange: (r: RepeatRule | null) => void }) {
  const today = todayKey();
  const baseWd = new Date((dueDate ?? today) + 'T00:00').getDay();
  const [unit, setUnit] = useState<RepeatUnit>(value?.unit ?? 'week');
  const [every, setEvery] = useState(value?.every ?? 1);
  const [wds, setWds] = useState<number[]>(value?.weekdays?.length ? value.weekdays : [baseWd]);
  const names = weekdayShort();
  return (
    <div style={{ width: 260, padding: 4 }}>
      <MenuItem label={t('none')} checked={!value} onClick={() => onChange(null)} />
      <MenuItem label={t('every_day')} onClick={() => onChange({ unit: 'day', every: 1, weekdays: [] })} />
      <MenuItem label={t('every_week_on', names[baseWd])} onClick={() => onChange({ unit: 'week', every: 1, weekdays: [baseWd] })} />
      <MenuItem label={t('every_month')} onClick={() => onChange({ unit: 'month', every: 1, weekdays: [] })} />
      <MenuItem label={t('every_year')} onClick={() => onChange({ unit: 'year', every: 1, weekdays: [] })} />
      <div className="menu-sep" />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: 6 }}>
        <span className="small">{t('every')}</span>
        <input className="input" type="number" min={1} max={99} value={every} onChange={(e) => setEvery(Math.max(1, Number(e.target.value) || 1))} style={{ width: 56, height: 30 }} />
        <select className="select" value={unit} onChange={(e) => setUnit(e.target.value as RepeatUnit)} style={{ height: 30, flex: 1 }}>
          {(['day', 'week', 'month', 'year'] as const).map((u) => (
            <option key={u} value={u}>{t(`unit_${u}`)}</option>
          ))}
        </select>
      </div>
      {unit === 'week' && (
        <div style={{ display: 'flex', gap: 3, padding: '0 6px 6px' }}>
          {[1, 2, 3, 4, 5, 6, 0].map((d) => (
            <button key={d} className="btn" style={{ flex: 1, padding: 0, height: 30, fontSize: 11, background: wds.includes(d) ? 'var(--accent)' : undefined, color: wds.includes(d) ? '#fff' : undefined }} onClick={() => setWds(wds.includes(d) ? wds.filter((x) => x !== d) : [...wds, d])}>
              {names[d]}
            </button>
          ))}
        </div>
      )}
      <div style={{ padding: 6 }}>
        <button className="btn primary block" onClick={() => onChange({ unit, every, weekdays: unit === 'week' ? (wds.length ? wds : [baseWd]) : [] })}>
          {t('ok')} <ChevronRight size={14} style={{ verticalAlign: 'middle' }} />
        </button>
      </div>
    </div>
  );
}
