import { useState } from 'react';
import { ChevronDown, Star } from 'lucide-react';
import FitName from '../FitName';
import type { Player } from '@/types/player';
import { isHallOfFamer } from '@/config/stats';
import { GRADE_SCALE } from '@/config/skillGrades';
import { getReadableTextOn, getTeamColors } from '@/utils/teamColors';
import TeamLogo from '../../brand/TeamLogo';
import { peekProps } from '@/components/peek/peekProps';
import { displayName } from '@/utils/displayName';

export interface TierEntry {
  player: Player;
  value: number;
}

export interface Tier {
  letter: string;
  label: string;
  entries: TierEntry[];
}

const letterColor = (letter: string) => GRADE_SCALE.find((g) => g.grade[0] === letter)?.color ?? '#8a93b5';

const TierChip = ({ e, onSelect }: { e: TierEntry; onSelect: (p: Player) => void }) => {
  const c = getTeamColors(e.player.team);
  const bg = c ? `hsl(${c.primary})` : 'hsl(var(--panel-2))';
  const ink = c ? getReadableTextOn(c.primary) : 'hsl(var(--foreground))';
  const hof = isHallOfFamer(e.player);
  return (
    <li>
      <button
        type="button"
        {...peekProps(e.player)}
        onClick={() => onSelect(e.player)}
        aria-label={`${displayName(e.player.name)}${e.player.team ? `, ${e.player.team}` : ''}: ${e.value}${hof ? ', Hall of Famer' : ''}. Open player`}
        className="flex max-w-[13rem] items-center gap-1.5 rounded-md py-1 pl-1 [@media(pointer:coarse)]:min-h-10 pr-2 text-left text-xs font-bold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-night"
        style={{ background: bg, color: ink, boxShadow: hof ? '0 0 0 2px hsl(var(--gold))' : undefined }}
      >
        {e.player.team && (
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-white/90">
            <TeamLogo team={e.player.team} size={16} decorative backed />
          </span>
        )}
        {hof && <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />}
        <span className="truncate"><FitName name={displayName(e.player.name)} /></span>
        <span className="shrink-0 font-mono tabular-nums opacity-80">{e.value}</span>
      </button>
    </li>
  );
};

/** Collapsed, the list stops after the first tiers holding this many players (the full QB list is 8,000+ px on a phone) */
const COLLAPSED_PLAYERS = 24;

/** Tier-list graphic: one row per letter, player chips in team colours (gold ring + star = Hall of Famer). Opens on the top tiers. */
const TierBoard = ({ tiers, onSelect }: { tiers: Tier[]; onSelect: (p: Player) => void }) => {
  const [all, setAll] = useState(false);
  // the top tiers until they hold enough players (at least two), the rest behind "Show all"
  let seen = 0;
  let cut = tiers.length;
  tiers.forEach((t, i) => {
    seen += t.entries.length;
    if (cut === tiers.length && i >= 1 && seen >= COLLAPSED_PLAYERS) cut = i + 1;
  });
  const shown = all ? tiers : tiers.slice(0, cut);
  const hidden = tiers.slice(cut).reduce((n, t) => n + t.entries.length, 0);
  return (
    <>
      <ol className="overflow-hidden rounded-lg border border-line" aria-label="Tier list">
        {shown.map((t) => (
          <li key={t.letter} className="grid grid-cols-[3.25rem_minmax(0,1fr)] border-t border-line first:border-t-0 sm:grid-cols-[4.5rem_minmax(0,1fr)]">
            <div className="flex flex-col items-center justify-center px-1 py-2 text-center" style={{ background: letterColor(t.letter), color: '#0b1020' }}>
              <span className="font-display text-3xl font-extrabold italic leading-none sm:text-4xl">{t.letter}</span>
              <span className="mt-0.5 font-pixel text-[8px] uppercase leading-tight">{t.label}</span>
            </div>
            <div className="min-h-[3rem] bg-night/40 p-2">
              {t.entries.length ? (
                <ul className="flex flex-wrap gap-1.5" aria-label={`${t.letter} tier`}>
                  {t.entries.map((e) => (
                    <TierChip key={`${e.player.position}:${displayName(e.player.name)}`} e={e} onSelect={onSelect} />
                  ))}
                </ul>
              ) : (
                <p className="py-2 text-xs text-muted-foreground">Nobody yet</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-gold/60 bg-night/60 font-display text-sm font-bold uppercase tracking-wide text-gold"
        >
          {all ? 'Show top tiers' : `Show all (${hidden.toLocaleString()} more)`}
          <ChevronDown className={`h-4 w-4 ${all ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
    </>
  );
};

export default TierBoard;
