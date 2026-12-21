import { useMemo } from 'react';
import { Newspaper, ScrollText, Swords } from 'lucide-react';
import type { Player } from '@/types/player';
import { cn } from '@/lib/utils';
import { keyOf } from '@/components/stats/records';
import { useGameLog } from '@/utils/gameLogs';
import { openGame } from '@/utils/nflGames';
import { abbrOf, n, parseGames, teamOf, type Game } from '@/components/stats/gamelog/gameLogModel';
import { openDeepDiveAt, prefillHeadToHead } from '@/components/stats/comps/compFinderLink';
import AutoLogo from '@/components/brand/AutoLogo';
import { IS_NFL } from '@/config/edition';
import { displayName } from '@/utils/displayName';

/** The one number a position's game is read by, as a short string ("324 YD", "7 TKL"). */
export const keyNumber = (pos: Player['position'], g: Game): string | null => {
  const r = g.r;
  const tk = n(r, 'def_tackles_solo') + n(r, 'def_tackle_assists');
  switch (pos) {
    case 'QB':
      return n(r, 'attempts') > 0 ? `${n(r, 'passing_yards')} YD` : null;
    case 'RB':
      return `${n(r, 'rushing_yards')} YD`;
    case 'WR':
    case 'TE':
      return `${n(r, 'receiving_yards')} YD`;
    case 'DL':
    case 'LB':
    case 'DB': {
      const sk = n(r, 'def_sacks');
      return sk > 0 ? `${tk} TKL · ${sk} SK` : `${tk} TKL`;
    }
    case 'K':
      return g.score > 0 ? `${g.score} PTS` : null;
    default:
      return null;
  }
};

/** Last five games of this season (strip) and three shortcuts: Game log, Compare, News. Search/quick-look card only. */
const QuickLinks = ({ player, season, onLeave }: { player: Player; season: number | null; onLeave: () => void }) => {
  const key = keyOf(player);
  const log = useGameLog(IS_NFL && !player.isRealLegend ? key : undefined);
  const last5 = useMemo(() => {
    if (season == null) return [];
    return parseGames(log, player.position)
      .filter((g) => g.season === season)
      .slice(-5)
      .reverse();
  }, [log, player.position, season]);

  if (!IS_NFL || player.isRealLegend) return null;
  const active = player.status === 'Active' && season != null;
  const go = (fn: () => void) => () => {
    onLeave();
    fn();
  };
  const btn =
    'flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-2 font-display text-sm font-bold uppercase tracking-wide text-chalk transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold';

  return (
    <section className="space-y-2.5 border-b border-white/10 bg-black/20 px-3 py-3 sm:px-6" aria-label={`${displayName(player.name)} quick links`}>
      {last5.length > 0 && (
        <div>
          <p className="mb-1.5 font-pixel text-[9px] uppercase text-muted-foreground">Last {last5.length}</p>
          <ul className="grid grid-cols-5 gap-1.5">
            {last5.map((g) => {
              const t = teamOf(g.opp);
              const id = typeof g.r.game === 'string' ? g.r.game : null;
              const kn = keyNumber(player.position, g);
              const res = g.live ? 'LIVE' : g.win === true ? 'W' : g.win === false ? 'L' : 'T';
              return (
                <li key={g.i} className="min-w-0">
                  <button
                    type="button"
                    disabled={!id}
                    onClick={id ? go(() => openGame(id)) : undefined}
                    className="flex w-full min-w-0 flex-col items-center gap-0.5 rounded-md border border-white/10 bg-panel-2 px-0.5 py-1.5 text-center transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:cursor-default"
                    style={t ? { borderBottom: `2px solid hsl(${t.primaryColor})` } : undefined}
                    aria-label={`${g.home ? 'vs' : 'at'} ${t?.fullName ?? g.opp}, ${res} ${g.pf} to ${g.pa}${kn ? `, ${kn}` : ''}`}
                  >
                    {t ? <AutoLogo src={t.logoUrl} alt="" width={20} height={20} className="h-5 w-5 object-contain" /> : <span className="h-5 w-5" />}
                    <span className="w-full truncate font-pixel text-[8px] uppercase text-muted-foreground sm:text-[10px]">
                      {`${g.home ? 'vs\u00a0' : '@'}${abbrOf(g.opp)}`}
                    </span>
                    <span className={cn('font-display text-sm font-bold leading-none sm:text-base', g.win === true ? 'text-[hsl(152_62%_48%)]' : g.win === false ? 'text-[hsl(354_90%_62%)]' : 'text-sky-400')}>{res}</span>
                    <span className="w-full truncate font-display text-[11px] leading-tight tabular-nums text-chalk sm:text-sm">{kn ?? '·'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        <button type="button" className={btn} onClick={go(() => openDeepDiveAt(player, 'dd-gamelog-view', 'log'))}>
          <ScrollText className="h-4 w-4 text-gold" aria-hidden="true" />
          Game log
        </button>
        <button type="button" className={btn} onClick={go(() => prefillHeadToHead(player, { season: active }))}>
          <Swords className="h-4 w-4 text-gold" aria-hidden="true" />
          Compare
        </button>
        <button type="button" className={btn} onClick={go(() => openDeepDiveAt(player, 'dd-news'))}>
          <Newspaper className="h-4 w-4 text-gold" aria-hidden="true" />
          News
        </button>
      </div>
    </section>
  );
};

export default QuickLinks;
