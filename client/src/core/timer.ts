/**
 * Pure Pomodoro timer state machine. All times are absolute ms timestamps,
 * so the timer survives sleeping tabs, app restarts and backgrounding on iOS.
 */
import type { ID, Settings, TimerMode } from './types';

export type Phase = 'idle' | 'work' | 'workDone' | 'shortBreak' | 'longBreak';

export interface TimerState {
  phase: Phase;
  running: boolean;
  mode: TimerMode;
  taskId: ID | null;
  subtaskId: ID | null;
  /** ms when the current phase was first started. */
  phaseStartedAt: number | null;
  /** ms when the current running segment began (null when paused/idle). */
  segmentStart: number | null;
  /** Seconds accumulated in earlier segments of this phase. */
  accumulated: number;
  /** Target length in seconds (countdown work and breaks). */
  length: number;
  /** Work pomodoros finished since the last long break. */
  cycleCount: number;
  /** Stopwatch: how many pomodoro-length milestones were announced. */
  milestones: number;
}

export type TimerSettings = Pick<
  Settings,
  'pomodoroLength' | 'shortBreakLength' | 'longBreakLength' | 'longBreakAfter' | 'autoStartPomodoro' | 'autoStartBreak' | 'disableBreak' | 'timerMode'
>;

export interface FocusRecord {
  taskId: ID | null;
  subtaskId: ID | null;
  start: number;
  end: number;
  duration: number;
  kind: TimerMode;
}

export type TimerEvent =
  | { type: 'workFinished'; record: FocusRecord }
  | { type: 'breakFinished' }
  | { type: 'milestone'; seconds: number };

export const initialTimer = (): TimerState => ({
  phase: 'idle',
  running: false,
  mode: 'countdown',
  taskId: null,
  subtaskId: null,
  phaseStartedAt: null,
  segmentStart: null,
  accumulated: 0,
  length: 25 * 60,
  cycleCount: 0,
  milestones: 0,
});

export function elapsed(s: TimerState, now: number): number {
  const seg = s.running && s.segmentStart !== null ? (now - s.segmentStart) / 1000 : 0;
  return s.accumulated + Math.max(0, seg);
}

export function remaining(s: TimerState, now: number): number {
  return Math.max(0, s.length - elapsed(s, now));
}

/** Seconds to display: countdown shows remaining, stopwatch work shows elapsed. */
export function display(s: TimerState, now: number): number {
  if (s.phase === 'work' && s.mode === 'stopwatch') return elapsed(s, now);
  if (s.phase === 'idle' || s.phase === 'workDone') return s.length;
  return remaining(s, now);
}

export function progress(s: TimerState, now: number): number {
  if (s.phase === 'idle' || s.phase === 'workDone') return 0;
  if (s.mode === 'stopwatch' && s.phase === 'work') return (elapsed(s, now) % s.length) / s.length;
  return Math.min(1, elapsed(s, now) / s.length);
}

export function startWork(s: TimerState, opts: { taskId: ID | null; subtaskId?: ID | null; lengthMin: number; mode: TimerMode; now: number }): TimerState {
  return {
    ...s,
    phase: 'work',
    running: true,
    mode: opts.mode,
    taskId: opts.taskId,
    subtaskId: opts.subtaskId ?? null,
    phaseStartedAt: opts.now,
    segmentStart: opts.now,
    accumulated: 0,
    length: Math.max(1, opts.lengthMin) * 60,
    milestones: 0,
  };
}

export function pause(s: TimerState, now: number): TimerState {
  if (!s.running) return s;
  return { ...s, running: false, accumulated: elapsed(s, now), segmentStart: null };
}

export function resume(s: TimerState, now: number): TimerState {
  if (s.running || s.phase === 'idle' || s.phase === 'workDone') return s;
  return { ...s, running: true, segmentStart: now };
}

/** Abandon the current phase without recording (reference "Stop" behaviour). */
export function stop(s: TimerState): TimerState {
  return { ...initialTimer(), cycleCount: s.cycleCount, taskId: s.taskId, subtaskId: s.subtaskId, length: s.length, mode: s.mode };
}

/** Work already done when a session ends early, if there is enough to keep. */
function partialRecord(s: TimerState, now: number): FocusRecord | null {
  if (s.phase !== 'work') return null;
  const dur = Math.floor(elapsed(s, now));
  if (dur < 60) return null;
  // Recorded as a stopwatch session: the time was really spent, but the
  // pomodoro was not finished, so it must not be counted as one.
  return { taskId: s.taskId, subtaskId: s.subtaskId, start: s.phaseStartedAt ?? now - dur * 1000, end: now, duration: dur, kind: 'stopwatch' };
}

/**
 * Stop a running session. The pomodoro is not credited — it did not run its
 * course — but the minutes already spent are real work and are kept, so
 * stopping twenty minutes in costs the pomodoro, not the twenty minutes.
 */
export function stopAndRecord(s: TimerState, now: number): { state: TimerState; record: FocusRecord | null } {
  return { state: stop(s), record: partialRecord(s, now) };
}

export function setTask(s: TimerState, taskId: ID | null, subtaskId: ID | null = null): TimerState {
  return { ...s, taskId, subtaskId };
}

function breakFor(s: TimerState, cfg: TimerSettings, now: number): TimerState {
  const long = s.cycleCount > 0 && s.cycleCount % Math.max(1, cfg.longBreakAfter) === 0;
  return {
    ...s,
    phase: long ? 'longBreak' : 'shortBreak',
    running: true,
    phaseStartedAt: now,
    segmentStart: now,
    accumulated: 0,
    length: (long ? cfg.longBreakLength : cfg.shortBreakLength) * 60,
    milestones: 0,
  };
}

export function startBreak(s: TimerState, cfg: TimerSettings, now: number): TimerState {
  return breakFor(s, cfg, now);
}

/** After a break (or skipping it), go back to an idle focus-ready state. */
function toIdle(s: TimerState, cfg: TimerSettings): TimerState {
  return { ...stop(s), length: cfg.pomodoroLength * 60, mode: cfg.timerMode };
}

export function skipBreak(s: TimerState, cfg: TimerSettings): TimerState {
  const next = toIdle(s, cfg);
  return s.phase === 'longBreak' ? { ...next, cycleCount: 0 } : next;
}

/** Stopwatch "Done": record whatever was focused. */
export function finishStopwatch(s: TimerState, cfg: TimerSettings, now: number): { state: TimerState; record: FocusRecord | null } {
  if (s.phase !== 'work') return { state: s, record: null };
  return { state: toIdle(s, cfg), record: partialRecord(s, now) };
}

/**
 * Advance the machine to `now`. May cross several boundaries if the app was
 * suspended (e.g. work finished → auto break → break finished).
 */
export function tick(s0: TimerState, cfg: TimerSettings, now: number, taskLengthMin?: number): { state: TimerState; events: TimerEvent[] } {
  let s = s0;
  const events: TimerEvent[] = [];
  for (let guard = 0; guard < 8; guard++) {
    if (!s.running) break;
    if (s.phase === 'work' && s.mode === 'stopwatch') {
      const n = Math.floor(elapsed(s, now) / s.length);
      if (n > s.milestones) {
        events.push({ type: 'milestone', seconds: n * s.length });
        s = { ...s, milestones: n };
      }
      break;
    }
    if (remaining(s, now) > 0) break;
    const boundary = (s.segmentStart ?? now) + (s.length - s.accumulated) * 1000;
    if (s.phase === 'work') {
      const record: FocusRecord = {
        taskId: s.taskId,
        subtaskId: s.subtaskId,
        start: s.phaseStartedAt ?? boundary - s.length * 1000,
        end: boundary,
        duration: s.length,
        kind: 'countdown',
      };
      events.push({ type: 'workFinished', record });
      const done: TimerState = { ...s, cycleCount: s.cycleCount + 1 };
      if (cfg.disableBreak) {
        s = cfg.autoStartPomodoro
          ? startWork(done, { taskId: s.taskId, subtaskId: s.subtaskId, lengthMin: taskLengthMin ?? cfg.pomodoroLength, mode: 'countdown', now: boundary })
          : toIdle(done, cfg);
      } else if (cfg.autoStartBreak) {
        s = breakFor(done, cfg, boundary);
      } else {
        s = { ...done, phase: 'workDone', running: false, segmentStart: null, accumulated: 0 };
      }
    } else if (s.phase === 'shortBreak' || s.phase === 'longBreak') {
      events.push({ type: 'breakFinished' });
      const reset: TimerState = s.phase === 'longBreak' ? { ...s, cycleCount: 0 } : s;
      s = cfg.autoStartPomodoro
        ? startWork(reset, { taskId: s.taskId, subtaskId: s.subtaskId, lengthMin: taskLengthMin ?? cfg.pomodoroLength, mode: 'countdown', now: boundary })
        : { ...toIdle(reset, cfg), cycleCount: reset.cycleCount };
    } else break;
  }
  return { state: s, events };
}
