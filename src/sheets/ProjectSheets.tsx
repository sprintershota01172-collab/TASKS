import { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { Dot, Meter, DateButton } from '../ui/common';
import { useIndex, useDB, setSettings, addProject, updateProject, deleteProject, reorderProject } from '../data/store';
import { projectStats } from '../data/derive';
import { PROJECT_COLORS, type ID } from '../data/types';
import { addDays, fmtRange, today } from '../lib/date';
import { setUI } from '../ui/uiStore';

export function ScopeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ix = useIndex();
  const scope = useDB((d) => d.settings.scopeProjectId);
  const [showArchived, setShowArchived] = useState(false);
  const pick = (id: ID | null) => { setSettings({ scopeProjectId: id }); onClose(); };
  const all = projectStats(ix, null);
  const active = ix.projects.filter((p) => !p.archived);
  const archived = ix.projects.filter((p) => p.archived);
  const row = (p: (typeof ix.projects)[number]) => {
    const st = projectStats(ix, p.id, p);
    return (
      <div key={p.id} className={`scope-row${scope === p.id ? ' is-on' : ''}`}>
        <button className="scope-pick" onClick={() => pick(p.id)} aria-current={scope === p.id}>
          <Dot color={p.color} size={10} />
          <span className="scope-main">
            <span className="scope-t">{p.name}</span>
            <span className="scope-s">{fmtRange(p.startDate, p.endDate)} · {st.total}件{st.overdue ? <em> · 超過{st.overdue}</em> : ''}</span>
            <Meter value={st.progress} expected={st.expected} color={p.color} />
          </span>
          <span className="scope-pct">{st.progress}%</span>
        </button>
        <button className="icon-btn" onClick={() => setUI({ sheet: { kind: 'project', id: p.id } })} aria-label={`「${p.name}」を編集`}><Icon name="more" /></button>
      </div>
    );
  };
  return (
    <Sheet open={open} onClose={onClose} title="プロジェクト"
      footer={<button className="btn is-primary" onClick={() => setUI({ sheet: { kind: 'project', id: null } })}><Icon name="plus" size={16} />新しいプロジェクト</button>}>
      <div className="scope-list">
        <div className={`scope-row${!scope ? ' is-on' : ''}`}>
          <button className="scope-pick" onClick={() => pick(null)} aria-current={!scope}>
            <span className="scope-all" aria-hidden="true"><i /><i /><i /><i /></span>
            <span className="scope-main"><span className="scope-t">すべてのプロジェクト</span><span className="scope-s">横断表示 · {all.total}件</span><Meter value={all.progress} /></span>
            <span className="scope-pct">{all.progress}%</span>
          </button>
          <span className="icon-btn-sp" />
        </div>
        {active.map(row)}
        {archived.length > 0 && <button className="link sec-toggle" onClick={() => setShowArchived((v) => !v)}><Icon name={showArchived ? 'chevD' : 'chevR'} size={14} />アーカイブ済み {archived.length}</button>}
        {showArchived && archived.map(row)}
      </div>
    </Sheet>
  );
}

export function ProjectSheet({ id, onClose }: { id: ID | null | undefined; onClose: () => void }) {
  const ix = useIndex();
  const open = id !== undefined;
  const p = id ? ix.projectById.get(id) : undefined;
  const [name, setName] = useState('');
  const [color, setColor] = useState(PROJECT_COLORS[0]);
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(addDays(today(), 30));
  const [desc, setDesc] = useState('');
  const [del, setDel] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDel(false);
    if (p) { setName(p.name); setColor(p.color); setStart(p.startDate); setEnd(p.endDate); setDesc(p.description); }
    else {
      const used = new Set(ix.projects.map((x) => x.color));
      setName(''); setColor(PROJECT_COLORS.find((c) => !used.has(c)) ?? PROJECT_COLORS[0]); setStart(today()); setEnd(addDays(today(), 30)); setDesc('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);

  const save = (patch: Parameters<typeof updateProject>[1]) => { if (p) updateProject(p.id, patch); };
  const create = () => {
    if (!name.trim()) return;
    const nid = addProject({ name: name.trim(), color, startDate: start, endDate: end < start ? start : end, description: desc });
    setSettings({ scopeProjectId: nid });
    onClose();
  };
  const st = p ? projectStats(ix, p.id, p) : null;

  return (
    <Sheet open={open} onClose={onClose} title={p ? 'プロジェクトを編集' : '新しいプロジェクト'}
      footer={p ? (
        <>
          <button className="btn" onClick={() => reorderProject(p.id, -1)} aria-label="上へ"><Icon name="chevL" size={16} style={{ transform: 'rotate(90deg)' }} /></button>
          <button className="btn" onClick={() => reorderProject(p.id, 1)} aria-label="下へ"><Icon name="chevR" size={16} style={{ transform: 'rotate(90deg)' }} /></button>
          <button className="btn" onClick={() => save({ archived: !p.archived })}>{p.archived ? 'アーカイブを戻す' : 'アーカイブ'}</button>
          <button className="btn is-danger" onClick={() => setDel(true)}><Icon name="trash" size={16} />削除</button>
        </>
      ) : <button className="btn is-primary" onClick={create} disabled={!name.trim()}>作成</button>}>
      <div className="psheet">
        <input className="title-input" value={name} placeholder="プロジェクト名" aria-label="プロジェクト名" enterKeyHint="done"
          onChange={(e) => setName(e.target.value)} onBlur={() => p && name.trim() && name !== p.name && save({ name: name.trim() })}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (p) (e.target as HTMLInputElement).blur(); else create(); } }} />
        <div className="field">
          <span className="field-l">色</span>
          <div className="field-v swatches">
            {PROJECT_COLORS.map((c) => <button key={c} className={`swatch${color === c ? ' is-on' : ''}`} style={{ background: c }} aria-label={`色 ${c}`} aria-pressed={color === c} onClick={() => { setColor(c); save({ color: c }); }} />)}
          </div>
        </div>
        <div className="field">
          <span className="field-l">期間</span>
          <div className="field-v daterow">
            <DateButton value={start} label="開始日" onChange={(v) => { setStart(v); save({ startDate: v }); }} />
            <span className="daterow-sep">→</span>
            <DateButton value={end} min={start} label="終了日" onChange={(v) => { setEnd(v); save({ endDate: v }); }} />
          </div>
        </div>
        {st && (
          <div className="field">
            <span className="field-l">進捗</span>
            <div className="field-v pstat"><Meter value={st.progress} expected={st.expected} color={color} /><b>{st.progress}%</b><span>予定 {st.expected}% · {st.done}/{st.total}件完了{st.overdue ? ` · 超過${st.overdue}件` : ''}</span></div>
          </div>
        )}
        <div className="block">
          <div className="block-h">説明</div>
          <textarea className="area" rows={3} value={desc} placeholder="目的やゴール" aria-label="説明" onChange={(e) => setDesc(e.target.value)} onBlur={() => p && desc !== p.description && save({ description: desc })} />
        </div>
        {p && (
          <div className="quick-links">
            <button className="btn" onClick={() => { setSettings({ scopeProjectId: p.id }); setUI({ tab: 'gantt', sheet: null }); }}><Icon name="gantt" size={16} />このプロジェクトのガント</button>
          </div>
        )}
        {p && del && (
          <div className="danger-box">
            <p>「{p.name}」を削除します。中のタスク({st?.total ?? 0}件)はどうしますか?</p>
            <div className="row-btns">
              <button className="btn" onClick={() => { deleteProject(p.id, false); onClose(); }}>タスクは残す</button>
              <button className="btn is-danger" onClick={() => { deleteProject(p.id, true); onClose(); }}>タスクも削除</button>
              <button className="btn" onClick={() => setDel(false)}>やめる</button>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}
