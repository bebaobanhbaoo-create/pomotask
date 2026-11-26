import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/styles.css';
import App from './App';
import { loadAll } from '@/data/store';
import { loadAuth } from '@/data/api';
import { startAutoSync } from '@/data/sync';
import { initTimer } from '@/timer/timerStore';
import { loadPet } from '@/pet/petStore';
import { startReminders } from '@/app/effects';
import { isDesktop, requestNotificationPermission } from '@/platform/bridge';
import { initPush } from '@/platform/webpush';
import { checkForUpdate } from '@/app/updates';
import { initStrictMode } from '@/timer/strict';
import { initDesktop } from '@/app/desktop';
async function boot() {
  await loadAll();
  await loadAuth();
  await initPush();
  await initTimer();
  initStrictMode();
  initDesktop();
  void loadPet();
  void startReminders();
  void startAutoSync();
  void checkForUpdate();
  // Desktop/native ask right away; the web app asks from the Settings toggle (iOS needs a tap).
  if (isDesktop()) void requestNotificationPermission();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !import.meta.env.DEV) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

// The taskbar companion runs in its own window: no database, no sync, IPC only.
if (location.hash === '#pet') {
  void import('@/ui/pet/TaskbarPet').then((m) => m.mountTaskbarPet());
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  void boot();
}
