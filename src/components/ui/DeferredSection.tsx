import { useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Mounts heavy page sections only when the reader nears them. A Stats page with a 10,000-player league renders a dozen
 * big sections (scatter plots, beeswarms, full tables); building all of them up front blocked the page for seconds
 * although only the first screen is visible. Until it mounts, a placeholder holds the section's place (min height) and
 * its anchor ids, so in-page jumps (#stats/players/leaders) still land: the jump scrolls to the placeholder, which is
 * then on screen and mounts at once. Once mounted a section stays mounted.
 *
 *   <DeferredSection ids={['analytics']} minHeight={640}><AnalyticsLab …/></DeferredSection>
 *
 * The placeholder's height is the section's last measured height on this device (phone and desktop widths apart),
 * else `minHeight`: a guess far under the real 1,200-6,000 px made the page grow under the reader, so jump chips and
 * #stats/players/tables landed in the wrong place and the scrollbar leapt when sections mounted.
 *
 * `eager` mounts immediately (print, tests, a section the route names). Without IntersectionObserver it mounts at once.
 */
let io: IntersectionObserver | null = null;
const callbacks = new WeakMap<Element, () => void>();
const observer = () =>
  (io ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        io?.unobserve(e.target);
        callbacks.get(e.target)?.();
      }),
    { rootMargin: '700px 0px' },
  ));

const HEIGHTS_KEY = 'rv-deferred-heights';
const widthKey = (id: string) => `${id}:${typeof window !== 'undefined' && window.innerWidth < 640 ? 'm' : 'd'}`;
const readHeights = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(HEIGHTS_KEY) || '{}') ?? {};
  } catch {
    return {};
  }
};
const remember = (key: string, h: number) => {
  try {
    const all = readHeights();
    if (Math.abs((all[key] ?? 0) - h) < 4) return;
    all[key] = Math.round(h);
    localStorage.setItem(HEIGHTS_KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: the minHeight guess stands */
  }
};

const DeferredSection = ({ ids, minHeight = 600, eager = false, children }: { ids: string[]; minHeight?: number | [phone: number, desktop: number]; eager?: boolean; children: ReactNode }) => {
  const [on, setOn] = useState(() => eager || typeof IntersectionObserver === 'undefined');
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (on || !el) return;
    callbacks.set(el, () => setOn(true));
    observer().observe(el);
    return () => {
      observer().unobserve(el);
      callbacks.delete(el);
    };
  }, [on]);
  const key = ids[0] ? widthKey(ids[0]) : null;
  const doneRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = doneRef.current;
    if (!on || !el || !key || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const h = el.getBoundingClientRect().height;
      if (h > 120) remember(key, h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [on, key]);
  if (on) return key ? <div ref={doneRef}>{children}</div> : <>{children}</>;
  const guess = typeof minHeight === 'number' ? minHeight : minHeight[typeof window !== 'undefined' && window.innerWidth < 640 ? 0 : 1];
  const known = key ? readHeights()[key] : undefined;
  return (
    <div ref={ref} style={{ minHeight: known ?? guess }} aria-hidden="true" data-deferred>
      {ids.map((id, i) => (
        <span key={id} id={id} style={i === 0 ? undefined : { display: 'block' }} />
      ))}
    </div>
  );
};

export default DeferredSection;
