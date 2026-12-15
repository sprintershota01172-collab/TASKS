import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useScope, useMembers } from '../data/hooks';
import { useDB, setDates, setSettings, updateTask, addDependency, shiftTasks, toast } from '../data/store';
import { descendants, projectStats, type Eff } from '../data/derive';
import type { ID, Project, Task } from '../data/types';
import { addDays, diffDays, dd, fmtMD, fmtRange, isWeekend, m as month, maxDate, minDate, startOfMonth, endOfMonth, y as year, weekday, type ISODate } from '../lib/date';
import { useUI, setUI, openTask, openNew } from '../ui/uiStore';
import { Icon } from '../ui/icons';
import { Avatar, Dot, Segmented } from '../ui/common';

const EPOCH = '1970-01-01';
const dayNo = (d: ISODate) => diffDays(d, EPOCH);

type ScaleKey = 'day' | 'week' | 'month' | 'quarter';
const PRESET: Record<ScaleKey, number> = { day: 32, week: 12, month: 4, quarter: 1.6 };
const MIN_W = 1, MAX_W = 64;
const scaleOf = (w: number): ScaleKey => (w >= 20 ? 'day' : w >= 7 ? 'week' : w >= 2.4 ? 'month' : 'quarter');

const RH = 36; // 行の高さ
const HEAD = 44; // 時間軸の高さ
const BAR = 20;

type Row =
  | { kind: 'group'; key: string; project: Project | null; count: number }
  | { kind: 'task'; key: string; task: Task; eff: Eff; depth: number; hasKids: boolean }
  | { kind: 'add'; key: string; projectId: ID | null };

type DragMode = 'move' | 'start' | 'end';
interface Drag { id: ID; mode: DragMode; delta: number; moved: Set<ID> }

const GKEY = 'task-app:gantt-collapsed';
const NKEY = 'task-app:gantt-names';

export function Gantt() {
  const { ix, scope, tasks } = useScope();
  const members = useMembers();
  const settings = useDB((d) => d.settings);
  const sel = useUI((u) => u.ganttSel);
  const linkFrom = useUI((u) => u.linkFrom);
  const revealId = useUI((u) => u.revealId);
  const [dayW, setDayW] = useState(settings.ganttDayWidth);
  // 名前の列の表示は端末ごと(iPhone は既定で隠し、バーの横に名前を出す)
  const [showNames, setShowNamesState] = useState<boolean>(() => {
    const v = localStorage.getItem(NKEY);
    return v == null ? window.innerWidth >= 600 : v === '1';
  });
  const setShowNames = (v: boolean) => { setShowNamesState(v); try { localStorage.setItem(NKEY, v ? '1' : '0'); } catch { /* noop */ } };
  const [vw, setVw] = useState(() => window.innerWidth);
  const nameW = showNames ? (vw < 600 ? 132 : 260) : 0;
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(GKEY) || '[]')); } catch { return new Set(); }
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ day: number; px: number } | null>(null);
  const didInit = useRef(false);
  const t0 = ix.today;

  useEffect(() => { setDayW(settings.ganttDayWidth); }, [settings.ganttDayWidth]);
  useEffect(() => {
    const f = () => setVw(window.innerWidth);
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  useEffect(() => { try { localStorage.setItem(GKEY, JSON.stringify([...collapsedGroups])); } catch { /* noop */ } }, [collapsedGroups]);

  // ───── 行 ─────
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const inScope = new Set(tasks.map((t) => t.id));
    const walk = (list: Task[], depth: number) => {
      for (const t of list) {
        if (!inScope.has(t.id)) continue;
        const kids = (ix.children.get(t.id) || []).filter((k) => inScope.has(k.id));
        out.push({ kind: 'task', key: t.id, task: t, eff: ix.eff.get(t.id)!, depth, hasKids: kids.length > 0 });
        if (kids.length && !t.collapsed) walk(kids, depth + 1);
      }
    };
    const roots = tasks.filter((t) => !t.parentId || !inScope.has(t.parentId)).sort((a, b) => a.order - b.order);
    if (scope) {
      walk(roots, 0);
      out.push({ kind: 'add', key: 'add', projectId: scope });
    } else {
      const groups: (Project | null)[] = [...ix.projects.filter((p) => !p.archived), null];
      for (const p of groups) {
        const pid = p?.id ?? null;
        const mine = roots.filter((t) => (t.projectId ?? null) === pid || (pid === null && t.projectId && !ix.projectById.has(t.projectId)));
        if (!p && mine.length === 0) continue;
        const gk = pid ?? 'none';
        out.push({ kind: 'group', key: 'g-' + gk, project: p, count: mine.length });
        if (collapsedGroups.has(gk)) continue;
        walk(mine, 0);
        out.push({ kind: 'add', key: 'add-' + gk, projectId: pid });
      }
    }
    return out;
  }, [tasks, ix, scope, collapsedGroups]);

  const rowIndex = useMemo(() => {
    const m = new Map<ID, number>();
    rows.forEach((r, i) => { if (r.kind === 'task') m.set(r.task.id, i); });
    return m;
  }, [rows]);

  // ───── 期間 ─────
  const range = useMemo(() => {
    let lo = t0, hi = t0;
    for (const t of tasks) { const e = ix.eff.get(t.id)!; lo = minDate(lo, e.start); hi = maxDate(hi, e.due); }
    for (const p of ix.projects) if (!scope || p.id === scope) { lo = minDate(lo, p.startDate); hi = maxDate(hi, p.endDate); }
    const padDays = Math.ceil((vw * 1.2) / dayW);
    lo = startOfMonth(addDays(lo, -Math.max(14, padDays)));
    hi = endOfMonth(addDays(hi, Math.max(30, padDays)));
    return { lo, hi, days: diffDays(hi, lo) + 1 };
  }, [tasks, ix, scope, t0, dayW, vw]);
  const W = range.days * dayW;
  const X = useCallback((d: ISODate) => diffDays(d, range.lo) * dayW, [range.lo, dayW]);

  // ───── スクロール位置を保つ ─────
  const captureAnchor = (px?: number) => {
    const el = scroller.current;
    if (!el) return;
    const p = px ?? nameW + (el.clientWidth - nameW) / 2;
    anchor.current = { day: dayNo(range.lo) + (el.scrollLeft + p - nameW) / dayW, px: p };
  };
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (!didInit.current) {
      didInit.current = true;
      el.scrollLeft = Math.max(0, X(t0) - (el.clientWidth - nameW) * 0.25);
      return;
    }
    const a = anchor.current;
    if (a) {
      el.scrollLeft = (a.day - dayNo(range.lo)) * dayW - a.px + nameW;
      anchor.current = null;
    }
  }, [dayW, range.lo, nameW, X, t0]);

  const goToday = () => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: Math.max(0, X(t0) - (el.clientWidth - nameW) * 0.3), behavior: 'smooth' });
  };
  const setScale = (k: ScaleKey) => { captureAnchor(); setDayW(PRESET[k]); setSettings({ ganttDayWidth: PRESET[k] }); };
  const zoom = (f: number) => { captureAnchor(); const w = clampW(dayW * f); setDayW(w); setSettings({ ganttDayWidth: w }); };

  // 他の画面から「ガントで表示」されたとき
  useEffect(() => {
    if (!revealId) return;
    const i = rowIndex.get(revealId);
    const e = ix.eff.get(revealId);
    const el = scroller.current;
    if (i == null || !e || !el) return;
    el.scrollTo({ left: Math.max(0, X(e.start) - (el.clientWidth - nameW) * 0.3), top: Math.max(0, i * RH - el.clientHeight / 3), behavior: 'smooth' });
    setUI({ revealId: null, ganttSel: revealId });
  }, [revealId, rowIndex, ix, X, nameW]);

  // ───── ピンチ(タッチ)と Ctrl+ホイール(トラックパッド) ─────
  const dayWRef = useRef(dayW);
  dayWRef.current = dayW;
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let pinch: { d0: number; w0: number; day: number; px: number } | null = null;
    let pending = 0;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const r = el.getBoundingClientRect();
        const px = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left;
        pinch = { d0: dist(e.touches), w0: dayWRef.current, px, day: dayNo(rangeRef.current.lo) + (el.scrollLeft + px - nameW) / dayWRef.current };
      }
    };
    const onMove = (e: TouchEvent) => {
      if (dragRef.current || longPressActive.current) { e.preventDefault(); return; }
      if (pinch && e.touches.length === 2) {
        e.preventDefault();
        const w = clampW(pinch.w0 * (dist(e.touches) / pinch.d0));
        anchor.current = { day: pinch.day, px: pinch.px };
        cancelAnimationFrame(pending);
        pending = requestAnimationFrame(() => setDayW(w));
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (pinch && e.touches.length < 2) {
        pinch = null;
        setTimeout(() => setSettings({ ganttDayWidth: Math.round(dayWRef.current * 10) / 10 }), 0);
      }
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      anchor.current = { day: dayNo(rangeRef.current.lo) + (el.scrollLeft + px - nameW) / dayWRef.current, px };
      const w = clampW(dayWRef.current * Math.exp(-e.deltaY * 0.01));
      setDayW(w);
      clearTimeout(wheelT);
      wheelT = setTimeout(() => setSettings({ ganttDayWidth: Math.round(w * 10) / 10 }), 300);
    };
    let wheelT: ReturnType<typeof setTimeout>;
    const gs = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('touchcancel', onEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', gs);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', gs);
    };
  }, [nameW]);

  // ───── バーのドラッグ ─────
  const longPressActive = useRef(false);
  const gesture = useRef<{
    id: ID; mode: DragMode; pid: number; x0: number; y0: number; sl0: number; started: boolean; touch: boolean; timer: number; moved: Set<ID>; lastX: number;
  } | null>(null);
  const autoScroll = useRef(0);

  const deltaFor = (g: NonNullable<typeof gesture.current>, clientX: number) => {
    const el = scroller.current!;
    const dx = clientX - g.x0 + (el.scrollLeft - g.sl0);
    return Math.round(dx / dayWRef.current);
  };

  const startDrag = (g: NonNullable<typeof gesture.current>) => {
    g.started = true;
    setDrag({ id: g.id, mode: g.mode, delta: 0, moved: g.moved });
    setUI({ ganttSel: g.id });
    document.body.classList.add('is-dragging');
  };

  const onBarDown = (e: React.PointerEvent, task: Task, mode: DragMode) => {
    if (e.button !== 0) return;
    const e0 = ix.eff.get(task.id)!;
    if (linkFrom) return; // 依存をつなぐモードではクリックで処理
    const touch = e.pointerType !== 'mouse';
    const selected = sel === task.id;
    const moved = new Set<ID>(e0.isParent ? descendants(ix, task.id) : []);
    const g = { id: task.id, mode: e0.isParent && mode !== 'move' ? 'move' as DragMode : mode, pid: e.pointerId, x0: e.clientX, y0: e.clientY, sl0: scroller.current!.scrollLeft, started: false, touch, timer: 0, moved, lastX: e.clientX };
    gesture.current = g;
    if (touch && !selected) {
      // 選択されていないバーは長押しで動かす(普通のスワイプはスクロール)
      g.timer = window.setTimeout(() => {
        if (gesture.current !== g) return;
        longPressActive.current = true;
        startDrag(g);
        (e.target as HTMLElement).setPointerCapture?.(g.pid);
      }, 380);
    } else {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
  };

  const onBarMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || g.pid !== e.pointerId) return;
    g.lastX = e.clientX;
    const dist = Math.hypot(e.clientX - g.x0, e.clientY - g.y0);
    if (!g.started) {
      if (g.touch && g.timer) { if (dist > 8) { clearTimeout(g.timer); gesture.current = null; } return; }
      if (dist < 4) return;
      startDrag(g);
    }
    const d = deltaFor(g, e.clientX);
    setDrag((cur) => (cur && cur.delta !== d ? { ...cur, delta: d } : cur));
    // 端に近づいたら自動スクロール
    const el = scroller.current!;
    const r = el.getBoundingClientRect();
    const edge = 36;
    const v = e.clientX < r.left + nameW + edge ? -1 : e.clientX > r.right - edge ? 1 : 0;
    cancelAnimationFrame(autoScroll.current);
    if (v) {
      const step = () => {
        const gg = gesture.current;
        if (!gg || !gg.started) return;
        el.scrollLeft += v * 8;
        const dd2 = deltaFor(gg, gg.lastX);
        setDrag((cur) => (cur && cur.delta !== dd2 ? { ...cur, delta: dd2 } : cur));
        autoScroll.current = requestAnimationFrame(step);
      };
      autoScroll.current = requestAnimationFrame(step);
    }
  };

  const finish = (e: React.PointerEvent, cancel: boolean) => {
    const g = gesture.current;
    if (!g || g.pid !== e.pointerId) return;
    clearTimeout(g.timer);
    cancelAnimationFrame(autoScroll.current);
    gesture.current = null;
    longPressActive.current = false;
    document.body.classList.remove('is-dragging');
    const task = ix.byId.get(g.id);
    const ef = ix.eff.get(g.id);
    if (!task || !ef) { setDrag(null); return; }
    if (!g.started) {
      if (cancel) return;
      // タップ: 1回目で選択、選択中ならもう一度で詳細
      if (sel === g.id) openTask(g.id); else setUI({ ganttSel: g.id });
      return;
    }
    const d = cancel ? 0 : deltaFor(g, e.clientX);
    setDrag(null);
    if (!d) return;
    const [s, du] = applyDelta(ef, g.mode, d);
    setDates(g.id, s, du, { toast: `「${task.title}」を ${fmtRange(s, du)} に変更しました` });
  };

  const onBarClick = (task: Task) => {
    if (!linkFrom) return;
    if (task.id === linkFrom) { setUI({ linkFrom: null }); return; }
    if (addDependency(task.id, linkFrom)) {
      const from = ix.byId.get(linkFrom);
      setUI({ linkFrom: null, ganttSel: task.id });
      toast(`「${from?.title}」→「${task.title}」をつなぎました`, true);
    }
  };

  // キーボード: 選択中のバーを ← → で1日ずつ動かす
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sel || (e.target as HTMLElement).closest('input, textarea, select, [role="dialog"]')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); shiftTasks([sel], e.key === 'ArrowLeft' ? -1 : 1); }
      if (e.key === 'Enter') openTask(sel);
      if (e.key === 'Escape') setUI({ ganttSel: null, linkFrom: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel]);

  // ───── 表示用の計算 ─────
  const previewOf = (t: Task, e: Eff): [ISODate, ISODate] => {
    if (!drag) return [e.start, e.due];
    if (drag.id === t.id) return applyDelta(e, drag.mode, drag.delta);
    if (drag.mode === 'move' && drag.moved.has(t.id)) return [addDays(e.start, drag.delta), addDays(e.due, drag.delta)];
    return [e.start, e.due];
  };

  const scale = scaleOf(dayW);
  const ticks = useMemo(() => buildTicks(range.lo, range.days, scale), [range.lo, range.days, scale]);
  const height = rows.length * RH;

  // 依存関係の矢印
  const arrows = useMemo(() => {
    const out: { key: string; d: string; bad: boolean; hot: boolean }[] = [];
    const visibleRow = (id: ID): number | undefined => {
      let cur: ID | null = id;
      const seen = new Set<ID>();
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        const r = rowIndex.get(cur);
        if (r != null) return r;
        cur = ix.byId.get(cur)?.parentId ?? null;
      }
      return undefined;
    };
    for (const r of rows) {
      if (r.kind !== 'task') continue;
      for (const pid of r.task.dependsOn) {
        const pt = ix.byId.get(pid);
        if (!pt) continue;
        const ri = visibleRow(pid);
        const si = rowIndex.get(r.task.id);
        if (ri == null || si == null || ri === si) continue;
        const [, pDue] = previewOf(pt, ix.eff.get(pid)!);
        const [sStart] = previewOf(r.task, r.eff);
        const x1 = X(addDays(pDue, 1)) - (pt.milestone ? dayW / 2 - 7 : 0);
        const x2 = X(sStart) + (r.task.milestone ? dayW / 2 - 7 : 0);
        const y1 = ri * RH + RH / 2, y2 = si * RH + RH / 2;
        let d: string;
        if (x2 - x1 >= 12) {
          const xm = x1 + 6;
          d = `M${x1} ${y1}H${xm}V${y2}H${x2 - 1}`;
        } else {
          const ym = y2 + (y2 > y1 ? -RH / 2 : RH / 2);
          d = `M${x1} ${y1}H${x1 + 6}V${ym}H${x2 - 8}V${y2}H${x2 - 1}`;
        }
        out.push({ key: pid + '>' + r.task.id, d, bad: sStart <= pDue, hot: sel === pid || sel === r.task.id });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, rowIndex, ix, X, drag, sel, dayW]);

  const selTask = sel ? ix.byId.get(sel) : undefined;
  const selEff = sel ? ix.eff.get(sel) : undefined;
  const dragTask = drag ? ix.byId.get(drag.id) : undefined;
  const dragRange = drag && dragTask ? applyDelta(ix.eff.get(drag.id)!, drag.mode, drag.delta) : null;

  const toggleGroup = (k: string) => setCollapsedGroups((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const allCollapsed = !scope && ix.projects.length > 0 && ix.projects.every((p) => collapsedGroups.has(p.id));

  return (
    <div className="gantt">
      <div className="g-tools">
        <Segmented<ScaleKey> label="表示の単位" value={scale} onChange={setScale} options={[{ v: 'day', l: '日' }, { v: 'week', l: '週' }, { v: 'month', l: '月' }, { v: 'quarter', l: '四半期' }]} />
        <div className="g-tools-r">
          <button className="tbtn" onClick={goToday}>今日</button>
          <button className="icon-btn hide-sm" onClick={() => zoom(1 / 1.4)} aria-label="縮小"><Icon name="zoomOut" /></button>
          <button className="icon-btn hide-sm" onClick={() => zoom(1.4)} aria-label="拡大"><Icon name="zoomIn" /></button>
          {!scope && (
            <button className="icon-btn" onClick={() => setCollapsedGroups(allCollapsed ? new Set() : new Set(ix.projects.map((p) => p.id).concat('none')))} aria-label={allCollapsed ? 'すべて展開' : 'すべて折りたたむ'}>
              <Icon name={allCollapsed ? 'expand' : 'collapse'} />
            </button>
          )}
          <button className={`icon-btn${showNames ? ' is-on' : ''}`} onClick={() => { captureAnchor(); setShowNames(!showNames); }} aria-label={showNames ? 'タスク名の列を隠す' : 'タスク名の列を表示'} aria-pressed={showNames}><Icon name="panel" /></button>
        </div>
      </div>

      <div className={`g-scroll${drag ? ' is-drag' : ''}${linkFrom ? ' is-link' : ''}`} ref={scroller} onClick={(e) => { const c = (e.target as HTMLElement).classList; if (e.target === e.currentTarget || c.contains('g-grid') || c.contains('g-row')) setUI({ ganttSel: null, linkFrom: null }); }}>
        <div className="g-canvas" style={{ width: nameW + W, height: HEAD + height + 120, ['--nw' as string]: `${nameW}px` }}>
          <div className="g-head" style={{ width: nameW + W, height: HEAD }}>
            {showNames && <div className="g-corner" style={{ width: nameW }}>{tasks.length}件</div>}
            <div className="g-scale" style={{ left: nameW, width: W }}>
              {ticks.top.map((t) => <div key={'t' + t.x} className="g-top" style={{ left: t.x * dayW, width: t.w * dayW }}><span>{t.label}</span></div>)}
              {ticks.bottom.map((t) => (
                <div key={'b' + t.x} className={`g-bot${t.today ? ' is-today' : ''}${t.weekend ? ' is-we' : ''}`} style={{ left: t.x * dayW, width: t.w * dayW }}>{t.w * dayW >= 14 ? t.label : ''}</div>
              ))}
              <div className="g-today-tag" style={{ left: X(t0) + dayW / 2 }}>今日</div>
            </div>
          </div>

          <div className="g-body" style={{ height }}>
            <div className="g-grid" style={{ left: nameW, width: W, height: height + 120 }}>
              {scale === 'day' && ticks.weekends.map((x) => <div key={'w' + x} className="g-we" style={{ left: x * dayW, width: dayW * 2 }} />)}
              {ticks.bottom.map((t) => <div key={'l' + t.x} className={`g-line${t.major ? ' is-major' : ''}`} style={{ left: t.x * dayW }} />)}
              {rows.map((r, i) => r.kind === 'group' ? <div key={'gb' + r.key} className="g-grouprow" style={{ top: i * RH }} /> : null)}
              {sel && rowIndex.has(sel) && <div className="g-selrow" style={{ top: rowIndex.get(sel)! * RH }} />}
              <div className="g-todayline" style={{ left: X(t0) + dayW / 2 - 1 }} />

              <svg className="g-deps" width={W} height={height} aria-hidden="true">
                <defs>
                  <marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="context-stroke" /></marker>
                </defs>
                {arrows.map((a) => <path key={a.key} d={a.d} className={`dep${a.bad ? ' is-bad' : ''}${a.hot ? ' is-hot' : ''}`} markerEnd="url(#ah)" />)}
              </svg>

              {rows.map((r, i) => {
                if (r.kind === 'group') {
                  const st = r.project ? projectStats(ix, r.project.id, r.project) : null;
                  if (!r.project || !st?.start || !st.due) return null;
                  return <div key={'gs' + r.key} className="g-span" style={{ top: i * RH + RH / 2 - 2, left: X(r.project.startDate), width: (diffDays(r.project.endDate, r.project.startDate) + 1) * dayW, background: r.project.color }} />;
                }
                if (r.kind !== 'task') return null;
                const t = r.task, e = r.eff;
                const [s, du] = previewOf(t, e);
                const x = X(s), w = (diffDays(du, s) + 1) * dayW;
                const color = ix.projectById.get(t.projectId ?? '')?.color ?? '#64748B';
                const top = i * RH + (RH - BAR) / 2;
                const isSel = sel === t.id;
                const isDrag = drag?.id === t.id;
                // 名前の列がないときは、収まればバーの中、収まらなければバーの右に名前を出す
                const fits = !showNames && !e.isParent && !t.milestone && w >= Math.min(t.title.length * 12 + 14, 200);
                const label = showNames || fits ? null : e.isParent ? (
                  <div className="g-plabel" style={{ left: x, top: i * RH + 2, width: w + 200 }}>
                    <button onClick={() => updateTask(t.id, { collapsed: !t.collapsed }, { undoable: false })} aria-expanded={!t.collapsed} aria-label={`${t.title}(${t.collapsed ? '展開' : '折りたたむ'})`}>
                      <Icon name={t.collapsed ? 'chevR' : 'chevD'} size={13} />{t.title}<small>{e.progress}%</small>
                    </button>
                  </div>
                ) : <span className={`g-label${e.status === 'done' ? ' is-done' : ''}`} style={{ left: x + Math.max(w, 14) + 6, top: i * RH }}>{t.title}</span>;
                const common = {
                  'data-id': t.id,
                  onPointerMove: onBarMove,
                  onPointerUp: (ev: React.PointerEvent) => finish(ev, false),
                  onPointerCancel: (ev: React.PointerEvent) => finish(ev, true),
                  onClick: () => onBarClick(t),
                  onDoubleClick: () => openTask(t.id),
                  onContextMenu: (ev: React.MouseEvent) => ev.preventDefault(),
                };
                if (t.milestone && !e.isParent) {
                  return (
                    <div key={t.id}>
                      <div {...common} role="button" aria-label={`マイルストーン「${t.title}」 ${fmtMD(s)}`}
                        className={`g-ms${e.status === 'done' ? ' is-done' : ''}${e.overdue ? ' is-over' : ''}${isSel ? ' is-sel' : ''}${isDrag ? ' is-drag' : ''}`}
                        style={{ left: x + dayW / 2 - 9, top: i * RH + RH / 2 - 9, ['--c' as string]: color }}
                        onPointerDown={(ev) => onBarDown(ev, t, 'move')} />
                      {label ?? (showNames ? <span className="g-label is-ms" style={{ left: x + dayW / 2 + 12, top: i * RH }}>{fmtMD(s)}</span> : null)}
                    </div>
                  );
                }
                const late = e.overdue && !e.isParent ? (diffDays(t0, du)) * dayW : 0;
                return (
                  <div key={t.id}>
                    {late > 0 && <div className="g-late" style={{ left: x + w, top, width: late, height: BAR }} title={`${e.lateDays}日超過`} />}
                    <div {...common} role="button" tabIndex={-1}
                      aria-label={`「${t.title}」 ${fmtRange(s, du)} 進捗${e.progress}%`}
                      className={`g-bar${e.isParent ? ' is-parent' : ''} st-${e.status}${e.overdue ? ' is-over' : ''}${isSel ? ' is-sel' : ''}${isDrag ? ' is-drag' : ''}`}
                      style={{ left: x, top: e.isParent ? (showNames ? i * RH + RH / 2 - 5 : i * RH + 23) : top, width: Math.max(w, 4), ['--c' as string]: color, ['--p' as string]: `${e.progress}%` }}
                      onPointerDown={(ev) => onBarDown(ev, t, 'move')}>
                      <span className="g-hit" />
                      {!e.isParent && <span className="g-fill" />}
                      {fits && <span className="g-in">{t.title}</span>}
                      {!e.isParent && !fits && w >= 44 && e.progress > 0 && e.status !== 'done' && <span className="g-pct">{e.progress}%</span>}
                      {!e.isParent && (
                        <>
                          <span className="g-h g-h-l" onPointerDown={(ev) => { ev.stopPropagation(); onBarDown(ev, t, 'start'); }} onPointerMove={onBarMove} onPointerUp={(ev) => finish(ev, false)} onPointerCancel={(ev) => finish(ev, true)} />
                          <span className="g-h g-h-r" onPointerDown={(ev) => { ev.stopPropagation(); onBarDown(ev, t, 'end'); }} onPointerMove={onBarMove} onPointerUp={(ev) => finish(ev, false)} onPointerCancel={(ev) => finish(ev, true)} />
                        </>
                      )}
                    </div>
                    {label}
                  </div>
                );
              })}
              {drag && dragRange && (
                <div className="g-tip" style={{ left: X(dragRange[0]), top: (rowIndex.get(drag.id) ?? 0) * RH - 26 }}>
                  {fmtRange(dragRange[0], dragRange[1])}<span>{diffDays(dragRange[1], dragRange[0]) + 1}日</span>
                </div>
              )}
            </div>

            <div className="g-rows">
              {rows.map((r) => {
                if (r.kind === 'group') {
                  const gk = r.project?.id ?? 'none';
                  const st = r.project ? projectStats(ix, r.project.id, r.project) : null;
                  const closed = collapsedGroups.has(gk);
                  return (
                    <div key={r.key} className="g-row is-group" style={{ width: nameW + W }}>
                      <button className="g-name g-gname" style={{ width: showNames ? nameW : 'auto' }} onClick={() => toggleGroup(gk)} aria-expanded={!closed}>
                        <Icon name={closed ? 'chevR' : 'chevD'} size={14} />
                        {r.project ? <Dot color={r.project.color} /> : null}
                        <span className="g-gtitle">{r.project?.name ?? 'プロジェクトなし'}</span>
                        {st && <span className="g-gpct">{st.progress}%</span>}
                      </button>
                    </div>
                  );
                }
                if (r.kind === 'add') {
                  return (
                    <div key={r.key} className="g-row is-add">
                      {showNames && <button className="g-name g-add" style={{ width: nameW }} onClick={() => openNew({ projectId: r.projectId })}><Icon name="plus" size={14} />追加</button>}
                    </div>
                  );
                }
                const t = r.task, e = r.eff;
                return (
                  <div key={r.key} className={`g-row${sel === t.id ? ' is-sel' : ''}`}>
                    {showNames && (
                      <div className={`g-name${e.status === 'done' ? ' is-done' : ''}`} style={{ width: nameW, paddingLeft: 8 + r.depth * 14 }}>
                        {r.hasKids ? (
                          <button className="g-twist" onClick={() => updateTask(t.id, { collapsed: !t.collapsed }, { undoable: false })} aria-label={t.collapsed ? '子タスクを表示' : '子タスクを隠す'} aria-expanded={!t.collapsed}>
                            <Icon name={t.collapsed ? 'chevR' : 'chevD'} size={14} />
                          </button>
                        ) : <span className="g-twist-sp" />}
                        <button className={`g-ttl${e.isParent ? ' is-parent' : ''}${e.overdue ? ' is-over' : ''}`} onClick={() => { if (linkFrom) onBarClick(t); else if (sel === t.id) openTask(t.id); else setUI({ ganttSel: t.id }); }}>
                          {t.milestone && <Icon name="diamond" size={11} strokeWidth={2.25} />}
                          <span>{t.title}</span>
                        </button>
                        {vw >= 600 && t.assigneeId && <Avatar m={members.byId.get(t.assigneeId)} size={18} />}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {rows.filter((r) => r.kind === 'task').length === 0 && (
          <div className="g-empty">
            <p>まだタスクがありません</p>
            <button className="btn" onClick={() => openNew({ projectId: scope })}><Icon name="plus" size={16} />タスクを追加</button>
          </div>
        )}
      </div>

      {linkFrom ? (
        <div className="g-ctx is-link">
          <Icon name="link" size={18} />
          <span className="g-ctx-t">「{ix.byId.get(linkFrom)?.title}」の後に続くタスクをタップ</span>
          <button className="tbtn" onClick={() => setUI({ linkFrom: null })}>やめる</button>
        </div>
      ) : selTask && selEff && !drag ? (
        <div className="g-ctx" role="toolbar" aria-label="選択中のタスク">
          <button className="g-ctx-t" onClick={() => openTask(selTask.id)}>
            <b>{selTask.title}</b>
            <span>{fmtRange(selEff.start, selEff.due)} · {selEff.progress}%</span>
          </button>
          <button className="icon-btn" onClick={() => shiftTasks([selTask.id], -1)} aria-label="1日前へ"><Icon name="chevL" /></button>
          <button className="icon-btn" onClick={() => shiftTasks([selTask.id], 1)} aria-label="1日後ろへ"><Icon name="chevR" /></button>
          <button className="icon-btn" onClick={() => setUI({ linkFrom: selTask.id })} aria-label="後続タスクをつなぐ"><Icon name="link" /></button>
          <button className="tbtn is-primary" onClick={() => openTask(selTask.id)}>詳細</button>
        </div>
      ) : null}
    </div>
  );
}

function clampW(w: number) { return Math.max(MIN_W, Math.min(MAX_W, w)); }

function applyDelta(e: Eff, mode: DragMode, d: number): [ISODate, ISODate] {
  if (mode === 'move') return [addDays(e.start, d), addDays(e.due, d)];
  if (mode === 'start') { const s = addDays(e.start, d); return [s > e.due ? e.due : s, e.due]; }
  const du = addDays(e.due, d);
  return [e.start, du < e.start ? e.start : du];
}

interface Tick { x: number; w: number; label: string; today?: boolean; weekend?: boolean; major?: boolean }
function buildTicks(lo: ISODate, days: number, scale: ScaleKey) {
  const top: Tick[] = [], bottom: Tick[] = [], weekends: number[] = [];
  const t0 = new Date();
  const todayIso = `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(t0.getDate()).padStart(2, '0')}`;
  const hi = addDays(lo, days - 1);
  // 上段
  if (scale === 'day' || scale === 'week') {
    let d = startOfMonth(lo);
    while (d <= hi) {
      const e = endOfMonth(d);
      const x = Math.max(0, diffDays(d, lo));
      top.push({ x, w: diffDays(e < hi ? e : hi, lo) + 1 - x, label: `${year(d)}年${month(d)}月` });
      d = addDays(e, 1);
    }
  } else {
    let yy = year(lo);
    while (`${yy}-01-01` <= hi) {
      const s = `${yy}-01-01` < lo ? lo : `${yy}-01-01`;
      const e = `${yy}-12-31` > hi ? hi : `${yy}-12-31`;
      top.push({ x: diffDays(s, lo), w: diffDays(e, s) + 1, label: `${yy}年` });
      yy++;
    }
  }
  // 下段
  if (scale === 'day') {
    for (let i = 0; i < days; i++) {
      const d = addDays(lo, i);
      bottom.push({ x: i, w: 1, label: String(dd(d)), today: d === todayIso, weekend: isWeekend(d), major: dd(d) === 1 });
      if (weekday(d) === 6) weekends.push(i);
    }
  } else if (scale === 'week') {
    const first = (8 - weekday(lo)) % 7; // 最初の月曜
    for (let i = first; i < days; i += 7) {
      const d = addDays(lo, i);
      bottom.push({ x: i, w: 7, label: `${month(d)}/${dd(d)}`, today: d <= todayIso && todayIso < addDays(d, 7), major: dd(d) <= 7 });
    }
  } else if (scale === 'month') {
    let d = startOfMonth(lo);
    while (d <= hi) {
      const e = endOfMonth(d);
      bottom.push({ x: diffDays(d, lo), w: diffDays(e, d) + 1, label: `${month(d)}月`, today: d <= todayIso && todayIso <= e, major: month(d) === 1 });
      d = addDays(e, 1);
    }
  } else {
    let d = startOfMonth(lo);
    while (d <= hi) {
      const q = Math.floor((month(d) - 1) / 3);
      const qs = `${year(d)}-${String(q * 3 + 1).padStart(2, '0')}-01`;
      const qe = endOfMonth(`${year(d)}-${String(q * 3 + 3).padStart(2, '0')}-01`);
      const s = qs < lo ? lo : qs;
      bottom.push({ x: diffDays(s, lo), w: diffDays(qe, s) + 1, label: `Q${q + 1}`, today: qs <= todayIso && todayIso <= qe, major: q === 0 });
      d = addDays(qe, 1);
    }
  }
  return { top, bottom, weekends };
}
