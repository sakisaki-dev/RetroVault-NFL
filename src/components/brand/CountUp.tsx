import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '@/hooks/motion.css';
import { motionOk } from '@/utils/motion';

interface CountUpProps {
  value: number;
  /** Animation length in ms */
  duration?: number;
  decimals?: number;
  className?: string;
  prefix?: string;
  suffix?: string;
  /** Own formatter (replaces the thousands-separated, `decimals`-place default) */
  format?: (n: number) => string;
  /** Count at once on mount, not when scrolled into view, and every time (overlays and ceremonies that open on cue) */
  now?: boolean;
  /** Tells figures with the same text apart for the once-per-session memory (a list of players with the same rating) */
  id?: string;
}

// One formatter per precision: toLocaleString with options builds a new Intl.NumberFormat on every call, and a
// count-up formats every frame (a player card has ~15 of them running at once)
const formatters = new Map<number, Intl.NumberFormat>();
export const fmtNum = (n: number, decimals: number) => {
  let f = formatters.get(decimals);
  if (!f) formatters.set(decimals, (f = new Intl.NumberFormat('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })));
  return f.format(n);
};

/** One observer for every figure: a count starts the first time it is a fifth on screen. */
const watchers = new Map<Element, () => void>();
let io: IntersectionObserver | null = null;
export const watch = (el: Element, go: () => void) => {
  io ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        io?.unobserve(e.target);
        const f = watchers.get(e.target);
        watchers.delete(e.target);
        f?.();
      }),
    { threshold: 0.2 },
  );
  watchers.set(el, go);
  io.observe(el);
  return () => {
    watchers.delete(el);
    io?.unobserve(el);
  };
};

/**
 * Every running count shares one frame loop: all of a frame's text writes come first, then all the width reads. Each
 * figure writing its text and then reading its width itself made one forced layout per figure per frame (a page of 30
 * counters laid out 30 times a frame).
 */
const jobs = new Set<(t: number) => void>();
let frame = 0;
let squeezes: Array<[HTMLElement, HTMLElement | null]> | null = null;
/** Never wider than the slot the final figure holds: squeeze it to fit */
const fit = (live: HTMLElement, slot: number, w: number) => {
  live.style.scale = slot > 0 && w > slot + 0.5 ? String(slot / w) : '';
};
const loop = (t: number) => {
  frame = 0;
  squeezes = [];
  [...jobs].forEach((j) => j(t));
  const queue = squeezes;
  squeezes = null;
  const m = queue.map(([live, wrap]) => [wrap?.offsetWidth ?? 0, live.scrollWidth] as const);
  queue.forEach(([live], i) => fit(live, m[i][0], m[i][1]));
  if (jobs.size) frame = requestAnimationFrame(loop);
};
const addJob = (j: (t: number) => void) => {
  jobs.add(j);
  if (!frame) frame = requestAnimationFrame(loop);
};
const dropJob = (j: ((t: number) => void) | undefined) => {
  if (j) jobs.delete(j);
};

/** Figures that already counted this session, by page and text: coming back to a page shows them as they were left. */
export const counted = new Set<string>();

/**
 * Scoreboard-style number: the first time it scrolls into view it counts up from 0 (about 700 ms, ease-out); when its
 * value changes it counts from where it stands. The final text sets the width (tabular figures, an invisible copy holds
 * the slot) so nothing shifts, and screen readers get the final value only. Reduced motion and lite mode show the
 * final value at once. Frames write the text node directly: no React renders while it runs.
 */
const CountUp = ({ value, duration = 1100, decimals, className, prefix = '', suffix = '', format, now = false, id = '' }: CountUpProps) => {
  const safe = Number.isFinite(value) ? value : 0;
  const fmtRef = useRef<(n: number) => string>();
  // every in-between figure is rounded to the final's precision first (a toLocaleString format on 1234.5678 printed "1,234.568", wider than the final "1,235")
  const dp = decimals ?? (format ? undefined : 0);
  fmtRef.current = (n) => {
    const q = dp === undefined ? n : Number(n.toFixed(dp));
    return `${prefix}${format ? format(q) : fmtNum(q, dp ?? 0)}${suffix}`;
  };
  const final = fmtRef.current(safe);
  const [animated] = useState(motionOk);
  const [init] = useState(() => {
    const key = `${typeof window === 'undefined' ? '' : window.location.hash}|${id}|${className ?? ''}|${final}`;
    return { key, seen: !now && counted.has(key) };
  });
  const live = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const cur = useRef(init.seen ? safe : 0);
  const target = useRef(safe);
  const raf = useRef<((t: number) => void) | undefined>();
  const visible = useRef(false);
  const first = useRef(true);
  target.current = safe;

  const run = (to: number) => {
    dropJob(raf.current);
    const from = cur.current;
    const paint = (n: number) => {
      const el = live.current;
      if (!el || !fmtRef.current) return;
      el.textContent = fmtRef.current(n);
      // never wider than the slot the final figure holds (a font without equal-width digits, a longer in-between figure): squeezed to fit after the frame's writes
      if (squeezes) squeezes.push([el, wrap.current]);
      else fit(el, wrap.current?.offsetWidth ?? 0, el.scrollWidth);
    };
    if (from === to) return paint(to);
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      const next = p >= 1 ? to : from + (to - from) * (1 - Math.pow(1 - p, 3));
      cur.current = next;
      paint(next);
      if (p >= 1) jobs.delete(tick);
    };
    raf.current = tick;
    addJob(tick);
  };

  // first paint: the start figure, so nothing flashes the final value and then drops to 0
  useLayoutEffect(() => {
    if (animated && live.current && fmtRef.current) live.current.textContent = fmtRef.current(cur.current);
  }, [animated]);

  useEffect(() => {
    if (!animated) return;
    const go = () => {
      visible.current = true;
      counted.add(init.key);
      run(target.current);
    };
    if (init.seen) {
      visible.current = true;
      return;
    }
    if (now) {
      go();
      return () => dropJob(raf.current);
    }
    const stop = wrap.current ? watch(wrap.current, go) : undefined;
    return () => {
      stop?.();
      dropJob(raf.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animated]);

  // a new value: count from where it stands (once the figure has been seen; until then the start waits for the scroll)
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (animated && visible.current) run(safe);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safe]);

  if (!animated) return <span className={`tabular-nums${className ? ` ${className}` : ''}`}>{final}</span>;
  return (
    <span ref={wrap} className={`mo-count tabular-nums${className ? ` ${className}` : ''}`}>
      <span className="mo-count__size" aria-hidden="true">{final}</span>
      <span ref={live} className="mo-count__live" aria-hidden="true" />
      <span className="sr-only">{final}</span>
    </span>
  );
};

export default CountUp;

/**
 * A figure written as text ("12-5-1", "63%", "$4.2M", "+31"): each number in it counts up, the rest stays as written
 * (so a record, a percentage or a signed margin counts without a formatter of its own).
 */
export const CountText = ({ text, duration, className, now }: { text: string; duration?: number; className?: string; now?: boolean }) => {
  const parts = text.split(/(\d[\d,]*(?:\.\d+)?)/);
  if (parts.length < 2) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p || null;
        const dot = p.indexOf('.');
        return <CountUp key={i} value={Number(p.replace(/,/g, ''))} decimals={dot < 0 ? 0 : p.length - dot - 1} duration={duration} now={now} />;
      })}
    </span>
  );
};
