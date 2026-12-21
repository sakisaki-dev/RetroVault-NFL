import type { CSSProperties } from 'react';
import { Activity, BarChart3, CalendarDays, ClipboardList, Flag, Layers, Newspaper, Star, Swords, Trophy, Users, Zap, type LucideIcon } from 'lucide-react';
import type { Intent, IntentKind } from '@/utils/searchIntent';
import { findNFLTeam } from '@/utils/nflTeams';

/** The shared pieces of the quick search's "Jump to" rows and "Also try" chips (phone sheet and desktop dialog). */

export const INTENT_ICON: Record<IntentKind, LucideIcon> = {
  h2h: Swords,
  gamelog: ClipboardList,
  news: Newspaper,
  fantasy: Zap,
  schedule: CalendarDays,
  roster: Users,
  stats: BarChart3,
  injuries: Activity,
  clubnews: Newspaper,
  standings: Layers,
  division: Layers,
  playoffs: Trophy,
  leaders: Star,
  scores: Flag,
};

/** Club colours for a row: [first, second]; two clubs (a vs) split the row, none is gold. `p` names the CSS variable prefix. */
export const intentVars = (clubs: string[], p: 'ss' | 'qs'): CSSProperties => {
  const a = findNFLTeam(clubs[0]);
  const b = findNFLTeam(clubs[1]);
  const c1 = a ? `hsl(${a.primaryColor})` : 'hsl(var(--gold))';
  const c2 = b ? `hsl(${b.primaryColor})` : c1;
  return { [`--${p}-1`]: c1, [`--${p}-2`]: c2 } as CSSProperties;
};

export const isSplit = (i: Intent) => i.clubs.length > 1;

/** One line of "Also try" chips; a tap fills the field with the phrase. */
export const AlsoTry = ({ phrases, onPick, className }: { phrases: string[]; onPick: (q: string) => void; className?: string }) =>
  phrases.length === 0 ? null : (
    <div className={className ?? 'ss-also'} role="group" aria-label="Also try">
      <span className="ss-also__lead">Also try</span>
      {phrases.map((q) => (
        <button key={q} type="button" className="ss-also__chip" onPointerDown={(e) => e.preventDefault()} onClick={() => onPick(q)}>
          {q}
        </button>
      ))}
    </div>
  );
