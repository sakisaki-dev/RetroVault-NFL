import { ticketsOf, type Ticket } from './clubSeason';
import type { GameDetail } from './nflGames';
import type { TableRow } from './schedule';

/*
 * The club page's schedule analysis: the regular season's played games read against their closing lines (nflverse's
 * spread, total and moneyline on each game) and against the final table. Every figure is worked out from those; a game
 * without a line simply drops out of the figures that need it.
 */

export interface WeekLine {
  week: number;
  opp: string;
  /** Points scored minus allowed */
  margin: number;
  /** Closing line: points the club was favoured by (negative = underdog) */
  fav?: number;
  r: 'W' | 'L' | 'T';
}

export interface ScheduleAnalysis {
  /** Regular-season games played */
  played: number;
  wins: number;
  /** Wins the closing moneylines expected (vig removed), over `xwGames` games, and the wins in those same games */
  xw: number | null;
  xwGames: number;
  xwWins: number;
  /** Points a game, scored and allowed, and what the closing lines implied for them ((total ± spread) / 2) */
  pf: number;
  pa: number;
  ipf: number | null;
  ipa: number | null;
  /** Against the spread and over / under: [won or over, lost or under, push] */
  ats: [number, number, number] | null;
  ou: [number, number, number] | null;
  /** Average final win % of the clubs faced, its rank (1 = hardest) among `clubs` */
  sos: number | null;
  sosRank: number | null;
  clubs: number;
  /** Record against clubs that finished above .500, and how many such games */
  vsWinning: { w: number; l: number; t: number; n: number };
  /** The four straight games against the best opponents */
  stretch: { from: number; to: number; opps: string[]; pct: number } | null;
  weeks: WeekLine[];
}

/** A moneyline's win chance before the vig is taken out */
const mlChance = (ml: number) => (ml < 0 ? -ml / (-ml + 100) : 100 / (ml + 100));

export const scheduleAnalysis = (tickets: Ticket[], table: TableRow[] | null, cell: TableRow | null): ScheduleAnalysis | null => {
  const reg = tickets.filter((t) => t.type === 'REG' && !t.bye && t.r && t.pf != null && t.pa != null && t.opp);
  if (!reg.length) return null;
  const pct = new Map((table ?? []).map((r) => [r.abbr, r.pct] as const));
  const n = reg.length;
  let wins = 0;
  let xw = 0;
  let xwGames = 0;
  let xwWins = 0;
  let ipf = 0;
  let ipa = 0;
  let lined = 0;
  const ats: [number, number, number] = [0, 0, 0];
  const ou: [number, number, number] = [0, 0, 0];
  let atsN = 0;
  let ouN = 0;
  let pf = 0;
  let pa = 0;
  const vs = { w: 0, l: 0, t: 0, n: 0 };
  for (const t of reg) {
    const g = t.game;
    const f = t.pf ?? 0;
    const a = t.pa ?? 0;
    pf += f;
    pa += a;
    if (t.r === 'W') wins += 1;
    if (g?.moneyline && g.moneyline.length === 2) {
      const away = mlChance(g.moneyline[0]);
      const home = mlChance(g.moneyline[1]);
      xw += (t.home ? home : away) / (away + home);
      xwGames += 1;
      if (t.r === 'W') xwWins += 1;
      else if (t.r === 'T') xwWins += 0.5;
    }
    if (t.fav != null) {
      const c = f - a - t.fav;
      ats[c > 0 ? 0 : c < 0 ? 1 : 2] += 1;
      atsN += 1;
    }
    if (g?.total != null) {
      const c = f + a - g.total;
      ou[c > 0 ? 0 : c < 0 ? 1 : 2] += 1;
      ouN += 1;
      if (t.fav != null) {
        ipf += (g.total + t.fav) / 2;
        ipa += (g.total - t.fav) / 2;
        lined += 1;
      }
    }
    const op = pct.get(t.opp ?? '');
    if (op != null && op > 0.5) {
      vs.n += 1;
      if (t.r === 'W') vs.w += 1;
      else if (t.r === 'L') vs.l += 1;
      else vs.t += 1;
    }
  }
  // strength of schedule: the table's own figure where it has one, ranked among every club's
  const sosOf = (r: TableRow) => (Number.isFinite(r.sos) ? r.sos : null);
  const ranked = (table ?? []).map(sosOf).filter((s): s is number => s != null).sort((x, y) => y - x);
  const sos = cell ? sosOf(cell) : null;
  const sosRank = sos != null && ranked.length ? ranked.findIndex((s) => s <= sos + 1e-9) + 1 : null;
  // the hardest four games in a row, by the opponents' final win %
  let stretch: ScheduleAnalysis['stretch'] = null;
  if (pct.size && n >= 4) {
    for (let i = 0; i + 4 <= n; i += 1) {
      const four = reg.slice(i, i + 4);
      const p = four.reduce((s, t) => s + (pct.get(t.opp ?? '') ?? 0), 0) / 4;
      if (!stretch || p > stretch.pct) stretch = { from: four[0].week, to: four[3].week, opps: four.map((t) => t.opp ?? ''), pct: p };
    }
  }
  return {
    played: n,
    wins,
    xw: xwGames ? xw : null,
    xwGames,
    xwWins,
    pf: pf / n,
    pa: pa / n,
    ipf: lined ? ipf / lined : null,
    ipa: lined ? ipa / lined : null,
    ats: atsN ? ats : null,
    ou: ouN ? ou : null,
    sos,
    sosRank,
    clubs: ranked.length,
    vsWinning: vs,
    stretch,
    weeks: reg.map((t) => ({ week: t.week, opp: t.opp ?? '', margin: (t.pf ?? 0) - (t.pa ?? 0), fav: t.fav, r: t.r as 'W' | 'L' | 'T' })),
  };
};

/** One club's figure on a league board */
export interface BoardRow {
  abbr: string;
  /** What the list shows, right-aligned, and a smaller line under it */
  display: string;
  sub?: string;
  /** Sort value (higher first unless the board says lower is better); null: not ranked ("NQ") */
  v: number | null;
}
export interface LeagueBoard {
  title: string;
  sub: string;
  rows: BoardRow[];
}

const one = (n: number) => n.toFixed(1);
const pct3 = (n: number) => n.toFixed(3).replace(/^0/, '');
const rec = (w: number, l: number, t = 0) => `${w}-${l}${t ? `-${t}` : ''}`;
const share = (w: number, l: number, t = 0) => (w + l + t ? (w + t / 2) / (w + l + t) : null);

/** Every club's schedule analysis for the season, as boards to rank a figure against the league (owner: "make each expand
 *  into a list with the rankings similar to the skill grades ones"). Ties keep the same order every time (club code). */
export type BoardKey = 'wins' | 'xw' | 'sos' | 'vs500' | 'pf' | 'pa' | 'ats' | 'ou';
export const leagueBoard = (
  key: BoardKey,
  league: { abbr: string; a: ScheduleAnalysis }[],
): LeagueBoard => {
  const spec: Record<BoardKey, { title: string; sub: string; low?: boolean; row: (a: ScheduleAnalysis) => Omit<BoardRow, 'abbr'> }> = {
    wins: { title: 'Wins', sub: 'Regular season', row: (a) => ({ v: a.wins + (a.xw != null ? a.xwWins - a.xw : 0) / 1000, display: String(a.wins), sub: a.xw != null ? `${one(a.xw)} expected` : undefined }) },
    xw: { title: 'Wins over expected', sub: 'Wins against the closing moneylines', row: (a) => (a.xw != null ? { v: a.xwWins - a.xw, display: `${a.xwWins - a.xw >= 0 ? '+' : '−'}${one(Math.abs(a.xwWins - a.xw))}`, sub: `${a.xwWins} vs ${one(a.xw)}` } : { v: null, display: '–' }) },
    sos: { title: 'Strength of schedule', sub: 'Opponents’ win % · hardest first', row: (a) => (a.sos != null ? { v: a.sos, display: pct3(a.sos) } : { v: null, display: '–' }) },
    vs500: { title: 'vs .500+ clubs', sub: 'Record against winning clubs', row: (a) => { const s = share(a.vsWinning.w, a.vsWinning.l, a.vsWinning.t); return s != null ? { v: s + a.vsWinning.n / 1000, display: rec(a.vsWinning.w, a.vsWinning.l, a.vsWinning.t), sub: `${a.vsWinning.n} game${a.vsWinning.n === 1 ? '' : 's'}` } : { v: null, display: '0 games' }; } },
    pf: { title: 'Points for', sub: 'Points a game', row: (a) => ({ v: a.pf, display: one(a.pf), sub: a.ipf != null ? `${one(a.ipf)} implied` : undefined }) },
    pa: { title: 'Points against', sub: 'Points a game allowed · fewest first', low: true, row: (a) => ({ v: a.pa, display: one(a.pa), sub: a.ipa != null ? `${one(a.ipa)} implied` : undefined }) },
    ats: { title: 'Against the spread', sub: 'Cover % · best first', row: (a) => { const s = a.ats ? share(a.ats[0], a.ats[1], a.ats[2]) : null; return s != null && a.ats ? { v: s, display: rec(a.ats[0], a.ats[1], a.ats[2]), sub: `${Math.round(s * 100)}%` } : { v: null, display: '–' }; } },
    ou: { title: 'Over / under', sub: 'Overs % · most overs first', row: (a) => { const s = a.ou ? share(a.ou[0], a.ou[1], a.ou[2]) : null; return s != null && a.ou ? { v: s, display: rec(a.ou[0], a.ou[1], a.ou[2]), sub: `${Math.round(s * 100)}% over` } : { v: null, display: '–' }; } },
  };
  const s = spec[key];
  const rows = league.map(({ abbr, a }) => ({ abbr, ...s.row(a) }));
  rows.sort((x, y) => (x.v == null ? 1 : 0) - (y.v == null ? 1 : 0) || (x.v != null && y.v != null ? (s.low ? x.v - y.v : y.v - x.v) : 0) || x.abbr.localeCompare(y.abbr));
  return { title: s.title, sub: s.sub, rows };
};

/** Each club's analysis from the whole season's games (ticketsOf per club, the table's row as its cell) */
export const leagueAnalyses = (league: GameDetail[], table: TableRow[]): { abbr: string; a: ScheduleAnalysis }[] =>
  table.flatMap((row) => {
    // ticketsOf reads one club's games
    const a = scheduleAnalysis(ticketsOf(league.filter((g) => g.away === row.abbr || g.home === row.abbr), row.abbr), table, row);
    return a ? [{ abbr: row.abbr, a }] : [];
  });
