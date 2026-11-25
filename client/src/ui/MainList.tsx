import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowUpDown, Bell, Check, ChevronDown, ChevronUp, ClipboardList, FileText, Inbox, ListChecks, Menu, Play, Plus, Repeat, Sun, Trash2, Calendar as CalIcon } from 'lucide-react';
import { listStats, sortTasks, tasksForList, defaultsForNewTask } from '@/core/lists';
import { dayKey, formatDuration, today as todayKey } from '@/core/dates';
import type { ID, Pomodoro, Project, SortMode, Task } from '@/core/types';
import { useData, useSettings, updateSettings } from '@/data/store';
import { createTask, defaultProject, reorder, uncompleteTask } from '@/data/actions';
import { completeTaskFx } from '@/app/effects';
import { selectTask, useIsMobile, useUI } from '@/app/ui';
import { useTimer } from '@/timer/timerStore';
import { t } from '@/i18n';
import { Calendar, MenuItem, Popover, Tomatoes, formatDay, usePopover } from './common';
import { listTitle } from './Sidebar';
import { projectName } from './dialogs';
import { TaskMenu, askDeleteTask, openTimerFor } from './TaskMenu';
import { moveId, useTouchActions } from './touch';

function Stat({ value, label, time }: { value: number; label: string; time?: boolean }) {
  let v: React.ReactNode = value;
  if (time) {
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

export function MainList({ onMenu }: { onMenu?: () => void }) {
  const list = useUI((s) => s.list);
  const tasksMap = useData((s) => s.tasks);
  const projectsMap = useData((s) => s.projects);
  const pomosMap = useData((s) => s.pomodoros);
  const st = useSettings();
  const today = todayKey();
  const sortPop = usePopover();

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
          {onMenu && (
            <button className="icon-btn" onClick={onMenu} aria-label="menu">
              <Menu size={20} />
            </button>
          )}
          <h1>{listTitle(list)}</h1>
        </div>
        {!isCompletedList && (
          <button className="icon-btn" onClick={sortPop.open} title={t('sort_custom')} aria-label="sort">
            <ArrowUpDown size={18} />
          </button>
        )}
      </div>
      {!isCompletedList && list.kind !== 'search' && (
        <div className="stats">
          <Stat value={stats.estimatedSeconds} time label={t('stat_estimated')} />
          <Stat value={stats.remainingCount} label={t('stat_remaining')} />
          <Stat value={stats.elapsedSeconds} time label={t('stat_elapsed')} />
          <Stat value={stats.completedCount} label={t('stat_completed')} />
        </div>
      )}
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
        className={`check p${task.priority}` + (task.completed ? ' on' : '')}
        aria-label={task.completed ? t('mark_uncomplete') : t('mark_complete')}
        onClick={(e) => {
          e.stopPropagation();
          void (task.completed ? uncompleteTask(task.id) : completeTaskFx(task.id));
        }}
      >
        {task.completed && <Check size={12} strokeWidth={3} />}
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
        <div className="name">{task.name}</div>
        {(actual > 0 || task.estimatedPomodoros > 0 || task.repeat || task.reminderAt || subList.length > 0 || task.note || tags.length > 0 || (showProject && project) || task.isToday) && (
          <div className="sub">
            <Tomatoes done={actual} est={task.estimatedPomodoros} />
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
            {tags.map((tg) => (
              <span key={tg.id} className="tag-pill" style={{ background: `color-mix(in srgb, ${tg.color} 15%, transparent)`, color: tg.color }}>
                {tg.name}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="right">{task.completed ? task.completedAt && formatDay(dayKey(task.completedAt)) : task.dueDate && <span className={overdue ? 'overdue' : ''} style={overdue ? { color: 'var(--accent)' } : undefined}>{formatDay(task.dueDate)}</span>}</div>
      {menu.anchor && (
        <Popover anchor={menu.anchor} onClose={menu.close}>
          <TaskMenu task={task} close={menu.close} />
        </Popover>
      )}
    </div>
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
    const input = { name, projectId: targetProject.id, dueDate: effectiveDue, estimatedPomodoros: est, priority: defaults.priority, tagIds: list.kind === 'tag' ? [list.id] : [] };
    // Clear synchronously so fast typing after Enter starts a fresh task.
    setName('');
    setEst(0);
    setDue(undefined);
    setProj(null);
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
        onBlur={() => setFocus(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit();
          if (e.key === 'Escape') setName('');
        }}
      />
      {(focus || name) && (
        <>
          <div className="pomo-picker" title={t('estimated_pomodoros')} onMouseDown={(e) => e.preventDefault()}>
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
          </button>
        </>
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
