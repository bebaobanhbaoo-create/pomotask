/**
 * Runtime around the pure timer machine: persistence, ticking, recording
 * focus sessions, alarms, white noise, notifications and taskbar progress.
 */
import { create } from 'zustand';
import * as M from '@/core/timer';
import { formatDuration } from '@/core/dates';
import type { ID, TimerMode } from '@/core/types';
import { addPomodoro } from '@/data/actions';
import { getMeta, setMeta } from '@/data/db';
import { settings, useData } from '@/data/store';
import { api, useAuth } from '@/data/api';
import { playAlarm, playNoise, stopNoise } from '@/audio/sounds';
import { cancelNotification, notify, scheduleNotification, setTaskbarProgress } from '@/platform/bridge';
import { sunlight } from '@/forest/forestStore';
import { t } from '@/i18n';

interface TimerStore {
  s: M.TimerState;
  now: number;
}

export const useTimer = create<TimerStore>(() => ({ s: { ...M.initialTimer(), length: 25 * 60 }, now: Date.now() }));

const PHASE_END_NOTIFICATION = 777001;

function cfg(): M.TimerSettings {
  return settings();
}

function taskLength(taskId: ID | null): number {
  const task = taskId ? useData.getState().tasks[taskId] : undefined;
  return task?.pomodoroLength ?? cfg().pomodoroLength;
}

async function commit(s: M.TimerState) {
  useTimer.setState({ s, now: Date.now() });
  await setMeta('timer', s);
  sideEffects(s);
}

function sideEffects(s: M.TimerState) {
  const st = settings();
  // White noise only while focusing.
  if (s.phase === 'work' && s.running) playNoise(st.whiteNoise, st.whiteNoiseVolume);
  else stopNoise();
  // OS notification for the end of the phase (iOS background).
  const counting = s.running && s.segmentStart !== null && !(s.phase === 'work' && s.mode === 'stopwatch');
  if (counting) {
    const end = s.segmentStart! + (s.length - s.accumulated) * 1000;
    const isWork = s.phase === 'work';
    void scheduleNotification(PHASE_END_NOTIFICATION, end, t(isWork ? 'pomo_done_title' : 'break_done_title'), t(isWork ? 'pomo_done_msg' : 'break_done_msg'));
  } else void cancelNotification(PHASE_END_NOTIFICATION);
  // Presence for groups ("Focusing…").
  if (useAuth.getState().auth) {
    const until = s.phase === 'work' && s.running ? Date.now() + 90_000 : 0;
    void api('/presence', { body: { focusingUntil: until } }).catch(() => undefined);
  }
  updateProgress(s);
}

function updateProgress(s: M.TimerState) {
  if (s.phase === 'idle' || s.phase === 'workDone') setTaskbarProgress(-1);
  else setTaskbarProgress(M.progress(s, Date.now()));
}

async function handleEvents(events: M.TimerEvent[], fromBackground: boolean) {
  const st = settings();
  for (const e of events) {
    if (e.type === 'workFinished') {
      await addPomodoro({ ...e.record, manual: false });
      await sunlight('pomodoro', Math.round(e.record.duration / 60));
      if (!fromBackground) {
        playAlarm(st.workAlarm, st.alarmVolume);
        notify(t('pomo_done_title'), t('pomo_done_msg'));
      }
    } else if (e.type === 'breakFinished') {
      if (!fromBackground) {
        playAlarm(st.breakAlarm, st.alarmVolume);
        notify(t('break_done_title'), t('break_done_msg'));
      }
    } else if (e.type === 'milestone') {
      playAlarm(st.workAlarm, st.alarmVolume);
      notify(t('milestone_title', formatDuration(e.seconds)), t('milestone_msg'));
    }
  }
}

let loop: ReturnType<typeof setInterval> | undefined;
let lastPresence = 0;

async function onTick(fromBackground = false) {
  const now = Date.now();
  const { s } = useTimer.getState();
  const r = M.tick(s, cfg(), now, taskLength(s.taskId));
  if (r.events.length) {
    await handleEvents(r.events, fromBackground);
    await commit(r.state);
  } else {
    useTimer.setState({ now });
    updateProgress(s);
    if (s.phase === 'work' && s.running && now - lastPresence > 60_000 && useAuth.getState().auth) {
      lastPresence = now;
      void api('/presence', { body: { focusingUntil: now + 90_000 } }).catch(() => undefined);
    }
  }
}

export async function initTimer() {
  const saved = await getMeta<M.TimerState | null>('timer', null);
  const base = saved ?? { ...M.initialTimer(), length: cfg().pomodoroLength * 60, mode: cfg().timerMode };
  useTimer.setState({ s: base, now: Date.now() });
  // Catch up with time that passed while the app was closed; alarms were already shown by the OS (iOS) or are stale.
  await onTick(true);
  sideEffects(useTimer.getState().s);
  clearInterval(loop);
  loop = setInterval(() => void onTick(), 500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void onTick();
  });
}

// ---------------- commands ----------------

export async function startFocus(taskId: ID | null = useTimer.getState().s.taskId, subtaskId: ID | null = null) {
  const st = cfg();
  const { s } = useTimer.getState();
  await commit(M.startWork(s, { taskId, subtaskId, lengthMin: taskLength(taskId), mode: st.timerMode, now: Date.now() }));
}

export const pauseTimer = () => commit(M.pause(useTimer.getState().s, Date.now()));
export const resumeTimer = () => commit(M.resume(useTimer.getState().s, Date.now()));
export const stopTimer = () => commit({ ...M.stop(useTimer.getState().s), length: taskLength(useTimer.getState().s.taskId) * 60, mode: cfg().timerMode });
export const startBreak = () => commit(M.startBreak(useTimer.getState().s, cfg(), Date.now()));
export const skipBreak = () => commit(M.skipBreak(useTimer.getState().s, cfg()));

export async function finishStopwatch() {
  const r = M.finishStopwatch(useTimer.getState().s, cfg(), Date.now());
  if (r.record) {
    await addPomodoro({ ...r.record, manual: false });
    await sunlight('pomodoro', Math.round(r.record.duration / 60));
  }
  await commit(r.state);
}

/** Select the task to focus on; idle timers also adopt the task's pomodoro length. */
export async function selectTask(taskId: ID | null, subtaskId: ID | null = null) {
  const { s } = useTimer.getState();
  const next = M.setTask(s, taskId, subtaskId);
  await commit(s.phase === 'idle' ? { ...next, length: taskLength(taskId) * 60 } : next);
}

export async function setTimerMode(mode: TimerMode) {
  const { s } = useTimer.getState();
  if (s.phase !== 'idle') return;
  await commit({ ...s, mode });
}

/** Settings changed while idle → refresh displayed length/mode. */
export async function refreshIdle() {
  const { s } = useTimer.getState();
  if (s.phase === 'idle') await commit({ ...s, length: taskLength(s.taskId) * 60, mode: cfg().timerMode });
  else sideEffects(s);
}

/** A task was deleted/completed: detach it from an idle timer. */
export async function detachTask(taskId: ID) {
  const { s } = useTimer.getState();
  if (s.taskId === taskId && s.phase === 'idle') await commit({ ...s, taskId: null, subtaskId: null, length: cfg().pomodoroLength * 60 });
}
