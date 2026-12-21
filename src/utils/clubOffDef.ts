import { useMemo } from 'react';
import { useSeasonGames, type GameDetail } from '@/utils/nflGames';
import { findNFLTeam } from '@/utils/nflTeams';

/**
 * Every club's offense and defense over a season's played regular-season games, ranked against the league (1 = best):
 * points scored / allowed per game (the OFF / DEF rank), net passing + rushing yards per game, giveaways and takeaways.
 * All of it comes from the games' own box scores (nflGames season files); nothing is estimated.
 */
export interface Metric { val: number; rank: number }
export interface ClubOffDef {
  gp: number;
  off: { pts: Metric; yds: Metric; give: Metric };
  def: { pts: Metric; yds: Metric; take: Metric };
  /** how many clubs are ranked */
  of: number;
}

const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;
const v = (s: Record<string, number> | undefined, k: string) => s?.[k] ?? 0;
const netYds = (s: Record<string, number> | undefined) => v(s, 'passing_yards') - Math.abs(v(s, 'sack_yards_lost')) + v(s, 'rushing_yards');
const lost = (s: Record<string, number> | undefined) => v(s, 'passing_interceptions') + v(s, 'fumbles_lost_total');

export const offDefTable = (games: GameDetail[]): Record<string, ClubOffDef> => {
  const t: Record<string, { gp: number; pf: number; pa: number; yf: number; ya: number; give: number; take: number }> = {};
  for (const x of games) {
    if (x.type !== 'REG' || x.awayScore === undefined || x.homeScore === undefined) continue;
    for (const side of [0, 1] as const) {
      const club = norm(side === 0 ? x.away : x.home);
      const r = (t[club] ??= { gp: 0, pf: 0, pa: 0, yf: 0, ya: 0, give: 0, take: 0 });
      const me = x.team?.[side];
      const opp = x.team?.[side === 0 ? 1 : 0];
      r.gp += 1;
      r.pf += side === 0 ? x.awayScore : x.homeScore;
      r.pa += side === 0 ? x.homeScore : x.awayScore;
      r.yf += netYds(me); r.ya += netYds(opp);
      r.give += lost(me); r.take += lost(opp);
    }
  }
  const clubs = Object.keys(t).filter((c) => t[c].gp > 0);
  const per: Record<string, Record<string, number>> = {};
  for (const c of clubs) per[c] = { pts: t[c].pf / t[c].gp, dpts: t[c].pa / t[c].gp, yds: t[c].yf / t[c].gp, dyds: t[c].ya / t[c].gp, give: t[c].give / t[c].gp, take: t[c].take / t[c].gp };
  const m = (c: string, k: string, high: boolean): Metric => ({
    val: per[c][k],
    rank: clubs.filter((o) => (high ? per[o][k] > per[c][k] + 1e-9 : per[o][k] < per[c][k] - 1e-9)).length + 1,
  });
  const out: Record<string, ClubOffDef> = {};
  for (const c of clubs) out[c] = { gp: t[c].gp, of: clubs.length, off: { pts: m(c, 'pts', true), yds: m(c, 'yds', true), give: m(c, 'give', false) }, def: { pts: m(c, 'dpts', false), yds: m(c, 'dyds', false), take: m(c, 'take', true) } };
  return out;
};

/** One club's offense / defense for a season; null while loading or when the season has too few played games. */
export const useClubOffDef = (club: string, year: number | undefined): ClubOffDef | null => {
  const games = useSeasonGames(year || undefined);
  const table = useMemo(() => (games ? offDefTable(games) : null), [games]);
  const r = table?.[norm(club)];
  return r && r.of >= 8 && r.gp >= 1 ? r : null;
};
