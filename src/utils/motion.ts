import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isLite, isReducedMotion } from '@/hooks/usePerfMode';

/*
 * Shared motion system. The CSS custom properties in src/index.css (--dur-*, --ease-*, --stagger, --rise) are the
 * source of truth for stylesheets; this file mirrors them for JS-driven motion (Web Animations, swipe springs) and
 * owns the global press feedback.
 *
 *                    desktop  phone / touch (calmer: ~1.5x longer, no overshoot)
 *   dur.fast           120 ms   180 ms   presses, small fades, exits of small things
 *   dur.base           200 ms   300 ms   popovers, colour/indicator changes, dialog exits
 *   dur.slow           280 ms   360 ms   view changes (tab / sub-tab), list items, dialog entrances on desktop
 *   dur.xslow          360 ms   420 ms   sheets and phone dialogs sliding up
 *
 * "Phone / touch" is MOBILE_MOTION (a coarse pointer or a viewport up to 640 px), the same media query that
 * redefines the CSS tokens in src/index.css. The values are read live, so rotating a tablet or resizing a window
 * switches between the two sets.
 *
 * Only prefers-reduced-motion collapses everything to short fades: no slides, no staggers, no press scaling
 * (src/index.css redefines the tokens; `reducedMotion()` tells JS). Performance mode (data-perf="lite") drops costly
 * paint effects (blur, filters, shimmer, tilt) but keeps transform / opacity motion, which is cheap on any phone.
 */
export const MOBILE_MOTION = '(pointer: coarse), (max-width: 640px)';

let mobileMq: MediaQueryList | null = null;
/** True on phones and touch screens (the calmer motion set) */
export const isMobileMotion = (): boolean => {
  try {
    mobileMq ??= window.matchMedia(MOBILE_MOTION);
    return mobileMq.matches;
  } catch {
    return false;
  }
};

const DUR_DESKTOP = { fast: 120, base: 200, slow: 280, xslow: 360 };
const DUR_MOBILE = { fast: 180, base: 300, slow: 360, xslow: 420 };
const pickDur = (k: keyof typeof DUR_DESKTOP) => (isMobileMotion() ? DUR_MOBILE : DUR_DESKTOP)[k];
export const dur = {
  get fast() {
    return pickDur('fast');
  },
  get base() {
    return pickDur('base');
  },
  get slow() {
    return pickDur('slow');
  },
  get xslow() {
    return pickDur('xslow');
  },
};

/** A smooth deceleration with no overshoot (phones' standard curve; their "spring" is the softer iOS sheet curve) */
const GLIDE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const ease = {
  /** Standard deceleration: most entrances and state changes */
  get out() {
    return isMobileMotion() ? GLIDE : 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  },
  /** Emphasised: sheets, dialogs, the active-tab indicator. A hint of overshoot on desktop, none on phones. */
  get spring() {
    return isMobileMotion() ? 'cubic-bezier(0.32, 0.72, 0, 1)' : 'cubic-bezier(0.32, 1.25, 0.5, 1)';
  },
  /** Exits: accelerate away (on phones a gentler ease-in-out glide) */
  get exit() {
    return isMobileMotion() ? 'cubic-bezier(0.4, 0, 0.6, 1)' : 'cubic-bezier(0.4, 0, 1, 1)';
  },
};

/**
 * Rubber band: a drag past an edge (a sheet pulled the wrong way, the first or last pane) follows the finger with
 * growing resistance, approaching `dim` px but never reaching it. Keeps the sign of `d`.
 */
export const RUBBER_DIM = 120;
export const rubberBand = (d: number, dim = RUBBER_DIM): number => (1 - 1 / ((Math.abs(d) * 0.55) / dim + 1)) * dim * Math.sign(d);
/** The release from a stretch: springs back with a little overshoot (reduced motion: a plain ease, no overshoot) */
export const elasticBack = (): { ms: number; curve: string } =>
  reducedMotion() ? { ms: 280, curve: 'ease' } : { ms: 560, curve: 'cubic-bezier(0.34, 1.3, 0.5, 1)' };

/** Per-item delay for staggered lists, and how many items get one (the rest arrive with the last) */
export const STAGGER_MS = 35;
export const STAGGER_CAP = 12;
/** Phones stagger only the first few items; the rest simply appear (index.css) */
export const STAGGER_CAP_MOBILE = 6;

/** True when motion should be reduced: the OS setting or the site's own switch (hooks/usePerfMode.ts, the one source) */
export const reducedMotion = (): boolean => isReducedMotion();

/** True when in-page motion (scroll reveals, count-ups, bar fills) may run: an observer exists, no reduced motion, not lite mode */
export const motionOk = (): boolean => {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return false;
  try {
    if (reducedMotion()) return false;
  } catch {
    /* no matchMedia */
  }
  return !isLite();
};

/**
 * Staggered first appearance for a list or grid: put the returned class on the container. Its first items fade up
 * one after another when it mounts; once that is over the class settles, so items added later (a filter, "Show
 * more") just fade in, with no slide and no delay. Changing the class never restarts finished animations (the
 * animation name stays the same; only its delay, duration and the rise distance change).
 */
export const useStagger = (ready = true): string => {
  const [settled, setSettled] = useState(false);
  // `ready`: the list has actually mounted (data loaded); the first-appearance window starts then
  useEffect(() => {
    if (!ready) return;
    const cap = isMobileMotion() ? STAGGER_CAP_MOBILE : STAGGER_CAP;
    const t = window.setTimeout(() => setSettled(true), cap * (isMobileMotion() ? 45 : STAGGER_MS) + dur.slow + 60);
    return () => window.clearTimeout(t);
  }, [ready]);
  return settled ? 'rv-stagger is-settled' : 'rv-stagger';
};

/*
 * Press feedback. CSS (`[data-pressed]` in index.css) gives an instant scale 0.97 + brightness on touch-down; on
 * release the element eases back with a Web Animation, so the press never fights an element's own transition-property
 * (transition-colors and friends stay as they are). Anything clickable counts: buttons, links, role=button/tab/option,
 * summaries and labels that wrap an input. Skipped: disabled controls, big surfaces (over 45% of the viewport, e.g. a
 * full-screen card), drag handles and [data-no-press]. A finger that starts scrolling drops the press instantly.
 */
const PRESSABLE_BASE = 'button, a[href], [role="button"], [role="tab"], [role="option"], [role="menuitem"], summary, .rv-press';
const hasSupported = () => {
  try {
    return CSS.supports('selector(label:has(> input))');
  } catch {
    return false;
  }
};
const SKIP = '[data-no-press], [data-swipe-handle], input, textarea, select, [contenteditable="true"]';

let installed = false;
export const installPressFeedback = () => {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const PRESSABLE = hasSupported() ? `${PRESSABLE_BASE}, label:has(> input)` : PRESSABLE_BASE;
  let el: HTMLElement | null = null;
  let x = 0;
  let y = 0;
  let touch = false;

  const release = (animate: boolean) => {
    const n = el;
    el = null;
    if (!n) return;
    delete n.dataset.pressed;
    if (!animate || reducedMotion() || typeof n.animate !== 'function') return;
    // From the pressed look back to rest (the base style), smoothly
    // UX audit 3.5: no filter on touch (the press look has none there, so the release animated a property that never changed)
    const filter = touch || n.classList.contains('fut__card') ? [] : [{ filter: 'brightness(1.12)' }, { filter: 'none' }];
    n.animate(
      filter.length
        ? [
            { scale: '0.97', ...filter[0] },
            { scale: '1', ...filter[1] },
          ]
        : [{ scale: '0.97' }, { scale: '1' }],
      // Phones: a slightly longer, gentler settle (still well under the dialog / view timings)
      { duration: isMobileMotion() ? 260 : dur.base + 40, easing: ease.out },
    );
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest(SKIP)) return;
    const n = t.closest<HTMLElement>(PRESSABLE);
    if (!n || n.matches(':disabled, [aria-disabled="true"]')) return;
    const r = n.getBoundingClientRect();
    if (r.width * r.height > window.innerWidth * window.innerHeight * 0.45) return;
    // UX audit 3.5: inside the styled areas a mouse press is the CSS :active (interact.css); JS handles touch and pen
    if (e.pointerType === 'mouse' && n.closest('.rv-stats, .rv-ix')) return;
    release(false);
    touch = e.pointerType !== 'mouse';
    el = n;
    x = e.clientX;
    y = e.clientY;
    n.dataset.pressed = '';
  };
  // A finger that starts scrolling drops the press at once, as iOS does: easing it back would animate (and repaint)
  // under the scroll's first frames
  const onMove = (e: PointerEvent) => {
    if (el && Math.hypot(e.clientX - x, e.clientY - y) > 10) release(false);
  };

  window.addEventListener('pointerdown', onDown, { passive: true, capture: true });
  window.addEventListener('pointermove', onMove, { passive: true, capture: true });
  window.addEventListener('pointerup', () => release(true), { passive: true, capture: true });
  // The browser cancels the pointer when it takes the gesture over for scrolling
  window.addEventListener('pointercancel', () => release(false), { passive: true, capture: true });
  window.addEventListener('blur', () => release(false));
  // iOS only applies :active (and fires pointer events promptly) when a touch listener exists
  document.addEventListener('touchstart', () => undefined, { passive: true });
};

/**
 * A short cross-fade when a list or table's contents change (a sort, a filter, another stat): put the returned ref on the
 * container and pass what decides its contents as `key`. The first render and reduced motion / lite mode do nothing; it
 * only animates opacity (120 ms down to 0.55, then back), so rows never move.
 */
export const useSwapFade = <T extends HTMLElement>(key: unknown) => {
  const ref = useRef<T | null>(null);
  const prev = useRef(key);
  useLayoutEffect(() => {
    if (Object.is(prev.current, key)) return;
    prev.current = key;
    const el = ref.current;
    if (!el || !motionOk() || typeof el.animate !== 'function') return;
    el.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: dur.base + 60, easing: ease.out });
  }, [key]);
  return ref;
};
