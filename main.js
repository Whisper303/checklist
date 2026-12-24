'use strict';
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const SMOKE = process.argv.includes('--smoke');

// 数据目录固定为 %APPDATA%/desktop-todo-widget（开发与打包后一致）
if (SMOKE) {
  app.setPath('userData', path.join(os.tmpdir(), 'todo-smoke-data'));
} else {
  app.setPath('userData', path.join(app.getPath('appData'), 'desktop-todo-widget'));
}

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

const LEVELS = ['top', 'normal', 'bottom'];
const STEPS = [10, 20, 25, 50];

const defaultState = () => ({
  seeded: false,
  items: [],
  settings: { windowLevel: 'top', step: 25, sidebarEnabled: false, autoLaunch: false }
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
  // 演示条目文案跟随新交互刷新
  for (const it of state.items) {
    if (DEMO_TEXTS[it.id]) it.text = DEMO_TEXTS[it.id];
  }
  state.settings = s;
  return state;
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    return migrate(seedIfFirstRun(Object.assign(defaultState(), s)));
  } catch (e) {
    return migrate(seedIfFirstRun(defaultState()));
  }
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

function saveState(state) {
  pendingState = state;
  if (SMOKE) { flushSave(); return; } // smoke 模式立即落盘，避免自测时序竞争
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 300);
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
  if (!win || win.isDestroyed()) return;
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

function createWindow() {
  const state = loadState();
  windowLevel = state.settings.windowLevel;

  win = new BrowserWindow({
    ...loadBounds(),
    minWidth: 380,
    minHeight: 240,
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

  applyWindowLevel(windowLevel);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.once('ready-to-show', () => win.show());
  win.on('moved', scheduleSaveBounds);
  win.on('resized', scheduleSaveBounds);
  win.on('close', () => { flushSave(); saveBoundsNow(); });
  win.on('closed', () => { win = null; });
  // 失焦时重申层级：置顶防丢失，置底防被其他窗口拉起
  win.on('blur', () => {
    if (!win || win.isDestroyed()) return;
    if (windowLevel === 'top') win.setAlwaysOnTop(true);
    else if (windowLevel === 'bottom' && Date.now() - lastBottomAt > 1000) {
      lastBottomAt = Date.now();
      runSetBottom();
    }
  });

  if (SMOKE) runSmoke();
}

async function runSmoke() {
  win.webContents.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        const results = await win.webContents.executeJavaScript(`(async () => {
          const $ = s => document.querySelector(s);
          const $$ = s => document.querySelectorAll(s);
          const sleep = ms => new Promise(res => setTimeout(res, ms));
          const r = [];
          const t = (name, cond) => r.push([name, !!cond]);
          const clickBar = async (card, frac) => {
            const bar = card.querySelector('.pbar');
            const b = bar.getBoundingClientRect();
            bar.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: b.left + b.width * frac, clientY: b.top + 3 }));
            await sleep(100);
          };

          t('标题为「待办事项」', $('.title').textContent.trim() === '待办事项');
          t('标题字号加大到18px', getComputedStyle($('.title')).fontSize === '18px');
          t('初始活跃 2 条', $$('.list .card').length === 2);
          t('已完成 1 条', $$('#done-list .card').length === 1);
          t('已完成有划掉样式', $$('#done-list .card')[0].classList.contains('done'));
          t('进度条为细条状', (() => { const b = $$('.list .card')[0].querySelector('.pbar'); return b && b.offsetHeight <= 12; })());

          const input = $('#new-text');
          input.value = '测试条目-超长文字验证自动折叠显示省略'.repeat(4);
          $('#btn-add').click();
          await sleep(100);
          t('新增后活跃 3 条', $$('.list .card').length === 3);
          const hs = [...$$('.list .card')].map(c => c.offsetHeight);
          t('所有卡片高度一致', Math.max(...hs) === Math.min(...hs));
          t('超长文字被折叠', (() => {
            const el = $$('.list .card')[0].querySelector('.text');
            return el.scrollHeight > el.clientHeight + 4;
          })());

          await clickBar($$('.list .card')[0], 0.65);
          t('步长25%点第3段=75%', $$('.list .card')[0].querySelector('.pbar-fill').style.width === '75%');
          await clickBar($$('.list .card')[0], 0.55);
          t('点已满段回退到50%', $$('.list .card')[0].querySelector('.pbar-fill').style.width === '50%');
          await clickBar($$('.list .card')[0], 0.95);
          await sleep(800);
          t('点满自动完成并移出列表', $$('.list .card').length === 2);

          $('#btn-done').click();
          await sleep(350);
          const pr = $('#done-panel').getBoundingClientRect();
          const wr = $('.widget').getBoundingClientRect();
          t('已完成面板全页覆盖', Math.abs(pr.width - wr.width) <= 2 && Math.abs(pr.height - wr.height) <= 2);
          t('已完成共 2 条', $$('#done-list .card').length === 2);

          $('#done-list .card .check').click();
          await sleep(100);
          t('恢复后活跃 3 条', $$('.list .card').length === 3);
          $('#btn-panel-close').click();
          await sleep(100);

          $('#btn-settings').click();
          await sleep(80);
          $('#seg-level button[data-v="bottom"]').click();
          await sleep(1000);
          let st = await window.todoAPI.load();
          t('窗口层级可设为置底', st.settings.windowLevel === 'bottom');
          $('#seg-level button[data-v="top"]').click();
          await sleep(300);
          st = await window.todoAPI.load();
          t('窗口层级切回置顶', st.settings.windowLevel === 'top');
          $('#seg-step button[data-v="50"]').click();
          await sleep(100);
          await clickBar($$('.list .card')[0], 0.3);
          t('步长改50%后点第1段=50%', $$('.list .card')[0].querySelector('.pbar-fill').style.width === '50%');
          $('#seg-step button[data-v="25"]').click();
          await sleep(100);
          $('#set-side').click();
          await sleep(100);
          t('折叠栏开启（停靠模式）', document.body.classList.contains('mode-docked') && $('#done-panel').classList.contains('open'));
          $('#set-side').click();
          await sleep(100);
          t('折叠栏关闭（浮层模式）', document.body.classList.contains('mode-overlay'));
          $('#btn-settings').click();
          await sleep(80);

          const delBtn = $$('.list .card')[1].querySelector('.del');
          delBtn.click();
          await sleep(60);
          t('删除需二次确认', delBtn.classList.contains('armed'));
          delBtn.click();
          await sleep(100);
          t('二次点击后删除', $$('.list .card').length === 2);

          await sleep(450);
          const saved = await window.todoAPI.load();
          t('状态已持久化', saved.items.length === 3 && saved.settings.step === 25);
          return r;
        })()`);
        console.log('SMOKE_RESULTS ' + JSON.stringify(results));
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(__dirname, 'smoke.png'), img.toPNG());
        console.log('SMOKE_OK');
      } catch (e) {
        console.error('SMOKE_FAIL', e);
      }
      app.quit();
    }, 800);
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win && !win.isDestroyed()) { win.show(); win.focus(); }
    else createWindow();
  });

  app.on('gpu-process-crashed', (e, details) => {
    logError(new Error('GPU 进程崩溃: ' + JSON.stringify(details)));
  });

  app.whenReady().then(() => {
    try { fs.unlinkSync(path.join(__dirname, 'error.log')); } catch (e) {}
    createWindow();
    if (!SMOKE) {
      const state = loadState();
      if (state.settings.autoLaunch) app.setLoginItemSettings({ openAtLogin: true });
    }
  });

  ipcMain.handle('state:load', () => loadState());
  ipcMain.handle('state:save', (e, state) => { saveState(state); });
  ipcMain.handle('win:setLevel', (e, level) => {
    if (!LEVELS.includes(level)) return;
    windowLevel = level;
    applyWindowLevel(level);
  });
  ipcMain.handle('win:autoLaunch', (e, v) => {
    if (!SMOKE) app.setLoginItemSettings({ openAtLogin: !!v });
  });
  ipcMain.on('win:minimize', () => { if (win) win.minimize(); });
  ipcMain.on('win:close', () => { if (win) win.close(); });

  app.on('window-all-closed', () => app.quit());
}
