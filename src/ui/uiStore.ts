import { createStore, useStore } from '../lib/store';
import type { ID, Task } from '../data/types';
import type { ISODate } from '../lib/date';
import { today } from '../lib/date';

export type Tab = 'home' | 'tasks' | 'gantt' | 'calendar' | 'analytics';
export type CalMode = 'month' | 'week' | 'day';
export type SheetState =
  | null
  | { kind: 'task'; id: ID }
  | { kind: 'new'; draft: Partial<Task> }
  | { kind: 'scope' }
  | { kind: 'project'; id: ID | null }
  | { kind: 'settings' };

export interface UI {
  tab: Tab;
  sheet: SheetState;
  calMode: CalMode;
  calDate: ISODate;
  /** ガントで選択中のバー */
  ganttSel: ID | null;
  /** 依存関係をつなぐモード(このタスクの後続を選ぶ) */
  linkFrom: ID | null;
  /** ガントで画面内へスクロールしてほしいタスク */
  revealId: ID | null;
}

const KEY = 'task-app:ui:v1';
function load(): Partial<UI> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
const saved = typeof localStorage !== 'undefined' ? load() : {};
const TABS: Tab[] = ['home', 'tasks', 'gantt', 'calendar', 'analytics'];

export const uiStore = createStore<UI>({
  tab: TABS.includes(saved.tab as Tab) ? (saved.tab as Tab) : 'home',
  sheet: null,
  calMode: (['month', 'week', 'day'] as CalMode[]).includes(saved.calMode as CalMode) ? (saved.calMode as CalMode) : 'month',
  calDate: today(),
  ganttSel: null,
  linkFrom: null,
  revealId: null,
});
uiStore.subscribe(() => {
  const s = uiStore.get();
  try { localStorage.setItem(KEY, JSON.stringify({ tab: s.tab, calMode: s.calMode })); } catch { /* noop */ }
});

export const useUI = <R,>(sel: (u: UI) => R) => useStore(uiStore, sel);
export const setUI = (p: Partial<UI>) => uiStore.set((s) => ({ ...s, ...p }));
export const openTask = (id: ID) => setUI({ sheet: { kind: 'task', id } });
export const openNew = (draft: Partial<Task> = {}) => setUI({ sheet: { kind: 'new', draft } });
export const closeSheet = () => setUI({ sheet: null });
export const goTab = (tab: Tab) => setUI({ tab, sheet: null });
