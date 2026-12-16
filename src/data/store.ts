import { createStore, useStore } from '../lib/store';
import type { DB, ID, Member, Project, Settings, Task } from './types';
import { PROJECT_COLORS } from './types';
import { buildIndex, descendants, type Index } from './derive';
import { cascade, createsCycle } from './schedule';
import { emptyDB, sampleDB, WORKSPACE_ID } from './sample';
import { loadDB, requestPersistence, saveDB, saveDBSync } from './persist';
import { addDays, diffDays, today, type ISODate } from '../lib/date';
import { uid } from '../lib/id';
import { mergeDB } from './sync';
import { normalizeDB } from './normalize';

// ───────── 状態 ─────────
export const dbStore = createStore<DB>(emptyDB());
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export const saveStore = createStore<{ state: SaveState; at: number; ready: boolean }>({ state: 'idle', at: 0, ready: false });

export interface ToastMsg { id: number; text: string; undo: boolean }
export const toastStore = createStore<ToastMsg | null>(null);

const past: DB[] = [];
const MAX_HISTORY = 60;

let ixCache: { db: DB; day: ISODate; ix: Index } | null = null;
export function getIndex(): Index {
  const db = dbStore.get();
  const d = today();
  if (!ixCache || ixCache.db !== db || ixCache.day !== d) ixCache = { db, day: d, ix: buildIndex(db, d) };
  return ixCache.ix;
}
export function useDB<R>(sel: (db: DB) => R): R { return useStore(dbStore, sel); }
export function useIndex(): Index {
  useStore(dbStore, (s) => s);
  return getIndex();
}

// ───────── 保存 ─────────
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSave() {
  saveStore.set((s) => ({ ...s, state: 'saving' }));
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
}
export async function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    await saveDB(dbStore.get());
    saveStore.set((s) => ({ ...s, state: 'saved', at: Date.now() }));
  } catch {
    saveStore.set((s) => ({ ...s, state: 'error' }));
  }
}

export async function boot(opts: { seed?: boolean } = {}) {
  const loaded = await loadDB();
  if (loaded) dbStore.set(loaded);
  else if (opts.seed !== false) { dbStore.set({ ...sampleDB(), savedAt: Date.now() }); await flush(); }
  saveStore.set((s) => ({ ...s, ready: true, state: loaded ? 'saved' : s.state, at: loaded ? loaded.savedAt : s.at }));
  requestPersistence();
  if (typeof window !== 'undefined') {
    const out = () => { if (saveTimer) { saveDBSync(dbStore.get()); flush(); } };
    window.addEventListener('pagehide', out);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') out(); });
  }
}

let toastId = 0;
export function toast(text: string, undo = false) {
  toastStore.set({ id: ++toastId, text, undo });
}

/** 変更を確定する。undoable なら直前の状態を履歴に積む */
function commit(next: DB, opts: { undoable?: boolean; toast?: string } = {}) {
  const prev = dbStore.get();
  if (opts.undoable !== false) {
    past.push(prev);
    if (past.length > MAX_HISTORY) past.shift();
  }
  dbStore.set({ ...next, savedAt: Date.now() });
  scheduleSave();
  if (opts.toast) toast(opts.toast, opts.undoable !== false);
}

export function canUndo() { return past.length > 0; }
export function undo() {
  const prev = past.pop();
  if (!prev) return;
  // 画面の表示設定(スコープ・倍率)は戻さない
  const cur = dbStore.get();
  dbStore.set({ ...prev, settings: { ...prev.settings, scopeProjectId: cur.settings.scopeProjectId, ganttDayWidth: cur.settings.ganttDayWidth, ganttShowNames: cur.settings.ganttShowNames, theme: cur.settings.theme }, savedAt: Date.now() });
  scheduleSave();
  toastStore.set({ id: ++toastId, text: '元に戻しました', undo: false });
}

const stamp = <T extends { updatedAt: number; rev: number }>(x: T, now = Date.now()): T => ({ ...x, updatedAt: now, rev: x.rev + 1 });

// ───────── タスク ─────────
export interface TaskDraft extends Partial<Task> { title: string }

export function newTask(d: TaskDraft): Task {
  const db = dbStore.get();
  const now = Date.now();
  const t0 = today();
  const start = d.startDate ?? t0;
  let due = d.dueDate ?? start;
  if (due < start) due = start;
  const maxOrder = db.tasks.reduce((mx, t) => Math.max(mx, t.order), 0);
  const status = d.status ?? 'todo';
  return {
    id: uid('t-'), workspaceId: db.workspaceId || WORKSPACE_ID, createdAt: now, updatedAt: now, deletedAt: null, rev: 1,
    description: '', notes: '', projectId: db.settings.scopeProjectId, parentId: null,
    assigneeId: db.settings.meId, priority: 'medium', progress: status === 'done' ? 100 : 0, category: '',
    dependsOn: [], milestone: false, comments: [], order: maxOrder + 1, completedAt: status === 'done' ? now : null, collapsed: false,
    ...d,
    status,
    startDate: start, dueDate: d.milestone ? start : due,
    baselineStart: start, baselineDue: d.milestone ? start : due,
  };
}

export function addTask(d: TaskDraft, opts: { toast?: boolean; afterId?: ID } = {}): ID {
  const db = dbStore.get();
  const t = newTask(d);
  let tasks = db.tasks;
  if (opts.afterId) {
    const after = tasks.find((x) => x.id === opts.afterId);
    if (after) {
      t.order = after.order + 0.5;
      tasks = renumber([...tasks, t]);
      commit({ ...db, tasks }, { toast: opts.toast ? `「${t.title}」を追加しました` : undefined });
      return t.id;
    }
  }
  commit({ ...db, tasks: [...tasks, t] }, { toast: opts.toast ? `「${t.title}」を追加しました` : undefined });
  return t.id;
}

function renumber(tasks: Task[]): Task[] {
  const sorted = [...tasks].sort((a, b) => a.order - b.order);
  const pos = new Map(sorted.map((t, i) => [t.id, i]));
  return tasks.map((t) => (t.order === pos.get(t.id) ? t : { ...t, order: pos.get(t.id)! }));
}

/** ステータス・進捗・日付の整合をとる */
export function applyPatch(t: Task, patch: Partial<Task>, now = Date.now()): Task {
  const n: Task = { ...t, ...patch };
  if (patch.status && patch.status !== t.status) {
    if (patch.status === 'done') { n.progress = 100; n.completedAt = now; }
    else {
      n.completedAt = null;
      if (t.status === 'done' && patch.progress === undefined) n.progress = patch.status === 'in_progress' ? 50 : 0;
    }
  } else if (patch.progress !== undefined && patch.status === undefined) {
    n.progress = Math.max(0, Math.min(100, Math.round(patch.progress)));
    if (n.progress === 100 && t.status !== 'done') { n.status = 'done'; n.completedAt = now; }
    else if (n.progress < 100 && t.status === 'done') { n.status = 'in_progress'; n.completedAt = null; }
    else if (n.progress > 0 && t.status === 'todo') n.status = 'in_progress';
  }
  if (patch.startDate && !patch.dueDate && n.startDate > n.dueDate) {
    // 期間を保って後ろへ
    n.dueDate = addDays(n.startDate, Math.max(0, diffDays(t.dueDate, t.startDate)));
  }
  if (patch.dueDate && !patch.startDate && n.dueDate < n.startDate) n.startDate = n.dueDate;
  if (n.dueDate < n.startDate) n.dueDate = n.startDate;
  if (n.milestone) n.dueDate = n.startDate = patch.dueDate && !patch.startDate ? n.dueDate : n.startDate;
  return stamp(n, now);
}

function withCascade(db: DB, tasks: Task[], changed: ID[]): { tasks: Task[]; moved: number } {
  if (!db.settings.autoSchedule) return { tasks, moved: 0 };
  const r = cascade(tasks, changed);
  const set = new Set(changed);
  return { tasks: r.tasks, moved: r.moved.filter((id) => !set.has(id)).length };
}

export function updateTask(id: ID, patch: Partial<Task>, opts: { toast?: string; undoable?: boolean } = {}) {
  const db = dbStore.get();
  const now = Date.now();
  let tasks = db.tasks.map((t) => (t.id === id ? applyPatch(t, patch, now) : t));
  let moved = 0;
  if (patch.startDate || patch.dueDate || patch.dependsOn) ({ tasks, moved } = withCascade(db, tasks, [id]));
  commit({ ...db, tasks }, { toast: opts.toast ?? (moved ? `後続タスク${moved}件の日程を調整しました` : undefined), undoable: opts.undoable });
}

export function toggleDone(id: ID) {
  const ix = getIndex();
  const t = ix.byId.get(id);
  if (!t) return;
  const kids = descendants(ix, id);
  const done = ix.eff.get(id)!.status !== 'done';
  const db = dbStore.get();
  const now = Date.now();
  const target = new Set([id, ...kids]);
  const tasks = db.tasks.map((x) => (target.has(x.id) && (done ? x.status !== 'done' : x.id === id || x.status === 'done') ? applyPatch(x, { status: done ? 'done' : 'todo' }, now) : x));
  commit({ ...db, tasks }, { toast: done ? `「${t.title}」を完了しました` : undefined });
}

/** 期間を保ったまま、または端だけを動かして日程を変える。子を持つタスクは子孫ごと動かす */
export function setDates(id: ID, start: ISODate, due: ISODate, opts: { toast?: string } = {}) {
  const ix = getIndex();
  const e = ix.eff.get(id);
  const t = ix.byId.get(id);
  if (!e || !t) return;
  const db = dbStore.get();
  const now = Date.now();
  let tasks: Task[];
  if (e.isParent) {
    const ds = diffDays(start, e.start);
    const de = diffDays(due, e.due);
    if (ds === 0 && de === 0) return;
    const kids = new Set(descendants(ix, id));
    // 移動(両端が同じだけ動く)なら全員を平行移動、端の伸縮ならはみ出す子だけ詰める
    tasks = db.tasks.map((x) => {
      if (!kids.has(x.id) || ix.children.get(x.id)?.length) return x;
      if (ds === de) return stamp({ ...x, startDate: addDays(x.startDate, ds), dueDate: addDays(x.dueDate, ds) }, now);
      let s = x.startDate, d = x.dueDate;
      if (s < start) { const dur = diffDays(d, s); s = start; d = addDays(s, dur); }
      if (d > due) { d = due; if (s > d) s = d; }
      if (s === x.startDate && d === x.dueDate) return x;
      return stamp({ ...x, startDate: s, dueDate: d }, now);
    });
  } else {
    if (start === t.startDate && due === t.dueDate) return;
    tasks = db.tasks.map((x) => (x.id === id ? applyPatch(x, { startDate: start, dueDate: due < start ? start : due }, now) : x));
  }
  const changed = [id, ...(e.isParent ? descendants(ix, id) : [])];
  const r = withCascade(db, tasks, changed);
  commit({ ...db, tasks: r.tasks }, { toast: opts.toast ?? (r.moved ? `後続タスク${r.moved}件の日程を調整しました` : undefined) });
}

export function shiftTasks(ids: ID[], days: number) {
  if (!days || !ids.length) return;
  const ix = getIndex();
  const set = new Set<ID>();
  for (const id of ids) {
    if (ix.children.get(id)?.length) descendants(ix, id).forEach((d) => { if (!ix.children.get(d)?.length) set.add(d); });
    else set.add(id);
  }
  const db = dbStore.get();
  const now = Date.now();
  let tasks = db.tasks.map((x) => (set.has(x.id) ? stamp({ ...x, startDate: addDays(x.startDate, days), dueDate: addDays(x.dueDate, days) }, now) : x));
  tasks = withCascade(db, tasks, [...set]).tasks;
  const label = days > 0 ? `${days}日後ろ` : `${-days}日前`;
  commit({ ...db, tasks }, { toast: `${ids.length}件を${label}へ移動しました` });
}

export function bulkUpdate(ids: ID[], patch: Partial<Task>) {
  const db = dbStore.get();
  const set = new Set(ids);
  const now = Date.now();
  const tasks = db.tasks.map((t) => (set.has(t.id) ? applyPatch(t, patch, now) : t));
  commit({ ...db, tasks }, { toast: `${ids.length}件を変更しました` });
}

export function deleteTasks(ids: ID[]) {
  const ix = getIndex();
  const all = new Set<ID>();
  for (const id of ids) { all.add(id); descendants(ix, id).forEach((d) => all.add(d)); }
  const db = dbStore.get();
  const now = Date.now();
  const tasks = db.tasks.map((t) => {
    if (all.has(t.id)) return { ...t, deletedAt: now, updatedAt: now, rev: t.rev + 1 };
    if (t.dependsOn.some((d) => all.has(d))) return stamp({ ...t, dependsOn: t.dependsOn.filter((d) => !all.has(d)) }, now);
    return t;
  });
  const first = ix.byId.get(ids[0]);
  commit({ ...db, tasks }, { toast: ids.length === 1 && first ? `「${first.title}」を削除しました` : `${all.size}件を削除しました` });
}

/** 複製。子タスクも一緒に複製し、複製した範囲の中の依存関係は付け替える */
export function duplicateTasks(ids: ID[]): ID[] {
  const ix = getIndex();
  const db = dbStore.get();
  const now = Date.now();
  const roots = ids.filter((id) => !ids.some((o) => o !== id && descendants(ix, o).includes(id)));
  const map = new Map<ID, ID>();
  const order: ID[] = [];
  for (const r of roots) { order.push(r, ...descendants(ix, r)); }
  for (const id of order) map.set(id, uid('t-'));
  const maxOrder = db.tasks.reduce((mx, t) => Math.max(mx, t.order), 0);
  const copies: Task[] = order.map((id, i) => {
    // 複製したものは自分のタスクなので、サンプルの目印は引き継がない
    const { sample: _sample, ...t } = ix.byId.get(id)!;
    return {
      ...t,
      id: map.get(id)!,
      title: roots.includes(id) ? `${t.title}(コピー)` : t.title,
      parentId: t.parentId && map.has(t.parentId) ? map.get(t.parentId)! : t.parentId,
      dependsOn: t.dependsOn.map((d) => map.get(d) ?? d),
      status: t.status === 'done' ? 'todo' : t.status,
      progress: t.status === 'done' ? 0 : t.progress,
      completedAt: null,
      comments: [],
      order: roots.includes(id) ? t.order + 0.5 + i * 0.001 : maxOrder + 1 + i,
      createdAt: now, updatedAt: now, rev: 1, deletedAt: null,
      baselineStart: t.startDate, baselineDue: t.dueDate,
    };
  });
  commit({ ...db, tasks: renumber([...db.tasks, ...copies]) }, { toast: roots.length === 1 ? `「${ix.byId.get(roots[0])!.title}」を複製しました` : `${roots.length}件を複製しました` });
  return roots.map((r) => map.get(r)!);
}

/** 並べ替え: id を beforeId の直前(null なら兄弟の末尾)へ */
export function reorderTask(id: ID, targetId: ID, place: 'before' | 'after') {
  const db = dbStore.get();
  if (id === targetId) return;
  const sorted = [...db.tasks].sort((a, b) => a.order - b.order);
  const moving = sorted.find((t) => t.id === id);
  if (!moving) return;
  const rest = sorted.filter((t) => t.id !== id);
  const i = rest.findIndex((t) => t.id === targetId);
  if (i < 0) return;
  rest.splice(place === 'before' ? i : i + 1, 0, moving);
  const now = Date.now();
  const pos = new Map(rest.map((t, k) => [t.id, k]));
  const tasks = db.tasks.map((t) => (t.order === pos.get(t.id) ? t : t.id === id ? stamp({ ...t, order: pos.get(t.id)! }, now) : { ...t, order: pos.get(t.id)! }));
  commit({ ...db, tasks });
}

export function addDependency(taskId: ID, predId: ID): boolean {
  const db = dbStore.get();
  const t = db.tasks.find((x) => x.id === taskId);
  if (!t || t.dependsOn.includes(predId)) return false;
  if (createsCycle(db.tasks.filter((x) => x.deletedAt == null), taskId, predId)) {
    toast('循環する依存関係になるため追加できません');
    return false;
  }
  updateTask(taskId, { dependsOn: [...t.dependsOn, predId] });
  return true;
}
export function removeDependency(taskId: ID, predId: ID) {
  const t = dbStore.get().tasks.find((x) => x.id === taskId);
  if (t) updateTask(taskId, { dependsOn: t.dependsOn.filter((d) => d !== predId) });
}
export function addComment(taskId: ID, text: string) {
  const db = dbStore.get();
  const t = db.tasks.find((x) => x.id === taskId);
  if (!t || !text.trim()) return;
  updateTask(taskId, { comments: [...t.comments, { id: uid('c-'), authorId: db.settings.meId, text: text.trim(), createdAt: Date.now() }] });
}
export function deleteComment(taskId: ID, cid: ID) {
  const t = dbStore.get().tasks.find((x) => x.id === taskId);
  if (t) updateTask(taskId, { comments: t.comments.filter((c) => c.id !== cid) }, { toast: 'コメントを削除しました' });
}

// ───────── プロジェクト ─────────
export function addProject(p: Partial<Project> & { name: string }): ID {
  const db = dbStore.get();
  const now = Date.now();
  const t0 = today();
  const used = new Set(db.projects.filter((x) => !x.deletedAt).map((x) => x.color));
  const color = p.color ?? PROJECT_COLORS.find((c) => !used.has(c)) ?? PROJECT_COLORS[db.projects.length % PROJECT_COLORS.length];
  const proj: Project = {
    id: uid('p-'), workspaceId: db.workspaceId, createdAt: now, updatedAt: now, deletedAt: null, rev: 1,
    description: '', startDate: t0, endDate: addDays(t0, 30), order: db.projects.length, archived: false, color, ...p,
  };
  commit({ ...db, projects: [...db.projects, proj] }, { toast: `「${proj.name}」を作成しました` });
  return proj.id;
}
export function updateProject(id: ID, patch: Partial<Project>) {
  const db = dbStore.get();
  commit({ ...db, projects: db.projects.map((p) => (p.id === id ? stamp({ ...p, ...patch, endDate: patch.endDate && patch.endDate < (patch.startDate ?? p.startDate) ? (patch.startDate ?? p.startDate) : patch.endDate ?? p.endDate }) : p)) });
}
export function deleteProject(id: ID, withTasks: boolean) {
  const db = dbStore.get();
  const now = Date.now();
  const p = db.projects.find((x) => x.id === id);
  const tasks = db.tasks.map((t) => (t.projectId !== id || t.deletedAt ? t : withTasks ? { ...t, deletedAt: now, updatedAt: now, rev: t.rev + 1 } : stamp({ ...t, projectId: null }, now)));
  commit({
    ...db,
    projects: db.projects.map((x) => (x.id === id ? { ...x, deletedAt: now, updatedAt: now, rev: x.rev + 1 } : x)),
    tasks,
    settings: db.settings.scopeProjectId === id ? { ...db.settings, scopeProjectId: null } : db.settings,
  }, { toast: `「${p?.name ?? 'プロジェクト'}」を削除しました` });
}
export function reorderProject(id: ID, dir: -1 | 1) {
  const db = dbStore.get();
  const list = db.projects.filter((p) => !p.deletedAt).sort((a, b) => a.order - b.order);
  const i = list.findIndex((p) => p.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  const pos = new Map(list.map((p, k) => [p.id, k]));
  commit({ ...db, projects: db.projects.map((p) => (pos.has(p.id) ? { ...p, order: pos.get(p.id)! } : p)) });
}

// ───────── メンバー・設定 ─────────
export function addMember(name: string) {
  const db = dbStore.get();
  const now = Date.now();
  const m: Member = { id: uid('m-'), workspaceId: db.workspaceId, name, color: PROJECT_COLORS[db.members.length % PROJECT_COLORS.length], createdAt: now, updatedAt: now, deletedAt: null, rev: 1 };
  commit({ ...db, members: [...db.members, m] });
}
export function updateMember(id: ID, patch: Partial<Member>) {
  const db = dbStore.get();
  commit({ ...db, members: db.members.map((m) => (m.id === id ? stamp({ ...m, ...patch }) : m)) });
}
export function deleteMember(id: ID) {
  const db = dbStore.get();
  const now = Date.now();
  commit({
    ...db,
    members: db.members.map((m) => (m.id === id ? { ...m, deletedAt: now, updatedAt: now, rev: m.rev + 1 } : m)),
    tasks: db.tasks.map((t) => (t.assigneeId === id ? stamp({ ...t, assigneeId: null }, now) : t)),
  }, { toast: 'メンバーを削除しました' });
}
export function setCategories(categories: string[]) {
  const db = dbStore.get();
  commit({ ...db, categories });
}
/** 表示設定は元に戻すの対象にしない */
export function setSettings(patch: Partial<Settings>) {
  const db = dbStore.get();
  commit({ ...db, settings: { ...db.settings, ...patch } }, { undoable: false });
}

// ───────── 書き出し・取り込み ─────────
export function exportJSON(): string {
  return JSON.stringify({ app: 'TASK', exportedAt: new Date().toISOString(), ...dbStore.get() }, null, 2);
}
export function exportCSV(): string {
  const ix = getIndex();
  const db = dbStore.get();
  const mem = new Map(db.members.map((m) => [m.id, m.name]));
  const head = ['タスク名', 'プロジェクト', '親タスク', '開始日', '締切日', '担当者', '優先度', 'ステータス', '進捗率', 'カテゴリー', '依存タスク', 'マイルストーン', '説明', 'メモ'];
  const pr = { high: '高', medium: '中', low: '低' } as const;
  const st = { todo: '未着手', in_progress: '進行中', on_hold: '保留', done: '完了' } as const;
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [...ix.tasks].sort((a, b) => a.order - b.order).map((t) => {
    const e = ix.eff.get(t.id)!;
    return [t.title, ix.projectById.get(t.projectId ?? '')?.name ?? '', ix.byId.get(t.parentId ?? '')?.title ?? '', e.start, e.due, mem.get(t.assigneeId ?? '') ?? '', pr[t.priority], st[e.status], e.progress, t.category,
      t.dependsOn.map((d) => ix.byId.get(d)?.title).filter(Boolean).join(' / '), t.milestone ? 'はい' : '', t.description, t.notes].map(q).join(',');
  });
  return '﻿' + [head.map(q).join(','), ...rows].join('\r\n');
}
export function importJSON(text: string, mode: 'replace' | 'merge'): boolean {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { toast('JSON ファイルを読み込めませんでした'); return false; }
  const inc = normalizeDB(raw);
  if (!inc) { toast('TASK のバックアップではないようです'); return false; }
  const cur = dbStore.get();
  const next = mode === 'replace' ? { ...inc, settings: { ...inc.settings, scopeProjectId: null } } : mergeDB(cur, inc);
  commit(next, { toast: mode === 'replace' ? `${inc.tasks.filter((t) => !t.deletedAt).length}件のタスクを読み込みました` : 'バックアップを結合しました' });
  return true;
}
export function restoreSnapshot(data: DB) {
  const n = normalizeDB(data);
  if (n) commit(n, { toast: 'バックアップから復元しました' });
}
export function resetToSample() {
  commit(sampleDB(), { toast: 'サンプルデータに戻しました' });
}
/** 最初から入っているサンプルだけを削除する。自分で追加したタスクは残す */
export function removeSample() {
  const db = dbStore.get();
  const now = Date.now();
  const gone = new Set<ID>();
  for (const x of [...db.members, ...db.projects, ...db.tasks]) if (x.sample && !x.deletedAt && x.id !== db.settings.meId) gone.add(x.id);
  if (!gone.size) return;
  const kill = <T extends { id: ID; deletedAt: number | null; rev: number; updatedAt: number }>(x: T): T => (gone.has(x.id) ? { ...x, deletedAt: now, updatedAt: now, rev: x.rev + 1 } : x);
  const tasks = db.tasks.map((t) => {
    if (gone.has(t.id)) return kill(t);
    const fix = {
      projectId: t.projectId && gone.has(t.projectId) ? null : t.projectId,
      parentId: t.parentId && gone.has(t.parentId) ? null : t.parentId,
      assigneeId: t.assigneeId && gone.has(t.assigneeId) ? null : t.assigneeId,
      dependsOn: t.dependsOn.filter((d) => !gone.has(d)),
    };
    const changed = fix.projectId !== t.projectId || fix.parentId !== t.parentId || fix.assigneeId !== t.assigneeId || fix.dependsOn.length !== t.dependsOn.length;
    return changed ? stamp({ ...t, ...fix }, now) : t;
  });
  commit({
    ...db,
    members: db.members.map(kill),
    projects: db.projects.map(kill),
    tasks,
    settings: db.settings.scopeProjectId && gone.has(db.settings.scopeProjectId) ? { ...db.settings, scopeProjectId: null } : db.settings,
  }, { toast: 'サンプルを削除しました' });
}
export function hasSample(db: DB) {
  return db.tasks.some((t) => t.sample && !t.deletedAt) || db.projects.some((p) => p.sample && !p.deletedAt);
}
export function clearAll() {
  const db = dbStore.get();
  const fresh = emptyDB();
  commit({ ...fresh, members: db.members.filter((m) => !m.deletedAt && (!m.sample || m.id === db.settings.meId)), settings: { ...fresh.settings, meId: db.settings.meId, theme: db.settings.theme, hideSampleNotice: db.settings.hideSampleNotice } }, { toast: 'すべてのタスクとプロジェクトを削除しました' });
}

/** テスト用 */
export function __resetForTest(db: DB) { past.length = 0; dbStore.set(db); }
