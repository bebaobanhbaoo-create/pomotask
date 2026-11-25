/**
 * Web Push for the iPhone home-screen app (and desktop browsers).
 * iOS suspends a web app's JavaScript in the background, so the end of a
 * pomodoro / break and task reminders are scheduled on the server, which sends
 * a push notification at the right time (worker/src/cron.ts).
 */
import { create } from 'zustand';
import { api, useAuth } from '@/data/api';
import { getMeta, setMeta } from '@/data/db';
import { isDesktop, isNative } from './bridge';

interface PushState {
  enabled: boolean;
  /** 'unsupported' explains why the toggle is disabled. */
  support: 'ok' | 'unsupported' | 'needs-install';
}
export const usePush = create<PushState>(() => ({ enabled: false, support: 'unsupported' }));

const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
const isIOSWeb = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

function detectSupport(): PushState['support'] {
  if (isDesktop() || isNative()) return 'unsupported'; // they have their own notifications
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    // iOS only exposes Push to web apps added to the Home Screen.
    return isIOSWeb() && !isStandalone() ? 'needs-install' : 'unsupported';
  }
  return 'ok';
}

export async function initPush() {
  const support = detectSupport();
  const enabled = support === 'ok' && (await getMeta<boolean>('pushEnabled', false)) && Notification.permission === 'granted';
  usePush.setState({ support, enabled });
}

export const pushEnabled = () => usePush.getState().enabled && !!useAuth.getState().auth;

function urlB64ToBytes(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** Must be called from a user gesture (iOS requirement). */
export async function enablePush(): Promise<boolean> {
  if (detectSupport() !== 'ok') return false;
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return false;
  const reg = await navigator.serviceWorker.register('./sw.js');
  await navigator.serviceWorker.ready;
  const { publicKey } = await api<{ publicKey: string }>('/push/key');
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToBytes(publicKey) as BufferSource }));
  await api('/push/subscribe', { body: { subscription: sub.toJSON() } });
  await setMeta('pushEnabled', true);
  usePush.setState({ enabled: true });
  return true;
}

export async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await api('/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => undefined);
      await sub.unsubscribe();
    }
  } finally {
    await setMeta('pushEnabled', false);
    usePush.setState({ enabled: false });
  }
}

export interface PushJob {
  key: string;
  at: number;
  title: string;
  body: string;
}

const lastSent = new Map<string, string>();

/** Replace the server-side jobs with this key prefix. Skips identical repeats. */
export async function schedulePush(prefix: string, jobs: PushJob[]) {
  if (!pushEnabled()) return;
  const sig = JSON.stringify(jobs);
  if (lastSent.get(prefix) === sig) return;
  lastSent.set(prefix, sig);
  try {
    await api('/push/jobs', { method: 'PUT', body: { prefix, jobs } });
  } catch {
    lastSent.delete(prefix); // retry next time
  }
}
