import type { ReactNode } from 'react';
import type { Member, Priority, Project, Task } from '../data/types';
import { PRIORITY_LABEL, STATUS_LABEL } from '../data/types';
import type { Eff } from '../data/derive';
import { fmtRelative, fmtMD, diffDays, isValidISO } from '../lib/date';
import { Icon } from './icons';
import { toggleDone } from '../data/store';

export function Check({ task, eff, size = 22 }: { task: Task; eff: Eff; size?: number }) {
  const done = eff.status === 'done';
  return (
    <button
      className={`check pri-${task.priority}${done ? ' is-done' : ''}${eff.status === 'in_progress' ? ' is-doing' : ''}${eff.status === 'on_hold' ? ' is-hold' : ''}`}
      style={{ width: size, height: size, ['--p' as string]: `${eff.progress}` }}
      onClick={(e) => { e.stopPropagation(); toggleDone(task.id); }}
      aria-label={done ? `「${task.title}」を未完了に戻す` : `「${task.title}」を完了にする`}
      aria-pressed={done}
    >
      {done ? <Icon name="check" size={size - 8} strokeWidth={2.5} /> : null}
    </button>
  );
}

export function PriorityMark({ p, label }: { p: Priority; label?: boolean }) {
  const n = p === 'high' ? 3 : p === 'medium' ? 2 : 1;
  return (
    <span className={`pmark pmark-${p}`} title={`優先度 ${PRIORITY_LABEL[p]}`}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        {[0, 1, 2].map((i) => <rect key={i} x={1 + i * 4} y={8 - i * 3} width="2.4" height={3 + i * 3} rx="1" opacity={i < n ? 1 : 0.22} fill="currentColor" />)}
      </svg>
      {label && <span>{PRIORITY_LABEL[p]}</span>}
    </span>
  );
}

export function Avatar({ m, size = 22 }: { m?: Member | null; size?: number }) {
  if (!m) return <span className="avatar avatar-none" style={{ width: size, height: size }} aria-label="担当者なし"><Icon name="user" size={size - 8} /></span>;
  const ch = m.name.trim().charAt(0) || '?';
  return <span className="avatar" title={m.name} style={{ width: size, height: size, fontSize: size <= 20 ? 10 : 11, background: m.color }}>{ch}</span>;
}

export function Dot({ color, size = 8 }: { color: string; size?: number }) {
  return <span className="dot" style={{ background: color, width: size, height: size }} />;
}

export function DueLabel({ eff, short }: { eff: Eff; short?: boolean }) {
  if (eff.status === 'done') return <span className="due is-done">{fmtMD(eff.due)}</span>;
  if (eff.overdue) return <span className="due is-over">{eff.lateDays ? `${eff.lateDays}日超過` : '遅れあり'}</span>;
  const n = diffDays(eff.due, todayCached());
  return <span className={`due${n <= 2 ? ' is-near' : ''}`}>{fmtRelative(eff.due)}{short ? '' : '締切'}</span>;
}

let tc = { at: 0, d: '' };
function todayCached() {
  const now = Date.now();
  if (now - tc.at > 60000) { const n = new Date(); tc = { at: now, d: `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}` }; }
  return tc.d;
}

export function StatusPill({ s }: { s: Task['status'] }) {
  return <span className={`spill s-${s}`}>{STATUS_LABEL[s]}</span>;
}

export function TaskRow({ task, eff, project, member, onOpen, showProject = true, right, indent = 0, selected, onSelect, selecting }: {
  task: Task; eff: Eff; project?: Project; member?: Member; onOpen: () => void; showProject?: boolean; right?: ReactNode; indent?: number;
  selected?: boolean; onSelect?: () => void; selecting?: boolean;
}) {
  return (
    <div className={`trow${eff.status === 'done' ? ' is-done' : ''}${selected ? ' is-sel' : ''}`} data-id={task.id} style={indent ? { paddingLeft: 12 + indent * 20 } : undefined}>
      {selecting ? (
        <button className={`selbox${selected ? ' is-on' : ''}`} onClick={onSelect} aria-label={`「${task.title}」を選択`} aria-pressed={!!selected}>{selected && <Icon name="check" size={14} strokeWidth={2.5} />}</button>
      ) : eff.isParent ? (
        <span className="check-parent" style={{ ['--p' as string]: `${eff.progress}` }} aria-hidden="true" />
      ) : task.milestone ? (
        <button className={`ms-check${eff.status === 'done' ? ' is-done' : ''}`} onClick={(e) => { e.stopPropagation(); toggleDone(task.id); }} aria-label={eff.status === 'done' ? `「${task.title}」を未完了に戻す` : `「${task.title}」を完了にする`}><Icon name="diamond" size={16} /></button>
      ) : (
        <Check task={task} eff={eff} />
      )}
      <button className="trow-main" onClick={selecting ? onSelect : onOpen}>
        <span className="trow-title">{task.title}</span>
        <span className="trow-meta">
          {showProject && project && <span className="meta-proj"><Dot color={project.color} size={6} />{project.name}</span>}
          <DueLabel eff={eff} />
          {eff.status === 'in_progress' && <span className="meta-num">{eff.progress}%</span>}
          {eff.status === 'on_hold' && <span className="meta-hold">保留</span>}
          {task.priority === 'high' && eff.status !== 'done' && <PriorityMark p="high" />}
          {task.comments.length > 0 && <span className="meta-num"><Icon name="comment" size={12} />{task.comments.length}</span>}
        </span>
      </button>
      {right ?? (eff.isParent && !member ? null : <Avatar m={member} size={22} />)}
    </div>
  );
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {sub && <div className="empty-sub">{sub}</div>}
      {action}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} role="radio" aria-checked={value === o.v} className={value === o.v ? 'is-on' : ''} onClick={() => onChange(o.v)}>{o.l}</button>
      ))}
    </div>
  );
}

export function Meter({ value, expected, color }: { value: number; expected?: number; color?: string }) {
  return (
    <span className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <span className="meter-fill" style={{ width: `${value}%`, background: color }} />
      {expected != null && <span className="meter-exp" style={{ left: `${expected}%` }} title={`予定 ${expected}%`} />}
    </span>
  );
}

/** 日付ボタン。見た目は「12/7(月)」、押すと端末の日付ピッカーが開く */
export function DateButton({ value, onChange, label, min, disabled }: { value: string; onChange: (v: string) => void; label: string; min?: string; disabled?: boolean }) {
  return (
    <label className={`datebtn${disabled ? ' is-disabled' : ''}`}>
      <span>{fmtMD(value, true)}</span>
      <input type="date" value={value} min={min} disabled={disabled} aria-label={label}
        onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* 古いブラウザ */ } }}
        onChange={(e) => { if (isValidISO(e.target.value)) onChange(e.target.value); }} />
    </label>
  );
}
