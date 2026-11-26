import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Play, Plus, Rows3 } from 'lucide-react';
import { formatDuration } from '@/core/dates';
import { useSettings } from '@/data/store';
import { startFocus } from '@/timer/timerStore';
import { useIsMobile } from '@/app/ui';
import { Segmented } from './common';
import { addDays, addMonths, dayKey, parseDay, startOfMonth, today as todayKey } from '@/core/dates';
import type { DayKey, Task } from '@/core/types';
import { useData } from '@/data/store';
import { createTask, uncompleteTask, updateTask } from '@/data/actions';
import { completeTaskFx } from '@/app/effects';
import { selectTask, useUI } from '@/app/ui';
import { monthNames, t, weekdayShort } from '@/i18n';
import { Popover, formatDay, usePopover } from './common';
import { PRIORITY_COLORS, TaskMenu } from './TaskMenu';
import { useTouchActions } from './touch';

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Month calendar of tasks: scheduled by due date, completed by completion day. */
export function CalendarView({ onBack }: { onBack?: () => void }) {
  const tasksMap = useData((s) => s.tasks);
  const projects = useData((s) => s.projects);
  const today = todayKey();
  const [month, setMonth] = useState(startOfMonth(today));
  const [day, setDay] = useState<DayKey>(today);
  const [over, setOver] = useState<DayKey | null>(null);
  const mobile = useIsMobile();
  // The original iPhone app opens its calendar ("Events") as a day timeline.
  const [view, setView] = useState<'month' | 'day'>(mobile ? 'day' : 'month');

  const { scheduled, completed } = useMemo(() => {
    const hidden = new Set(Object.values(projects).filter((p) => p.hidden || p.deleted).map((p) => p.id));
    const sch = new Map<DayKey, Task[]>();
    const done = new Map<DayKey, Task[]>();
    for (const x of Object.values(tasksMap)) {
      if (x.deleted || hidden.has(x.projectId)) continue;
      if (x.completed && x.completedAt) {
        const k = dayKey(x.completedAt);
        done.set(k, [...(done.get(k) ?? []), x]);
      } else if (!x.completed && x.dueDate) sch.set(x.dueDate, [...(sch.get(x.dueDate) ?? []), x]);
    }
    const byTime = (a: Task, b: Task) => (a.reminderAt ?? 0) - (b.reminderAt ?? 0) || b.priority - a.priority || a.order - b.order;
    sch.forEach((v) => v.sort(byTime));
    return { scheduled: sch, completed: done };
  }, [tasksMap, projects]);

  const lead = (parseDay(month).getDay() + 6) % 7;
  const start = addDays(month, -lead);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const wds = weekdayShort();
  const m = parseDay(month);

  const onDrop = (e: DragEvent, k: DayKey) => {
    const id = e.dataTransfer.getData('text/x-task');
    setOver(null);
    if (id) {
      e.preventDefault();
      void updateTask(id, { dueDate: k });
    }
  };

  const daySch = scheduled.get(day) ?? [];
  const dayDone = completed.get(day) ?? [];

  const viewToggle = mobile ? (
    <button className="icon-btn" onClick={() => setView(view === 'day' ? 'month' : 'day')} aria-label={view === 'day' ? t('cal_month') : t('cal_day')}>
      {view === 'day' ? <CalendarDays size={20} /> : <Rows3 size={20} />}
    </button>
  ) : (
    <Segmented value={view} options={[{ value: 'month', label: t('cal_month') }, { value: 'day', label: t('cal_day') }]} onChange={setView} />
  );

  if (view === 'day')
    return (
      <div className="main-scroll calendar-view">
        <div className="main-title">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {onBack && (
              <button className="icon-btn nav-back" onClick={onBack} aria-label={t('back')}>
                <ChevronLeft size={24} />
              </button>
            )}
            <h1>{t('list_calendar')}</h1>
          </div>
          {viewToggle}
        </div>
        <DayTimeline day={day} setDay={setDay} />
      </div>
    );

  return (
    <div className="main-scroll calendar-view">
      <div className="main-title">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {onBack && (
            <button className="icon-btn nav-back" onClick={onBack} aria-label={t('back')}>
              <ChevronLeft size={24} />
            </button>
          )}
          <h1>{t('list_calendar')}</h1>
        </div>
        {mobile && viewToggle}
        <div className="period-nav">
          {!mobile && viewToggle}
          <button className="btn" onClick={() => { setMonth(startOfMonth(today)); setDay(today); }}>{t('today')}</button>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="prev"><ChevronLeft size={18} /></button>
          <span style={{ minWidth: 110 }}>{monthNames()[m.getMonth()]} {m.getFullYear()}</span>
          <button className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="next"><ChevronRight size={18} /></button>
        </div>
      </div>

      <div className="month-grid">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <div key={d} className="mg-wd">{wds[d]}</div>
        ))}
        {cells.map((k) => {
          const sch = scheduled.get(k) ?? [];
          const done = completed.get(k) ?? [];
          const items = [...sch, ...done];
          return (
            <div
              key={k}
              className={['mg-day', k.slice(0, 7) !== month.slice(0, 7) && 'other', k === today && 'today', k === day && 'sel', over === k && 'over'].filter(Boolean).join(' ')}
              data-drop={`due:${k}`}
              onClick={() => setDay(k)}
              onDragOver={(e) => { if (e.dataTransfer.types.includes('text/x-task')) { e.preventDefault(); setOver(k); } }}
              onDragLeave={() => setOver((o) => (o === k ? null : o))}
              onDrop={(e) => onDrop(e, k)}
            >
              <span className="mg-num">{Number(k.slice(8))}</span>
              {items.slice(0, 3).map((x) => (
                <div
                  key={x.id}
                  className={'mg-chip' + (x.completed ? ' done' : '')}
                  style={{ borderLeftColor: projects[x.projectId]?.color }}
                  draggable={!x.completed}
                  onDragStart={(e) => e.dataTransfer.setData('text/x-task', x.id)}
                  onClick={(e) => { e.stopPropagation(); setDay(k); selectTask(x.id); }}
                  title={x.name}
                >
                  {x.name}
                </div>
              ))}
              {items.length > 3 && <div className="mg-more">+{items.length - 3}</div>}
            </div>
          );
        })}
      </div>

      <div className="cal-day-panel">
        <div className="group-head">{formatDay(day)}</div>
        <AddForDay day={day} />
        {daySch.length > 0 && <div className="group-head small">{t('cal_scheduled')}</div>}
        {daySch.map((x) => <DayRow key={x.id} task={x} />)}
        {dayDone.length > 0 && <div className="group-head small">{t('cal_completed')}</div>}
        {dayDone.map((x) => <DayRow key={x.id} task={x} />)}
        {!daySch.length && !dayDone.length && <div className="muted small" style={{ padding: '8px 2px' }}>{t('cal_no_tasks')}</div>}
      </div>
    </div>
  );
}

const HOUR_PX = 52;
const minsOf = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

/**
 * Day timeline like the original app's "Events": week strip on top, then two
 * columns by hour — scheduled tasks (reminder time, length = estimate) and
 * completed focus sessions (colored by project).
 */
function DayTimeline({ day, setDay }: { day: DayKey; setDay: (d: DayKey) => void }) {
  const tasksMap = useData((s) => s.tasks);
  const projects = useData((s) => s.projects);
  const pomosMap = useData((s) => s.pomodoros);
  const st = useSettings();
  const today = todayKey();
  const scrollRef = useRef<HTMLDivElement>(null);
  const weekStart = addDays(day, -((parseDay(day).getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const wds = weekdayShort();

  const tasks = Object.values(tasksMap).filter((x) => !x.deleted && !projects[x.projectId]?.hidden);
  const timed = tasks.filter((x) => !x.completed && x.reminderAt && dayKey(x.reminderAt) === day);
  const allDay = tasks.filter((x) => !x.completed && x.dueDate === day && !(x.reminderAt && dayKey(x.reminderAt) === day));
  const sessions = Object.values(pomosMap).filter((p) => !p.deleted && dayKey(p.start) === day);
  const colorOf = (taskId: string | null) => (taskId && tasksMap[taskId] ? projects[tasksMap[taskId].projectId]?.color : undefined) ?? '#9aa0aa';

  useEffect(() => {
    // Start around now (today) or the first block.
    const first = Math.min(...timed.map((x) => minsOf(x.reminderAt!)), ...sessions.map((p) => minsOf(p.start)), day === today ? minsOf(Date.now()) : 8 * 60);
    scrollRef.current?.scrollTo({ top: Math.max(0, (first / 60 - 1) * HOUR_PX) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  const block = (startMin: number, lengthMin: number) => ({ top: (startMin / 60) * HOUR_PX, height: Math.max(22, (lengthMin / 60) * HOUR_PX - 2) });
  const nowTop = day === today ? (minsOf(Date.now()) / 60) * HOUR_PX : null;

  return (
    <div className="day-timeline">
      <div className="week-strip">
        <button className="icon-btn" onClick={() => setDay(addDays(day, -7))} aria-label="prev"><ChevronLeft size={18} /></button>
        {week.map((d) => (
          <button key={d} className={'ws-day' + (d === day ? ' sel' : '') + (d === today ? ' today' : '')} onClick={() => setDay(d)}>
            <span className="ws-wd">{wds[parseDay(d).getDay()]}</span>
            <span className="ws-num">{Number(d.slice(8))}</span>
          </button>
        ))}
        <button className="icon-btn" onClick={() => setDay(addDays(day, 7))} aria-label="next"><ChevronRight size={18} /></button>
      </div>
      <div className="tl-head">
        <span />
        <span>{t('cal_scheduled')}</span>
        <span>{t('cal_completed')}</span>
      </div>
      {allDay.length > 0 && (
        <div className="tl-allday">
          <span className="muted small">{t('cal_all_day')}</span>
          <div>
            {allDay.map((x) => (
              <button key={x.id} className="tl-chip" style={{ borderLeftColor: projects[x.projectId]?.color }} onClick={() => selectTask(x.id)}>
                {x.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="tl-scroll" ref={scrollRef}>
        <div className="tl-grid" style={{ height: 24 * HOUR_PX }}>
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className="tl-hour" style={{ top: h * HOUR_PX }}>
              <span>{String(h).padStart(2, '0')}:00</span>
            </div>
          ))}
          {nowTop !== null && <div className="tl-now" style={{ top: nowTop }} />}
          <div className="tl-col sched">
            {timed.map((x) => {
              const len = Math.max(1, x.estimatedPomodoros) * (x.pomodoroLength ?? st.pomodoroLength);
              const c = projects[x.projectId]?.color ?? 'var(--accent)';
              return (
                <div key={x.id} className="tl-block planned" style={{ ...block(minsOf(x.reminderAt!), len), borderLeftColor: c, background: `color-mix(in srgb, ${c} 16%, var(--panel))`, color: c }} onClick={() => selectTask(x.id)}>
                  <span className="tl-name">{x.name}</span>
                  <button className="tl-play" onClick={(e) => { e.stopPropagation(); void startFocus(x.id); useUI.setState({ timerOpen: true }); }} aria-label={t('start_timer')}>
                    <Play size={11} fill="currentColor" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="tl-col done">
            {sessions.map((p) => {
              const c = colorOf(p.taskId);
              return (
                <div key={p.id} className="tl-block" style={{ ...block(minsOf(p.start), p.duration / 60), background: c }} title={`${p.taskId ? tasksMap[p.taskId]?.name ?? '' : t('record_no_task')} · ${formatDuration(p.duration)}`}>
                  <span className="tl-name">{p.taskId ? tasksMap[p.taskId]?.name : t('record_no_task')}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function DayRow({ task }: { task: Task }) {
  const selected = useUI((s) => s.selectedTaskId === task.id);
  const menu = usePopover();
  const touch = useTouchActions({ taskId: task.completed ? undefined : task.id, label: task.name, onMenu: (x, y) => menu.openAt(x, y) });
  return (
    <div
      className={'task-row' + (selected ? ' selected' : '') + (task.completed ? ' done' : '')}
      {...touch}
      onContextMenu={(e) => { e.preventDefault(); menu.openAt(e.clientX, e.clientY); }}
      onClick={() => selectTask(task.id)} draggable={!task.completed} onDragStart={(e) => e.dataTransfer.setData('text/x-task', task.id)}>
      <button
        className={`check p${task.priority}` + (task.completed ? ' on' : '')}
        style={!task.completed && task.priority ? { borderColor: PRIORITY_COLORS[task.priority] } : undefined}
        aria-label={task.completed ? t('mark_uncomplete') : t('mark_complete')}
        onClick={(e) => { e.stopPropagation(); void (task.completed ? uncompleteTask(task.id) : completeTaskFx(task.id)); }}
      >
        {task.completed && <Check size={12} strokeWidth={3} />}
      </button>
      <div className="body-col"><div className="name">{task.name}</div></div>
      <div className="right">{task.completed && task.completedAt ? hhmm(task.completedAt) : task.reminderAt ? hhmm(task.reminderAt) : t('cal_all_day')}</div>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <TaskMenu task={task} close={menu.close} />
        </Popover>
      )}
    </div>
  );
}

function AddForDay({ day }: { day: DayKey }) {
  const [name, setName] = useState('');
  return (
    <div className="add-task">
      <Plus size={18} className="plus" />
      <input
        value={name}
        placeholder={t('cal_add_task', formatDay(day))}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && name.trim() && !e.nativeEvent.isComposing) {
            const n = name;
            setName('');
            void createTask({ name: n, dueDate: day });
          }
        }}
      />
    </div>
  );
}
