/** Desktop keyboard shortcuts. Ignored while typing or when a dialog is open (except Esc). */
import { useEffect } from 'react';
import { useUI } from './ui';
import { pauseTimer, resumeTimer, startBreak, startFocus, useTimer } from '@/timer/timerStore';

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
      if (dialogOpen || typing(e.target) || e.altKey) return;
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
