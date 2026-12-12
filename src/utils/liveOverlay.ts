import type { GameDetail, GamePlayer, Stat } from '@/utils/nflGames';
import type { GameLog } from '@/utils/gameLogs';
import type { ScheduleSeason, TableRow } from '@/utils/schedule';
import type { LiveLayer, ProvGame } from '@/utils/liveLayer';

/**
 * The pure folds of the live layer (utils/liveLayer.ts): each takes the static object and the layer and returns the static
 * object itself when nothing applies (same identity, so memos hold), else a copy with ESPN's numbers added exactly once.
 * Every function drops a provisional game by itself the moment the static data holds it.
 */

/* ---------------- game page ---------------- */

/** A game the static data has no score for, filled from ESPN once it is final. A game in progress is left to the live view. */
export const overlayGame = (g: GameDetail, layer: LiveLayer): GameDetail => {
  if (g.awayScore !== undefined || !layer.games.length) return g;
  const p = layer.games.find((x) => x.gameId === g.id && x.state === 'post');
  if (!p) return g;
  const players: GamePlayer[] = p.players.map((x) => ({ name: x.name, gsis: `espn:${x.key ?? x.name}`, pos: x.pos, side: x.side, s: x.s }));
  return { ...g, awayScore: p.awayScore, homeScore: p.homeScore, ot: p.ot, team: p.team, players, provisional: true };
};

/* ---------------- a player's game log (Deep Dive season table, career sums) ---------------- */

const BASE_COLS = ['season', 'week', 'type', 'team', 'opp', 'game', 'date', 'home', 'pf', 'pa'];
const NOT_STAT = new Set(BASE_COLS);

/** One provisional row per game the log lacks (matched on its `game` column), the player's own line from ESPN's box score. */
export const overlayLog = (log: GameLog | null, key: string, layer: LiveLayer): GameLog | null => {
  if (!layer.games.length) return log;
  const have = new Set<string>();
  if (log) {
    const gi = log.cols.indexOf('game');
    log.games.forEach((r) => have.add(String(r[gi])));
  }
  const mine = layer.games
    .map((g) => ({ g, p: g.players.find((x) => x.key === key) }))
    .filter((x): x is { g: ProvGame; p: NonNullable<typeof x.p> } => !!x.p && !have.has(x.g.gameId))
    .sort((a, b) => a.g.date.localeCompare(b.g.date));
  if (!mine.length) return log;
  const cols = log ? [...log.cols] : [...BASE_COLS];
  const games = (log?.games ?? []).map((r) => r.slice());
  // a stat the log dropped as all zeros comes back when he has one now
  const extra = new Set<string>();
  mine.forEach(({ p }) => Object.entries(p.s).forEach(([k, v]) => v !== 0 && !cols.includes(k) && extra.add(k)));
  extra.forEach((k) => {
    cols.push(k);
    games.forEach((r) => r.push(0));
  });
  mine.forEach(({ g, p }) => {
    const [, , away, home] = g.gameId.split('_');
    const mineClub = p.side === 0 ? away : home;
    const s: Stat = { ...p.s };
    if (s.fantasy_points_ppr !== undefined) s.fantasy_points = Math.round((s.fantasy_points_ppr - (s.receptions ?? 0)) * 100) / 100;
    const fixed: Record<string, number | string | null> = {
      season: g.season, week: g.week, type: g.type, team: mineClub, opp: p.side === 0 ? home : away, game: g.gameId, date: g.date,
      home: p.side === 1 ? 1 : 0, pf: p.side === 0 ? g.awayScore : g.homeScore, pa: p.side === 0 ? g.homeScore : g.awayScore,
    };
    games.push(cols.map((c) => (c in fixed ? fixed[c] : NOT_STAT.has(c) ? null : c in s ? s[c] : null)));
  });
  return { key, cols, games };
};

/* ---------------- this-season lines (thisseason.json) ---------------- */

export interface SeasonRaw {
  season: number;
  week: number;
  clubs: Record<string, unknown>;
  p: Record<string, { c: string; g: number; s: Array<[string, number, number | null, number | null]>; pace?: Array<[string, number]>; ppr?: [number, number, number, number] }>;
  /** keys whose line carries provisional numbers */
  live?: Set<string>;
}

const COUNT: Record<string, (s: Stat, pos: string) => number | undefined> = {
  'Pass yds': (s) => s.passing_yards, 'Pass TD': (s) => s.passing_tds, 'Rush yds': (s) => s.rushing_yards, 'Rush TD': (s) => s.rushing_tds,
  Sacked: (s) => s.sacks_suffered, Rec: (s) => s.receptions, 'Rec yds': (s) => s.receiving_yards, 'Rec TD': (s) => s.receiving_tds, Carries: (s) => s.carries,
  Targets: (s) => s.targets, Tackles: (s) => (s.def_tackles_solo ?? 0) + (s.def_tackle_assists ?? 0), Sacks: (s) => s.def_sacks, TFL: (s) => s.def_tackles_for_loss,
  'QB hits': (s) => s.def_qb_hits, 'Pass def': (s) => s.def_pass_defended, 'Def TD': (s) => s.def_tds, 'FG made': (s) => s.fg_made, 'FG att': (s) => s.fg_att, XP: (s) => s.pat_made,
  INT: (s, pos) => (pos === 'QB' ? s.passing_interceptions : s.def_interceptions),
};
/** counts whose league rank is the biggest value (INT and Sacked for a QB rank fewest first among qualifiers: rank dropped when they move) */
const RANKED = (label: string, pos: string) => label in COUNT && !(pos === 'QB' && (label === 'INT' || label === 'Sacked'));
const DEC = new Set(['Sacks']);
const r1 = (x: number) => Math.round(x * 10) / 10;

const rankIn = (sorted: number[], v: number) => {
  // sorted descending: how many are strictly greater
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (sorted[m] > v) lo = m + 1;
    else hi = m;
  }
  return 1 + lo;
};

const seasonCache = new WeakMap<SeasonRaw, { layer: LiveLayer; out: SeasonRaw }>();
export const overlayThisSeason = (raw: SeasonRaw, layer: LiveLayer): SeasonRaw => {
  const hit = seasonCache.get(raw);
  if (hit && hit.layer === layer) return hit.out;
  const out = computeSeason(raw, layer);
  seasonCache.set(raw, { layer, out });
  return out;
};

const computeSeason = (raw: SeasonRaw, layer: LiveLayer): SeasonRaw => {
  // thisseason.json is the sum of the same weekly lines as the static game file (checked: 1,241 of 1,241 season totals equal the
  // sum of the player's game-log rows), so a game the static game file has no score for is in neither: add it once
  const games = layer.games.filter((g) => g.season === raw.season && g.type === 'REG');
  if (!games.length) return raw;
  const delta = new Map<string, { n: number; s: Stat }>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (!p.key || !raw.p[p.key]) return;
      const d = delta.get(p.key) ?? { n: 0, s: {} };
      d.n += 1;
      Object.entries(p.s).forEach(([k, v]) => (d.s[k] = k === 'fg_long' ? Math.max(d.s[k] ?? 0, v) : (d.s[k] ?? 0) + v));
      delta.set(p.key, d);
    }),
  );
  const clubs = layer.next ? { ...raw.clubs, ...layer.next } : raw.clubs;
  if (!delta.size) return clubs === raw.clubs ? raw : { ...raw, clubs };
  const p: SeasonRaw['p'] = { ...raw.p };
  const live = new Set<string>();
  const pprDelta = (s: Stat) => (s.fantasy_points_ppr ?? 0);
  delta.forEach((d, key) => {
    const pos = key.split(':')[0];
    const line = raw.p[key];
    const vals = new Map(line.s.map((r) => [r[0], r[1]]));
    const changed = new Set<string>();
    const rows = line.s.map((r): [string, number, number | null, number | null] => {
      const f = COUNT[r[0]];
      let dv = f ? f(d.s, pos) : undefined;
      if (r[0] === 'Long') dv = undefined;
      if (dv === undefined || dv === 0) {
        if (r[0] === 'Long' && d.s.fg_long !== undefined && d.s.fg_long > r[1]) {
          changed.add(r[0]);
          vals.set(r[0], d.s.fg_long);
          return [r[0], d.s.fg_long, null, null];
        }
        return r;
      }
      const v = DEC.has(r[0]) ? r1(r[1] + dv) : Math.round(r[1] + dv);
      vals.set(r[0], v);
      changed.add(r[0]);
      return [r[0], v, RANKED(r[0], pos) ? r[2] : null, RANKED(r[0], pos) ? r[3] : null];
    });
    const g = (l: string) => vals.get(l);
    const rate = (label: string, v: number | null): [string, number, number | null, number | null] | null => {
      const i = rows.findIndex((r) => r[0] === label);
      if (i < 0 || v === null || !Number.isFinite(v)) return null;
      const x = r1(v);
      if (x === rows[i][1]) return null;
      changed.add(label);
      return (rows[i] = [label, x, null, null]);
    };
    if (changed.has('Rush yds') || changed.has('Carries')) rate('Yds / carry', g('Carries') ? (g('Rush yds') ?? 0) / g('Carries')! : null);
    if (changed.has('Rec yds') || changed.has('Rec')) rate('Yds / catch', g('Rec') ? (g('Rec yds') ?? 0) / g('Rec')! : null);
    if (changed.has('Rec') || changed.has('Targets')) rate('Catch %', g('Targets') ? (100 * (g('Rec') ?? 0)) / g('Targets')! : null);
    if (changed.has('FG made') || changed.has('FG att')) rate('FG %', g('FG att') ? (100 * (g('FG made') ?? 0)) / g('FG att')! : null);
    if (pos === 'QB' && d.s.attempts) {
      const base = layer.qbBase?.[key];
      if (base) rate('Cmp %', (100 * (base[0] + (d.s.completions ?? 0))) / (base[1] + d.s.attempts));
    }
    const next: SeasonRaw['p'][string] = { ...line, g: line.g + d.n, s: rows };
    if (line.pace && next.g >= 4) {
      next.pace = line.pace.map(([label]) => {
        const v = vals.get(label) ?? 0;
        return [label, Math.round((v / next.g) * 17)];
      });
    }
    if (line.ppr && pos !== 'K') {
      const total = Math.round((line.ppr[0] + pprDelta(d.s)) * 10) / 10;
      next.ppr = [total, Math.round((total / next.g) * 10) / 10, line.ppr[2], line.ppr[3]];
    }
    p[key] = next;
    live.add(key);
  });
  // league ranks: re-rank every counting stat (and PPR) of a position that has a changed player, from the new values
  const copied = new Set<string>();
  const positions = new Set([...live].map((k) => k.split(':')[0]));
  positions.forEach((pos) => {
    const keys = Object.keys(p).filter((k) => k.startsWith(`${pos}:`));
    const labels = new Set<string>();
    keys.forEach((k) => p[k].s.forEach((r) => RANKED(r[0], pos) && labels.add(r[0])));
    labels.forEach((label) => {
      const pool = keys.map((k) => p[k].s.find((r) => r[0] === label)?.[1] ?? 0).filter((x) => x > 0).sort((a, b) => b - a);
      keys.forEach((k) => {
        const i = p[k].s.findIndex((r) => r[0] === label);
        if (i < 0) return;
        const r = p[k].s[i];
        const rank = r[1] > 0 ? rankIn(pool, r[1]) : null;
        const of = r[1] > 0 ? pool.length : null;
        if (rank === r[2] && of === r[3]) return;
        if (!copied.has(k)) {
          p[k] = { ...p[k], s: p[k].s.slice() };
          copied.add(k);
        }
        p[k].s[i] = [r[0], r[1], rank, of];
      });
    });
    if (pos !== 'K') {
      const pool = keys.map((k) => p[k].ppr?.[0]).filter((x): x is number => x !== undefined).sort((a, b) => b - a);
      keys.forEach((k) => {
        const l = p[k].ppr;
        if (!l) return;
        const rank = rankIn(pool, l[0]);
        if (rank !== l[2] || pool.length !== l[3]) p[k] = { ...p[k], ppr: [l[0], l[1], rank, pool.length] };
      });
    }
  });
  return { ...raw, clubs, p, live, week: Math.max(raw.week, ...games.map((g) => g.week)) };
};

/* ---------------- standings (the Season page's table) ---------------- */

const tableCache = new WeakMap<ScheduleSeason, { st: LiveLayer['standings']; out: ScheduleSeason }>();
export const overlayStandings = (season: ScheduleSeason, layer: Pick<LiveLayer, 'season' | 'standings'>): ScheduleSeason => {
  const st = layer.standings;
  if (!st || String(layer.season) !== String(season.season)) return season;
  const hit = tableCache.get(season);
  if (hit && hit.st === st) return hit.out;
  let any = false;
  const table = season.table.map((r): TableRow => {
    const s = st[r.abbr];
    if (!s) return r;
    const gp = s.w + s.l + s.t;
    if (s.w === r.w && s.l === r.l && s.t === r.t && s.pf === r.pf && s.pa === r.pa) return r;
    any = true;
    return {
      ...r, w: s.w, l: s.l, t: s.t, record: `${s.w}-${s.l}${s.t ? `-${s.t}` : ''}`, pct: Math.round(((s.w + s.t / 2) / gp) * 1000) / 1000, pf: s.pf, pa: s.pa, diff: s.pf - s.pa,
      ppg: Math.round((s.pf / gp) * 10) / 10, papg: Math.round((s.pa / gp) * 10) / 10, ...(s.streak ? { streak: s.streak } : {}), ...(s.home ? { home: s.home } : {}), ...(s.away ? { away: s.away } : {}), live: true,
    };
  });
  if (!any) {
    tableCache.set(season, { st, out: season });
    return season;
  }
  // a division whose rows moved is ranked again: win % first, the old order breaks ties
  const byDiv = new Map<string, TableRow[]>();
  table.forEach((r) => r.division && byDiv.set(r.division, [...(byDiv.get(r.division) ?? []), r]));
  const rank = new Map<string, number>();
  byDiv.forEach((rows) => {
    if (!rows.some((r) => r.live)) return;
    [...rows].sort((a, b) => b.pct - a.pct || (a.divisionRank ?? 9) - (b.divisionRank ?? 9)).forEach((r, i) => rank.set(r.abbr, i + 1));
  });
  const out = { ...season, table: table.map((r) => (rank.has(r.abbr) ? { ...r, divisionRank: rank.get(r.abbr)! } : r)) };
  tableCache.set(season, { st, out });
  return out;
};
