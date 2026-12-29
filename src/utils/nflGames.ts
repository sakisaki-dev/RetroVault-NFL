import { useEffect, useMemo, useState } from 'react';
import { dataResponse } from '@/utils/dataStore';
import { getLiveLayer, useLiveLayer, useLiveSettled } from '@/utils/liveLayer';
import { preloadChunks } from '@/utils/lazyRetry';
import { overlayGame } from '@/utils/liveOverlay';
import { holdIdle } from '@/utils/quiet';

/**
 * NFL edition: the Game page's data. Everything is lazy and per season (public/data/nfl/game/<year>.json, built by
 * scripts/nfl/game_detail.py, about 1 MB a season): a season's file loads when a game of that season is opened or
 * previewed, the id index (ids.json, 230 KB) when a page needs to link a game, sb.json (every Super Bowl's id) for
 * the team page's strips. Nothing here is in a startup file.
 */

export interface RawSeason {
  v: number;
  season: number;
  pc: string[];
  tc: string[];
  p: [name: string, gsis: string][];
  g: RawGame[];
}
interface RawGame {
  id: string;
  w: number;
  t: string;
  d: string;
  tm?: string;
  a: string;
  h: string;
  as?: number;
  hs?: number;
  ot?: number;
  sp?: number;
  tl?: number;
  ml?: [number, number];
  roof?: string;
  surf?: string;
  temp?: number;
  wind?: number;
  ac?: string;
  hc?: string;
  aq?: string;
  hq?: string;
  ref?: string;
  sd?: string;
  ar?: number;
  hr?: number;
  ts?: ([] | (number | null)[] | null)[];
  r?: [number, 0 | 1, string, number[]][];
}

export type Stat = Record<string, number>;
export interface GamePlayer {
  name: string;
  gsis: string;
  /** nflverse position (OT, DE, FS...) */
  pos: string;
  /** 0 = away, 1 = home */
  side: 0 | 1;
  s: Stat;
}
export interface GameDetail {
  id: string;
  season: number;
  week: number;
  /** REG, WC, DIV, CON, SB */
  type: string;
  date: string;
  time?: string;
  away: string;
  home: string;
  awayScore?: number;
  homeScore?: number;
  ot: boolean;
  spread?: number;
  total?: number;
  moneyline?: [number, number];
  roof?: string;
  surface?: string;
  temp?: number;
  wind?: number;
  awayCoach?: string;
  homeCoach?: string;
  awayQb?: string;
  homeQb?: string;
  referee?: string;
  stadium?: string;
  rest: [number | undefined, number | undefined];
  /** team stat lines, [away, home] (null when the year has none) */
  team: [Stat, Stat] | null;
  players: GamePlayer[];
  /** the score and box score come from ESPN (the live layer) until the site's own data has the game */
  provisional?: boolean;
}

const decode = (raw: RawSeason, g: RawGame): GameDetail => {
  const team = g.ts && g.ts[0] && g.ts[1] ? ([0, 1].map((i) => Object.fromEntries(raw.tc.map((c, k) => [c, (g.ts![i] as number[])[k] ?? 0]))) as [Stat, Stat]) : null;
  return {
    id: g.id,
    season: raw.season,
    week: g.w,
    type: g.t,
    date: g.d,
    time: g.tm,
    away: g.a,
    home: g.h,
    awayScore: g.as,
    homeScore: g.hs,
    ot: !!g.ot,
    spread: g.sp,
    total: g.tl,
    moneyline: g.ml,
    roof: g.roof,
    surface: g.surf,
    temp: g.temp,
    wind: g.wind,
    awayCoach: g.ac,
    homeCoach: g.hc,
    awayQb: g.aq,
    homeQb: g.hq,
    referee: g.ref,
    stadium: g.sd,
    rest: [g.ar, g.hr],
    team,
    players: (g.r ?? []).map(([pi, side, pos, pairs]) => {
      const s: Stat = {};
      for (let i = 0; i < pairs.length; i += 2) s[raw.pc[pairs[i]]] = pairs[i + 1];
      return { name: raw.p[pi][0], gsis: raw.p[pi][1], pos, side, s };
    }),
  };
};

const base = () => `${import.meta.env.BASE_URL}data/nfl/game/`;
const seasons = new Map<number, Promise<Map<string, GameDetail> | null>>();
/** Seasons already in memory: a page opened from one that loaded it (Season to a game) draws its first frame from here, no loader. */
const ready = new Map<number, Map<string, GameDetail>>();
/** A season's games by id (memoised). */
export const loadStaticGameSeason = (year: number): Promise<Map<string, GameDetail> | null> => {
  let p = seasons.get(year);
  if (!p) {
    p = dataResponse(`data/nfl/game/${year}.json`)
      .then((r) => (r.ok ? (r.json() as Promise<RawSeason>) : null))
      .then((raw) => (raw ? new Map(raw.g.map((g) => [g.id, decode(raw, g)])) : null))
      .catch(() => null);
    seasons.set(year, p);
    // a failed read is never kept: the next ask fetches again
    void p.then((m) => (m ? ready.set(year, m) : seasons.get(year) === p && seasons.delete(year)));
  }
  return p;
};

/**
 * A season's games with the live layer's finals folded in as they stand when asked (a one-shot read: club sheets, screensaver
 * scenes). Pages that stay open use useGameDetail / useSeasonGames, which follow the layer.
 */
export const loadGameSeason = (year: number): Promise<Map<string, GameDetail> | null> =>
  loadStaticGameSeason(year).then((m) => {
    const layer = getLiveLayer();
    return m && layer.games.length ? new Map([...m].map(([id, g]) => [id, overlayGame(g, layer)])) : m;
  });

/** A game id is "<season>_<week>_<away>_<home>" */
export const yearOfGame = (id: string): number => Number(id.slice(0, 4));

const DAY_MS = 864e5;
/** A game the static file has no score for although it should be over: only the live layer can say how it ended. */
const awaitsLive = (g: GameDetail) => g.awayScore === undefined && Date.parse(g.date) < Date.now() + DAY_MS;

/** undefined while loading (the live layer's first answer included, for a game that should be over), null when the game isn't in the data. */
export const useGameDetail = (id: string | undefined): GameDetail | null | undefined => {
  const base = useStaticGameDetail(id);
  const layer = useLiveLayer();
  const settled = useLiveSettled();
  return useMemo(() => (base ? (!settled && awaitsLive(base) ? undefined : overlayGame(base, layer)) : base), [base, layer, settled]);
};
/** A season's file, asked again (up to 3 tries, a growing pause) before a page may say it failed: undefined-then-null never flashes an error. */
const loadSeasonRetry = async (year: number, alive: () => boolean) => {
  let m = await loadStaticGameSeason(year);
  for (let i = 1; !m && i < 3 && alive(); i++) {
    await new Promise((r) => window.setTimeout(r, 700 * i));
    if (alive()) m = await loadStaticGameSeason(year);
  }
  return m;
};
const useStaticGameDetail = (id: string | undefined): GameDetail | null | undefined => {
  const [v, setV] = useState<{ id: string; g: GameDetail | null } | null>(() => {
    const m = id ? ready.get(yearOfGame(id)) : undefined;
    return id && m ? { id, g: m.get(id) ?? null } : null;
  });
  useEffect(() => {
    if (!id) return;
    let live = true;
    void loadSeasonRetry(yearOfGame(id), () => live).then((m) => live && setV({ id, g: m?.get(id) ?? null }));
    return () => {
      live = false;
    };
  }, [id]);
  if (!id) return null;
  if (v && v.id === id) return v.g;
  const m = ready.get(yearOfGame(id));
  return m ? m.get(id) ?? null : undefined;
};

/** Every game of one season, in date order (undefined while loading). */
export const useSeasonGames = (year: number | undefined): GameDetail[] | null | undefined => {
  const base = useStaticSeasonGames(year);
  const layer = useLiveLayer();
  const settled = useLiveSettled();
  return useMemo(() => {
    if (base && !settled && base.some(awaitsLive)) return undefined;
    return base && layer.games.length ? base.map((g) => overlayGame(g, layer)) : base;
  }, [base, layer, settled]);
};
const useStaticSeasonGames = (year: number | undefined): GameDetail[] | null | undefined => {
  const [v, setV] = useState<{ year: number; g: GameDetail[] | null } | null>(() => {
    const m = year ? ready.get(year) : undefined;
    return year && m ? { year, g: [...m.values()] } : null;
  });
  useEffect(() => {
    if (!year) return;
    let live = true;
    void loadSeasonRetry(year, () => live).then((m) => live && setV({ year, g: m ? [...m.values()] : null }));
    return () => {
      live = false;
    };
  }, [year]);
  if (!year) return null;
  if (v && v.year === year) return v.g;
  const m = ready.get(year);
  return m ? [...m.values()] : undefined;
};

/* ---------- ids: the Season page's cards and the team page's strips find a game's id ---------- */

export type GameIds = Record<string, Record<string, string>>;
let idsJob: Promise<GameIds | null> | null = null;
export const loadGameIds = (): Promise<GameIds | null> => {
  idsJob ??= dataResponse('data/nfl/game/ids.json')
    .then((r) => (r.ok ? (r.json() as Promise<GameIds>) : null))
    .catch(() => null);
  const job = idsJob;
  void job.then((v) => v || (idsJob === job && (idsJob = null)));
  return job;
};
export const useGameIds = (on = true): GameIds | null => {
  const [ids, setIds] = useState<GameIds | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void loadGameIds().then((v) => live && setIds(v));
    return () => {
      live = false;
    };
  }, [on]);
  return ids;
};
/** A regular-season game's id (abbreviations as schedule.json). */
export const regularGameId = (ids: GameIds | null, year: string | number, week: number, away: string, home: string) => ids?.[String(year)]?.[`${week}-${away}-${home}`];
/** A playoff game's id (the pair is unique in a postseason). */
export const playoffGameId = (ids: GameIds | null, year: string | number, away: string, home: string) => ids?.[String(year)]?.[`p-${away}-${home}`];
/** The last game a club played in a season: its playoff exit, else its final regular-season week. */
export const lastGameIdOf = (ids: GameIds | null, year: string | number, abbr: string): string | undefined => {
  const m = ids?.[String(year)];
  if (!m) return undefined;
  let best: { w: number; id: string } | undefined;
  for (const [k, id] of Object.entries(m)) {
    if (k.startsWith('p-')) continue;
    const [w, a, h] = k.split('-');
    if (a !== abbr && h !== abbr) continue;
    if (!best || Number(w) > best.w) best = { w: Number(w), id };
  }
  return best?.id;
};

let sbJob: Promise<Record<string, string>> | null = null;
export const loadSuperBowlIds = (): Promise<Record<string, string>> => {
  sbJob ??= dataResponse('data/nfl/game/sb.json')
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
    .catch(() => ({}));
  const job = sbJob;
  void job.then((v) => Object.keys(v).length || (sbJob === job && (sbJob = null)));
  return job;
};
export const useSuperBowlIds = (): Record<string, string> | null => {
  const [v, setV] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    let live = true;
    void loadSuperBowlIds().then((x) => live && setV(x));
    return () => {
      live = false;
    };
  }, []);
  return v;
};

/** The hash that opens a game (Stats › Game). */
export const gameHash = (id: string) => `#stats/game?id=${encodeURIComponent(id)}`;
/**
 * The page a game was opened from (UX audit 4.2 A, owner: "remember where u came from for the season nav"): a game opened
 * from Season keeps Season lit in the dock, drops the Stats sub-bar and offers "Season" as its way back. Kept for the tab
 * (sessionStorage), keyed to the game; a game opened from Stats, or straight from a link, stays under Stats.
 */
const FROM_KEY = 'rv-game-from';
const tabOfHash = (h: string) => {
  const m = /^#\/?([a-z]+)/i.exec(h);
  const t = m?.[1]?.toLowerCase() ?? '';
  return t === 'stats' ? 'career' : t === 'arcade' ? 'games' : t || null;
};
export const gameOrigin = (id?: string | null): string | null => {
  if (!id) return null;
  try {
    const v = JSON.parse(sessionStorage.getItem(FROM_KEY) ?? 'null') as { id: string; from: string } | null;
    return v && v.id === id ? v.from : null;
  } catch {
    return null;
  }
};
/** The game in the hash (#stats/game?id=…), if the page is a game */
export const hashGameId = (): string | null => {
  const h = window.location.hash;
  if (!/^#\/?stats\/game\b/i.test(h)) return null;
  return new URLSearchParams(h.split('?')[1] ?? '').get('id');
};
/** Opens the Game page from anywhere. */
export const openGame = (id: string) => {
  const from = tabOfHash(window.location.hash);
  try {
    if (from && from !== 'career') sessionStorage.setItem(FROM_KEY, JSON.stringify({ id, from }));
    else sessionStorage.removeItem(FROM_KEY);
  } catch {
    /* private mode: the game sits under Stats */
  }
  // the Stats page and the game's chunk first: a tap before the idle prefetch is done waits a beat on the page it is on, not on a blank
  // and the season's file, for at most 150 ms more (it started loading at the press, utils/hero.ts): the page then opens on
  // its header and first section instead of a loader. The wait is here, before the route commits, never inside a View Transition.
  // background warm-ups (the Team Lab's benches, the jersey index) wait while the game opens: a slice of one landed in the
  // tap's frames and held the page back by up to a second on a slow phone
  const release = holdIdle();
  window.setTimeout(release, 1500);
  const data = Promise.race([loadStaticGameSeason(yearOfGame(id)).then(() => undefined, () => undefined), new Promise<void>((r) => window.setTimeout(r, 150))]);
  void preloadChunks(['career', 'game'])
    .then(() => data)
    .then(() => {
      window.location.hash = gameHash(id);
    });
};

export const ROUND_NAME: Record<string, string> = { REG: 'Regular season', WC: 'Wild Card', DIV: 'Divisional round', CON: 'Conference championship', SB: 'Super Bowl' };
