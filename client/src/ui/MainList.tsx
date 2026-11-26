import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowUpDown, Bell, Check, ChevronDown, ChevronLeft, ChevronUp, ClipboardList, FileText, Flag, Inbox, ListChecks, Play, Plus, Repeat, RotateCw, Sun, Trash2, Calendar as CalIcon } from 'lucide-react';
import { listStats, sortTasks, tasksForList, defaultsForNewTask } from '@/core/lists';
import { addDays, dayKey, formatDuration, today as todayKey } from '@/core/dates';
import type { ID, Pomodoro, Project, SortMode, Task } from '@/core/types';
import { useData, useSettings, updateSettings } from '@/data/store';
import { createTask, defaultProject, reorder, uncompleteTask, updateSubtask } from '@/data/actions';
import { startFocus } from '@/timer/timerStore';
import { completeTaskFx } from '@/app/effects';
import { selectTask, useIsMobile, useUI } from '@/app/ui';
import { useTimer } from '@/timer/timerStore';
import { t } from '@/i18n';
import { Calendar, MenuItem, Popover, Tomatoes, formatDay, usePopover } from './common';
import { listTitle } from './Sidebar';
import { projectName } from './dialogs';
import { PRIORITY_COLORS, TaskMenu, askDeleteTask, openTimerFor } from './TaskMenu';
import { moveId, useTouchActions } from './touch';

function Stat({ value, label, time, clock }: { value: number; label: string; time?: boolean; clock?: boolean }) {
  let v: React.ReactNode = value;
  if (time && clock) {
    // iPhone style (original app): 03:45 with tiny HH / MM captions.
    const m = Math.floor(value / 60);
    const pad = (n: number) => String(n).padStart(2, '0');
    v = (
      <span className="clock">
        <span className="hm">
          <i>HH</i>
          <i>MM</i>
        </span>
        {pad(Math.floor(m / 60))}:{pad(m % 60)}
      </span>
    );
  } else if (time) {
    const m = Math.floor(value / 60);
    const h = Math.floor(m / 60);
    v = h ? (
      <>
        {h}
        <small>h</small>
        {m % 60}
        <small>m</small>
      </>
    ) : (
      <>
        {m}
        <small>m</small>
      </>
    );
  }
  return (
    <div className="stat">
      <div className="v">{v}</div>
      <div className="k">{label}</div>
    </div>
  );
}

/** Today's focus vs the daily goal (Settings → Report goal). */
function GoalBar() {
  const st = useSettings();
  const pomosMap = useData((s) => s.pomodoros);
  const today = todayKey();
  const secs = Object.values(pomosMap).reduce((a, p) => a + (!p.deleted && dayKey(p.end) === today ? p.duration : 0), 0);
  const goal = st.dailyGoalHours * 3600;
  const pct = goal ? Math.min(1, secs / goal) : 0;
  const reached = secs >= goal && goal > 0;
  return (
    <div className={'goal-bar' + (reached ? ' reached' : '')} title={t('goal')}>
      <span className="gb-label">{reached ? t('goal_reached') : t('goal_progress', formatDuration(secs), formatDuration(goal))}</span>
      <div className="gb-track">
        <i style={{ width: `${pct * 100}%` }} />
      </div>
    </div>
  );
}

export function MainList({ onBack }: { onBack?: () => void }) {
  const list = useUI((s) => s.list);
  const tasksMap = useData((s) => s.tasks);
  const projectsMap = useData((s) => s.projects);
  const pomosMap = useData((s) => s.pomodoros);
  const st = useSettings();
  const today = todayKey();
  const sortPop = usePopover();
  const mobile = useIsMobile();

  const projects = useMemo(() => Object.values(projectsMap), [projectsMap]);
  const pomodoros = useMemo(() => Object.values(pomosMap), [pomosMap]);
  const subsMap = useData((s) => s.subtasks);
  const tasks = useMemo(
    () => tasksForList(list, Object.values(tasksMap), projects, today, Date.now(), { showCompletedInToday: st.showCompletedInToday, subtasks: list.kind === 'search' ? Object.values(subsMap) : undefined }),
    [list, tasksMap, projects, today, st.showCompletedInToday, subsMap],
  );
  const stats = listStats(tasks, pomodoros, st, today);
  const open = sortTasks(tasks.filter((x) => !x.completed), st.sortMode, projects);
  const done = tasks.filter((x) => x.completed).sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
  const isCompletedList = list.kind === 'smart' && list.id === 'completed';
  const showProjectGroups = st.sortMode === 'project' && list.kind !== 'project';

  const pomoCount = useMemo(() => {
    const m = new Map<ID, number>();
    for (const p of pomodoros) if (!p.deleted && p.taskId && p.kind === 'countdown') m.set(p.taskId, (m.get(p.taskId) ?? 0) + 1);
    return m;
  }, [pomodoros]);
  const spent = (ids: Task[]) => {
    const set = new Set(ids.map((x) => x.id));
    return pomodoros.reduce((a, p: Pomodoro) => a + (!p.deleted && p.taskId && set.has(p.taskId) && dayKey(p.end) === today ? p.duration : 0), 0);
  };

  const groups: { key: string; title: string; tasks: Task[] }[] = [];
  if (isCompletedList) {
    const byDay = new Map<string, Task[]>();
    for (const x of done) {
      const k = dayKey(x.completedAt ?? 0);
      byDay.set(k, [...(byDay.get(k) ?? []), x]);
    }
    for (const [k, xs] of byDay) groups.push({ key: k, title: formatDay(k), tasks: xs });
  } else if (showProjectGroups) {
    const byProj = new Map<string, Task[]>();
    for (const x of open) byProj.set(x.projectId, [...(byProj.get(x.projectId) ?? []), x]);
    for (const [pid, xs] of byProj) groups.push({ key: pid, title: projectName(projectsMap[pid]), tasks: xs });
  } else groups.push({ key: 'all', title: '', tasks: open });

  return (
    <div className="main-scroll list-enter" key={list.kind === 'search' ? 'search' : JSON.stringify(list)}>
      <div className="main-title">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {onBack && (
            <button className="icon-btn nav-back" onClick={onBack} aria-label={t('back')}>
              <ChevronLeft size={24} />
            </button>
          )}
          <h1>{listTitle(list)}</h1>
        </div>
        {!isCompletedList ? (
          <button className="icon-btn" onClick={sortPop.open} title={t('sort_custom')} aria-label="sort">
            <ArrowUpDown size={18} />
          </button>
        ) : (
          <span style={{ width: 40 }} />
        )}
      </div>
      {!isCompletedList && list.kind !== 'search' && (
        <div className="stats">
          <Stat value={stats.estimatedSeconds} time clock={mobile} label={t('stat_estimated')} />
          <Stat value={stats.remainingCount} label={t('stat_remaining')} />
          <Stat value={stats.elapsedSeconds} time clock={mobile} label={t('stat_elapsed')} />
          <Stat value={stats.completedCount} label={t('stat_completed')} />
        </div>
      )}
      {list.kind === 'smart' && list.id === 'today' && <GoalBar />}
      {!isCompletedList && list.kind !== 'search' && <AddTask />}

      {groups.map((g) =>
        g.tasks.length ? (
          <section key={g.key}>
            {g.title && (
              <div className="group-head">
                {g.title}
                {!isCompletedList && <span className="muted">• {formatDuration(spent(g.tasks))}</span>}
              </div>
            )}
            <TaskGroup tasks={g.tasks} pomoCount={pomoCount} showProject={list.kind !== 'project' && !showProjectGroups} reorderable={st.sortMode === 'custom' || list.kind === 'project'} />
          </section>
        ) : null,
      )}

      {!tasks.length && (
        <div className="empty">
          <div className="art">{list.kind === 'search' ? <Inbox size={48} /> : <ClipboardList size={48} />}</div>
          <b>{list.kind === 'search' ? t('no_search_result') : t('no_task')}</b>
          {list.kind !== 'search' && !isCompletedList && <span className="small">{t('empty_tip')}</span>}
        </div>
      )}

      {!isCompletedList && done.length > 0 && (
        <>
          <div className="toggle-completed">
            <button onClick={() => updateSettings({ showCompleted: !st.showCompleted })}>
              {st.showCompleted ? t('hide_completed') : t('show_completed')}
              {st.showCompleted ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>
          {st.showCompleted && <TaskGroup tasks={done} pomoCount={pomoCount} showProject={list.kind !== 'project'} />}
        </>
      )}
      {!isCompletedList && !done.length && tasks.length > 0 && null}

      {sortPop.anchor && (
        <Popover anchor={sortPop.anchor} onClose={sortPop.close} align="right">
          {(['project', 'priority', 'deadline', 'custom'] as SortMode[]).map((m) => (
            <MenuItem
              key={m}
              label={t(`sort_${m}` as 'sort_project')}
              checked={st.sortMode === m}
              onClick={() => {
                sortPop.close();
                void updateSettings({ sortMode: m });
              }}
            />
          ))}
        </Popover>
      )}
    </div>
  );
}

function TaskGroup({ tasks, pomoCount, showProject, reorderable }: { tasks: Task[]; pomoCount: Map<ID, number>; showProject: boolean; reorderable?: boolean }) {
  const [dragId, setDragId] = useState<ID | null>(null);
  const [overId, setOverId] = useState<ID | null>(null);
  const drop = (target: ID) => {
    if (!dragId || dragId === target) return;
    void reorder('tasks', moveId(tasks.map((x) => x.id), dragId, target));
    if (useData.getState().settings.settings?.sortMode !== 'custom') void updateSettings({ sortMode: 'custom' });
  };
  return (
    <div data-task-list>
      {tasks.map((x) => (
        <TaskRow
          key={x.id}
          task={x}
          actual={pomoCount.get(x.id) ?? 0}
          showProject={showProject}
          dnd={{
            dragging: dragId === x.id,
            over: overId === x.id && dragId !== x.id,
            onDragStart: (e) => {
              e.dataTransfer.setData('text/x-task', x.id);
              e.dataTransfer.effectAllowed = 'move';
              setDragId(x.id);
            },
            onDragEnd: () => {
              setDragId(null);
              setOverId(null);
            },
            onDragOver: (e) => {
              if (reorderable === false || !dragId) return;
              e.preventDefault();
              setOverId(x.id);
            },
            onDrop: (e) => {
              e.preventDefault();
              drop(x.id);
              setOverId(null);
            },
          }}
        />
      ))}
    </div>
  );
}

interface DnD {
  dragging: boolean;
  over: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
}

function TaskRow({ task, actual, showProject, dnd }: { task: Task; actual: number; showProject: boolean; dnd: DnD }) {
  const selected = useUI((s) => s.selectedTaskId === task.id);
  const project = useData((s) => s.projects[task.projectId]);
  const tagsMap = useData((s) => s.tags);
  const subs = useData((s) => s.subtasks);
  const timer = useTimer((s) => s.s);
  const menu = usePopover();
  const today = todayKey();
  const running = timer.taskId === task.id && timer.phase === 'work';
  const subList = Object.values(subs).filter((x) => !x.deleted && x.taskId === task.id);
  const subDone = subList.filter((x) => x.completed).length;
  const tags = task.tagIds.map((id) => tagsMap[id]).filter((x) => x && !x.deleted);
  const overdue = !task.completed && task.dueDate !== null && task.dueDate < today;
  const mobile = useIsMobile();
  const [expanded, setExpanded] = useState(false);
  const touch = useTouchActions({
    taskId: task.completed ? undefined : task.id,
    label: task.name,
    onMenu: (x, y) => menu.openAt(x, y),
    onSwipeRight: () => void (task.completed ? uncompleteTask(task.id) : completeTaskFx(task.id)),
    onSwipeLeft: () => void askDeleteTask(task),
  });

  return (
    <div className="swipe-wrap">
    <div className="swipe-bg right">
      <Check size={18} /> {task.completed ? t('mark_uncomplete') : t('mark_complete')}
    </div>
    <div className="swipe-bg left">
      {t('delete')} <Trash2 size={18} />
    </div>
    <div
      className={'task-row' + (selected ? ' selected' : '') + (task.completed ? ' done' : '') + (dnd.dragging ? ' dragging' : '') + (dnd.over ? ' drop-before' : '')}
      data-drop={task.completed ? undefined : `task:${task.id}`}
      data-task-id={task.id}
      {...touch}
      onClick={() => selectTask(task.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        menu.openAt(e.clientX, e.clientY);
      }}
      draggable={!task.completed}
      onDragStart={dnd.onDragStart}
      onDragEnd={dnd.onDragEnd}
      onDragOver={dnd.onDragOver}
      onDrop={dnd.onDrop}
    >
      <button
        className={`check p${task.priority}` + (task.completed ? ' on' : '') + (task.repeat && !task.completed ? ' repeat' : '')}
        aria-label={task.completed ? t('mark_uncomplete') : t('mark_complete')}
        onClick={(e) => {
          e.stopPropagation();
          void (task.completed ? uncompleteTask(task.id) : completeTaskFx(task.id));
        }}
        title={task.repeat ? t('repeat') : undefined}
      >
        {task.completed ? <Check size={12} strokeWidth={3} /> : task.repeat ? <RotateCw size={12} strokeWidth={2.5} /> : null}
      </button>
      {!task.completed && (
        <button
          className={'play' + (running ? ' running' : '')}
          aria-label={t('start_timer')}
          onClick={(e) => {
            e.stopPropagation();
            if (running) useUI.setState({ timerOpen: true });
            else openTimerFor(task);
          }}
        >
          <Play size={12} fill="currentColor" />
        </button>
      )}
      <div className="body-col">
        <div className="name">
          {task.name}
          {/* iPhone (original app): tags inline after the name, colored. */}
          {mobile &&
            tags.map((tg) => (
              <span key={tg.id} className="tag-inline" style={{ color: tg.color }}>
                {' '}#{tg.name}
              </span>
            ))}
        </div>
        {(actual > 0 || task.estimatedPomodoros > 0 || task.repeat || task.reminderAt || subList.length > 0 || task.note || tags.length > 0 || (showProject && project) || task.isToday || (mobile && task.dueDate && task.dueDate !== today)) && (
          <div className="sub">
            <Tomatoes done={actual} est={task.estimatedPomodoros} />
            {mobile && !task.completed && task.dueDate && task.dueDate !== today && <span className={overdue ? 'overdue' : ''}>{formatDay(task.dueDate)}</span>}
            {showProject && project && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span className="proj-dot" style={{ background: project.color, width: 7, height: 7 }} />
                {projectName(project)}
              </span>
            )}
            {task.isToday && <Sun size={11} />}
            {task.repeat && <Repeat size={11} />}
            {task.reminderAt && <Bell size={11} color={task.reminderAt < Date.now() ? 'var(--accent)' : undefined} />}
            {subList.length > 0 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                <ListChecks size={11} /> {subDone}/{subList.length}
              </span>
            )}
            {task.note && <FileText size={11} />}
            {!mobile && tags.map((tg) => (
              <span key={tg.id} className="tag-pill" style={{ background: `color-mix(in srgb, ${tg.color} 15%, transparent)`, color: tg.color }}>
                {tg.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="right">{task.completed ? task.completedAt && formatDay(dayKey(task.completedAt)) : task.dueDate && <span className={overdue ? 'overdue' : ''} style={overdue ? { color: 'var(--accent)' } : undefined}>{formatDay(task.dueDate)}</span>}</div>
      {subList.length > 0 && (
        <button
          className="icon-btn expand"
          aria-label={expanded ? t('collapse') : t('expand')}
          aria-expanded={expanded}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(!expanded);
          }}
        >
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      )}
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <TaskMenu task={task} close={menu.close} />
        </Popover>
      )}
    </div>
    {expanded && (
      <div className="sub-rows">
        {subList
          .sort((a, b) => a.order - b.order)
          .map((sb) => (
            <div key={sb.id} className={'sub-row' + (sb.completed ? ' done' : '')}>
              <button className={'check' + (sb.completed ? ' on' : '')} onClick={() => void updateSubtask(sb.id, { completed: !sb.completed })} aria-label={t('mark_complete')}>
                {sb.completed && <Check size={10} strokeWidth={3} />}
              </button>
              <span className="sub-name" onClick={() => selectTask(task.id)}>{sb.name}</span>
              {!sb.completed && (
                <button className="play" onClick={() => { void startFocus(task.id, sb.id); useUI.setState({ timerOpen: true }); }} aria-label={t('start_timer')}>
                  <Play size={10} fill="currentColor" />
                </button>
              )}
            </div>
          ))}
      </div>
    )}
    </div>
  );
}

function AddTask() {
  const list = useUI((s) => s.list);
  const projectsMap = useData((s) => s.projects);
  const [name, setName] = useState('');
  const [focus, setFocus] = useState(false);
  const [est, setEst] = useState(0);
  const [due, setDue] = useState<string | null | undefined>(undefined);
  const [proj, setProj] = useState<ID | null>(null);
  const [pri, setPri] = useState<0 | 1 | 2 | 3>(0);
  const datePop = usePopover();
  const projPop = usePopover();
  const input = useRef<HTMLInputElement>(null);
  const mobile = useIsMobile();
  const today = todayKey();
  const defaults = defaultsForNewTask(list, today, useSettings().defaultDue);
  const targetProject: Project | undefined = proj ? projectsMap[proj] : list.kind === 'project' ? projectsMap[list.id] : defaultProject();
  const effectiveDue = due === undefined ? defaults.dueDate : due;

  const submit = async () => {
    if (!name.trim() || !targetProject) return;
    const input = { name, projectId: targetProject.id, dueDate: effectiveDue, estimatedPomodoros: est, priority: pri || defaults.priority, tagIds: list.kind === 'tag' ? [list.id] : [] };
    // Clear synchronously so fast typing after Enter starts a fresh task.
    setName('');
    setEst(0);
    setDue(undefined);
    setProj(null);
    setPri(0);
    await createTask(input);
  };

  const projects = Object.values(projectsMap).filter((p) => !p.deleted && !p.hidden).sort((a, b) => a.order - b.order);

  return (
    <div className={'add-task' + (focus ? ' focus' : '')} onClick={() => input.current?.focus()}>
      <Plus size={18} className="plus" />
      <input
        ref={input}
        value={name}
        placeholder={t(mobile ? 'add_task_short' : 'add_task_placeholder', projectName(targetProject))}
        enterKeyHint="done"
        onChange={(e) => setName(e.target.value)}
        onFocus={() => setFocus(true)}
        // Collapse the tools a beat later: collapsing on blur shifts the list
        // mid-tap, so the tap that blurred the input would land on the wrong row.
        onBlur={() => setTimeout(() => setFocus(false), 250)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit();
          if (e.key === 'Escape') setName('');
        }}
      />
      {(focus || name) && (
        <div className="add-tools" onMouseDown={(e) => e.preventDefault()} onTouchStart={(e) => e.stopPropagation()}>
          {mobile && (
            <>
              {/* Phone: one-tap due dates and priority above the keyboard. */}
              <button className={'chip-btn' + (effectiveDue === today ? ' on' : '')} onClick={() => setDue(effectiveDue === today ? null : today)}>
                <Sun size={14} /> {t('today')}
              </button>
              <button className={'chip-btn' + (effectiveDue === addDays(today, 1) ? ' on' : '')} onClick={() => setDue(effectiveDue === addDays(today, 1) ? null : addDays(today, 1))}>
                {t('tomorrow')}
              </button>
              <button className={'chip-btn' + (pri ? ' on' : '')} onClick={() => setPri(((pri + 1) % 4) as 0 | 1 | 2 | 3)} aria-label={t('priority')}>
                <Flag size={14} color={PRIORITY_COLORS[pri]} fill={pri ? PRIORITY_COLORS[pri] : 'none'} />
              </button>
            </>
          )}
          <div className="pomo-picker" title={t('estimated_pomodoros')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className={n <= est ? 'on' : ''} aria-label={`${n}`} onClick={() => setEst(est === n ? n - 1 : n)} />
            ))}
            <button style={{ background: 'none', width: 'auto' }} className="count" onClick={() => setEst(est + 1)} aria-label="+1">
              {est > 5 ? est : '›'}
            </button>
          </div>
          <button className={'chip-btn' + (effectiveDue ? ' on' : '')} onMouseDown={(e) => e.preventDefault()} onClick={datePop.open} title={t('due_date')}>
            <CalIcon size={15} />
            {effectiveDue && formatDay(effectiveDue)}
          </button>
          <button className="chip-btn" onMouseDown={(e) => e.preventDefault()} onClick={projPop.open} title={t('project')}>
            <span className="proj-dot" style={{ background: targetProject?.color, width: 10, height: 10 }} />
            {mobile && projectName(targetProject)}
          </button>
        </div>
      )}
      {datePop.anchor && (
        <Popover anchor={datePop.anchor} onClose={datePop.close} align="right">
          <Calendar
            value={effectiveDue ?? null}
            onPick={(d) => {
              setDue(d);
              datePop.close();
              input.current?.focus();
            }}
            onClear={() => {
              setDue(null);
              datePop.close();
            }}
          />
        </Popover>
      )}
      {projPop.anchor && (
        <Popover anchor={projPop.anchor} onClose={projPop.close} align="right">
          {projects.map((p) => (
            <MenuItem
              key={p.id}
              icon={<span className="proj-dot" style={{ background: p.color }} />}
              label={projectName(p)}
              checked={p.id === targetProject?.id}
              onClick={() => {
                setProj(p.id);
                projPop.close();
                input.current?.focus();
              }}
            />
          ))}
        </Popover>
      )}
    </div>
  );
}
