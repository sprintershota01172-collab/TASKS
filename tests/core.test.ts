import { describe, expect, it, beforeEach } from 'vitest';
import { addDays, addMonths, diffDays, startOfWeek, fmtRelative, isValidISO, endOfMonth } from '../src/lib/date';
import { sampleDB, emptyDB } from '../src/data/sample';
import { buildIndex, projectStats } from '../src/data/derive';
import { cascade, createsCycle } from '../src/data/schedule';
import { normalizeDB } from '../src/data/normalize';
import { mergeEntities } from '../src/data/sync';
import * as S from '../src/data/store';
import type { Task } from '../src/data/types';

const T0 = '2026-12-15';

describe('date', () => {
  it('計算', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2027-03-01', '2027-02-28')).toBe(1);
    expect(startOfWeek('2026-12-20')).toBe('2026-12-14'); // 日曜 → 月曜
    expect(startOfWeek('2026-12-14')).toBe('2026-12-14');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(endOfMonth('2028-02-03')).toBe('2028-02-29');
    expect(fmtRelative('2026-12-16', T0)).toBe('明日');
    expect(fmtRelative('2026-12-12', T0)).toBe('3日前');
    expect(isValidISO('2026-02-30')).toBe(false);
  });
});

describe('derive', () => {
  it('親タスクは子の期間と進捗をまとめる', () => {
    const db = sampleDB(T0);
    const ix = buildIndex(db, T0);
    const req = db.tasks.find((t) => t.title === '要件定義')!;
    const e = ix.eff.get(req.id)!;
    expect(e.isParent).toBe(true);
    expect(e.start).toBe(addDays(T0, -24));
    expect(e.due).toBe(addDays(T0, -10));
    expect(e.progress).toBe(100);
    expect(e.status).toBe('done');
  });
  it('期限超過を判定する', () => {
    const db = sampleDB(T0);
    const ix = buildIndex(db, T0);
    const wf = db.tasks.find((t) => t.title === 'サイトマップとワイヤーフレーム')!;
    expect(ix.eff.get(wf.id)!.overdue).toBe(true);
    expect(ix.eff.get(wf.id)!.lateDays).toBe(1);
  });
  it('プロジェクト統計', () => {
    const db = sampleDB(T0);
    const ix = buildIndex(db, T0);
    const st = projectStats(ix, db.projects[0].id, db.projects[0]);
    expect(st.total).toBeGreaterThan(5);
    expect(st.progress).toBeGreaterThan(0);
    expect(st.progress).toBeLessThan(100);
  });
});

function mk(id: string, s: string, d: string, deps: string[] = [], parentId: string | null = null): Task {
  return { ...emptyTask(), id, startDate: s, dueDate: d, dependsOn: deps, parentId };
}
function emptyTask(): Task {
  return { id: '', workspaceId: 'w', createdAt: 0, updatedAt: 0, deletedAt: null, rev: 1, title: 'x', description: '', notes: '', projectId: null, parentId: null, startDate: T0, dueDate: T0, baselineStart: T0, baselineDue: T0, assigneeId: null, priority: 'medium', status: 'todo', progress: 0, category: '', dependsOn: [], milestone: false, comments: [], order: 0, completedAt: null, collapsed: false };
}

describe('schedule', () => {
  it('後続タスクを期間を保って後ろへずらす(連鎖)', () => {
    const tasks = [mk('a', '2026-12-01', '2026-12-10'), mk('b', '2026-12-05', '2026-12-07', ['a']), mk('c', '2026-12-08', '2026-12-09', ['b'])];
    const r = cascade(tasks, ['a']);
    const b = r.tasks.find((t) => t.id === 'b')!, c = r.tasks.find((t) => t.id === 'c')!;
    expect([b.startDate, b.dueDate]).toEqual(['2026-12-11', '2026-12-13']);
    expect([c.startDate, c.dueDate]).toEqual(['2026-12-14', '2026-12-15']);
    expect(r.moved.sort()).toEqual(['b', 'c']);
  });
  it('余裕があれば動かさない', () => {
    const tasks = [mk('a', '2026-12-01', '2026-12-03'), mk('b', '2026-12-10', '2026-12-12', ['a'])];
    expect(cascade(tasks, ['a']).moved).toEqual([]);
  });
  it('親タスクが後続なら子ごと動かす', () => {
    const tasks = [mk('a', '2026-12-01', '2026-12-10'), mk('P', '2026-12-01', '2026-12-01', ['a']), mk('k1', '2026-12-05', '2026-12-06', [], 'P'), mk('k2', '2026-12-07', '2026-12-08', [], 'P')];
    const r = cascade(tasks, ['a']);
    expect(r.tasks.find((t) => t.id === 'k1')!.startDate).toBe('2026-12-11');
    expect(r.tasks.find((t) => t.id === 'k2')!.dueDate).toBe('2026-12-14');
  });
  it('循環を検出する', () => {
    const tasks = [mk('a', T0, T0), mk('b', T0, T0, ['a']), mk('c', T0, T0, ['b'])];
    expect(createsCycle(tasks, 'a', 'c')).toBe(true);
    expect(createsCycle(tasks, 'c', 'a')).toBe(false);
  });
});

describe('normalize / sync', () => {
  it('壊れたデータを補正する', () => {
    const n = normalizeDB({ tasks: [{ id: 'x', title: 5, startDate: '2026-12-10', dueDate: '2026-12-01', status: 'zzz', progress: 300 }], projects: [] })!;
    expect(n.tasks[0].title).toBe('無題のタスク');
    expect(n.tasks[0].dueDate).toBe('2026-12-10');
    expect(n.tasks[0].status).toBe('todo');
    expect(n.tasks[0].progress).toBe(100);
    expect(normalizeDB({ foo: 1 })).toBeNull();
  });
  it('後勝ちマージ', () => {
    const a = [{ ...emptyTask(), id: '1', title: 'old', updatedAt: 1 }, { ...emptyTask(), id: '2', updatedAt: 5 }];
    const b = [{ ...emptyTask(), id: '1', title: 'new', updatedAt: 2 }, { ...emptyTask(), id: '2', deletedAt: 3, updatedAt: 3 }, { ...emptyTask(), id: '3', updatedAt: 1 }];
    const m = mergeEntities(a, b);
    expect(m.find((x) => x.id === '1')!.title).toBe('new');
    expect(m.find((x) => x.id === '2')!.deletedAt).toBeNull();
    expect(m).toHaveLength(3);
  });
});

describe('store', () => {
  beforeEach(() => S.__resetForTest(sampleDB()));
  it('追加・更新・完了・元に戻す', () => {
    const id = S.addTask({ title: '請求書を送る' });
    expect(S.getIndex().byId.get(id)!.title).toBe('請求書を送る');
    S.updateTask(id, { progress: 100 });
    expect(S.getIndex().byId.get(id)!.status).toBe('done');
    S.undo();
    expect(S.getIndex().byId.get(id)!.status).toBe('todo');
    S.deleteTasks([id]);
    expect(S.getIndex().byId.has(id)).toBe(false);
    S.undo();
    expect(S.getIndex().byId.has(id)).toBe(true);
  });
  it('親を動かすと子孫も動き、依存先も押し出される', () => {
    const ix = S.getIndex();
    const des = ix.tasks.find((t) => t.title === 'デザイン')!;
    const e = ix.eff.get(des.id)!;
    const i1 = ix.tasks.find((t) => t.title === 'HTML/CSS コーディング')!;
    const before = ix.eff.get(i1.id)!.start;
    S.setDates(des.id, addDays(e.start, 5), addDays(e.due, 5));
    const ix2 = S.getIndex();
    expect(ix2.eff.get(des.id)!.start).toBe(addDays(e.start, 5));
    expect(ix2.eff.get(i1.id)!.start > before).toBe(true);
  });
  it('複製は子タスクも複製し、元は残す', () => {
    const ix = S.getIndex();
    const des = ix.tasks.find((t) => t.title === 'デザイン')!;
    const n = ix.tasks.length;
    const [copy] = S.duplicateTasks([des.id]);
    const ix2 = S.getIndex();
    expect(ix2.tasks.length).toBe(n + 4);
    expect(ix2.children.get(copy)!.length).toBe(3);
  });
  it('並べ替え', () => {
    const ix = S.getIndex();
    const [a, b] = [...ix.tasks].sort((x, y) => x.order - y.order);
    S.reorderTask(a.id, b.id, 'after');
    const ix2 = S.getIndex();
    expect(ix2.byId.get(a.id)!.order).toBeGreaterThan(ix2.byId.get(b.id)!.order);
  });
  it('循環する依存は追加できない', () => {
    const ix = S.getIndex();
    const d1 = ix.tasks.find((t) => t.title === 'サイトマップとワイヤーフレーム')!;
    const d2 = ix.tasks.find((t) => t.title === 'トップページ デザインカンプ')!;
    expect(S.addDependency(d1.id, d2.id)).toBe(false);
  });
  it('CSV と JSON の書き出し・取り込み', () => {
    const csv = S.exportCSV();
    expect(csv.split('\r\n').length).toBe(S.getIndex().tasks.length + 1);
    const json = S.exportJSON();
    S.clearAll();
    expect(S.getIndex().tasks.length).toBe(0);
    expect(S.importJSON(json, 'replace')).toBe(true);
    expect(S.getIndex().tasks.length).toBeGreaterThan(30);
    expect(S.importJSON('{"a":1}', 'replace')).toBe(false);
  });
});

describe('sample data', () => {
  it('依存関係に矛盾がない', () => {
    const db = sampleDB(T0);
    const ix = buildIndex(db, T0);
    for (const t of ix.tasks) for (const p of t.dependsOn) {
      expect(ix.eff.get(t.id)!.start > ix.eff.get(p)!.due, `${ix.byId.get(p)!.title} → ${t.title}`).toBe(true);
    }
  });
});

describe('サンプルの削除', () => {
  beforeEach(() => S.__resetForTest(sampleDB()));
  it('サンプルだけを消し、自分のタスクは残して付け替える', () => {
    const db0 = S.dbStore.get();
    const proj = db0.projects[0];
    const parent = db0.tasks.find((t) => t.title === '要件定義')!;
    const sampleMember = db0.members.find((m) => m.sample)!;
    const mine = S.addTask({ title: '自分のタスク', projectId: proj.id, assigneeId: sampleMember.id });
    const child = S.addTask({ title: '自分の子タスク', parentId: parent.id });
    const copy = S.duplicateTasks([db0.tasks.find((t) => t.title === '競合5社のサイト調査')!.id])[0];
    expect(S.hasSample(S.dbStore.get())).toBe(true);
    S.removeSample();
    const db = S.dbStore.get();
    expect(S.hasSample(db)).toBe(false);
    const left = S.getIndex().tasks;
    expect(left.map((t) => t.id).sort()).toEqual([mine, child, copy].sort());
    const m = left.find((t) => t.id === mine)!;
    expect(m.projectId).toBeNull();
    expect(m.assigneeId).toBeNull();
    expect(left.find((t) => t.id === child)!.parentId).toBeNull();
    expect(db.members.filter((x) => !x.deletedAt).map((x) => x.id)).toEqual([db.settings.meId]);
    expect(db.projects.every((p) => p.deletedAt)).toBe(true);
    S.undo();
    expect(S.hasSample(S.dbStore.get())).toBe(true);
  });
  it('目印のない古い保存データでもサンプルを見分ける', () => {
    const old = sampleDB(T0);
    const strip = <X extends { sample?: true }>(x: X) => { const { sample: _s, ...r } = x; return r; };
    const raw = { ...old, members: old.members.map(strip), projects: old.projects.map(strip), tasks: [...old.tasks.map(strip), { ...strip(old.tasks[0]), id: 'mine', title: '要件定義', createdAt: 123 }] };
    const n = normalizeDB(JSON.parse(JSON.stringify(raw)))!;
    expect(n.tasks.filter((t) => t.sample).length).toBe(old.tasks.length);
    expect(n.tasks.find((t) => t.id === 'mine')!.sample).toBeUndefined();
    expect(n.members.find((m) => m.id === old.settings.meId)!.sample).toBeUndefined();
    const clean = normalizeDB(JSON.parse(JSON.stringify(emptyDB())))!;
    expect(clean.tasks.length).toBe(0);
  });
});
