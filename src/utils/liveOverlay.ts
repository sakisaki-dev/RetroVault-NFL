import type { GameDetail, GamePlayer, Stat } from '@/utils/nflGames';
import type { GameLog } from '@/utils/gameLogs';
import type { ScheduleSeason, TableRow } from '@/utils/schedule';
import type { LiveLayer, ProvGame } from '@/utils/liveLayer';
import type { SeasonLeaders } from '@/utils/seasonLeaders';
import type { SeasonBoard } from '@/utils/seasonBoards';
import type { RosterRow } from '@/utils/clubSeason';
import type { LeagueData, Player } from '@/types/player';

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
  // a game still being played: its score is the score so far, not a result
  if (mine.some(({ g }) => g.state === 'in') && !cols.includes('live')) {
    cols.push('live');
    games.forEach((r) => r.push(0));
  }
  mine.forEach(({ g, p }) => {
    const [, , away, home] = g.gameId.split('_');
    const mineClub = p.side === 0 ? away : home;
    const s: Stat = { ...p.s };
    if (s.fantasy_points_ppr !== undefined) s.fantasy_points = Math.round((s.fantasy_points_ppr - (s.receptions ?? 0)) * 100) / 100;
    const fixed: Record<string, number | string | null> = {
      season: g.season, week: g.week, type: g.type, team: mineClub, opp: p.side === 0 ? home : away, game: g.gameId, date: g.date,
      home: p.side === 1 ? 1 : 0, pf: p.side === 0 ? g.awayScore : g.homeScore, pa: p.side === 0 ? g.homeScore : g.awayScore,
      live: g.state === 'in' ? 1 : 0,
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
const RANKED = (label: string, pos: string) => (label in COUNT || label === 'Long') && !(pos === 'QB' && (label === 'INT' || label === 'Sacked'));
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
  const changedBy = new Map<string, Set<string>>();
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
    changed.forEach((l) => (changedBy.get(pos) ?? changedBy.set(pos, new Set()).get(pos)!).add(l));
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
    // a rate (and a QB's INT and Sacked) ranks among the players who qualified in the file (they had a rank); a changed value is
    // ranked among them again, fewest first for the "low" ones
    (changedBy.get(pos) ?? new Set<string>()).forEach((label) => {
      if (RANKED(label, pos)) return;
      const low = pos === 'QB' && (label === 'INT' || label === 'Sacked');
      const quals = keys.filter((k) => raw.p[k]?.s.find((r) => r[0] === label)?.[2] != null);
      const pool = quals.map((k) => p[k].s.find((r) => r[0] === label)?.[1] ?? 0).sort((x, y) => (low ? x - y : y - x));
      quals.forEach((k) => {
        const i = p[k].s.findIndex((r) => r[0] === label);
        if (i < 0) return;
        const r = p[k].s[i];
        const v = r[1];
        const rank = 1 + pool.filter((x) => (low ? x < v : x > v)).length;
        if (rank === r[2] && pool.length === r[3]) return;
        if (!copied.has(k)) {
          p[k] = { ...p[k], s: p[k].s.slice() };
          copied.add(k);
        }
        p[k].s[i] = [r[0], v, rank, pool.length];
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

/* ---------------- league leaders (season_leaders.json, seasons/<year>.json) ---------------- */

type Entry = SeasonRaw['p'][string];
const val = (e: Entry, label: string) => e.s.find((r) => r[0] === label)?.[1] ?? 0;
const nameOfKey = (k: string) => k.slice(k.indexOf(':') + 1);
/** the top n entries by a label, ties keeping their old order */
const top = (raw: SeasonRaw, label: string, n: number, old: string[], ok: (pos: string, e: Entry) => boolean = () => true) =>
  Object.entries(raw.p)
    .filter(([k, e]) => ok(k.split(':')[0], e) && val(e, label) > 0)
    .map(([k, e]) => ({ k, e, v: val(e, label), o: old.indexOf(k) < 0 ? 1e9 : old.indexOf(k) }))
    .sort((a, b) => b.v - a.v || a.o - b.o || a.k.localeCompare(b.k))
    .slice(0, n);

const leadersCache = new WeakMap<object, { raw: SeasonRaw; out: unknown }>();
/** this season's boards rebuilt from the overlaid this-season table (every player, so a newcomer to the top is found) */
export const overlayLeaders = (d: SeasonLeaders, raw: SeasonRaw): SeasonLeaders => {
  if (!raw.live?.size || d.season !== raw.season) return d;
  const hit = leadersCache.get(d);
  if (hit && hit.raw === raw) return hit.out as SeasonLeaders;
  const keysOf = (rows: { 0: string }[]) => rows.map((r) => r[0]);
  const n = (b: unknown[]) => b.length || 5;
  const f = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  const L = d.leaders;
  const leaders = {
    ...L,
    passing: top(raw, 'Pass yds', n(L.passing), keysOf(L.passing)).map(({ k, e, v }) => [k, v, `${val(e, 'Pass TD')} TD, ${val(e, 'INT')} INT`]),
    rushing: top(raw, 'Rush yds', n(L.rushing), keysOf(L.rushing)).map(({ k, e, v }) => [k, v, `${val(e, 'Rush TD')} TD`]),
    receiving: top(raw, 'Rec yds', n(L.receiving), keysOf(L.receiving)).map(({ k, e, v }) => [k, v, `${val(e, 'Rec')} rec, ${val(e, 'Rec TD')} TD`]),
    sacks: top(raw, 'Sacks', n(L.sacks), keysOf(L.sacks)).map(({ k, e, v }) => [k, v, `${e.g} games`]),
    interceptions: top(raw, 'INT', n(L.interceptions), keysOf(L.interceptions), (pos) => pos !== 'QB').map(({ k, e, v }) => [k, v, `${val(e, 'Pass def')} passes defended`]),
  } as SeasonLeaders['leaders'];
  const ext = d as unknown as Record<string, [string, number, string][]>;
  const extra: Record<string, unknown> = {};
  if (ext.kicking) extra.kicking = top(raw, 'FG made', n(ext.kicking), keysOf(ext.kicking), (pos) => pos === 'K').map(({ k, e, v }) => [k, v, `${v}/${val(e, 'FG att')}, long ${val(e, 'Long')}, ${val(e, 'XP')} XP`]);
  if (ext.kickingPct) {
    const old = keysOf(ext.kickingPct);
    extra.kickingPct = Object.entries(raw.p)
      .filter(([k, e]) => k.startsWith('K:') && e.s.find((r) => r[0] === 'FG %')?.[2] != null)
      .map(([k, e]) => ({ k, e, v: val(e, 'FG %'), o: old.indexOf(k) < 0 ? 1e9 : old.indexOf(k) }))
      .sort((a, b) => b.v - a.v || a.o - b.o)
      .slice(0, n(ext.kickingPct))
      .map(({ k, e, v }) => [k, v, `${val(e, 'FG made')}/${val(e, 'FG att')}`]);
  }
  const ppr = (k: string) => raw.p[k]?.ppr;
  const fantasy = Object.entries(raw.p)
    .filter(([k, e]) => e.ppr && /^(QB|RB|WR|TE):/.test(k))
    .map(([k, e]) => ({ k, t: e.ppr![0], pg: e.ppr![1] }))
    .sort((a, b) => b.t - a.t || a.k.localeCompare(b.k))
    .slice(0, n(d.fantasy))
    .map(({ k, t, pg }) => [k, t, `${f(pg)} a game`]);
  const rookies = {
    ...d.rookies,
    offense: d.rookies.offense
      .filter((r) => ppr(r[0]))
      .map((r) => ({ k: r[0], t: ppr(r[0])![0], g: raw.p[r[0]].g }))
      .sort((a, b) => b.t - a.t)
      .map(({ k, t, g }) => [k, t, `${f(t)} PPR points, ${g} games`]),
  };
  const out = { ...d, ...extra, leaders, fantasy, rookies, through: Math.max(d.through, raw.week) } as unknown as SeasonLeaders;
  leadersCache.set(d, { raw, out });
  return out;
};

const BOARD_LABEL: Record<string, [string, ((pos: string) => boolean)?]> = {
  pyds: ['Pass yds'], ptd: ['Pass TD'], ryds: ['Rush yds'], rtd: ['Rush TD'], rec: ['Rec'], recyds: ['Rec yds'], rectd: ['Rec TD'],
  tkl: ['Tackles'], sck: ['Sacks'], int: ['INT', (pos) => pos !== 'QB'], fgm: ['FG made'],
};
const boardCache = new WeakMap<object, { raw: SeasonRaw; out: SeasonBoard }>();
/** The season in progress's league leaders (black ink boards), from the overlaid table */
export const overlayBoard = (b: SeasonBoard, raw: SeasonRaw): SeasonBoard => {
  if (b.complete || b.season !== raw.season || !raw.live?.size) return b;
  const hit = boardCache.get(b);
  if (hit && hit.raw === raw) return hit.out;
  const leaders: SeasonBoard['leaders'] = { ...b.leaders };
  Object.entries(BOARD_LABEL).forEach(([id, [label, ok]]) => {
    const old = b.leaders[id];
    if (!old) return;
    leaders[id] = top(raw, label, old.length, old.map((r) => r[0] ?? ''), ok ? (pos) => ok(pos) : undefined).map(({ k, e, v }) => {
      const was = old.find((r) => r[0] === k);
      return was ? [k, was[1], was[2], was[3], v, e.g] : [k, nameOfKey(k), k.split(':')[0], e.c, v, e.g];
    }) as SeasonBoard['leaders'][string];
  });
  const out = { ...b, leaders };
  boardCache.set(b, { raw, out });
  return out;
};

/* ---------------- a club's season roster lines (clubseason/<year>.json) ---------------- */

const ROSTER: Record<string, (s: Stat) => number | undefined> = {
  g: () => 1, tkl: (s) => (s.def_tackles_solo !== undefined ? s.def_tackles_solo + (s.def_tackle_assists ?? 0) : undefined), sck: (s) => s.def_sacks, dint: (s) => s.def_interceptions,
  pd: (s) => s.def_pass_defended, ryds: (s) => s.rushing_yards, car: (s) => s.carries, rtd: (s) => s.rushing_tds, rec: (s) => s.receptions, recyds: (s) => s.receiving_yards,
  rectd: (s) => s.receiving_tds, att: (s) => s.attempts, cmp: (s) => s.completions, pyds: (s) => s.passing_yards, ptd: (s) => s.passing_tds, pint: (s) => s.passing_interceptions,
  kr: (s) => s.kickoff_returns, kry: (s) => s.kickoff_return_yards, pr: (s) => s.punt_returns, pry: (s) => s.punt_return_yards, fgm: (s) => s.fg_made, fga: (s) => s.fg_att,
  xpm: (s) => s.pat_made, xpa: (s) => s.pat_att,
};
const rosterCache = new WeakMap<RosterRow[], { layer: LiveLayer; abbr: string; out: RosterRow[] }>();
const normClub = (a: string) => (a === 'LA' ? 'LAR' : a);
/** A club's roster rows with the provisional games of that club added (one game, one row, once) */
export const overlayRoster = (rows: RosterRow[] | null, abbr: string, season: number, layer: LiveLayer): RosterRow[] | null => {
  if (!rows) return rows;
  const games = layer.games.filter((g) => g.season === season && g.type === 'REG' && (normClub(g.away) === normClub(abbr) || normClub(g.home) === normClub(abbr)));
  if (!games.length) return rows;
  const hit = rosterCache.get(rows);
  if (hit && hit.layer === layer && hit.abbr === abbr) return hit.out;
  const side = (g: ProvGame) => (normClub(g.away) === normClub(abbr) ? 0 : 1);
  const out = rows.map((r) => {
    let next: RosterRow | null = null;
    games.forEach((g) =>
      g.players.forEach((p) => {
        if (p.key !== r.k || p.side !== side(g)) return;
        next ??= { ...r };
        Object.entries(ROSTER).forEach(([f, fn]) => {
          const dv = fn(p.s);
          if (dv) (next as unknown as Record<string, number>)[f] = ((next as unknown as Record<string, number>)[f] ?? 0) + dv;
        });
      }),
    );
    return next ?? r;
  });
  rosterCache.set(rows, { layer, abbr, out });
  return out;
};

/* ---------------- career totals (the league sheet) ---------------- */

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const careerAdd = (p: Player, tot: Stat, n: number): Player => {
  const o = { ...p } as Record<string, unknown>;
  const add = (f: string, v: number | undefined) => v && num(o[f]) && (o[f] = (o[f] as number) + v);
  add('games', n);
  switch (p.position) {
    case 'QB':
      add('attempts', tot.attempts); add('completions', tot.completions); add('passYds', tot.passing_yards); add('passTD', tot.passing_tds);
      add('interceptions', tot.passing_interceptions); add('sacks', tot.sacks_suffered); add('rushAtt', tot.carries); add('rushYds', tot.rushing_yards); add('rushTD', tot.rushing_tds);
      break;
    case 'RB':
    case 'WR':
    case 'TE':
      add('rushAtt', tot.carries); add('rushYds', tot.rushing_yards); add('rushTD', tot.rushing_tds);
      add('receptions', tot.receptions); add('recYds', tot.receiving_yards); add('recTD', tot.receiving_tds);
      if (tot.targets) { add('targets', tot.targets); add('targetRec', tot.receptions); }
      break;
    case 'LB':
    case 'DB':
    case 'DL':
      add('tackles', (tot.def_tackles_solo ?? 0) + (tot.def_tackle_assists ?? 0)); add('interceptions', tot.def_interceptions); add('sacks', tot.def_sacks);
      add('tfl', tot.def_tackles_for_loss); add('passesDefended', tot.def_pass_defended);
      break;
    case 'K':
      add('fgMade', tot.fg_made); add('fgAtt', tot.fg_att); add('xpMade', tot.pat_made); add('xpAtt', tot.pat_att);
      break;
    default:
  }
  return o as unknown as Player;
};
const careerCache = new WeakMap<LeagueData, { sig: string; out: LeagueData }>();
/**
 * Career totals with the season's finished games the sheet lacks added once. The sheet's career sums equal the sum of the
 * player's regular-season game-log rows (checked: 939 of 939), so the same dedupe key applies: a regular-season final the static
 * game file has no score for. Games in progress are not added to a career (a career changes when a game ends). Ratings and
 * everything derived from them (True Talent, Legacy) stay the sheet's.
 */
export const overlayCareer = (data: LeagueData, layer: LiveLayer): LeagueData => {
  const games = layer.games.filter((g) => g.state === 'post' && g.type === 'REG');
  if (!games.length) return data;
  const sig = games.map((g) => g.espnId).join(',');
  const hit = careerCache.get(data);
  if (hit && hit.sig === sig) return hit.out;
  const by = new Map<string, { n: number; s: Stat }>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (!p.key) return;
      const d = by.get(p.key) ?? { n: 0, s: {} };
      d.n += 1;
      Object.entries(p.s).forEach(([k, v]) => (d.s[k] = (d.s[k] ?? 0) + v));
      by.set(p.key, d);
    }),
  );
  const out = { ...data } as LeagueData;
  (['quarterbacks', 'runningbacks', 'widereceivers', 'tightends', 'offensiveline', 'linebackers', 'defensivebacks', 'defensiveline', 'kickers'] as const).forEach((k) => {
    (out[k] as Player[]) = (data[k] as Player[]).map((p) => {
      const d = p.status === 'Active' ? by.get(`${p.position}:${p.name}`) : undefined;
      return d ? careerAdd(p, d.s, d.n) : p;
    });
  });
  careerCache.set(data, { sig, out });
  return out;
};

/* ---------------- season-end career lines (career_seasons.json) ---------------- */

const CS_FIELD: Record<string, (s: Stat, pos: string) => number | undefined> = {
  g: () => 1, yds: (s, pos) => (pos === 'QB' ? s.passing_yards : s.receiving_yards), td: (s, pos) => (pos === 'QB' ? s.passing_tds : s.receiving_tds),
  int: (s, pos) => (pos === 'QB' ? s.passing_interceptions : s.def_interceptions), ryds: (s) => s.rushing_yards, rtd: (s) => s.rushing_tds, rec: (s) => s.receptions,
  recyds: (s) => s.receiving_yards, rectd: (s) => s.receiving_tds, tkl: (s) => (s.def_tackles_solo !== undefined ? s.def_tackles_solo + (s.def_tackle_assists ?? 0) : undefined),
  sck: (s) => s.def_sacks, fgm: (s) => s.fg_made, fga: (s) => s.fg_att, xpm: (s) => s.pat_made, xpa: (s) => s.pat_att,
};
interface CsFile {
  seasons: number[];
  fields: Record<string, string[]>;
  players: Record<string, { from: number; rows: (unknown[] | null)[] }>;
}
const csCache = new WeakMap<object, { sig: string; out: unknown }>();
/** The season in progress's row of a player's season-end lines (his career totals now) gets the season's finished games added once. */
export const overlayCareerSeasons = <T extends CsFile>(file: T, layer: LiveLayer): T => {
  const games = layer.games.filter((g) => g.state === 'post' && g.type === 'REG' && g.season === file.seasons[file.seasons.length - 1]);
  if (!games.length) return file;
  const sig = games.map((g) => g.espnId).join(',');
  const hit = csCache.get(file);
  if (hit && hit.sig === sig) return hit.out as T;
  const players = { ...file.players };
  const by = new Map<string, { n: number; s: Stat }>();
  games.forEach((g) =>
    g.players.forEach((p) => {
      if (!p.key || !players[p.key]) return;
      const d = by.get(p.key) ?? { n: 0, s: {} };
      d.n += 1;
      Object.entries(p.s).forEach(([k, v]) => (d.s[k] = (d.s[k] ?? 0) + v));
      by.set(p.key, d);
    }),
  );
  by.forEach((d, key) => {
    const pl = players[key];
    const pos = key.split(':')[0];
    const group = pos === 'DL' || pos === 'LB' || pos === 'DB' ? 'DEF' : pos;
    const fields = file.fields[group];
    const last = pl.rows[pl.rows.length - 1];
    if (!fields || !last || pl.from + pl.rows.length - 1 !== file.seasons[file.seasons.length - 1]) return;
    const row = last.slice();
    fields.forEach((f, i) => {
      const fn = CS_FIELD[f];
      const dv = fn ? (f === 'g' ? d.n : fn(d.s, pos)) : undefined;
      const at = 5 + i;
      if (dv && typeof row[at] === 'number') row[at] = (row[at] as number) + dv;
    });
    players[key] = { ...pl, rows: [...pl.rows.slice(0, -1), row] };
  });
  const out = { ...file, players };
  csCache.set(file, { sig, out });
  return out;
};
