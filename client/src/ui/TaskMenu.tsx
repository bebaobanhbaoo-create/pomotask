import { useState } from 'react';
import { CalendarClock, CheckCircle2, Circle, Flag, FolderInput, Play, Sun, SunDim, Timer, Trash2, Sunrise, ChevronRight } from 'lucide-react';
import type { Priority, Task } from '@/core/types';
import { addDays, today as todayKey } from '@/core/dates';
import { moveTaskToProject, setToday, uncompleteTask, updateTask } from '@/data/actions';
import { useData } from '@/data/store';
import { completeTaskFx, deleteTaskFx } from '@/app/effects';
import { startFocus } from '@/timer/timerStore';
import { useUI } from '@/app/ui';
import { t } from '@/i18n';
import { Calendar, MenuItem, confirm } from './common';
import { projectName } from './dialogs';

export const PRIORITY_COLORS = ['var(--text-3)', 'var(--pri-low)', 'var(--pri-medium)', 'var(--pri-high)'];

export async function askDeleteTask(task: Task) {
  if (task.repeat && !task.completed) {
    const v = await confirm({
      title: t('delete_task_title', task.name),
      message: t('delete_repeat_prompt'),
      buttons: [
        { label: t('delete_current'), value: 'current', danger: true },
        { label: t('delete_series'), value: 'series', danger: true },
      ],
    });
    if (v) await deleteTaskFx(task.id, v as 'current' | 'series');
    else return;
  } else {
    const v = await confirm({ title: t('delete_task_title', task.name), message: t('delete_task_prompt'), buttons: [{ label: t('delete'), value: 'd', danger: true }] });
    if (!v) return;
    await deleteTaskFx(task.id, 'series');
  }
  if (useUI.getState().selectedTaskId === task.id) useUI.setState({ selectedTaskId: null });
}

export function openTimerFor(task: Task) {
  void startFocus(task.id);
  useUI.setState({ timerOpen: true });
}

export function TaskMenu({ task, close }: { task: Task; close: () => void }) {
  const [sub, setSub] = useState<null | 'date' | 'project' | 'pomo'>(null);
  const projects = Object.values(useData((s) => s.projects)).filter((p) => !p.deleted && !p.hidden).sort((a, b) => a.order - b.order);
  const today = todayKey();
  const act = (fn: () => unknown) => () => {
    close();
    void fn();
  };

  if (sub === 'date')
    return (
      <Calendar
        value={task.dueDate}
        onPick={(d) => {
          close();
          void updateTask(task.id, { dueDate: d });
        }}
        onClear={act(() => updateTask(task.id, { dueDate: null }))}
      />
    );
  if (sub === 'project')
    return (
      <>
        {projects.map((p) => (
          <MenuItem key={p.id} icon={<span className="proj-dot" style={{ background: p.color }} />} label={projectName(p)} checked={p.id === task.projectId} onClick={act(() => moveTaskToProject(task.id, p.id))} />
        ))}
      </>
    );
  if (sub === 'pomo')
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 40px)', gap: 4, padding: 4 }}>
        {Array.from({ length: 21 }, (_, n) => (
          <button key={n} className="btn" style={{ padding: 0, background: n === task.estimatedPomodoros ? 'var(--accent)' : undefined, color: n === task.estimatedPomodoros ? '#fff' : undefined }} onClick={act(() => updateTask(task.id, { estimatedPomodoros: n }))}>
            {n}
          </button>
        ))}
      </div>
    );

  return (
    <>
      {task.completed ? (
        <MenuItem icon={<Circle size={16} />} label={t('mark_uncomplete')} onClick={act(() => uncompleteTask(task.id))} />
      ) : (
        <MenuItem icon={<CheckCircle2 size={16} />} label={t('mark_complete')} onClick={act(() => completeTaskFx(task.id))} />
      )}
      {!task.completed && <MenuItem icon={<Play size={16} />} label={t('start_timer')} onClick={act(() => openTimerFor(task))} />}
      <MenuItem icon={<Timer size={16} />} label={t('estimated_pomodoros')} right={<><span className="muted small">{task.estimatedPomodoros}</span><ChevronRight size={14} className="chev" /></>} onClick={() => setSub('pomo')} />
      <div className="menu-sep" />
      {task.isToday ? (
        <MenuItem icon={<SunDim size={16} />} label={t('remove_from_today')} onClick={act(() => setToday(task.id, false))} />
      ) : (
        <MenuItem icon={<Sun size={16} />} label={t('add_to_today')} onClick={act(() => setToday(task.id, true))} />
      )}
      <MenuItem icon={<Sun size={16} color="#3fb55f" />} label={t('due_today')} checked={task.dueDate === today} onClick={act(() => updateTask(task.id, { dueDate: today }))} />
      <MenuItem icon={<Sunrise size={16} color="#f6893a" />} label={t('due_tomorrow')} checked={task.dueDate === addDays(today, 1)} onClick={act(() => updateTask(task.id, { dueDate: addDays(today, 1) }))} />
      <MenuItem icon={<CalendarClock size={16} />} label={t('set_due')} right={<ChevronRight size={14} className="chev" />} onClick={() => setSub('date')} />
      <div className="menu-sep" />
      <div className="menu-row" title={t('priority')}>
        {([3, 2, 1, 0] as Priority[]).map((p) => (
          <button key={p} className="icon-btn" aria-label={t((['priority_none', 'priority_low', 'priority_medium', 'priority_high'] as const)[p])} style={{ background: task.priority === p ? 'var(--hover)' : undefined }} onClick={act(() => updateTask(task.id, { priority: p }))}>
            <Flag size={16} color={PRIORITY_COLORS[p]} fill={p ? PRIORITY_COLORS[p] : 'none'} />
          </button>
        ))}
      </div>
      <MenuItem icon={<FolderInput size={16} />} label={t('move_to_project')} right={<ChevronRight size={14} className="chev" />} onClick={() => setSub('project')} />
      <div className="menu-sep" />
      <MenuItem danger icon={<Trash2 size={16} />} label={t('delete_task')} onClick={act(() => askDeleteTask(task))} />
    </>
  );
}
