import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { Avatar, PriorityMark, Dot, DateButton } from '../ui/common';
import { useIndex, useDB, updateTask, addTask, deleteTasks, duplicateTasks, addDependency, removeDependency, addComment, deleteComment, setDates } from '../data/store';
import { useMembers } from '../data/hooks';
import { descendants } from '../data/derive';
import type { ID, Priority, Status, Task } from '../data/types';
import { PRIORITIES, PRIORITY_LABEL, STATUSES, STATUS_LABEL } from '../data/types';
import { addDays, diffDays, fmtMD, startOfWeek, today, type ISODate } from '../lib/date';
import { setUI, openTask } from '../ui/uiStore';

/** 入力中は手元に持ち、確定(フォーカスが外れる・Enter・閉じる)で保存する */
function useDraftText(value: string, commit: (v: string) => void) {
  const [v, setV] = useState(value);
  const ref = useRef({ v, value, commit });
  ref.current = { v, value, commit };
  useEffect(() => { setV(value); }, [value]);
  useEffect(() => () => { const r = ref.current; if (r.v !== r.value) r.commit(r.v); }, []);
  return { v, setV, flush: () => { if (v !== value) commit(v); } };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-l">{label}</span>
      <div className="field-v">{children}</div>
    </div>
  );
}

function dueChips(start: ISODate): { l: string; d: ISODate }[] {
  const t0 = today();
  const fri = addDays(startOfWeek(t0), 4);
  return [
    { l: '今日', d: t0 },
    { l: '明日', d: addDays(t0, 1) },
    { l: '金曜', d: fri < t0 ? addDays(fri, 7) : fri },
    { l: '来週月曜', d: addDays(startOfWeek(t0), 7) },
    { l: '+1週間', d: addDays(start > t0 ? start : t0, 7) },
  ];
}

interface FormProps {
  t: Task;
  isParent: boolean;
  patch: (p: Partial<Task>) => void;
  setRange: (s: ISODate, d: ISODate) => void;
  draft?: boolean;
  compact?: boolean;
}

function TaskFields({ t, isParent, patch, setRange, draft, compact }: FormProps) {
  const ix = useIndex();
  const members = useMembers();
  const categories = useDB((d) => d.categories);
  const eff = ix.eff.get(t.id);
  const start = eff && isParent ? eff.start : t.startDate;
  const due = eff && isParent ? eff.due : t.dueDate;
  const dur = diffDays(due, start) + 1;
  const parentOptions = useMemo(() => {
    const banned = new Set(draft ? [] : [t.id, ...descendants(ix, t.id)]);
    return ix.tasks.filter((x) => !banned.has(x.id) && x.projectId === t.projectId && !x.milestone).sort((a, b) => a.order - b.order);
  }, [ix, t.id, t.projectId, draft]);
  const depOptions = useMemo(() => {
    const banned = new Set(draft ? [] : [t.id, ...descendants(ix, t.id), ...t.dependsOn]);
    return ix.tasks.filter((x) => !banned.has(x.id)).sort((a, b) => (a.projectId === t.projectId ? 0 : 1) - (b.projectId === t.projectId ? 0 : 1) || a.order - b.order);
  }, [ix, t.id, t.dependsOn, t.projectId, draft]);

  return (
    <div className="fields">
      <Field label="期間">
        <div className="daterow">
          <DateButton value={start} disabled={isParent} label="開始日" onChange={(v) => setRange(v, t.milestone ? v : v > due ? addDays(v, dur - 1) : due)} />
          {!t.milestone && <><span className="daterow-sep">→</span>
            <DateButton value={due} min={start} disabled={isParent} label="締切日" onChange={(v) => setRange(start > v ? v : start, v)} /></>}
          <span className="daterow-n">{t.milestone ? '1点' : `${dur}日`}</span>
        </div>
        {isParent ? <div className="hint">子タスクの期間から自動で決まります</div> : (
          <div className="pills pills-sm pills-scroll">
            {dueChips(start).map((c) => <button key={c.l} className={`pill${due === c.d ? ' is-on' : ''}`} onClick={() => setRange(t.milestone || c.d < start ? c.d : start, c.d)}>{c.l}<small>{fmtMD(c.d)}</small></button>)}
          </div>
        )}
      </Field>
      {(
        <Field label="優先度">
          <div className="seg seg-fill" role="radiogroup" aria-label="優先度">
            {PRIORITIES.map((p: Priority) => <button key={p} role="radio" aria-checked={t.priority === p} className={t.priority === p ? 'is-on' : ''} onClick={() => patch({ priority: p })}><PriorityMark p={p} />{PRIORITY_LABEL[p]}</button>)}
          </div>
        </Field>
      )}
      <Field label="担当者">
        <label className="selectwrap">
          <Avatar m={members.byId.get(t.assigneeId ?? '')} size={20} />
          <select value={t.assigneeId ?? ''} onChange={(e) => patch({ assigneeId: e.target.value || null })} aria-label="担当者">
            <option value="">担当者なし</option>
            {members.list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          <Icon name="chevD" size={14} />
        </label>
      </Field>
      <Field label="プロジェクト">
        <label className="selectwrap">
          {t.projectId && ix.projectById.get(t.projectId) ? <Dot color={ix.projectById.get(t.projectId)!.color} /> : null}
          <select value={t.projectId ?? ''} onChange={(e) => patch({ projectId: e.target.value || null, parentId: null })} aria-label="プロジェクト">
            <option value="">プロジェクトなし</option>
            {ix.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <Icon name="chevD" size={14} />
        </label>
      </Field>
      {!isParent && !draft && (
        <Field label="進捗">
          <div className="progress-row">
            <input type="range" min={0} max={100} step={5} value={t.status === 'done' ? 100 : t.progress} onChange={(e) => patch({ progress: Number(e.target.value) })} aria-label="進捗率" style={{ ['--v' as string]: `${t.status === 'done' ? 100 : t.progress}%` }} />
            <span className="progress-v">{t.status === 'done' ? 100 : t.progress}%</span>
          </div>
        </Field>
      )}
      {!compact && <>
      <Field label="親タスク">
        <label className="selectwrap">
          <select value={t.parentId ?? ''} onChange={(e) => patch({ parentId: e.target.value || null })} aria-label="親タスク">
            <option value="">なし(最上位)</option>
            {parentOptions.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
          <Icon name="chevD" size={14} />
        </label>
      </Field>
      <Field label="カテゴリー">
        <div className="pills pills-sm">
          {categories.map((c) => <button key={c} className={`pill${t.category === c ? ' is-on' : ''}`} onClick={() => patch({ category: t.category === c ? '' : c })}>{c}</button>)}
        </div>
      </Field>
      {!isParent && (
        <Field label="マイルストーン">
          <button className={`switch${t.milestone ? ' is-on' : ''}`} role="switch" aria-checked={t.milestone} onClick={() => patch({ milestone: !t.milestone })}><i /></button>
          <span className="hint-inline">節目となる1日の予定として表示</span>
        </Field>
      )}
      <Field label="先行タスク">
        <div className="deps">
          {t.dependsOn.map((d) => {
            const x = ix.byId.get(d);
            if (!x) return null;
            const e = ix.eff.get(d)!;
            return (
              <div key={d} className="dep-row">
                <button className="dep-t" onClick={() => !draft && openTask(d)}>{x.title}<small>{fmtMD(e.due)}まで{e.status === 'done' ? '・完了' : ''}</small></button>
                <button className="icon-btn sm" aria-label={`「${x.title}」との依存を外す`} onClick={() => (draft ? patch({ dependsOn: t.dependsOn.filter((y) => y !== d) }) : removeDependency(t.id, d))}><Icon name="x" size={16} /></button>
              </div>
            );
          })}
          <label className="selectwrap dep-add">
            <Icon name="plus" size={16} />
            <select value="" onChange={(e) => { const v = e.target.value; if (!v) return; if (draft) patch({ dependsOn: [...t.dependsOn, v] }); else addDependency(t.id, v); }} aria-label="先行タスクを追加">
              <option value="">このタスクの前に終わらせるタスクを追加</option>
              {depOptions.map((x) => <option key={x.id} value={x.id}>{ix.projectById.get(x.projectId ?? '')?.name ? `${ix.projectById.get(x.projectId ?? '')!.name} / ` : ''}{x.title}</option>)}
            </select>
          </label>
        </div>
      </Field>
      </>}
    </div>
  );
}

export function TaskSheet({ id, onClose }: { id: ID | null; onClose: () => void }) {
  const ix = useIndex();
  const [lastId, setLastId] = useState(id);
  useEffect(() => { if (id) setLastId(id); }, [id]);
  const t = lastId ? ix.byId.get(lastId) : undefined;
  const open = !!id && !!ix.byId.get(id);
  return (
    <Sheet open={open} onClose={onClose} label="タスクの詳細" wide title={t ? <TaskTitleBar t={t} /> : ''}
      footer={t && <TaskFooter t={t} onClose={onClose} />}>
      {t && <TaskBody key={t.id} t={t} />}
    </Sheet>
  );
}

function TaskTitleBar({ t }: { t: Task }) {
  const ix = useIndex();
  const p = ix.projectById.get(t.projectId ?? '');
  const parent = ix.byId.get(t.parentId ?? '');
  return <span className="crumbs">{p && <><Dot color={p.color} />{p.name}</>}{parent && <><Icon name="chevR" size={12} />{parent.title}</>}{!p && !parent && 'タスク'}</span>;
}

function TaskFooter({ t, onClose }: { t: Task; onClose: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <button className="btn" onClick={() => { setUI({ tab: 'gantt', revealId: t.id, sheet: null }); }}><Icon name="gantt" size={16} />ガントで表示</button>
      <button className="btn" onClick={() => { const [n] = duplicateTasks([t.id]); if (n) openTask(n); }}><Icon name="copy" size={16} />複製</button>
      <button className={`btn is-danger${confirm ? ' is-confirm' : ''}`} onClick={() => { if (!confirm && (t.comments.length || t.description)) { setConfirm(true); setTimeout(() => setConfirm(false), 3000); return; } onClose(); deleteTasks([t.id]); }}>
        <Icon name="trash" size={16} />{confirm ? 'もう一度で削除' : '削除'}
      </button>
    </>
  );
}

function TaskBody({ t }: { t: Task }) {
  const ix = useIndex();
  const members = useMembers();
  const e = ix.eff.get(t.id)!;
  const isParent = e.isParent;
  const title = useDraftText(t.title, (v) => updateTask(t.id, { title: v.trim() || '無題のタスク' }));
  const desc = useDraftText(t.description, (v) => updateTask(t.id, { description: v }));
  const notes = useDraftText(t.notes, (v) => updateTask(t.id, { notes: v }));
  const [comment, setComment] = useState('');
  const kids = ix.children.get(t.id) || [];

  return (
    <div className="tsheet">
      <textarea className="title-input" rows={1} value={title.v} onChange={(ev) => title.setV(ev.target.value.replace(/\n/g, ''))} onBlur={title.flush}
        onKeyDown={(ev) => { if (ev.key === 'Enter' && !ev.nativeEvent.isComposing) { ev.preventDefault(); (ev.target as HTMLTextAreaElement).blur(); } }} aria-label="タスク名" enterKeyHint="done" />
      {isParent ? (
        <div className="parent-sum"><span className={`spill s-${e.status}`}>{STATUS_LABEL[e.status]}</span>子タスク {kids.length}件 · 進捗 {e.progress}%{e.overdue && <span className="due is-over">期限超過あり</span>}</div>
      ) : (
        <div className="seg seg-fill seg-status" role="radiogroup" aria-label="ステータス">
          {STATUSES.map((s: Status) => <button key={s} role="radio" aria-checked={t.status === s} className={`${t.status === s ? 'is-on' : ''} s-${s}`} onClick={() => updateTask(t.id, { status: s })}>{STATUS_LABEL[s]}</button>)}
        </div>
      )}
      {e.overdue && !isParent && <div className="alert"><Icon name="alert" size={16} />締切から{e.lateDays}日過ぎています<button className="link" onClick={() => setDates(t.id, t.startDate > ix.today ? t.startDate : ix.today, ix.today > t.dueDate ? addDays(ix.today, Math.max(0, diffDays(t.dueDate, t.startDate))) : t.dueDate)}>今日から組み直す</button></div>}
      <TaskFields t={t} isParent={isParent} patch={(p) => updateTask(t.id, p)} setRange={(s, d) => setDates(t.id, s, d)} />

      {kids.length > 0 && (
        <div className="block">
          <div className="block-h">子タスク<span className="sec-n">{kids.length}</span></div>
          {kids.map((k) => { const ke = ix.eff.get(k.id)!; return (
            <button key={k.id} className="kid" onClick={() => openTask(k.id)}><span className={`kid-dot st-${ke.status}`} />{k.title}<small>{fmtMD(ke.due)} · {ke.progress}%</small></button>
          ); })}
        </div>
      )}
      <button className="add-sub" onClick={() => { const nid = addTask({ title: '新しい子タスク', projectId: t.projectId, parentId: t.id, startDate: e.start, dueDate: e.start > e.due ? e.start : e.due, assigneeId: t.assigneeId, category: t.category }); openTask(nid); }}>
        <Icon name="plus" size={16} />子タスクを追加
      </button>

      <div className="block">
        <div className="block-h">説明</div>
        <textarea className="area" rows={3} value={desc.v} onChange={(ev) => desc.setV(ev.target.value)} onBlur={desc.flush} placeholder="目的や完了の条件など" aria-label="説明" />
      </div>
      <div className="block">
        <div className="block-h">メモ</div>
        <textarea className="area" rows={2} value={notes.v} onChange={(ev) => notes.setV(ev.target.value)} onBlur={notes.flush} placeholder="自分用のメモ" aria-label="メモ" />
      </div>
      <div className="block">
        <div className="block-h">コメント<span className="sec-n">{t.comments.length}</span></div>
        {t.comments.map((c) => {
          const m = members.byId.get(c.authorId ?? '');
          return (
            <div key={c.id} className="comment">
              <Avatar m={m} size={22} />
              <div className="comment-b"><div className="comment-h"><b>{m?.name ?? '不明'}</b><small>{new Date(c.createdAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</small>
                <button className="link sm" onClick={() => deleteComment(t.id, c.id)}>削除</button></div>
                <p>{c.text}</p></div>
            </div>
          );
        })}
        <form className="comment-in" onSubmit={(ev) => { ev.preventDefault(); addComment(t.id, comment); setComment(''); }}>
          <input value={comment} onChange={(ev) => setComment(ev.target.value)} placeholder="コメントを書く" aria-label="コメント" enterKeyHint="send" onKeyDown={(ev) => { if (ev.key === 'Enter' && ev.nativeEvent.isComposing) ev.preventDefault(); }} />
          <button className="tbtn is-primary" disabled={!comment.trim()}>送る</button>
        </form>
      </div>
      <div className="meta-foot">作成 {new Date(t.createdAt).toLocaleDateString('ja-JP')} · 更新 {new Date(t.updatedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}{t.baselineDue !== t.dueDate && ` · 当初の締切 ${fmtMD(t.baselineDue)}`}</div>
    </div>
  );
}

export function NewTaskSheet({ draft, onClose }: { draft: Partial<Task> | null; onClose: () => void }) {
  const scope = useDB((d) => d.settings.scopeProjectId);
  const me = useDB((d) => d.settings.meId);
  const [t, setT] = useState<Task | null>(null);
  const [more, setMore] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!draft) return;
    const t0 = today();
    const s = draft.startDate ?? t0;
    setT({
      id: 'draft', workspaceId: '', createdAt: 0, updatedAt: 0, deletedAt: null, rev: 0, title: '', description: '', notes: '',
      projectId: scope, parentId: null, startDate: s, dueDate: draft.dueDate ?? s, baselineStart: s, baselineDue: s, assigneeId: me, priority: 'medium',
      status: 'todo', progress: 0, category: '', dependsOn: [], milestone: false, comments: [], order: 0, completedAt: null, collapsed: false, ...draft,
    } as Task);
    setMore(false);
    const h = setTimeout(() => input.current?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(h);
  }, [draft, scope, me]);

  const submit = () => {
    if (!t) return;
    const title = t.title.trim();
    if (!title) { input.current?.focus({ preventScroll: true }); return; }
    const { id: _id, ...rest } = t;
    void _id;
    addTask({ ...rest, title }, { toast: true });
    onClose();
  };
  const patch = (p: Partial<Task>) => setT((x) => (x ? { ...x, ...p, ...(p.milestone ? { dueDate: x.startDate } : {}) } : x));

  return (
    <Sheet open={!!draft} onClose={onClose} title="新しいタスク" wide
      footer={<><button className="btn" onClick={() => setMore((v) => !v)}>{more ? '項目を減らす' : 'その他の項目'}</button><button className="btn is-primary" onClick={submit} disabled={!t?.title.trim()}>追加</button></>}>
      {t && (
        <div className="tsheet">
          <textarea ref={input} className="title-input" rows={1} value={t.title} placeholder="何をしますか?" aria-label="タスク名" enterKeyHint="done"
            onChange={(e) => patch({ title: e.target.value.replace(/\n/g, '') })}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
          <TaskFields t={t} isParent={false} patch={patch} setRange={(s, d) => patch({ startDate: s, dueDate: d })} draft compact={!more} />
          {more && (
            <div className="block">
              <div className="block-h">説明</div>
              <textarea className="area" rows={3} value={t.description} onChange={(e) => patch({ description: e.target.value })} placeholder="目的や完了の条件など" aria-label="説明" />
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
