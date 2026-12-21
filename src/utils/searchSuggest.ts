import { useMemo } from 'react';
import type { Player } from '@/types/player';
import { IS_NFL } from '@/config/edition';
import { findNFLTeam } from '@/utils/nflTeams';
import { useUpcoming } from '@/utils/seasonLive';
import { useLiveLayer } from '@/utils/liveLayer';
import { useSeasonLeaders } from '@/utils/seasonLeaders';
import { DAY_SHORT, MON_SHORT, kickPT, ptDayKey, ptParts } from '@/utils/tz';

/**
 * What the search shows before anything is typed (NFL): the stars of the clubs playing today (or the next game day),
 * and the latest week's best games. Rules over the schedule and the season boards, nothing written by hand.
 */
export interface SuggestGroup {
  id: 'today' | 'hot';
  label: string;
  players: Player[];
}

const ROWS = 4;
const SKILL = new Set(['QB', 'RB', 'WR', 'TE']);

export const useSearchSuggestions = (league: Player[], ovrMap: Map<string, number>, on = true): SuggestGroup[] => {
  const up = useUpcoming();
  const live = useLiveLayer();
  const leaders = useSeasonLeaders();
  return useMemo(() => {
    if (!IS_NFL || !on || !league.length) return [];
    const out: SuggestGroup[] = [];
    const today = ptDayKey();
    const key = (p: Player) => `${p.position}:${p.name}`;
    const ovrOf = (p: Player) => ovrMap.get(key(p)) ?? 0;

    // games by Pacific day: the schedule's unplayed games plus any in progress now
    const byDay = new Map<string, { away: string; home: string; ms: number }[]>();
    const add = (ymd: string, away: string, home: string, ms: number) => {
      const l = byDay.get(ymd) ?? [];
      if (!l.some((g) => g.away === away && g.home === home)) l.push({ away, home, ms });
      byDay.set(ymd, l);
    };
    (up?.games ?? []).forEach((g) => {
      const k = kickPT(g.date, g.time);
      add(k.ymd, g.away, g.home, k.ms);
    });
    live.games.filter((g) => g.state === 'in').forEach((g) => add(today, g.away, g.home, Date.now()));
    const days = [...byDay.keys()].filter((d) => d >= today).sort();
    const day = days[0];
    if (day) {
      const games = byDay.get(day)!;
      const clubs = new Set(games.flatMap((g) => [findNFLTeam(g.away)?.id, findNFLTeam(g.home)?.id]).filter((x): x is string => !!x));
      const best = new Map<string, Player>();
      league
        .filter((p) => p.status === 'Active' && !p.isRealLegend && SKILL.has(p.position))
        .forEach((p) => {
          const id = findNFLTeam(p.team)?.id;
          if (!id || !clubs.has(id)) return;
          const cur = best.get(id);
          if (!cur || ovrOf(p) > ovrOf(cur)) best.set(id, p);
        });
      const players = [...best.values()].sort((a, b) => ovrOf(b) - ovrOf(a)).slice(0, ROWS);
      if (players.length) {
        const first = games[0];
        const evening = games.every((g) => ptParts(g.ms).h >= 17);
        const when =
          day === today
            ? games.length === 1
              ? `${evening ? 'Tonight' : 'Today'} · ${first.away} at ${first.home}`
              : `${evening ? 'Playing tonight' : 'Playing today'} · ${games.length} games`
            : (() => {
                const [, mo, d] = day.split('-').map(Number);
                const dow = new Date(Date.UTC(+day.slice(0, 4), mo - 1, d, 12)).getUTCDay();
                return `Next up · ${DAY_SHORT[dow]} ${MON_SHORT[mo - 1]} ${d}`;
              })();
        out.push({ id: 'today', label: when, players });
      }
    }

    // the latest week's best games (the Season page's players of the week)
    if (leaders?.potw) {
      const byKey = new Map(league.map((p) => [key(p), p]));
      const rows = [...leaders.potw.offense, ...leaders.potw.defense.filter((r) => r[3] > 0)].sort((a, b) => b[3] - a[3]);
      const players = rows.map((r) => byKey.get(r[0])).filter((p): p is Player => !!p).slice(0, ROWS);
      if (players.length) out.push({ id: 'hot', label: `Hot this week · Week ${leaders.potw.week}`, players });
    }
    return out;
  }, [league, ovrMap, on, up, live, leaders]);
};
