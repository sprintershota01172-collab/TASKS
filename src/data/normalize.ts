import type { DB, Member, Project, Task, Comment } from './types';
import { isValidISO, today } from '../lib/date';
import { defaultSettings, markLegacySample, WORKSPACE_ID } from './sample';
import { uid } from '../lib/id';

const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown, d = false) => (typeof v === 'boolean' ? v : d);
const date = (v: unknown, d: string) => (isValidISO(v) ? v : d);
const oneOf = <T extends string>(v: unknown, xs: readonly T[], d: T): T => (xs.includes(v as T) ? (v as T) : d);

/** 読み込んだデータ・取り込んだファイルを検証し、足りない項目を補う。DBとして使えなければ null */
export function normalizeDB(raw: unknown): DB | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.tasks) || !Array.isArray(r.projects)) return null;
  const now = Date.now();
  const t0 = today();
  const ws = str(r.workspaceId, WORKSPACE_ID);
  const ent = (o: Record<string, unknown>) => ({
    id: str(o.id) || uid(),
    workspaceId: str(o.workspaceId, ws),
    createdAt: num(o.createdAt, now),
    updatedAt: num(o.updatedAt, now),
    deletedAt: typeof o.deletedAt === 'number' ? o.deletedAt : null,
    rev: num(o.rev, 1),
    ...(o.sample === true ? { sample: true as const } : {}),
  });
  const members: Member[] = (Array.isArray(r.members) ? r.members : []).filter(Boolean).map((o: Record<string, unknown>) => ({
    ...ent(o), name: str(o.name, '名前なし'), color: str(o.color, '#64748B'),
  }));
  const projects: Project[] = r.projects.filter(Boolean).map((o: Record<string, unknown>, i: number) => {
    const s = date(o.startDate, t0);
    const e = date(o.endDate, s);
    return { ...ent(o), name: str(o.name, '無題のプロジェクト'), color: str(o.color, '#4C6FFF'), description: str(o.description), startDate: s, endDate: e < s ? s : e, order: num(o.order, i), archived: bool(o.archived) };
  });
  const tasks: Task[] = r.tasks.filter(Boolean).map((o: Record<string, unknown>, i: number) => {
    const s = date(o.startDate, t0);
    let d = date(o.dueDate, s);
    if (d < s) d = s;
    const status = oneOf(o.status, ['todo', 'in_progress', 'on_hold', 'done'] as const, 'todo');
    const comments: Comment[] = (Array.isArray(o.comments) ? o.comments : []).filter(Boolean).map((c: Record<string, unknown>) => ({
      id: str(c.id) || uid('c-'), authorId: typeof c.authorId === 'string' ? c.authorId : null, text: str(c.text), createdAt: num(c.createdAt, now),
    }));
    return {
      ...ent(o),
      title: str(o.title, '無題のタスク'),
      description: str(o.description),
      notes: str(o.notes),
      projectId: typeof o.projectId === 'string' ? o.projectId : null,
      parentId: typeof o.parentId === 'string' ? o.parentId : null,
      startDate: s,
      dueDate: d,
      baselineStart: date(o.baselineStart, s),
      baselineDue: date(o.baselineDue, d),
      assigneeId: typeof o.assigneeId === 'string' ? o.assigneeId : null,
      priority: oneOf(o.priority, ['high', 'medium', 'low'] as const, 'medium'),
      status,
      progress: Math.max(0, Math.min(100, Math.round(num(o.progress, status === 'done' ? 100 : 0)))),
      category: str(o.category),
      dependsOn: (Array.isArray(o.dependsOn) ? o.dependsOn : []).filter((x: unknown): x is string => typeof x === 'string'),
      milestone: bool(o.milestone),
      comments,
      order: num(o.order, i),
      completedAt: typeof o.completedAt === 'number' ? o.completedAt : status === 'done' ? now : null,
      collapsed: bool(o.collapsed),
    };
  });
  const st = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>;
  const def = defaultSettings();
  const meId = typeof st.meId === 'string' ? st.meId : members[0]?.id ?? null;
  return markLegacySample({
    schema: 1,
    workspaceId: ws,
    workspaceName: str(r.workspaceName, 'マイワークスペース'),
    members,
    projects,
    tasks,
    categories: (Array.isArray(r.categories) ? r.categories : []).filter((x: unknown): x is string => typeof x === 'string'),
    settings: {
      autoSchedule: bool(st.autoSchedule, def.autoSchedule),
      theme: oneOf(st.theme, ['auto', 'light', 'dark'] as const, 'auto'),
      ganttDayWidth: Math.max(1, Math.min(64, num(st.ganttDayWidth, def.ganttDayWidth))),
      ganttShowNames: bool(st.ganttShowNames, def.ganttShowNames),
      scopeProjectId: typeof st.scopeProjectId === 'string' ? st.scopeProjectId : null,
      meId,
      hideSampleNotice: bool(st.hideSampleNotice, false),
    },
    savedAt: num(r.savedAt, 0),
  });
}
