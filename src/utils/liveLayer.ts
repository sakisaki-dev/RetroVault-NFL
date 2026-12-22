import { useSyncExternalStore } from 'react';
import { IS_NFL } from '@/config/edition';
import { dataJson } from '@/utils/dataStore';
import { displayName } from '@/utils/displayName';
import type { Stat } from '@/utils/nflGames';
import { ptYear } from '@/utils/tz';

/**
 * NFL edition: the provisional live layer. The site's data files are rebuilt by GitHub Actions (nflverse publishes an hour or
 * more after a game), so the browser asks ESPN itself, on every page load, whenever the app comes back to the foreground
 * (at most once a minute) and every 30 s while a game is live. One shared refresh (this file) reads, all with CORS open:
 *   scoreboard (+ the weeks the static data has no score for)   -> which games are in progress or final
 *   summary?event=<id>   box scores, only for games the static data does not hold a score for (finals cached per session)
 *   injuries             -> overrides injuries.json (utils/injuries.ts)
 *   standings            -> overrides the Season page's standings rows (utils/schedule.ts)
 * Folded in by the pure functions of liveOverlay.ts: game page (nflGames.ts), a player's game log (gameLogs.ts, so the
 * Deep Dive's season-by-season table and career sums), this-season lines and ranks (thisSeason.ts).
 *
 * NEVER DOUBLE COUNT: a provisional game is matched to the site's game (same clubs, date within 3 days); the moment the static
 * season file holds a score for it, it is dropped (`gameId` is the static id, and a game log row is added only when its `game`
 * column lacks that id). Nothing is invented: a field ESPN does not give stays the static value (or is simply absent).
 * Any failure keeps what was there; with no network the site is exactly the static data.
 */
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/';
const STANDINGS = 'https://site.api.espn.com/apis/v2/sports/football/nfl/standings';
const LIVE_MS = 30_000;
const FOCUS_MIN_MS = 60_000;

const SITE_ABBR: Record<string, string> = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX', OAK: 'LV' };
export const siteAbbr = (a: string) => SITE_ABBR[a] ?? a;
const arr = <T,>(x: T[] | undefined | null): T[] => (Array.isArray(x) ? x : []);
const num = (x: unknown): number => {
  const n = parseFloat(String(x));
  return Number.isNaN(n) ? 0 : n;
};

export interface ProvPlayer {
  /** the site key ("QB:Kirk Cousins"), or null when ESPN's id is not in espn_ids.json */
  key: string | null;
  name: string;
  /** site position of the key, else inferred from the lines */
  pos: string;
  side: 0 | 1;
  s: Stat;
}
export interface ProvGame {
  espnId: string;
  /** the site's own id for the game (nflverse "2026_13_KC_LA") */
  gameId: string;
  season: number;
  week: number;
  type: string;
  date: string;
  /** clubs as the site's data spells them (LAR, WAS) */
  away: string;
  home: string;
  awayScore: number;
  homeScore: number;
  ot: boolean;
  state: 'in' | 'post';
  players: ProvPlayer[];
  team: [Stat, Stat] | null;
}
export interface ProvStanding {
  w: number;
  l: number;
  t: number;
  pf: number;
  pa: number;
  streak: string;
  home: string;
  away: string;
}
export type InjuryCode = 'IR' | 'Out' | 'Doubtful' | 'Questionable';
export interface LiveLayer {
  season: number;
  games: ProvGame[];
  injuries: Record<string, [InjuryCode, string]> | null;
  standings: Record<string, ProvStanding> | null;
  /** QBs with a provisional game: [completions, attempts] already in the static game file this season (for Cmp %) */
  qbBase: Record<string, [number, number]> | null;
  /** clubs whose next game in thisseason.json is already final on ESPN: their real next game (nflverse spelling, as the file) */
  next: Record<string, { opp: string; home: boolean; week: number; date: string; time: string }> | null;
  /** when the games below were last read from ESPN, only set while they come from this browser's saved copy (ESPN unreachable) */
  asOf: number;
  updated: number;
}
const EMPTY: LiveLayer = { season: 0, games: [], injuries: null, standings: null, qbBase: null, next: null, asOf: 0, updated: 0 };
let layer: LiveLayer = EMPTY;
const listeners = new Set<() => void>();

/** Slices keep their identity unless their content changed, so a poll that finds nothing new re-renders nobody. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const publish = (next: Partial<LiveLayer>) => {
  const merged = { ...layer };
  let changed = false;
  (Object.keys(next) as (keyof LiveLayer)[]).forEach((k) => {
    if (k === 'updated') return;
    if (!same(layer[k], next[k])) {
      (merged as Record<string, unknown>)[k] = next[k];
      changed = true;
    }
  });
  if (!changed) return;
  merged.updated = Date.now();
  layer = merged;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getLiveLayer = () => layer;

/**
 * Has the first ESPN read finished (answered, failed, or taken over 5 s)? Pages showing a game the static data has no score
 * for wait on it, so a final never first paints as upcoming. Always true off the NFL edition.
 */
let settled = !IS_NFL;
const settleNow = () => {
  if (settled) return;
  settled = true;
  listeners.forEach((l) => l());
};
export const liveSettled = () => settled;
export const useLiveSettled = (): boolean => useSyncExternalStore(subscribe, () => settled, () => true);
/** The layer, or one slice of it (a slice keeps its identity while unchanged). Off the NFL edition: empty. */
export const useLiveLayer = (): LiveLayer => useSyncExternalStore(subscribe, () => layer, () => EMPTY);
export function useLiveSlice<K extends keyof LiveLayer>(k: K): LiveLayer[K] {
  return useSyncExternalStore(subscribe, () => layer[k], () => EMPTY[k]);
}

/* ---------------- ESPN -> provisional numbers ---------------- */

const getJson = async (url: string) => {
  // no custom headers: they would force a CORS preflight ESPN does not answer
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
};

const add = (s: Stat, k: string, v: number) => {
  if (Number.isFinite(v)) s[k] = (s[k] ?? 0) + v;
};
const split = (v: string, sep: string): [number, number] => {
  const [a, b] = String(v).split(sep);
  return [num(a), num(b)];
};

/** One ESPN box-score category row -> the nflverse columns the site uses (only what ESPN gives) */
const fold = (cat: string, keys: string[], vals: string[], s: Stat) => {
  const v = (k: string) => vals[keys.indexOf(k)];
  const has = (k: string) => keys.indexOf(k) >= 0;
  switch (cat) {
    case 'passing': {
      const [c, a] = split(v('completions/passingAttempts'), '/');
      add(s, 'completions', c);
      add(s, 'attempts', a);
      add(s, 'passing_yards', num(v('passingYards')));
      add(s, 'passing_tds', num(v('passingTouchdowns')));
      add(s, 'passing_interceptions', num(v('interceptions')));
      const [sk, yl] = split(v('sacks-sackYardsLost'), '-');
      add(s, 'sacks_suffered', sk);
      add(s, 'sack_yards_lost', yl);
      break;
    }
    case 'rushing':
      add(s, 'carries', num(v('rushingAttempts')));
      add(s, 'rushing_yards', num(v('rushingYards')));
      add(s, 'rushing_tds', num(v('rushingTouchdowns')));
      break;
    case 'receiving':
      add(s, 'receptions', num(v('receptions')));
      add(s, 'receiving_yards', num(v('receivingYards')));
      add(s, 'receiving_tds', num(v('receivingTouchdowns')));
      if (has('receivingTargets')) add(s, 'targets', num(v('receivingTargets')));
      break;
    case 'fumbles':
      add(s, 'fumbles_lost_total', num(v('fumblesLost')));
      break;
    case 'defensive': {
      const solo = num(v('soloTackles'));
      add(s, 'def_tackles_solo', solo);
      add(s, 'def_tackle_assists', Math.max(0, num(v('totalTackles')) - solo));
      add(s, 'def_sacks', num(v('sacks')));
      add(s, 'def_tackles_for_loss', num(v('tacklesForLoss')));
      add(s, 'def_pass_defended', num(v('passesDefended')));
      add(s, 'def_qb_hits', num(v('QBHits')));
      add(s, 'def_tds', num(v('defensiveTouchdowns')));
      break;
    }
    case 'interceptions':
      add(s, 'def_interceptions', num(v('interceptions')));
      // an interception returned for a score is usually already in "defensive"'s touchdowns: never add it twice
      if (num(v('interceptionTouchdowns')) > (s.def_tds ?? 0)) s.def_tds = num(v('interceptionTouchdowns'));
      break;
    case 'kickReturns':
      add(s, 'kickoff_returns', num(v('kickReturns')));
      add(s, 'kickoff_return_yards', num(v('kickReturnYards')));
      add(s, 'special_teams_tds', num(v('kickReturnTouchdowns')));
      break;
    case 'puntReturns':
      add(s, 'punt_returns', num(v('puntReturns')));
      add(s, 'punt_return_yards', num(v('puntReturnYards')));
      add(s, 'special_teams_tds', num(v('puntReturnTouchdowns')));
      break;
    case 'kicking': {
      const [fm, fa] = split(v('fieldGoalsMade/fieldGoalAttempts'), '/');
      const [pm, pa] = split(v('extraPointsMade/extraPointAttempts'), '/');
      add(s, 'fg_made', fm);
      add(s, 'fg_att', fa);
      add(s, 'pat_made', pm);
      add(s, 'pat_att', pa);
      s.fg_long = Math.max(s.fg_long ?? 0, num(v('longFieldGoalMade')));
      break;
    }
    case 'punting':
      add(s, 'pt_att', num(v('punts')));
      add(s, 'pt_yards', num(v('puntYards')));
      break;
    default:
  }
};

/** PPR points the way nflverse scores them, from the fields ESPN gives (two-point conversions come from the play text) */
export const pprOf = (s: Stat) =>
  0.04 * (s.passing_yards ?? 0) + 4 * (s.passing_tds ?? 0) - 2 * (s.passing_interceptions ?? 0) + 0.1 * ((s.rushing_yards ?? 0) + (s.receiving_yards ?? 0)) +
  6 * ((s.rushing_tds ?? 0) + (s.receiving_tds ?? 0)) + (s.receptions ?? 0) - 2 * (s.fumbles_lost_total ?? 0) +
  6 * (s.special_teams_tds ?? 0) + 2 * ((s.passing_2pt_conversions ?? 0) + (s.rushing_2pt_conversions ?? 0) + (s.receiving_2pt_conversions ?? 0));

const SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Two-point conversions from the play text ("TWO-POINT CONVERSION ATTEMPT. P.Mahomes pass to T.Kelce is complete. ATTEMPT SUCCEEDS."):
 * the box score has none. A name in the text ("P.Mahomes") is matched to exactly one player of the game, else the conversion is
 * left out (never guessed).
 */
const twoPoints = (d: any, players: ProvPlayer[]) => {
  const plays = [...arr<any>(d.drives?.previous), ...(d.drives?.current ? [d.drives.current] : [])].flatMap((x) => arr<any>(x.plays));
  const seen = new Set<string>();
  plays.forEach((pl) => {
    const text = String(pl.text ?? '');
    const at = text.indexOf('TWO-POINT CONVERSION ATTEMPT');
    if (at < 0 || !/ATTEMPT SUCCEEDS/.test(text) || seen.has(String(pl.id))) return;
    seen.add(String(pl.id));
    const seg = text.slice(at);
    const hits: { p: ProvPlayer; i: number }[] = [];
    players.forEach((p) => {
      const parts = p.name.trim().split(/\s+/);
      if (parts.length < 2) return;
      const last = parts.slice(1).join(' ').replace(SUFFIX, '');
      const m = new RegExp(`\\b${esc(parts[0][0])}\\.\\s?${esc(last)}\\b`).exec(seg);
      if (m) hits.push({ p, i: m.index });
    });
    hits.sort((a, b) => a.i - b.i);
    const pass = / pass /.test(seg);
    const toAt = seg.indexOf(' to ');
    const first = hits[0];
    const dupe = (h: { p: ProvPlayer; i: number } | undefined) => !h || hits.filter((x) => x.i === h.i).length !== 1;
    if (pass) {
      const rec = hits.find((h) => h.i > toAt);
      if (!dupe(first) && rec && !dupe(rec)) {
        add(first.p.s, 'passing_2pt_conversions', 1);
        add(rec.p.s, 'receiving_2pt_conversions', 1);
      }
    } else if (!dupe(first)) add(first.p.s, 'rushing_2pt_conversions', 1);
  });
};

/**
 * Field goals by distance from the play text ("Harrison Butker 52 Yd Field Goal ... is GOOD."): the box score gives only made and
 * attempted, and a kicker's points depend on the band. A kick is credited to exactly one kicker of the game (his name or "H.Butker" in
 * the text); whatever the text does not cover goes in the 0-39 band afterwards: the flat 3 per make, -1 per miss.
 */
const fgBand = (yd: number) => (yd < 20 ? '0_19' : yd < 30 ? '20_29' : yd < 40 ? '30_39' : yd < 50 ? '40_49' : yd < 60 ? '50_59' : '60_');
const fieldGoals = (d: any, players: ProvPlayer[]) => {
  const kickers = players.filter((p) => (p.s.fg_att ?? 0) > 0);
  if (!kickers.length) return;
  const plays = [...arr<any>(d.drives?.previous), ...(d.drives?.current ? [d.drives.current] : [])].flatMap((x) => arr<any>(x.plays));
  const seen = new Set<string>();
  plays.forEach((pl) => {
    const text = String(pl.text ?? '');
    const m = /(\d+)[\s-]*(?:yd|yard)s?\s+field goal/i.exec(text);
    if (!m || seen.has(String(pl.id))) return;
    const after = text.slice(m.index);
    const made = /\bis good\b/i.test(after);
    if (!made && !/\b(no good|missed|blocked)\b/i.test(after)) return;
    seen.add(String(pl.id));
    const head = text.slice(0, m.index);
    const hits = kickers.filter((p) => {
      const parts = p.name.trim().split(/\s+/);
      if (head.includes(p.name)) return true;
      if (parts.length < 2) return false;
      return new RegExp(`\\b${esc(parts[0][0])}\\.\\s?${esc(parts.slice(1).join(' ').replace(SUFFIX, ''))}\\b`).test(head);
    });
    if (hits.length !== 1) return;
    add(hits[0].s, `fg_${made ? 'made' : 'missed'}_${fgBand(Number(m[1]))}`, 1);
  });
  // a kick whose distance the text did not give (or whose kicker was ambiguous): the flat 3 for a make, -1 for a miss (0-39 band)
  kickers.forEach((p) => {
    const bandedMade = Object.keys(p.s).reduce((n, k) => n + (k.startsWith('fg_made_') ? p.s[k] : 0), 0);
    const bandedMiss = Object.keys(p.s).reduce((n, k) => n + (k.startsWith('fg_missed_') ? p.s[k] : 0), 0);
    const flatMade = (p.s.fg_made ?? 0) - bandedMade;
    const flatMiss = (p.s.fg_att ?? 0) - (p.s.fg_made ?? 0) - bandedMiss;
    if (flatMade > 0) add(p.s, 'fg_made_30_39', flatMade);
    if (flatMiss > 0) add(p.s, 'fg_missed_30_39', flatMiss);
  });
};

const SUM_KEYS = [
  'completions', 'attempts', 'passing_yards', 'passing_tds', 'passing_interceptions', 'sacks_suffered', 'sack_yards_lost', 'carries', 'rushing_yards', 'rushing_tds',
  'fumbles_lost_total', 'def_sacks', 'def_tackles_for_loss', 'def_qb_hits', 'def_interceptions', 'def_pass_defended', 'def_tds', 'fg_made', 'fg_att', 'pat_made', 'pat_att',
  'pt_att', 'pt_yards', 'punt_returns', 'punt_return_yards', 'kickoff_returns', 'kickoff_return_yards', 'special_teams_tds', 'targets',
];

/** ESPN's summary -> players and the two clubs' team lines (away first). Also read by the live view's own summary poll
 * (liveGames.ts normDetail), so the game page's player stats move with the play feed. */
export const normSummary = (d: any, ids: Record<string, string>) => {
  const comps = arr<any>(d.header?.competitions?.[0]?.competitors);
  const homeAbbr = siteAbbr(comps.find((c) => c.homeAway === 'home')?.team?.abbreviation ?? '');
  const sideOf = (abbr: string): 0 | 1 => (siteAbbr(abbr) === homeAbbr ? 1 : 0);
  const byId = new Map<string, ProvPlayer>();
  arr<any>(d.boxscore?.players).forEach((blk) => {
    const side = sideOf(blk.team?.abbreviation ?? '');
    arr<any>(blk.statistics).forEach((cat) => {
      const keys = arr<string>(cat.keys);
      arr<any>(cat.athletes).forEach((a) => {
        const id = String(a.athlete?.id ?? '');
        if (!id) return;
        let p = byId.get(id);
        if (!p) {
          const key = ids[id] ?? null;
          p = { key, name: String(a.athlete?.displayName ?? ''), pos: key ? key.split(':')[0] : '', side, s: {} };
          byId.set(id, p);
        }
        fold(String(cat.name), keys, arr<string>(a.stats), p.s);
      });
    });
  });
  twoPoints(d, [...byId.values()]);
  fieldGoals(d, [...byId.values()]);
  const players = [...byId.values()].map((p) => {
    if (!p.pos) p.pos = p.s.pt_att ? 'P' : p.s.attempts ? 'QB' : '';
    if (p.s.attempts || p.s.carries || p.s.receptions || p.s.targets) {
      const ppr = pprOf(p.s);
      if (Number.isFinite(ppr)) p.s.fantasy_points_ppr = Math.round(ppr * 100) / 100;
    }
    return p;
  });
  const lines: [Stat, Stat] = [{}, {}];
  players.forEach((p) => SUM_KEYS.forEach((k) => p.s[k] !== undefined && add(lines[p.side], k, p.s[k])));
  players.forEach((p) => {
    if (p.s.def_tackles_solo !== undefined) {
      add(lines[p.side], 'def_tackles_solo', p.s.def_tackles_solo);
      add(lines[p.side], 'def_tackle_assists', p.s.def_tackle_assists ?? 0);
    }
  });
  arr<any>(d.boxscore?.teams).forEach((t) => {
    const side = sideOf(t.team?.abbreviation ?? '');
    const m: Record<string, string> = {};
    arr<any>(t.statistics).forEach((x) => {
      if (x.name && !(x.name in m)) m[String(x.name)] = String(x.displayValue ?? '');
    });
    if (m.firstDownsPassing) lines[side].passing_first_downs = num(m.firstDownsPassing);
    if (m.firstDownsRushing) lines[side].rushing_first_downs = num(m.firstDownsRushing);
    if (m.totalPenaltiesYards) {
      const [n, y] = split(m.totalPenaltiesYards, '-');
      lines[side].penalties = n;
      lines[side].penalty_yards = y;
    }
  });
  const has = players.length > 0;
  return { players, team: has ? lines : null };
};

/* ---------------- the shared refresh ---------------- */

interface Row {
  id: string;
  state: 'pre' | 'in' | 'post';
  away: string;
  home: string;
  date: string;
  ot: boolean;
  as: number;
  hs: number;
}
const rowOf = (e: any): Row | null => {
  const c = arr<any>(e.competitions)[0];
  const st = (c?.status ?? e.status)?.type?.state;
  const a = arr<any>(c?.competitors).find((x) => x.homeAway === 'away');
  const h = arr<any>(c?.competitors).find((x) => x.homeAway === 'home');
  if (!a || !h || !st) return null;
  return {
    id: String(e.id),
    state: st,
    away: siteAbbr(a.team?.abbreviation ?? ''),
    home: siteAbbr(h.team?.abbreviation ?? ''),
    date: String(e.date ?? '').slice(0, 10),
    ot: ((c?.status ?? e.status)?.period ?? 0) > 4,
    as: num(a.score),
    hs: num(h.score),
  };
};
const dayMs = 86_400_000;
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 3 * dayMs;
const ESPN_WEEK: Record<string, [number, number]> = { REG: [2, 0], WC: [3, 1], DIV: [3, 2], CON: [3, 3], SB: [3, 5] };

let idsJob: Promise<Record<string, string>> | null = null;
let idsNow: Record<string, string> = {};
const loadIds = () => (idsJob ??= dataJson<Record<string, string>>('data/nfl/espn_ids.json').then((d) => (idsNow = d ?? {})));
/** ESPN id -> site key as loaded so far (empty until the first refresh has read espn_ids.json; asks for it if nobody has) */
export const espnIdsNow = (): Record<string, string> => {
  if (IS_NFL && !idsJob && typeof window !== 'undefined') void loadIds();
  return idsNow;
};

/** finals are read once a session; the games in progress on every refresh */
const finals = new Map<string, ProvGame>();
const STORE = 'rv-live-finals-v1';
let restored = false;
/** a finished game never changes: it is kept in this browser, so the next visit does not ask ESPN for it again (read lazily: the
 * edition's storage prefix is installed before the first refresh, not before this module loads) */
const restoreFinals = () => {
  if (restored) return;
  restored = true;
  try {
    (JSON.parse(localStorage.getItem(STORE) ?? '[]') as ProvGame[]).forEach((g) => finals.set(g.espnId, g));
  } catch {
    /* private window: just fetch */
  }
};
/** keeps only the finals this run still needs (a game the static data caught up with is dropped) */
const saveFinals = (keep: Set<string>) => {
  try {
    localStorage.setItem(STORE, JSON.stringify([...finals.values()].filter((g) => keep.has(g.espnId))));
  } catch {
    /* over quota or unavailable: the next load fetches again */
  }
};
const ASOF = 'rv-live-asof-v1';
/** QA pass 4, GAME-2: ESPN unreachable on a cold start (offline, blocked, down): the finals this browser kept from its last good
 * read stand in, so a week 12-15 game stays final (the static file has no score for it) instead of showing as upcoming */
const fromSaved = async () => {
  if (layer.games.length) return;
  restoreFinals();
  const saved = [...finals.values()].filter((g) => g.state === 'post');
  if (!saved.length) return;
  const season = saved[0].season;
  const { loadStaticGameSeason } = await import('@/utils/nflGames');
  const statics = await loadStaticGameSeason(season);
  // a game the static data has caught up with since is not needed (and must never count twice)
  const games = saved.filter((g) => g.season === season && statics?.get(g.gameId)?.awayScore === undefined);
  if (!games.length) return;
  let asOf = 0;
  try {
    asOf = Number(localStorage.getItem(ASOF)) || 0;
  } catch {
    /* unavailable: no date shown */
  }
  games.sort((a, b) => a.gameId.localeCompare(b.gameId));
  publish({ season, games, asOf });
};
const boardsDone = new Map<string, Row[]>();
let busy: Promise<void> | null = null;
let lastRun = 0;
let timer = 0;
let started = false;

const injuriesOf = (d: any, ids: Record<string, string>): LiveLayer['injuries'] => {
  const CODE: Record<string, InjuryCode> = { Out: 'Out', Doubtful: 'Doubtful', Questionable: 'Questionable', 'Injured Reserve': 'IR' };
  const out: Record<string, [InjuryCode, string]> = {};
  arr<any>(d.injuries).forEach((t) =>
    arr<any>(t.injuries).forEach((x) => {
      const code = CODE[String(x.status)];
      const m = /\/id\/(\d+)/.exec(arr<any>(x.athlete?.links)[0]?.href ?? '');
      const key = m ? ids[m[1]] : undefined;
      if (code && key) out[key] = [code, String(x.details?.type ?? '').trim().toLowerCase()];
    }),
  );
  return arr(d.injuries).length ? out : null;
};

const standingsOf = (d: any, season: number): LiveLayer['standings'] => {
  if (d.season?.year && d.season.year !== season) return null;
  const out: Record<string, ProvStanding> = {};
  arr<any>(d.children).forEach((conf) =>
    arr<any>(conf.standings?.entries).forEach((e) => {
      const m: Record<string, string> = {};
      arr<any>(e.stats).forEach((x) => (m[String(x.name)] = String(x.displayValue ?? '')));
      const ab = siteAbbr(e.team?.abbreviation ?? '');
      if (ab && m.wins !== undefined) out[ab] = { w: num(m.wins), l: num(m.losses), t: num(m.ties), pf: num(m.pointsFor), pa: num(m.pointsAgainst), streak: m.streak ?? '', home: m.Home ?? '', away: m.Road ?? '' };
    }),
  );
  return Object.keys(out).length ? out : null;
};

const run = async () => {
  restoreFinals();
  const ids = await loadIds();
  const board = await getJson(`${ESPN}scoreboard`);
  const season: number = board.season?.year ?? ptYear();
  const now = arr<any>(board.events).map(rowOf).filter((r): r is Row => !!r);
  // the other slices do not wait for the box scores
  const side = Promise.allSettled([getJson(`${ESPN}injuries`), getJson(STANDINGS)]).then(([inj, st]) => {
    publish({
      season,
      ...(inj.status === 'fulfilled' ? { injuries: injuriesOf(inj.value, ids) } : {}),
      ...(st.status === 'fulfilled' ? { standings: standingsOf(st.value, season) } : {}),
    });
  });
  const { loadStaticGameSeason } = await import('@/utils/nflGames');
  let statics = await loadStaticGameSeason(season);
  // a failed season file is not kept (nflGames): one more try before the layer goes without it
  if (!statics) {
    await new Promise((r) => window.setTimeout(r, 800));
    statics = await loadStaticGameSeason(season);
  }
  const missing = statics ? [...statics.values()].filter((g) => g.awayScore === undefined && Date.parse(g.date) < Date.now() + dayMs) : [];
  // weeks the static data has no score for, newest first (at most four), besides the scoreboard's own
  const weeks = new Map<string, [number, number]>();
  [...missing]
    .sort((a, b) => b.date.localeCompare(a.date))
    .forEach((g) => {
      const [t, base] = ESPN_WEEK[g.type] ?? [2, 0];
      const w = t === 2 ? g.week : base;
      weeks.set(`${t}-${w}`, [t, w]);
    });
  const rows = new Map(now.map((r) => [r.id, r]));
  await Promise.all(
    [...weeks.entries()].slice(0, 4).map(async ([k, [t, w]]) => {
      const done = boardsDone.get(k);
      if (done) return done.forEach((r) => rows.set(r.id, r));
      try {
        const b = await getJson(`${ESPN}scoreboard?week=${w}&seasontype=${t}`);
        const rs = arr<any>(b.events).map(rowOf).filter((r): r is Row => !!r);
        rs.forEach((r) => rows.set(r.id, r));
        // a week whose games are all final never changes
        if (rs.length && rs.every((r) => r.state === 'post')) boardsDone.set(k, rs);
      } catch {
        /* that week stays as it was */
      }
    }),
  );
  const games: ProvGame[] = [];
  await Promise.all(
    [...rows.values()].map(async (r) => {
      if (r.state === 'pre') return;
      const sg = missing.find((g) => g.away === r.away && g.home === r.home && near(g.date, r.date));
      if (!sg) return; // the static data holds it (or it is not this season's): nothing provisional
      const cached = finals.get(r.id);
      if (cached) return void games.push(cached);
      try {
        const d = await getJson(`${ESPN}summary?event=${r.id}`);
        const { players, team } = normSummary(d, ids);
        const g: ProvGame = {
          espnId: r.id, gameId: sg.id, season, week: sg.week, type: sg.type, date: sg.date, away: r.away, home: r.home,
          awayScore: r.as, homeScore: r.hs, ot: r.ot, state: r.state, players, team,
        };
        if (r.state === 'post') finals.set(r.id, g);
        games.push(g);
      } catch {
        /* a failed summary leaves that game out until the next refresh */
      }
    }),
  );
  games.sort((a, b) => a.gameId.localeCompare(b.gameId));
  saveFinals(new Set(games.filter((g) => g.state === 'post').map((g) => g.espnId)));
  // each provisional QB's completions and attempts already in the static season (Cmp % needs both sides of the ratio)
  const qbBase: Record<string, [number, number]> = {};
  const qbs = new Set(games.flatMap((g) => g.players.filter((p) => p.key?.startsWith('QB:') && p.s.attempts).map((p) => p.key!)));
  if (qbs.size && statics)
    statics.forEach((g) => {
      if (g.awayScore === undefined) return;
      g.players.forEach((p) => {
        const k = `QB:${displayName(p.name)}`;
        if (p.pos === 'QB' && qbs.has(k)) {
          const b = (qbBase[k] ??= [0, 0]);
          b[0] += p.s.completions ?? 0;
          b[1] += p.s.attempts ?? 0;
        }
      });
    });
  const next: NonNullable<LiveLayer['next']> = {};
  if (statics) {
    const done = new Set(games.filter((g) => g.state === 'post').map((g) => g.gameId));
    const doneClubs = new Set([...done].flatMap((id) => id.split('_').slice(2, 4)));
    [...statics.values()]
      .filter((g) => g.awayScore === undefined && !done.has(g.id))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''))
      .forEach((g) => {
        const [, , a, h] = g.id.split('_');
        ([[a, h, false], [h, a, true]] as const).forEach(([club, opp, home]) => {
          if (doneClubs.has(club) && !next[club]) next[club] = { opp, home, week: g.week, date: g.date, time: g.time ?? '13:00' };
        });
      });
  }
  await side;
  try {
    localStorage.setItem(ASOF, String(Date.now()));
  } catch {
    /* unavailable: the saved finals just carry no date */
  }
  publish({ season, asOf: 0, games, qbBase: Object.keys(qbBase).length ? qbBase : null, next: Object.keys(next).length ? next : null });
};

const schedule = () => {
  window.clearTimeout(timer);
  if (document.hidden || !layer.games.some((g) => g.state === 'in')) return;
  timer = window.setTimeout(() => void refresh(), LIVE_MS);
};

/** One shared refresh; callers during a run share it. Failures keep what the layer had. */
export const refresh = (): Promise<void> => {
  if (!IS_NFL || typeof window === 'undefined') return Promise.resolve();
  busy ??= run()
    .catch(() => fromSaved().catch(() => undefined))
    .finally(() => {
      settleNow();
      busy = null;
      lastRun = Date.now();
      schedule();
    });
  return busy;
};

/** Called once at app start: refreshes after first paint, again on every return to the foreground (at most once a minute). */
export const startLiveLayer = () => {
  if (!IS_NFL || started || typeof window === 'undefined') return;
  started = true;
  const kick = () => void refresh();
  window.setTimeout(settleNow, 7000);
  const idle = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(kick, { timeout: 2000 });
  else window.setTimeout(kick, 800);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return window.clearTimeout(timer);
    if (Date.now() - lastRun >= FOCUS_MIN_MS) void refresh();
    else schedule();
  });
};

/** Dev/test harness only: hands the layer a prepared state */
export const __setLiveLayer = (l: Partial<LiveLayer>) => publish(l);
