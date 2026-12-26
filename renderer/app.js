'use strict';
(() => {
const $ = (s) => document.querySelector(s);
const isElectron = !!(window.todoAPI && window.todoAPI.load);

const STEPS = [10, 20, 25, 50];
const LEVELS = ['top', 'normal', 'bottom'];
const defaultSettings = () => ({ windowLevel: 'top', step: 25, sidebarEnabled: false, autoLaunch: false, collapsed: false, ball: null });

const fallback = {
  load: async () => {
    try {
      const raw = JSON.parse(localStorage.getItem('todo-state') || 'null');
      if (raw && Array.isArray(raw.items)) return raw;
    } catch (e) {}
    return { seeded: false, items: [], settings: defaultSettings() };
  },
  save: async (s) => localStorage.setItem('todo-state', JSON.stringify(s)),
  setWindowLevel: async () => {},
  setAutoLaunch: async () => {},
  collapse: async () => null,
  expand: async () => {},
  getPosition: async () => [0, 0],
  setPosition: async () => {},
  notify: async () => {},
  minimize: async () => {},
  close: async () => {}
};
const api = isElectron ? window.todoAPI : fallback;

let state = null;
let panelOpen = false;
let editingId = null;
let remindItemId = null;
let dragId = null;

const seedItems = [
  { id: 'demo1', text: '点左侧圆圈打勾，整条文字会被划去，然后移入「已完成」', progress: 40, done: false },
  { id: 'demo2', text: '点右侧细条进度条分段设置进度，点满自动完成；这是一条很长的演示文字，超出两行后会自动折叠，点击文字可以展开看全文', progress: 80, done: false },
  { id: 'demo3', text: '按住顶部标题栏可以拖动窗口，位置会自动记住', progress: 100, done: true }
];

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

function persist() {
  if (!state) return;
  api.save(JSON.parse(JSON.stringify(state)));
}

function render() {
  const actives = state.items.filter(i => !i.done);
  const dones = state.items.filter(i => i.done);

  const list = $('#list');
  list.innerHTML = '';
  if (actives.length === 0) {
    list.innerHTML = '<div class="empty">暂无待办事项<br>在下方输入框添加</div>';
  }
  for (const it of actives) list.appendChild(cardEl(it, false));

  const dl = $('#done-list');
  dl.innerHTML = '';
  if (dones.length === 0) {
    dl.innerHTML = '<div class="empty">还没有已完成的事项</div>';
  }
  for (const it of dones) dl.appendChild(cardEl(it, true));

  const s = state.settings;
  document.querySelectorAll('#seg-level button').forEach(b =>
    b.classList.toggle('active', b.dataset.v === s.windowLevel));
  document.querySelectorAll('#seg-step button').forEach(b =>
    b.classList.toggle('active', Number(b.dataset.v) === s.step));
  $('#set-side').checked = s.sidebarEnabled;
  $('#set-auto').checked = s.autoLaunch;

  document.body.classList.toggle('mode-docked', !!s.sidebarEnabled);
  document.body.classList.toggle('mode-overlay', !s.sidebarEnabled);
  $('#done-panel').classList.toggle('open', panelOpen);

  // 收起态（悬浮球）
  document.body.classList.toggle('collapsed', !!s.collapsed);
  $('#ball-count').textContent = String(actives.length);
  $('#ball').title = actives.length === 0 ? '没有待办 · 点击展开' : ('还有 ' + actives.length + ' 项未完成 · 点击展开');
}

function fmtRemind(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  const y = d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '-';
  return y + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function toDatetimeLocal(ts) {
  const d = new Date(ts), p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function cardEl(item, isDone) {
  const card = document.createElement('div');
  card.className = 'card' + (isDone ? ' done' : '');
  card.dataset.id = item.id;
  if (!isDone && editingId !== item.id) card.draggable = true;

  const check = document.createElement('button');
  check.className = 'check';
  check.title = isDone ? '恢复为待办' : '标记完成';
  check.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13"><path d="M3.5 8.5l3 3 6.5-7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  check.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isDone) restore(item); else complete(item);
  });

  const body = document.createElement('div');
  body.className = 'body';

  if (editingId === item.id) {
    const inp = document.createElement('input');
    inp.className = 'text-input';
    inp.maxLength = 120;
    inp.value = item.text;
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      if (save) {
        const t = inp.value.trim();
        if (t && t !== item.text) { item.text = t; persist(); }
      }
      editingId = null;
      render();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    body.appendChild(inp);
    setTimeout(() => { inp.focus(); inp.select(); }, 0);
  } else {
    const text = document.createElement('div');
    text.className = 'text';
    text.textContent = item.text;
    text.title = '点击展开 / 折叠，双击编辑';
    text.addEventListener('click', () => card.classList.toggle('expanded'));
    text.addEventListener('dblclick', () => { editingId = item.id; render(); });
    body.appendChild(text);
  }

  // 细条分段进度条：点第 N 段填充到 N*步长，点已满段回退一段
  const barRow = document.createElement('div');
  barRow.className = 'bar-row';
  const bar = document.createElement('div');
  bar.className = 'pbar';
  bar.title = '进度 ' + item.progress + '%';
  const fill = document.createElement('div');
  fill.className = 'pbar-fill';
  fill.style.width = item.progress + '%';
  bar.appendChild(fill);
  const segs = 100 / state.settings.step;
  for (let i = 1; i < segs; i++) {
    const tk = document.createElement('span');
    tk.className = 'pbar-tick';
    tk.style.left = (i * state.settings.step) + '%';
    bar.appendChild(tk);
  }
  if (!isDone) {
    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      clickBar(item, bar, e);
    });
  }
  barRow.appendChild(bar);
  if (item.remindAt && !isDone) {
    const rem = document.createElement('span');
    rem.className = 'remind' + (item.remindAt <= Date.now() ? ' overdue' : '');
    rem.textContent = '⏰ ' + fmtRemind(item.remindAt);
    rem.title = '提醒时间';
    barRow.appendChild(rem);
  }
  body.appendChild(barRow);

  const del = document.createElement('button');
  del.className = 'del';
  del.title = '删除';
  del.textContent = '×';
  armable(del, () => removeItem(item), '删除');
  del.addEventListener('click', (e) => e.stopPropagation());

  card.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    showCtxMenu(e.clientX, e.clientY, item, isDone);
  });

  card.appendChild(check);
  card.appendChild(body);
  card.appendChild(del);
  return card;
}

function clickBar(item, bar, e) {
  const rect = bar.getBoundingClientRect();
  const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
  const segs = 100 / state.settings.step;
  const seg = Math.min(Math.floor(pct / state.settings.step) + 1, segs);
  const target = seg * state.settings.step;
  const before = item.progress;
  item.progress = (target === item.progress) ? (seg - 1) * state.settings.step : target;
  if (item.progress >= 100 && !item.done) {
    item.prevProgress = before;
    complete(item);
    return;
  }
  persist();
  render();
}

/* 两步确认：第一次点击进入待确认状态，3 秒内再点执行 */
function armable(btn, fn, baseTitle) {
  let armed = false;
  let timer = null;
  const disarm = () => {
    armed = false;
    btn.classList.remove('armed');
    btn.title = baseTitle;
    if (timer) { clearTimeout(timer); timer = null; }
  };
  btn.addEventListener('click', () => {
    if (armed) { disarm(); fn(); }
    else {
      armed = true;
      btn.classList.add('armed');
      btn.title = '再次点击确认';
      if (timer) clearTimeout(timer);
      timer = setTimeout(disarm, 3000);
    }
  });
  btn.addEventListener('mouseleave', disarm);
}

/* 整条文字被划去的动效：按行画线，从左到右逐行划去 */
function animateStrike(textEl, onDone) {
  const range = document.createRange();
  range.selectNodeContents(textEl);
  const rects = [...range.getClientRects()];
  const box = textEl.getBoundingClientRect();
  const lines = [];
  for (const r of rects) {
    if (r.height < 4) continue;
    if (r.bottom > box.bottom + 2) continue; // 折叠隐藏的行不划线
    const line = document.createElement('span');
    line.className = 'strike-line';
    line.style.left = Math.round(r.left - box.left) + 'px';
    line.style.top = Math.round(r.top - box.top + r.height * 0.56) + 'px';
    line.style.width = Math.round(r.width) + 'px';
    textEl.appendChild(line);
    lines.push(line);
  }
  void textEl.offsetWidth;
  requestAnimationFrame(() => lines.forEach(l => l.classList.add('draw')));
  setTimeout(onDone, 320);
}

function complete(item) {
  if (item.progress < 100) item.prevProgress = item.progress; // 记住完成前进度，恢复时还原
  item.done = true;
  item.doneAt = Date.now();
  const el = document.querySelector(`.card[data-id="${item.id}"]`);
  if (el) {
    animateStrike(el.querySelector('.text'), () => {
      el.classList.add('completing');
      setTimeout(() => { persist(); render(); }, 200);
    });
  } else {
    persist();
    render();
  }
}

function restore(item) {
  item.done = false;
  delete item.doneAt;
  item.progress = typeof item.prevProgress === 'number' ? item.prevProgress : 0;
  delete item.prevProgress;
  persist();
  render();
}

/* ---------- 右键菜单 ---------- */
function showCtxMenu(x, y, item, isDone) {
  const menu = $('#ctx-menu');
  menu.innerHTML = '';
  const add = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx-item';
    b.textContent = label;
    b.addEventListener('click', (e) => { e.stopPropagation(); hideCtxMenu(); fn(); });
    menu.appendChild(b);
  };
  if (isDone) {
    add('恢复为待办', () => restore(item));
    add('编辑', () => { editingId = item.id; render(); });
  } else {
    add('编辑', () => { editingId = item.id; render(); });
    add('置顶', () => pinItem(item));
    add('设置提醒…', () => openRemindPop(item));
    if (item.remindAt) add('清除提醒', () => clearRemind(item));
  }
  add('删除', () => removeItem(item));
  menu.classList.remove('hidden');
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(6, Math.min(x, window.innerWidth - mw - 6)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, window.innerHeight - mh - 6)) + 'px';
}

function hideCtxMenu() {
  $('#ctx-menu').classList.add('hidden');
}

function pinItem(item) {
  state.items = [item, ...state.items.filter(x => x.id !== item.id)];
  persist();
  render();
}

/* ---------- 提醒 ---------- */
function openRemindPop(item) {
  remindItemId = item.id;
  const def = item.remindAt || (Date.now() + 3600 * 1000);
  $('#remind-input').value = toDatetimeLocal(Math.max(def, Date.now() + 60 * 1000));
  $('#remind-pop').classList.remove('hidden');
  setTimeout(() => { try { $('#remind-input').focus(); } catch (_) {} }, 0);
}

function closeRemindPop() {
  remindItemId = null;
  $('#remind-pop').classList.add('hidden');
}

function clearRemind(item) {
  delete item.remindAt;
  delete item.remindedAt;
  persist();
  render();
}

function checkReminders() {
  if (!state || !Array.isArray(state.items)) return;
  const now = Date.now();
  let changed = false;
  for (const it of state.items) {
    if (it.done || !it.remindAt) continue;
    if (it.remindAt <= now && (!it.remindedAt || it.remindedAt < it.remindAt)) {
      it.remindedAt = now;
      changed = true;
      api.notify('待办提醒', it.text);
    }
  }
  if (changed) { persist(); render(); }
}

/* ---------- 拖拽排序（仅未完成列表） ---------- */
function clearDragMarks() {
  document.querySelectorAll('.card.dragging, .card.drag-above, .card.drag-below')
    .forEach(c => c.classList.remove('dragging', 'drag-above', 'drag-below'));
}

function reorderActive(id, beforeId) {
  const actives = state.items.filter(i => !i.done);
  const dones = state.items.filter(i => i.done);
  const from = actives.findIndex(i => i.id === id);
  if (from < 0) return;
  const [moved] = actives.splice(from, 1);
  const idx = beforeId ? actives.findIndex(i => i.id === beforeId) : -1;
  if (idx < 0) actives.push(moved); else actives.splice(idx, 0, moved);
  state.items = [...actives, ...dones];
  persist();
  render();
}

function bindListDnD() {
  const list = $('#list');
  list.addEventListener('dragstart', (e) => {
    const card = e.target && e.target.closest ? e.target.closest('.card') : null;
    if (!card || !card.draggable) return;
    dragId = card.dataset.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
    setTimeout(() => card.classList.add('dragging'), 0);
  });
  list.addEventListener('dragend', () => {
    dragId = null;
    clearDragMarks();
  });
  list.addEventListener('dragover', (e) => {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const cards = [...list.querySelectorAll('.card:not(.dragging)')];
    clearDragMarks();
    let marked = false;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { c.classList.add('drag-above'); marked = true; break; }
    }
    if (!marked && cards.length) cards[cards.length - 1].classList.add('drag-below');
  });
  list.addEventListener('drop', (e) => {
    if (!dragId) return;
    e.preventDefault();
    const cards = [...list.querySelectorAll('.card:not(.dragging)')];
    let beforeId = null;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { beforeId = c.dataset.id; break; }
    }
    const id = dragId;
    dragId = null;
    clearDragMarks();
    reorderActive(id, beforeId);
  });
}

function removeItem(item) {
  state.items = state.items.filter(x => x.id !== item.id);
  persist();
  render();
}

function addItem() {
  const input = $('#new-text');
  const t = input.value.trim();
  if (!t) { input.focus(); return; }
  state.items.unshift({ id: uid(), text: t, progress: 0, done: false });
  input.value = '';
  persist();
  render();
  input.focus();
}

function togglePanel(force) {
  panelOpen = (typeof force === 'boolean') ? force : !panelOpen;
  render();
}

async function collapseToBall() {
  if (state.settings.collapsed) return;
  state.settings.collapsed = true;
  const pos = await api.collapse(state.settings.ball || null);
  if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
    state.settings.ball = { x: pos.x, y: pos.y };
  }
  persist();
  render();
}

async function expandFromBall() {
  if (!state.settings.collapsed) return;
  state.settings.collapsed = false;
  await api.expand();
  persist();
  render();
}

// 悬浮球：按住拖动移动窗口；没有移动的单击 → 展开回完整窗口
function bindBall() {
  const ball = $('#ball');
  let dragging = false, moved = false;
  let startScreenX = 0, startScreenY = 0, winX0 = 0, winY0 = 0, lastX = 0, lastY = 0;

  ball.addEventListener('pointerdown', async (e) => {
    if (e.button !== 0) return;
    try { ball.setPointerCapture(e.pointerId); } catch (_) {}
    dragging = true;
    moved = false;
    startScreenX = e.screenX;
    startScreenY = e.screenY;
    try {
      const p = await api.getPosition();
      if (Array.isArray(p)) { winX0 = p[0]; winY0 = p[1]; lastX = p[0]; lastY = p[1]; }
    } catch (_) {}
  });

  ball.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.screenX - startScreenX;
    const dy = e.screenY - startScreenY;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    moved = true;
    lastX = winX0 + dx;
    lastY = winY0 + dy;
    api.setPosition(lastX, lastY);
  });

  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    try { ball.releasePointerCapture(e.pointerId); } catch (_) {}
    if (!moved) {
      expandFromBall();
    } else {
      state.settings.ball = { x: Math.round(lastX), y: Math.round(lastY) };
      persist();
    }
  };
  ball.addEventListener('pointerup', end);
  ball.addEventListener('pointercancel', end);
}

function bind() {
  $('#btn-done').addEventListener('click', () => togglePanel());
  $('#btn-panel-close').addEventListener('click', () => togglePanel(false));
  $('#btn-collapse').addEventListener('click', collapseToBall);
  bindBall();

  const pop = $('#settings-pop');
  $('#btn-settings').addEventListener('click', (e) => {
    e.stopPropagation();
    pop.classList.toggle('hidden');
  });
  document.addEventListener('click', (e) => {
    if (!pop.classList.contains('hidden') && !pop.contains(e.target)) pop.classList.add('hidden');
    hideCtxMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      pop.classList.add('hidden');
      hideCtxMenu();
      if (!$('#remind-pop').classList.contains('hidden')) closeRemindPop();
      togglePanel(false);
    }
  });

  // 提醒弹层
  $('#remind-ok').addEventListener('click', () => {
    const item = state.items.find(i => i.id === remindItemId);
    const v = $('#remind-input').value;
    if (item && v) {
      const ts = new Date(v).getTime();
      if (!isNaN(ts)) {
        item.remindAt = ts;
        delete item.remindedAt;
        persist();
        render();
      }
    }
    closeRemindPop();
  });
  $('#remind-clear').addEventListener('click', () => {
    const item = state.items.find(i => i.id === remindItemId);
    if (item) clearRemind(item);
    closeRemindPop();
  });
  $('#remind-cancel').addEventListener('click', closeRemindPop);

  document.querySelectorAll('#seg-level button').forEach(b => {
    b.addEventListener('click', () => {
      const v = b.dataset.v;
      if (!LEVELS.includes(v)) return;
      state.settings.windowLevel = v;
      api.setWindowLevel(v);
      persist();
      render();
    });
  });
  document.querySelectorAll('#seg-step button').forEach(b => {
    b.addEventListener('click', () => {
      state.settings.step = Number(b.dataset.v);
      persist();
      render();
    });
  });

  $('#set-side').addEventListener('change', (e) => {
    state.settings.sidebarEnabled = e.target.checked;
    if (e.target.checked) panelOpen = true;
    persist();
    render();
  });
  $('#set-auto').addEventListener('change', (e) => {
    state.settings.autoLaunch = e.target.checked;
    api.setAutoLaunch(e.target.checked);
    persist();
  });

  armable($('#btn-clear'), () => {
    state.items = state.items.filter(x => !x.done);
    persist();
    render();
  }, '清空已完成');

  $('#btn-add').addEventListener('click', addItem);
  $('#new-text').addEventListener('keydown', (e) => { if (e.key === 'Enter') addItem(); });

  bindListDnD();

  if (isElectron) {
    $('#btn-min').addEventListener('click', () => api.minimize());
    $('#btn-close').addEventListener('click', () => api.close());
  } else {
    document.body.classList.add('no-electron');
  }
}

async function init() {
  state = await api.load();
  if (!state || !Array.isArray(state.items)) {
    state = { seeded: false, items: [], settings: defaultSettings() };
  }
  state.settings = Object.assign(defaultSettings(), state.settings || {});
  if (!LEVELS.includes(state.settings.windowLevel)) state.settings.windowLevel = 'top';
  if (!STEPS.includes(state.settings.step)) state.settings.step = 25;
  if (!state.settings.ball || typeof state.settings.ball.x !== 'number' || typeof state.settings.ball.y !== 'number') {
    state.settings.ball = null;
    state.settings.collapsed = false;
  }
  if (!state.seeded) {
    state.seeded = true;
    state.items = seedItems.map(s => ({ ...s }));
    persist();
  }
  bind();
  render();
  setInterval(checkReminders, 15000);
  setTimeout(checkReminders, 1500);
}

init();
})();
