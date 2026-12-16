import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { buildHash, type StatsSub } from './hashRoute';

export interface Jump {
  id: string;
  label: string;
}

/** Which jump section is in view (the last one whose top has passed under the sticky bars) */
const useSpy = (jumps: Jump[]) => {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let raf = 0;
    // Read once (and on resize), not every scroll frame: a style read per frame forces a recalc mid-scroll
    let line = 0;
    const measure = () => {
      line = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 110;
    };
    measure();
    const check = () => {
      raf = 0;
      // The section whose top most recently passed the line (measured, so a layout change can't desync the chips)
      let cur: string | null = null;
      let best = -Infinity;
      for (const j of jumps) {
        const top = document.getElementById(j.id)?.getBoundingClientRect().top;
        if (top != null && top <= line && top > best) {
          best = top;
          cur = j.id;
        }
      }
      setId(cur);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumps.map((j) => j.id).join()]);
  return id;
};

/**
 * A page's sections as a sticky, finger-scrolled chip row that follows the scroll (chips in the page's order). The scroll
 * spy's state lives here, so a new section in view re-renders only this row, never the page behind it. Each chip is a
 * link (#stats/<sub>/<id>).
 */
const JumpChips = ({ sub, jumps, current, onJump, className }: { sub: StatsSub; jumps: Jump[]; current?: string; onJump: (id: string) => void; className?: string }) => {
  const spied = useSpy(jumps);
  const jumpRow = useRef<HTMLDivElement | null>(null);
  // Keep the section in view centred in the chip row; above the first section (nothing in view) the row goes back to its start
  useEffect(() => {
    const row = jumpRow.current;
    if (!row) return;
    const behavior: ScrollBehavior = reducedMotion() ? 'auto' : 'smooth';
    if (!spied) {
      row.scrollTo({ left: 0, behavior });
      return;
    }
    const chip = row.querySelector<HTMLElement>(`[data-jump="${spied}"]`);
    if (chip) row.scrollTo({ left: Math.max(0, chip.offsetLeft - row.clientWidth / 2 + chip.offsetWidth / 2), behavior });
  }, [spied]);
  return (
    <nav aria-label="On this page" className={cn('chrome-follow sticky z-30 border-b border-line/70 bg-night py-2', className)} style={{ top: 'var(--site-header-h, 0px)' }}>
      <div ref={jumpRow} className="flex gap-1.5 overflow-x-auto px-4 scrollbar-none sm:px-0">
        {jumps.map((j) => (
          <a
            key={j.id}
            data-jump={j.id}
            href={buildHash({ tab: 'career', sub, section: j.id })}
            aria-current={spied === j.id ? 'location' : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onJump(j.id);
              if (current === j.id) document.getElementById(j.id)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
            }}
            // No colour transition: the highlight follows the scroll, and a colour fade per section change repainted the
            // page mid-scroll
            className={cn(
              'inline-flex h-10 shrink-0 items-center rounded-full border px-3.5 text-sm font-semibold',
              spied === j.id ? 'border-gold bg-gold text-night' : 'border-line bg-night/60 text-secondary-foreground',
            )}
          >
            {j.label}
          </a>
        ))}
      </div>
    </nav>
  );
};

export default JumpChips;
