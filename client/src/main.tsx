import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/ui/styles.css';
import App from './App';
import { loadAll } from '@/data/store';
import { loadAuth } from '@/data/api';
import { startAutoSync } from '@/data/sync';
import { initTimer } from '@/timer/timerStore';
import { loadForest } from '@/forest/forestStore';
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
  void loadForest();
  void startReminders();
  void startAutoSync();
  void checkForUpdate();
  // Desktop/native ask right away; the web app asks from the Settings toggle (iOS needs a tap).
  if (isDesktop()) void requestNotificationPermission();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !import.meta.env.DEV) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
void boot();
