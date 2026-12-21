import { useEffect } from 'react';
import { tick } from '@/utils/haptics';
import { canGoBackInApp } from '@/components/stats/hub/hashRoute';
import { overlayOnTop } from '@/utils/overlayHistory';
import { reducedMotion, rubberBand, elasticBack } from '@/utils/motion';

/*
 * iOS-style edge swipe: a drag that starts within EDGE px of the left screen edge goes Back, the page following the
 * finger; past a third of the width (or a flick) the page leaves to the right and history goes back one page, else it
 * glides home. For the Home Screen app only: in a Safari tab the system's own Back swipe owns that strip (and would
 * fire as well), in standalone mode there is none. Never while a sheet or dialog is open (their own swipes), when there
 * is no earlier page of the app, or when the touch lands on a sideways scroller that can still scroll back (a carousel
 * scrolled along). Once it takes a drag the page's own touch handlers (the Season panes' swipe) no longer see it.
 * The page is <main>: the header and the dock stay put. The `translate` property, so the page's own entrance
 * (a transform) never conflicts with it.
 */
const EDGE = 20;
const FLICK = 0.5; // px per ms
const standalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;

const sideScrollsBack = (from: HTMLElement | null) => {
  for (let n = from; n && n !== document.body; n = n.parentElement) {
    if (n.scrollLeft > 0 && n.scrollWidth > n.clientWidth + 1) {
      const ox = getComputedStyle(n).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
  }
  return false;
};

export const useEdgeSwipeBack = () => {
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia('(pointer: coarse)').matches || !standalone()) return;
    let state: 'idle' | 'pending' | 'drag' | 'off' | 'leaving' = 'idle';
    let sx = 0;
    let sy = 0;
    let lx = 0;
    let lt = 0;
    let vx = 0;
    let width = 1;
    let main: HTMLElement | null = null;
    let still = false;
    const style = (d: number, ms: number, curve = 'cubic-bezier(0.32, 0.72, 0, 1)') => {
      if (!main) return;
      main.style.transition = ms ? `translate ${ms}ms ${curve}` : 'none';
      main.style.translate = d ? `${d}px 0` : '';
      main.style.boxShadow = d ? '-14px 0 28px rgb(0 0 0 / 0.45)' : '';
    };
    const clear = () => {
      if (!main) return;
      main.style.transition = '';
      main.style.translate = '';
      main.style.boxShadow = '';
      main.style.willChange = '';
      main = null;
      state = 'idle';
    };
    const onStart = (e: TouchEvent) => {
      if (state === 'leaving') return;
      state = 'off';
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (t.clientX > EDGE || !canGoBackInApp() || overlayOnTop()) return;
      if (document.querySelector('[role="dialog"][data-state="open"], [data-vaul-drawer], .ss-root[data-state="open"]')) return;
      if (sideScrollsBack(e.target as HTMLElement)) return;
      main = document.getElementById('main');
      if (!main) return;
      sx = lx = t.clientX;
      sy = t.clientY;
      lt = e.timeStamp;
      vx = 0;
      width = window.innerWidth || 1;
      still = reducedMotion();
      state = 'pending';
    };
    const onMove = (e: TouchEvent) => {
      if (state !== 'pending' && state !== 'drag') return;
      const t = e.touches[0];
      if (!t || !main) return;
      const dx = t.clientX - sx;
      const dy = t.clientY - sy;
      if (state === 'pending') {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (dx <= 0 || Math.abs(dy) > Math.abs(dx)) {
          state = 'off';
          main = null;
          return;
        }
        state = 'drag';
        main.style.willChange = 'translate';
      }
      // ours now: the page under the finger (a pane swipe, a scroller) does not get the rest of this touch
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      if (e.timeStamp > lt) vx = 0.7 * ((t.clientX - lx) / (e.timeStamp - lt)) + 0.3 * vx;
      lx = t.clientX;
      lt = e.timeStamp;
      // back past the start the page stretches with resistance (rubber band) rather than stopping
      if (!still) style(dx >= 0 ? dx : rubberBand(dx), 0);
    };
    const onEnd = (e: TouchEvent) => {
      if (state !== 'drag') {
        if (state !== 'leaving') state = 'idle';
        return;
      }
      e.stopPropagation();
      const dx = lx - sx;
      const commit = dx > width * 0.33 || (vx > FLICK && dx > 24) || (still && dx > 80);
      if (!commit) {
        const eb = elasticBack();
        const stretched = dx < 0;
        style(0, stretched ? eb.ms : 260, stretched ? eb.curve : undefined);
        window.setTimeout(clear, (stretched ? eb.ms : 260) + 20);
        state = 'leaving';
        return;
      }
      state = 'leaving';
      tick(); // the swipe went through (touchend: inside the gesture)
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener('rv:routed', finish);
        window.clearTimeout(guard);
        // the new page is in: <main> comes back to its place under it, with the page's own Back slide
        clear();
      };
      const go = () => {
        window.addEventListener('rv:routed', finish);
        window.history.back();
      };
      // Back leaves the way the finger was going: out to the right, then the page before slides in from the left
      const rest = Math.max(1, width - dx);
      const ms = still ? 0 : Math.round(Math.min(260, Math.max(160, (2 * rest) / Math.max(vx, 0.8))));
      style(width, ms, 'cubic-bezier(0.25, 0.46, 0.45, 0.94)');
      const guard = window.setTimeout(finish, ms + 900);
      window.setTimeout(go, ms);
    };
    const opts = { capture: true, passive: false } as const;
    window.addEventListener('touchstart', onStart, { capture: true, passive: true });
    window.addEventListener('touchmove', onMove, opts);
    window.addEventListener('touchend', onEnd, { capture: true });
    window.addEventListener('touchcancel', onEnd, { capture: true });
    return () => {
      window.removeEventListener('touchstart', onStart, true);
      window.removeEventListener('touchmove', onMove, opts);
      window.removeEventListener('touchend', onEnd, true);
      window.removeEventListener('touchcancel', onEnd, true);
      clear();
    };
  }, []);
};
