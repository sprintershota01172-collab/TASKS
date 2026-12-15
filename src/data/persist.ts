import type { DB } from './types';
import { normalizeDB } from './normalize';

/**
 * 保存は二重にする。
 *  1. IndexedDB(主)… 容量が大きく、ホーム画面のアプリでも残りやすい
 *  2. localStorage(控え)… IndexedDB が使えない・壊れたときの復旧用
 * さらに1日1回、直近7日分のスナップショットを IndexedDB に残す。
 */
const DB_NAME = 'task-app';
const STORE = 'kv';
const LS_KEY = 'task-app:db:v1';
const KEY_DB = 'db';
const KEY_SNAP = 'snapshots';

export interface Snapshot { day: string; at: number; data: DB }

let dbp: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  dbp.catch(() => { dbp = null; });
  return dbp;
}
async function get<T>(key: string): Promise<T | undefined> {
  const d = await idb();
  return new Promise((res, rej) => {
    const r = d.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    r.onsuccess = () => res(r.result as T | undefined);
    r.onerror = () => rej(r.error);
  });
}
async function put(key: string, val: unknown): Promise<void> {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

export async function loadDB(): Promise<DB | null> {
  let fromIdb: DB | null = null, fromLs: DB | null = null;
  try { fromIdb = normalizeDB(await get<DB>(KEY_DB)); } catch { /* IndexedDB が使えない */ }
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) fromLs = normalizeDB(JSON.parse(raw));
  } catch { /* 壊れた控えは無視 */ }
  if (fromIdb && fromLs) return fromLs.savedAt > fromIdb.savedAt ? fromLs : fromIdb;
  return fromIdb || fromLs;
}

export async function saveDB(db: DB): Promise<void> {
  const json = JSON.stringify(db);
  let ok = false;
  try { await put(KEY_DB, JSON.parse(json)); ok = true; } catch { /* 下で控えに保存 */ }
  try { localStorage.setItem(LS_KEY, json); ok = true; } catch { /* 容量超過など */ }
  if (!ok) throw new Error('保存できませんでした');
  try { await snapshot(db); } catch { /* スナップショットは補助なので失敗しても続ける */ }
}

/** 同期的に控えだけ書く(ページを閉じる直前用) */
export function saveDBSync(db: DB) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch { /* noop */ }
}

async function snapshot(db: DB) {
  const day = new Date().toISOString().slice(0, 10);
  const list = (await get<Snapshot[]>(KEY_SNAP)) || [];
  if (list.length && list[0].day === day) return;
  list.unshift({ day, at: Date.now(), data: db });
  await put(KEY_SNAP, list.slice(0, 7));
}

export async function listSnapshots(): Promise<Snapshot[]> {
  try { return (await get<Snapshot[]>(KEY_SNAP)) || []; } catch { return []; }
}

export async function requestPersistence() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* noop */ }
}
