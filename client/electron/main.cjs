// Electron shell for Windows: single instance, close-to-tray, system
// notifications, taskbar progress + thumbnail buttons, tray timer menu,
// global quick-add shortcut, compact always-on-top window, launch at login.
const { app, BrowserWindow, Menu, Tray, Notification, ipcMain, nativeImage, shell, globalShortcut, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const MIN_W = 1016;
const MIN_H = 629;
const MINI_W = 300;
const MINI_H = 112;
// First free combination wins (another app may already own one of them).
const QUICK_ADD_CANDIDATES = ['Control+Alt+Space', 'Control+Shift+Space', 'Control+Alt+N'];
let quickAddShortcut = null;
// The app UI is Vietnamese-only.
const L = (viText) => viText;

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
    fs.writeFileSync(stateFile(), JSON.stringify({ ...readState(), ...s }));
  } catch {
    /* ignore */
  }
};

let win = null;
let tray = null;
let quitting = false;
let mini = false;
/** Latest timer state reported by the renderer: { phase, running, display, task }. */
let timer = { phase: 'idle', running: false, display: '', task: '' };

const img = (name) => {
  const p = path.join(__dirname, name);
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
};
const icon = () => img('icon.png');

/** Ask the renderer to do something (start, pause, quick-add…). */
const command = (cmd) => {
  if (!win) return;
  win.webContents.send('command', cmd);
};
const showWindow = () => {
  if (!win) createWindow();
  win.show();
  win.focus();
};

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
  // The title carries the live timer (shown on the taskbar button when labels are on); don't let the page reset it.
  win.on('page-title-updated', (e) => e.preventDefault());
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show();
    updateThumbar();
  });

  if (process.env.POMOTASK_SMOKE) {
    // Smoke test: print what rendered, then quit.
    win.webContents.on('console-message', (_e, _l, msg) => console.log('[renderer]', msg));
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        const text = await win.webContents.executeJavaScript('document.body.innerText.slice(0, 200)');
        console.log('[smoke] rendered:', JSON.stringify(text));
        if (process.env.POMOTASK_SMOKE === 'features') {
          console.log('[smoke] global shortcut:', quickAddShortcut);
          console.log('[smoke] thumbar buttons:', timerButtons().map((b) => b.tooltip).join(' | '));
          command('enterMini');
          await new Promise((r) => setTimeout(r, 1200));
          const b = win.getBounds();
          const miniText = await win.webContents.executeJavaScript("document.querySelector('.mini-window')?.innerText.replace(/\\n/g, ' ')");
          console.log('[smoke] mini window:', b.width + 'x' + b.height, 'alwaysOnTop=' + win.isAlwaysOnTop(), JSON.stringify(miniText));
          command('start');
          await new Promise((r) => setTimeout(r, 2500));
          console.log('[smoke] tray tooltip after start:', JSON.stringify(timer), '| title:', JSON.stringify(win.getTitle()), '| badge:', badgeOn, '| buttons:', timerButtons().map((x) => x.tooltip).join(' | '));
          command('stop');
          await new Promise((r) => setTimeout(r, 600));
          command('exitMini');
          await new Promise((r) => setTimeout(r, 800));
          const nb = win.getBounds();
          console.log('[smoke] after exit mini:', nb.width + 'x' + nb.height, 'alwaysOnTop=' + win.isAlwaysOnTop());
          command('start');
          await new Promise((r) => setTimeout(r, 2500));
          console.log('[smoke] taskbar while running:', JSON.stringify(win.getTitle()), '| badge:', badgeOn);
          if (lastBadgePng) fs.writeFileSync(path.join(app.getPath('temp'), 'pomotask-badge.png'), lastBadgePng);
          command('stop');
          await new Promise((r) => setTimeout(r, 400));
          await win.webContents.executeJavaScript("document.querySelector('.btn.danger')?.click()");
          await new Promise((r) => setTimeout(r, 1500));
          console.log('[smoke] taskbar after stop:', JSON.stringify(win.getTitle()), '| badge:', badgeOn);
        }
        quitting = true;
        app.quit();
      }, 2500);
    });
  }

  const devUrl = process.env.POMOTASK_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  const save = () => {
    if (!win || win.isMinimized() || mini) return;
    if (win.isMaximized()) writeState({ maximized: true });
    else {
      const [width, height] = win.getSize();
      writeState({ width, height, maximized: false });
    }
  };
  win.on('resize', save);
  win.on('moved', () => mini && win && writeState({ miniPos: win.getPosition() }));
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('show', updateThumbar);
  // External links open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------------- compact always-on-top window ----------------

let normalBounds = null;
function setMini(on) {
  if (!win || on === mini) return;
  mini = on;
  if (on) {
    normalBounds = win.getBounds();
    if (win.isMaximized()) win.unmaximize();
    win.setMinimumSize(MINI_W, MINI_H);
    const { workArea } = screen.getDisplayMatching(win.getBounds());
    const pos = readState().miniPos;
    const [x, y] = pos ?? [workArea.x + workArea.width - MINI_W - 24, workArea.y + 24];
    win.setBounds({ x, y, width: MINI_W, height: MINI_H });
    win.setAlwaysOnTop(true, 'floating');
    win.setSkipTaskbar(false);
  } else {
    win.setAlwaysOnTop(false);
    win.setMinimumSize(MIN_W, MIN_H);
    if (normalBounds) win.setBounds(normalBounds);
  }
  win.show();
  buildTrayMenu();
}

// ---------------- taskbar thumbnail buttons + tray ----------------

function timerButtons() {
  const { phase, running } = timer;
  const active = phase !== 'idle';
  const isBreak = phase === 'shortBreak' || phase === 'longBreak';
  const primary =
    phase === 'idle'
      ? { tooltip: L('Bắt đầu tập trung'), icon: img('thumb-play.png'), click: () => command('start') }
      : phase === 'workDone'
        ? { tooltip: L('Bắt đầu nghỉ'), icon: img('thumb-play.png'), click: () => command('startBreak') }
        : running
          ? { tooltip: L('Tạm dừng'), icon: img('thumb-pause.png'), click: () => command('pause') }
          : { tooltip: L('Tiếp tục'), icon: img('thumb-play.png'), click: () => command('resume') };
  const secondary = active
    ? isBreak || phase === 'workDone'
      ? { tooltip: L('Bỏ qua nghỉ'), icon: img('thumb-skip.png'), click: () => command('skipBreak') }
      : { tooltip: L('Dừng'), icon: img('thumb-stop.png'), click: () => command('stop') }
    : null;
  return secondary ? [primary, secondary] : [primary];
}

function updateThumbar() {
  if (!win || process.platform !== 'win32') return;
  try {
    win.setThumbarButtons(timerButtons());
  } catch {
    /* window not ready */
  }
}

function buildTrayMenu() {
  if (!tray) return;
  const { phase, running, display, task } = timer;
  const label = phase === 'idle' ? '' : `${display}${task ? ' · ' + task : ''}`;
  tray.setToolTip(label ? `Pomotask – ${label}` : 'Pomotask');
  const items = [];
  if (label) items.push({ label, enabled: false }, { type: 'separator' });
  for (const b of timerButtons()) items.push({ label: b.tooltip, click: b.click });
  items.push(
    { label: L('Thêm nhiệm vụ…'), accelerator: quickAddShortcut ?? undefined, click: () => { showWindow(); command('quickAdd'); } },
    { type: 'separator' },
    { label: mini ? L('Thoát cửa sổ mini') : L('Cửa sổ mini'), click: () => command(mini ? 'exitMini' : 'enterMini') },
    { label: L('Mở Pomotask'), click: showWindow },
    { type: 'separator' },
    { label: L('Thoát'), click: () => { quitting = true; app.quit(); } },
  );
  tray.setContextMenu(Menu.buildFromTemplate(items));
  void running;
}

function createTray() {
  tray = new Tray(icon().resize({ width: 16, height: 16 }));
  tray.on('click', showWindow);
  buildTrayMenu();
}

// ---------------- IPC from the renderer ----------------

ipcMain.on('notify', (_e, title, body) => {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(title), body: String(body), icon: icon(), silent: true });
  n.on('click', showWindow);
  n.show();
});
ipcMain.on('progress', (_e, p) => win && win.setProgressBar(typeof p === 'number' ? p : -1));
ipcMain.on('open-url', (_e, url) => /^https?:/.test(url) && shell.openExternal(url));
ipcMain.on('mini-mode', (_e, on) => setMini(!!on));
ipcMain.handle('quick-add-shortcut', () => quickAddShortcut);
ipcMain.on('launch-at-login', (_e, on) => {
  if (!app.isPackaged) return; // only meaningful for the installed app
  app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
});
ipcMain.on('timer-state', (_e, s) => {
  if (!s || typeof s !== 'object') return;
  const changed = s.phase !== timer.phase || s.running !== timer.running;
  timer = { phase: String(s.phase), running: !!s.running, display: String(s.display ?? ''), task: String(s.task ?? '').slice(0, 60) };
  if (changed) updateThumbar();
  buildTrayMenu();
  if (win && !mini) {
    const title = timer.phase === 'idle' ? 'Pomotask' : `${timer.display}${timer.task ? ' · ' + timer.task : ''} – Pomotask`;
    if (win.getTitle() !== title) win.setTitle(title);
  }
});
/** Remaining minutes as images: overlay on the taskbar button + the tray icon, visible without hovering. */
let badgeOn = false;
let lastBadgePng = null; // smoke test only
// 32px PNGs as 16-DIP images at 2x, so they stay sharp on high-DPI screens.
const fromDataURL = (u) =>
  typeof u === 'string' && u.startsWith('data:image/png;base64,') && u.length < 200000
    ? nativeImage.createFromBuffer(Buffer.from(u.slice(22), 'base64'), { scaleFactor: 2 })
    : null;
ipcMain.on('badge', (_e, b) => {
  const overlay = b && fromDataURL(b.overlay);
  const trayImg = b && fromDataURL(b.tray);
  badgeOn = !!overlay;
  if (overlay && process.env.POMOTASK_SMOKE) lastBadgePng = overlay.toPNG({ scaleFactor: 2 });
  if (win && process.platform === 'win32') win.setOverlayIcon(overlay, overlay ? String(b.description || '').slice(0, 60) : '');
  if (tray) tray.setImage(trayImg || icon().resize({ width: 16, height: 16 }));
});

// ---------------- app lifecycle ----------------

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    app.setAppUserModelId('app.pomotask.desktop');
    createWindow();
    createTray();
    // Quick add from anywhere in Windows.
    const onQuickAdd = () => {
      if (mini) setMini(false);
      showWindow();
      command('quickAdd');
    };
    for (const acc of QUICK_ADD_CANDIDATES) {
      try {
        if (globalShortcut.register(acc, onQuickAdd)) {
          quickAddShortcut = acc;
          break;
        }
      } catch {
        /* invalid or taken */
      }
    }
    buildTrayMenu();
  });
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', () => {
    /* keep running in tray */
  });
}
