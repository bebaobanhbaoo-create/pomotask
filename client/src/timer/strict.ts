/**
 * Strict mode (from the original iPhone app):
 * - "noexit": leaving the app during a focus session for more than GRACE_MS
 *   abandons the pomodoro (it is not recorded).
 * - "flip": the phone must lie face-down while focusing; face-up for more than
 *   GRACE_MS pauses the timer, and turning it face-down again resumes it.
 * iOS suspends JavaScript in the background, so time away is measured with
 * timestamps when the app becomes visible again.
 */
import { settings } from '@/data/store';
import { notify } from '@/platform/bridge';
import { t } from '@/i18n';
import { toast } from '@/app/ui';
import { pauseTimer, resumeTimer, stopTimer, useTimer } from './timerStore';

export const GRACE_MS = 10_000;

const focusing = () => {
  const { s } = useTimer.getState();
  return s.phase === 'work' && s.running;
};

// ---------------- prohibit to exit ----------------

let hiddenAt: number | null = null;
let graceTimer: ReturnType<typeof setTimeout> | undefined;

async function abandon() {
  await stopTimer();
  notify(t('strict_failed_title'), t('strict_failed_msg'));
  toast(t('strict_failed_msg'));
}

function onVisibility() {
  if (settings().strictMode !== 'noexit') return;
  if (document.visibilityState === 'hidden') {
    if (!focusing()) return;
    hiddenAt = Date.now();
    notify(t('strict_warn_title'), t('strict_warn_msg'));
    // Desktop/browser keep running in the background: enforce right away.
    graceTimer = setTimeout(() => {
      if (hiddenAt && focusing()) void abandon();
    }, GRACE_MS);
  } else {
    clearTimeout(graceTimer);
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = null;
    // iOS was suspended: check how long we were away.
    if (away > GRACE_MS && focusing()) void abandon();
  }
}

// ---------------- flip phone ----------------

let faceDown = false;
let faceUpSince: number | null = null;
let pausedByStrict = false;

function onOrientation(e: DeviceOrientationEvent) {
  if (settings().strictMode !== 'flip' || e.beta === null) return;
  faceDown = Math.abs(e.beta) > 150;
}

function flipTick() {
  if (settings().strictMode !== 'flip') return;
  const { s } = useTimer.getState();
  if (faceDown) {
    faceUpSince = null;
    if (pausedByStrict && s.phase === 'work' && !s.running) {
      pausedByStrict = false;
      void resumeTimer();
    }
    return;
  }
  if (!focusing()) return;
  faceUpSince ??= Date.now();
  if (Date.now() - faceUpSince > GRACE_MS) {
    pausedByStrict = true;
    faceUpSince = null;
    void pauseTimer();
    toast(t('strict_flip_paused'));
  }
}

/** iOS needs an explicit permission (from a tap) to read the orientation sensor. */
export async function requestOrientationPermission(): Promise<boolean> {
  const D = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<'granted' | 'denied'> };
  if (typeof D?.requestPermission === 'function') {
    try {
      return (await D.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return 'DeviceOrientationEvent' in window;
}

export const canFlip = () => typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && window.matchMedia('(pointer: coarse)').matches;

export function initStrictMode() {
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('deviceorientation', onOrientation);
  setInterval(flipTick, 1000);
}
