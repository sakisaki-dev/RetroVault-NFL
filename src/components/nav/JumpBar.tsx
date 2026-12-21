import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { scrollToSection } from '@/utils/scrollToSection';
import './jumpBar.css';

export interface JumpItem {
  /** The id of the section to scroll to */
  id: string;
  label: string;
  icon?: ReactNode;
}

/**
 * A row of jump chips that sticks under the page's top bar (the site header on a page, the tab bar inside a sheet) and
 * scrolls to a section on tap. The chip of the section in view lights up. Only the sections you pass show.
 * `scroller`: a function that finds the scrolling element (a sheet); omitted, the page itself scrolls (and the bar
 * follows the site header like the other sticky bars). `under`: inside a sheet, a selector for the sheet's own top bar,
 * which this bar sticks below.
 */
export const JumpBar = ({ items, label = 'Jump to', scroller, under, className, variant = 'pixel' }: {
  items: JumpItem[];
  label?: string;
  scroller?: (bar: HTMLElement) => HTMLElement | null;
  under?: string;
  className?: string;
  variant?: 'pixel' | 'club';
}) => {
  const bar = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  // only sections that are on the page now (some mount late: lazy parts, data that loads)
  const [here, setHere] = useState<string[]>([]);
  const key = items.map((i) => i.id).join('|');

  // the chip of the section in view: the last one whose top has passed just under the bar
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const host = scroller?.(el) ?? null;
    const target: HTMLElement | Window = host ?? window;
    let raf = 0;
    const run = () => {
      raf = 0;
      const line = el.getBoundingClientRect().bottom + Math.min(200, window.innerHeight * 0.3);
      let hit: string | null = null;
      let best = -Infinity;
      const now: string[] = [];
      for (const it of items) {
        const s = document.getElementById(it.id);
        if (!s) continue;
        now.push(it.id);
        const top = s.getBoundingClientRect().top;
        // The lowest section that has reached the line (chips need not follow the page order)
        if (top <= line && top > best) (best = top), (hit = it.id);
      }
      setHere((h) => (h.length === now.length && h.every((x, i) => x === now[i]) ? h : now));
      setActive(hit);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(run); };
    target.addEventListener('scroll', on, { passive: true });
    run();
    const mo = new MutationObserver(on);
    mo.observe(el.parentElement ?? document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      target.removeEventListener('scroll', on);
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, scroller]);

  // keep the lit chip in view in the (sideways scrolling) row
  useEffect(() => {
    const row = bar.current;
    const on = active ? row?.querySelector<HTMLElement>(`[data-jump="${active}"]`) : null;
    if (!row || !on) return;
    const l = on.offsetLeft - 12;
    const r = on.offsetLeft + on.offsetWidth + 12;
    if (l < row.scrollLeft) row.scrollTo({ left: l, behavior: 'auto' });
    else if (r > row.scrollLeft + row.clientWidth) row.scrollTo({ left: r - row.clientWidth, behavior: 'auto' });
  }, [active]);

  const go = useCallback((id: string) => {
    const t = document.getElementById(id);
    const el = bar.current;
    if (!t || !el) return;
    setActive(id);
    const host = scroller?.(el) ?? null;
    if (!host) return scrollToSection(t, !reducedMotion());
    // inside a sheet: the bar's own offset plus its height clear the section
    const cover = (parseFloat(getComputedStyle(el).top) || 0) + el.offsetHeight + 10;
    const y = host.scrollTop + t.getBoundingClientRect().top - host.getBoundingClientRect().top - cover;
    host.scrollTo({ top: Math.max(0, y), behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [scroller]);

  // inside a sheet: stick right under the sheet's own bar, whatever its height
  useEffect(() => {
    const el = bar.current;
    const above = under && el ? el.closest('.cs')?.querySelector<HTMLElement>(under) : null;
    if (!el || !above) return;
    const set = () => { el.style.top = `${above.offsetHeight}px`; };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(above);
    return () => ro.disconnect();
  }, [under, key]);

  const shown = items.filter((i) => here.includes(i.id));
  return (
    <div
      ref={bar}
      role="navigation"
      aria-label={label}
      hidden={shown.length < 2}
      className={cn('jb', `jb--${variant}`, !scroller && 'chrome-follow', className)}
    >
      {shown.map((it) => (
        <button key={it.id} type="button" data-jump={it.id} className={cn('jb__chip', active === it.id && 'is-on')} aria-current={active === it.id ? 'true' : undefined} onClick={() => go(it.id)}>
          {it.icon}
          {it.label}
        </button>
      ))}
    </div>
  );
};
