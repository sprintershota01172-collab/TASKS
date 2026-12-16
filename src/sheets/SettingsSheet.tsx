import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Icon } from '../ui/icons';
import { Avatar, Segmented } from '../ui/common';
import { useDB, setSettings, addMember, updateMember, deleteMember, setCategories, exportJSON, exportCSV, importJSON, resetToSample, clearAll, removeSample, hasSample, restoreSnapshot, saveStore, flush, useIndex } from '../data/store';
import { listSnapshots, type Snapshot } from '../data/persist';
import { useStore } from '../lib/store';
import { useMembers } from '../data/hooks';
import type { Theme } from '../data/types';

function download(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

export function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useDB((d) => d.settings);
  const categories = useDB((d) => d.categories);
  const sampleLeft = useDB(hasSample);
  const members = useMembers();
  const ix = useIndex();
  const save = useStore(saveStore);
  const [newMember, setNewMember] = useState('');
  const [newCat, setNewCat] = useState('');
  const [mode, setMode] = useState<'replace' | 'merge'>('merge');
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) listSnapshots().then(setSnaps); }, [open]);
  const arm = (k: string, fn: () => void) => { if (armed === k) { setArmed(null); fn(); } else { setArmed(k); setTimeout(() => setArmed((a) => (a === k ? null : a)), 3000); } };

  return (
    <Sheet open={open} onClose={onClose} title="設定とバックアップ" wide>
      <div className="settings">
        <section>
          <h3>保存</h3>
          <div className={`save-state${save.state === 'error' ? ' is-err' : ''}`}>
            <Icon name={save.state === 'error' ? 'alert' : 'shield'} size={18} />
            <div>
              <b>{save.state === 'error' ? '保存できませんでした' : 'この端末に自動保存されています'}</b>
              <span>{save.state === 'error' ? '空き容量を確認し、下の書き出しでバックアップしてください' : `最終保存 ${save.at ? new Date(save.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'} · タスク${ix.tasks.length}件`}</span>
            </div>
            {save.state === 'error' && <button className="tbtn" onClick={() => flush()}>再試行</button>}
          </div>
          <p className="note">ブラウザのデータを消すと失われます。大切なデータは定期的に書き出してください。クラウド同期はまだ使えません(データ構造は同期に対応済み)。</p>
          <div className="btn-grid">
            <button className="btn" onClick={() => download(`TASK-backup-${stamp()}.json`, exportJSON(), 'application/json')}><Icon name="download" size={16} />バックアップを書き出す(JSON)</button>
            <button className="btn" onClick={() => download(`TASK-tasks-${stamp()}.csv`, exportCSV(), 'text/csv')}><Icon name="download" size={16} />表計算用に書き出す(CSV)</button>
          </div>
          <div className="import-row">
            <Segmented<'replace' | 'merge'> label="読み込み方" value={mode} onChange={setMode} options={[{ v: 'merge', l: '今のデータと結合' }, { v: 'replace', l: '置き換え' }]} />
            <button className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={16} />バックアップを読み込む</button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importJSON(await f.text(), mode); }} />
          </div>
          {snaps.length > 0 && (
            <div className="snaps">
              <div className="flabel">自動バックアップ(1日1回・7日分)</div>
              {snaps.map((sn) => (
                <div key={sn.at} className="snap">
                  <span>{new Date(sn.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })}<small>タスク{sn.data.tasks.filter((t) => !t.deletedAt).length}件</small></span>
                  <button className="tbtn" onClick={() => arm('snap' + sn.at, () => restoreSnapshot(sn.data))}>{armed === 'snap' + sn.at ? 'もう一度で復元' : '復元'}</button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <h3>表示</h3>
          <div className="srow"><span>テーマ</span><Segmented<Theme> label="テーマ" value={s.theme} onChange={(v) => setSettings({ theme: v })} options={[{ v: 'auto', l: '自動' }, { v: 'light', l: 'ライト' }, { v: 'dark', l: 'ダーク' }]} /></div>
          <div className="srow"><span>依存関係で後続タスクを自動でずらす<small>先行タスクが延びたとき、後のタスクを期間を保って後ろへ</small></span>
            <button className={`switch${s.autoSchedule ? ' is-on' : ''}`} role="switch" aria-checked={s.autoSchedule} aria-label="後続タスクを自動でずらす" onClick={() => setSettings({ autoSchedule: !s.autoSchedule })}><i /></button></div>
        </section>

        <section>
          <h3>メンバー</h3>
          {members.list.map((m) => (
            <div key={m.id} className="mrow">
              <Avatar m={m} size={26} />
              <input defaultValue={m.name} aria-label="名前" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== m.name) updateMember(m.id, { name: v }); }} />
              <button className={`pill${s.meId === m.id ? ' is-on' : ''}`} onClick={() => setSettings({ meId: m.id })}>{s.meId === m.id ? '自分' : '自分にする'}</button>
              {s.meId !== m.id && <button className="icon-btn" aria-label={`${m.name}を削除`} onClick={() => arm('m' + m.id, () => deleteMember(m.id))}>{armed === 'm' + m.id ? <small className="danger-t">削除</small> : <Icon name="trash" size={18} />}</button>}
            </div>
          ))}
          <form className="inline-add" onSubmit={(e) => { e.preventDefault(); if (newMember.trim()) { addMember(newMember.trim()); setNewMember(''); } }}>
            <input value={newMember} onChange={(e) => setNewMember(e.target.value)} placeholder="メンバーを追加(名前)" aria-label="メンバー名" />
            <button className="tbtn is-primary" disabled={!newMember.trim()}>追加</button>
          </form>
        </section>

        <section>
          <h3>カテゴリー</h3>
          <div className="pills">
            {categories.map((c) => <button key={c} className="pill" onClick={() => setCategories(categories.filter((x) => x !== c))} aria-label={`カテゴリー「${c}」を削除`}>{c}<Icon name="x" size={12} /></button>)}
          </div>
          <form className="inline-add" onSubmit={(e) => { e.preventDefault(); const v = newCat.trim(); if (v && !categories.includes(v)) { setCategories([...categories, v]); setNewCat(''); } }}>
            <input value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="カテゴリーを追加" aria-label="カテゴリー名" />
            <button className="tbtn is-primary" disabled={!newCat.trim()}>追加</button>
          </form>
        </section>

        <section>
          <h3>データの初期化</h3>
          <div className="btn-grid">
            {sampleLeft && <button className="btn is-danger" onClick={() => arm('rmsample', removeSample)}>{armed === 'rmsample' ? 'もう一度押すと削除します' : 'サンプルだけを削除'}</button>}
            <button className="btn" onClick={() => arm('sample', resetToSample)}>{armed === 'sample' ? 'もう一度押すと置き換えます' : 'サンプルデータに戻す'}</button>
            <button className="btn is-danger" onClick={() => arm('clear', clearAll)}>{armed === 'clear' ? 'もう一度押すと削除します' : 'すべてのタスクを削除'}</button>
          </div>
          <p className="note">「サンプルだけを削除」は、自分で追加したタスクを残します。どれも直後なら「元に戻す」で取り消せます。</p>
        </section>
        <p className="about">TASK 1.0 · オフラインで動作します</p>
      </div>
    </Sheet>
  );
}
