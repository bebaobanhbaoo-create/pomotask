/**
 * Windows integration: react to commands from the tray, taskbar buttons and the
 * global quick-add shortcut, and report the timer state back to the shell.
 */
import * as M from '@/core/timer';
import { formatClock } from '@/core/dates';
import { isDesktop, setLaunchAtLogin, setMiniMode, type DesktopCommand } from '@/platform/bridge';
import { settings, updateSettings, useData } from '@/data/store';
import type { PetId } from '@/core/pet/config';
import { pauseTimer, resumeTimer, skipBreak, startBreak, startFocus, useTimer } from '@/timer/timerStore';
import { askStop } from '@/ui/TimerScreen';
import { useUI } from './ui';
import { badgeFor, drawBadge } from './taskbarBadge';

import { usePet } from '@/pet/petStore';
import { setTaskbarPet } from '@/platform/bridge';

function run(cmd: DesktopCommand) {
  switch (cmd) {
    case 'start':
      return void startFocus();
    case 'pause':
      return void pauseTimer();
    case 'resume':
      return void resumeTimer();
    case 'stop':
      return void askStop();
    case 'startBreak':
      return void startBreak();
    case 'skipBreak':
      return void skipBreak();
    case 'enterMini':
      useUI.setState({ miniMode: true, timerOpen: false });
      return setMiniMode(true);
    case 'exitMini':
      useUI.setState({ miniMode: false });
      return setMiniMode(false);
    case 'petHidden':
      return void updateSettings({ taskbarPet: false });
    case 'quickAdd': {
      useUI.setState({ miniMode: false, timerOpen: false, modal: null, paletteOpen: false });
      setMiniMode(false);
      // The list may need a frame to render after leaving the timer/mini view.
      setTimeout(() => document.querySelector<HTMLInputElement>('.add-task input')?.focus(), 80);
      return;
    }
  }
}

export function initDesktop() {
  const d = window.pomotaskDesktop;
  if (!isDesktop() || !d) return;
  d.onCommand(run);
  // Report the timer to the tray tooltip and taskbar buttons (once a second is plenty).
  let last = '';
  let lastBadge = '';
  let lastPet = '';
  setInterval(() => {
    const { s } = useTimer.getState();
    const task = s.taskId ? (useData.getState().tasks[s.taskId]?.name ?? '') : '';
    const state = { phase: s.phase, running: s.running, display: formatClock(M.display(s, Date.now())), task };
    const sig = JSON.stringify(state);
    if (sig !== last) {
      last = sig;
      d.timerState(state);
    }
    // Remaining minutes on the taskbar button and tray icon (redrawn only when the number/colour changes).
    const b = badgeFor(s.phase, s.running, M.display(s, Date.now()), !(s.mode === 'stopwatch' && s.phase === 'work'));
    const bsig = b ? b.text + b.color : '';
    if (bsig !== lastBadge && d.setBadge) {
      lastBadge = bsig;
      d.setBadge(b ? { overlay: drawBadge(b, 32), tray: drawBadge(b, 32), description: state.display } : { overlay: null, tray: null, description: '' });
    }
    // The taskbar stage mirrors the timer and every pet on show.
    if (d.setPetState) {
      const { col, care } = usePet.getState();
      const chosen = settings().taskbarPets.filter((id) => col.pets.includes(id as PetId));
      const ids = (chosen.length ? chosen : [col.activePet]) as PetId[];
      const next = {
        ...state,
        // The active pet carries the clock; if it is not on the stage, the first one does.
        pets: ids.map((id, i) => ({
          id,
          stage: care.pets[id]?.level ?? 0,
          skin: !!col.skinOn[id],
          hungry: (care.pets[id]?.hunger ?? 100) < 25,
          lead: id === col.activePet || (i === 0 && !ids.includes(col.activePet)),
        })),
        bg: settings().taskbarStageBg,
      };
      const psig = JSON.stringify(next);
      if (psig !== lastPet) {
        lastPet = psig;
        d.setPetState(next);
      }
    }
  }, 1000);
  let petSig: string | null = null;
  const syncPetWindow = () => {
    const st = settings();
    // Turning the whole pet feature off hides its switch, so the stage has to
    // follow the feature as well as its own setting or it would be stranded
    // on the taskbar with nothing left in Settings to close it.
    const on = st.featurePet && st.taskbarPet;
    const sig = JSON.stringify([on, st.taskbarStageWidth, st.taskbarStageRight]);
    if (sig !== petSig) {
      petSig = sig;
      setTaskbarPet(on, { width: st.taskbarStageWidth, right: st.taskbarStageRight });
    }
  };
  useData.subscribe(syncPetWindow);
  syncPetWindow();
  // Keep the Windows login item in sync with the setting, and the setting in
  // sync with Windows: a reinstall moves the executable and a cleanup tool can
  // drop the entry, so what the switch shows has to be the real state.
  let launch: boolean | null = null;
  const applyLaunch = async (wanted: boolean) => {
    launch = wanted;
    const real = await setLaunchAtLogin(wanted);
    if (real !== wanted && settings().launchAtLogin === wanted) {
      launch = real;
      await updateSettings({ launchAtLogin: real });
    }
  };
  useData.subscribe(() => {
    const v = settings().launchAtLogin;
    if (v !== launch) void applyLaunch(v);
  });
  void applyLaunch(settings().launchAtLogin);
}
