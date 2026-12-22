import type { GameLog } from '@/utils/gameLogs';
import { rowsOf } from '@/utils/gameLogs';
import type { InjuryCode } from '@/utils/injuries';
import type { LabFile, UpcomingGame } from '@/utils/nflLabData';
import { rng } from '@/utils/teamLab';
import { kickPoints } from '@/utils/kicking';

/**
 * NFL edition fantasy engine (pure): scoring, rule-based weekly projections, the salary-cap builder and the snake draft.
 *
 * Projection (per player, per upcoming week): ONE shared weekly projection (`projectSkill`, below) for QB / RB / WR / TE, used by the
 * Fantasy hub, the player card and the trade tool. A kicker keeps his weighted per-game points (lab.json `kp`), and the defence's line
 * its last eight games scaled by how well the opponent scores; zero on a bye (a club missing from the week in upcoming.json).
 */

export type FPos = 'QB' | 'RB' | 'WR' | 'TE' | 'K';
export interface FSlot {
  id: string;
  label: string;
  positions: FPos[] | ['DST'];
}
export const F_SLOTS: FSlot[] = [
  { id: 'qb', label: 'QB', positions: ['QB'] },
  { id: 'rb1', label: 'RB', positions: ['RB'] },
  { id: 'rb2', label: 'RB', positions: ['RB'] },
  { id: 'wr1', label: 'WR', positions: ['WR'] },
  { id: 'wr2', label: 'WR', positions: ['WR'] },
  { id: 'te1', label: 'TE', positions: ['TE'] },
  { id: 'flex', label: 'FLEX', positions: ['RB', 'WR', 'TE'] },
  { id: 'k', label: 'K', positions: ['K'] },
  { id: 'dst', label: 'D/ST', positions: ['DST'] },
];
export type FLineup = Record<string, string>;
export const FANTASY_IDS = F_SLOTS.map((s) => s.id);
export const emptyF = (): FLineup => ({});
export const fFilled = (l: FLineup) => FANTASY_IDS.filter((id) => l[id]).length;
export const fPos = (key: string): FPos | 'DST' => (key.startsWith('DST:') ? 'DST' : (key.slice(0, key.indexOf(':')) as FPos));
export const canFill = (slot: FSlot, key: string) => (slot.positions as string[]).includes(fPos(key));
export const setF = (l: FLineup, id: string, key: string): FLineup => {
  const next = { ...l };
  if (key) Object.keys(next).forEach((k) => next[k] === key && (next[k] = ''));
  next[id] = key;
  return next;
};

// ---------- Scoring ----------

export interface Scoring {
  passYd: number;
  passTd: number;
  int: number;
  rushYd: number;
  rushTd: number;
  rec: number;
  recYd: number;
  recTd: number;
  fumble: number;
  twoPt: number;
  /** punt / kick return touchdown (nflverse scores it as a touchdown); absent on a saved custom set = 6 */
  stTd?: number;
}
export type ScoringId = 'ppr' | 'half' | 'std' | 'custom';
const BASE: Scoring = { passYd: 0.04, passTd: 4, int: -2, rushYd: 0.1, rushTd: 6, rec: 1, recYd: 0.1, recTd: 6, fumble: -2, twoPt: 2 };
export const SCORING: Record<Exclude<ScoringId, 'custom'>, Scoring> = {
  ppr: { ...BASE, rec: 1 },
  half: { ...BASE, rec: 0.5 },
  std: { ...BASE, rec: 0 },
};
export const SCORING_LABELS: Record<ScoringId, string> = { ppr: 'PPR', half: 'Half PPR', std: 'Standard', custom: 'Custom' };
export const SCORING_FIELDS: { id: keyof Scoring; label: string; step: number }[] = [
  { id: 'passYd', label: 'Pass yard', step: 0.01 },
  { id: 'passTd', label: 'Pass TD', step: 1 },
  { id: 'int', label: 'INT', step: 1 },
  { id: 'rushYd', label: 'Rush yard', step: 0.01 },
  { id: 'rushTd', label: 'Rush TD', step: 1 },
  { id: 'rec', label: 'Reception', step: 0.5 },
  { id: 'recYd', label: 'Rec yard', step: 0.01 },
  { id: 'recTd', label: 'Rec TD', step: 1 },
  { id: 'fumble', label: 'Fumble lost', step: 1 },
  { id: 'twoPt', label: '2-pt', step: 1 },
];
/** Points for a components array (lab.json `f` order). */
export const pointsOf = (f: number[], s: Scoring): number =>
  f[0] * s.passYd + f[1] * s.passTd + f[2] * s.int + f[3] * s.rushYd + f[4] * s.rushTd + f[5] * s.rec + f[6] * s.recYd + f[7] * s.recTd + f[8] * s.fumble + f[9] * s.twoPt;
/** The same for one game-log row (nflverse column names). */
export const rowPoints = (r: Record<string, number | string | null>, s: Scoring): number => {
  const n = (c: string) => Number(r[c] ?? 0) || 0;
  // a kicker's week: the row carries field goals by distance (nflverse scores none for him)
  if ('fg_made' in r || 'fg_att' in r || 'pat_made' in r || Object.keys(r).some((k) => k.startsWith('fg_made_') || k.startsWith('fg_missed_'))) return kickPoints(r);
  return n('special_teams_tds') * (s.stTd ?? 6) + pointsOf(
    [n('passing_yards'), n('passing_tds'), n('passing_interceptions'), n('rushing_yards'), n('rushing_tds'), n('receptions'), n('receiving_yards'), n('receiving_tds'), n('fumbles_lost_total'), n('passing_2pt_conversions') + n('rushing_2pt_conversions') + n('receiving_2pt_conversions')],
    s,
  );
};
const paBand = (pa: number) => (pa === 0 ? 10 : pa <= 6 ? 7 : pa <= 13 ? 4 : pa <= 20 ? 1 : pa <= 27 ? 0 : pa <= 34 ? -1 : -4);
/** A team defence's game: [week, sacks, INT, fumble recoveries, TDs, safeties, blocks, points allowed]. */
export const dstPoints = (r: number[]) => r[1] + 2 * r[2] + 2 * r[3] + 6 * r[4] + 2 * r[5] + 2 * r[6] + paBand(r[7]);

// ---------- Schedule ----------

export interface Sched {
  /** club → week → opponent */
  byClub: Map<string, Map<number, { opp: string; home: boolean }>>;
  /** weeks still to play, from the first week most clubs have not played */
  weeks: number[];
  next: number;
  clubs: string[];
  /** club → its real bye week (fantasy.json), when known: a club missing from a week is then on bye only in that week */
  byes?: Map<string, number>;
}
/**
 * The schedule from the coming games. With the clubs' bye weeks, a week some clubs have already played (a Thursday or
 * Thanksgiving game gone from the feed) is not a slate: the slate starts at the first week every club either plays or
 * has its bye, so one "this week" holds for every page (UX audit 1.2).
 */
export const buildSched = (games: UpcomingGame[], clubs: string[], byes?: Map<string, number>): Sched => {
  const byClub = new Map<string, Map<number, { opp: string; home: boolean }>>();
  const per = new Map<number, number>();
  games.forEach((g) => {
    per.set(g.week, (per.get(g.week) ?? 0) + 1);
    if (!byClub.has(g.home)) byClub.set(g.home, new Map());
    if (!byClub.has(g.away)) byClub.set(g.away, new Map());
    byClub.get(g.home)!.set(g.week, { opp: g.away, home: true });
    byClub.get(g.away)!.set(g.week, { opp: g.home, home: false });
  });
  const off = (w: number) => (byes ? [...byes.values()].filter((b) => b === w).length : 0);
  const whole = (w: number, n: number) => !byes || byes.size < clubs.length || 2 * n + off(w) >= clubs.length;
  const weeks = [...per.entries()].filter(([w, n]) => n >= 8 && whole(w, n)).map(([w]) => w).sort((a, b) => a - b);
  return { byClub, weeks, next: weeks[0] ?? 0, clubs, byes };
};
/** On bye that week: his club's real bye when known; otherwise (no bye data) any week without a game. */
export const isBye = (s: Sched, club: string, week: number) =>
  s.byes?.has(club) ? s.byes.get(club) === week : !s.byClub.get(club)?.has(week);

// ---------- Projections ----------

// ---------- The shared weekly projection (QB / RB / WR / TE) ----------

export type ProjPos = 'QB' | 'RB' | 'WR' | 'TE';
/** A player's decayed inputs (lab.json `x`): the stat vector in `pointsOf` order (10), targets, carries, pass attempts, career games. */
export type ProjX = number[];
/**
 * Expected points from usage: a + b targets + c carries + d pass attempts, fitted on 2017-2025 PPR weekly lines (RB's attempts term
 * fitted to 2.32, an artifact of too few RB passers, so it is 0).
 */
export const XFP: Record<ProjPos, [number, number, number, number]> = {
  QB: [0.03, 0.81, 0.95, 0.37],
  RB: [0.28, 1.22, 0.69, 0],
  WR: [2.5, 1.35, 1.03, 0.26],
  TE: [1.39, 1.47, 0.83, 0.32],
};
/** Weight of the usage-implied term against his own scoring form, by position (offline backtest, 2017-2025). */
export const PROJ_WX: Record<ProjPos, number> = { QB: 0.5, RB: 0.35, WR: 0.2, TE: 0.2 };
/** Fewer career games than this: the usage term alone, marked low confidence. */
export const PROJ_MIN_GAMES = 3;
/** A game's weight is 0.5^(g/4) for the game g games back: built into lab.json `x` (scripts/nfl/lab_data.py). */
export const PROJ_HALF_LIFE = 4;
export const isProjPos = (p: string): p is ProjPos => p === 'QB' || p === 'RB' || p === 'WR' || p === 'TE';
/** The league's scoring for one position (a TE premium adds to every TE reception). */
export const projScoring = (kind: Exclude<ScoringId, 'custom'>, pos: string, tePremium = false): Scoring => {
  const s = SCORING[kind];
  return tePremium && pos === 'TE' ? { ...s, rec: s.rec + 0.5 } : s;
};
/** His per-game base under a scoring: (1 - wx) form + wx usage-implied; null when he has no game on file. */
export const projBase = (pos: ProjPos, x: ProjX | undefined, s: Scoring): { base: number; low: boolean } | null => {
  if (!x || !(x[13] > 0)) return null;
  const f = x.slice(0, 10);
  const form = pointsOf(f, s);
  const [a, b, c, d] = XFP[pos];
  // usage points are PPR; a different scoring moves them by what it moves his own line
  const xfp = a + b * x[10] + c * x[11] + d * x[12] + (form - pointsOf(f, SCORING.ppr));
  const low = x[13] < PROJ_MIN_GAMES;
  const wx = low ? 1 : PROJ_WX[pos];
  return { base: Math.max(0, (1 - wx) * form + wx * xfp), low };
};
/** The data `oppFactor` reads: fantasy.json `d` (defence -> position -> [PPR allowed per game, rank, games]). */
export type OppTable = Record<string, Record<string, [number, number, number] | undefined>>;
const leagueMeans = new WeakMap<OppTable, Record<string, number>>();
/** Opponent factor: clamp(r'^0.5, 0.85, 1.15), r' = 1 + n/(n+6) (r - 1), r = points he allows to the position per game over the league mean. 1 with no data. */
export const oppFactor = (d: OppTable | null | undefined, opp: string | null | undefined, pos: string): number => {
  const row = d && opp ? d[opp]?.[pos] : undefined;
  if (!d || !row) return 1;
  let m = leagueMeans.get(d);
  if (!m) leagueMeans.set(d, (m = {}));
  if (m[pos] === undefined) {
    const v = Object.values(d).map((x) => x[pos]?.[0]).filter((y): y is number => typeof y === 'number');
    m[pos] = v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  }
  if (!(m[pos] > 0)) return 1;
  const n = row[2];
  const rr = 1 + (n / (n + 6)) * (row[0] / m[pos] - 1);
  return Math.min(1.15, Math.max(0.85, Math.sqrt(Math.max(0, rr))));
};
/** IR keeps a player out at least this many games (the IR minimum). */
export const PROJ_IR_GAMES = 4;
/** Availability for his `gameIdx`-th coming game (0 = the next one): 0 out, 0.3 Doubtful, 0.9 Questionable; a bye or no game is the caller's 0. */
export const availOf = (code: string | undefined, gameIdx: number): number => {
  if (code === 'IR') return gameIdx < PROJ_IR_GAMES ? 0 : 1;
  if (gameIdx !== 0) return 1;
  return code === 'Out' ? 0 : code === 'Doubtful' ? 0.3 : code === 'Questionable' ? 0.9 : 1;
};
/** Decayed share of his club's recent games in which he took a real part that reads as a full-time role (backtest: 0.75 beats 0.5 and 0.4). */
export const PROJ_SHARE_FULL = 0.75;
/**
 * Expected playing time, 0..1: his decayed share of his club's games (lab.json `x` slot 14, since he arrived: a rookie's two full
 * games read 1, a veteran who has barely played this season reads near 0), over PROJ_SHARE_FULL. 1 when the share is not on file.
 */
export const shareOf = (x: ProjX | undefined): number => (x && typeof x[14] === 'number' ? Math.min(1, Math.max(0, x[14] / PROJ_SHARE_FULL)) : 1);
/** The projection for one game: base x opponent factor x availability x expected playing time. */
export const projectSkill = (base: number, opp: number, avail: number, share = 1): number => base * opp * avail * share;

export interface Ctx {
  lab: LabFile;
  sched: Sched;
  scoring: Scoring;
  injured: Map<string, InjuryCode>;
  /** fantasy.json (the opponents' points allowed); without it every opponent factor is 1 */
  fan?: { d: OppTable } | null;
}
const leaguePf = (lab: LabFile) => {
  const v = Object.values(lab.teams).map((t) => t.pf);
  return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
};
/** Defence's per-game fantasy mean over its last 8 games. */
const dstBase = (lab: LabFile, club: string) => {
  const rows = (lab.dst[club] ?? []).slice(-8);
  return rows.length ? rows.reduce((s, r) => s + dstPoints(r), 0) / rows.length : 0;
};
/** His club's games in the slate weeks before `week` (the index of that game among his coming games). */
const gamesBefore = (c: Ctx, club: string, week: number) => c.sched.weeks.filter((w) => w < week && c.sched.byClub.get(club)?.has(w)).length;
export const projectWeek = (c: Ctx, key: string, week: number): number => {
  if (key.startsWith('DST:')) {
    const club = key.slice(4);
    const opp = c.sched.byClub.get(club)?.get(week)?.opp;
    if (!opp) return 0;
    const lg = leaguePf(c.lab);
    const f = Math.min(1.3, Math.max(0.75, Math.pow(lg / Math.max(8, c.lab.teams[opp]?.pf ?? lg), 0.6)));
    return dstBase(c.lab, club) * f;
  }
  const lp = c.lab.p[key];
  if (!lp) return 0;
  const g = c.sched.byClub.get(lp.t)?.get(week);
  if (!g) return 0;
  const pos = fPos(key);
  if (pos === 'K') return Math.max(0, lp.kp ?? 0) * (c.lab.teams[g.opp]?.vs?.K ?? 1) * availOf(c.injured.get(key), gamesBefore(c, lp.t, week));
  if (!isProjPos(pos)) return 0;
  const b = projBase(pos, c.lab.x?.[key], c.scoring);
  if (!b) return 0;
  return projectSkill(b.base, oppFactor(c.fan?.d, g.opp, pos), availOf(c.injured.get(key), gamesBefore(c, lp.t, week)), shareOf(c.lab.x?.[key]));
};
/** The next `k` weeks (default 4) summed: the auto-builder's value. */
export const projectRest = (c: Ctx, key: string, k = 4) => c.sched.weeks.slice(0, k).reduce((s, w) => s + projectWeek(c, key, w), 0);

// ---------- Salary ----------

/** The game's salary, or for a defence a price by points allowed (best defence 20, worst 5). */
export const salaryOf = (lab: LabFile, key: string): number => {
  if (key.startsWith('DST:')) {
    const pas = Object.entries(lab.teams).sort((a, b) => a[1].pa - b[1].pa).map(([t]) => t);
    const i = pas.indexOf(key.slice(4));
    return i < 0 ? 5 : Math.round(20 - (15 * i) / Math.max(1, pas.length - 1));
  }
  return lab.p[key]?.s ?? 0;
};

// ---------- Candidate pool ----------

export interface Cand {
  key: string;
  pos: FPos | 'DST';
  salary: number;
  value: number;
  club: string;
}
export const candidates = (c: Ctx): Cand[] => {
  const out: Cand[] = [];
  Object.entries(c.lab.p).forEach(([key, lp]) => {
    const pos = fPos(key);
    if (pos === 'DST' || !['QB', 'RB', 'WR', 'TE', 'K'].includes(pos) || lp.n < 3 || lp.s <= 0) return;
    const value = projectRest(c, key);
    if (value > 0) out.push({ key, pos, salary: lp.s, value, club: lp.t });
  });
  Object.keys(c.lab.teams).forEach((t) => {
    const key = `DST:${t}`;
    out.push({ key, pos: 'DST', salary: salaryOf(c.lab, key), value: projectRest(c, key), club: t });
  });
  return out;
};

// ---------- Salary-cap builder: beam search over the slots, then a swap pass ----------

export interface BuildOpts {
  cap: number;
  locks: FLineup;
  excludes: Set<string>;
}
const ORDER = ['dst', 'k', 'qb', 'te1', 'wr1', 'wr2', 'rb1', 'rb2', 'flex'];
export const buildBest = (cands: Cand[], { cap, locks, excludes }: BuildOpts): { lineup: FLineup; cost: number; value: number } | null => {
  const byKey = new Map(cands.map((x) => [x.key, x]));
  const slotCands = (slot: FSlot) => cands.filter((x) => canFill(slot, x.key) && !excludes.has(x.key));
  const minSal = (slot: FSlot) => Math.min(...slotCands(slot).map((x) => x.salary), 999);
  type St = { s: FLineup; cost: number; val: number };
  let states: St[] = [{ s: {}, cost: 0, val: 0 }];
  ORDER.forEach((id, i) => {
    const slot = F_SLOTS.find((x) => x.id === id)!;
    const rest = ORDER.slice(i + 1).reduce((a, r) => a + minSal(F_SLOTS.find((x) => x.id === r)!), 0);
    const lock = locks[id] ? byKey.get(locks[id]) : undefined;
    const pool = lock ? [lock] : slotCands(slot);
    const top = [...pool].sort((a, b) => b.value - a.value).slice(0, 16);
    const eff = [...pool].sort((a, b) => b.value / (b.salary + 4) - a.value / (a.salary + 4)).slice(0, 10);
    const bag = new Map<string, Cand>();
    [...top, ...eff, ...(lock ? [lock] : [])].forEach((x) => bag.set(x.key, x));
    const next: St[] = [];
    states.forEach((st) => {
      const used = new Set(Object.values(st.s));
      bag.forEach((x) => {
        if (used.has(x.key) || st.cost + x.salary + rest > cap) return;
        next.push({ s: { ...st.s, [id]: x.key }, cost: st.cost + x.salary, val: st.val + x.value });
      });
    });
    // keep the cost / value frontier plus the highest-value states
    next.sort((a, b) => a.cost - b.cost || b.val - a.val);
    const keep: St[] = [];
    let bestVal = -1;
    next.forEach((st) => {
      if (st.val > bestVal + 1e-9) {
        keep.push(st);
        bestVal = st.val;
      }
    });
    const topVal = [...next].sort((a, b) => b.val - a.val).slice(0, 120);
    const merged = new Map<string, St>();
    [...keep, ...topVal].forEach((st) => merged.set(Object.values(st.s).sort().join('|'), st));
    states = [...merged.values()];
  });
  let best = states.sort((a, b) => b.val - a.val)[0];
  if (!best) return null;
  // swap pass: replace one unlocked slot with anyone cheaper-or-equal in total that adds value
  let improved = true;
  while (improved) {
    improved = false;
    for (const slot of F_SLOTS) {
      if (locks[slot.id]) continue;
      const cur = byKey.get(best.s[slot.id]);
      if (!cur) continue;
      const used = new Set(Object.values(best.s));
      for (const x of slotCands(slot)) {
        if (used.has(x.key) && x.key !== cur.key) continue;
        const cost = best.cost - cur.salary + x.salary;
        if (cost <= cap && x.value > cur.value + 1e-6) {
          best = { s: { ...best.s, [slot.id]: x.key }, cost, val: best.val - cur.value + x.value };
          improved = true;
          break;
        }
      }
    }
  }
  return { lineup: best.s, cost: best.cost, value: best.val };
};

export const costOf = (lab: LabFile, l: FLineup) => FANTASY_IDS.reduce((s, id) => s + (l[id] ? salaryOf(lab, l[id]) : 0), 0);

// ---------- Snake draft ----------

export interface DraftPick {
  round: number;
  team: number;
  key: string;
}
export interface DraftState {
  teams: number;
  me: number;
  picks: DraftPick[];
  seed: number;
}
export const DRAFT_ROUNDS = 9;
export const draftOrder = (teams: number): number[] => Array.from({ length: DRAFT_ROUNDS }, (_, r) => (r % 2 === 0 ? [...Array(teams).keys()] : [...Array(teams).keys()].reverse())).flat();
export const onClock = (d: DraftState): number | null => (d.picks.length >= d.teams * DRAFT_ROUNDS ? null : draftOrder(d.teams)[d.picks.length]);
const CAP: Record<string, number> = { QB: 1, RB: 3, WR: 3, TE: 2, K: 1, DST: 1 };
export const teamPicks = (d: DraftState, team: number) => d.picks.filter((p) => p.team === team).map((p) => p.key);
export const canDraft = (d: DraftState, team: number, key: string) => {
  const mine = teamPicks(d, team);
  const pos = fPos(key);
  if (mine.filter((k) => fPos(k) === pos).length >= CAP[pos]) return false;
  // flex: at most 3 RB + WR + TE beyond the required starters
  const flexOk = mine.filter((k) => ['RB', 'WR', 'TE'].includes(fPos(k))).length < 6;
  return pos === 'QB' || pos === 'DST' || pos === 'K' || flexOk;
};
/** Value over replacement: his rest-of-season projection minus the 10th best at the position (QB 12th), the CPU's board. */
export const boardOf = (cands: Cand[]) => {
  const rep: Record<string, number> = {};
  (['QB', 'RB', 'WR', 'TE', 'K', 'DST'] as const).forEach((pos) => {
    const v = cands.filter((c) => c.pos === pos).map((c) => c.value).sort((a, b) => b - a);
    rep[pos] = v[Math.min(v.length - 1, pos === 'QB' ? 11 : pos === 'DST' || pos === 'K' ? 9 : pos === 'TE' ? 9 : 17)] ?? 0;
  });
  return cands.map((c) => ({ ...c, vorp: c.value - rep[c.pos] })).sort((a, b) => b.vorp - a.vorp);
};
/** Starter slots still empty after `keys` (the nine picks fill the nine slots exactly: QB, 2 RB, 2 WR, TE, FLEX, K, D/ST). */
const slotsOpen = (keys: string[]) => {
  const n = (pos: string) => keys.filter((k) => fPos(k) === pos).length;
  const flexUsed = Math.max(0, n('RB') - 2) + Math.max(0, n('WR') - 2) + Math.max(0, n('TE') - 1) > 0;
  return Math.max(0, 1 - n('QB')) + Math.max(0, 2 - n('RB')) + Math.max(0, 2 - n('WR')) + Math.max(0, 1 - n('TE')) + Math.max(0, 1 - n('K')) + Math.max(0, 1 - n('DST')) + (flexUsed ? 0 : 1);
};
/**
 * `needy`: the pick must keep every starter slot fillable with the picks left (the Auto-finish for the user's own team,
 * which used to leave a slot empty); the CPU owners keep their taste.
 */
export const cpuPick = (d: DraftState, board: ReturnType<typeof boardOf>, team: number, needy = false): string | null => {
  const taken = new Set(d.picks.map((p) => p.key));
  const r = rng(d.seed + d.picks.length * 7919);
  const mine = teamPicks(d, team);
  const left = DRAFT_ROUNDS - mine.length;
  const free = board.filter((c) => !taken.has(c.key) && canDraft(d, team, c.key));
  // (a squad the user already skewed may no longer be completable: then the plain pick)
  const fit = needy ? free.filter((c) => slotsOpen([...mine, c.key]) <= left - 1) : free;
  const open = (fit.length ? fit : free).slice(0, 6);
  if (!open.length) return null;
  // mostly the best value, sometimes the next man (every owner has a taste)
  const i = r() < 0.62 ? 0 : r() < 0.6 ? 1 : r() < 0.6 ? 2 : Math.min(open.length - 1, 3);
  return open[Math.min(i, open.length - 1)].key;
};
/** Put a drafted squad into the lineup slots: the best back / receiver / end fill their slots, the next best the FLEX. */
export const lineupFromPicks = (keys: string[], value: (k: string) => number): FLineup => {
  const by = (pos: string) => keys.filter((k) => fPos(k) === pos).sort((a, b) => value(b) - value(a));
  const l: FLineup = {};
  const qb = by('QB')[0];
  const rbs = by('RB');
  const wrs = by('WR');
  const tes = by('TE');
  if (qb) l.qb = qb;
  if (rbs[0]) l.rb1 = rbs[0];
  if (rbs[1]) l.rb2 = rbs[1];
  if (wrs[0]) l.wr1 = wrs[0];
  if (wrs[1]) l.wr2 = wrs[1];
  if (tes[0]) l.te1 = tes[0];
  const flex = [rbs[2], wrs[2], tes[1]].filter(Boolean).sort((a, b) => value(b) - value(a))[0];
  if (flex) l.flex = flex;
  const kk = by('K')[0];
  if (kk) l.k = kk;
  const dst = by('DST')[0];
  if (dst) l.dst = dst;
  return l;
};

// ---------- Replay: what the lineup actually scored this season ----------

export interface WeekLine {
  week: number;
  /** points by slot id */
  slots: Record<string, number>;
  total: number;
  bye: string[];
}
/** `logs`: key → his game log. A week where he has no game is 0 (bye, inactive). Season = lab.season. */
export const replay = (lab: LabFile, l: FLineup, logs: Map<string, GameLog | null | undefined>, scoring: Scoring, throughWeek: number): WeekLine[] => {
  const rows = new Map<string, Map<number, number>>();
  Object.values(l).filter((k) => k && !k.startsWith('DST:')).forEach((k) => {
    const m = new Map<number, number>();
    rowsOf(logs.get(k)).forEach((r) => {
      if (r.season === lab.season && r.type === 'REG') m.set(Number(r.week), rowPoints(r, scoring));
    });
    rows.set(k, m);
  });
  const out: WeekLine[] = [];
  for (let w = 1; w <= throughWeek; w += 1) {
    const slots: Record<string, number> = {};
    const bye: string[] = [];
    FANTASY_IDS.forEach((id) => {
      const k = l[id];
      if (!k) return;
      if (k.startsWith('DST:')) {
        const row = (lab.dst[k.slice(4)] ?? []).find((x) => x[0] === w);
        if (row) slots[id] = dstPoints(row);
        // the bundle's defence rows end before the live weeks: past its last row nothing is known, which is not a bye
        else if (w <= Math.max(0, ...(lab.dst[k.slice(4)] ?? []).map((x) => x[0]))) bye.push(id);
      } else {
        const v = rows.get(k)?.get(w);
        if (v == null) bye.push(id);
        else slots[id] = v;
      }
    });
    out.push({ week: w, slots, total: Object.values(slots).reduce((a, b) => a + b, 0), bye });
  }
  return out;
};
