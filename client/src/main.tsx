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
import { requestNotificationPermission } from '@/platform/bridge';
import { setLanguage } from '@/i18n';
import { settings } from '@/data/store';

async function boot() {
  await loadAll();
  setLanguage(settings().language);
  await loadAuth();
  await initTimer();
  void loadForest();
  void startReminders();
  void startAutoSync();
  void requestNotificationPermission();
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
