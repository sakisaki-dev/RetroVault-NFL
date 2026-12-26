import { useCallback, useMemo } from 'react';
import { findNFLTeam } from '@/utils/nflTeams';
import { useSeasonRoster } from '@/utils/clubFaces';
import { useInjuryList } from '@/utils/injuries';
import type { useThisSeasonAll } from '@/utils/thisSeason';
import type { Lead } from './leads';

const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

/**
 * Each club's leaders with the current starter at QB. Owner: "isn't it tommy devito?", and later "it shows daniel jones but
 * should be anthony richardson": the passer shown is the depth chart's QB1 (the club's starter now), not the season's
 * passing leader, when the two differ. A player listed Out or on IR is dropped ("it says players to watch for drake maye
 * but he's out"). One rule for every pre-game figure: players to watch, sky line-up, matchup art and the stadium turf.
 */
export const useStarterFit = (season: number | undefined, raw: ReturnType<typeof useThisSeasonAll>) => {
  const qb1 = (useSeasonRoster(season) as { qb1?: Record<string, string> } | null | undefined)?.qb1;
  const inj = useInjuryList();
  const sidelined = useMemo(() => new Set((inj?.entries ?? []).filter((e) => e.code === 'Out' || e.code === 'IR').map((e) => e.key)), [inj]);
  const starterOf = useCallback((club: string): Lead | undefined => {
    const k = qb1?.[club];
    const p = k ? raw?.p[k] : undefined;
    const st = p && norm(p.c) === club && !sidelined.has(k!) ? p.s.find((x) => x[0] === 'Pass yds') : undefined;
    return st ? { label: 'Passing', key: k!, value: st[1], unit: 'yds', rank: st[2], of: st[3] } : undefined;
  }, [qb1, raw, sidelined]);
  const fit = useCallback((ls: Lead[], club: string): Lead[] => {
    const ok = ls.filter((l) => !sidelined.has(l.key));
    const st = starterOf(club);
    return st ? [st, ...ok.filter((l) => l.label !== 'Passing' && l.key !== st.key)] : ok;
  }, [sidelined, starterOf]);
  return { fit, sidelined };
};
