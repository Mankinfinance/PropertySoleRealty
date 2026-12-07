// Storage: one SQLite file holding every record as a JSON document, grouped by collection.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const COLS = ['contacts', 'props', 'deals', 'tasks', 'jobs', 'log', 'msgs', 'apps', 'bookings'];
const LOG_KEEP = 3000;

const dir = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'sole.db'));
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (col, id));
CREATE INDEX IF NOT EXISTS docs_col ON docs(col);`);

const qAll = db.prepare('SELECT col, id, data FROM docs');
const qGet = db.prepare('SELECT data FROM docs WHERE col = ? AND id = ?');
const qPut = db.prepare('INSERT INTO docs (col, id, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(col, id) DO UPDATE SET data = excluded.data, updated = excluded.updated');
const qDel = db.prepare('DELETE FROM docs WHERE col = ? AND id = ?');
const qPrune = db.prepare(`DELETE FROM docs WHERE col = 'log' AND id NOT IN (SELECT id FROM docs WHERE col = 'log' ORDER BY json_extract(data, '$.at') DESC LIMIT ${LOG_KEEP})`);

const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = ev => { for (const fn of listeners) { try { fn(ev); } catch { /* a closed stream */ } } };

// The in-memory copy the automation engine reads. Kept in step with every write.
export const S = { contacts: [], props: [], deals: [], tasks: [], jobs: [], log: [], msgs: {}, cfg: {}, apps: [], bookings: [] };
for (const r of qAll.all()) {
  const o = JSON.parse(r.data);
  if (r.col === 'msgs') S.msgs[r.id] = o;
  else if (r.col === 'cfg') S.cfg = o;
  else if (S[r.col]) S[r.col].push(o);
}

export function get(col, id) {
  const r = qGet.get(col, id);
  return r ? JSON.parse(r.data) : null;
}

export function put(col, obj) {
  if (col !== 'cfg' && !COLS.includes(col)) throw new Error('Unknown collection');
  const id = col === 'cfg' ? 'main' : String(obj.id || '');
  if (!/^[\w.:@+~-]{1,200}$/.test(id)) throw new Error('Bad id');
  const o = col === 'cfg' ? { ...obj } : { ...obj, id };
  qPut.run(col, id, JSON.stringify(o), Date.now());
  if (col === 'cfg') S.cfg = o;
  else if (col === 'msgs') S.msgs[id] = o;
  else { const a = S[col]; const i = a.findIndex(x => x.id === id); if (i < 0) a.push(o); else a[i] = o; }
  if (col === 'log' && S.log.length > LOG_KEEP + 200) {
    qPrune.run();
    S.log = S.log.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, LOG_KEEP);
  }
  emit({ col, id, data: o });
  return o;
}

export function del(col, id) {
  if (!COLS.includes(col)) throw new Error('Unknown collection');
  qDel.run(col, id);
  if (col === 'msgs') delete S.msgs[id]; else S[col] = S[col].filter(x => x.id !== id);
  emit({ col, id, data: null });
}

export function putMany(col, arr) {
  db.exec('BEGIN');
  try { for (const o of arr) put(col, o); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}
