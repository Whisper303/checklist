'use strict';
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, globalShortcut, Notification } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const db = require('./db');

// 数据目录固定为 %APPDATA%/desktop-todo-widget（开发与打包后一致）
app.setPath('userData', path.join(app.getPath('appData'), 'desktop-todo-widget'));

const dataFile = () => path.join(app.getPath('userData'), 'todos.json');
const boundsFile = () => path.join(app.getPath('userData'), 'bounds.json');

// 崩溃/异常写入 error.log，方便用户反馈时定位
function logError(e) {
  try {
    fs.writeFileSync(path.join(__dirname, 'error.log'),
      new Date().toISOString() + '\n' + ((e && e.stack) || String(e)) + '\n');
  } catch (_) {}
}
process.on('uncaughtException', logError);
process.on('unhandledRejection', logError);

let win = null;
let windowLevel = 'top';
let lastBottomAt = 0;
let saveTimer = null;
let pendingState = null;
let collapsed = false;        // 是否处于悬浮球收起态
let expandedBounds = null;    // 收起前保存的展开态位置尺寸
let dbReady = false;          // 轻量 MySQL 是否可用（不可用时回退本地 JSON）
let saveChain = Promise.resolve(); // 串行化数据库写入
let tray = null;
let isQuitting = false;

const LEVELS = ['top', 'normal', 'bottom'];
const STEPS = [10, 20, 25, 50];
const BALL = 84; // 悬浮球窗口边长（10px 透明阴影边 + 64px 圆球）
const EXP_MIN_W = 380, EXP_MIN_H = 240;

const defaultState = () => ({
  seeded: false,
  items: [],
  settings: { windowLevel: 'top', step: 25, sidebarEnabled: false, autoLaunch: false, collapsed: false, ball: null }
});

const DEMO_TEXTS = {
  demo1: '点左侧圆圈打勾，整条文字会被划去，然后移入「已完成」',
  demo2: '点右侧细条进度条分段设置进度，点满自动完成；这是一条很长的演示文字，超出两行后会自动折叠，点击文字可以展开看全文',
  demo3: '按住顶部标题栏可以拖动窗口，位置会自动记住'
};

function seedIfFirstRun(state) {
  if (state.seeded) return state;
  state.seeded = true;
  state.items = [
    { id: 'demo1', text: DEMO_TEXTS.demo1, progress: 40, done: false },
    { id: 'demo2', text: DEMO_TEXTS.demo2, progress: 80, done: false },
    { id: 'demo3', text: DEMO_TEXTS.demo3, progress: 100, done: true }
  ];
  return state;
}

// 旧版本数据迁移：alwaysOnTop 布尔 → windowLevel；进度 0-5 格 → 百分比
function migrate(state) {
  const s = state.settings || {};
  if (typeof s.alwaysOnTop === 'boolean') {
    s.windowLevel = s.alwaysOnTop ? 'top' : 'normal';
    delete s.alwaysOnTop;
    for (const it of state.items) {
      if (typeof it.progress === 'number' && it.progress >= 0 && it.progress <= 5) {
        it.progress = Math.round(it.progress * 20);
      }
    }
  }
  if (!LEVELS.includes(s.windowLevel)) s.windowLevel = 'top';
  const step = Number(s.step);
  s.step = STEPS.includes(step) ? step : 25;
  s.sidebarEnabled = !!s.sidebarEnabled;
  s.autoLaunch = !!s.autoLaunch;
  s.collapsed = !!s.collapsed;
  if (!s.ball || typeof s.ball.x !== 'number' || typeof s.ball.y !== 'number') s.ball = null;
  if (!s.ball) s.collapsed = false;
  // 演示条目文案跟随新交互刷新
  for (const it of state.items) {
    if (DEMO_TEXTS[it.id]) it.text = DEMO_TEXTS[it.id];
  }
  state.settings = s;
  return state;
}

function readTodosJson() {
  try {
    const s = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    if (s && Array.isArray(s.items)) return s;
  } catch (e) {}
  return null;
}

// 读取应用状态：优先轻量 MySQL；不可用时退回本地 JSON 文件
async function loadAppState() {
  let raw = null;
  let fromDb = false;
  if (dbReady) {
    try { raw = await db.loadState(); fromDb = true; } catch (e) { logError(e); }
  }
  let migratedFromJson = false;
  if (fromDb) {
    // 数据库还是空的：尝试把旧的 todos.json 数据迁移进来
    if (!raw.seeded && raw.items.length === 0) {
      const legacy = readTodosJson();
      if (legacy && legacy.items.length) { raw = legacy; migratedFromJson = true; }
    }
  } else {
    raw = readTodosJson() || defaultState();
  }
  const wasSeeded = !!raw.seeded;
  const state = migrate(seedIfFirstRun(Object.assign(defaultState(), raw)));
  if (fromDb && (!wasSeeded || migratedFromJson)) {
    try { await db.saveState(state); } catch (e) { logError(e); }
  }
  return state;
}

function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!pendingState) return;
  try {
    fs.writeFileSync(dataFile(), JSON.stringify(pendingState, null, 2));
  } catch (e) {
    console.error('[todo] save failed', e);
  }
  pendingState = null;
}

// 保存状态：DB 可用则串行写库；否则退回本地 JSON（防抖写入）
function queueSave(state) {
  if (dbReady) {
    saveChain = saveChain.then(() => db.saveState(state)).catch(e => logError(e));
    return saveChain;
  }
  pendingState = state;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 300);
  return Promise.resolve();
}

// 默认 4:2（长:宽），旧默认 340×500 视为需要重置
const DEF_W = 560, DEF_H = 280;

function loadBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(boundsFile(), 'utf8'));
    if (typeof b.x === 'number' && typeof b.y === 'number' &&
        typeof b.width === 'number' && typeof b.height === 'number') {
      if (b.width === 340 && b.height === 500) throw new Error('legacy default size');
      const visible = screen.getAllDisplays().some(d => {
        const a = d.workArea;
        return b.x < a.x + a.width - 60 && b.x + b.width > a.x + 60 &&
               b.y < a.y + a.height - 30 && b.y + b.height > a.y + 30;
      });
      if (visible) return { x: b.x, y: b.y, width: b.width, height: b.height };
    }
  } catch (e) {}
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    x: wa.x + wa.width - DEF_W - 48,
    y: wa.y + Math.round((wa.height - DEF_H) / 2),
    width: DEF_W,
    height: DEF_H
  };
}

let boundsSaveTimer = null;
function scheduleSaveBounds() {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
  boundsSaveTimer = setTimeout(saveBoundsNow, 400);
}
function saveBoundsNow() {
  if (!win || win.isDestroyed() || collapsed) return; // 收起时不要用悬浮球的位置覆盖展开态位置
  try { fs.writeFileSync(boundsFile(), JSON.stringify(win.getBounds())); } catch (e) {}
}

// 置底：通过 Win32 把窗口放到桌面图标层之上、普通窗口之下
function runSetBottom() {
  if (!win || win.isDestroyed()) return;
  try {
    const hwnd = process.arch === 'x64'
      ? win.getNativeWindowHandle().readBigUInt64LE(0)
      : win.getNativeWindowHandle().readUInt32LE(0);
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'set-bottom.ps1'), String(hwnd)], (err) => {
      if (err) console.error('[todo] set-bottom failed:', err.message);
    });
  } catch (e) {
    console.error('[todo] set-bottom failed:', e);
  }
}

function applyWindowLevel(level) {
  if (!win || win.isDestroyed()) return;
  if (level === 'top') {
    win.setAlwaysOnTop(true);
  } else {
    win.setAlwaysOnTop(false);
    if (level === 'bottom') runSetBottom();
  }
}

// 收起为悬浮球：记住展开态窗口位置尺寸，缩成小球并强制置顶
function collapseToBall(ballPos) {
  if (!win || win.isDestroyed() || collapsed) return null;
  const eb = win.getBounds();
  expandedBounds = eb;
  try { fs.writeFileSync(boundsFile(), JSON.stringify(eb)); } catch (e) {}
  let bx, by;
  if (ballPos && typeof ballPos.x === 'number' && typeof ballPos.y === 'number') {
    bx = Math.round(ballPos.x); by = Math.round(ballPos.y);
  } else {
    bx = eb.x + eb.width - BALL; // 默认落在原窗口右上角附近
    by = eb.y;
  }
  const wa = screen.getDisplayMatching({ x: bx, y: by, width: BALL, height: BALL }).workArea;
  bx = Math.min(Math.max(bx, wa.x), wa.x + wa.width - BALL);
  by = Math.min(Math.max(by, wa.y), wa.y + wa.height - BALL);
  collapsed = true;
  win.setAlwaysOnTop(true);
  win.setMinimumSize(BALL, BALL);
  win.setBounds({ x: bx, y: by, width: BALL, height: BALL });
  win.show();
  win.focus();
  return { x: bx, y: by };
}

// 单击悬浮球：恢复展开态位置尺寸，并按设置恢复层级
function expandFromBall() {
  if (!win || win.isDestroyed() || !collapsed) return;
  collapsed = false;
  win.setMinimumSize(EXP_MIN_W, EXP_MIN_H);
  win.setBounds(expandedBounds || loadBounds());
  if (windowLevel === 'top') {
    win.setAlwaysOnTop(true);
  } else {
    win.setAlwaysOnTop(false);
    if (windowLevel === 'bottom') runSetBottom();
  }
  win.show();
  win.focus();
}

// 显示主窗口（若在悬浮球状态先展开）
function showMainWindow() {
  if (!win || win.isDestroyed()) return;
  if (collapsed) expandFromBall();
  win.show();
  win.focus();
}

function createTray() {
  if (tray) return;
  tray = new Tray(path.join(__dirname, 'assets', 'icon.ico'));
  tray.setToolTip('桌面待办');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示待办', click: () => showMainWindow() },
    { type: 'separator' },
    { label: '退出', click: () => { isQuitting = true; app.quit(); } }
  ]));
  tray.on('click', () => showMainWindow());
}

async function createWindow(presetState) {
  const state = presetState || await loadAppState();
  windowLevel = state.settings.windowLevel;
  collapsed = !!state.settings.collapsed;
  const initBounds = collapsed
    ? { x: Math.round(state.settings.ball.x), y: Math.round(state.settings.ball.y), width: BALL, height: BALL }
    : loadBounds();

  win = new BrowserWindow({
    ...initBounds,
    minWidth: collapsed ? BALL : EXP_MIN_W,
    minHeight: collapsed ? BALL : EXP_MIN_H,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    resizable: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  if (collapsed) win.setAlwaysOnTop(true);
  else applyWindowLevel(windowLevel);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.once('ready-to-show', () => win.show());
  win.on('moved', scheduleSaveBounds);
  win.on('resized', scheduleSaveBounds);
  // 关闭按钮：隐藏到系统托盘（托盘菜单「退出」才真正退出）
  win.on('close', (e) => {
    flushSave();
    saveBoundsNow();
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
  // 失焦时重申层级：置顶防丢失，置底防被其他窗口拉起；悬浮球始终置顶
  win.on('blur', () => {
    if (!win || win.isDestroyed()) return;
    if (collapsed) { win.setAlwaysOnTop(true); return; }
    if (windowLevel === 'top') win.setAlwaysOnTop(true);
    else if (windowLevel === 'bottom' && Date.now() - lastBottomAt > 1000) {
      lastBottomAt = Date.now();
      runSetBottom();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) showMainWindow();
    else createWindow().catch(logError);
  });

  app.on('before-quit', () => { isQuitting = true; });
  app.on('will-quit', () => {
    try { globalShortcut.unregisterAll(); } catch (e) {}
  });

  app.on('gpu-process-crashed', (e, details) => {
    logError(new Error('GPU 进程崩溃: ' + JSON.stringify(details)));
  });

  app.whenReady().then(async () => {
    try { fs.unlinkSync(path.join(__dirname, 'error.log')); } catch (e) {}
    dbReady = await db.init('checklist').catch(e => { logError(e); return false; });
    const state = await loadAppState();
    if (state.settings.autoLaunch) app.setLoginItemSettings({ openAtLogin: true });
    await createWindow(state);
    createTray();
    try {
      globalShortcut.register('CommandOrControl+Alt+T', () => {
        if (!win || win.isDestroyed()) return;
        if (win.isVisible() && win.isFocused()) { win.hide(); return; }
        showMainWindow();
      });
    } catch (e) { logError(e); }
  });

  ipcMain.handle('state:load', async () => {
    await saveChain;
    return await loadAppState();
  });
  ipcMain.handle('state:save', (e, state) => queueSave(state));
  ipcMain.handle('win:setLevel', (e, level) => {
    if (!LEVELS.includes(level)) return;
    windowLevel = level;
    applyWindowLevel(level);
  });
  ipcMain.handle('win:autoLaunch', (e, v) => {
    app.setLoginItemSettings({ openAtLogin: !!v });
  });
  ipcMain.handle('win:collapse', (e, ballPos) => collapseToBall(ballPos));
  ipcMain.handle('win:expand', () => expandFromBall());
  ipcMain.handle('win:getPosition', () => {
    if (!win || win.isDestroyed()) return [0, 0];
    const b = win.getBounds();
    return [b.x, b.y];
  });
  ipcMain.handle('win:setPosition', (e, x, y) => {
    if (!win || win.isDestroyed()) return;
    win.setPosition(Math.round(x), Math.round(y));
  });
  ipcMain.handle('win:notify', (e, title, body) => {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: String(title || '待办提醒'),
      body: String(body || ''),
      icon: path.join(__dirname, 'assets', 'icon.ico')
    });
    n.on('click', () => showMainWindow());
    n.show();
  });
  ipcMain.on('win:minimize', () => { if (win) win.minimize(); });
  ipcMain.on('win:close', () => { if (win) win.close(); });

  app.on('window-all-closed', () => app.quit());
}
