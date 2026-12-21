import type { Player, Position } from '@/types/player';
import { similarityScorer, type SimFeature, type SimGroup, type SimStat, type SimilarityMode } from '@/config/advanced';
import { classicalMds } from './embed';

/**
 * Comp Finder model for one position: a view of the shared similarity scorer (config/advanced.ts similarityScorer), so
 * map distances, the radar and the comp lists all come from the same inputs, weights and formulas.
 */

/** A radar needs at least this many drawable axes (play-style groups). */
export const MIN_RADAR_AXES = 3;

export interface PositionModel {
  position: Position;
  /** Every input the score compares (box rates, then the advanced stats once loaded). */
  features: SimFeature[];
  stats: SimStat[];
  /** Every comparable league player at the position (games > 0, enough usable features), as the similarity pool. */
  pool: Player[];
  /** z-scores of his (sample-shrunk) inputs, NaN where missing, in `features` order. */
  z: (p: Player) => number[];
  /** 0–100 percentile per input, oriented so higher = better; null when missing or n/a. */
  pct: (p: Player) => (number | null)[];
  /** The radar's play-style groups, their 0–100 values per player and the position average. */
  groups: SimGroup[];
  groupOk: boolean[];
  groupPct: (p: Player) => (number | null)[];
  avgGroupPct: () => (number | null)[];
  /** Number of drawable radar axes. */
  axes: number;
  level: (za: number[], zb: number[]) => number;
  styleR: (za: number[], zb: number[]) => number;
}

export const buildPositionModel = (players: Player[], position: Position): PositionModel => {
  const sc = similarityScorer(players, position);
  return {
    position,
    features: sc.features,
    stats: sc.stats,
    pool: sc.pool,
    z: sc.z,
    pct: sc.pct,
    groups: sc.groups,
    groupOk: sc.groupOk,
    groupPct: sc.groupPct,
    avgGroupPct: sc.avgGroupPct,
    axes: sc.groupOk.filter(Boolean).length,
    level: sc.level,
    styleR: sc.styleR,
  };
};

/** Level score (100·exp(−D/2W)) and the style cosine r of league-centred oriented percentiles (NaN when not computable). */
export const pairScores = (m: PositionModel, za: number[], zb: number[]) => {
  const level = m.level(za, zb);
  const r = m.styleR(za, zb);
  return { level, style: Number.isFinite(r) ? 100 * Math.max(0, r) : NaN, r };
};

export interface MapPoint {
  player: Player;
  /** 0–1 layout coordinates (x grows with overall level, y is the second axis). */
  x: number;
  y: number;
  /** Index (into points) of the most similar other player in this mode, or −1. */
  nn: number;
  nnScore: number;
}

export interface SimilarityMap {
  position: Position;
  mode: SimilarityMode;
  points: MapPoint[];
  explained: number;
}

/**
 * Lays out every pool player at a position in 2-D with classical MDS so similar players sit close together.
 * Distances come from the same scores the comps use: level → d² = −2·ln(level/100) (the weighted mean squared
 * z-gap); style → d² = 2·(1 − r), the correlation distance. Pairs that can't be scored get the largest distance.
 */
export const buildSimilarityMap = (m: PositionModel, mode: SimilarityMode): SimilarityMap => {
  const pool = m.pool;
  const n = pool.length;
  const zs = pool.map(m.z);
  const sim: number[][] = Array.from({ length: n }, () => Array(n).fill(NaN));
  const d2: number[][] = Array.from({ length: n }, () => Array(n).fill(NaN));
  let maxD2 = 0;
  for (let i = 0; i < n; i++) {
    sim[i][i] = 100;
    d2[i][i] = 0;
    for (let j = i + 1; j < n; j++) {
      const s = pairScores(m, zs[i], zs[j]);
      const score = mode === 'style' ? s.style : s.level;
      const dist = mode === 'style' ? (Number.isFinite(s.r) ? 2 * (1 - s.r) : NaN) : Number.isFinite(s.level) ? -2 * Math.log(Math.max(s.level, 1e-9) / 100) : NaN;
      sim[i][j] = sim[j][i] = score;
      d2[i][j] = d2[j][i] = dist;
      if (Number.isFinite(dist)) maxD2 = Math.max(maxD2, dist);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!Number.isFinite(d2[i][j])) d2[i][j] = maxD2 || 1;

  const { coords, explained } = classicalMds(d2, 2);
  // Orient the first axis so better players (higher mean oriented z) sit to the right.
  const level = zs.map((z) => {
    const ok = z.map((x, i) => m.stats[i].sign * x).filter(Number.isFinite);
    return ok.reduce((s, x) => s + x, 0) / (ok.length || 1);
  });
  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  const corr = (a: number[], b: number[]) => {
    const ma = a.reduce((s, x) => s + x, 0) / (a.length || 1);
    const mb = b.reduce((s, x) => s + x, 0) / (b.length || 1);
    return a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
  };
  if (corr(xs, level) < 0) xs.forEach((x, i) => (xs[i] = -x));
  // Normalise both axes with one scale so distances stay comparable in each direction.
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;

  const points: MapPoint[] = pool.map((player, i) => {
    let nn = -1;
    let best = -Infinity;
    for (let j = 0; j < n; j++) {
      if (j === i || pool[j].name === player.name) continue;
      const s = sim[i][j];
      if (Number.isFinite(s) && (s > best || (s === best && nn >= 0 && pool[j].name < pool[nn].name))) {
        best = s;
        nn = j;
      }
    }
    return { player, x: 0.5 + (xs[i] - cx) / span, y: 0.5 + (ys[i] - cy) / span, nn, nnScore: nn >= 0 ? best : NaN };
  });
  return { position: m.position, mode, points, explained };
};

// ---------- Helpers shared with other views (e.g. the Map page) ----------

/** A player's z-scores oriented so higher = better (NaN where missing), in `m.features` order. */
export const orientedZ = (m: PositionModel, p: Player) => m.z(p).map((x, i) => m.stats[i].sign * x);

/** Similarity (0–100) of two players at the model's position in a mode; NaN when not computable. */
export const similarityIn = (m: PositionModel, a: Player, b: Player, mode: SimilarityMode) => {
  const s = pairScores(m, m.z(a), m.z(b));
  return mode === 'style' ? s.style : s.level;
};

/** Top-k comps of `target` inside the model's pool (same ordering rules as similarPlayers), best first. */
export const topCompsIn = (m: PositionModel, target: Player, k: number, mode: SimilarityMode) => {
  const zt = m.z(target);
  return m.pool
    .filter((p) => p !== target && p.name !== target.name)
    .map((player) => {
      const s = pairScores(m, zt, m.z(player));
      return { player, similarity: mode === 'style' ? s.style : s.level, level: s.level, style: s.style };
    })
    .filter((c) => Number.isFinite(c.similarity))
    .sort((a, b) => b.similarity - a.similarity || (mode === 'style' ? b.level - a.level : 0) || a.player.name.localeCompare(b.player.name))
    .slice(0, k);
};

export interface Extreme {
  player: Player;
  /** His nearest comp and their score. */
  comp: Player;
  score: number;
}

/**
 * Per-position nearest-neighbour scores, flattened across positions: `unique` (lowest best-comp score first)
 * and `twins` (highest first, one entry per pair). Only players with ≥ `minGames` games count.
 */
export const extremes = (maps: SimilarityMap[], minGames = 8) => {
  const all: Extreme[] = maps.flatMap((sm) =>
    sm.points.filter((p) => p.nn >= 0 && p.player.games >= minGames && sm.points[p.nn].player.games >= minGames).map((p) => ({ player: p.player, comp: sm.points[p.nn].player, score: p.nnScore })),
  );
  const unique = [...all].sort((a, b) => a.score - b.score);
  const seen = new Set<string>();
  const twins = [...all]
    .sort((a, b) => b.score - a.score)
    .filter((e) => {
      const id = [e.player.name, e.comp.name].sort().join('|');
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  return { unique, twins };
};
