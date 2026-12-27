import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from 'react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import TeamLogo from '@/components/brand/TeamLogo';
import { findNFLTeam } from '@/utils/nflTeams';
import { ordinal } from './ClubSeasonHero';
import type { LeagueBoard } from '@/utils/scheduleAnalysis';
import '@/components/stats/comps/deepDive.css';

/**
 * The skill grades' leaderboard (stats/comps/LeaderboardPeek), for clubs: a figure in the schedule analysis opens every
 * club's value, ranked, as slim club-colour banners, this club gold-ringed and pinned until the scroll reaches it. A
 * popover by the figure; a bottom sheet on a phone. Picking a club opens its season. Ties share a place.
 */
const useNarrow = () => {
  const q = '(max-width: 640px)';
  const [on, setOn] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const fn = () => setOn(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return on;
};

const onListKey = (e: KeyboardEvent<HTMLElement>) => {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-rbk-row]')];
  const i = rows.indexOf(document.activeElement as HTMLElement);
  const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? (i < 0 ? rows.length - 1 : i - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
  if (next == null || rows.length === 0) return;
  e.preventDefault();
  rows[Math.max(0, Math.min(rows.length - 1, next))].focus();
};

const Body = ({ board, me, onOpen, sheet }: { board: LeagueBoard; me: string; onOpen: (abbr: string) => void; sheet: boolean }) => {
  const Title = sheet ? SheetTitle : 'h4';
  const Desc = sheet ? SheetDescription : 'p';
  // places: a tie shares the place of the first club on that figure
  let place = 0;
  const placed = board.rows.map((r, i) => {
    if (r.v == null) return null;
    if (i === 0 || board.rows[i - 1].display !== r.display || board.rows[i - 1].v == null) place = i + 1;
    return place;
  });
  const ranked = placed.filter((p) => p != null).length;
  return (
    <div className="flex max-h-full min-h-0 flex-col gap-2">
      <div className={sheet ? 'min-h-[3.25rem] shrink-0 pr-12' : 'shrink-0'}>
        <Title className="font-display text-sm font-bold uppercase tracking-wide text-foreground">{board.title}</Title>
        <Desc className="font-pixel text-[8px] uppercase leading-relaxed text-muted-foreground">
          {board.sub} · {ranked} ranked
        </Desc>
      </div>
      <ul className="rbk-list relative min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1" style={{ maxHeight: sheet ? 'calc(var(--safe-h, 100svh) * 0.6)' : 'min(26rem, 60vh)' }} onKeyDown={onListKey}
        // owner: "when i try to scroll on trackpad it doesn't work": the popover is portaled outside the sheet it opened from, and that
        // dialog's scroll lock (react-remove-scroll, listening on document) swallowed the wheel; the list keeps it to itself
        onWheel={(e) => e.stopPropagation()} aria-label={`${board.title}, every club`}>
        {board.rows.map((r, i) => {
          const team = findNFLTeam(r.abbr);
          const mine = r.abbr === me;
          const p = placed[i];
          return (
            <li key={r.abbr} className={mine ? 'rbk-pin' : undefined}>
              <button
                type="button"
                data-rbk-row=""
                data-me={mine || undefined}
                aria-current={mine || undefined}
                onClick={() => onOpen(r.abbr)}
                style={{ '--rb-1': team ? `hsl(${team.primaryColor})` : 'hsl(var(--line))' } as CSSProperties}
                className="rbk-row flex w-full items-center gap-2 rounded-md py-1 pl-2.5 pr-2 text-left focus-visible:outline-none"
              >
                <span className={cn('w-8 shrink-0 font-pixel text-[9px] uppercase tabular-nums', p === 1 ? 'text-gold' : 'text-muted-foreground')}>{p == null ? 'NQ' : ordinal(p)}</span>
                <TeamLogo team={team?.name ?? r.abbr} size={22} decorative backed />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-chalk">{team?.fullName ?? r.abbr}</span>
                {r.sub && <span className="shrink-0 font-pixel text-[8px] uppercase text-muted-foreground">{r.sub}</span>}
                <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums text-chalk">{r.display}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

interface Props {
  /** Built only while open */
  getBoard: () => LeagueBoard | null;
  /** This club (ringed and pinned) */
  me: string;
  onOpenClub: (abbr: string) => void;
  children: ReactElement;
}

// one scroller only, the list (its pinned row sticks inside it); the popover and the sheet frame it without scrolling
const ClubRankPeek = ({ getBoard, me, onOpenClub, children }: Props) => {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const leaving = useRef(false);
  const getRef = useRef(getBoard);
  getRef.current = getBoard;
  const board = useMemo(() => (open ? getRef.current() : null), [open, me]); // eslint-disable-line react-hooks/exhaustive-deps
  // keep the last board through the close animation
  const last = useRef<LeagueBoard | null>(null);
  if (board) last.current = board;
  const shown = board ?? last.current;
  const go = (abbr: string) => {
    leaving.current = true;
    setOpen(false);
    onOpenClub(abbr);
  };
  const focusMe = (e: Event) => {
    e.preventDefault();
    const root = e.currentTarget as HTMLElement | null;
    (root?.querySelector<HTMLElement>('[data-me]') ?? root?.querySelector<HTMLElement>('[data-rbk-row]') ?? root)?.focus({ preventScroll: true });
  };
  const onCloseFocus = (e: Event) => {
    if (leaving.current) e.preventDefault();
    leaving.current = false;
  };
  const body = shown && <Body board={shown} me={me} onOpen={go} sheet={narrow} />;
  if (narrow) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{children}</SheetTrigger>
        <SheetContent side="bottom" className="rbk-sheet flex max-h-[75vh] flex-col overflow-hidden rounded-t-2xl border-line bg-popover px-3 pb-4 pt-7" onOpenAutoFocus={focusMe} onCloseAutoFocus={onCloseFocus}>
          {body ?? <SheetTitle className="sr-only">Leaderboard</SheetTitle>}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className="rbk-pop z-[70] flex max-h-[var(--radix-popover-content-available-height)] w-[23rem] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden border-line bg-popover p-2.5 shadow-elevated"
        onOpenAutoFocus={focusMe}
        onCloseAutoFocus={onCloseFocus}
      >
        {body}
      </PopoverContent>
    </Popover>
  );
};

export default ClubRankPeek;
