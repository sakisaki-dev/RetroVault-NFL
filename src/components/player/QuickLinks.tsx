import { useMemo, type ReactNode } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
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

/** A small hover label above a bar control (portalled: the lower third clips its overflow). Touch taps act at once. */
const Tip = ({ label, children }: { label: string; children: ReactNode }) => (
  <TooltipPrimitive.Root delayDuration={120}>
    <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side="top"
        sideOffset={6}
        className="z-[100] rounded-md border border-white/15 bg-[hsl(228_40%_8%/0.96)] px-2 py-1 font-display text-[11px] font-bold uppercase tracking-wide text-chalk shadow-lg animate-in fade-in-0 zoom-in-95 slide-in-from-bottom-1"
      >
        {label}
        <TooltipPrimitive.Arrow className="fill-[hsl(228_40%_8%)]" width={9} height={5} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
);

const RES_BG = { W: 'bg-[hsl(152_62%_34%)]', L: 'bg-[hsl(354_75%_46%)]', T: 'bg-white/25', LIVE: 'bg-sky-600' } as const;
const RES_TX = { W: 'sm:text-[hsl(152_62%_52%)]', L: 'sm:text-[hsl(354_90%_66%)]', T: 'sm:text-chalk', LIVE: 'sm:text-sky-400' } as const;

/**
 * The card's broadcast lower third: the nickname (`lead`) on the left, and on the right this season's last five results
 * (tap: the game; hover: opponent, score and his key number) and Game log, Compare and News as icons. Phones keep the
 * results in the bar and put the icons in a thin row under it when a nickname takes the room. No bar when there is
 * nothing to show.
 */
const QuickLinks = ({ player, season, onLeave, lead }: { player: Player; season: number | null; onLeave: () => void; lead?: ReactNode }) => {
  const key = keyOf(player);
  const on = IS_NFL && !player.isRealLegend;
  const log = useGameLog(on ? key : undefined);
  const last5 = useMemo(() => {
    if (season == null) return [];
    return parseGames(log, player.position)
      .filter((g) => g.season === season)
      .slice(-5)
      .reverse();
  }, [log, player.position, season]);

  if (!on) return lead ? <div className="pc-lowerthird">{lead}</div> : null;
  const active = player.status === 'Active' && season != null;
  const go = (fn: () => void) => () => {
    onLeave();
    fn();
  };
  const ic =
    'grid h-7 w-7 place-items-center rounded-md border border-white/15 bg-white/[0.05] text-gold transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold max-sm:h-8 max-sm:w-8';
  const icons = (
    <>
      <Tip label="Game log">
        <button type="button" className={ic} aria-label="Game log" onClick={go(() => openDeepDiveAt(player, 'dd-gamelog-view', 'log'))}>
        <ScrollText className="h-4 w-4" aria-hidden="true" />
      </button>
      </Tip>
      <Tip label="Compare">
        <button type="button" className={ic} aria-label="Compare" onClick={go(() => prefillHeadToHead(player, { season: active }))}>
        <Swords className="h-4 w-4" aria-hidden="true" />
      </button>
      </Tip>
      <Tip label="News">
        <button type="button" className={ic} aria-label="News" onClick={go(() => openDeepDiveAt(player, 'dd-news'))}>
        <Newspaper className="h-4 w-4" aria-hidden="true" />
      </button>
      </Tip>
    </>
  );

  return (
    <>
      <div className="pc-lowerthird" role="group" aria-label={`${displayName(player.name)} quick links`}>
        {lead}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-2 pr-3 sm:pr-4">
          {last5.length > 0 && (
            <>
              <span className="mr-1 font-pixel text-[8px] uppercase text-white/55 sm:mr-0.5 sm:text-[9px]">Last {last5.length}</span>
              <ul className="flex items-center gap-1.5 sm:gap-1">
                {last5.map((g) => {
                  const t = teamOf(g.opp);
                  const id = typeof g.r.game === 'string' ? g.r.game : null;
                  const kn = keyNumber(player.position, g);
                  const res = g.live ? 'LIVE' : g.win === true ? 'W' : g.win === false ? 'L' : 'T';
                  const label = `${g.home ? 'vs' : '@'} ${abbrOf(g.opp)} · ${res} ${g.pf}–${g.pa}${kn ? ` · ${kn.toLowerCase()}` : ''}`;
                  return (
                    <li key={g.i}>
                      <Tip label={label}>
                      <button
                        type="button"
                        disabled={!id}
                        onClick={id ? go(() => openGame(id)) : undefined}
                        aria-label={label}
                        className={cn(
                          'grid h-6 min-w-6 place-items-center rounded-md font-display text-[13px] font-bold leading-none text-white transition-[filter] hover:brightness-125 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold disabled:cursor-default',
                          RES_BG[res],
                          'sm:flex sm:h-6 sm:min-w-6 sm:gap-1 sm:rounded sm:bg-white/[0.07] sm:px-1.5 sm:text-[11px]',
                        )}
                      >
                        {t && <AutoLogo src={t.logoUrl} alt="" width={16} height={16} className="hidden h-4 w-4 object-contain sm:block" />}
                        <span className={cn('px-1 sm:px-0', RES_TX[res])}>{res === 'LIVE' ? '•' : res}</span>
                      </button>
                      </Tip>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <span className={cn('ml-2 items-center gap-1.5 sm:ml-2.5 sm:flex', lead ? 'hidden' : 'flex')}>{icons}</span>
        </div>
      </div>
      {lead && <div className="flex justify-end gap-1.5 px-2.5 py-1.5 sm:hidden">{icons}</div>}
    </>
  );
};

export default QuickLinks;
