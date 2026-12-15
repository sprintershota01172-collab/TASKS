import type { ID, Task } from './types';
import { addDays, diffDays, maxDate } from '../lib/date';

/** id の先行タスクをたどって target に到達するなら、target → id を追加すると循環になる */
export function createsCycle(tasks: Task[], taskId: ID, predId: ID): boolean {
  if (taskId === predId) return true;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const stack = [predId];
  const seen = new Set<ID>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === taskId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const t = byId.get(cur);
    if (t) stack.push(...t.dependsOn);
  }
  return false;
}

function childrenMap(tasks: Task[]) {
  const m = new Map<ID, Task[]>();
  for (const t of tasks) if (t.parentId) {
    if (!m.has(t.parentId)) m.set(t.parentId, []);
    m.get(t.parentId)!.push(t);
  }
  return m;
}

/** 子を持つタスクは子の範囲で日付を決める */
function span(id: ID, byId: Map<ID, Task>, kids: Map<ID, Task[]>, seen = new Set<ID>()): [string, string] {
  const t = byId.get(id)!;
  const ks = (kids.get(id) || []).filter((k) => !seen.has(k.id));
  if (!ks.length) return [t.startDate, t.dueDate];
  seen.add(id);
  let s = '9999-12-31', e = '0000-01-01';
  for (const k of ks) {
    const [a, b] = span(k.id, byId, kids, seen);
    if (a < s) s = a;
    if (b > e) e = b;
  }
  return [s, e];
}

function leafIds(id: ID, kids: Map<ID, Task[]>): ID[] {
  const ks = kids.get(id);
  if (!ks || !ks.length) return [id];
  const out: ID[] = [];
  const stack = [...ks];
  const seen = new Set<ID>();
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k.id)) continue;
    seen.add(k.id);
    const kk = kids.get(k.id);
    if (kk && kk.length) stack.push(...kk); else out.push(k.id);
  }
  return out;
}

/**
 * 先行タスクの終了日より前に始まってしまう後続タスクを、期間を保ったまま後ろへずらす。
 * 返り値: 変更後のタスク配列と、動かしたタスクのID
 */
export function cascade(tasks: Task[], changed: ID[], now = Date.now()): { tasks: Task[]; moved: ID[] } {
  const live = tasks.filter((t) => t.deletedAt == null);
  const byId = new Map(live.map((t) => [t.id, { ...t }]));
  const kids = childrenMap([...byId.values()]);
  const succ = new Map<ID, ID[]>();
  for (const t of byId.values()) for (const p of t.dependsOn) {
    if (!succ.has(p)) succ.set(p, []);
    succ.get(p)!.push(t.id);
  }
  const moved = new Set<ID>();
  const queue = [...changed];
  // 子が動けば親の範囲も変わるので、祖先も起点に含める
  for (const id of changed) {
    let p = byId.get(id)?.parentId;
    const seen = new Set<ID>();
    while (p && byId.has(p) && !seen.has(p)) { queue.push(p); seen.add(p); p = byId.get(p)!.parentId; }
  }
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    const pid = queue.shift()!;
    if (!byId.has(pid)) continue;
    const [, pEnd] = span(pid, byId, kids);
    for (const sid of succ.get(pid) || []) {
      if (!byId.has(sid)) continue;
      const [sStart] = span(sid, byId, kids);
      // 先行タスクが後続タスクの祖先・子孫なら無視(親子間の依存は扱わない)
      const need = addDays(pEnd, 1);
      if (sStart >= need) continue;
      const delta = diffDays(need, sStart);
      for (const lid of leafIds(sid, kids)) {
        const t = byId.get(lid)!;
        t.startDate = addDays(t.startDate, delta);
        t.dueDate = addDays(t.dueDate, delta);
        t.updatedAt = now; t.rev += 1;
        moved.add(lid);
      }
      queue.push(sid);
      let p = byId.get(sid)?.parentId;
      const seen = new Set<ID>();
      while (p && byId.has(p) && !seen.has(p)) { queue.push(p); seen.add(p); p = byId.get(p)!.parentId; }
    }
  }
  const out = tasks.map((t) => byId.get(t.id) ?? t);
  return { tasks: out, moved: [...moved] };
}

/** 先行タスクの終了日の翌日(制約の最早開始日)。なければ null */
export function earliestStart(tasks: Task[], id: ID): string | null {
  const byId = new Map(tasks.filter((t) => t.deletedAt == null).map((t) => [t.id, t]));
  const kids = childrenMap([...byId.values()]);
  const t = byId.get(id);
  if (!t) return null;
  let es: string | null = null;
  for (const p of t.dependsOn) {
    if (!byId.has(p)) continue;
    const [, e] = span(p, byId, kids);
    const n = addDays(e, 1);
    es = es ? maxDate(es, n) : n;
  }
  return es;
}
