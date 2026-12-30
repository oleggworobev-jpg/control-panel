// Виджет панели управления: небольшое окно на рабочем столе (под всеми окнами),
// без рамки и логов. Управление — кнопками, полная версия открывается в браузере.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFile, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'widget.json');
const ICON = path.join(ROOT, 'control-panel.ico');
const PANEL_URL = 'http://localhost:4400';
const WIDTH = 400;
const HEIGHT = 204;
const TASK_NAME = 'ControlPanelWidget';

let win = null;
let tray = null;
let isQuitting = false;

// ---------- Win32: отправка окна в самый низ z-порядка ----------
let SetWindowPos = null;
if (process.platform === 'win32') {
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    SetWindowPos = user32.func('bool __stdcall SetWindowPos(intptr_t hWnd, intptr_t hWndInsertAfter, int x, int y, int cx, int cy, uint32_t uFlags)');
  } catch (e) {
    console.error('Не удалось загрузить user32 через koffi:', e.message);
  }
}

function sendToBottom() {
  if (!win || win.isDestroyed() || !SetWindowPos) return;
  try {
    const buf = win.getNativeWindowHandle();
    const hwnd = buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
    const HWND_BOTTOM = 1; // (HWND)1 — низ z-порядка; -2 — это HWND_NOTOPMOST
    const SWP_NOSIZE = 0x0001;
    const SWP_NOMOVE = 0x0002;
    const SWP_NOACTIVATE = 0x0010;
    const SWP_NOOWNERZORDER = 0x0200;
    SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
  } catch {}
}

// ---------- позиция ----------
function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveState(patch) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const next = { ...loadState(), ...patch };
    fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2), 'utf8');
  } catch {}
}

function clampToDisplay(x, y) {
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const a = d.workArea;
    return x + WIDTH > a.x + 20 && x < a.x + a.width - 20 && y + HEIGHT > a.y + 20 && y < a.y + a.height - 20;
  });
  if (visible) return { x: Math.round(x), y: Math.round(y) };
  const a = screen.getPrimaryDisplay().workArea;
  return { x: Math.round(a.x + a.width - WIDTH - 24), y: Math.round(a.y + a.height - HEIGHT - 24) };
}

// ---------- автозапуск ----------
function widgetAutostartEnabled() {
  try {
    execFileSync('schtasks', ['/Query', '/TN', TASK_NAME], { windowsHide: true, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function setWidgetAutostart(enabled) {
  const script = path.join(ROOT, 'scripts', enabled ? 'install-widget-autostart.ps1' : 'remove-widget-autostart.ps1');
  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true }, () => refreshTrayMenu());
}

function refreshTrayMenu() {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'Открыть полную панель', click: () => shell.openExternal(PANEL_URL) },
    { type: 'separator' },
    {
      label: 'Показать виджет',
      click: () => {
        if (!win) return;
        win.showInactive();
        sendToBottom();
      },
    },
    {
      label: 'Автозапуск виджета',
      type: 'checkbox',
      checked: widgetAutostartEnabled(),
      click: (item) => setWidgetAutostart(item.checked),
    },
    { type: 'separator' },
    {
      label: 'Выход',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

// ---------- окно ----------
function createWindow() {
  const saved = loadState();
  const primary = screen.getPrimaryDisplay().workArea;
  const defX = primary.x + primary.width - WIDTH - 24;
  const defY = primary.y + primary.height - HEIGHT - 24;
  const pos = typeof saved.x === 'number' && typeof saved.y === 'number' ? clampToDisplay(saved.x, saved.y) : { x: defX, y: defY };

  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    x: pos.x,
    y: pos.y,
    useContentSize: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    hasShadow: false,
    show: false,
    title: 'Панель управления',
    icon: ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  win.loadURL(`${PANEL_URL}/?widget=1`);

  win.once('ready-to-show', () => {
    win.showInactive();
    sendToBottom();
  });

  win.on('blur', () => sendToBottom());
  win.on('show', () => sendToBottom());

  // Win+D и «свернуть всё»: не даём виджету исчезнуть с рабочего стола
  win.on('minimize', () => {
    setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      win.restore();
      win.showInactive();
      sendToBottom();
    }, 30);
  });

  // Alt+F4 / закрытие — прячем в трей, а не завершаем
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  // Запоминаем позицию (с дебаунсом)
  let moveTimer = null;
  win.on('move', () => {
    if (moveTimer) clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      if (!win || win.isDestroyed()) return;
      const [x, y] = win.getPosition();
      saveState({ x, y });
    }, 400);
  });

  // Держим окно внизу z-порядка, когда оно не в фокусе
  setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (!win.isFocused()) sendToBottom();
  }, 500);
}

function createTray() {
  try {
    let img = nativeImage.createFromPath(ICON);
    if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('Панель управления проектами');
    tray.on('double-click', () => shell.openExternal(PANEL_URL));
    refreshTrayMenu();
  } catch (e) {
    console.error('Не удалось создать иконку в трее:', e.message);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.showInactive();
      sendToBottom();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    createTray();
  });

  ipcMain.on('widget:open-panel', () => {
    shell.openExternal(PANEL_URL + '/');
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('window-all-closed', () => {
    // живём в трее
  });
}
