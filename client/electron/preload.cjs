const { contextBridge, ipcRenderer } = require('electron');

const PET_ACTIONS = new Set(['toggle', 'open', 'menu']);
const COMMANDS = new Set(['start', 'pause', 'resume', 'stop', 'startBreak', 'skipBreak', 'quickAdd', 'enterMini', 'exitMini', 'petHidden']);

contextBridge.exposeInMainWorld('pomotaskDesktop', {
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  setProgress: (p) => ipcRenderer.send('progress', p),
  openURL: (url) => ipcRenderer.send('open-url', url),
  setMiniMode: (on) => ipcRenderer.send('mini-mode', !!on),
  setLaunchAtLogin: (on) => ipcRenderer.invoke('launch-at-login', !!on),
  timerState: (s) => ipcRenderer.send('timer-state', s),
  getQuickAddShortcut: () => ipcRenderer.invoke('quick-add-shortcut'),
  setBadge: (b) => ipcRenderer.send('badge', b),
  setTaskbarPet: (on, layout) => ipcRenderer.send('taskbar-pet', !!on, layout),
  setPetState: (s) => ipcRenderer.send('pet-state', s),
  petReady: () => ipcRenderer.send('pet-ready'),
  petInteractive: (on) => ipcRenderer.send('pet-interactive', !!on),
  petAction: (cmd) => PET_ACTIONS.has(cmd) && ipcRenderer.send('pet-action', cmd),
  onPetState: (cb) => ipcRenderer.on('pet-state', (_e, s) => cb(s)),
  onCommand: (cb) => {
    ipcRenderer.on('command', (_e, cmd) => {
      if (COMMANDS.has(cmd)) cb(cmd);
    });
  },
});
