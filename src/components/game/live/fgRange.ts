import { useMemo } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { findNFLTeam } from '@/utils/nflTeams';
import type { KPlayer } from '@/types/player';

/** A field goal is the yards to the goal line + 17 (the end zone and the snap): a 52-yard try is from the opponent's 35 */
export const FG_EXTRA = 17;
export const FG_DEFAULT = { range: 52, max: 58 };

export interface FgRange {
  /** the kick distance where a try is realistic, and the longest this kicker has made */
  range: number;
  max: number;
}

/** The club's active kicker's longest make (career long, from the loaded league data), else the default 52 / 58 */
export const useFgRanges = (): ((abbr: string) => FgRange) => {
  const { getAllPlayers } = useLeague();
  const by = useMemo(() => {
    const m = new Map<string, KPlayer>();
    getAllPlayers().forEach((p) => {
      if (p.position !== 'K' || p.status !== 'Active') return;
      const k = findNFLTeam(p.team)?.abbreviation;
      const cur = k ? m.get(k) : undefined;
      if (k && (!cur || p.fgAtt > cur.fgAtt)) m.set(k, p as KPlayer);
    });
    return m;
  }, [getAllPlayers]);
  return (abbr) => {
    const k = by.get(findNFLTeam(abbr)?.abbreviation ?? abbr);
    const max = k && k.longest >= 40 ? Math.min(70, Math.round(k.longest)) : 0;
    if (!max) return FG_DEFAULT;
    return { max, range: Math.max(45, Math.min(57, max - 6)) };
  };
};

/** The zone and the max mark in absolute yards (0 away goal .. 100 home goal) for an offence heading `dir`, and whether the ball is inside the range */
export const fgGeometry = (r: FgRange, dir: 1 | -1, ball: number) => {
  const toGo = (kick: number) => Math.max(0, kick - FG_EXTRA);
  const edge = (kick: number) => (dir === 1 ? 100 - toGo(kick) : toGo(kick));
  const to = dir === 1 ? 100 : 0;
  const away = dir === 1 ? 100 - ball : ball;
  return { from: edge(r.range), to, maxAt: edge(r.max), inRange: away + FG_EXTRA <= r.range };
};
