/**
 * Platform abstraction: Electron (Windows), Capacitor (iOS) or plain browser/PWA.
 * UI and timer code only talk to this module.
 */
import { Capacitor } from '@capacitor/core';
import { logNotification } from '@/app/notifications';

export type DesktopCommand = 'start' | 'pause' | 'resume' | 'stop' | 'startBreak' | 'skipBreak' | 'quickAdd' | 'enterMini' | 'exitMini' | 'petHidden';

interface NativeDesktop {
  notify(title: string, body: string): void;
  setProgress(p: number): void;
  openURL(url: string): void;
  setMiniMode(on: boolean): void;
  setLaunchAtLogin(on: boolean): void | Promise<boolean>;
  timerState(s: { phase: string; running: boolean; display: string; task: string }): void;
  onCommand(cb: (cmd: DesktopCommand) => void): void;
  getQuickAddShortcut(): Promise<string | null>;
  /** Taskbar overlay + tray icon images (PNG data URLs); null = back to the normal icon. Missing in old builds. */
  setBadge?(b: { overlay: string | null; tray: string | null; description: string }): void;
  /** Taskbar companion window (main window → pet window and back). */
  setPetState?(s: unknown): void;
  setTaskbarPet?(on: boolean, layout?: { width: number; right: number }): void;
  onPetState?(cb: (s: Record<string, unknown>) => void): void;
  petReady?(): void;
  petInteractive?(on: boolean): void;
  petAction?(cmd: 'toggle' | 'open' | 'menu'): void;
}

/** e.g. "Control+Alt+Space" → "Ctrl + Alt + Space"; null if no free combination was found. */
export async function quickAddShortcut(): Promise<string | null> {
  const s = await window.pomotaskDesktop?.getQuickAddShortcut?.();
  return s ? s.replace(/Control/g, 'Ctrl').split('+').join(' + ') : null;
}

export function setMiniMode(on: boolean) {
  window.pomotaskDesktop?.setMiniMode(on);
}

/** Show or hide the pet standing on the Windows taskbar. */
export function setTaskbarPet(on: boolean, layout?: { width: number; right: number }) {
  window.pomotaskDesktop?.setTaskbarPet?.(on, layout);
}

/**
 * Ask Windows to start the app at login, and report back what it really did.
 * An old build answers nothing, so there the wish is taken at face value.
 */
export async function setLaunchAtLogin(on: boolean): Promise<boolean> {
  const answer = await window.pomotaskDesktop?.setLaunchAtLogin(on);
  return typeof answer === 'boolean' ? answer : on;
}

declare global {
  interface Window {
    pomotaskDesktop?: NativeDesktop;
  }
}

export const isDesktop = () => typeof window !== 'undefined' && !!window.pomotaskDesktop;
export const isIOS = () => Capacitor.getPlatform() === 'ios';
export const isNative = () => Capacitor.isNativePlatform();

async function localNotifications() {
  const m = await import('@capacitor/local-notifications');
  return m.LocalNotifications;
}

export async function requestNotificationPermission() {
  try {
    if (isNative()) {
      const ln = await localNotifications();
      await ln.requestPermissions();
    } else if (!isDesktop() && 'Notification' in window && Notification.permission === 'default') {
      await Notification.requestPermission();
    }
  } catch {
    /* ignore */
  }
}

export function notify(title: string, body: string) {
  logNotification(title, body);
  if (isDesktop()) return window.pomotaskDesktop!.notify(title, body);
  if (isNative()) {
    void localNotifications().then((ln) => ln.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e9), title, body }] }));
    return;
  }
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification(title, { body, icon: './icon.svg', silent: true });
      n.onclick = () => window.focus();
    }
  } catch {
    /* some browsers (iOS Safari tab) throw */
  }
}

/**
 * Schedule an OS notification for a future time. On iOS this is what makes the
 * end of a pomodoro / a task reminder visible while the app is suspended.
 * On desktop/web the app stays alive, so in-app timers fire `notify` instead.
 */
export async function scheduleNotification(id: number, at: number, title: string, body: string) {
  if (!isNative()) return;
  const ln = await localNotifications();
  await ln.cancel({ notifications: [{ id }] }).catch(() => undefined);
  if (at <= Date.now()) return;
  await ln.schedule({ notifications: [{ id, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }] });
}

export async function cancelNotification(id: number) {
  if (!isNative()) return;
  const ln = await localNotifications();
  await ln.cancel({ notifications: [{ id }] }).catch(() => undefined);
}

export function setTaskbarProgress(p: number) {
  window.pomotaskDesktop?.setProgress(p);
}

export function openURL(url: string) {
  if (isDesktop()) window.pomotaskDesktop!.openURL(url);
  else window.open(url, '_blank', 'noopener');
}

export async function haptic() {
  if (!isNative()) return;
  const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
  await Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
}

/** Stable 31-bit int id for a string (notification ids must be ints). */
export function intId(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h) || 1;
}
