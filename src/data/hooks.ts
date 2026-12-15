import { useMemo } from 'react';
import { useDB, useIndex } from './store';
import type { Task } from './types';
import type { Index } from './derive';

/** 現在のスコープ(選択中のプロジェクト。null なら全体)に入るタスク */
export function useScope(): { ix: Index; scope: string | null; tasks: Task[]; leaves: Task[] } {
  const ix = useIndex();
  const scope = useDB((d) => d.settings.scopeProjectId);
  return useMemo(() => {
    const tasks = scope ? ix.tasks.filter((t) => t.projectId === scope) : ix.tasks.filter((t) => !t.projectId || ix.projectById.has(t.projectId));
    const leaves = tasks.filter((t) => !ix.children.get(t.id)?.length);
    return { ix, scope, tasks, leaves };
  }, [ix, scope]);
}

export function useMembers() {
  const members = useDB((d) => d.members);
  return useMemo(() => {
    const alive = members.filter((m) => !m.deletedAt);
    return { list: alive, byId: new Map(alive.map((m) => [m.id, m])) };
  }, [members]);
}
