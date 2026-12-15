import { useEffect, useMemo, useRef, useState } from 'react';
import { useScope, useMembers } from '../data/hooks';
import { setDates } from '../data/store';
import type { Eff } from '../data/derive';
import type { Task } from '../data/types';
import { PRIORITY_RANK } from '../data/types';
import { addDays, addMonths, dd, diffDays, endOfMonth, fmtLong, fmtRange, m as month, startOfMonth, startOfWeek, weekdayLabel, y as year, type ISODate } from '../lib/date';
import { useUI, setUI, openTask, openNew, type CalMode } from '../ui/uiStore';
import { Icon } from '../ui/icons';
import { Avatar, Segmented, TaskRow, Empty } from '../ui/common';

interface Item { t: Task; e: Eff; color: string }
interface Placed { it: Item; lane: number; c0: number; c1: number; cutL: boolean; cutR: boolean }

/** 7日間に重なるタスクをレーンに詰める */
function layoutWeek(days: ISODate[], items: Item[]): { placed: Placed[]; lanes: number } {
  const ws = days[0], we = days[6];
  const inWeek = items.filter((x) => x.e.start <= we && x.e.due >= ws)
    .sort((a, b) => a.e.start.localeCompare(b.e.start) || diffDays(b.e.due, b.e.start) - diffDays(a.e.due, a.e.start) || PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority]);
  const laneEnd: number[] = [];
  const placed: Placed[] = [];
  for (const it of inWeek) {
    const c0 = Math.max(0, diffDays(it.e.start, ws));
    const c1 = Math.min(6, diffDays(it.e.due, ws));
    let lane = laneEnd.findIndex((end) => end < c0);
    if (lane < 0) { lane = laneEnd.length; laneEnd.push(c1); } else laneEnd[lane] = c1;
    placed.push({ it, lane, c0, c1, cutL: it.e.start < ws, cutR: it.e.due > we });
  }
  return { placed, lanes: laneEnd.length };
}

interface DragState { id: string; grab: ISODate; over: ISODate | null; pid: number; x0: number; y0: number; started: boolean; timer: number; touch: boolean }

export function CalendarView() {
  const { ix, leaves } = useScope();
  const members = useMembers();
  const mode = useUI((u) => u.calMode);
  const date = useUI((u) => u.calDate);
  const t0 = ix.today;
  const setDate = (d: ISODate) => setUI({ calDate: d });

  const items = useMemo<Item[]>(() => leaves.map((t) => ({ t, e: ix.eff.get(t.id)!, color: ix.projectById.get(t.projectId ?? '')?.color ?? '#64748B' })), [leaves, ix]);

  // ───── ドラッグで日程変更 ─────
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;
  useEffect(() => {
    const block = (e: TouchEvent) => { if (dragRef.current?.started) e.preventDefault(); };
    document.addEventListener('touchmove', block, { passive: false });
    return () => document.removeEventListener('touchmove', block);
  }, []);

  const cellAt = (x: number, y: number): ISODate | null => {
    const el = document.elementFromPoint(x, y)?.closest('[data-date]') as HTMLElement | null;
    return el?.dataset.date ?? null;
  };
  const onChipDown = (e: React.PointerEvent, it: Item) => {
    if (e.button !== 0) return;
    const grab = cellAt(e.clientX, e.clientY) ?? it.e.start;
    const touch = e.pointerType !== 'mouse';
    const target = e.currentTarget as HTMLElement;
    const st: DragState = { id: it.t.id, grab, over: null, pid: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, timer: 0, touch };
    if (touch) {
      st.timer = window.setTimeout(() => {
        if (dragRef.current?.pid !== st.pid) return;
        target.setPointerCapture?.(st.pid);
        setDrag({ ...dragRef.current, started: true, over: grab });
      }, 380);
    } else target.setPointerCapture(e.pointerId);
    setDrag(st);
  };
  const onChipMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.pid !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - d.x0, e.clientY - d.y0);
    if (!d.started) {
      if (d.touch) { if (dist > 8) { clearTimeout(d.timer); setDrag(null); } return; }
      if (dist < 5) return;
    }
    e.stopPropagation();
    const over = cellAt(e.clientX, e.clientY);
    if (!d.started || over !== d.over) setDrag({ ...d, started: true, over: over ?? d.over });
  };
  const onChipUp = (e: React.PointerEvent, cancel = false) => {
    const d = dragRef.current;
    if (!d || d.pid !== e.pointerId) return;
    clearTimeout(d.timer);
    setDrag(null);
    const it = items.find((x) => x.t.id === d.id);
    if (!it) return;
    if (!d.started) {
      if (cancel) return;
      // 月表示の小さな帯は、指で押したら その日の一覧を開く(押し間違いを防ぐ)。マウスなら直接タスクを開く
      if (d.touch && mode === 'month') setUI({ calMode: 'day', calDate: d.grab });
      else openTask(d.id);
      return;
    }
    if (cancel || !d.over) return;
    const delta = diffDays(d.over, d.grab);
    if (!delta) return;
    const s = addDays(it.e.start, delta), du = addDays(it.e.due, delta);
    setDates(d.id, s, du, { toast: `「${it.t.title}」を ${fmtRange(s, du)} に移動しました` });
  };
  const dragItem = drag?.started ? items.find((x) => x.t.id === drag.id) : undefined;
  const preview = dragItem && drag?.over ? { s: addDays(dragItem.e.start, diffDays(drag.over, drag.grab)), d: addDays(dragItem.e.due, diffDays(drag.over, drag.grab)) } : null;
  const inPreview = (d: ISODate) => !!preview && d >= preview.s && d <= preview.d;

  const chipHandlers = (it: Item) => ({
    onPointerDown: (e: React.PointerEvent) => onChipDown(e, it),
    onPointerMove: onChipMove,
    onPointerUp: (e: React.PointerEvent) => onChipUp(e),
    onPointerCancel: (e: React.PointerEvent) => onChipUp(e, true),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') openTask(it.t.id); },
  });

  // ───── 横スワイプで前後へ ─────
  const step = (dir: number) => {
    if (mode === 'month') setDate(addMonths(startOfMonth(date), dir));
    else if (mode === 'week') setDate(addDays(date, dir * 7));
    else setDate(addDays(date, dir));
  };
  const pane = useRef<HTMLDivElement>(null);
  const sw = useRef<{ x0: number; y0: number; pid: number; lock: '' | 'x' | 'y'; t0: number } | null>(null);
  const onPaneDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || dragRef.current) return;
    sw.current = { x0: e.clientX, y0: e.clientY, pid: e.pointerId, lock: '', t0: performance.now() };
  };
  const onPaneMove = (e: React.PointerEvent) => {
    const s = sw.current;
    if (!s || s.pid !== e.pointerId || dragRef.current?.started) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.lock && Math.hypot(dx, dy) > 10) s.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    if (s.lock === 'x' && pane.current) { pane.current.style.transition = 'none'; pane.current.style.transform = `translateX(${dx * 0.9}px)`; pane.current.style.opacity = String(1 - Math.min(0.4, Math.abs(dx) / 600)); }
  };
  const onPaneUp = (e: React.PointerEvent) => {
    const s = sw.current;
    sw.current = null;
    if (!s || s.pid !== e.pointerId || !pane.current) return;
    const el = pane.current;
    const dx = e.clientX - s.x0;
    el.style.transition = ''; el.style.transform = ''; el.style.opacity = '';
    if (s.lock !== 'x' || e.type === 'pointercancel') return;
    const v = Math.abs(dx) / (performance.now() - s.t0);
    if (Math.abs(dx) > el.offsetWidth * 0.25 || v > 0.5) step(dx < 0 ? 1 : -1);
  };

  const title = mode === 'month' ? `${year(date)}年${month(date)}月` : mode === 'week' ? weekTitle(startOfWeek(date)) : fmtLong(date);

  return (
    <div className="cal">
      <div className="cal-tools">
        <div className="cal-nav">
          <button className="icon-btn" onClick={() => step(-1)} aria-label="前へ"><Icon name="chevL" /></button>
          <span className="cal-title" aria-live="polite">{title}</span>
          <button className="icon-btn" onClick={() => step(1)} aria-label="次へ"><Icon name="chevR" /></button>
        </div>
        <button className="tbtn" onClick={() => setDate(t0)}>今日</button>
        <Segmented<CalMode> label="表示" value={mode} onChange={(v) => setUI({ calMode: v })} options={[{ v: 'month', l: '月' }, { v: 'week', l: '週' }, { v: 'day', l: '日' }]} />
      </div>
      <div className={`cal-pane${drag?.started ? ' is-drag' : ''}`} ref={pane} onPointerDown={onPaneDown} onPointerMove={onPaneMove} onPointerUp={onPaneUp} onPointerCancel={onPaneUp}>
        {mode === 'month' && <MonthGrid date={date} t0={t0} items={items} chip={chipHandlers} inPreview={inPreview} dragId={drag?.started ? drag.id : null} />}
        {mode === 'week' && <WeekGrid date={date} t0={t0} items={items} chip={chipHandlers} inPreview={inPreview} dragId={drag?.started ? drag.id : null} members={members.byId} />}
        {mode === 'day' && <DayList date={date} t0={t0} items={items} ix={ix} members={members.byId} />}
      </div>
    </div>
  );
}

function weekTitle(ws: ISODate) {
  const we = addDays(ws, 6);
  return `${month(ws)}/${dd(ws)} – ${month(we)}/${dd(we)}`;
}

type ChipH = (it: Item) => Record<string, unknown>;

function MonthGrid({ date, t0, items, chip, inPreview, dragId }: { date: ISODate; t0: ISODate; items: Item[]; chip: ChipH; inPreview: (d: ISODate) => boolean; dragId: string | null }) {
  const ms = startOfMonth(date), me = endOfMonth(date);
  const gs = startOfWeek(ms);
  const weeks: ISODate[][] = [];
  for (let w = gs; w <= me; w = addDays(w, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => addDays(w, i)));
  const box = useRef<HTMLDivElement>(null);
  const [rowH, setRowH] = useState(90);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRowH(el.clientHeight / weeks.length));
    ro.observe(el);
    return () => ro.disconnect();
  }, [weeks.length]);
  const LANE = 17;
  const maxLanes = Math.max(1, Math.floor((rowH - 22) / LANE));

  return (
    <div className="mgrid">
      <div className="mgrid-wd">{['月', '火', '水', '木', '金', '土', '日'].map((w, i) => <span key={w} className={i >= 5 ? 'is-we' : ''}>{w}</span>)}</div>
      <div className="mgrid-weeks" ref={box} style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((days) => {
          const { placed, lanes } = layoutWeek(days, items);
          const visible = lanes > maxLanes ? maxLanes - 1 : maxLanes;
          const hiddenPer = days.map((_, ci) => placed.filter((p) => p.lane >= visible && p.c0 <= ci && p.c1 >= ci).length);
          return (
            <div className="mweek" key={days[0]}>
              {days.map((d, ci) => (
                <button key={d} data-date={d} className={`mday${d.slice(0, 7) !== ms.slice(0, 7) ? ' is-out' : ''}${d === t0 ? ' is-today' : ''}${inPreview(d) ? ' is-drop' : ''}${ci >= 5 ? ' is-we' : ''}`} style={{ left: `${(ci / 7) * 100}%` }}
                  onClick={() => setUI({ calMode: 'day', calDate: d })} aria-label={`${fmtLong(d)}を開く`}>
                  <span className="mday-n">{dd(d)}</span>
                  {hiddenPer[ci] > 0 && <span className="mday-more" style={{ top: 20 + visible * LANE }}>+{hiddenPer[ci]}</span>}
                </button>
              ))}
              {placed.filter((p) => p.lane < visible).map((p) => (
                <div key={p.it.t.id} role="button" tabIndex={0} {...chip(p.it)}
                  className={`mchip st-${p.it.e.status}${p.it.e.overdue ? ' is-over' : ''}${p.cutL ? ' cut-l' : ''}${p.cutR ? ' cut-r' : ''}${dragId === p.it.t.id ? ' is-drag' : ''}${p.it.t.milestone ? ' is-ms' : ''}`}
                  style={{ left: `calc(${(p.c0 / 7) * 100}% + 2px)`, width: `calc(${((p.c1 - p.c0 + 1) / 7) * 100}% - 4px)`, top: 20 + p.lane * LANE, ['--c' as string]: p.it.color }}
                  aria-label={`「${p.it.t.title}」 ${fmtRange(p.it.e.start, p.it.e.due)}`}>
                  {p.it.t.milestone && <Icon name="diamond" size={9} strokeWidth={2.5} />}
                  <span>{p.it.t.title}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function WeekGrid({ date, t0, items, chip, inPreview, dragId, members }: { date: ISODate; t0: ISODate; items: Item[]; chip: ChipH; inPreview: (d: ISODate) => boolean; dragId: string | null; members: Map<string, import('../data/types').Member> }) {
  const ws = startOfWeek(date);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const { placed, lanes } = layoutWeek(days, items);
  const LANE = 34;
  return (
    <div className="wgrid">
      <div className="wgrid-head">
        {days.map((d, i) => (
          <button key={d} className={`whd${d === t0 ? ' is-today' : ''}${i >= 5 ? ' is-we' : ''}`} onClick={() => setUI({ calMode: 'day', calDate: d })}>
            <span>{weekdayLabel(d)}</span><b>{dd(d)}</b>
          </button>
        ))}
      </div>
      <div className="wgrid-body">
        <div className="wgrid-canvas" style={{ height: Math.max(lanes * LANE + 56, 200) }}>
          {days.map((d, i) => (
            <div key={d} data-date={d} className={`wcol${d === t0 ? ' is-today' : ''}${inPreview(d) ? ' is-drop' : ''}${i >= 5 ? ' is-we' : ''}`} style={{ left: `${(i / 7) * 100}%` }}
              onDoubleClick={() => openNew({ startDate: d, dueDate: d })} />
          ))}
          {placed.map((p) => {
            const m = members.get(p.it.t.assigneeId ?? '');
            return (
              <div key={p.it.t.id} role="button" tabIndex={0} {...chip(p.it)}
                className={`wchip st-${p.it.e.status}${p.it.e.overdue ? ' is-over' : ''}${p.cutL ? ' cut-l' : ''}${p.cutR ? ' cut-r' : ''}${dragId === p.it.t.id ? ' is-drag' : ''}`}
                style={{ left: `calc(${(p.c0 / 7) * 100}% + 2px)`, width: `calc(${((p.c1 - p.c0 + 1) / 7) * 100}% - 4px)`, top: 4 + p.lane * LANE, ['--c' as string]: p.it.color, ['--p' as string]: `${p.it.e.progress}%` }}
                aria-label={`「${p.it.t.title}」 ${fmtRange(p.it.e.start, p.it.e.due)}`}>
                <span className="wchip-t">{p.it.t.milestone && <Icon name="diamond" size={10} strokeWidth={2.5} />}{p.it.t.title}</span>
                {p.c1 - p.c0 >= 1 && <Avatar m={m} size={16} />}
              </div>
            );
          })}
          {placed.length === 0 && <div className="wgrid-empty">この週の予定はありません</div>}
        </div>
      </div>
    </div>
  );
}

function DayList({ date, t0, items, ix, members }: { date: ISODate; t0: ISODate; items: Item[]; ix: import('../data/derive').Index; members: Map<string, import('../data/types').Member> }) {
  const due = items.filter((x) => x.e.due === date).sort((a, b) => PRIORITY_RANK[a.t.priority] - PRIORITY_RANK[b.t.priority]);
  const start = items.filter((x) => x.e.start === date && x.e.due !== date);
  const during = items.filter((x) => x.e.start < date && x.e.due > date).sort((a, b) => a.e.due.localeCompare(b.e.due));
  const sec = (label: string, list: Item[]) => list.length > 0 && (
    <section className="day-sec" key={label}>
      <div className="sec-head"><span>{label}</span><span className="sec-n">{list.length}</span></div>
      {list.map((x) => <TaskRow key={x.t.id} task={x.t} eff={x.e} project={ix.projectById.get(x.t.projectId ?? '')} member={members.get(x.t.assigneeId ?? '')} onOpen={() => openTask(x.t.id)} />)}
    </section>
  );
  const rel = diffDays(date, t0);
  return (
    <div className="daylist">
      <div className="day-strip">
        {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(date), i)).map((d) => {
          const n = items.filter((x) => x.e.due === d && x.e.status !== 'done').length;
          return (
            <button key={d} className={`ds${d === date ? ' is-on' : ''}${d === t0 ? ' is-today' : ''}`} onClick={() => setUI({ calDate: d })}>
              <span>{weekdayLabel(d)}</span><b>{dd(d)}</b><i className={n ? 'has' : ''} />
            </button>
          );
        })}
      </div>
      <div className="day-body">
        {sec('この日が締切', due)}
        {sec('この日に開始', start)}
        {sec('期間中', during)}
        {due.length + start.length + during.length === 0 && (
          <Empty title={rel === 0 ? '今日の予定はありません' : 'この日の予定はありません'} />
        )}
        <button className="day-add" onClick={() => openNew({ startDate: date, dueDate: date })}><Icon name="plus" size={16} />{fmtLong(date)}にタスクを追加</button>
      </div>
    </div>
  );
}

