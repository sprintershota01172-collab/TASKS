import { useEffect, useState } from 'react';
import { useStore } from '../lib/store';
import { toastStore, undo } from '../data/store';
import { Icon } from './icons';

export function Toast() {
  const t = useStore(toastStore);
  const [vis, setVis] = useState(false);
  useEffect(() => {
    if (!t) return;
    setVis(true);
    const h = setTimeout(() => setVis(false), t.undo ? 5000 : 2600);
    return () => clearTimeout(h);
  }, [t]);
  if (!t) return null;
  return (
    <div className={`toast${vis ? ' is-on' : ''}`} role="status" aria-live="polite">
      <span className="toast-text">{t.text}</span>
      {t.undo && (
        <button className="toast-btn" onClick={() => { setVis(false); undo(); }}>
          <Icon name="undo" size={16} />元に戻す
        </button>
      )}
    </div>
  );
}
