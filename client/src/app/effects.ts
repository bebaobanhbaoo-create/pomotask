/** Actions with user-visible side effects (sound, sunlight, notifications). */
import { completeTask, deleteTask } from '@/data/actions';
import { settings, useData } from '@/data/store';
import { playComplete } from '@/audio/sounds';
import { sunlight } from '@/forest/forestStore';
import { detachTask } from '@/timer/timerStore';
import { cancelNotification, haptic, intId, notify, scheduleNotification } from '@/platform/bridge';
import { getMeta, setMeta } from '@/data/db';
import { pushEnabled, schedulePush, usePush } from '@/platform/webpush';
import { TASK_SUN } from '@/core/forest';
import { t } from '@/i18n';
import type { ID } from '@/core/types';

export async function completeTaskFx(id: ID) {
  if (settings().playCompleteSound) playComplete(settings().alarmVolume);
  void haptic();
  await completeTask(id);
  await sunlight('task', TASK_SUN, `task-${id}`);
  await detachTask(id);
}

export async function deleteTaskFx(id: ID, mode: 'current' | 'series') {
  await deleteTask(id, mode);
  await detachTask(id);
}

// ---------------- reminders ----------------

let lastCheck = 0;
const scheduled = new Set<number>();

/** In-app reminder loop (desktop/web) + OS-scheduled reminders (iOS). */
export async function startReminders() {
  lastCheck = await getMeta<number>('reminderCheck', Date.now());
  const check = async () => {
    const now = Date.now();
    const tasks = Object.values(useData.getState().tasks);
    for (const task of tasks) {
      if (task.deleted || task.completed || !task.reminderAt) continue;
      // With web push on, the server already delivers the reminder.
      if (task.reminderAt > lastCheck && task.reminderAt <= now && !pushEnabled()) notify(t('reminder_title'), task.name);
    }
    lastCheck = now;
    await setMeta('reminderCheck', now);
  };
  void check();
  setInterval(() => void check(), 20_000);

  const reschedule = () => {
    const want = new Map<number, { at: number; name: string }>();
    for (const task of Object.values(useData.getState().tasks)) {
      if (!task.deleted && !task.completed && task.reminderAt && task.reminderAt > Date.now()) want.set(intId(task.id), { at: task.reminderAt, name: task.name });
    }
    for (const id of scheduled) if (!want.has(id)) void cancelNotification(id);
    scheduled.clear();
    for (const [id, r] of want) {
      scheduled.add(id);
      void scheduleNotification(id, r.at, t('reminder_title'), r.name);
    }
    // Home-screen web app: the server sends the reminder as a push notification.
    const horizon = Date.now() + 60 * 86_400_000;
    const jobs = Object.values(useData.getState().tasks)
      .filter((x) => !x.deleted && !x.completed && x.reminderAt && x.reminderAt > Date.now() && x.reminderAt < horizon)
      .sort((a, b) => a.reminderAt! - b.reminderAt!)
      .slice(0, 500)
      .map((x) => ({ key: `rem:${x.id}`, at: x.reminderAt!, title: t('reminder_title'), body: x.name }));
    void schedulePush('rem:', jobs);
  };
  usePush.subscribe(() => reschedule());
  let timer: ReturnType<typeof setTimeout> | undefined;
  useData.subscribe((s, prev) => {
    if (s.tasks === prev.tasks) return;
    clearTimeout(timer);
    timer = setTimeout(reschedule, 1000);
  });
  reschedule();
}
