import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';

/**
 * A global host that nothing on screen needs at first paint (the quick search dialog, the player quick look, the pack
 * toasts, the legend exchange): its code stays out of the entry bundle and loads once the page has settled (`whenSettled`), or at once when something wakes it. `wake` lists window events that load it immediately; the
 * event that woke it is fired again once it is mounted, so its own listener answers it ("open the search" from the
 * header before the chunk had arrived still opens it). `wakeKey` does the same for a shortcut: return the event name to
 * replay for a key press, or null.
 */
const SETTLE_MS = 9000;
const INTERACTIONS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

/**
 * Runs `fn` once the page has settled: at the first interaction, or `SETTLE_MS` after the page started, whichever comes
 * first (`onInteraction` false: the timer only, so a tap never starts the work), and then only in an idle slot (requestIdleCallback, 4 s at most). In a phone's first seconds the line and the
 * main thread belong to the tab's own data and render; nothing deferred here may compete with them. Returns a cancel.
 */
// perf: the page's last scroll or wheel tick. A deferred load lands a stylesheet (every chunk's CSS), and a new
// stylesheet restyles the whole document (~90 ms on a big page, three times over for the tab chunks): the first
// wheel tick of a visit used to start exactly that, mid-scroll. So deferred work waits for the scroll to rest.
let lastScroll = 0;
let watching = false;
const watchScroll = () => {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const mark = () => {
    lastScroll = performance.now();
  };
  window.addEventListener('wheel', mark, { capture: true, passive: true });
  window.addEventListener('scroll', mark, { capture: true, passive: true });
  window.addEventListener('touchmove', mark, { capture: true, passive: true });
};
const REST_MS = 350;
const REST_MAX_MS = 8000;

export const whenSettled = (fn: () => void, settleMs = SETTLE_MS, onInteraction = true): (() => void) => {
  let done = false;
  let idle = 0;
  let timer = 0;
  watchScroll();
  const run = () => {
    if (done) return;
    done = true;
    off();
    const began = performance.now();
    const go = () => {
      // still scrolling: look again once it has been still for a moment (never later than REST_MAX_MS in all)
      if (performance.now() - lastScroll < REST_MS && performance.now() - began < REST_MAX_MS) {
        timer = window.setTimeout(go, REST_MS);
        return;
      }
      const ric = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) idle = ric(fn, { timeout: 4000 });
      else timer = window.setTimeout(fn, 200);
    };
    go();
  };
  const off = () => INTERACTIONS.forEach((e) => window.removeEventListener(e, run, true));
  if (onInteraction) INTERACTIONS.forEach((e) => window.addEventListener(e, run, { capture: true, passive: true, once: true }));
  const first = window.setTimeout(run, Math.max(0, settleMs - performance.now()));
  return () => {
    done = true;
    off();
    window.clearTimeout(first);
    window.clearTimeout(timer);
    const cic = (window as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback;
    if (idle && cic) cic(idle);
  };
};

const LazyHost = ({
  load,
  wake = [],
  wakeKey,
  settle,
  pending,
}: {
  load: () => Promise<{ default: ComponentType }>;
  wake?: string[];
  wakeKey?: (e: KeyboardEvent) => string | null;
  /** load this many ms after start (still in an idle slot) instead of SETTLE_MS: for a host a first tap should find ready */
  settle?: number;
  /** shown from the moment something wakes the host until its code has mounted (a tap that has to wait gets feedback at once) */
  pending?: ReactNode;
}) => {
  const [Host, setHost] = useState<ComponentType | null>(null);
  const [waking, setWaking] = useState(false);
  const mounted = useRef(false);
  const replay = useRef<string | null>(null);
  useEffect(() => {
    let dead = false;
    let started = false;
    const go = (event?: string | null) => {
      if (event && !mounted.current) {
        replay.current = event;
        setWaking(true);
      } else if (event) replay.current = event;
      if (started) return;
      started = true;
      load()
        .then((m) => {
          if (dead) return;
          mounted.current = true;
          setHost(() => m.default);
        })
        .catch(() => {
          started = false;
          setWaking(false);
        });
    };
    const onWake = (e: Event) => go(e.type);
    const onKey = (e: KeyboardEvent) => {
      const ev = wakeKey?.(e);
      if (ev) go(ev);
    };
    wake.forEach((w) => window.addEventListener(w, onWake));
    if (wakeKey) window.addEventListener('keydown', onKey);
    const cancel = whenSettled(() => go(), settle);
    return () => {
      dead = true;
      wake.forEach((w) => window.removeEventListener(w, onWake));
      if (wakeKey) window.removeEventListener('keydown', onKey);
      cancel();
    };
    // the loader and wake list are module constants at the call sites
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!Host || !replay.current) return;
    const event = replay.current;
    replay.current = null;
    window.dispatchEvent(new Event(event));
    // the placeholder stays a moment longer, so it hands over to the opening host without a gap
    const t = window.setTimeout(() => setWaking(false), 350);
    return () => window.clearTimeout(t);
  }, [Host]);
  if (Host) return waking && pending ? <><Host />{pending}</> : <Host />;
  return waking && pending ? <>{pending}</> : null;
};

export default LazyHost;
