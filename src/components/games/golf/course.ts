/**
 * Gridiron Links: the course. Every hole is made by rules over the NFL data, never by hand.
 *
 * A hole = a stat (career, or one season's line) + a target + a rule (who may play it). The target is the exact sum of
 * N real players who fit the rule, rounded to a tidy number inside the cup, and the hole is kept only when no smaller
 * group of players can hole out (|sum - target| <= cup). So the best possible card on a hole is N picks, a birdie,
 * and par is N + 1: par 3 (2 picks), par 4 (3), par 5 (4). A single player can never hole out (no aces).
 *
 * Pure TypeScript (no React, no fetch): the game builds GolfPlayers from the league, extras and draft.json, and
 * scripts in a scratchpad count the bank with the same functions.
 */
import type { Player, Position } from '@/types/player';
import { findNFLTeam } from '@/utils/nflTeams';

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
const weighted = <T extends { w: number }>(r: Rng, xs: readonly T[]): T => {
  let t = r() * xs.reduce((s, x) => s + x.w, 0);
  for (const x of xs) if ((t -= x.w) <= 0) return x;
  return xs[xs.length - 1];
};

// ---------------------------------------------------------------- players

export interface GolfPlayer {
  key: string;
  name: string;
  pos: Position;
  /** the league row (the UI's sprites, strips and quick look) */
  p: Player;
  /** career totals by stat id */
  v: Record<string, number>;
  college: string | null;
  /** draft round; 0 = undrafted; null = no draft line on file */
  round: number | null;
  draftYear: number | null;
  /** franchises he played for (club nicknames, e.g. "Steelers") */
  clubs: string[];
  debut: number | null;
  /** AP awards (MVP, OPOY/DPOY, ROY, SB MVP) */
  awards: number;
  rings: number;
  active: boolean;
}

/** One season's lines: player key -> clubs that year and his numbers */
export type SeasonBook = Map<string, { clubs: string[]; v: Record<string, number> }>;

// ---------------------------------------------------------------- stats

export interface StatDef {
  id: string;
  /** "Rushing yards" */
  label: string;
  /** "rush yds" */
  unit: string;
  /** career value; seasons read `season` from clubseason rows */
  career?: (p: Player) => number;
  season?: string;
  /** positions that hold the stat (the pool) */
  pos: Position[];
  /** how often the course draws it */
  w: number;
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
const f = (field: string) => (p: Player) => num((p as unknown as Record<string, unknown>)[field]);
const DEF: Position[] = ['LB', 'DB', 'DL'];

export const STATS: StatDef[] = [
  { id: 'pyds', label: 'Passing yards', unit: 'pass yds', career: f('passYds'), season: 'pyds', pos: ['QB'], w: 3 },
  { id: 'ptd', label: 'Passing TDs', unit: 'pass TD', career: f('passTD'), season: 'ptd', pos: ['QB'], w: 2 },
  { id: 'ryds', label: 'Rushing yards', unit: 'rush yds', career: f('rushYds'), season: 'ryds', pos: ['QB', 'RB'], w: 4 },
  { id: 'rtd', label: 'Rushing TDs', unit: 'rush TD', career: f('rushTD'), season: 'rtd', pos: ['QB', 'RB'], w: 2 },
  { id: 'recyds', label: 'Receiving yards', unit: 'rec yds', career: f('recYds'), season: 'recyds', pos: ['RB', 'WR', 'TE'], w: 4 },
  { id: 'rectd', label: 'Receiving TDs', unit: 'rec TD', career: f('recTD'), season: 'rectd', pos: ['RB', 'WR', 'TE'], w: 2 },
  { id: 'rec', label: 'Receptions', unit: 'catches', career: f('receptions'), season: 'rec', pos: ['RB', 'WR', 'TE'], w: 2 },
  { id: 'sck', label: 'Sacks', unit: 'sacks', career: f('sacks'), season: 'sck', pos: DEF, w: 3 },
  { id: 'tkl', label: 'Tackles', unit: 'tackles', career: f('tackles'), season: 'tkl', pos: DEF, w: 3 },
  { id: 'dint', label: 'Interceptions', unit: 'INTs', career: f('interceptions'), season: 'dint', pos: DEF, w: 2 },
  { id: 'ff', label: 'Forced fumbles', unit: 'FF', career: f('forcedFumbles'), season: 'ff', pos: DEF, w: 1 },
  { id: 'fgm', label: 'Field goals made', unit: 'FGs', career: f('fgMade'), season: 'fgm', pos: ['K'], w: 1 },
  { id: 'gp', label: 'Games played', unit: 'games', career: f('games'), pos: ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'], w: 1 },
];
export const statById = (id: string) => STATS.find((s) => s.id === id) ?? STATS[0];

// ---------------------------------------------------------------- rules

export type RuleFamily = 'college' | 'club' | 'draft' | 'draftDecade' | 'debut' | 'honours' | 'career' | 'status' | 'pos' | 'rookie';
export interface Rule {
  fam: RuleFamily;
  val: string;
  /** "Alabama alumni" */
  label: string;
}
export type Spread = 'clubs' | 'decades' | null;

const DECADES = [1990, 2000, 2010, 2020];
const decadeOf = (y: number | null) => (y == null ? null : y < 2000 ? 1990 : Math.floor(y / 10) * 10);
const decadeLabel = (d: number) => (d === 1990 ? 'before 2000' : `in the ${d}s`);
const POS_NAME: Record<string, string> = { QB: 'QBs', RB: 'RBs', WR: 'WRs', TE: 'TEs', LB: 'LBs', DB: 'DBs', DL: 'D-linemen', K: 'Kickers', OL: 'O-linemen' };

const DRAFT_RULES: [string, string][] = [
  ['r1', 'First-round picks'],
  ['r2', 'Second-round picks'],
  ['r3+', 'Drafted round 3 or later'],
  ['day3', 'Day-3 picks (rounds 4–7)'],
  ['udfa', 'Undrafted'],
];
const HONOUR_RULES: [string, string][] = [
  ['noaward', 'Never won an AP award'],
  ['ring', 'Super Bowl winners'],
  ['ringless', 'Never won a ring'],
];
const CAREER_RULES: [string, string][] = [
  ['oneclub', 'One-club players'],
  ['journey', 'Played for 4+ clubs'],
];

/** Does the player fit the rule? `line` is his season line on a season hole. */
export const fits = (g: GolfPlayer, r: Rule, line?: { clubs: string[] }, season?: number): boolean => {
  switch (r.fam) {
    case 'college':
      return g.college === r.val;
    case 'club':
      return line ? line.clubs.includes(r.val) : g.clubs.includes(r.val);
    case 'draft':
      if (g.round == null) return false;
      return r.val === 'r1' ? g.round === 1 : r.val === 'r2' ? g.round === 2 : r.val === 'r3+' ? g.round >= 3 : r.val === 'day3' ? g.round >= 4 : g.round === 0;
    case 'draftDecade':
      return g.round != null && g.round > 0 && decadeOf(g.draftYear) === Number(r.val);
    case 'debut':
      return decadeOf(g.debut) === Number(r.val);
    case 'honours':
      return r.val === 'noaward' ? g.awards === 0 : r.val === 'ring' ? g.rings > 0 : g.rings === 0;
    case 'career':
      return r.val === 'oneclub' ? g.clubs.length === 1 : g.clubs.length >= 4;
    case 'status':
      return r.val === 'active' ? g.active : !g.active;
    case 'pos':
      return g.pos === r.val;
    case 'rookie':
      return season != null && g.draftYear === season && (g.round ?? 0) > 0;
  }
};

// ---------------------------------------------------------------- holes

export interface HoleSpec {
  stat: string;
  /** null = career totals */
  season: number | null;
  rules: Rule[];
  spread: Spread;
}
export interface Hole extends HoleSpec {
  id: string;
  target: number;
  /** holed when |sum - target| <= cup */
  cup: number;
  par: 3 | 4 | 5;
  /** the fewest picks that hole out (par - 1) */
  best: number;
  /** one way to hole out in `best` picks (keys): shown after the hole */
  book: string[];
  /** how many players fit (the pool) */
  pool: number;
  /** the club whose stadium paints the hole */
  club: string;
  /** a college hole paints the field in the school's colours */
  college: string | null;
}

/** Every player who can play the hole (fits all rules), with his number on it. */
export interface Course {
  players: GolfPlayer[];
  byKey: Map<string, GolfPlayer>;
  seasons: Map<number, SeasonBook>;
  colleges: string[];
  clubs: string[];
}

export const buildCourse = (players: GolfPlayer[], seasons: Map<number, SeasonBook>): Course => {
  const cc = new Map<string, number>();
  players.forEach((g) => g.college && cc.set(g.college, (cc.get(g.college) ?? 0) + 1));
  const colleges = [...cc].filter(([, n]) => n >= 25).map(([c]) => c).sort();
  const clubs = [...new Set(players.flatMap((g) => g.clubs))].sort();
  return { players, byKey: new Map(players.map((g) => [g.key, g])), seasons, colleges, clubs };
};

/** His number on the hole: career total, or his line that season (0 when he didn't play it). */
export const valueOn = (c: Course, spec: HoleSpec, g: GolfPlayer): number => {
  if (spec.season == null) return g.v[spec.stat] ?? 0;
  return c.seasons.get(spec.season)?.get(g.key)?.v[spec.stat] ?? 0;
};

/** Can he play the hole? (position, every rule) */
export const eligible = (c: Course, spec: HoleSpec, g: GolfPlayer): boolean => {
  const line = spec.season == null ? undefined : c.seasons.get(spec.season)?.get(g.key);
  if (spec.season != null && !line && spec.rules.some((r) => r.fam === 'club')) return false;
  return spec.rules.every((r) => fits(g, r, line, spec.season ?? undefined));
};

/** The spread tag a pick carries on a spread hole (his club / debut decade), so no two picks share one. */
export const spreadTag = (c: Course, spec: HoleSpec, g: GolfPlayer): string | null => {
  if (!spec.spread) return null;
  if (spec.spread === 'decades') return String(decadeOf(g.debut) ?? '?');
  const line = spec.season == null ? undefined : c.seasons.get(spec.season)?.get(g.key);
  return (line?.clubs[0] ?? g.p.bannerTeam ?? g.p.team ?? '?').toString();
};

export const poolOf = (c: Course, spec: HoleSpec): { g: GolfPlayer; n: number }[] => {
  const st = statById(spec.stat);
  const out: { g: GolfPlayer; n: number }[] = [];
  for (const g of c.players) {
    if (!st.pos.includes(g.pos)) continue;
    const n = valueOn(c, spec, g);
    if (n > 0 && eligible(c, spec, g)) out.push({ g, n });
  }
  return out;
};

/** The cup: 1% of the target, so a small count (TDs) must be hit exactly. */
export const cupFor = (target: number) => Math.floor(target * 0.01);
/** A tidy step for the target that keeps the book's sum inside the cup */
const tidy = (t: number) => {
  const cup = cupFor(t);
  const steps = [1000, 500, 250, 100, 50, 25, 10, 5, 2, 1];
  const step = steps.find((s) => s / 2 <= cup && s <= t * 0.01) ?? 1;
  return Math.round(t / step) * step;
};

/** Is there a group of exactly k distinct values (sorted asc) within [lo, hi]? k = 1..3, exact. */
const hasK = (vals: number[], k: number, lo: number, hi: number): boolean => {
  const n = vals.length;
  if (k === 1) return vals.some((v) => v >= lo && v <= hi);
  const two = (from: number, lo2: number, hi2: number) => {
    // two values at indices >= from with sum in [lo2, hi2]
    let i = from;
    let j = n - 1;
    while (i < j) {
      const s = vals[i] + vals[j];
      if (s < lo2) i++;
      else if (s > hi2) j--;
      else return true;
    }
    return false;
  };
  if (k === 2) return two(0, lo, hi);
  for (let a = 0; a < n - 2; a++) {
    if (vals[a] * 3 > hi) break;
    if (two(a + 1, lo - vals[a], hi - vals[a])) return true;
  }
  return false;
};

const ruleChoices = (c: Course, fam: RuleFamily, stat: StatDef, season: number | null): Rule[] => {
  switch (fam) {
    case 'college':
      return c.colleges.map((s) => ({ fam, val: s, label: `${s} alumni` }));
    case 'club':
      return c.clubs.map((t) => ({ fam, val: t, label: season == null ? `Played for the ${t}` : `${t}, ${season}` }));
    case 'draft':
      return DRAFT_RULES.map(([val, label]) => ({ fam, val, label }));
    case 'draftDecade':
      return DECADES.map((d) => ({ fam, val: String(d), label: d === 1990 ? 'Drafted before 2000' : `Drafted in the ${d}s` }));
    case 'debut':
      return DECADES.map((d) => ({ fam, val: String(d), label: `Debuted ${decadeLabel(d)}` }));
    case 'honours':
      return HONOUR_RULES.map(([val, label]) => ({ fam, val, label }));
    case 'career':
      return CAREER_RULES.map(([val, label]) => ({ fam, val, label }));
    case 'status':
      return [{ fam, val: 'active', label: 'Active players' }, { fam, val: 'retired', label: 'Retired players' }];
    case 'pos':
      return stat.pos.length > 1 ? stat.pos.map((p) => ({ fam, val: p, label: `${POS_NAME[p]} only` })) : [];
    case 'rookie':
      return season == null ? [] : [{ fam, val: 'rookie', label: `Rookies in ${season}` }];
  }
};

/** Primary rule families and how often a hole draws each (career / season) */
const PRIMARY_CAREER: { fam: RuleFamily; w: number }[] = [
  { fam: 'college', w: 5 }, { fam: 'club', w: 6 }, { fam: 'draft', w: 3 }, { fam: 'draftDecade', w: 2 },
  { fam: 'debut', w: 2 }, { fam: 'honours', w: 2 }, { fam: 'career', w: 2 },
];
const PRIMARY_SEASON: { fam: RuleFamily; w: number }[] = [
  { fam: 'club', w: 5 }, { fam: 'college', w: 2 }, { fam: 'draft', w: 2 }, { fam: 'rookie', w: 1 }, { fam: 'honours', w: 1 },
];
const SECONDARY: RuleFamily[] = ['status', 'pos', 'draft', 'honours'];

/** The families a stat can be paired with, for counting the bank */
export const RULE_FAMILIES = { PRIMARY_CAREER, PRIMARY_SEASON, SECONDARY };
export { ruleChoices };

export interface TryResult {
  hole: Hole | null;
  why?: string;
}

/**
 * Builds a hole for this spec with `best` picks (par = best + 1), or null when the pool can't carry one.
 * The book is drawn from the pool's upper 35% by value (so it isn't three 12-yard cameos).
 */
export const makeHole = (c: Course, spec: HoleSpec, best: 2 | 3 | 4, r: Rng, club: string, college: string | null): Hole | null => {
  const pool = poolOf(c, spec);
  if (pool.length < Math.max(10, best * 4)) return null;
  const vals = pool.map((x) => x.n).sort((a, b) => a - b);
  const upper = [...pool].sort((a, b) => b.n - a.n).slice(0, Math.max(best * 3, Math.ceil(pool.length * 0.35)));
  for (let attempt = 0; attempt < 6; attempt++) {
    const chosen: { g: GolfPlayer; n: number }[] = [];
    const tags = new Set<string>();
    for (let guard = 0; chosen.length < best && guard < 60; guard++) {
      const x = pick(r, upper);
      if (chosen.includes(x)) continue;
      const tag = spreadTag(c, spec, x.g);
      if (tag && tags.has(tag)) continue;
      if (tag) tags.add(tag);
      chosen.push(x);
    }
    if (chosen.length < best) continue;
    const sum = chosen.reduce((s, x) => s + x.n, 0);
    const target = tidy(sum);
    const cup = cupFor(target);
    if (Math.abs(sum - target) > cup || target < 8) continue;
    // no smaller group may hole out (no aces, and the book is the best card)
    let fewer = false;
    for (let k = 1; k < best && !fewer; k++) fewer = hasK(vals, k, target - cup, target + cup);
    if (fewer) continue;
    const id = [spec.stat, spec.season ?? 'c', ...spec.rules.map((x) => `${x.fam}=${x.val}`), spec.spread ?? '', target].join('|');
    return { ...spec, id, target, cup, par: (best + 1) as 3 | 4 | 5, best, book: chosen.map((x) => x.g.key), pool: pool.length, club, college };
  }
  return null;
};

/** One random spec (stat, scope, rules, spread) for the course */
export const rollSpec = (c: Course, r: Rng, season: number | null): HoleSpec | null => {
  const stat = weighted(r, STATS.filter((s) => (season == null ? !!s.career : !!s.season)));
  const fams = season == null ? PRIMARY_CAREER : PRIMARY_SEASON;
  const fam = weighted(r, fams).fam;
  const choices = ruleChoices(c, fam, stat, season);
  if (!choices.length) return null;
  const rules: Rule[] = [pick(r, choices)];
  // a second rule now and then, from another family
  if (r() < 0.3) {
    const fam2 = pick(r, SECONDARY.filter((x) => x !== fam));
    const ch2 = ruleChoices(c, fam2, stat, season);
    if (ch2.length) rules.push(pick(r, ch2));
  }
  let spread: Spread = null;
  if (r() < 0.15) spread = fam === 'club' ? 'decades' : fam === 'debut' ? 'clubs' : r() < 0.5 ? 'clubs' : 'decades';
  if (season != null && spread === 'decades') spread = null;
  return { stat: stat.id, season, rules, spread };
};

/** The stadium a hole is painted in: its club, or one picked by the roll */
const clubFor = (c: Course, spec: HoleSpec, r: Rng) => spec.rules.find((x) => x.fam === 'club')?.val ?? pick(r, c.clubs);

/** A hole with the wanted par from a seed (retries rolls until one carries), or null after many tries */
export const holeFor = (c: Course, seed: string, par: 3 | 4 | 5, season: number | null): Hole | null => {
  const r = rngFrom(seed);
  for (let i = 0; i < 80; i++) {
    const spec = rollSpec(c, r, season);
    if (!spec) continue;
    const club = clubFor(c, spec, r);
    const college = spec.rules.find((x) => x.fam === 'college')?.val ?? null;
    const h = makeHole(c, spec, (par - 1) as 2 | 3 | 4, r, club, college);
    if (h) return h;
  }
  return null;
};

/** The nine pars: two 3s, five 4s, two 5s (par 36), shuffled by the seed */
export const parsFor = (seed: string): (3 | 4 | 5)[] => {
  const r = rngFrom(`${seed}:pars`);
  const p: (3 | 4 | 5)[] = [3, 3, 4, 4, 4, 4, 4, 5, 5];
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
};

/** Season holes: which holes play one season's line, and which season (decided before the season files load) */
export const seasonPlan = (seed: string, holes: number, years: number[]): (number | null)[] => {
  const r = rngFrom(`${seed}:seasons`);
  return Array.from({ length: holes }, () => (r() < 0.28 && years.length ? pick(r, years) : null));
};

// ---------------------------------------------------------------- scoring

/** Past the end line: the end zone is the 10% past the pin */
export const BUST_AT = 1.1;
export const MAX_PICKS = 5;

export type Finish = 'holed' | 'short' | 'over' | 'bust';
export interface HoleScore {
  strokes: number;
  putts: number;
  finish: Finish;
  /** yards from the pin on the 100-yard field */
  yards: number;
}
/** Yards to the pin when the target is the far goal line 100 yards away */
export const yardsOf = (sum: number, target: number) => (sum / target) * 100;

export const scoreHole = (sum: number, picks: number, h: Pick<Hole, 'target' | 'cup' | 'par'>): HoleScore => {
  const yards = Math.abs(100 - yardsOf(sum, h.target));
  if (sum > h.target * BUST_AT) return { strokes: Math.min(picks + 4, h.par + 4), putts: 0, finish: 'bust', yards };
  if (Math.abs(sum - h.target) <= h.cup) return { strokes: picks, putts: 0, finish: 'holed', yards: 0 };
  const putts = yards <= 3 ? 1 : yards <= 10 ? 2 : 3;
  return { strokes: Math.min(picks + putts, h.par + 4), putts, finish: sum > h.target ? 'over' : 'short', yards };
};

/** Is the hole over after this pick? (holed, past the pin, out of bounds, or out of picks) */
export const holeDone = (sum: number, picks: number, h: Pick<Hole, 'target' | 'cup'>) =>
  picks >= MAX_PICKS || sum >= h.target - h.cup;

export const NAMES: Record<number, string> = { [-3]: 'Albatross', [-2]: 'Eagle', [-1]: 'Birdie', 0: 'Par', 1: 'Bogey', 2: 'Double bogey', 3: 'Triple bogey' };
export const scoreName = (toPar: number) => NAMES[toPar] ?? `+${toPar}`;
export const toParLabel = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `−${Math.abs(n)}`);

// ---------------------------------------------------------------- building players

/** Normalizes a club name from stints / clubseason (nickname or abbreviation) to the nickname */
export const clubName = (raw: string) => findNFLTeam(raw)?.name ?? raw;
