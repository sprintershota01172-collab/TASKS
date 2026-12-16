import { useMemo, useRef, useState } from 'react';
import { useScope, useMembers } from '../data/hooks';
import { useDB, addTask, toggleDone, shiftTasks, deleteTasks, duplicateTasks, bulkUpdate, reorderTask } from '../data/store';
import { ancestors, compareTasks, type SortKey } from '../data/derive';
import type { ID, Priority, Status, Task } from '../data/types';
import { PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, STATUSES } from '../data/types';
import { SampleNotice } from '../ui/SampleNotice';
import { Icon } from '../ui/icons';
import { Avatar, Dot, Empty, PriorityMark, TaskRow } from '../ui/common';
import { SwipeRow } from '../ui/SwipeRow';
import { Sheet } from '../ui/Sheet';
import { openTask } from '../ui/uiStore';
import { addDays, today } from '../lib/date';

type StatusFilter = 'open' | Status | 'all';
interface Filters { status: StatusFilter; priority: Priority[]; assignee: string[]; category: string[]; sort: SortKey }
const FKEY = 'task-app:list-filters:v1';
const DEF: Filters = { status: 'open', priority: [], assignee: [], category: [], sort: 'manual' };

const SORTS: { v: SortKey; l: string }[] = [
  { v: 'manual', l: '手動(ドラッグで並べ替え)' },
  { v: 'priority', l: '優先度が高い順' },
  { v: 'due', l: '締切が近い順' },
  { v: 'progress', l: '進捗が進んでいる順' },
  { v: 'title', l: '名前順' },
];

export function TaskList() {
  const { ix, scope, tasks } = useScope();
  const members = useMembers();
  const categories = useDB((d) => d.categories);
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filters>(() => { try { return { ...DEF, ...JSON.parse(localStorage.getItem(FKEY) || '{}') }; } catch { return DEF; } });
  const [filterOpen, setFilterOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [bulk, setBulk] = useState<null | 'status' | 'priority' | 'assignee' | 'date'>(null);
  const [quick, setQuick] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  const saveF = (n: Filters) => { setF(n); try { localStorage.setItem(FKEY, JSON.stringify(n)); } catch { /* noop */ } };
  const activeFilters = f.priority.length + f.assignee.length + f.category.length + (f.sort !== 'manual' ? 1 : 0);

  // ───── 絞り込み ─────
  const { groups, flatCount } = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const match = (t: Task) => {
      const e = ix.eff.get(t.id)!;
      if (f.status === 'open' ? e.status === 'done' : f.status !== 'all' && e.status !== f.status) return false;
      if (f.priority.length && !f.priority.includes(t.priority)) return false;
      if (f.assignee.length && !f.assignee.includes(t.assigneeId ?? 'none')) return false;
      if (f.category.length && !f.category.includes(t.category)) return false;
      if (words.length) {
        const hay = `${t.title} ${t.description} ${t.notes} ${t.category} ${ix.projectById.get(t.projectId ?? '')?.name ?? ''} ${members.byId.get(t.assigneeId ?? '')?.name ?? ''}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      return true;
    };
    const tree = f.sort === 'manual' && !words.length;
    const hits = tasks.filter(match);
    const show = new Set(hits.map((t) => t.id));
    if (tree) for (const t of hits) ancestors(ix, t.id).forEach((a) => show.add(a));
    const cmp = compareTasks(ix, f.sort);
    type Line = { t: Task; depth: number; ghost: boolean };
    const build = (list: Task[]): Line[] => {
      if (!tree) return list.filter((t) => show.has(t.id)).sort(cmp).map((t) => ({ t, depth: 0, ghost: false }));
      const out: Line[] = [];
      const walk = (xs: Task[], depth: number) => {
        for (const t of [...xs].sort(cmp)) {
          if (!show.has(t.id)) continue;
          out.push({ t, depth, ghost: !hits.includes(t) });
          walk(ix.children.get(t.id) || [], depth + 1);
        }
      };
      walk(list.filter((t) => !t.parentId || !ix.byId.has(t.parentId)), 0);
      return out;
    };
    const gs: { key: string; name: string; color?: string; lines: Line[] }[] = [];
    if (scope) gs.push({ key: scope, name: '', lines: build(tasks) });
    else {
      for (const p of ix.projects) gs.push({ key: p.id, name: p.name, color: p.color, lines: build(tasks.filter((t) => t.projectId === p.id)) });
      gs.push({ key: 'none', name: 'プロジェクトなし', lines: build(tasks.filter((t) => !t.projectId)) });
    }
    const nonEmpty = gs.filter((g) => g.lines.length);
    return { groups: nonEmpty, flatCount: nonEmpty.reduce((n, g) => n + g.lines.length, 0) };
  }, [tasks, ix, f, q, scope, members]);

  const selIds = [...selected].filter((id) => ix.byId.has(id));
  const toggleSel = (id: ID) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const endSelect = () => { setSelecting(false); setSelected(new Set()); };

  // ───── ドラッグで並べ替え ─────
  const canReorder = f.sort === 'manual' && !q.trim() && !selecting;
  const [reo, setReo] = useState<{ id: ID; y: number; dy: number; target: ID | null; place: 'before' | 'after' } | null>(null);
  const reoRef = useRef(reo);
  reoRef.current = reo;
  const scrollTimer = useRef(0);
  const onGripDown = (e: React.PointerEvent, id: ID) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setReo({ id, y: e.clientY, dy: 0, target: null, place: 'before' });
    document.body.classList.add('is-dragging');
  };
  const onGripMove = (e: React.PointerEvent) => {
    const r = reoRef.current;
    if (!r) return;
    const list = listRef.current!;
    const rows = [...list.querySelectorAll<HTMLElement>('.lrow[data-id]')].filter((el) => el.dataset.id !== r.id);
    let target: ID | null = null, place: 'before' | 'after' = 'before';
    for (const el of rows) {
      const b = el.getBoundingClientRect();
      if (e.clientY < b.top + b.height / 2) { target = el.dataset.id!; place = 'before'; break; }
      target = el.dataset.id!; place = 'after';
    }
    setReo({ ...r, dy: e.clientY - r.y, target, place });
    const lb = list.getBoundingClientRect();
    cancelAnimationFrame(scrollTimer.current);
    const v = e.clientY < lb.top + 48 ? -6 : e.clientY > lb.bottom - 48 ? 6 : 0;
    if (v) { const tick = () => { list.scrollTop += v; if (reoRef.current) scrollTimer.current = requestAnimationFrame(tick); }; scrollTimer.current = requestAnimationFrame(tick); }
  };
  const onGripUp = (cancel: boolean) => {
    const r = reoRef.current;
    cancelAnimationFrame(scrollTimer.current);
    setReo(null);
    document.body.classList.remove('is-dragging');
    if (!r || cancel || !r.target || Math.abs(r.dy) < 6) return;
    reorderTask(r.id, r.target, r.place);
  };

  const submitQuick = () => {
    const title = quick.trim();
    if (!title) return;
    addTask({ title, projectId: scope, startDate: today(), dueDate: today() }, { toast: true });
    setQuick('');
  };

  return (
    <div className="tlist">
      <div className="tl-tools">
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="タスク・担当者・メモを検索" enterKeyHint="search" aria-label="検索" />
          {q && <button className="search-x" onClick={() => setQ('')} aria-label="検索語を消す"><Icon name="x" size={16} /></button>}
        </label>
        <button className={`icon-btn${activeFilters ? ' is-on' : ''}`} onClick={() => setFilterOpen(true)} aria-label={`絞り込みと並び替え${activeFilters ? `(${activeFilters}件適用中)` : ''}`}>
          <Icon name="filter" />{activeFilters > 0 && <span className="badge">{activeFilters}</span>}
        </button>
        <button className={`tbtn${selecting ? ' is-primary' : ''}`} onClick={() => (selecting ? endSelect() : setSelecting(true))}>{selecting ? '完了' : '選択'}</button>
      </div>
      <div className="chips" role="tablist" aria-label="ステータス">
        {(['open', 'in_progress', 'on_hold', 'done', 'all'] as StatusFilter[]).map((s) => (
          <button key={s} role="tab" aria-selected={f.status === s} className={`chip${f.status === s ? ' is-on' : ''}`} onClick={() => saveF({ ...f, status: s })}>
            {s === 'open' ? '未完了' : s === 'all' ? 'すべて' : STATUS_LABEL[s]}
          </button>
        ))}
        <span className="chips-n">{flatCount}件</span>
      </div>

      <div className={`tl-body${reo ? ' is-reorder' : ''}`} ref={listRef}>
        {!selecting && <SampleNotice />}
        {!selecting && (
          <form className="quick" onSubmit={(e) => { e.preventDefault(); submitQuick(); }}>
            <Icon name="plus" size={18} />
            <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="タスクを追加(Enterで登録・今日締切)" enterKeyHint="done" aria-label="タスク名を入力して追加"
              onKeyDown={(e) => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault(); }} />
            {quick && <button type="submit" className="tbtn is-primary">追加</button>}
          </form>
        )}
        {groups.length === 0 && (
          <Empty title={q ? `「${q}」に一致するタスクはありません` : f.status === 'done' ? '完了したタスクはまだありません' : 'タスクはありません'} sub={activeFilters ? '絞り込みを解除すると表示されるかもしれません' : undefined}
            action={activeFilters ? <button className="btn" onClick={() => saveF({ ...DEF, status: f.status })}>絞り込みを解除</button> : undefined} />
        )}
        {groups.map((g) => (
          <section key={g.key} className="tl-group">
            {g.name && <div className="tl-ghead"><Dot color={g.color ?? 'var(--text-3)'} />{g.name}<span className="sec-n">{g.lines.length}</span></div>}
            {g.lines.map(({ t, depth, ghost }) => {
              const e = ix.eff.get(t.id)!;
              const isDrag = reo?.id === t.id;
              const line = reo && reo.target === t.id ? reo.place : null;
              return (
                <div key={t.id} data-id={t.id} className={`lrow${ghost ? ' is-ghost' : ''}${isDrag ? ' is-lift' : ''}${line ? ` drop-${line}` : ''}`} style={isDrag ? { transform: `translateY(${reo!.dy}px)` } : undefined}>
                  <SwipeRow disabled={selecting || !!reo || e.isParent} onRight={() => toggleDone(t.id)} rightLabel={e.status === 'done' ? '未完了に戻す' : '完了'}
                    actions={<>
                      <button className="sa sa-date" onClick={() => shiftTasks([t.id], 1)}>翌日へ</button>
                      <button className="sa sa-date" onClick={() => shiftTasks([t.id], 7)}>翌週へ</button>
                      <button className="sa sa-del" onClick={() => deleteTasks([t.id])}>削除</button>
                    </>}>
                    <TaskRow task={t} eff={e} project={ix.projectById.get(t.projectId ?? '')} showProject={false} member={members.byId.get(t.assigneeId ?? '')}
                      onOpen={() => openTask(t.id)} indent={depth} selecting={selecting} selected={selected.has(t.id)} onSelect={() => toggleSel(t.id)}
                      right={<span className="trow-r">{!(e.isParent && !t.assigneeId) && <Avatar m={members.byId.get(t.assigneeId ?? '')} size={22} />}
                        {canReorder && <span className="grip no-swipe" role="button" aria-label={`「${t.title}」を並べ替え`} onPointerDown={(ev) => onGripDown(ev, t.id)} onPointerMove={onGripMove} onPointerUp={() => onGripUp(false)} onPointerCancel={() => onGripUp(true)}><Icon name="grip" size={18} /></span>}
                      </span>} />
                  </SwipeRow>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      {selecting && (
        <div className="bulkbar" role="toolbar" aria-label="選択したタスクの一括操作">
          <span className="bulk-n">{selIds.length}件</span>
          <button className="tbtn" onClick={() => { const all = groups.flatMap((g) => g.lines.filter((l) => !l.ghost).map((l) => l.t.id)); setSelected(selIds.length === all.length ? new Set() : new Set(all)); }}>{selIds.length && selIds.length === flatCount ? '全解除' : '全選択'}</button>
          <div className="bulk-acts">
            <button disabled={!selIds.length} onClick={() => setBulk('status')}><Icon name="check" />状態</button>
            <button disabled={!selIds.length} onClick={() => setBulk('date')}><Icon name="calendar" />日程</button>
            <button disabled={!selIds.length} onClick={() => setBulk('priority')}><Icon name="flag" />優先度</button>
            <button disabled={!selIds.length} onClick={() => setBulk('assignee')}><Icon name="user" />担当</button>
            <button disabled={!selIds.length} onClick={() => { duplicateTasks(selIds); endSelect(); }}><Icon name="copy" />複製</button>
            <button disabled={!selIds.length} className="is-danger" onClick={() => { deleteTasks(selIds); endSelect(); }}><Icon name="trash" />削除</button>
          </div>
        </div>
      )}

      <Sheet open={!!bulk} onClose={() => setBulk(null)} title={bulk === 'status' ? 'ステータスを変更' : bulk === 'priority' ? '優先度を変更' : bulk === 'assignee' ? '担当者を変更' : '日程をずらす'}>
        <div className="opts">
          {bulk === 'status' && STATUSES.map((s) => <button key={s} className="opt" onClick={() => { bulkUpdate(selIds, { status: s }); setBulk(null); }}>{STATUS_LABEL[s]}</button>)}
          {bulk === 'priority' && PRIORITIES.map((p) => <button key={p} className="opt" onClick={() => { bulkUpdate(selIds, { priority: p }); setBulk(null); }}><PriorityMark p={p} label /></button>)}
          {bulk === 'assignee' && <>
            {members.list.map((m) => <button key={m.id} className="opt" onClick={() => { bulkUpdate(selIds, { assigneeId: m.id }); setBulk(null); }}><Avatar m={m} />{m.name}</button>)}
            <button className="opt" onClick={() => { bulkUpdate(selIds, { assigneeId: null }); setBulk(null); }}><Avatar m={null} />担当者なし</button>
          </>}
          {bulk === 'date' && ([[-7, '1週間前へ'], [-1, '1日前へ'], [1, '1日後ろへ'], [7, '1週間後ろへ'], [30, '30日後ろへ']] as [number, string][]).map(([n, l]) => (
            <button key={n} className="opt" onClick={() => { shiftTasks(selIds, n); setBulk(null); }}>{l}<span className="opt-sub">{n > 0 ? '+' : ''}{n}日</span></button>
          ))}
          {bulk === 'date' && <button className="opt" onClick={() => { const t0 = today(); bulkUpdate(selIds, { dueDate: t0 }); setBulk(null); }}>締切を今日にする</button>}
          {bulk === 'date' && <button className="opt" onClick={() => { bulkUpdate(selIds, { dueDate: addDays(today(), 1) }); setBulk(null); }}>締切を明日にする</button>}
        </div>
      </Sheet>

      <Sheet open={filterOpen} onClose={() => setFilterOpen(false)} title="絞り込みと並び替え"
        footer={<><button className="btn" onClick={() => saveF({ ...DEF, status: f.status })}>リセット</button><button className="btn is-primary" onClick={() => setFilterOpen(false)}>{flatCount}件を表示</button></>}>
        <div className="fgroup">
          <div className="flabel">並び順</div>
          <div className="pills">{SORTS.map((s) => <button key={s.v} className={`pill${f.sort === s.v ? ' is-on' : ''}`} onClick={() => saveF({ ...f, sort: s.v })}>{s.l}</button>)}</div>
        </div>
        <div className="fgroup">
          <div className="flabel">優先度</div>
          <div className="pills">{PRIORITIES.map((p) => <button key={p} className={`pill${f.priority.includes(p) ? ' is-on' : ''}`} onClick={() => saveF({ ...f, priority: tog(f.priority, p) })}><PriorityMark p={p} />{PRIORITY_LABEL[p]}</button>)}</div>
        </div>
        <div className="fgroup">
          <div className="flabel">担当者</div>
          <div className="pills">
            {members.list.map((m) => <button key={m.id} className={`pill${f.assignee.includes(m.id) ? ' is-on' : ''}`} onClick={() => saveF({ ...f, assignee: tog(f.assignee, m.id) })}><Avatar m={m} size={18} />{m.name}</button>)}
            <button className={`pill${f.assignee.includes('none') ? ' is-on' : ''}`} onClick={() => saveF({ ...f, assignee: tog(f.assignee, 'none') })}>担当者なし</button>
          </div>
        </div>
        <div className="fgroup">
          <div className="flabel">カテゴリー</div>
          <div className="pills">{categories.map((c) => <button key={c} className={`pill${f.category.includes(c) ? ' is-on' : ''}`} onClick={() => saveF({ ...f, category: tog(f.category, c) })}>{c}</button>)}</div>
        </div>
      </Sheet>
    </div>
  );
}

function tog<T>(xs: T[], x: T): T[] { return xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]; }
