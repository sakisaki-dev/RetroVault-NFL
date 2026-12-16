import { InfoTip } from '@/components/ui/InfoTip';
import { SectionNote } from '@/components/ui/InfoTip';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useReveal } from '@/components/motion/Reveal';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { GradeStep } from '@/config/skillGrades';

/** One Deep Dive section: anchor target for the section index, broadcast-style heading, staggered reveal. */
export const DdSection = ({
  id,
  title,
  icon: Icon,
  kicker,
  info,
  actions,
  index,
  children,
  className,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  kicker?: ReactNode;
  /** Method notes and legends: behind a small (i). */
  info?: ReactNode;
  actions?: ReactNode;
  index: number;
  children: ReactNode;
  className?: string;
}) => {
  const reveal = useReveal<HTMLElement>(true);
  return (
  // scroll-in motion (Reveal.tsx): a section below the fold rises as it arrives; one on screen at mount stays put
  <section ref={reveal} id={id} aria-labelledby={`${id}-title`} className={cn('mo-auto scroll-mt-28 space-y-3', className)} data-index={index}>
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 id={`${id}-title`} className="section-title text-xl sm:text-2xl">
          <Icon className="h-5 w-5 text-gold" aria-hidden="true" />
          {title}
          {info && <InfoTip className="ml-1">{info}</InfoTip>}
        </h2>
        {kicker && <SectionNote className="mt-0.5 text-xs text-muted-foreground sm:text-sm">{kicker}</SectionNote>}
      </div>
      {actions}
    </div>
    {children}
  </section>
  );
};

/** Letter-grade chip (S glows gold). */
export const GradeChip = ({ grade, size = 'md', className }: { grade: GradeStep | null; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) => {
  const dims = { sm: 'h-6 min-w-[1.75rem] px-1 text-sm', md: 'h-10 min-w-[2.75rem] px-1.5 text-2xl', lg: 'h-14 min-w-[3.75rem] px-2 text-4xl', xl: 'h-20 min-w-[5rem] px-2 text-6xl' }[size];
  if (!grade) {
    return (
      <span className={cn('dd-grade bg-panel-2 !text-muted-foreground', dims, className)} aria-label="No grade">
        —
      </span>
    );
  }
  return (
    <span className={cn('dd-grade', grade.grade === 'S' && 'dd-grade--s', dims, className)} style={{ background: grade.color }} aria-label={`Grade ${grade.grade.replace('−', ' minus').replace('+', ' plus')}`}>
      {grade.grade}
    </span>
  );
};

/** Percentile bar in the deep-dive style (fill colour optional). */
export const DdBar = ({ pct, color, label }: { pct: number | null; color?: string; label: string }) => (
  <div
    className="dd-bar"
    role="meter"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={pct == null ? undefined : Math.round(pct)}
    aria-valuetext={pct == null ? 'no data' : `${Math.round(pct)} percentile`}
  >
    <span className="mo-grow" style={{ width: `${pct == null ? 0 : Math.max(2, pct)}%`, background: color ?? '#3987e5' }} />
  </div>
);

export const SmallSampleChip = () => (
  <span className="rounded-sm border border-dashed border-gold/70 px-1.5 py-0.5 font-pixel text-[8px] uppercase text-gold" title="Fewer than 8 games: rates are noisy">
    small sample
  </span>
);

/** Window event that opens a collapsed Deep Dive row by section id (jumps, links and the Families button use it). */
export const DD_OPEN_EVENT = 'dd-open-fold';
export const openDdFold = (id: string) => window.dispatchEvent(new CustomEvent(DD_OPEN_EVENT, { detail: id }));

/**
 * A Deep Dive section collapsed behind a tap: a club-colour strip with the title and a one-line hint. The body mounts
 * the first time it opens and stays mounted after, so reopening is instant and its state is kept.
 */
export const DdFold = ({
  id,
  title,
  icon: Icon,
  hint,
  index,
  color,
  children,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  hint: string;
  index: number;
  /** club colour as "H S% L%" */
  color?: string;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail === id) {
        setOpen(true);
        setSeen(true);
      }
    };
    window.addEventListener(DD_OPEN_EVENT, on);
    return () => window.removeEventListener(DD_OPEN_EVENT, on);
  }, [id]);
  const toggle = () => {
    setOpen((o) => !o);
    setSeen(true);
  };
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="dd-enter dd-fold scroll-mt-28"
      data-open={open ? 'true' : 'false'}
      style={{ '--i': index, '--fold-c': color ?? 'var(--gold)' } as CSSProperties}
    >
      <button type="button" className="dd-fold__b" aria-expanded={open} aria-controls={`${id}-body`} onClick={toggle}>
        <Icon className="dd-fold__i" aria-hidden="true" />
        <span className="dd-fold__t">
          <span id={`${id}-title`} className="dd-fold__h">{title}</span>
          <span className="dd-fold__s">{hint}</span>
        </span>
        <span className="dd-fold__tag" aria-hidden="true">{open ? 'Hide' : 'Open'}</span>
        <ChevronDown className="dd-fold__c" aria-hidden="true" />
      </button>
      <div id={`${id}-body`} className="dd-fold__body" hidden={!open}>
        {seen && children}
      </div>
    </section>
  );
};
