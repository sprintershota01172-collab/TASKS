import { useDB, removeSample, hasSample, setSettings } from '../data/store';
import { Icon } from './icons';

/** 最初から入っているサンプルを、ひと押しで消せるようにする案内 */
export function useSampleNotice() {
  return useDB((db) => !db.settings.hideSampleNotice && hasSample(db));
}

export function SampleNotice() {
  return (
    <div className="sample-note" role="note">
      <div className="sn-text">
        <b>これはサンプルです</b>
        <span>自分のタスクは消えません</span>
      </div>
      <button className="tbtn is-primary" onClick={removeSample}>サンプルを消す</button>
      <button className="sn-x" onClick={() => setSettings({ hideSampleNotice: true })} aria-label="この案内を閉じる"><Icon name="x" size={16} /></button>
    </div>
  );
}
