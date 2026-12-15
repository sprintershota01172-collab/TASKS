import type { DB, Entity } from './types';

/**
 * クラウド同期の入口。いまは端末内だけで動くが、サーバーを用意したら
 * この形のアダプタを実装して pull → merge → push するだけで同期できる。
 */
export interface SyncAdapter {
  /** since 以降に変更されたエンティティを取ってくる */
  pull(workspaceId: string, since: number): Promise<Partial<Pick<DB, 'tasks' | 'projects' | 'members'>>>;
  /** ローカルで変更されたエンティティを送る */
  push(workspaceId: string, changes: Partial<Pick<DB, 'tasks' | 'projects' | 'members'>>): Promise<void>;
}

/** エンティティ単位の後勝ちマージ。削除の印(deletedAt)も updatedAt で比べる */
export function mergeEntities<T extends Entity>(local: T[], remote: T[]): T[] {
  const map = new Map(local.map((x) => [x.id, x]));
  for (const r of remote) {
    const l = map.get(r.id);
    if (!l || r.updatedAt > l.updatedAt || (r.updatedAt === l.updatedAt && r.rev > l.rev)) map.set(r.id, r);
  }
  return [...map.values()];
}

export function mergeDB(local: DB, remote: DB): DB {
  const cats = new Set([...local.categories, ...remote.categories]);
  return {
    ...local,
    members: mergeEntities(local.members, remote.members),
    projects: mergeEntities(local.projects, remote.projects),
    tasks: mergeEntities(local.tasks, remote.tasks),
    categories: [...cats],
  };
}

/** since 以降の変更分(push 用) */
export function changesSince(db: DB, since: number) {
  const f = <T extends Entity>(xs: T[]) => xs.filter((x) => x.updatedAt > since);
  return { tasks: f(db.tasks), projects: f(db.projects), members: f(db.members) };
}
