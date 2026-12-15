import { useMemo, useState } from 'react';
import { useScope, useMembers } from '../data/hooks';
import { projectStats } from '../data/derive';
import { addDays, addMonths, diffDays, fromDate, m as month, dd, startOfMonth, startOfWeek, endOfMonth, type ISODate } from '../lib/date';
import { Avatar, Dot, Segmented } from '../ui/common';
import { setSettings } from '../data/store';

type Period = 'week' | 'month';
const dayOf = (ms: number) => { const d = new Date(ms); return fromDate(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12))); };

export function Analytics() {
  const { ix, scope, leaves } = useScope();
  const members = useMembers();
  const [period, setPeriod] = useState<Period>('week');
  const [tip, setTip] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const t0 = ix.today;

  const k = useMemo(() => {
    const total = leaves.length;
    const done = leaves.filter((t) => ix.eff.get(t.id)!.status === 'done');
    const over = leaves.filter((t) => ix.eff.get(t.id)!.overdue);
    let onTime = 0, lateSum = 0, lateN = 0;
    for (const t of done) {
      if (!t.completedAt) continue;
      const late = diffDays(dayOf(t.completedAt), t.dueDate);
      if (late <= 0) onTime++; else { lateSum += late; lateN++; }
    }
    // 予定と実績: 当初の予定(baseline)から締切がずれた件数
    const slipped = leaves.filter((t) => t.dueDate > t.baselineDue).length;
    return { total, done: done.length, rate: total ? Math.round((done.length / total) * 100) : 0, over: over.length, onTime: done.length ? Math.round((onTime / done.length) * 100) : 0, avgLate: lateN ? Math.round((lateSum / lateN) * 10) / 10 : 0, slipped };
  }, [leaves, ix]);

  // 期間ごとの 予定(当初の締切) と 実績(完了)
  const series = useMemo(() => {
    const n = period === 'week' ? 8 : 6;
    const buckets: { key: string; label: string; s: ISODate; e: ISODate; plan: number; done: number; current: boolean }[] = [];
    for (let i = n - 1; i >= -1; i--) {
      const s = period === 'week' ? addDays(startOfWeek(t0), -7 * i) : addMonths(startOfMonth(t0), -i);
      const e = period === 'week' ? addDays(s, 6) : endOfMonth(s);
      buckets.push({ key: s, label: period === 'week' ? `${month(s)}/${dd(s)}` : `${month(s)}月`, s, e, plan: 0, done: 0, current: s <= t0 && t0 <= e });
    }
    for (const t of leaves) {
      const b = buckets.find((x) => t.baselineDue >= x.s && t.baselineDue <= x.e);
      if (b) b.plan++;
      if (t.completedAt) {
        const d = dayOf(t.completedAt);
        const c = buckets.find((x) => d >= x.s && d <= x.e);
        if (c) c.done++;
      }
    }
    return buckets;
  }, [leaves, period, t0]);
  const maxV = Math.max(1, ...series.map((b) => Math.max(b.plan, b.done)));

  const projects = (scope ? ix.projects.filter((p) => p.id === scope) : ix.projects.filter((p) => !p.archived)).map((p) => ({ p, st: projectStats(ix, p.id, p) }));

  const load = useMemo(() => {
    const rows = [...members.list.map((m) => ({ id: m.id, m })), { id: 'none', m: null }].map(({ id, m }) => {
      const mine = leaves.filter((t) => (t.assigneeId ?? 'none') === id && ix.eff.get(t.id)!.status !== 'done');
      const days = mine.reduce((s, t) => { const e = ix.eff.get(t.id)!; return s + Math.max(0, diffDays(e.due, e.start < t0 ? t0 : e.start) + 1); }, 0);
      return { id, m, open: mine.length, over: mine.filter((t) => ix.eff.get(t.id)!.overdue).length, doing: mine.filter((t) => ix.eff.get(t.id)!.status === 'in_progress').length, days };
    }).filter((r) => r.open > 0);
    return rows.sort((a, b) => b.open - a.open);
  }, [members.list, leaves, ix, t0]);
  const maxLoad = Math.max(1, ...load.map((r) => r.open));

  // 今後6週の作業量(その週に期間が重なる未完了タスク数)
  const ahead = useMemo(() => Array.from({ length: 6 }, (_, i) => {
    const s = addDays(startOfWeek(t0), i * 7), e = addDays(s, 6);
    const n = leaves.filter((t) => { const x = ix.eff.get(t.id)!; return x.status !== 'done' && x.start <= e && x.due >= s; }).length;
    return { s, n, label: i === 0 ? '今週' : `${month(s)}/${dd(s)}` };
  }), [leaves, ix, t0]);
  const maxAhead = Math.max(1, ...ahead.map((a) => a.n));

  return (
    <div className="ana">
      <section className="ana-kpi">
        <div className="kpi-hero">
          <b>{k.rate}<small>%</small></b>
          <span>完了率 · {k.done}/{k.total}件</span>
        </div>
        <dl className="kpi-list">
          <div><dt>期限超過</dt><dd className={k.over ? 'is-over' : ''}>{k.over}<small>件</small></dd></div>
          <div><dt>期限内完了</dt><dd>{k.onTime}<small>%</small></dd></div>
          <div><dt>平均の遅れ</dt><dd>{k.avgLate}<small>日</small></dd></div>
          <div><dt>延期</dt><dd>{k.slipped}<small>件</small></dd></div>
        </dl>
      </section>

      <section className="ana-sec">
        <div className="sec-head">
          <span>予定と実績</span>
          <div className="sec-tools">
            <button className="link" onClick={() => setTable((v) => !v)}>{table ? 'グラフで見る' : '表で見る'}</button>
            <Segmented<Period> label="集計の単位" value={period} onChange={setPeriod} options={[{ v: 'week', l: '週別' }, { v: 'month', l: '月別' }]} />
          </div>
        </div>
        <div className="legend"><span><i className="lg-plan" />予定(当初の締切)</span><span><i className="lg-done" />実績(完了)</span></div>
        {table ? (
          <table className="ana-table">
            <thead><tr><th>{period === 'week' ? '週' : '月'}</th><th>予定</th><th>実績</th><th>差</th></tr></thead>
            <tbody>{series.map((b) => <tr key={b.key} className={b.current ? 'is-cur' : ''}><td>{b.label}{b.current ? '(今)' : ''}</td><td>{b.plan}</td><td>{b.done}</td><td>{b.done - b.plan > 0 ? '+' : ''}{b.done - b.plan}</td></tr>)}</tbody>
          </table>
        ) : (
          <div className="cols" role="img" aria-label="期間ごとの予定数と完了数">
            {series.map((b) => (
              <button key={b.key} className={`col${b.current ? ' is-cur' : ''}${tip === b.key ? ' is-tip' : ''}`} onMouseEnter={() => setTip(b.key)} onMouseLeave={() => setTip(null)} onClick={() => setTip(tip === b.key ? null : b.key)} aria-label={`${b.label} 予定${b.plan}件 実績${b.done}件`}>
                <span className="col-bars">
                  <i className="b-plan" style={{ height: `${(b.plan / maxV) * 100}%` }} />
                  <i className="b-done" style={{ height: `${(b.done / maxV) * 100}%` }} />
                </span>
                <span className="col-l">{b.label}</span>
                {tip === b.key && <span className="tip">{b.label}{period === 'week' ? '週' : ''}<br />予定 {b.plan} · 実績 {b.done}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="ana-sec">
        <div className="sec-head"><span>プロジェクト別の進捗</span><span className="sec-note">┃ は今日時点の予定</span></div>
        <div className="pbars">
          {projects.map(({ p, st }) => {
            const gap = st.progress - st.expected;
            return (
              <button key={p.id} className="pbar" onClick={() => setSettings({ scopeProjectId: scope ? null : p.id })}>
                <span className="pbar-name"><Dot color={p.color} />{p.name}</span>
                <span className="pbar-track"><span className="pbar-fill" style={{ width: `${st.progress}%`, background: p.color }} /><span className="pbar-exp" style={{ left: `${st.expected}%` }} /></span>
                <span className="pbar-v">{st.progress}%<small className={gap < -10 ? 'is-over' : ''}>{gap >= 0 ? `予定より${gap}%先行` : `予定より${-gap}%遅れ`}</small></span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="ana-sec ana-two">
        <div>
          <div className="sec-head"><span>担当者別の作業量</span></div>
          <div className="lbars">
            {load.length === 0 && <div className="muted">未完了のタスクはありません</div>}
            {load.map((r) => (
              <div key={r.id} className="lbar" title={`${r.m?.name ?? '担当者なし'}: 未完了${r.open}件(進行中${r.doing}・超過${r.over})/ 残り延べ${r.days}日`}>
                <span className="lbar-name"><Avatar m={r.m} size={18} />{r.m?.name ?? '担当者なし'}</span>
                <span className="lbar-track">
                  <span className="lbar-over" style={{ width: `${(r.over / maxLoad) * 100}%` }} />
                  <span className="lbar-open" style={{ width: `${((r.open - r.over) / maxLoad) * 100}%` }} />
                </span>
                <span className="lbar-v">{r.open}<small>件{r.over ? ` · 超過${r.over}` : ''}</small></span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="sec-head"><span>今後6週の作業量</span><span className="sec-note">期間が重なる未完了タスク</span></div>
          <div className="cols cols-sm" role="img" aria-label="今後6週の作業量">
            {ahead.map((a) => (
              <div key={a.s} className="col" title={`${a.label}: ${a.n}件`}>
                <span className="col-bars"><i className="b-load" style={{ height: `${(a.n / maxAhead) * 100}%` }} /><em>{a.n}</em></span>
                <span className="col-l">{a.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
