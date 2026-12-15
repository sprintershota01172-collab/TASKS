import type { DB, ID, Project, Status, Task } from './types';
import { PRIORITY_RANK } from './types';
import { diffDays, maxDate, minDate, today, type ISODate } from '../lib/date';

export interface Eff {
  start: ISODate;
  due: ISODate;
  progress: number;
  status: Status;
  isParent: boolean;
  depth: number;
  overdue: boolean;
  /** 超過日数(超過していなければ0) */
  lateDays: number;
}

export interface Index {
  tasks: Task[];
  byId: Map<ID, Task>;
  children: Map<ID | null, Task[]>;
  eff: Map<ID, Eff>;
  projects: Project[];
  projectById: Map<ID, Project>;
  successors: Map<ID, ID[]>;
  today: ISODate;
}

export const alive = <T extends { deletedAt: number | null }>(xs: T[]) => xs.filter((x) => x.deletedAt == null);

export function byOrder(a: { order: number }, b: { order: number }) {
  return a.order - b.order;
}

export function buildIndex(db: DB, t: ISODate = today()): Index {
  const tasks = alive(db.tasks);
  const byId = new Map(tasks.map((x) => [x.id, x]));
  const children = new Map<ID | null, Task[]>();
  for (const x of tasks) {
    const p = x.parentId && byId.has(x.parentId) ? x.parentId : null;
    if (!children.has(p)) children.set(p, []);
    children.get(p)!.push(x);
  }
  for (const list of children.values()) list.sort(byOrder);

  const eff = new Map<ID, Eff>();
  const visiting = new Set<ID>();
  const calc = (x: Task, depth: number): Eff => {
    const hit = eff.get(x.id);
    if (hit) return hit;
    visiting.add(x.id);
    const kids = (children.get(x.id) || []).filter((k) => !visiting.has(k.id));
    let e: Eff;
    if (kids.length === 0) {
      const done = x.status === 'done';
      const lateDays = !done && x.dueDate < t ? diffDays(t, x.dueDate) : 0;
      e = { start: x.startDate, due: x.dueDate, progress: done ? 100 : x.progress, status: x.status, isParent: false, depth, overdue: lateDays > 0, lateDays };
    } else {
      const ks = kids.map((k) => calc(k, depth + 1));
      let start = ks[0].start, due = ks[0].due, w = 0, p = 0;
      for (const k of ks) {
        start = minDate(start, k.start);
        due = maxDate(due, k.due);
        const dur = Math.max(1, diffDays(k.due, k.start) + 1);
        w += dur; p += dur * k.progress;
      }
      const progress = Math.round(p / w);
      const all = ks.every((k) => k.status === 'done');
      const status: Status = all ? 'done' : ks.some((k) => k.status === 'in_progress' || k.status === 'done') ? 'in_progress' : ks.every((k) => k.status === 'on_hold') ? 'on_hold' : 'todo';
      const lateDays = status !== 'done' && due < t ? diffDays(t, due) : 0;
      e = { start, due, progress, status, isParent: true, depth, overdue: ks.some((k) => k.overdue) || lateDays > 0, lateDays };
    }
    visiting.delete(x.id);
    eff.set(x.id, e);
    return e;
  };
  const roots = children.get(null) || [];
  for (const r of roots) calc(r, 0);
  for (const x of tasks) if (!eff.has(x.id)) calc(x, 0);

  const successors = new Map<ID, ID[]>();
  for (const x of tasks) for (const p of x.dependsOn) {
    if (!byId.has(p)) continue;
    if (!successors.has(p)) successors.set(p, []);
    successors.get(p)!.push(x.id);
  }
  const projects = alive(db.projects).sort(byOrder);
  return { tasks, byId, children, eff, projects, projectById: new Map(projects.map((p) => [p.id, p])), successors, today: t };
}

/** 葉タスク(子を持たないタスク)だけ。集計の重複を避けるため */
export function leaves(ix: Index, projectId: ID | null | undefined): Task[] {
  return ix.tasks.filter((x) => !(ix.children.get(x.id)?.length) && (projectId === undefined || projectId === null ? true : x.projectId === projectId));
}

export interface ProjectStats {
  total: number;
  done: number;
  overdue: number;
  progress: number;
  start: ISODate | null;
  due: ISODate | null;
  /** 期間の経過率(予定上の進捗) */
  expected: number;
}

export function projectStats(ix: Index, projectId: ID | null, p?: Project): ProjectStats {
  const ls = leaves(ix, projectId ?? undefined).filter((x) => projectId === null || x.projectId === projectId);
  let w = 0, s = 0, done = 0, overdue = 0;
  let start: ISODate | null = p?.startDate ?? null, due: ISODate | null = p?.endDate ?? null;
  for (const x of ls) {
    const e = ix.eff.get(x.id)!;
    const dur = Math.max(1, diffDays(e.due, e.start) + 1);
    w += dur; s += dur * e.progress;
    if (e.status === 'done') done++;
    if (e.overdue) overdue++;
    if (!p) {
      start = start ? minDate(start, e.start) : e.start;
      due = due ? maxDate(due, e.due) : e.due;
    }
  }
  let expected = 0;
  if (start && due) {
    const total = diffDays(due, start) + 1;
    const el = diffDays(ix.today, start) + 1;
    expected = Math.max(0, Math.min(100, Math.round((el / Math.max(1, total)) * 100)));
  }
  return { total: ls.length, done, overdue, progress: w ? Math.round(s / w) : 0, start, due, expected };
}

export type SortKey = 'manual' | 'priority' | 'due' | 'progress' | 'title';

export function compareTasks(ix: Index, key: SortKey) {
  return (a: Task, b: Task): number => {
    const ea = ix.eff.get(a.id)!, eb = ix.eff.get(b.id)!;
    switch (key) {
      case 'priority':
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || ea.due.localeCompare(eb.due);
      case 'due':
        return ea.due.localeCompare(eb.due) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      case 'progress':
        return eb.progress - ea.progress;
      case 'title':
        return a.title.localeCompare(b.title, 'ja');
      default:
        return a.order - b.order;
    }
  };
}

/** 祖先IDの一覧(近い順) */
export function ancestors(ix: Index, id: ID): ID[] {
  const out: ID[] = [];
  let cur = ix.byId.get(id)?.parentId ?? null;
  const seen = new Set<ID>();
  while (cur && ix.byId.has(cur) && !seen.has(cur)) {
    out.push(cur); seen.add(cur);
    cur = ix.byId.get(cur)!.parentId;
  }
  return out;
}

export function descendants(ix: Index, id: ID): ID[] {
  const out: ID[] = [];
  const stack = [...(ix.children.get(id) || [])];
  const seen = new Set<ID>([id]);
  while (stack.length) {
    const x = stack.pop()!;
    if (seen.has(x.id)) continue;
    seen.add(x.id); out.push(x.id);
    stack.push(...(ix.children.get(x.id) || []));
  }
  return out;
}

export function isActiveOn(e: Eff, d: ISODate) {
  return e.start <= d && d <= e.due;
}
