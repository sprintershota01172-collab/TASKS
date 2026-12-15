import { useEffect, useRef, type ReactNode } from 'react';

/**
 * 行の横スワイプ。右へ引くと onRight(完了など)、左へ引くと右側の操作ボタンが出る。
 * 最初の 10px で縦横を決め、縦ならスクロールに任せる。タップでも同じ操作ができるよう、
 * 操作は行の詳細シートにも必ず置く。
 */
export function SwipeRow({ children, onRight, rightLabel, actions, disabled }: {
  children: ReactNode; onRight?: () => void; rightLabel?: string; actions?: ReactNode; disabled?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const st = useRef<{ x0: number; y0: number; pid: number; lock: '' | 'x' | 'y'; base: number; dx: number; t0: number } | null>(null);
  const open = useRef(0);
  const ACT = 152;

  const setX = (x: number, anim: boolean) => {
    const el = inner.current;
    if (!el) return;
    el.style.transition = anim ? 'transform 220ms cubic-bezier(.22,1,.36,1)' : 'none';
    el.style.transform = x ? `translateX(${x}px)` : '';
    wrap.current?.style.setProperty('--sx', String(x));
    wrap.current?.classList.toggle('is-right', x > 0);
    wrap.current?.classList.toggle('is-left', x < 0);
  };
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (open.current && !wrap.current?.contains(e.target as Node)) { open.current = 0; setX(0, true); }
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const down = (e: React.PointerEvent) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('.no-swipe')) return;
    st.current = { x0: e.clientX, y0: e.clientY, pid: e.pointerId, lock: '', base: open.current, dx: 0, t0: performance.now() };
  };
  const move = (e: React.PointerEvent) => {
    const s = st.current;
    if (!s || s.pid !== e.pointerId) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.lock) {
      if (Math.hypot(dx, dy) < 10) return;
      s.lock = Math.abs(dx) > Math.abs(dy) * 1.3 ? 'x' : 'y';
      if (s.lock === 'x') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (s.lock !== 'x') return;
    let x = s.base + dx;
    if (!onRight && x > 0) x = x * 0.2;
    if (!actions && x < 0) x = x * 0.2;
    if (x < -ACT) x = -ACT + (x + ACT) * 0.3;
    s.dx = x;
    setX(x, false);
  };
  const up = (e: React.PointerEvent) => {
    const s = st.current;
    st.current = null;
    if (!s || s.pid !== e.pointerId || s.lock !== 'x') return;
    const w = wrap.current?.offsetWidth ?? 360;
    const v = (s.dx - s.base) / Math.max(1, performance.now() - s.t0);
    // スワイプ直後の click で詳細が開かないようにする
    const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 50);
    if (e.type !== 'pointercancel' && onRight && s.dx > Math.min(w * 0.35, 140)) { open.current = 0; setX(0, true); onRight(); return; }
    if (e.type !== 'pointercancel' && actions && (s.dx < -ACT / 2 || (v < -0.5 && s.dx < -24))) { open.current = -ACT; setX(-ACT, true); return; }
    open.current = 0; setX(0, true);
  };

  return (
    <div className="swipe" ref={wrap}>
      {onRight && <div className="swipe-r" aria-hidden="true">{rightLabel}</div>}
      {actions && <div className="swipe-acts" onClick={() => { open.current = 0; setX(0, true); }}>{actions}</div>}
      <div className="swipe-in" ref={inner} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>{children}</div>
    </div>
  );
}
