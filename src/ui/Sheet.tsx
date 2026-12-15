import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

/**
 * ボトムシート。下に引く・背景を押す・閉じるボタン・Esc のどれでも閉じる。
 * 開いている間は後ろの画面を inert にする。キーボードの高さは --kb で吸収する。
 */
export function Sheet({ open, onClose, title, children, footer, label, wide }: {
  open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; footer?: ReactNode; label?: string; wide?: boolean;
}) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y0: number; t0: number; dy: number; id: number } | null>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), 240);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const app = document.getElementById('app');
    app?.setAttribute('inert', '');
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { app?.removeAttribute('inert'); document.removeEventListener('keydown', onKey); };
  }, [open, onClose]);

  if (!mounted) return null;

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button, input, textarea, select, a')) return;
    drag.current = { y0: e.clientY, t0: performance.now(), dy: 0, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !panel.current) return;
    d.dy = Math.max(0, e.clientY - d.y0);
    panel.current.style.transition = 'none';
    panel.current.style.transform = `translateY(${d.dy}px)`;
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !panel.current) return;
    const v = d.dy / Math.max(1, performance.now() - d.t0);
    panel.current.style.transition = '';
    panel.current.style.transform = '';
    if (e.type === 'pointerup' && (d.dy > panel.current.offsetHeight * 0.3 || (v > 0.5 && d.dy > 24))) onClose();
  };

  return createPortal(
    <div className={`sheet-root${shown ? ' is-open' : ''}`}>
      <div className="scrim" onClick={onClose} />
      <div ref={panel} className={`sheet${wide ? ' sheet-wide' : ''}`} role="dialog" aria-modal="true" aria-label={label ?? (typeof title === 'string' ? title : undefined)}>
        <div className="sheet-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="grab" />
          <div className="sheet-title">{title}</div>
          <button className="icon-btn" onClick={onClose} aria-label="閉じる"><Icon name="x" /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/** キーボードの高さを --kb に入れ、iOS が画面をずらしたら戻す */
export function watchViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const f = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', `${Math.round(kb)}px`);
    if (window.scrollY !== 0 && !document.activeElement?.closest('.sheet-body')) window.scrollTo(0, 0);
  };
  vv.addEventListener('resize', f);
  vv.addEventListener('scroll', f);
  f();
}
