import { useEffect, useMemo, useState } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { dataJson } from '@/utils/dataStore';
import { loadDraftFile, type DraftFile } from '@/utils/draftInfo';
import { getStints, loadExtrasHistory, usePlayerExtras } from '@/utils/playerExtras';
import { clubName, STATS, type GolfPlayer, type SeasonBook } from './course';

/** Seasons a hole may play (clubseason files; the season in progress stays out so a day's holes never move) */
export const SEASON_YEARS = Array.from({ length: 2025 - 1999 + 1 }, (_, i) => 1999 + i);

interface ClubSeasonFile {
  clubs: Record<string, ({ k: string } & Record<string, unknown>)[]>;
}
const seasonJobs = new Map<number, Promise<SeasonBook | null>>();
/** One season's lines by player key (clubseason/<y>.json), cached */
export const loadSeason = (y: number): Promise<SeasonBook | null> => {
  let job = seasonJobs.get(y);
  if (!job) {
    job = dataJson<ClubSeasonFile>(`data/nfl/clubseason/${y}.json`).then((j) => {
      if (!j?.clubs) return null;
      const book: SeasonBook = new Map();
      for (const [club, rows] of Object.entries(j.clubs)) {
        for (const r of rows) {
          const e = book.get(r.k) ?? { clubs: [], v: {} };
          e.clubs.push(clubName(club));
          for (const s of STATS) {
            const n = s.season ? r[s.season] : undefined;
            if (typeof n === 'number') e.v[s.id] = (e.v[s.id] ?? 0) + n;
          }
          book.set(r.k, e);
        }
      }
      return book;
    });
    seasonJobs.set(y, job);
  }
  return job;
};

/**
 * The course's players: every league player (never a real legend) with his career totals, college, draft line,
 * franchises and debut. Null until the league, the career stints and draft.json are in.
 */
export const useGolfPlayers = (): GolfPlayer[] | null => {
  const { getAllPlayers, dataVersion } = useLeague();
  const extras = usePlayerExtras();
  const [draft, setDraft] = useState<DraftFile | null | undefined>(undefined);
  const [historyIn, setHistoryIn] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([loadDraftFile(), loadExtrasHistory()]).then(([d]) => {
      if (!live) return;
      setDraft(d);
      setHistoryIn(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return useMemo(() => {
    const league = getAllPlayers().filter((p) => !p.isRealLegend);
    if (!historyIn || draft === undefined || league.length < 50) return null;
    return league.map((p): GolfPlayer => {
      const key = `${p.position}:${p.name}`;
      const st = getStints(extras, p.name)?.stints ?? [];
      const d = draft?.p[key];
      const v: Record<string, number> = {};
      STATS.forEach((s) => {
        if (s.career) v[s.id] = s.career(p);
      });
      const drafted = !!d && d.length > 1 && d[2] != null;
      return {
        key,
        name: p.name,
        pos: p.position,
        p,
        v,
        college: d?.[0] ?? null,
        round: d ? (drafted ? (d[2] as number) : 0) : null,
        draftYear: d?.[1] ?? null,
        clubs: [...new Set(st.map((s) => clubName(s.team)))],
        debut: st.length ? Math.min(...st.map((s) => s.from)) : d?.[1] ?? null,
        awards: (p.mvp || 0) + (p.opoy || 0) + (p.roty || 0) + (p.sbmvp || 0),
        rings: p.rings || 0,
        active: p.status === 'Active',
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion, extras, draft, historyIn]);
};
