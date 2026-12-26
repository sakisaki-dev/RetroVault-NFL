import { useCallback, useEffect, useMemo, useState } from 'react';
import { findNFLTeam } from '@/utils/nflTeams';
import { useSeasonRoster } from '@/utils/clubFaces';
import { useInjuryList } from '@/utils/injuries';
import { ESPN_TEAM_ID } from '@/utils/espnNews';
import { useEspnIds } from '@/utils/espnArticle';
import type { useThisSeasonAll } from '@/utils/thisSeason';
import type { Lead } from './leads';

const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

/**
 * ESPN's live depth chart for one club, asked by the browser when a pre-game page opens (owner: "can the depth chart refresh
 * closer to kickoff? without daily job?"). The bundled depth_charts.json is a once-a-day snapshot; ESPN's core API (CORS
 * open) carries the chart as it stands now, so a starter named an hour before kickoff shows. Returns the rank-1 QB's ESPN
 * athlete id. Cached for 5 minutes a club; any failure leaves the bundled snapshot in charge.
 */
const CORE = 'https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons/';
const LIVE_TTL = 5 * 60_000;
const liveQb = new Map<string, { at: number; job: Promise<string | null> }>();
const fetchLiveQb = (season: number, club: string): Promise<string | null> => {
  const id = ESPN_TEAM_ID[findNFLTeam(club)?.name ?? ''];
  if (!id) return Promise.resolve(null);
  const k = `${season}:${club}`;
  const hit = liveQb.get(k);
  if (hit && Date.now() - hit.at < LIVE_TTL) return hit.job;
  type Slot = { athletes?: { rank?: number; athlete?: { $ref?: string } }[] };
  const job = fetch(`${CORE}${season}/teams/${id}/depthcharts`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { items?: { positions?: Record<string, Slot> }[] } | null) => {
      const qb = (d?.items ?? []).map((f) => f.positions?.qb).find((x) => x?.athletes?.length);
      const top = [...(qb?.athletes ?? [])].sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))[0];
      return top?.athlete?.$ref?.match(/athletes\/(\d+)/)?.[1] ?? null;
    })
    .catch(() => null);
  liveQb.set(k, { at: Date.now(), job });
  return job;
};

/** The live QB1 (site key) for each of the given clubs, where ESPN answers and the player is known to the site */
const useLiveQb1 = (season: number | undefined, clubs: string[]): Record<string, string> => {
  const ids = useEspnIds();
  const [live, setLive] = useState<Record<string, string>>({});
  const key = clubs.join(',');
  useEffect(() => {
    if (!season || !ids || !key) return;
    let alive = true;
    void Promise.all(key.split(',').map((c) => fetchLiveQb(season, c).then((espn) => [c, espn ? ids[espn] : undefined] as const))).then((rows) => {
      if (!alive) return;
      const out: Record<string, string> = {};
      rows.forEach(([c, k]) => k && (out[c] = k));
      setLive(out);
    });
    return () => void (alive = false);
  }, [season, ids, key]);
  return live;
};

/**
 * Each club's leaders with the current starter at QB. Owner: "isn't it tommy devito?", and later "it shows daniel jones but
 * should be anthony richardson": the passer shown is the depth chart's QB1 (the club's starter now), not the season's
 * passing leader, when the two differ. A player listed Out or on IR is dropped ("it says players to watch for drake maye
 * but he's out"). One rule for every pre-game figure: players to watch, sky line-up, matchup art and the stadium turf.
 */
export const useStarterFit = (season: number | undefined, raw: ReturnType<typeof useThisSeasonAll>, clubs: string[] = []) => {
  const snap = (useSeasonRoster(season) as { qb1?: Record<string, string> } | null | undefined)?.qb1;
  // only the season in progress has a live chart (raw is this season's lines)
  const live = useLiveQb1(raw && raw.season === season ? season : undefined, clubs);
  const qb1 = useMemo(() => (snap ? { ...snap, ...live } : live), [snap, live]);
  const inj = useInjuryList();
  const sidelined = useMemo(() => new Set((inj?.entries ?? []).filter((e) => e.code === 'Out' || e.code === 'IR').map((e) => e.key)), [inj]);
  const starterOf = useCallback((club: string): Lead | undefined => {
    const k = qb1?.[club];
    if (!k || sidelined.has(k)) return undefined;
    const p = raw?.p[k];
    // a starter named today (live chart) may have no passing line yet this season: he still starts, at 0 yds
    if (p ? norm(p.c) !== club : live[club] !== k) return undefined;
    const st = p?.s.find((x) => x[0] === 'Pass yds');
    if (!st && live[club] !== k) return undefined;
    return { label: 'Passing', key: k, value: st?.[1] ?? 0, unit: 'yds', rank: st?.[2] ?? null, of: st?.[3] ?? null };
  }, [qb1, live, raw, sidelined]);
  const fit = useCallback((ls: Lead[], club: string): Lead[] => {
    const ok = ls.filter((l) => !sidelined.has(l.key));
    const st = starterOf(club);
    return st ? [st, ...ok.filter((l) => l.label !== 'Passing' && l.key !== st.key)] : ok;
  }, [sidelined, starterOf]);
  return { fit, sidelined };
};
