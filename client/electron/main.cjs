// Electron shell for Windows: single instance, close-to-tray, system
// notifications, taskbar progress, remembered window size.
const { app, BrowserWindow, Menu, Tray, Notification, ipcMain, nativeImage, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const MIN_W = 1016;
const MIN_H = 629;
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    return {};
  }
};
const writeState = (s) => {
  try {
    fs.writeFileSync(stateFile(), JSON.stringify(s));
  } catch {
    /* ignore */
  }
};

let win = null;
let tray = null;
let quitting = false;

const iconPath = path.join(__dirname, 'icon.png');
const icon = () => (fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty());

function createWindow() {
  const st = readState();
  win = new BrowserWindow({
    width: Math.max(st.width || 1216, MIN_W),
    height: Math.max(st.height || 759, MIN_H),
    minWidth: MIN_W,
    minHeight: MIN_H,
    show: false,
    icon: icon(),
    title: 'Pomotask',
    backgroundColor: '#f4f4f6',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());

  if (process.env.POMOTASK_SMOKE) {
    // Smoke test: print what rendered, then quit.
    win.webContents.on('console-message', (_e, _l, msg) => console.log('[renderer]', msg));
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        const text = await win.webContents.executeJavaScript('document.body.innerText.slice(0, 200)');
        console.log('[smoke] rendered:', JSON.stringify(text));
        quitting = true;
        app.quit();
      }, 2500);
    });
  }

  const devUrl = process.env.POMOTASK_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  const save = () => {
    if (!win || win.isMinimized()) return;
    if (win.isMaximized()) writeState({ ...readState(), maximized: true });
    else {
      const [width, height] = win.getSize();
      writeState({ width, height, maximized: false });
    }
  };
  win.on('resize', save);
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  // External links open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function createTray() {
  tray = new Tray(icon().resize({ width: 16, height: 16 }));
  tray.setToolTip('Pomotask');
  tray.on('click', () => {
    if (!win) createWindow();
    win.show();
    win.focus();
  });
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: app.getLocale().startsWith('vi') ? 'Mở Pomotask' : 'Open Pomotask', click: () => win && win.show() },
      { type: 'separator' },
      {
        label: app.getLocale().startsWith('vi') ? 'Thoát' : 'Quit',
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
}

ipcMain.on('notify', (_e, title, body) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(title), body: String(body), icon: icon(), silent: true });
  n.on('click', () => win && (win.show(), win.focus()));
  n.show();
});
ipcMain.on('progress', (_e, p) => win && win.setProgressBar(typeof p === 'number' ? p : -1));
ipcMain.on('open-url', (_e, url) => /^https?:/.test(url) && shell.openExternal(url));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) {
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('app.pomotask.desktop');
    createWindow();
    createTray();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('window-all-closed', () => {
    /* keep running in tray */
  });
}
