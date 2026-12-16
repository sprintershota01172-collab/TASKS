import type { ISODate } from '../lib/date';

export type ID = string;

/**
 * 同期を見越した共通項目。
 * - updatedAt: 最後に変更した時刻(ミリ秒)。エンティティ単位の後勝ちマージに使う
 * - deletedAt: 削除の印(トゥームストーン)。同期先に削除を伝えるため、物理削除はしない
 * - rev: 端末内での更新回数
 * - workspaceId: 将来の複数人共有で、データの持ち主を区別する
 */
export interface Entity {
  id: ID;
  workspaceId: ID;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  rev: number;
  /** 最初から入っているサンプルデータ。まとめて削除するときの目印 */
  sample?: true;
}

export type Priority = 'high' | 'medium' | 'low';
export type Status = 'todo' | 'in_progress' | 'on_hold' | 'done';

export interface Member extends Entity {
  name: string;
  color: string;
}

export interface Project extends Entity {
  name: string;
  color: string;
  description: string;
  startDate: ISODate;
  endDate: ISODate;
  order: number;
  archived: boolean;
}

export interface Comment {
  id: ID;
  authorId: ID | null;
  text: string;
  createdAt: number;
}

export interface Task extends Entity {
  title: string;
  description: string;
  notes: string;
  projectId: ID | null;
  parentId: ID | null;
  startDate: ISODate;
  dueDate: ISODate;
  /** 作成時の予定(予定と実績の比較に使う) */
  baselineStart: ISODate;
  baselineDue: ISODate;
  assigneeId: ID | null;
  priority: Priority;
  status: Status;
  progress: number;
  category: string;
  /** 先行タスク(終了 → 開始) */
  dependsOn: ID[];
  milestone: boolean;
  comments: Comment[];
  order: number;
  completedAt: number | null;
  collapsed: boolean;
}

export type GanttScale = 'day' | 'week' | 'month' | 'quarter';
export type Theme = 'auto' | 'light' | 'dark';

export interface Settings {
  autoSchedule: boolean;
  theme: Theme;
  ganttDayWidth: number;
  ganttShowNames: boolean;
  scopeProjectId: ID | null;
  meId: ID | null;
  /** サンプルの案内を閉じた */
  hideSampleNotice: boolean;
}

export interface DB {
  schema: 1;
  workspaceId: ID;
  workspaceName: string;
  members: Member[];
  projects: Project[];
  tasks: Task[];
  categories: string[];
  settings: Settings;
  savedAt: number;
}

export const PRIORITY_LABEL: Record<Priority, string> = { high: '高', medium: '中', low: '低' };
export const STATUS_LABEL: Record<Status, string> = { todo: '未着手', in_progress: '進行中', on_hold: '保留', done: '完了' };
export const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
export const STATUSES: Status[] = ['todo', 'in_progress', 'on_hold', 'done'];
export const PRIORITIES: Priority[] = ['high', 'medium', 'low'];

// 色覚の多様性を検証済みの順序(隣どうしを見分けやすく並べている)
export const PROJECT_COLORS = ['#4C6FFF', '#D96A2B', '#16936C', '#8B5CF6', '#A8820F', '#D9467A', '#1A8FA8'];
