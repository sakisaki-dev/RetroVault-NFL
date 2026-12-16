import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { openQuickSearch } from '@/utils/quickSearchEvent';
import { primeKeyboard } from '@/utils/primeKeyboard';
import { MOBILE_MOTION, dur, ease } from '@/utils/motion';

/*
 * Pull down to search (phones and touch screens), like Spotlight on iOS. The page is never held: with it at the very
 * top, a downward drag bounces it as usual, and the search pill sits in the gap that opens above the header, growing
 * with it. Released with the gap past THRESHOLD, the ⌘K player search opens with the keyboard up.
 * (Owner, 2026-12-14: "Don't lock the page, when i drag down keep the whitespace at the top but put in the drag to
 * search pill in there instead". The old pull cancelled the bounce, but iOS only lets a drag be cancelled when that
 * is known before it starts, so the page bounced anyway and the pill ran on its own, out of sight under the header.)
 *
 * Every listener is passive. Never starts: inside a dialog or sheet (or while one is open), on inputs, on anything
 * that takes its own drags (charts, maps, the card browser, cards, [data-no-pull], touch-action: none), on a
 * sideways drag, or when the page isn't at the top. A browser with no bounce (Android) moves the pill by the
 * finger's (resisted) distance instead.
 */
const THRESHOLD = 64; // px of gap above the header
const PILL_H = 40;
const FLICK = 1.1; // px per ms, with some gap already open
const HINT_KEY = 'retroVault:pullSearchUsed';
const EXCLUDE =
  'input, textarea, select, [contenteditable="true"], [role="dialog"], [data-swipe-root="down"], [data-no-pull], svg[role="group"], canvas, .fut, .cbw, .gp-sheet, .bnav, [style*="touch-action: none"], [style*="touch-action:none"]';

const used = () => {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return true;
  }
};
const markUsed = () => {
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    /* storage blocked */
  }
};

/** Something modal is up (Radix locks the body and marks open dialogs / sheets) */
const modalOpen = () => !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') || document.body.hasAttribute('data-scroll-locked');

const PullToSearch = () => {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const [hint, setHint] = useState(false);

  // One-time hint (owner, UX audit 1.6): on phones, once ever, a single line at the top where the pull pill appears,
  // never over the page's content; seen once counts as taught
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia('(max-width: 640px)');
    } catch {
      return;
    }
    if (!mq.matches || used()) return;
    const show = window.setTimeout(() => {
      if (window.scrollY > 0 || modalOpen()) return;
      setHint(true);
      markUsed();
    }, 1800);
    const hide = window.setTimeout(() => setHint(false), 7800);
    const off = () => setHint(false);
    window.addEventListener('scroll', off, { passive: true, once: true });
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(hide);
      window.removeEventListener('scroll', off);
    };
  }, []);

  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(MOBILE_MOTION);
    } catch {
      return;
    }
    const pill = pillRef.current;
    if (!pill) return;
    let state: 'idle' | 'pending' | 'pull' | 'release' = 'idle';
    let x0 = 0;
    let y0 = 0;
    let fingerY = 0;
    let lastY = 0;
    let lastT = 0;
    let vel = 0;
    let native = false; // the page itself bounced (iOS): the gap is -scrollY
    let gap = 0;
    let ready = false;
    let opened = false;
    let raf = 0;

    const measure = () => {
      const bounce = Math.max(0, -window.scrollY);
      if (bounce > 0) native = true;
      if (native) return bounce;
      // No bounce here: the finger's distance, resisted, stands in for it
      return state === 'pull' ? Math.max(0, fingerY - y0) * 0.45 : 0;
    };
    // Transform and opacity only: centred in the gap under the status bar
    const paint = (g: number) => {
      gap = g;
      const p = Math.min(1, g / THRESHOLD);
      pill.style.translate = `-50% ${((g - PILL_H) / 2).toFixed(1)}px`;
      pill.style.scale = (0.82 + 0.18 * p).toFixed(3);
      pill.style.opacity = opened ? '0' : String(Math.max(0, Math.min(1, (g - 14) / 30)));
      const r = g >= THRESHOLD;
      if (r !== ready) {
        ready = r;
        pill.dataset.ready = r ? 'true' : 'false';
      }
    };
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      state = 'idle';
      opened = false;
      native = false;
      pill.style.transition = '';
      pill.style.willChange = '';
      paint(0);
    };
    // One frame loop from the first pull until the bounce has settled after the release
    const loop = () => {
      raf = 0;
      if (state === 'idle') return;
      const g = state === 'release' && !native ? 0 : measure();
      paint(g);
      if (state === 'release' && g <= 0.5) return stop();
      raf = requestAnimationFrame(loop);
    };

    const onStart = (e: TouchEvent) => {
      if (state === 'release') stop();
      state = 'idle';
      if (!mq.matches || e.touches.length !== 1 || window.scrollY > 0 || modalOpen()) return;
      const target = e.target as Element | null;
      if (!target || target.closest(EXCLUDE)) return;
      const t = e.touches[0];
      x0 = t.clientX;
      y0 = fingerY = lastY = t.clientY;
      lastT = e.timeStamp;
      vel = 0;
      native = false;
      opened = false;
      state = 'pending';
    };
    const onMove = (e: TouchEvent) => {
      if (state !== 'pending' && state !== 'pull') return;
      const t = e.touches[0];
      if (!t || e.touches.length !== 1) {
        state = 'release';
        if (!raf) raf = requestAnimationFrame(loop);
        return;
      }
      fingerY = t.clientY;
      if (state === 'pending') {
        const dx = t.clientX - x0;
        const dy = t.clientY - y0;
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        // Down and mostly vertical, from the top; anything else is ordinary scrolling
        if (dy <= 0 || Math.abs(dx) > dy * 0.8 || window.scrollY > 0) {
          state = 'idle';
          return;
        }
        state = 'pull';
        setHint(false);
        pill.style.willChange = 'translate, scale, opacity';
        if (!raf) raf = requestAnimationFrame(loop);
      }
      if (e.timeStamp > lastT) vel = 0.7 * ((t.clientY - lastY) / (e.timeStamp - lastT)) + 0.3 * vel;
      lastY = t.clientY;
      lastT = e.timeStamp;
    };
    const onEnd = () => {
      if (state !== 'pull') {
        if (state === 'pending') state = 'idle';
        return;
      }
      const g = measure();
      const go = g >= THRESHOLD - 0.5 || (vel > FLICK && g > 24);
      state = 'release';
      if (go) {
        // Synchronously inside the touch, so iOS lets the search field take the keyboard
        primeKeyboard();
        markUsed();
        setHint(false);
        openQuickSearch();
        opened = true;
        pill.style.transition = `opacity ${dur.base}ms ${ease.out}`;
      }
      paint(g);
      if (!raf) raf = requestAnimationFrame(loop);
    };

    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchmove', onMove, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    document.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener('touchstart', onStart);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return (
    <>
      <div ref={pillRef} className="pts-pill" aria-hidden="true" data-ready="false">
        <Search className="h-4 w-4" aria-hidden="true" />
        <span className="pts-pill__idle">Pull to search players</span>
        <span className="pts-pill__ready">Release to search</span>
      </div>
      {hint && (
        <button
          type="button"
          className="pts-hint"
          onClick={() => {
            setHint(false);
            markUsed();
            openQuickSearch();
          }}
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          Pull down to search
        </button>
      )}
    </>
  );
};

export default PullToSearch;
