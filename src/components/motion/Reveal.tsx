import { createElement, useCallback, useEffect, useState, type CSSProperties, type ElementType, type HTMLAttributes, type ReactNode, type RefCallback } from 'react';
import CountUp from '@/components/brand/CountUp';
import { isLite } from '@/hooks/usePerfMode';
import '@/hooks/motion.css';
import { reducedMotion } from '@/utils/motion';

/**
 * Scroll-in motion, once. The container is "wait" while its mo-* children are held back and "go" after it first
 * scrolls into view (one shared IntersectionObserver). Reduced motion and lite mode never hold anything back.
 */
const motionOk = () => {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return false;
  try {
    if (reducedMotion()) return false;
  } catch {
    /* no matchMedia */
  }
  return !isLite();
};

let io: IntersectionObserver | null = null;
const shared = () =>
  (io ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        // the root reaches 60% of a screen below the fold (25% left blank bands on a fast phone flick), so a block starts rising just before it scrolls in and the
        // page never shows a blank band where a section waits (owner: "remove that whitespace in the deep dive")
        const t = e.target as HTMLElement;
        t.dataset.mo = 'go';
        io?.unobserve(t);
      }),
    { threshold: 0, rootMargin: '0px 0px 60% 0px' },
  ));

/** The hash of a page being shown again (see claimPage): its scroll reveals stay off, the page looks as it was left */
let revisitKey: string | null = null;

/** A callback ref: the element waits, then goes once when it is on screen. */
export const useReveal = <T extends HTMLElement>(skipFold = false): RefCallback<T> =>
  useCallback((el: T | null) => {
    if (!el || !motionOk()) return;
    if (revisitKey !== null && revisitKey === window.location.hash) return;
    // skipFold: a block already on screen when it mounts stays as it is (no blank flash); the rest wait for the scroll
    if (skipFold && el.getBoundingClientRect().top < window.innerHeight - 24) return;
    el.dataset.mo = 'wait';
    shared().observe(el);
  }, [skipFold]);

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
const OPEN_CAP = 9;

/** Pages (the exact hash) that already played their open cascade this session: coming back to one shows it whole, as it was left */
const shownPages = new Set<string>();
const pageKey = () => window.location.hash;
const claimPage = () => {
  const k = pageKey();
  const seen = shownPages.has(k);
  shownPages.add(k);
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
      const opening = booting() || performance.now() - opened < OPEN_MS;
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
          if (!opening) {
            el.dataset.mo = 'seen'; // a block that lands on screen after the page opened: shown as is, no pop
            el.classList.remove('mo-auto');
            continue;
          }
          el.style.setProperty('--i', String(Math.min(rank++, OPEN_CAP)));
          // first open: the vault loader (index.html) still covers the page; the cascade plays as it dissolves
          if (booting()) {
            el.dataset.mo = 'wait';
            held.push(el);
          } else el.dataset.mo = 'go';
          continue;
        }
        if (revisit) {
          // a page shown again (Back from a game restores the scroll): its blocks are there as they were left, nothing waits to rise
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

/**
 * A figure that counts up from 0 the first time it is on screen. The final text holds the width (no layout shift) and
 * is what a screen reader and a reduced-motion viewer get.
 */
export const ViewCount = ({ value, decimals = 0, prefix = '', suffix = '', duration = 700, className }: { value: number; decimals?: number; prefix?: string; suffix?: string; duration?: number; className?: string }) => {
  const [ready] = useState(motionOk);
  const [seen, setSeen] = useState(false);
  const [el, setEl] = useState<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!el || !ready) return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setSeen(true), o.disconnect()), { threshold: 0.2 });
    o.observe(el);
    return () => o.disconnect();
  }, [el, ready]);
  const final = `${prefix}${value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
  if (!ready) return <span className={className}>{final}</span>;
  return (
    <span ref={setEl} className={`mo-count ${className ?? ''}`} data-live={seen ? '1' : '0'} aria-label={final}>
      <span className="mo-count__size" aria-hidden={seen}>{final}</span>
      {seen && (
        <span className="mo-count__live" aria-hidden>
          {prefix}<CountUp value={value} decimals={decimals} duration={duration} />{suffix}
        </span>
      )}
    </span>
  );
};
