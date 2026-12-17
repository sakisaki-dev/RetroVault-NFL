import { createElement, useCallback, useEffect, useRef, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode, type RefCallback } from 'react';
import CountUp from '@/components/brand/CountUp';
import '@/hooks/motion.css';
import '@/hooks/arrive.css';
import { motionOk } from '@/utils/motion';
import { heroGate } from '@/utils/hero';

/**
 * Scroll-in motion, once. The container is "wait" while its mo-* children are held back and "go" after it first
 * scrolls into view (one shared IntersectionObserver). Reduced motion and lite mode never hold anything back.
 */
/*
 * Once per session: a block, bar or list that has scrolled in is remembered by where it sits (the route, its tag and
 * classes, its place among its siblings up the tree), so coming back to a page, or a tab remounting it, shows it as it
 * was left instead of replaying every entrance.
 */
const seenKeys = new Set<string>();
type El = HTMLElement | SVGElement;
const keys = new WeakMap<El, string>();
const keyOf = (el: El, tag = ''): string => {
  let path = '';
  let n: El | null = el;
  for (let d = 0; n && d < 3; d++, n = n.parentElement) {
    const p: Element | null = n.parentElement;
    path += `${p ? Array.prototype.indexOf.call(p.children, n) : 0}/`;
  }
  // the first class only: later ones are state (an art class once the stadium loads, is-on, a tone) that differs from one visit to the next
  const cls = (el.getAttribute('class') ?? '').replace(/\bmo-auto\b/, '').trim().split(/\s+/)[0];
  return `${window.location.hash}|${tag}${el.tagName}|${cls}|${el.getAttribute('aria-labelledby') ?? ''}|${(el as HTMLElement).style.width}|${path}`;
};
/** True when this element already played this session. Otherwise it is remembered (once it is seen) under its key. */
const playedBefore = (el: El, tag = ''): boolean => {
  const k = keyOf(el, tag);
  if (seenKeys.has(k)) return true;
  keys.set(el, k);
  return false;
};

let io: IntersectionObserver | null = null;
const shared = () =>
  (io ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        // the root reaches 60% of a screen below the fold (25% left blank bands on a fast phone flick), so a block starts rising just before it scrolls in and the
        // page never shows a blank band where a section waits (owner: "remove that whitespace in the deep dive")
        const t = e.target as El;
        t.dataset.mo = 'go';
        const k = keys.get(t);
        if (k) seenKeys.add(k);
        io?.unobserve(t);
        // the block shows now; its bars wait until it is on screen
        if (t.querySelector(FILLS)) {
          t.dataset.bars = 'wait';
          onScreen().observe(t);
        }
      }),
    { threshold: 0, rootMargin: '0px 0px 60% 0px' },
  ));

/** Fills (a bar growing, a band wiping in, the bars inside a block) go only once they are on screen, 12% up from the
 *  bottom edge, so the fill is seen happening (owner: "I don't see the bars filling as I scroll, all I see is the numbers").
 *  Blocks themselves keep the early start above, so no blank band ever shows. */
let fillIo: IntersectionObserver | null = null;
const onScreen = () =>
  (fillIo ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const t = e.target as El;
        if (t.dataset.bars === 'wait') t.dataset.bars = 'go';
        else {
          t.dataset.mo = 'go';
          const k = keys.get(t);
          if (k) seenKeys.add(k);
        }
        fillIo?.unobserve(t);
      }),
    { threshold: 0, rootMargin: '0px 0px -12% 0px' },
  ));
const FILLS = '.mo-grow, .mo-grow-y';


/**
 * An arrival: a page's hero plays a choreographed sequence (src/hooks/arrive.css) the first time the page is opened in a
 * session. The element carries data-arr: "wait" (the held first frame, never blank), "go" (the sequence plays, once),
 * "seen" (opened before this session, or motion is off: nothing is held or played, the page is as it was left).
 * `ready` is false while the page's own art or data is still loading, so the sequence starts when it can be seen, and
 * after the vault loader lifts on a cold start. Reduced motion and lite mode never set the attribute.
 */
export const useArrive = <T extends HTMLElement>(ready = true): RefCallback<T> => {
  const el = useRef<T | null>(null);
  const isReady = useRef(ready);
  isReady.current = ready;
  const start = useCallback(() => {
    const n = el.current;
    if (!n || n.dataset.arr !== 'wait') return;
    const go = () => {
      if (!n.isConnected || n.dataset.arr !== 'wait') return;
      n.dataset.arr = 'go';
      const k = keys.get(n);
      if (k) seenKeys.add(k);
      // the sequence is over: the mark comes off so a part that remounts later (a tab bar, a stage) never replays it
      window.setTimeout(() => n.dataset.arr === 'go' && (n.dataset.arr = 'done'), 2200);
    };
    if (!(document.getElementById('rv-boot') && !(window as { __rvBootLifted?: boolean }).__rvBootLifted)) {
      // a hero flying into the page: its arrival starts ~40% into the flight
      const gate = heroGate();
      return void (gate ? gate.then(() => requestAnimationFrame(go)) : requestAnimationFrame(go));
    }
    window.addEventListener('rv:boot-lift', () => requestAnimationFrame(go), { once: true });
    window.setTimeout(go, 8000);
  }, []);
  useEffect(() => {
    if (ready) start();
  }, [ready, start]);
  return useCallback(
    (n: T | null) => {
      el.current = n;
      if (!n || !motionOk() || n.dataset.arr) return;
      if (playedBefore(n, 'arr|')) {
        n.dataset.arr = 'seen';
        return;
      }
      n.dataset.arr = 'wait';
      if (isReady.current) start();
    },
    [start],
  );
};

/** The hash of a page being shown again (see claimPage): its scroll reveals stay off, the page looks as it was left */
let revisitKey: string | null = null;

/** A callback ref: the element waits, then goes once when it is on screen. */
export const useReveal = <T extends HTMLElement>(skipFold = false): RefCallback<T> =>
  useCallback((el: T | null) => {
    if (!el || !motionOk()) return;
    if (revisitKey !== null && revisitKey === window.location.hash) return;
    // skipFold: a block already on screen when it mounts stays as it is (no blank flash); the rest wait for the scroll
    if (skipFold && el.getBoundingClientRect().top < window.innerHeight - 24) return;
    if (playedBefore(el)) {
      el.dataset.mo = 'seen'; // as it was left; also keeps the page's open cascade off its blocks
      return;
    }
    el.dataset.mo = 'wait';
    shared().observe(el);
  }, [skipFold]);

/**
 * A module-level callback ref (stable, so it works inside .map() without a hook): the element itself waits and goes once.
 * Put it, with `data-grow` from growProps(), on a bar and its `mo-grow` fill scales in the first time it scrolls into
 * view; on a chart wrapper, its `mo-draw` / `mo-pop` / `mo-radar` children draw in; on a list, `listIn` below.
 */
export const revealRef = (el: El | null) => {
  if (!el || !motionOk()) return;
  const g = el.dataset.grow ?? el.dataset.wipe;
  if (g !== undefined) {
    el.style.setProperty('--i', g || '0');
    el.style.setProperty('--mo-gap', '70ms');
  }
  if (el.dataset.mo) return;
  if (playedBefore(el)) {
    el.dataset.mo = 'seen';
    return;
  }
  el.dataset.mo = 'wait';
  (g !== undefined ? onScreen() : shared()).observe(el);
};
/** Props for a bar that fills itself in: `<i {...growProps(i)} style={{ width }} />` (i = its place in the group, 40 ms apart). */
export const growProps = (i = 0) => ({ ref: revealRef, 'data-grow': String(i) }) as const;

/** Props for a band of segments or text that wipes in left to right (a stacked bar, a stints strip): `<div {...wipeProps()}>`. */
export const wipeProps = (i = 0) => ({ ref: revealRef, 'data-wipe': String(i) }) as const;

/**
 * A list or grid: its first ten items rise in, 35 ms apart, the first time the list scrolls into view (once per
 * session). Later items, filters and "show more" are untouched. Callback ref for the container.
 */
export const listIn = (el: HTMLElement | null) => {
  if (!el || !motionOk() || el.dataset.mo) return;
  let c = el.firstElementChild as HTMLElement | null;
  if (!c) return;
  if (playedBefore(el, 'list|')) {
    el.dataset.mo = 'seen';
    return;
  }
  for (let i = 0; c && i < 10; i++, c = c.nextElementSibling as HTMLElement | null) {
    c.classList.add('mo-rise');
    c.style.setProperty('--i', String(i));
  }
  el.style.setProperty('--mo-gap', '60ms');
  el.dataset.mo = 'wait';
  shared().observe(el);
};

type RevealProps<T extends ElementType> = { as?: T; className?: string; style?: CSSProperties; children?: ReactNode } & Omit<HTMLAttributes<HTMLElement>, 'className' | 'style' | 'children'>;

/** A wrapper element (div by default) that reveals its mo-* children when scrolled into view. */
export const Reveal = <T extends ElementType = 'div'>({ as, ...rest }: RevealProps<T>) => {
  const ref = useReveal<HTMLElement>();
  return createElement((as ?? 'div') as ElementType, { ref, ...rest });
};

/**
 * Reveal a page's sections without editing each one: every direct child of a `<section aria-labelledby>` (or of any `data-mo-stack` element) under the
 * ref'd element (heading block, chip bar, panel, grid) waits and rises in, once, as it scrolls into view, staggered
 * by its place (capped). Sections already inside a Reveal keep that Reveal's motion; later children (a tab's panel,
 * a lazy chunk) are picked up as they mount. Motion off (reduced motion, lite mode) leaves everything as is.
 */
/** Fine units first (a section's heading, chips, panels), then a page container's other blocks (hero, tab bar). */
const FINE = 'section[aria-labelledby] > *, [data-mo-stack] > *';
const COARSE = '.container > *';
/** Page-open cascade: the first window after a page mounts, blocks on screen play in order, top to bottom. */
const OPEN_MS = 900;
/** Only the first screenful is staged: the header or hero first, then the blocks beneath it ~50 ms apart (motion.css [data-open]) */
const OPEN_CAP = 6;

/** Pages (the exact hash) that already played their open cascade this session: coming back to one shows it whole, as it was left */
const shownPages = new Set<string>();
const pageKey = () => window.location.hash;
/** The page claimed but not yet left: every root that mounts for it during one opening (the old page's roots hear the
 *  route change too, and a lazy page mounts its root after the shell's) sees it as new; it counts as shown once another page is claimed */
let openingKey: string | null = null;
const claimPage = () => {
  const k = pageKey();
  if (openingKey && openingKey !== k) shownPages.add(openingKey);
  const seen = shownPages.has(k);
  openingKey = seen ? null : k;
  revisitKey = seen ? k : null;
  return seen;
};

export const useAutoReveal = <T extends HTMLElement>(): RefCallback<T> =>
  useCallback((root: T | null) => {
    if (!root || !motionOk()) return;
    let revisit = claimPage() && !document.getElementById('rv-boot');
    let opened = revisit ? -Infinity : performance.now();
    // a route inside the tab (a club, a school, a game, a player) opens like a page too: what it mounts cascades in
    const reopen = () => {
      if (root.isConnected) {
        revisit = claimPage();
        opened = revisit ? -Infinity : performance.now();
      }
      else ['rv:page', 'popstate'].forEach((t) => window.removeEventListener(t, reopen));
    };
    ['rv:page', 'popstate'].forEach((t) => window.addEventListener(t, reopen));
    let rank = 0;
    const held: HTMLElement[] = [];
    const booting = () => !!document.getElementById('rv-boot') && !(window as { __rvBootLifted?: boolean }).__rvBootLifted;
    // a hero is flying into this page (utils/hero.ts): its blocks wait for ~40% of the flight, then cascade in
    let heroHeld = false;
    const gate = booting() ? null : heroGate();
    if (gate) {
      heroHeld = true;
      void gate.then(() => {
        heroHeld = false;
        opened = performance.now();
        held.splice(0).forEach((el) => (el.dataset.mo = 'go'));
      });
    }
    if (booting()) {
      const lift = () => {
        window.removeEventListener('rv:boot-lift', lift);
        opened = performance.now();
        held.splice(0).forEach((el) => (el.dataset.mo = 'go'));
      };
      window.addEventListener('rv:boot-lift', lift);
      setTimeout(lift, 8000); // the loader never lifted (an error path): never leave the page hidden
    }
    // an element that already carries its own entrance (.rv-view-in, a pane or a tab) is never given the cascade as well: two animations on one
    // element made it play the entrance, then drop to ~35% and fade in a second time (owner: Season "loads twice")
    const skip = (el: HTMLElement) => !!el.dataset.mo || el.classList.contains('rv-view-in') || !!el.closest('[data-mo], [data-no-mo]');
    const scan = (scopes: Element[] = [root]) => {
      // owner: "everything just goes into the page" (the Game page has its own entrance). While the page is opening,
      // what is on screen cascades in top to bottom, as the Game page's header does; later blocks (below the fold,
      // a lazy chunk, a fetched file) wait and rise as they scroll in
      const opening = booting() || heroHeld || performance.now() - opened < OPEN_MS;
      const fold = window.innerHeight - 24;
      // perf: only the scopes that changed are searched (the scope itself counts when it matches)
      const within = (sel: string) => scopes.flatMap((sc) => [...(sc !== root && sc.matches(sel) ? [sc as HTMLElement] : []), ...sc.querySelectorAll<HTMLElement>(sel)]);
      // perf: every read first, every write after, so a page opening lays out once here (marking a block before reading
      // the next one's box forced a style and layout pass per block, which held the new tab's first frame on phones)
      const picks = new Set<HTMLElement>();
      const holds = new Set<HTMLElement>(); // ancestors of a pick (a coarse block holding one is not picked again)
      const underPick = (el: HTMLElement) => {
        for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (picks.has(p)) return true;
        return false;
      };
      const pick = (el: HTMLElement) => {
        picks.add(el);
        for (let p = el.parentElement; p && p !== root; p = p.parentElement) holds.add(p);
      };
      within(FINE).forEach((el) => !skip(el) && !underPick(el) && pick(el));
      within(COARSE).forEach((el) => {
        if (picks.has(el) || skip(el) || underPick(el) || holds.has(el) || el.querySelector('[data-mo]') || !el.getClientRects().length) return;
        pick(el);
      });
      const picked = [...picks];
      const tops = new Map(picked.map((el) => [el, el.getBoundingClientRect().top]));
      picked.sort((a, b) => tops.get(a)! - tops.get(b)!);
      for (const el of picked) {
        el.classList.add('mo-auto');
        if (tops.get(el)! < fold) {
          // coming back to a page this session: its blocks are shown as they were left (the cascade played once)
          const before = playedBefore(el);
          if (!before) seenKeys.add(keys.get(el)!);
          if (!opening || before) {
            el.dataset.mo = 'seen'; // a block that lands on screen after the page opened: shown as is, no pop
            el.classList.remove('mo-auto');
            continue;
          }
          el.style.setProperty('--i', String(Math.min(rank++, OPEN_CAP)));
          el.dataset.open = '';
          // first open: the vault loader (index.html) still covers the page; the cascade plays as it dissolves
          if (booting() || heroHeld) {
            el.dataset.mo = 'wait';
            held.push(el);
          } else el.dataset.mo = 'go';
          continue;
        }
        if (revisit || playedBefore(el)) {
          // a page shown again (Back from a game restores the scroll), or a block scrolled in earlier this session: as it was left
          el.dataset.mo = 'seen';
          el.classList.remove('mo-auto');
          continue;
        }
        el.style.setProperty('--i', String(Math.min(Array.prototype.indexOf.call(el.parentElement?.children ?? [], el), 4)));
        el.dataset.mo = 'wait';
        shared().observe(el);
      }
    };
    scan();
    let frame = 0;
    let pending: Element[] = [];
    const mo = new MutationObserver((list) => {
      if (!root.isConnected) return mo.disconnect();
      // a node added inside a block that already played (data-mo) can hold nothing new to reveal: skipped outright, so
      // a busy list (the binder, a live score) never makes the page re-search itself
      list.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && !(n as Element).closest('[data-mo]') && pending.push(n as Element)));
      if (frame || !pending.length) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const scopes = pending.filter((el) => el.isConnected);
        pending = [];
        if (scopes.length) scan(scopes);
      });
    });
    mo.observe(root, { childList: true, subtree: true });
  }, []);

/** `--i` for a stagger. */
export const stag = (i: number, gap?: number): CSSProperties => ({ ['--i' as string]: i, ...(gap ? { ['--mo-gap' as string]: `${gap}ms` } : {}) });

/** A figure that counts up the first time it is on screen: CountUp (components/brand/CountUp.tsx), kept under this name. */
export const ViewCount = CountUp;
