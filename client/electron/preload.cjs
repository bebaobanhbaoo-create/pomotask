const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pomotaskDesktop', {
  notify: (title, body) => ipcRenderer.send('notify', title, body),
  setProgress: (p) => ipcRenderer.send('progress', p),
  openURL: (url) => ipcRenderer.send('open-url', url),
});
