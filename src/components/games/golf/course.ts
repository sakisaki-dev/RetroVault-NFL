/**
 * Gridiron Links: the course. Every hole is made by rules over the NFL data, never by hand.
 *
 * A hole = one career stat + a target. You pick five players; their career totals add up, and how close the five
 * land to the target decides the score (par 5: five shots). The target is the sum of five real players who hold the
 * stat (drawn from the top 40, 150 or 400 of them, so targets run from small to huge), rounded to a tidy number, and
 * a hole is kept only when a book of five lands within 0.5% of it (an eagle is always there to find).
 *
 * Pure TypeScript and seedable: one seed gives the same holes on every device (a shared link can replay a course).
 */
import type { Player, Position } from '@/types/player';
import { NFL_TEAMS } from '@/utils/nflTeams';

// ---------------------------------------------------------------- random

/** FNV-1a, 32 bit */
export const hashStr = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};
export type Rng = () => number;
/** mulberry32 on a string seed */
export const rngFrom = (seed: string): Rng => {
  let a = hashStr(seed) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const pick = <T,>(r: Rng, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

// ---------------------------------------------------------------- stats

export interface StatDef {
  id: string;
  /** "Rushing yards" */
  label: string;
  /** "rush yds" */
  unit: string;
  get: (p: Player) => number;
  /** positions that hold the stat */
  pos: Position[];
}
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const f = (field: string) => (p: Player) => num((p as unknown as Record<string, unknown>)[field]);
const DEF: Position[] = ['LB', 'DB', 'DL'];

/** Career totals that mount over a career (no rates, no single seasons) */
export const STATS: StatDef[] = [
  { id: 'pyds', label: 'Passing yards', unit: 'pass yds', get: f('passYds'), pos: ['QB'] },
  { id: 'ptd', label: 'Passing TDs', unit: 'pass TD', get: f('passTD'), pos: ['QB'] },
  { id: 'ryds', label: 'Rushing yards', unit: 'rush yds', get: f('rushYds'), pos: ['QB', 'RB'] },
  { id: 'rtd', label: 'Rushing TDs', unit: 'rush TD', get: f('rushTD'), pos: ['QB', 'RB'] },
  { id: 'recyds', label: 'Receiving yards', unit: 'rec yds', get: f('recYds'), pos: ['RB', 'WR', 'TE'] },
  { id: 'rectd', label: 'Receiving TDs', unit: 'rec TD', get: f('recTD'), pos: ['RB', 'WR', 'TE'] },
  { id: 'rec', label: 'Receptions', unit: 'catches', get: f('receptions'), pos: ['RB', 'WR', 'TE'] },
  { id: 'tkl', label: 'Tackles', unit: 'tackles', get: f('tackles'), pos: DEF },
  { id: 'sck', label: 'Sacks', unit: 'sacks', get: f('sacks'), pos: DEF },
  { id: 'dint', label: 'Interceptions', unit: 'INTs', get: f('interceptions'), pos: DEF },
  { id: 'fgm', label: 'Field goals made', unit: 'FGs', get: f('fgMade'), pos: ['K'] },
  { id: 'gp', label: 'Games played', unit: 'games', get: f('games'), pos: ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'] },
];
export const statById = (id: string) => STATS.find((s) => s.id === id) ?? STATS[0];

/** How deep the five that set a target are drawn: the top 40, 150 or 400 holders of the stat */
export const TIERS = [40, 150, 400] as const;

// ---------------------------------------------------------------- holes

export const PICKS = 5;
export const PAR = 5;

export interface Hole {
  id: string;
  stat: string;
  target: number;
  /** holders the five that set it were drawn from */
  tier: number;
  /** the closest five the course found (keys): shown after the hole */
  book: string[];
  bookSum: number;
  /** the club whose stadium paints the hole */
  club: string;
}

export interface Course {
  /** the league (never a real legend), by key */
  byKey: Map<string, Player>;
  /** per stat: holders with their totals, biggest first */
  pools: Map<string, { key: string; n: number }[]>;
}

export const keyOf = (p: Pick<Player, 'position' | 'name'>) => `${p.position}:${p.name}`;

export const buildCourse = (players: Player[]): Course => {
  const league = players.filter((p) => !p.isRealLegend);
  const pools = new Map<string, { key: string; n: number }[]>();
  for (const s of STATS) {
    pools.set(
      s.id,
      league
        .filter((p) => s.pos.includes(p.position))
        .map((p) => ({ key: keyOf(p), n: s.get(p) }))
        .filter((x) => x.n > 0)
        .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key)),
    );
  }
  return { byKey: new Map(league.map((p) => [keyOf(p), p])), pools };
};

/** His career total for the hole's stat */
export const valueOf = (c: Course, stat: string, key: string) => {
  const p = c.byKey.get(key);
  return p ? statById(stat).get(p) : 0;
};

/** A tidy target: the largest round step within 2.5% of the sum (20,347 -> 20,500), so the book can't be read off it */
const tidy = (t: number) => {
  const steps = [5000, 2500, 1000, 500, 250, 100, 50, 25, 10, 5, 2, 1];
  const step = steps.find((s) => s <= t * 0.025) ?? 1;
  return Math.max(step, Math.round(t / step) * step);
};

/** The hole for a seed: a stat (or the one given), a depth, five real holders, a tidy target and the best book found */
export const holeFor = (c: Course, seed: string, statId?: string): Hole | null => {
  const r = rngFrom(seed);
  for (let attempt = 0; attempt < 12; attempt++) {
    const stat = statId ? statById(statId) : pick(r, STATS);
    const pool = c.pools.get(stat.id) ?? [];
    const tier = pick(r, TIERS);
    const deep = pool.slice(0, Math.min(tier, pool.length));
    if (deep.length < PICKS * 3) continue;
    const five = new Set<number>();
    while (five.size < PICKS) five.add(Math.floor(r() * deep.length));
    const target = tidy([...five].reduce((s, i) => s + deep[i].n, 0));
    // the book: start from those five and swap in anyone who holds the stat while it gets closer
    const book = [...five].map((i) => deep[i]);
    let sum = book.reduce((s, x) => s + x.n, 0);
    const span = Math.min(pool.length, Math.max(tier * 2, 200));
    for (let i = 0; i < 900 && sum !== target; i++) {
      const slot = Math.floor(r() * PICKS);
      const cand = pool[Math.floor(r() * span)];
      if (book.includes(cand)) continue;
      const next = sum - book[slot].n + cand.n;
      if (Math.abs(next - target) < Math.abs(sum - target)) {
        book[slot] = cand;
        sum = next;
      }
    }
    if (Math.abs(sum - target) > target * 0.005) continue;
    const club = pick(r, NFL_TEAMS).name;
    return { id: `${stat.id}|${target}`, stat: stat.id, target, tier, book: book.map((x) => x.key), bookSum: sum, club };
  }
  return null;
};

/** The day's nine: nine different stats in a seeded order, one hole each */
export const roundFor = (c: Course, seed: string): Hole[] => {
  const r = rngFrom(`${seed}:stats`);
  const order = STATS.map((s) => s.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order
    .slice(0, 9)
    .map((id, i) => holeFor(c, `${seed}:h${i}`, id))
    .filter((h): h is Hole => !!h);
};

// ---------------------------------------------------------------- scoring

/** Past the end zone: 10% over the target is out of bounds */
export const BUST_AT = 1.1;

export type Finish = 'albatross' | 'holed' | 'green' | 'fairway' | 'rough' | 'bust';
export interface HoleScore {
  strokes: number;
  toPar: number;
  finish: Finish;
  /** how far from the pin, as a share of the target */
  off: number;
}
/** Score bands by the final distance from the pin (par 5 = within 5%) */
export const BANDS = [
  { within: 0.005, toPar: -2 },
  { within: 0.02, toPar: -1 },
  { within: 0.05, toPar: 0 },
  { within: 0.1, toPar: 1 },
  { within: 0.2, toPar: 2 },
];
export const scoreHole = (sum: number, target: number): HoleScore => {
  const off = Math.abs(sum - target) / target;
  if (sum > target * BUST_AT) return { strokes: PAR + 3, toPar: 3, finish: 'bust', off };
  if (sum === target) return { strokes: PAR - 3, toPar: -3, finish: 'albatross', off };
  const band = BANDS.find((b) => off <= b.within);
  const toPar = band ? band.toPar : 3;
  return { strokes: PAR + toPar, toPar, finish: toPar <= -2 ? 'holed' : toPar <= 0 ? 'green' : toPar <= 1 ? 'fairway' : 'rough', off };
};
/** The hole ends after five picks, or at once past the end zone */
export const holeDone = (sum: number, picks: number, target: number) => picks >= PICKS || sum > target * BUST_AT;

/** Yards up the field when the target is the far goal line 100 yards away */
export const yardsOf = (sum: number, target: number) => (sum / target) * 100;

export const NAMES: Record<number, string> = { [-3]: 'Albatross', [-2]: 'Eagle', [-1]: 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
export const scoreName = (toPar: number) => NAMES[toPar] ?? `+${toPar}`;
export const toParLabel = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${Math.abs(n)}`);
