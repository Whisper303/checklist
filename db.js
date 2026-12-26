'use strict';
// 轻量 MySQL 实例 + 数据访问层（Electron 主进程直连）
// - 用已安装的 mysqld 二进制另起一个独立实例：独立数据目录、127.0.0.1:3307、免密码初始化
// - 不触碰本机已有的 MySQL80 服务（3306）
// - 可通过环境变量覆盖：TODO_MYSQL_HOME / TODO_MYSQL_PORT / TODO_MYSQL_USER / TODO_MYSQL_DATA
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, spawn } = require('child_process');
const mysql = require('mysql2/promise');

const MYSQL_HOME = process.env.TODO_MYSQL_HOME || 'C:\\Program Files\\MySQL\\MySQL Server 8.0';
const MYSQLD = path.join(MYSQL_HOME, 'bin', 'mysqld.exe');
const HOST = '127.0.0.1';
const PORT = Number(process.env.TODO_MYSQL_PORT || 3307);
const USER = process.env.TODO_MYSQL_USER || 'root';
const DATA_DIR = process.env.TODO_MYSQL_DATA ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    'desktop-todo-widget', 'mysql-data');

let pool = null;
let dbName = null;

async function canConnect() {
  let conn = null;
  try {
    conn = await mysql.createConnection({ host: HOST, port: PORT, user: USER, connectTimeout: 1500 });
    await conn.end();
    return true;
  } catch (e) {
    if (conn) { try { await conn.end(); } catch (_) {} }
    return false;
  }
}

// 确保轻量实例在运行：能连就直接用；不能连就初始化（首次）+ 后台拉起 mysqld
async function ensureServer() {
  if (await canConnect()) return true;
  if (!fs.existsSync(MYSQLD)) return false;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(path.join(DATA_DIR, 'auto.cnf'))) {
    await new Promise((resolve, reject) => {
      execFile(MYSQLD, [
        '--no-defaults', '--initialize-insecure',
        `--basedir=${MYSQL_HOME}`, `--datadir=${DATA_DIR}`
      ], { timeout: 120000, windowsHide: true }, (err) => err ? reject(err) : resolve());
    });
  }
  const child = spawn(MYSQLD, [
    '--no-defaults',
    `--basedir=${MYSQL_HOME}`,
    `--datadir=${DATA_DIR}`,
    `--port=${PORT}`,
    `--bind-address=${HOST}`,
    '--mysqlx=OFF',
    '--skip-log-bin',
    '--innodb-buffer-pool-size=32M',
    `--log-error=${path.join(DATA_DIR, 'mysqld.err')}`
  ], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 500));
    if (await canConnect()) return true;
  }
  return false;
}

async function init(name) {
  dbName = name;
  if (!(await ensureServer())) {
    throw new Error('轻量 MySQL 实例启动失败: ' + MYSQLD);
  }
  const admin = await mysql.createConnection({ host: HOST, port: PORT, user: USER });
  await admin.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();
  pool = mysql.createPool({
    host: HOST, port: PORT, user: USER, database: name,
    waitForConnections: true, connectionLimit: 4, charset: 'utf8mb4'
  });
  await pool.query(`CREATE TABLE IF NOT EXISTS todos (
    id VARCHAR(40) NOT NULL PRIMARY KEY,
    text VARCHAR(1000) NOT NULL,
    progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
    done TINYINT(1) NOT NULL DEFAULT 0,
    done_at BIGINT NULL,
    position INT NOT NULL DEFAULT 0,
    created_at BIGINT NOT NULL DEFAULT 0,
    updated_at BIGINT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await pool.query(`CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(64) NOT NULL PRIMARY KEY,
    v LONGTEXT NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE utf8mb4_unicode_ci`);
  // 增量字段（老库升级用，已存在则忽略）
  for (const q of [
    'ALTER TABLE todos ADD COLUMN prev_progress TINYINT UNSIGNED NULL',
    'ALTER TABLE todos ADD COLUMN remind_at BIGINT NULL',
    'ALTER TABLE todos ADD COLUMN reminded_at BIGINT NULL'
  ]) {
    try { await pool.query(q); } catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  }
  return true;
}

async function reset() {
  if (!pool) return;
  await pool.query('DELETE FROM todos');
  await pool.query('DELETE FROM settings');
}

async function loadState() {
  if (!pool) throw new Error('DB 未初始化');
  const [rows] = await pool.query(
    'SELECT id, text, progress, done, done_at, prev_progress, remind_at, reminded_at FROM todos ORDER BY position ASC, created_at ASC');
  const items = rows.map(r => {
    const it = { id: r.id, text: r.text, progress: Number(r.progress) || 0, done: !!Number(r.done) };
    if (r.done_at !== null && r.done_at !== undefined) it.doneAt = Number(r.done_at);
    if (r.prev_progress !== null && r.prev_progress !== undefined) it.prevProgress = Number(r.prev_progress);
    if (r.remind_at !== null && r.remind_at !== undefined) it.remindAt = Number(r.remind_at);
    if (r.reminded_at !== null && r.reminded_at !== undefined) it.remindedAt = Number(r.reminded_at);
    return it;
  });
  const [srows] = await pool.query('SELECT k, v FROM settings');
  const map = {};
  for (const r of srows) map[r.k] = r.v;
  let settings = {};
  if (map.settings) { try { settings = JSON.parse(map.settings); } catch (_) {} }
  return { seeded: map.seeded === '1', items, settings };
}

async function saveState(state) {
  if (!pool) throw new Error('DB 未初始化');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const items = Array.isArray(state.items) ? state.items : [];
    const ids = items.map(i => String(i.id));
    if (ids.length === 0) await conn.query('DELETE FROM todos');
    else await conn.query('DELETE FROM todos WHERE id NOT IN (?)', [ids]);
    const now = Date.now();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const progress = Math.max(0, Math.min(100, Math.round(Number(it.progress) || 0)));
      const numOrNull = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
      await conn.query(
        `INSERT INTO todos (id, text, progress, done, done_at, prev_progress, remind_at, reminded_at, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE text=VALUES(text), progress=VALUES(progress), done=VALUES(done),
           done_at=VALUES(done_at), prev_progress=VALUES(prev_progress), remind_at=VALUES(remind_at),
           reminded_at=VALUES(reminded_at), position=VALUES(position), updated_at=VALUES(updated_at)`,
        [String(it.id), String(it.text == null ? '' : it.text), progress, it.done ? 1 : 0,
         numOrNull(it.doneAt), numOrNull(it.prevProgress), numOrNull(it.remindAt), numOrNull(it.remindedAt),
         i, now, now]
      );
    }
    await conn.query(
      `INSERT INTO settings (k, v) VALUES ('settings', ?) ON DUPLICATE KEY UPDATE v=VALUES(v)`,
      [JSON.stringify(state.settings || {})]);
    await conn.query(
      `INSERT INTO settings (k, v) VALUES ('seeded', ?) ON DUPLICATE KEY UPDATE v=VALUES(v)`,
      [state.seeded ? '1' : '0']);
    await conn.commit();
  } catch (e) {
    try { await conn.rollback(); } catch (_) {}
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = {
  init, reset, loadState, saveState,
  get info() { return { host: HOST, port: PORT, database: dbName, dataDir: DATA_DIR, mysqld: MYSQLD }; }
};
