import { useMemo, useState } from 'react';
import { useScope, useMembers } from '../data/hooks';
import { projectStats } from '../data/derive';
import { PRIORITY_RANK } from '../data/types';
import { addDays, dd, diffDays, fmtLong, fmtRange, m as month, startOfWeek, weekdayLabel, endOfMonth, startOfMonth } from '../lib/date';
import { TaskRow, Empty, Meter, Dot } from '../ui/common';
import { openTask, openNew, setUI } from '../ui/uiStore';
import { setSettings } from '../data/store';
import { Icon } from '../ui/icons';
import { SampleNotice, useSampleNotice } from '../ui/SampleNotice';

type Bucket = 'today' | 'soon' | 'over' | 'important' | 'done';

export function Dashboard() {
  const { ix, scope, leaves } = useScope();
  const members = useMembers();
  const t0 = ix.today;
  const [bucket, setBucket] = useState<Bucket>('today');
  const note = useSampleNotice();

  const data = useMemo(() => {
    const open = leaves.filter((t) => ix.eff.get(t.id)!.status !== 'done');
    const E = (id: string) => ix.eff.get(id)!;
    const byDue = (a: { id: string; priority: keyof typeof PRIORITY_RANK }, b: { id: string; priority: keyof typeof PRIORITY_RANK }) => E(a.id).due.localeCompare(E(b.id).due) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    const today = open.filter((t) => { const e = E(t.id); return e.start <= t0 && t0 <= e.due && e.status !== 'on_hold'; }).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byDue(a, b));
    const soon = open.filter((t) => { const e = E(t.id); return !e.overdue && diffDays(e.due, t0) <= 3; }).sort(byDue);
    const over = open.filter((t) => E(t.id).overdue).sort(byDue);
    const important = open.filter((t) => t.priority === 'high').sort(byDue);
    const done = leaves.filter((t) => E(t.id).status === 'done').sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    let w = 0, s = 0;
    for (const t of leaves) { const e = E(t.id); const d = diffDays(e.due, e.start) + 1; w += d; s += d * e.progress; }
    return { today, soon, over, important, done, progress: w ? Math.round(s / w) : 0, total: leaves.length };
  }, [leaves, ix, t0]);

  const list = data[bucket];
  const chips: { id: Bucket; label: string; n: number }[] = [
    { id: 'today', label: '今日', n: data.today.length },
    { id: 'soon', label: '期限間近', n: data.soon.length },
    { id: 'over', label: '期限超過', n: data.over.length },
    { id: 'important', label: '重要', n: data.important.length },
    { id: 'done', label: '完了', n: data.done.length },
  ];

  // 今週
  const ws = startOfWeek(t0);
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const dueOn = (d: string) => leaves.filter((t) => ix.eff.get(t.id)!.due === d && ix.eff.get(t.id)!.status !== 'done');
  const ms0 = startOfMonth(t0), ms1 = endOfMonth(t0);
  const monthDue = leaves.filter((t) => { const e = ix.eff.get(t.id)!; return e.due >= ms0 && e.due <= ms1; });
  const monthLeft = monthDue.filter((t) => ix.eff.get(t.id)!.status !== 'done').length;

  const projects = scope ? ix.projects.filter((p) => p.id === scope) : ix.projects.filter((p) => !p.archived);

  return (
    <div className={`dash${note ? ' has-note' : ''}`}>
      {note && <SampleNotice />}
      <section className="dash-hero">
        <div className="hero-l">
          <div className="hero-date">{fmtLong(t0)}</div>
          <div className="hero-num"><b>{data.today.length}</b><span>件が今日の作業</span></div>
        </div>
        <div className="hero-r" aria-label={`全体の進捗 ${data.progress}%`}>
          <div className="hero-pct"><b>{data.progress}</b>%</div>
          <div className="hero-sub">全体の進捗</div>
        </div>
      </section>

      <section className="week" aria-label="今週の予定">
        <div className="week-head">
          <span>今週</span>
          <span className="week-month">{month(t0)}月の締切 {monthDue.length}件 · 残り {monthLeft}件</span>
        </div>
        <div className="week-days">
          {week.map((d) => {
            const due = dueOn(d);
            const ms = due.some((t) => t.milestone);
            const isT = d === t0;
            return (
              <button key={d} className={`wd${isT ? ' is-today' : ''}${d < t0 ? ' is-past' : ''}`} onClick={() => setUI({ tab: 'calendar', calMode: 'day', calDate: d })} aria-label={`${fmtLong(d)} 締切${due.length}件`}>
                <span className="wd-w">{weekdayLabel(d)}</span>
                <span className="wd-d">{dd(d)}</span>
                <span className="wd-n">
                  {due.length > 0 ? due.slice(0, 3).map((t) => <i key={t.id} className={ix.eff.get(t.id)!.overdue ? 'over' : t.priority === 'high' ? 'hi' : ''} />) : null}
                  {ms && <Icon name="diamond" size={9} strokeWidth={2.5} />}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="dash-proj" aria-label="プロジェクト別の進捗">
        <div className="sec-head">
          <span>プロジェクト</span>
          <button className="link" onClick={() => setUI({ sheet: { kind: 'scope' } })}>{scope ? '切り替え' : `すべて ${projects.length}`}</button>
        </div>
        <div className="proj-rows">
          {projects.length === 0 && <button className="proj-row proj-new" onClick={() => setUI({ sheet: { kind: 'project', id: null } })}><Icon name="plus" size={16} />最初のプロジェクトを作る</button>}
          {projects.map((p) => {
            const st = projectStats(ix, p.id, p);
            const behind = st.progress + 10 < st.expected;
            return (
              <button key={p.id} className="proj-row" onClick={() => (scope ? setUI({ sheet: { kind: 'project', id: p.id } }) : setSettings({ scopeProjectId: p.id }))}>
                <Dot color={p.color} />
                <span className="proj-name">{p.name}</span>
                <span className="proj-sub">{scope ? fmtRange(p.startDate, p.endDate) : `${st.done}/${st.total}件`}{st.overdue > 0 && <em> · {st.overdue}件超過</em>}</span>
                <Meter value={st.progress} expected={st.expected} color={p.color} />
                <span className={`proj-pct${behind ? ' is-behind' : ''}`}>{st.progress}%</span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="chips" role="tablist" aria-label="タスクの絞り込み">
        {chips.map((c) => (
          <button key={c.id} role="tab" aria-selected={bucket === c.id} className={`chip${bucket === c.id ? ' is-on' : ''}${c.id === 'over' && c.n > 0 ? ' is-alert' : ''}`} onClick={() => setBucket(c.id)}>
            {c.label}<span className="chip-n">{c.n}</span>
          </button>
        ))}
      </div>

      <section className="dash-list" aria-label="タスク">
        {list.length === 0 ? (
          <Empty
            title={bucket === 'over' ? '期限を過ぎたタスクはありません' : bucket === 'today' ? '今日の作業はありません' : bucket === 'done' ? 'まだ完了したタスクはありません' : '該当するタスクはありません'}
            sub={bucket === 'today' ? 'ゆっくり進めるか、次のタスクを追加しましょう' : undefined}
            action={bucket === 'today' ? <button className="btn" onClick={() => openNew()}><Icon name="plus" size={16} />タスクを追加</button> : undefined}
          />
        ) : list.map((t) => (
          <TaskRow key={t.id} task={t} eff={ix.eff.get(t.id)!} project={ix.projectById.get(t.projectId ?? '')} showProject={!scope} member={members.byId.get(t.assigneeId ?? '')} onOpen={() => openTask(t.id)} />
        ))}
      </section>

    </div>
  );
}
