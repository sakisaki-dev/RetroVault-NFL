import type { LeagueData, Player, Position } from '@/types/player';
import { AWARD_POINTS, isDefensivePosition } from './stats';
import { leagueScore } from './ovr';

/**
 * Advanced analytics for the Stats hub. Pure functions over CAREER totals only (no per-season data).
 * Every metric carries a one-line definition and an inclusive (>=) minimum-sample rule; players below
 * the minimum get no value and never enter a position average or percentile.
 * See docs/STATS_REFERENCE.md, "Advanced metrics".
 */

export const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'];

/** Minimum samples (inclusive). Shared with the record book so the two never disagree. */
export const ADV_MIN = {
  qbAttempts: 200,
  touches: 100,
  receptions: 50,
  games: 16,
  defGames: 32,
  fgAttempts: 60,
  fgAttempts40: 30,
  fgAttempts50: 15,
  xpAttempts: 100,
} as const;

/** Replacement level for Value Over Replacement: this percentile of League Score at the position. */
export const REPLACEMENT_PERCENTILE = 20;

// ---------- Small helpers ----------

const n = (p: Player, key: string): number => {
  const v = (p as unknown as Record<string, unknown>)[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const ratio = (a: number, b: number) => (b > 0 ? a / b : NaN);

/** Touches: carries + catches (RB), catches (WR/TE). */
export const touches = (p: Player) =>
  p.position === 'RB' ? n(p, 'rushAtt') + n(p, 'receptions') : n(p, 'receptions');
/** Scrimmage yards: rush + receiving (QBs are not included in this family). */
const scrimYds = (p: Player) => n(p, 'rushYds') + n(p, 'recYds');
const skillTD = (p: Player) => n(p, 'rushTD') + n(p, 'recTD');

/** Official NFL passer rating. Each component is clamped to 0–2.375. */
export const passerRating = (p: Player) => {
  const att = n(p, 'attempts');
  if (att <= 0) return NaN;
  const a = clamp((n(p, 'completions') / att - 0.3) * 5, 0, 2.375);
  const b = clamp((n(p, 'passYds') / att - 3) * 0.25, 0, 2.375);
  const c = clamp((n(p, 'passTD') / att) * 20, 0, 2.375);
  const d = clamp(2.375 - (n(p, 'interceptions') / att) * 25, 0, 2.375);
  return ((a + b + c + d) / 6) * 100;
};

/** Award points as weighted in Dominance (config/stats.ts AWARD_POINTS); defenders' `opoy` is DPOY. */
export const awardPoints = (p: Player) =>
  AWARD_POINTS.ring * p.rings +
  AWARD_POINTS.mvp * p.mvp +
  (isDefensivePosition(p.position) ? AWARD_POINTS.dpoy : AWARD_POINTS.opoy) * p.opoy +
  AWARD_POINTS.sbmvp * p.sbmvp +
  AWARD_POINTS.roty * p.roty;

// ---------- Context (position-level baselines) ----------

export interface AdvContext {
  /** League Score at REPLACEMENT_PERCENTILE for each position. */
  replacement: Partial<Record<Position, number>>;
}

/** Linear-interpolated percentile (0–100) of a numeric list. */
export const quantile = (values: number[], pct: number) => {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = (pct / 100) * (s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
};

export const buildContext = (players: Player[]): AdvContext => {
  const replacement: Partial<Record<Position, number>> = {};
  // One pass over the players (was one filter per position)
  const byPos = new Map<Position, number[]>();
  for (const p of players) {
    if (p.isRealLegend) continue;
    const list = byPos.get(p.position);
    if (list) list.push(leagueScore(p));
    else byPos.set(p.position, [leagueScore(p)]);
  }
  POSITIONS.forEach((pos) => {
    const scores = byPos.get(pos);
    if (scores && scores.length > 0) replacement[pos] = quantile(scores, REPLACEMENT_PERCENTILE);
  });
  return { replacement };
};

// ---------- Metric catalogue ----------

export type MetricFamily = 'Passing' | 'Skill' | 'Defense' | 'Line' | 'Kicking' | 'Value';

export interface AdvMetric {
  id: string;
  label: string;
  short: string;
  family: MetricFamily;
  /** One-line definition, shown on hover/focus everywhere the metric appears. */
  definition: string;
  /** Minimum sample, printed next to the metric (e.g. "min 200 att"). */
  minLabel: string;
  positions: Position[];
  decimals: number;
  suffix?: string;
  /** Lower is better (INT%, fumble rate): percentiles and + index are inverted. */
  lowerIsBetter?: boolean;
  /** False when a ratio to the position mean is meaningless (VOR is centered near zero). */
  plus: boolean;
  /** Describes style, not quality (rush share): kept out of the better/worse heat grid. */
  styleOnly?: boolean;
  qualifies: (p: Player) => boolean;
  value: (p: Player, ctx: AdvContext) => number;
}

const minAtt = (p: Player) => n(p, 'attempts') >= ADV_MIN.qbAttempts;
const minGames = (p: Player) => p.games >= ADV_MIN.games;
const minDefGames = (p: Player) => p.games >= ADV_MIN.defGames;
const minTouches = (p: Player) =>
  p.position === 'RB' ? touches(p) >= ADV_MIN.touches : n(p, 'receptions') >= ADV_MIN.receptions;

const SKILL: Position[] = ['RB', 'WR', 'TE'];
const DEF: Position[] = ['LB', 'DB', 'DL'];

export const ADV_METRICS: AdvMetric[] = [
  // Passing
  {
    id: 'passerRating',
    label: 'Passer Rating',
    short: 'Rate',
    family: 'Passing',
    definition: 'Official NFL passer rating from Cmp%, Y/A, TD% and INT%, each component clamped to 0–2.375 (max 158.3).',
    minLabel: `min ${ADV_MIN.qbAttempts} att`,
    positions: ['QB'],
    decimals: 1,
    plus: true,
    qualifies: minAtt,
    value: passerRating,
  },
  {
    id: 'ayPerAtt',
    label: 'Adj. Yards / Attempt',
    short: 'AY/A',
    family: 'Passing',
    definition: '(Pass yds + 20·TD − 45·INT) ÷ attempts. ANY/A would also subtract sack yards, which the sheet does not track, so that term is omitted.',
    minLabel: `min ${ADV_MIN.qbAttempts} att`,
    positions: ['QB'],
    decimals: 2,
    plus: true,
    qualifies: minAtt,
    value: (p) => ratio(n(p, 'passYds') + 20 * n(p, 'passTD') - 45 * n(p, 'interceptions'), n(p, 'attempts')),
  },
  {
    id: 'tdPct',
    label: 'Touchdown %',
    short: 'TD%',
    family: 'Passing',
    definition: 'Passing touchdowns per 100 attempts.',
    minLabel: `min ${ADV_MIN.qbAttempts} att`,
    positions: ['QB'],
    decimals: 2,
    suffix: '%',
    plus: true,
    qualifies: minAtt,
    value: (p) => ratio(n(p, 'passTD'), n(p, 'attempts')) * 100,
  },
  {
    id: 'intPct',
    label: 'Interception %',
    short: 'INT%',
    family: 'Passing',
    definition: 'Interceptions per 100 attempts. Lower is better: + index is avg ÷ value and the percentile is inverted.',
    minLabel: `min ${ADV_MIN.qbAttempts} att`,
    positions: ['QB'],
    decimals: 2,
    suffix: '%',
    lowerIsBetter: true,
    plus: true,
    qualifies: minAtt,
    value: (p) => ratio(n(p, 'interceptions'), n(p, 'attempts')) * 100,
  },
  {
    id: 'rushShare',
    label: 'Rush Share',
    short: 'Rush%',
    family: 'Passing',
    definition: 'Rushing yards as a share of total yards (pass + rush). A style marker: high means a dual threat.',
    minLabel: `min ${ADV_MIN.qbAttempts} att`,
    positions: ['QB'],
    decimals: 1,
    suffix: '%',
    plus: true,
    styleOnly: true,
    qualifies: minAtt,
    value: (p) => ratio(n(p, 'rushYds'), n(p, 'passYds') + n(p, 'rushYds')) * 100,
  },
  // Skill positions
  {
    id: 'scrimPerGame',
    label: 'Scrimmage Yds / Game',
    short: 'Yds/G',
    family: 'Skill',
    definition: 'Rushing + receiving yards per game played.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: SKILL,
    decimals: 1,
    plus: true,
    qualifies: minGames,
    value: (p) => ratio(scrimYds(p), p.games),
  },
  {
    id: 'ydsPerTouch',
    label: 'Yards / Touch',
    short: 'Y/Tch',
    family: 'Skill',
    definition: 'Scrimmage yards ÷ touches (carries + receptions).',
    minLabel: `min ${ADV_MIN.touches} touches`,
    positions: ['RB'],
    decimals: 2,
    plus: true,
    qualifies: minTouches,
    value: (p) => ratio(scrimYds(p), touches(p)),
  },
  {
    id: 'tdPer16',
    label: 'Total TD / 16 Games',
    short: 'TD/16',
    family: 'Skill',
    definition: 'Rushing + receiving touchdowns per 16 games, a full-season pace.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: SKILL,
    decimals: 1,
    plus: true,
    qualifies: minGames,
    value: (p) => ratio(skillTD(p), p.games) * 16,
  },
  {
    id: 'fumbleRate',
    label: 'Fumble Rate',
    short: 'Fum%',
    family: 'Skill',
    definition: 'Fumbles per 100 touches. Lower is better: + index is avg ÷ value and the percentile is inverted.',
    minLabel: `min ${ADV_MIN.touches} touches (RB) / ${ADV_MIN.receptions} rec`,
    positions: SKILL,
    decimals: 2,
    suffix: '%',
    lowerIsBetter: true,
    plus: true,
    qualifies: minTouches,
    value: (p) => ratio(n(p, 'fumbles'), touches(p)) * 100,
  },
  // Defense
  {
    id: 'impactPerGame',
    label: 'Impact Plays / Game',
    short: 'Imp/G',
    family: 'Defense',
    definition: '(Sacks + interceptions + forced fumbles) per game: drive-ending plays.',
    minLabel: `min ${ADV_MIN.defGames} games`,
    positions: DEF,
    decimals: 2,
    plus: true,
    qualifies: minDefGames,
    value: (p) => ratio(n(p, 'sacks') + n(p, 'interceptions') + n(p, 'forcedFumbles'), p.games),
  },
  {
    id: 'takeawaysPer16',
    label: 'Takeaways / 16 Games',
    short: 'TkA/16',
    family: 'Defense',
    definition: '(Interceptions + forced fumbles) per 16 games.',
    minLabel: `min ${ADV_MIN.defGames} games`,
    positions: DEF,
    decimals: 1,
    plus: true,
    qualifies: minDefGames,
    value: (p) => ratio(n(p, 'interceptions') + n(p, 'forcedFumbles'), p.games) * 16,
  },
  {
    id: 'tacklesPerGame',
    label: 'Tackles / Game',
    short: 'Tkl/G',
    family: 'Defense',
    definition: 'Career tackles per game played.',
    minLabel: `min ${ADV_MIN.defGames} games`,
    positions: DEF,
    decimals: 2,
    plus: true,
    qualifies: minDefGames,
    value: (p) => ratio(n(p, 'tackles'), p.games),
  },
  // Line
  {
    id: 'blocksPerGame',
    label: 'Blocks / Game',
    short: 'Blk/G',
    family: 'Line',
    definition: 'Career blocks per game played.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: ['OL'],
    decimals: 2,
    plus: true,
    qualifies: minGames,
    value: (p) => ratio(n(p, 'blocks'), p.games),
  },
  // Kicking (NFL edition: field goals by distance, extra points)
  {
    id: 'fgPct',
    label: 'Field Goal %',
    short: 'FG%',
    family: 'Kicking',
    definition: 'Career field goals made per attempt.',
    minLabel: `min ${ADV_MIN.fgAttempts} att`,
    positions: ['K'],
    decimals: 1,
    suffix: '%',
    plus: true,
    qualifies: (p) => n(p, 'fgAtt') >= ADV_MIN.fgAttempts,
    value: (p) => ratio(n(p, 'fgMade'), n(p, 'fgAtt')) * 100,
  },
  {
    id: 'fgPct40',
    label: 'FG % from 40+',
    short: '40+%',
    family: 'Kicking',
    definition: 'Field goals made per attempt from 40 yards and out.',
    minLabel: `min ${ADV_MIN.fgAttempts40} att from 40+`,
    positions: ['K'],
    decimals: 1,
    suffix: '%',
    plus: true,
    qualifies: (p) => n(p, 'fgAtt49') + n(p, 'fgAtt50') >= ADV_MIN.fgAttempts40,
    value: (p) => ratio(n(p, 'fgMade49') + n(p, 'fgMade50'), n(p, 'fgAtt49') + n(p, 'fgAtt50')) * 100,
  },
  {
    id: 'fgPct50',
    label: 'FG % from 50+',
    short: '50+%',
    family: 'Kicking',
    definition: 'Field goals made per attempt from 50 yards and out.',
    minLabel: `min ${ADV_MIN.fgAttempts50} att from 50+`,
    positions: ['K'],
    decimals: 1,
    suffix: '%',
    plus: true,
    qualifies: (p) => n(p, 'fgAtt50') >= ADV_MIN.fgAttempts50,
    value: (p) => ratio(n(p, 'fgMade50'), n(p, 'fgAtt50')) * 100,
  },
  {
    id: 'xpPct',
    label: 'Extra Point %',
    short: 'XP%',
    family: 'Kicking',
    definition: 'Extra points made per attempt.',
    minLabel: `min ${ADV_MIN.xpAttempts} att`,
    positions: ['K'],
    decimals: 1,
    suffix: '%',
    plus: true,
    qualifies: (p) => n(p, 'xpAtt') >= ADV_MIN.xpAttempts,
    value: (p) => ratio(n(p, 'xpMade'), n(p, 'xpAtt')) * 100,
  },
  {
    id: 'fgPerGame',
    label: 'Field Goals / Game',
    short: 'FG/G',
    family: 'Kicking',
    definition: 'Career field goals made per game played.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: ['K'],
    decimals: 2,
    plus: true,
    qualifies: minGames,
    value: (p) => ratio(n(p, 'fgMade'), p.games),
  },
  // Cross-position value
  {
    id: 'scorePerGame',
    label: 'Value / Game',
    short: 'Val/G',
    family: 'Value',
    definition: 'League Score (production + awards, the input to OVR) per game played: what a player is worth each time he takes the field.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: POSITIONS,
    decimals: 2,
    plus: true,
    qualifies: minGames,
    value: (p) => ratio(leagueScore(p), p.games),
  },
  {
    id: 'vor',
    label: 'Value Over Replacement',
    short: 'VOR',
    family: 'Value',
    definition: `League Score minus a replacement-level player's (the ${REPLACEMENT_PERCENTILE}th percentile at the position). Negative means below replacement.`,
    minLabel: 'min 1 game',
    positions: POSITIONS,
    decimals: 0,
    plus: false,
    qualifies: (p) => p.games >= 1,
    value: (p, ctx) => leagueScore(p) - (ctx.replacement[p.position] ?? 0),
  },
  {
    id: 'vorPer16',
    label: 'VOR / 16 Games',
    short: 'VOR/16',
    family: 'Value',
    definition: 'Value Over Replacement per 16 games: how far above replacement a player is per season of work.',
    minLabel: `min ${ADV_MIN.games} games`,
    positions: POSITIONS,
    decimals: 1,
    plus: false,
    qualifies: minGames,
    value: (p, ctx) => ratio(leagueScore(p) - (ctx.replacement[p.position] ?? 0), p.games) * 16,
  },
  {
    id: 'awardRate',
    label: 'Award Points / 100 Games',
    short: 'Awd/100',
    family: 'Value',
    definition: `Award points as weighted in Dominance (ring ${AWARD_POINTS.ring}, MVP ${AWARD_POINTS.mvp}, OPOY ${AWARD_POINTS.opoy} / DPOY ${AWARD_POINTS.dpoy}, SB MVP ${AWARD_POINTS.sbmvp}) per 100 games.`,
    minLabel: `min 60 games`,
    positions: POSITIONS,
    decimals: 1,
    plus: true,
    qualifies: (p) => p.games >= 60,
    value: (p) => ratio(awardPoints(p), p.games) * 100,
  },
];

export const METRIC_BY_ID = new Map(ADV_METRICS.map((m) => [m.id, m]));

export const metricsFor = (pos: Position) => ADV_METRICS.filter((m) => m.positions.includes(pos));

/** The headline rate stat per position (used for the summary + index). */
export const HEADLINE_METRIC: Record<Position, string> = {
  QB: 'passerRating',
  RB: 'scrimPerGame',
  WR: 'scrimPerGame',
  TE: 'scrimPerGame',
  OL: 'blocksPerGame',
  LB: 'impactPerGame',
  DB: 'impactPerGame',
  DL: 'impactPerGame',
  K: 'fgPct',
};

// ---------- Evaluation: value, + index, percentile ----------

export interface MetricRow {
  player: Player;
  value: number;
  /** 100 = position average among qualifiers; null when the metric has no + index. */
  plus: number | null;
  /** 0 (worst qualifier) – 100 (best qualifier), direction-aware. */
  pct: number;
  rank: number;
}

export interface MetricBoard {
  metric: AdvMetric;
  position: Position;
  rows: MetricRow[];
  mean: number;
  /** Players at the position who miss the minimum sample. */
  belowMin: number;
}

/**
 * + index, 100 = position average among qualifiers (like OPS+ / ERA+):
 * higher is better → 100 × value / avg; lower is better → 100 × avg / value. 130 = 30% better than average.
 * Capped at PLUS_CAP so a zero-INT or zero-fumble sample does not explode.
 */
export const PLUS_CAP = 300;
export const plusIndex = (value: number, mean: number, lowerIsBetter = false) => {
  if (!(mean > 0) || !Number.isFinite(value)) return null;
  if (lowerIsBetter) return value > 0 ? Math.min(PLUS_CAP, (100 * mean) / value) : PLUS_CAP;
  return Math.min(PLUS_CAP, Math.max(0, (100 * value) / mean));
};

/** Mid-rank percentile among qualifiers: best = 100, worst = 0, ties share a value. */
const percentiles = (values: number[], lowerIsBetter: boolean) => {
  const len = values.length;
  if (len <= 1) return values.map(() => 100);
  // Sort once and count below / equal by binary search: O(n log n), not O(n^2) (a 2,500-player position took seconds)
  const sorted = Float64Array.from(values).sort();
  const lowerBound = (v: number) => {
    let lo = 0, hi = len;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const upperBound = (v: number) => {
    let lo = 0, hi = len;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] <= v) lo = mid + 1; else hi = mid; }
    return lo;
  };
  return values.map((v) => {
    const lo = lowerBound(v);
    const hi = upperBound(v);
    const below = lowerIsBetter ? len - hi : lo;
    const equal = hi - lo;
    return (below + (equal - 1) / 2) / (len - 1) * 100;
  });
};

export const evaluateMetric = (players: Player[], metric: AdvMetric, position: Position, ctx: AdvContext): MetricBoard => {
  const atPos = players.filter((p) => p.position === position && !p.isRealLegend);
  const scored = atPos
    .filter(metric.qualifies)
    .map((p) => ({ player: p, value: metric.value(p, ctx) }))
    .filter((r) => Number.isFinite(r.value));
  const mean = scored.length ? scored.reduce((s, r) => s + r.value, 0) / scored.length : 0;
  const pcts = percentiles(
    scored.map((r) => r.value),
    !!metric.lowerIsBetter,
  );
  const rows = scored
    .map((r, i) => ({
      ...r,
      plus: metric.plus ? plusIndex(r.value, mean, metric.lowerIsBetter) : null,
      pct: pcts[i],
      rank: 0,
    }))
    .sort((a, b) => (metric.lowerIsBetter ? a.value - b.value : b.value - a.value) || a.player.name.localeCompare(b.player.name));
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].value === r.value ? rows[i - 1].rank : i + 1;
  });
  return { metric, position, rows, mean, belowMin: atPos.length - scored.length };
};

/** A player scored against a league board without joining it (no rank; the board is unchanged). */
export interface PlacedRow {
  player: Player;
  value: number;
  plus: number | null;
  /** Share of the league qualifiers he beats, direction-aware (0–100, ties count half). */
  pct: number;
}

/**
 * Places an outside player (a real NFL legend) on a league board: same value formula, + index against the
 * league mean, percentile against the league qualifiers. League means, ranks and percentiles never move.
 * Null when he plays another position, misses the minimum sample or the value is not finite.
 */
export const placeOnBoard = (board: MetricBoard, player: Player, ctx: AdvContext): PlacedRow | null => {
  const { metric } = board;
  if (player.position !== board.position || !metric.qualifies(player)) return null;
  const value = metric.value(player, ctx);
  if (!Number.isFinite(value)) return null;
  let beaten = 0;
  board.rows.forEach((r) => {
    if (metric.lowerIsBetter ? r.value > value : r.value < value) beaten += 1;
    else if (r.value === value) beaten += 0.5;
  });
  return {
    player,
    value,
    plus: metric.plus ? plusIndex(value, board.mean, metric.lowerIsBetter) : null,
    pct: board.rows.length ? (100 * beaten) / board.rows.length : 100,
  };
};

/** Games needed for the all-positions Value board: a fuller career than the 16-game metric minimum. */
export const VALUE_ACROSS_MIN_GAMES = 60;

export interface ValueAcrossRow {
  player: Player;
  /** Value / Game (League Score per game). */
  value: number;
  /** Standard deviations above his position's average Value / Game (qualifiers only). */
  sigma: number;
  /** Rank by Value / Game within his position, and how many qualify there. */
  posRank: number;
  posCount: number;
  rank: number;
}

/**
 * Value / Game ranked across every position. Raw values don't compare (a WR's average is far above a DL's) and the
 * + index flatters positions with a wide spread, so each player is scored by how far above his own position's average
 * he sits, in standard deviations, among players with VALUE_ACROSS_MIN_GAMES+ games.
 */
export const valueAcrossPositions = (players: Player[], minGames = VALUE_ACROSS_MIN_GAMES): ValueAcrossRow[] => {
  const rows: ValueAcrossRow[] = [];
  POSITIONS.forEach((pos) => {
    const scored = players
      .filter((p) => p.position === pos && !p.isRealLegend && p.games >= minGames)
      .map((p) => ({ player: p, value: leagueScore(p) / p.games }))
      .sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name));
    if (scored.length < 2) return;
    const mean = scored.reduce((s, r) => s + r.value, 0) / scored.length;
    const sd = Math.sqrt(scored.reduce((s, r) => s + (r.value - mean) ** 2, 0) / scored.length);
    if (!(sd > 0)) return;
    scored.forEach((r, i) => rows.push({ ...r, sigma: (r.value - mean) / sd, posRank: i + 1, posCount: scored.length, rank: 0 }));
  });
  rows.sort((a, b) => b.sigma - a.sigma || a.player.name.localeCompare(b.player.name));
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
};

/** Every metric for one position, keyed by metric id. */
export const evaluatePosition = (players: Player[], position: Position, ctx: AdvContext) =>
  new Map(metricsFor(position).map((m) => [m.id, evaluateMetric(players, m, position, ctx)]));

// ---------- Legacy composition ----------

export interface LegacyMix {
  /** 6.8 × True Talent (4·TT directly, plus 4 × the 0.7·TT inside Dominance). */
  talent: number;
  /** 4 × award points (the award part of Dominance, weighted 4 in Career Legacy). */
  awards: number;
  /** 2 × games. */
  longevity: number;
  total: number;
}

/**
 * Splits Career Legacy (= 4·TT + 4·Dom + 2·G, Dom = 0.7·TT + award points) into its three sources.
 * The parts sum to the recomputed Career Legacy exactly (the stored value is rounded to 3 places).
 */
export const legacyMix = (p: Player): LegacyMix => {
  const talent = 6.8 * p.trueTalent;
  const awards = 4 * awardPoints(p);
  const longevity = 2 * p.games;
  return { talent, awards, longevity, total: talent + awards + longevity };
};

// ---------- Similarity (play-style comps) ----------

/**
 * One play-style feature: a per-game or efficiency rate (never a career total, games or True Talent),
 * so a rookie can match a ten-year veteran who plays the same way.
 */
export interface CompFeature {
  id: string;
  label: string;
  /** Plain-language definition (tooltips, Build-a-Legend). */
  definition: string;
  get: (p: Player) => number;
  /** Relative weight in the distance (1 = normal; 0.5 for a feature that mostly repeats others). */
  weight: number;
  decimals: number;
  /** Display multiplier (e.g. 100 for a share shown as a percent) and suffix. */
  scale?: number;
  suffix?: string;
  lowerIsBetter?: boolean;
  /** NFL edition (Build-a-Legend): an advanced trait that is a style, not good or bad (time to throw, aDOT): shown, never graded or blended */
  style?: boolean;
}

/** Players below this many games still get matched, but are flagged as a small sample and don't set the z-score baselines. */
export const SIM_MIN_GAMES = 8;
/** Fewer usable features than this (missing inputs, no games): "insufficient data", never scored (OL: its one feature). */
export const SIM_MIN_FEATURES = 3;
/** The style (shape) score needs at least this many shared features for a correlation. */
export const SIM_MIN_STYLE_FEATURES = 4;

// Strict inputs for similarity: a stat that is missing from the sheet is NaN (never treated as 0), and a rate
// whose denominator is zero or missing is NaN, so a partial stat line can't fake an extreme value.
const v = (p: Player, key: string): number => {
  const x = (p as unknown as Record<string, unknown>)[key];
  return typeof x === 'number' && Number.isFinite(x) ? x : NaN;
};
const safeDiv = (a: number, b: number) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? a / b : NaN);
const sum = (p: Player, ...keys: string[]) => keys.reduce((s, k) => s + v(p, k), 0);
const perG = (key: string) => (p: Player) => safeDiv(v(p, key), p.games);
const perAtt = (key: string) => (p: Player) => safeDiv(v(p, key), v(p, 'attempts'));
const strictRating = (p: Player) => (v(p, 'attempts') > 0 && [v(p, 'completions'), v(p, 'passYds'), v(p, 'passTD'), v(p, 'interceptions')].every(Number.isFinite) ? passerRating(p) : NaN);

const STYLE_FEATURES: Record<Position, CompFeature[]> = {
  QB: [
    { id: 'ya', label: 'Y/A', definition: 'Passing yards per attempt.', get: perAtt('passYds'), weight: 1, decimals: 1 },
    { id: 'cmp', label: 'Cmp%', definition: 'Completions per attempt.', get: perAtt('completions'), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'tdPct', label: 'TD%', definition: 'Passing touchdowns per attempt.', get: perAtt('passTD'), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'intPct', label: 'INT%', definition: 'Interceptions per attempt.', get: perAtt('interceptions'), weight: 1, decimals: 1, scale: 100, suffix: '%', lowerIsBetter: true },
    { id: 'rating', label: 'Rating', definition: 'Official NFL passer rating (mostly a blend of the four rates above, so it counts half).', get: strictRating, weight: 0.5, decimals: 1 },
    { id: 'passYdsG', label: 'Pass yds/G', definition: 'Passing yards per game played.', get: perG('passYds'), weight: 1, decimals: 1 },
    { id: 'rushYdsG', label: 'Rush yds/G', definition: 'Rushing yards per game played.', get: perG('rushYds'), weight: 1, decimals: 1 },
    {
      id: 'rushShare',
      label: 'Rush share',
      definition: 'Designed runs and scrambles as a share of all plays (carries / (carries + pass attempts)).',
      get: (p) => (v(p, 'attempts') > 0 ? safeDiv(v(p, 'rushAtt'), sum(p, 'rushAtt', 'attempts')) : NaN),
      weight: 1,
      decimals: 1,
      scale: 100,
      suffix: '%',
    },
  ],
  RB: [
    { id: 'ypc', label: 'Y/C', definition: 'Rushing yards per carry.', get: (p) => safeDiv(v(p, 'rushYds'), v(p, 'rushAtt')), weight: 1, decimals: 2 },
    { id: 'rushYdsG', label: 'Rush yds/G', definition: 'Rushing yards per game played.', get: perG('rushYds'), weight: 1, decimals: 1 },
    { id: 'recYdsG', label: 'Rec yds/G', definition: 'Receiving yards per game played.', get: perG('recYds'), weight: 1, decimals: 1 },
    { id: 'recShare', label: 'Rec share', definition: 'Receiving yards as a share of scrimmage yards.', get: (p) => safeDiv(v(p, 'recYds'), sum(p, 'rushYds', 'recYds')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'td16', label: 'TD/16', definition: 'Rushing + receiving touchdowns per 16 games.', get: (p) => safeDiv(16 * sum(p, 'rushTD', 'recTD'), p.games), weight: 1, decimals: 1 },
    { id: 'fumRate', label: 'Fum/100 tch', definition: 'Fumbles per 100 touches (carries + catches).', get: (p) => safeDiv(100 * v(p, 'fumbles'), sum(p, 'rushAtt', 'receptions')), weight: 1, decimals: 2, lowerIsBetter: true },
    { id: 'ypt', label: 'Yds/touch', definition: 'Scrimmage yards per touch.', get: (p) => safeDiv(sum(p, 'rushYds', 'recYds'), sum(p, 'rushAtt', 'receptions')), weight: 1, decimals: 2 },
  {
    id: 'catchPct',
    label: 'Catch%',
    definition: 'Catches per target, over the seasons the league recorded targets (1999-2002 and 2009 on); none for a career outside them.',
    get: (p) => safeDiv(v(p, 'targetRec'), v(p, 'targets')),
    weight: 1,
    decimals: 1,
    scale: 100,
    suffix: '%',
  },
  ],
  WR: [],
  TE: [],
  OL: [
    { id: 'blocksG', label: 'Blocks/G', definition: 'Blocks per game played.', get: perG('blocks'), weight: 1, decimals: 2 },
    {
      id: 'penG',
      label: 'Pen/start',
      definition: 'Penalties per start (NFL: since 2013, when snap counts begin; fewer is better); none for a career before it.',
      get: (p) => safeDiv(v(p, 'penalties'), v(p, 'penStarts')),
      weight: 1,
      decimals: 2,
      lowerIsBetter: true,
    },
  ],
  LB: [],
  DB: [],
  DL: [],
  K: [
    { id: 'fgPct', label: 'FG%', definition: 'Field goals made per attempt.', get: (p) => safeDiv(v(p, 'fgMade'), v(p, 'fgAtt')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'fg40Pct', label: 'FG% 40+', definition: 'Field goals made per attempt from 40 yards and out.', get: (p) => safeDiv(sum(p, 'fgMade49', 'fgMade50'), sum(p, 'fgAtt49', 'fgAtt50')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'fg50Pct', label: 'FG% 50+', definition: 'Field goals made per attempt from 50 yards and out.', get: (p) => safeDiv(v(p, 'fgMade50'), v(p, 'fgAtt50')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'xpPct', label: 'XP%', definition: 'Extra points made per attempt.', get: (p) => safeDiv(v(p, 'xpMade'), v(p, 'xpAtt')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
    { id: 'fgG', label: 'FG/G', definition: 'Field goals made per game played.', get: perG('fgMade'), weight: 1, decimals: 2 },
    { id: 'longG', label: 'Long', definition: 'His longest field goal, in yards.', get: (p) => (v(p, 'longest') > 0 ? v(p, 'longest') : NaN), weight: 0.5, decimals: 0 },
  ],
};
const RECV_FEATURES: CompFeature[] = [
  { id: 'recG', label: 'Rec/G', definition: 'Catches per game played.', get: perG('receptions'), weight: 1, decimals: 2 },
  { id: 'recYdsG', label: 'Yds/G', definition: 'Receiving yards per game played.', get: perG('recYds'), weight: 1, decimals: 1 },
  { id: 'ypr', label: 'Y/R', definition: 'Yards per reception.', get: (p) => safeDiv(v(p, 'recYds'), v(p, 'receptions')), weight: 1, decimals: 1 },
  { id: 'tdPerRec', label: 'TD/rec', definition: 'Receiving touchdowns per catch.', get: (p) => safeDiv(v(p, 'recTD'), v(p, 'receptions')), weight: 1, decimals: 1, scale: 100, suffix: '%' },
  { id: 'fumRate', label: 'Fum/100 rec', definition: 'Fumbles per 100 catches.', get: (p) => safeDiv(100 * v(p, 'fumbles'), v(p, 'receptions')), weight: 1, decimals: 2, lowerIsBetter: true },
  {
    id: 'catchPct',
    label: 'Catch%',
    definition: 'Catches per target, over the seasons the league recorded targets (1999-2002 and 2009 on); none for a career outside them.',
    get: (p) => safeDiv(v(p, 'targetRec'), v(p, 'targets')),
    weight: 1,
    decimals: 1,
    scale: 100,
    suffix: '%',
  },
];
const DEF_STYLE: CompFeature[] = [
  { id: 'tklG', label: 'Tackles/G', definition: 'Tackles per game played.', get: perG('tackles'), weight: 1, decimals: 2 },
  { id: 'sackG', label: 'Sacks/G', definition: 'Sacks per game played.', get: perG('sacks'), weight: 1, decimals: 2 },
  { id: 'intG', label: 'INT/G', definition: 'Interceptions per game played.', get: perG('interceptions'), weight: 1, decimals: 3 },
  { id: 'ffG', label: 'FF/G', definition: 'Forced fumbles per game played.', get: perG('forcedFumbles'), weight: 1, decimals: 3 },
  {
    id: 'impactG',
    label: 'Impact/G',
    definition: 'Sacks + interceptions + forced fumbles per game (sums the three above, so it counts half).',
    get: (p) => safeDiv(sum(p, 'sacks', 'interceptions', 'forcedFumbles'), p.games),
    weight: 0.5,
    decimals: 2,
  },
];
/** Each defensive group's own sixth trait, on top of the shared five (rates over the seasons the league recorded the stat). */
const tflG: CompFeature = {
  id: 'tflG',
  label: 'TFL/G',
  definition: 'Tackles for loss per game, over the seasons the league recorded them (1999-2002 and 2012 on); none for a career outside them.',
  get: (p) => safeDiv(v(p, 'tfl'), v(p, 'tflGames')),
  weight: 1,
  decimals: 2,
};
const pdG: CompFeature = {
  id: 'pdG',
  label: 'PD/G',
  definition: 'Passes defended per game played.',
  get: (p) => safeDiv(v(p, 'passesDefended'), v(p, 'pdGames')),
  weight: 1,
  decimals: 2,
};
STYLE_FEATURES.WR = RECV_FEATURES;
STYLE_FEATURES.TE = RECV_FEATURES;
STYLE_FEATURES.DL = [...DEF_STYLE, tflG];
STYLE_FEATURES.LB = [...DEF_STYLE, tflG];
STYLE_FEATURES.DB = [...DEF_STYLE, pdG];

/** The play-style features similarity compares at a position, in a fixed order. */
export const compFeatures = (pos: Position): CompFeature[] => STYLE_FEATURES[pos];

export const compFeatureLabels = (pos: Position) => STYLE_FEATURES[pos].map((f) => f.label);

/** A player's raw feature values, in `compFeatures(pos)` order (NaN where a rate has no denominator). */
export const compFeatureValues = (p: Player): number[] => STYLE_FEATURES[p.position].map((f) => f.get(p));

export type SimilarityMode = 'level' | 'style';

/** Shared labels for the two similarity scores (Player comps, Head-to-Head, player card, Build-a-Legend). */
export const SIMILARITY_LABELS: Record<SimilarityMode, string> = {
  style: 'Plays like (style)',
  level: 'Closest overall (level + style)',
};
export const SIMILARITY_DEFINITIONS: Record<SimilarityMode, string> = {
  level:
    '0–100 closeness of per-game and efficiency rates (no games, totals or True Talent), z-scored within the position: 100·exp(−D/2W) over the weighted squared gaps. ~60 = about one standard deviation apart on average; 100 = identical rates.',
  style:
    '0–100 match of statistical shape regardless of level: the correlation between two players\' z-scored rates (oriented so higher = better, at least 4 shared features), max(0, r)·100. A lesser player with the same strengths and weaknesses scores high.',
};

export interface Comp {
  player: Player;
  /** 0–100 score for the requested mode (`level` by default). */
  similarity: number;
  /** Level + style: 100·exp(−D / 2W), D = weighted squared z-distance over the usable features, W = their total weight. */
  level: number;
  /** Plays like: max(0, weighted cosine of league-centred oriented percentiles)·100; NaN with fewer than SIM_MIN_STYLE_FEATURES shared features. */
  style: number;
  /** Fewer than SIM_MIN_GAMES games: rates are noisy. */
  smallSample: boolean;
}

/** The players that set the z-score baselines at a position (league, ≥ SIM_MIN_GAMES games, enough usable features). */
export const similarityBaseline = (players: Player[], position: Position) =>
  players.filter((p) => p.position === position && !p.isRealLegend && p.games >= SIM_MIN_GAMES && hasSimilarityData(p));

/** False when a player has fewer than SIM_MIN_FEATURES usable style features ("insufficient data"). */
export const hasSimilarityData = (p: Player) =>
  STYLE_FEATURES[p.position].filter((f) => Number.isFinite(f.get(p))).length >= minFeatures(p.position);
/** OL's blocks/G alone is enough (penalties per start only exist from 2013), so its minimum is one feature. */
const minFeatures = (pos: Position) => (pos === 'OL' ? 1 : Math.min(SIM_MIN_FEATURES, STYLE_FEATURES[pos].length));

// ---------- Similarity engine: box-score rates plus the NFL advanced stats ----------

/**
 * One similarity input: a box-score rate (every career) or an advanced stat (NFL edition, 2018 on: tracking, charting
 * and play-by-play data, data/nfl/advanced.json), added once that position's advanced file has loaded.
 */
export interface SimFeature extends CompFeature {
  /** Advanced metric id, absent for box rates. */
  adv?: string;
}

type AdvCell = [value: number, pct: number, rank: number, pool: number];
interface SimAdvFile {
  metrics: Record<string, { label: string; pos: string[]; dir: 'high' | 'low' | 'style'; unit: string; dec: number; desc: string }>;
  p: Record<string, Record<string, Record<string, AdvCell>>>;
}
let simAdv: SimAdvFile | null = null;
let simVersion = 0;
/** Hands the loaded advanced stats to the similarity engine (utils/nflAdvanced.ts useSimilarityData); scorers rebuild once per change. */
export const setSimilarityAdvanced = (file: SimAdvFile | null) => {
  if (!file || simAdv?.p === file.p) return;
  simAdv = file;
  simVersion += 1;
};
/** Changes whenever the similarity inputs do (memo key for anything built from the scores). */
export const similarityDataVersion = () => simVersion;

/**
 * His career value of an advanced metric and whether it is trusted: the career row when the source ranked him (he met the
 * metric's minimum sample), else the mean of his season rows, which counts only half (pulled halfway to the average).
 */
const advCareer = (p: Player, id: string): [number, boolean] | null => {
  const rows = simAdv?.p[`${p.position}:${p.name}`];
  if (!rows) return null;
  const c = rows.c?.[id];
  if (c && Number.isFinite(c[0])) return [c[0], c[2] > 0];
  const vals = Object.entries(rows).flatMap(([scope, m]) => (scope !== 'c' && m[id] && Number.isFinite(m[id][0]) ? [m[id][0]] : []));
  return vals.length ? [vals.reduce((s, x) => s + x, 0) / vals.length, false] : null;
};

/** Box rates similarity adds on top of the comp features (not in Build-a-Legend's inputs). */
const SIM_EXTRA: Partial<Record<Position, CompFeature[]>> = {
  QB: [
    { id: 'sackPct', label: 'Sack%', definition: 'Sacks taken per dropback (sacks / (attempts + sacks)).', get: (p) => safeDiv(v(p, 'sacks'), sum(p, 'attempts', 'sacks')), weight: 1, decimals: 1, scale: 100, suffix: '%', lowerIsBetter: true },
    { id: 'rushTdG', label: 'Rush TD/G', definition: 'Rushing touchdowns per game played.', get: perG('rushTD'), weight: 1, decimals: 2 },
  ],
  RB: [{ id: 'carG', label: 'Carries/G', definition: 'Carries per game played: the size of his workload.', get: perG('rushAtt'), weight: 1, decimals: 1 }],
};
/** Advanced metrics left out because a box rate above already measures the same thing over every season. */
const ADV_SKIP: Partial<Record<Position, string[]>> = { QB: ['sack_rate'], DL: ['tfl_g'], LB: ['tfl_g'], DB: ['pd_g'] };

/**
 * Sample size behind each box rate, and the sample k at which a rate counts half its own value and half the position
 * average: (x·n + mean·k) / (n + k). A backup's 40 attempts no longer read like an elite season.
 */
const games = (p: Player) => p.games;
const SAMPLE: Record<string, [(p: Player) => number, number]> = {
  ya: [(p) => v(p, 'attempts'), 200],
  cmp: [(p) => v(p, 'attempts'), 200],
  tdPct: [(p) => v(p, 'attempts'), 200],
  intPct: [(p) => v(p, 'attempts'), 200],
  rating: [(p) => v(p, 'attempts'), 200],
  sackPct: [(p) => sum(p, 'attempts', 'sacks'), 200],
  rushShare: [(p) => sum(p, 'rushAtt', 'attempts'), 150],
  passYdsG: [games, 4],
  rushYdsG: [games, 4],
  rushTdG: [games, 4],
  ypc: [(p) => v(p, 'rushAtt'), 100],
  recYdsG: [games, 4],
  recShare: [(p) => sum(p, 'rushAtt', 'receptions'), 100],
  td16: [games, 4],
  fumRate: [(p) => (p.position === 'RB' ? sum(p, 'rushAtt', 'receptions') : v(p, 'receptions')), 200],
  ypt: [(p) => sum(p, 'rushAtt', 'receptions'), 100],
  catchPct: [(p) => v(p, 'targets'), 50],
  carG: [games, 4],
  recG: [games, 4],
  ypr: [(p) => v(p, 'receptions'), 30],
  tdPerRec: [(p) => v(p, 'receptions'), 60],
  blocksG: [games, 4],
  penG: [(p) => v(p, 'penStarts'), 16],
  tklG: [games, 4],
  sackG: [games, 4],
  intG: [games, 4],
  ffG: [games, 4],
  impactG: [games, 4],
  tflG: [(p) => v(p, 'tflGames'), 4],
  pdG: [(p) => v(p, 'pdGames'), 4],
  fgPct: [(p) => v(p, 'fgAtt'), 30],
  fg40Pct: [(p) => sum(p, 'fgAtt49', 'fgAtt50'), 15],
  fg50Pct: [(p) => v(p, 'fgAtt50'), 8],
  xpPct: [(p) => v(p, 'xpAtt'), 40],
  fgG: [games, 4],
};

/**
 * The radar's play-style groups: each axis blends its members' percentiles (weighted like the score). A member is a
 * feature id read the feature's own way (higher = better, lower-is-better flipped), or [id, ±1] for a style trait
 * with no better or worse (time to throw, depth of target): +1 = more of it is further out on the axis.
 */
type GroupDef = [label: string, definition: string, members: (string | [string, 1 | -1])[]];
const REC_GROUPS: GroupDef[] = [
  ['Usage', 'How much the offense runs through him: catches and yards per game, target share, WOPR, snap share.', ['recG', 'recYdsG', 'tgt_share', 'wopr', 'snap_share']],
  ['Downfield', 'How far down the field he works: yards per catch, depth of target, share of the team\'s air yards.', ['ypr', ['adot_rec', 1], 'air_share']],
  ['After catch', 'What he adds once the ball is in his hands: YAC per catch and YAC over expected.', ['yac_rec', 'yac_exp']],
  ['Hands', 'Catch rate, drop rate and fumbles per catch.', ['catchPct', 'drop_pct', 'fumRate']],
  ['Separation', 'Getting open and turning targets into value: separation at the catch and EPA per target.', ['sep', 'rec_epa_tgt']],
  ['Scoring', 'Touchdowns per catch.', ['tdPerRec']],
];
const SIM_GROUPS: Record<Position, GroupDef[]> = {
  QB: [
    ['Accuracy', 'Completion %, completion % over expected (CPOE) and interception rate.', ['cmp', 'cpoe', 'intPct']],
    ['Downfield', 'How far he pushes the ball: yards per attempt and average depth of target.', ['ya', ['adot_qb', 1]]],
    ['Efficiency', 'Touchdown rate, passer rating and EPA per play.', ['tdPct', 'rating', 'epa_play']],
    ['Pocket', 'Avoiding sacks and getting the ball out: sack rate and time to throw (quicker is further out).', ['sackPct', ['ttt', -1]]],
    ['Legs', 'Running as a weapon: rush share, rush yards and rushing TDs per game.', ['rushShare', 'rushYdsG', 'rushTdG']],
    ['Volume', 'Passing yards per game.', ['passYdsG']],
  ],
  RB: [
    ['Efficiency', 'Yards per carry, rush yards over expected and yards per touch.', ['ypc', 'ryoe', 'ypt']],
    ['Power', 'Yards after contact and broken tackles per carry.', ['yac_contact', 'broken']],
    ['Workload', 'Carries and rush yards per game.', ['carG', 'rushYdsG']],
    ['Receiving', 'The passing-game role: receiving yards, share of scrimmage yards, target share, catch rate, EPA per target, YAC over expected.', ['recYdsG', 'recShare', 'tgt_share', 'catchPct', 'rec_epa_tgt', 'yac_exp']],
    ['Scoring', 'Rushing and receiving touchdowns per 16 games.', ['td16']],
    ['Ball security', 'Fumbles per touch and drop rate.', ['fumRate', 'drop_pct']],
  ],
  WR: REC_GROUPS,
  TE: REC_GROUPS,
  OL: [
    ['Blocks', 'Blocks per game played.', ['blocksG']],
    ['Discipline', 'Penalties per start (since 2013).', ['penG']],
    ['Snap share', 'Share of the offense\'s snaps in his games (2018 on).', ['snap_share']],
    ['Durability', 'Games with 70%+ of the snaps (2018 on).', ['full_games']],
  ],
  DL: [
    ['Pass rush', 'Sacks, pressures and QB hits per game.', ['sackG', 'pressures_g', 'qbhits_g']],
    ['Run stop', 'Tackles and tackles for loss per game.', ['tklG', 'tflG']],
    ['Takeaways', 'Forced fumbles, interceptions and impact plays per game.', ['ffG', 'intG', 'impactG']],
    ['Tackling', 'Missed tackle rate (fewer is further out).', ['missed_pct']],
    ['Batted balls', 'Passes defended per game.', ['pd_g']],
    ['Snap share', 'Share of the defense\'s snaps in his games.', ['snap_share']],
  ],
  LB: [
    ['Pass rush', 'Sacks, pressures and QB hits per game.', ['sackG', 'pressures_g', 'qbhits_g']],
    ['Run stop', 'Tackles and tackles for loss per game.', ['tklG', 'tflG']],
    ['Coverage', 'Passer rating and yards per target allowed, passes defended.', ['pr_allowed', 'ypt_allowed', 'pd_g']],
    ['Takeaways', 'Forced fumbles, interceptions and impact plays per game.', ['ffG', 'intG', 'impactG']],
    ['Tackling', 'Missed tackle rate (fewer is further out).', ['missed_pct']],
    ['Snap share', 'Share of the defense\'s snaps in his games.', ['snap_share']],
  ],
  DB: [
    ['Coverage', 'Passer rating and yards per target allowed.', ['pr_allowed', 'ypt_allowed']],
    ['Ball skills', 'Interceptions and passes defended per game.', ['intG', 'pdG']],
    ['Tackling', 'Tackles per game and missed tackle rate.', ['tklG', 'missed_pct']],
    ['Blitz', 'Sacks and tackles for loss per game.', ['sackG', 'tfl_g']],
    ['Takeaways', 'Forced fumbles and impact plays per game.', ['ffG', 'impactG']],
    ['Snap share', 'Share of the defense\'s snaps in his games.', ['snap_share']],
  ],
  K: [
    ['Accuracy', 'Field goal and extra point percentage.', ['fgPct', 'xpPct']],
    ['Range', 'Accuracy from 40+ and 50+, and his longest kick.', ['fg40Pct', 'fg50Pct', 'longG']],
    ['Volume', 'Field goals made per game.', ['fgG']],
  ],
};

/** Short names for the advanced metrics (radar spokes, map axes); the full name leads the definition. */
const ADV_SHORT: Record<string, string> = {
  epa_play: 'EPA/play', cpoe: 'CPOE', ttt: 'Time to throw', adot_qb: 'aDOT', ryoe: 'RYOE/att', yac_contact: 'YAC/contact',
  broken: 'Broken tkl', tgt_share: 'Tgt share', rec_epa_tgt: 'EPA/tgt', wopr: 'WOPR', air_share: 'Air share', sep: 'Separation',
  yac_exp: 'YAC+', drop_pct: 'Drop%', yac_rec: 'YAC/rec', adot_rec: 'aDOT', snap_share: 'Snap%', full_games: 'Full games',
  pressures_g: 'Pressures/G', qbhits_g: 'QB hits/G', tfl_g: 'TFL/G', missed_pct: 'Missed tkl%', pr_allowed: 'Rtg allowed',
  ypt_allowed: 'Yds/tgt allowed', pd_g: 'PD/G',
};

const advFeatures = (pos: Position): SimFeature[] => {
  if (!simAdv) return [];
  const skip = ADV_SKIP[pos] ?? [];
  return Object.entries(simAdv.metrics)
    .filter(([id, m]) => m.pos.includes(pos) && !skip.includes(id))
    .map(([id, m]) => ({
      id,
      label: ADV_SHORT[id] ?? m.label,
      definition: `${m.label}: ${m.desc} (2018 on).`,
      get: (p: Player) => advCareer(p, id)?.[0] ?? NaN,
      weight: 1,
      decimals: m.dec,
      suffix: m.unit || undefined,
      lowerIsBetter: m.dir === 'low',
      style: m.dir === 'style',
      adv: id,
    }));
};

/** Every input similarity compares at a position right now (box rates first, in compFeatures order, then the advanced stats). */
export const simFeatures = (pos: Position): SimFeature[] => [...STYLE_FEATURES[pos], ...(SIM_EXTRA[pos] ?? []), ...advFeatures(pos)];

export interface SimStat {
  mean: number;
  sd: number;
  /** Weight in the distance: 1 / (sum of squared correlations with every input), so overlapping stats share one vote. */
  weight: number;
  /** +1 higher is better (or a style trait), −1 lower is better. */
  sign: number;
  /** Sorted baseline values (for percentiles). */
  sorted: number[];
  /** Enough baseline values with spread to rank and draw. */
  ok: boolean;
}
export interface SimGroup {
  label: string;
  definition: string;
  /** Indices into the scorer's features, and the orientation each is read with. */
  members: { i: number; dir: number }[];
}

const pctOf = (sorted: number[], x: number) => {
  const n = sorted.length;
  if (!n || !Number.isFinite(x)) return NaN;
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (sorted[m] < x) lo = m + 1;
    else hi = m;
  }
  const below = lo;
  hi = n;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (sorted[m] <= x) lo = m + 1;
    else hi = m;
  }
  const ties = lo - below;
  return n <= 1 ? 50 : ties > 0 ? (100 * (below + (ties - 1) / 2)) / (n - 1) : (100 * below) / n;
};

/**
 * A stat one player has and the other lacks (an advanced stat before 2018, targets before 2009) reads the missing side
 * as the position average, at half weight: unknown is not a match, so an older career can't look closer than a
 * modern one just because fewer of its stats are compared.
 */
const ONE_SIDED = 0.5;

/**
 * Scorer for one position. Each input is his raw career rate, shrunk toward the position average by its sample (box
 * rates) or trust (advanced), z-scored over the baseline (≥ SIM_MIN_GAMES games). Inputs that measure the same thing
 * (yards per game vs catches per game × yards per catch, WOPR vs target share) split one vote through their
 * correlation weights. Level = 100·exp(−D/2W); style = weighted cosine of league-centred oriented percentiles.
 */
const buildScorer = (players: Player[], position: Position) => {
  const features = simFeatures(position);
  const pool = players.filter((p) => p.position === position && !p.isRealLegend && p.games > 0 && hasSimilarityData(p));
  const baseline = similarityBaseline(players, position);
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / (xs.length || 1);
  const rawMeans = features.map((f) => avg(baseline.map(f.get).filter(Number.isFinite)));
  const valCache = new Map<Player, number[]>();
  /** Shrunk values in features order (NaN where missing). */
  const values = (p: Player) => {
    let out = valCache.get(p);
    if (!out) {
      out = features.map((f, i) => {
        const x = f.get(p);
        const mu = rawMeans[i];
        if (!Number.isFinite(x) || !Number.isFinite(mu)) return x;
        if (f.adv) return advCareer(p, f.adv)?.[1] ? x : (x + mu) / 2;
        const s = SAMPLE[f.id];
        const n = s ? s[0](p) : NaN;
        return s && Number.isFinite(n) && n >= 0 ? (x * n + mu * s[1]) / (n + s[1]) : x;
      });
      valCache.set(p, out);
    }
    return out;
  };
  const stats: SimStat[] = features.map((f, i) => {
    const vals = baseline.map((p) => values(p)[i]).filter(Number.isFinite);
    const mean = avg(vals);
    const sd = Math.sqrt(avg(vals.map((x) => (x - mean) ** 2)));
    return { mean, sd, weight: 1, sign: f.lowerIsBetter ? -1 : 1, sorted: [...vals].sort((a, b) => a - b), ok: vals.length >= 5 && sd > 0 };
  });
  const zv = (vals: number[]) => stats.map((s, i) => (s.sd > 0 && Number.isFinite(vals[i]) ? (vals[i] - s.mean) / s.sd : NaN));
  const zCache = new Map<Player, number[]>();
  const z = (p: Player) => {
    let out = zCache.get(p);
    if (!out) zCache.set(p, (out = zv(values(p))));
    return out;
  };
  // Correlation weights over the baseline (pairs with fewer than 30 shared players count as unrelated)
  const zb = baseline.map(z);
  const k = features.length;
  const red = Array(k).fill(0);
  for (let i = 0; i < k; i++) {
    for (let j = i; j < k; j++) {
      let n = 0;
      let sa = 0;
      let sb = 0;
      let saa = 0;
      let sbb = 0;
      let sab = 0;
      for (const zz of zb) {
        const a = zz[i];
        const b = zz[j];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        n++;
        sa += a;
        sb += b;
        saa += a * a;
        sbb += b * b;
        sab += a * b;
      }
      let r2 = i === j ? 1 : 0;
      if (i !== j && n >= 30) {
        const va = saa / n - (sa / n) ** 2;
        const vb = sbb / n - (sb / n) ** 2;
        if (va > 1e-12 && vb > 1e-12) r2 = ((sab / n - (sa / n) * (sb / n)) / Math.sqrt(va * vb)) ** 2;
      }
      red[i] += r2;
      if (i !== j) red[j] += r2;
    }
  }
  stats.forEach((s, i) => (s.weight = s.sd > 0 ? 1 / red[i] : 0));

  // Oriented percentile (higher = better) minus 50: how far above or below the position's middle a player sits
  const centred = (i: number, zi: number) => {
    const st = stats[i];
    const raw = pctOf(st.sorted, st.mean + zi * st.sd);
    return (st.sign < 0 ? 100 - raw : raw) - 50;
  };
  /** `oneSided` false: a stat only one side has is skipped (a hypothetical player who never gave it). */
  const level = (za: number[], zb2: number[], oneSided = true) => {
    let d2 = 0;
    let w = 0;
    let shared = 0;
    for (let i = 0; i < k; i++) {
      const wi = stats[i].weight;
      if (!wi) continue;
      const fa = Number.isFinite(za[i]);
      const fb = Number.isFinite(zb2[i]);
      if (fa && fb) {
        d2 += wi * (za[i] - zb2[i]) ** 2;
        w += wi;
        shared++;
      } else if (fa !== fb && oneSided) {
        d2 += ONE_SIDED * wi * (fa ? za[i] : zb2[i]) ** 2;
        w += ONE_SIDED * wi;
      }
    }
    return shared < minFeatures(position) || w <= 0 ? NaN : 100 * Math.exp(-d2 / (2 * w));
  };
  /** Style correlation r (NaN with fewer than SIM_MIN_STYLE_FEATURES shared inputs). */
  const styleR = (za: number[], zb2: number[], oneSided = true) => {
    let dot = 0;
    let na = 0;
    let nb = 0;
    let shared = 0;
    for (let i = 0; i < k; i++) {
      const wi = stats[i].weight;
      const fa = Number.isFinite(za[i]);
      const fb = Number.isFinite(zb2[i]);
      if (!wi || (!fa && !fb)) continue;
      if (fa !== fb) {
        if (!oneSided) continue;
        // the missing side reads as average (0): only the known side's size counts, at half weight
        const c = centred(i, fa ? za[i] : zb2[i]);
        if (fa) na += ONE_SIDED * wi * c * c;
        else nb += ONE_SIDED * wi * c * c;
        continue;
      }
      const a = centred(i, za[i]);
      const b = centred(i, zb2[i]);
      dot += wi * a * b;
      na += wi * a * a;
      nb += wi * b * b;
      shared++;
    }
    if (shared < SIM_MIN_STYLE_FEATURES || na <= 1e-12 || nb <= 1e-12) return NaN;
    return dot / Math.sqrt(na * nb);
  };
  const style = (za: number[], zb2: number[], oneSided = true) => {
    const r = styleR(za, zb2, oneSided);
    return Number.isFinite(r) ? 100 * Math.max(0, r) : NaN;
  };
  /** 0–100 percentile per input, oriented so higher = better; null when missing or the input is n/a. */
  const pct = (p: Player) =>
    values(p).map((x, i) => {
      if (!stats[i].ok || !Number.isFinite(x)) return null;
      const raw = pctOf(stats[i].sorted, x);
      return stats[i].sign < 0 ? 100 - raw : raw;
    });
  const byId = new Map(features.map((f, i) => [f.id, i]));
  const groups: SimGroup[] = SIM_GROUPS[position]
    .map(([label, definition, members]) => ({
      label,
      definition,
      members: members.flatMap((m) => {
        const [id, dir] = typeof m === 'string' ? [m, 0] : m;
        const i = byId.get(id);
        return i == null ? [] : [{ i, dir }];
      }),
    }))
    .filter((g) => g.members.length > 0);
  const blend = (raw: (i: number) => number) =>
    groups.map((g) => {
      let s = 0;
      let w = 0;
      g.members.forEach(({ i, dir }) => {
        if (!stats[i].ok) return;
        const r = raw(i);
        if (!Number.isFinite(r)) return;
        const o = dir === 0 ? (stats[i].sign < 0 ? 100 - r : r) : dir < 0 ? 100 - r : r;
        const wi = stats[i].weight || 1;
        s += wi * o;
        w += wi;
      });
      return w > 0 ? s / w : null;
    });
  /** 0–100 per radar group (null when he has none of its inputs). */
  const groupPct = (p: Player) => {
    const vals = values(p);
    return blend((i) => pctOf(stats[i].sorted, vals[i]));
  };
  const avgGroupPct = () => blend((i) => pctOf(stats[i].sorted, stats[i].mean));
  const groupOk = groups.map((g) => g.members.some(({ i }) => stats[i].ok));
  return { version: simVersion, position, features, stats, pool, values, z, zv, level, style, styleR, pct, groups, groupPct, avgGroupPct, groupOk };
};

export type SimScorer = ReturnType<typeof buildScorer>;
type Scorer = SimScorer;

// One scorer per league array and position: building it (the baseline filter, z-score stats, correlation weights) cost
// the same on every comps call, and a Deep Dive makes several. Rebuilt when the advanced stats land.
const SCORERS = new WeakMap<Player[], Map<Position, Scorer>>();
export const similarityScorer = (players: Player[], position: Position): Scorer => {
  let byPos = SCORERS.get(players);
  if (!byPos) SCORERS.set(players, (byPos = new Map()));
  let sc = byPos.get(position);
  if (!sc || sc.version !== simVersion) byPos.set(position, (sc = buildScorer(players, position)));
  return sc;
};

const compsAgainst = (sc: Scorer, zt: number[], candidates: Player[], mode: SimilarityMode, oneSided = true): Comp[] =>
  candidates
    .map((player) => {
      const zp = sc.z(player);
      const level = sc.level(zt, zp, oneSided);
      const style = sc.style(zt, zp, oneSided);
      return { player, level, style, similarity: mode === 'style' ? style : level, smallSample: player.games < SIM_MIN_GAMES };
    })
    .filter((c) => Number.isFinite(c.similarity))
    .sort((a, b) => b.similarity - a.similarity || (mode === 'style' ? b.level - a.level : 0) || a.player.name.localeCompare(b.player.name));

/**
 * Players at the same position compared on play style: per-game and efficiency rates only (no games, True Talent
 * or totals), so career length doesn't matter. `level` (default) = closest overall; `style` = same statistical
 * shape at any level. Returns [] when the target has insufficient data.
 */
export const similarPlayers = (players: Player[], target: Player, count = 3, mode: SimilarityMode = 'level'): Comp[] => {
  if (!hasSimilarityData(target) || target.games <= 0) return [];
  const sc = similarityScorer(players, target.position);
  return compsAgainst(
    sc,
    sc.z(target),
    sc.pool.filter((p) => p !== target && p.name !== target.name),
    mode,
  ).slice(0, count);
};

/**
 * Comps for a league player among an outside group (e.g. real NFL legends), scored on the league's own
 * baseline so the numbers mean the same as league comps. Candidates need the same position and enough data.
 */
export const similarAmong = (players: Player[], target: Player, candidates: Player[], count = 3, mode: SimilarityMode = 'level'): Comp[] => {
  if (!hasSimilarityData(target) || target.games <= 0) return [];
  const sc = similarityScorer(players, target.position);
  const pool = candidates.filter((c) => c.position === target.position && c.games > 0 && c.name !== target.name && hasSimilarityData(c));
  return compsAgainst(sc, sc.z(target), pool, mode).slice(0, count);
};

/** Similarity (0–100) between two players; null across positions or with insufficient data. */
export const pairSimilarity = (players: Player[], a: Player, b: Player, mode: SimilarityMode = 'level'): number | null => {
  if (a.position !== b.position || a.games <= 0 || b.games <= 0 || !hasSimilarityData(a) || !hasSimilarityData(b)) return null;
  const sc = similarityScorer(players, a.position);
  const za = sc.z(a);
  const zb = sc.z(b);
  const s = mode === 'style' ? sc.style(za, zb) : sc.level(za, zb);
  return Number.isFinite(s) ? s : null;
};

/**
 * Similarity of a hypothetical player (raw feature values in `compFeatures(position)` order; NaN = unknown) to every
 * league player at the position, best first. Same normalization and scales as similarPlayers.
 */
export const similarityToVector = (players: Player[], position: Position, vector: number[], count = Infinity, mode: SimilarityMode = 'level'): Comp[] => {
  const sc = similarityScorer(players, position);
  return compsAgainst(sc, sc.zv(vector), sc.pool, mode, false).slice(0, count);
};

// ---------- Convenience ----------

export const leaguePlayers = (data: LeagueData | null | undefined): Player[] =>
  data
    ? [
        ...data.quarterbacks,
        ...data.runningbacks,
        ...data.widereceivers,
        ...data.tightends,
        ...data.offensiveline,
        ...data.linebackers,
        ...data.defensivebacks,
        ...data.defensiveline,
        ...data.kickers,
      ].filter((p) => !p.isRealLegend)
    : [];
