import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import '@/hooks/motion.css';
import { reducedMotion } from '@/utils/motion';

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

/** Figures that already counted this session, by page and text: coming back to a page shows them as they were left. */
export const counted = new Set<string>();

const DIG = /[0-9]/;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const mod10 = (n: number) => ((n % 10) + 10) % 10;
/** The digits of a figure from the right (the units digit first), as wheel positions */
const digitsOf = (s: string) => [...s].filter((c) => DIG.test(c)).map(Number).reverse();

/** Wheels roll with transforms alone, so lite mode keeps them; only reduced motion (and a browser without IntersectionObserver or Web Animations) shows the final figure at once */
const odoOk = (): boolean => {
  if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined' || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') return false;
  try {
    return !reducedMotion();
  } catch {
    return true;
  }
};

/** One digit's wheel: the strip rolls from `start` to `start + dist` (in digits) */
interface Wheel {
  start: number;
  dist: number;
  op: number;
  anim?: Animation;
  fade?: Animation;
}
const progress = (a?: Animation) => (a ? (a.effect?.getComputedTiming().progress ?? 1) : 1);
/** Where a wheel is right now (a digit and a fraction of the next) and how opaque it is */
const stateOf = (w: Wheel) => ({ pos: mod10(w.start + w.dist * progress(w.anim)), op: w.fade ? w.op + (1 - w.op) * progress(w.fade) : w.op });
type Start = { pos: number; op: number };

/**
 * Lays out one figure as wheels in the live layer: each digit is a column the width of its final digit holding a strip of
 * digits that slides (one transform animation per wheel, nothing written per frame); separators, prefix and suffix are
 * plain text. `from` holds each digit's start (from the right); digits with none (a new leading digit, or the start
 * figure being shorter than the final) wait invisible and fade in, as do the separators left of them. Without `go` the
 * wheels sit still (the start figure before the first scroll-in). Wheels are returned from the right.
 */
const build = (live: HTMLElement, prefix: string, body: string, suffix: string, from: Array<Start | undefined>, go: { ms: number; big: boolean } | null) => {
  const chars = [...body];
  const total = chars.filter((c) => DIG.test(c)).length;
  const frag = document.createDocumentFragment();
  const wheels: Wheel[] = [];
  const animations: Animation[] = [];
  if (prefix) frag.append(prefix);
  let seen = 0; // digits placed so far from the left
  let lastHidden = false; // whether the digit just left of here is waiting invisible
  const hideAt = (last: boolean, el: HTMLElement, op: number) => {
    if (!last) return;
    if (go) animations.push(el.animate([{ opacity: op }, { opacity: 1 }], { duration: go.ms, easing: EASE }));
    else el.style.opacity = '0';
  };
  chars.forEach((c, i) => {
    if (!DIG.test(c)) {
      const inner = seen > 0 && chars.slice(i).some((x) => DIG.test(x));
      const sep = document.createElement('span');
      sep.className = 'od-sep';
      sep.textContent = c;
      frag.append(sep);
      if (inner) hideAt(lastHidden, sep, from[total - seen]?.op ?? 0);
      return;
    }
    const ri = total - 1 - seen++; // index from the right
    const f = from[ri];
    lastHidden = !f;
    const d1 = Number(c);
    const s = f?.pos ?? 0;
    const w: Wheel = { start: s, dist: 0, op: f ? f.op : 0 };
    const col = document.createElement('span');
    col.className = 'od-col';
    const fix = document.createElement('span');
    fix.className = 'od-fix';
    fix.textContent = c;
    const rl = document.createElement('span');
    rl.className = 'od-rl';
    if (go) {
      let dist = mod10(d1 - s);
      if (dist < 1e-6 || dist > 10 - 1e-6) dist = 0;
      // when the value changes a lot the last two digits spin extra turns, all landing together
      dist += go.big && ri < 2 ? (2 - ri) * 10 : 0;
      w.dist = dist;
      if (dist > 0) {
        const base = Math.floor(s);
        const frac = s - base;
        const end = Math.round(frac + dist);
        const n = end + 1;
        for (let k = 0; k < n; k++) {
          const dg = document.createElement('span');
          dg.textContent = String((base + k) % 10);
          rl.append(dg);
        }
        rl.style.height = `${n * 100}%`;
        // the end state is set outright; the animation only describes the way there
        rl.style.transform = `translateY(${(-end / n) * 100}%)`;
        rl.style.willChange = 'transform';
        w.anim = rl.animate([{ transform: `translateY(${(-frac / n) * 100}%)` }, { transform: `translateY(${(-end / n) * 100}%)` }], { duration: go.ms, easing: EASE });
        animations.push(w.anim);
      }
    }
    if (!rl.firstChild) {
      const dg = document.createElement('span');
      dg.textContent = String(go ? d1 : Math.round(s) % 10);
      rl.append(dg);
    }
    if (!f) {
      if (go) {
        w.fade = col.animate([{ opacity: 0 }, { opacity: 1 }], { duration: go.ms, easing: EASE });
        animations.push(w.fade);
      } else col.style.opacity = '0';
    } else if (f.op < 1 && go) {
      w.fade = col.animate([{ opacity: f.op }, { opacity: 1 }], { duration: go.ms, easing: EASE });
      animations.push(w.fade);
    } else if (f.op < 1) col.style.opacity = String(f.op);
    col.append(fix, rl);
    frag.append(col);
    wheels[ri] = w;
  });
  if (suffix) frag.append(suffix);
  live.replaceChildren(frag);
  return { wheels, animations };
};

/**
 * Scoreboard-style number, an odometer: the first time it scrolls into view each digit is a wheel of 0-9 that rolls up
 * from 0 (about 1.1 s, ease-out); when its value changes the wheels roll from where they stand, the lower digits
 * spinning further, all landing together. The final text sets the width (tabular figures, an invisible copy holds the
 * slot; each wheel is the width of its final digit) so nothing shifts, and screen readers get the final value only.
 * Reduced motion shows the final value at once. A wheel is one transform animation: no React renders and no text
 * writes while it runs, and once it lands the figure goes back to plain text.
 */
const CountUp = ({ value, duration = 1100, decimals, className, prefix = '', suffix = '', format, now = false, id = '' }: CountUpProps) => {
  const safe = Number.isFinite(value) ? value : 0;
  // every in-between figure is rounded to the final's precision first (a toLocaleString format on 1234.5678 printed "1,234.568", wider than the final "1,235")
  const dp = decimals ?? (format ? undefined : 0);
  const body = (n: number) => {
    const q = dp === undefined ? n : Number(n.toFixed(dp));
    return format ? format(q) : fmtNum(q, dp ?? 0);
  };
  const final = `${prefix}${body(safe)}${suffix}`;
  const [animated] = useState(odoOk);
  const [init] = useState(() => {
    const key = `${typeof window === 'undefined' ? '' : window.location.hash}|${id}|${className ?? ''}|${final}`;
    return { key, seen: !now && counted.has(key) };
  });
  const live = useRef<HTMLSpanElement>(null);
  const wrap = useRef<HTMLSpanElement>(null);
  const cur = useRef(init.seen ? safe : 0);
  const target = useRef(safe);
  const visible = useRef(false);
  const first = useRef(true);
  const laid = useRef(false);
  const wheels = useRef<Wheel[]>([]);
  const rest = useRef<Array<Start | undefined>>([]);
  const token = useRef(0);
  // the latest props for the callbacks below (they outlive a render)
  const latest = useRef({ body, prefix, suffix, final, duration });
  latest.current = { body, prefix, suffix, final, duration };
  target.current = safe;

  /** The figure as plain text again (landed, or seen before) */
  const settle = () => {
    const el = live.current;
    if (!el) return;
    wheels.current = [];
    rest.current = digitsOf(latest.current.body(target.current)).map((pos) => ({ pos, op: 1 }));
    el.textContent = latest.current.final;
  };

  /** The start figure, nothing flashes the final value and then drops to 0: the wheels sit at 0 until the figure is seen */
  const hold = () => {
    const el = live.current;
    if (!el) return;
    const l = latest.current;
    const from = digitsOf(l.body(cur.current)).map((pos) => ({ pos, op: 1 }));
    wheels.current = build(el, l.prefix, l.body(target.current), l.suffix, from, null).wheels;
    rest.current = from;
  };

  const run = (to: number) => {
    const el = live.current;
    if (!el) return;
    const l = latest.current;
    const from = wheels.current.length ? wheels.current.map(stateOf) : rest.current;
    wheels.current.forEach((w) => {
      w.anim?.cancel();
      w.fade?.cancel();
    });
    const tk = ++token.current;
    const big = Math.abs(to - cur.current) >= 10;
    cur.current = to;
    const built = build(el, l.prefix, l.body(to), l.suffix, from, { ms: l.duration, big });
    wheels.current = built.wheels;
    if (!built.animations.length) return settle();
    Promise.all(built.animations.map((a) => a.finished)).then(
      () => tk === token.current && settle(),
      () => undefined, // cancelled by a newer run
    );
  };

  // first paint: the start figure
  useLayoutEffect(() => {
    if (!animated) return;
    if (init.seen) {
      // seen before: plain text from the start (a later value change rolls from there)
      if (!laid.current) settle();
    } else if (!visible.current) hold();
    laid.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animated, final]);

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
      return () => void ++token.current;
    }
    const stop = wrap.current ? watch(wrap.current, go) : undefined;
    return () => {
      stop?.();
      token.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [animated]);

  // a new value: roll from where it stands (once the figure has been seen; until then the start waits for the scroll)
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
