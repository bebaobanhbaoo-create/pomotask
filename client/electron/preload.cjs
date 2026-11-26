const { contextBridge, ipcRenderer } = require('electron');

const COMMANDS = new Set(['start', 'pause', 'resume', 'stop', 'startBreak', 'skipBreak', 'quickAdd', 'enterMini', 'exitMini']);

contextBridge.exposeInMainWorld('pomotaskDesktop', {
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  setProgress: (p) => ipcRenderer.send('progress', p),
  openURL: (url) => ipcRenderer.send('open-url', url),
  setMiniMode: (on) => ipcRenderer.send('mini-mode', !!on),
  setLaunchAtLogin: (on) => ipcRenderer.send('launch-at-login', !!on),
  timerState: (s) => ipcRenderer.send('timer-state', s),
  getQuickAddShortcut: () => ipcRenderer.invoke('quick-add-shortcut'),
  setBadge: (b) => ipcRenderer.send('badge', b),
  onCommand: (cb) => {
    ipcRenderer.on('command', (_e, cmd) => {
      if (COMMANDS.has(cmd)) cb(cmd);
    });
  },
});
