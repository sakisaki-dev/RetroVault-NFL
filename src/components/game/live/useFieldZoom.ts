import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { perFrame } from '@/utils/perFrame';

/**
 * Zoom and pan for the live field (owner: "the live game view and the field needs me to be able to zoom into it so that I
 * can see plays"). Pinch with two fingers, drag with one once zoomed, double-tap to zoom in on a spot or back out; on a
 * desktop a trackpad pinch (ctrl + wheel) does the same, and the buttons work everywhere. The field keeps its own layout
 * (everything on it is placed in %) and is scaled as one picture from its top-left corner. As it zooms, the frame grows
 * taller up to `maxH`, so on a phone the field's full height stays in view and the pan is mostly sideways. While zoomed,
 * a new spot of the ball re-centres the view on it unless the viewer moved the field in the last few seconds.
 */
export const MAX_ZOOM = 4;
const FOLLOW_AFTER_MS = 6000;

interface View { s: number; tx: number; ty: number }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const useFieldZoom = (follow: string | number | null) => {
  const frame = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [busy, setBusy] = useState(false); // a finger is down: no easing, so the field tracks it exactly
  const viewRef = useRef(view);
  viewRef.current = view;
  const lastUser = useRef(0);

  const size = () => {
    const f = frame.current, el = field.current;
    const W = f?.clientWidth ?? 0, H = el?.offsetHeight ?? 0;
    return { W, H, maxH: Math.max(H, Math.min(window.innerHeight * 0.62, 560)) };
  };
  /** the view held inside the field: no empty margin at any edge */
  const fit = useCallback((v: View): View => {
    const { W, H, maxH } = size();
    const s = clamp(v.s, 1, MAX_ZOOM);
    const fh = Math.min(H * s, maxH);
    return { s, tx: clamp(v.tx, W - W * s, 0), ty: clamp(v.ty, fh - H * s, 0) };
  }, []);
  /** zoom to s keeping the field point under (px, py) of the frame where it is */
  const zoomAt = useCallback((s: number, px: number, py: number, from = viewRef.current) => {
    const cx = (px - from.tx) / from.s, cy = (py - from.ty) / from.s;
    const ns = clamp(s, 1, MAX_ZOOM);
    setView(fit({ s: ns, tx: px - cx * ns, ty: py - cy * ns }));
  }, [fit]);

  /** the ball's spot on the unscaled field (the line of scrimmage), or the middle */
  const ballX = () => {
    const los = field.current?.querySelector<HTMLElement>('.lv-los');
    return los ? los.offsetLeft + los.offsetWidth / 2 : (field.current?.offsetWidth ?? 0) / 2;
  };
  const centreOnBall = useCallback((s?: number) => {
    const { W, H, maxH } = size();
    const ns = s ?? Math.max(viewRef.current.s, 2.5);
    const fh = Math.min(H * ns, maxH);
    setView(fit({ s: ns, tx: W / 2 - ballX() * ns, ty: fh / 2 - (H / 2) * ns }));
  }, [fit]);

  // follow the ball to each new spot while zoomed, unless the viewer is steering
  useEffect(() => {
    if (viewRef.current.s <= 1 || Date.now() - lastUser.current < FOLLOW_AFTER_MS) return;
    const t = window.setTimeout(() => centreOnBall(viewRef.current.s), 50);
    return () => window.clearTimeout(t);
  }, [follow, centreOnBall]);

  // keep the view inside the field when the window resizes
  useLayoutEffect(() => {
    const on = () => setView((v) => fit(v));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [fit]);

  // pointers: one drags (zoomed), two pinch; a quick second tap toggles the zoom
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    const pts = new Map<number, { x: number; y: number }>();
    let start: { v: View; d: number; mx: number; my: number; x: number; y: number } | null = null;
    let moved = false;
    let lastTap = { t: 0, x: 0, y: 0 };
    // the finger's view goes to React once a frame (perFrame); the ref has it at once, for the next pinch or pan to start from
    const show = perFrame((v: View) => setView(v));
    const track = (v: View) => {
      viewRef.current = v;
      show(v);
    };
    const local = (e: PointerEvent) => {
      const r = f.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const begin = () => {
      const p = [...pts.values()];
      const v = viewRef.current;
      if (p.length >= 2) {
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
        start = { v, d, mx: (p[0].x + p[1].x) / 2, my: (p[0].y + p[1].y) / 2, x: 0, y: 0 };
      } else if (p.length === 1) start = { v, d: 0, mx: 0, my: 0, x: p[0].x, y: p[0].y };
      else start = null;
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('.lv-zoomctl')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pts.set(e.pointerId, local(e));
      if (pts.size === 1) moved = false;
      // a mouse drags only when zoomed; touch always reports, so a pinch can start from rest
      if (e.pointerType !== 'mouse' || viewRef.current.s > 1) f.setPointerCapture?.(e.pointerId);
      begin();
      if (pts.size >= 2 || viewRef.current.s > 1) setBusy(true);
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId) || !start) return;
      pts.set(e.pointerId, local(e));
      const p = [...pts.values()];
      if (p.length >= 2 && start.d) {
        const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        const mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
        const s = clamp((start.v.s * d) / start.d, 1, MAX_ZOOM);
        const cx = (start.mx - start.v.tx) / start.v.s, cy = (start.my - start.v.ty) / start.v.s;
        track(fit({ s, tx: mx - cx * s, ty: my - cy * s }));
        moved = true;
        lastUser.current = Date.now();
        e.preventDefault();
      } else if (p.length === 1 && start.v.s > 1) {
        const dx = p[0].x - start.x, dy = p[0].y - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        track(fit({ ...start.v, tx: start.v.tx + dx, ty: start.v.ty + dy }));
        lastUser.current = Date.now();
        e.preventDefault();
      } else if (p.length === 1 && Math.abs(p[0].x - start.x) + Math.abs(p[0].y - start.y) > 8) moved = true;
    };
    const up = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      show.flush();
      const at = pts.get(e.pointerId)!;
      pts.delete(e.pointerId);
      begin();
      if (pts.size === 0) {
        setBusy(false);
        if (e.type === 'pointerup' && !moved) {
          const now = Date.now();
          if (now - lastTap.t < 320 && Math.hypot(at.x - lastTap.x, at.y - lastTap.y) < 30) {
            lastUser.current = now;
            if (viewRef.current.s > 1) setView({ s: 1, tx: 0, ty: 0 });
            else zoomAt(2.5, at.x, at.y);
            lastTap = { t: 0, x: 0, y: 0 };
          } else lastTap = { t: now, x: at.x, y: at.y };
        }
      }
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && viewRef.current.s <= 1) return; // a plain scroll on an unzoomed field scrolls the page
      e.preventDefault();
      const r = f.getBoundingClientRect();
      const v = viewRef.current;
      lastUser.current = Date.now();
      if (e.ctrlKey) zoomAt(v.s * Math.exp(-e.deltaY / 120), e.clientX - r.left, e.clientY - r.top, v);
      else setView(fit({ ...v, tx: v.tx - (e.deltaX || (e.shiftKey ? e.deltaY : 0)), ty: v.ty - (e.shiftKey ? 0 : e.deltaY) }));
    };
    f.addEventListener('pointerdown', down);
    f.addEventListener('pointermove', move, { passive: false });
    f.addEventListener('pointerup', up);
    f.addEventListener('pointercancel', up);
    f.addEventListener('wheel', wheel, { passive: false });
    return () => {
      show.cancel();
      f.removeEventListener('pointerdown', down);
      f.removeEventListener('pointermove', move);
      f.removeEventListener('pointerup', up);
      f.removeEventListener('pointercancel', up);
      f.removeEventListener('wheel', wheel);
    };
  }, [fit, zoomAt]);

  const { H, maxH } = size();
  const zoomed = view.s > 1.001;
  const frameStyle: CSSProperties = zoomed && H ? { height: Math.min(H * view.s, maxH) } : {};
  const fieldStyle: CSSProperties = zoomed ? { transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})` } : {};
  const step = (k: number) => {
    lastUser.current = Date.now();
    const { W } = size();
    const v = viewRef.current;
    const fh = frame.current?.clientHeight ?? 0;
    if (v.s * k <= 1.001) setView({ s: 1, tx: 0, ty: 0 });
    else zoomAt(v.s * k, W / 2, fh / 2, v);
  };
  return {
    frame, field, zoomed, busy, frameStyle, fieldStyle, scale: view.s,
    zoomIn: () => step(1.6),
    zoomOut: () => step(1 / 1.6),
    toBall: () => { lastUser.current = 0; centreOnBall(); },
    reset: () => setView({ s: 1, tx: 0, ty: 0 }),
  };
};
