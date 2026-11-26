/** Desktop keyboard shortcuts. Ignored while typing or when a dialog is open (except Esc). */
import { useEffect } from 'react';
import { useUI } from './ui';
import { pauseTimer, resumeTimer, startBreak, startFocus, useTimer } from '@/timer/timerStore';
import { useData } from '@/data/store';
import { askDeleteTask } from '@/ui/TaskMenu';

const typing = (el: EventTarget | null) => {
  const e = el as HTMLElement | null;
  return !!e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT' || e.isContentEditable);
};

export function toggleTimer() {
  const { s } = useTimer.getState();
  if (s.phase === 'idle') return startFocus();
  if (s.phase === 'workDone') return startBreak();
  return s.running ? pauseTimer() : resumeTimer();
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUI.getState();
      const dialogOpen = !!document.querySelector('.overlay');
      if (e.key === 'Escape') {
        if (dialogOpen) return; // dialogs close themselves
        if (ui.fullscreen) useUI.setState({ fullscreen: false });
        else if (ui.timerOpen) useUI.setState({ timerOpen: false });
        else if (ui.selectedTaskId) useUI.setState({ selectedTaskId: null });
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        useUI.setState({ paletteOpen: !ui.paletteOpen });
        return;
      }
      if (dialogOpen || typing(e.target) || e.altKey) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        // Move the selection through the visible task rows.
        const ids = [...document.querySelectorAll<HTMLElement>('.main .task-row[data-task-id]')].map((el) => el.dataset.taskId!);
        if (!ids.length) return;
        e.preventDefault();
        const cur = ui.selectedTaskId ? ids.indexOf(ui.selectedTaskId) : -1;
        const next = e.key === 'ArrowDown' ? Math.min(ids.length - 1, cur + 1) : Math.max(0, cur === -1 ? 0 : cur - 1);
        useUI.setState({ selectedTaskId: ids[next] });
        document.querySelector(`.task-row[data-task-id="${ids[next]}"]`)?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && ui.selectedTaskId) {
        const task = useData.getState().tasks[ui.selectedTaskId];
        if (task) {
          e.preventDefault();
          void askDeleteTask(task);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('.search-box input')?.focus();
        return;
      }
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === 'n' || e.key === 'N') {
        const input = document.querySelector<HTMLInputElement>('.add-task input');
        if (input) {
          e.preventDefault();
          useUI.setState({ timerOpen: false });
          input.focus();
        }
      } else if (e.key === ' ') {
        e.preventDefault();
        void toggleTimer();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
