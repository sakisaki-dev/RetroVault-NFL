/**
 * Four Downs: the puzzle maker. Pure functions over the category bank (public/data/nfl/category_bank.json, built by
 * scripts/nfl/category_bank.py), so a test script can count and check puzzles in Node.
 *
 * A puzzle is sixteen players in four hidden groups of four. Every group is one bank category; a player in it belongs to
 * no other group of the puzzle. Red herrings are decoys: a bank category that is not an answer but holds four or more of
 * the sixteen, spread over two or more answers (it looks like a group and isn't one). A puzzle is kept only when the
 * four answers are the one way to split the sixteen into four bank categories (an exact-cover search over every bank
 * category the sixteen touch).
 */

export type BankRow = [family: string, label: string, difficulty: number, members: number[]];
export interface Bank {
  players: string[];
  fame: number[];
  cats: BankRow[];
}

export interface Category {
  id: number;
  family: string;
  label: string;
  /** 0 easy .. 1 hard (the bank's rule: family base and how well known the members are) */
  d: number;
  members: number[];
}

export interface Prepared {
  players: string[];
  fame: number[];
  cats: Category[];
  /** player index -> the categories he is in */
  catsOf: number[][];
}

export type Level = 1 | 2 | 3;
export const LEVELS: Record<Level, { name: string; floor: number; windows: [number, number][]; herrings: number; skip: string[] }> = {
  // floor: lowest fame percentile dealt; windows: difficulty band per group (group 1 easiest); herrings: decoys needed;
  // skip: families a casual fan can't know (birthdays, jersey numbers, listed sizes) stay out of the easier levels
  1: { name: 'Rookie', floor: 94, windows: [[0, 0.34], [0.22, 0.42], [0.3, 0.5], [0.38, 0.6]], herrings: 0, skip: ['birthday', 'birthyear', 'number', 'size', 'class', 'last'] },
  2: { name: 'Pro', floor: 89, windows: [[0.15, 0.4], [0.3, 0.5], [0.38, 0.6], [0.46, 0.75]], herrings: 1, skip: ['birthday'] },
  3: { name: 'All-Pro', floor: 82, windows: [[0.25, 0.48], [0.36, 0.58], [0.46, 0.7], [0.55, 1]], herrings: 2, skip: [] },
};

/**
 * Families grouped into kinds: a puzzle takes one category per kind, so it ranges over draft, clubs, honours, the body,
 * the numbers and the names instead of four flavours of one idea. Clubs and colleges may appear twice at All-Pro (two
 * club pairs side by side is a good trap).
 */
const KIND: Record<string, string> = {
  birthday: 'birth', birthyear: 'birth', age: 'birth',
  first: 'name', last: 'name', initials: 'name', suffix: 'name',
  round: 'draft', pick: 'draft', class: 'draft', draftclub: 'draft', undrafted: 'draft',
  pair: 'clubs', oneclub: 'clubs', journey: 'clubs', mates: 'mates',
  award: 'honour', rings: 'honour', hof: 'honour', ink: 'lead',
  career: 'stats', feat: 'stats', streak: 'stats', oddity: 'odd',
  size: 'body', number: 'number', college: 'college',
};
const kindOf = (family: string) => KIND[family] ?? family;
const TWICE_AT_TOP = new Set(['clubs', 'college']);
/** A category too broad to be a red herring: it touches most boards (rings, round 1, Hall of Famers). */
const BROAD = 160;

export interface Group {
  cat: Category;
  /** player indexes (bank order) */
  members: number[];
  /** 0..3, easiest to hardest */
  tier: number;
}

export interface Herring {
  cat: Category;
  /** puzzle players in the decoy */
  members: number[];
}

export interface Puzzle {
  id: string;
  level: Level;
  groups: Group[];
  /** the sixteen, in deal order */
  tiles: number[];
  herrings: Herring[];
}

/** Mulberry32: small, fast, seeded. */
export const rng = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const hashSeed = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

/** Builds the indexes; `allow` keeps a player (the arcade's pool: active only, an era), others never get dealt. */
export const prepare = (bank: Bank, allow?: (key: string) => boolean): Prepared => {
  const ok = bank.players.map((k) => (allow ? allow(k) : true));
  const cats: Category[] = [];
  bank.cats.forEach(([family, label, d, members]) => {
    const m = members.filter((i) => ok[i]);
    if (m.length >= 4) cats.push({ id: cats.length, family, label, d, members: m });
  });
  const catsOf: number[][] = bank.players.map(() => []);
  cats.forEach((c) => c.members.forEach((i) => catsOf[i].push(c.id)));
  return { players: bank.players, fame: bank.fame, cats, catsOf };
};

const shuffleWith = <T,>(xs: T[], r: () => number): T[] => {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

const pickWeighted = <T,>(xs: T[], w: (x: T) => number, r: () => number): T | null => {
  let total = 0;
  const ws = xs.map((x) => {
    const v = Math.max(0, w(x));
    total += v;
    return v;
  });
  if (total <= 0) return null;
  let t = r() * total;
  for (let i = 0; i < xs.length; i++) {
    t -= ws[i];
    if (t <= 0) return xs[i];
  }
  return xs[xs.length - 1];
};

/**
 * Every way to split `tiles` into four disjoint sets of four, each inside one bank category. Stops at `limit`.
 * Bitmask exact cover over the 16 tiles.
 */
export const countSolutions = (p: Prepared, tiles: number[], limit = 2): number => {
  const hits = new Map<number, number[]>();
  tiles.forEach((t, i) => p.catsOf[t].forEach((c) => (hits.get(c) ?? hits.set(c, []).get(c)!).push(i)));
  const sets = new Set<number>();
  hits.forEach((idx) => {
    if (idx.length < 4) return;
    const n = idx.length;
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let d = c + 1; d < n; d++) sets.add((1 << idx[a]) | (1 << idx[b]) | (1 << idx[c]) | (1 << idx[d]));
  });
  const byLow: number[][] = Array.from({ length: 16 }, () => []);
  sets.forEach((m) => byLow[31 - Math.clz32(m & -m)].push(m));
  let found = 0;
  const full = (1 << tiles.length) - 1;
  const go = (used: number) => {
    if (found >= limit) return;
    if (used === full) {
      found++;
      return;
    }
    const free = ~used & full;
    const low = 31 - Math.clz32(free & -free);
    for (const m of byLow[low]) if ((m & used) === 0) go(used | m);
  };
  go(0);
  return found;
};

/** Decoy categories: not an answer, holding 4+ of the sixteen across 2+ answers. */
export const findHerrings = (p: Prepared, groups: Group[]): Herring[] => {
  const groupOf = new Map<number, number>();
  groups.forEach((g, gi) => g.members.forEach((m) => groupOf.set(m, gi)));
  const answer = new Set(groups.map((g) => g.cat.id));
  const hits = new Map<number, number[]>();
  groupOf.forEach((_, t) => p.catsOf[t].forEach((c) => !answer.has(c) && (hits.get(c) ?? hits.set(c, []).get(c)!).push(t)));
  const out: Herring[] = [];
  hits.forEach((ms, c) => {
    if (p.cats[c].members.length <= BROAD && ms.length >= 4 && new Set(ms.map((m) => groupOf.get(m))).size >= 2) out.push({ cat: p.cats[c], members: ms });
  });
  return out.sort((a, b) => b.members.length - a.members.length || a.cat.id - b.cat.id);
};

/**
 * One puzzle at `level` from seed `seed` (same seed, same bank and pool: same puzzle), or null when the pool is too
 * thin. Tries up to `tries` deals.
 */
export const makePuzzle = (p: Prepared, level: Level, seed: number, tries = 600): Puzzle | null => {
  const r = rng(seed);
  const L = LEVELS[level];
  const known = (i: number) => p.fame[i] >= L.floor;
  const byWindow = L.windows.map(([lo, hi]) => p.cats.filter((c) => !L.skip.includes(c.family) && c.d >= lo && c.d <= hi && c.members.filter(known).length >= 4));
  if (byWindow.some((w) => w.length === 0)) return null;

  for (let t = 0; t < tries; t++) {
    // 1. four categories, one per difficulty window: a kind first (so 450 club pairs don't crowd out the 9 awards),
    //    then a category of it; one per kind
    const chosen: Category[] = [];
    const kinds = new Map<string, number>();
    let bad = false;
    for (let g = 0; g < 4 && !bad; g++) {
      const options = byWindow[g].filter((c) => {
        if (chosen.includes(c)) return false;
        const n = kinds.get(kindOf(c.family)) ?? 0;
        return n === 0 || (level === 3 && n === 1 && TWICE_AT_TOP.has(kindOf(c.family)));
      });
      const kindList = [...new Set(options.map((c) => kindOf(c.family)))].sort();
      const kind = kindList.length ? kindList[Math.floor(r() * kindList.length)] : null;
      const inKind = options.filter((c) => kindOf(c.family) === kind);
      const c = inKind.length ? inKind[Math.floor(r() * inKind.length)] : null;
      if (!c) bad = true;
      else {
        chosen.push(c);
        kinds.set(kindOf(c.family), (kinds.get(kindOf(c.family)) ?? 0) + 1);
      }
    }
    if (bad) continue;

    // 2. members: known, in this category and in no other chosen one; lean toward players who build a decoy
    const inChosen = (i: number, except: number) => chosen.some((c, ci) => ci !== except && p.catsOf[i].includes(c.id));
    const picked: number[] = [];
    const decoyCount = new Map<number, number>();
    const chosenIds = new Set(chosen.map((c) => c.id));
    const groups: Group[] = [];
    // fill the hardest group first: its members are the fewest
    const order = [3, 2, 1, 0];
    const filled: number[][] = [[], [], [], []];
    for (const gi of order) {
      const pool = shuffleWith(
        chosen[gi].members.filter((i) => known(i) && !inChosen(i, gi) && !picked.includes(i)),
        r,
      );
      if (pool.length < 4) {
        bad = true;
        break;
      }
      for (let k = 0; k < 4; k++) {
        const cand = pool.filter((i) => !filled[gi].includes(i));
        const pick = pickWeighted(
          cand,
          (i) => {
            let trap = 0;
            for (const c of p.catsOf[i]) if (!chosenIds.has(c)) trap += Math.max(0, (decoyCount.get(c) ?? 0) - 1);
            const fameW = Math.pow(Math.max(1, p.fame[i] - L.floor + 4), 1.3);
            return fameW * (1 + (level === 1 ? 0.2 : 1.2) * Math.min(trap, 4));
          },
          r,
        );
        if (pick == null) {
          bad = true;
          break;
        }
        filled[gi].push(pick);
        picked.push(pick);
        p.catsOf[pick].forEach((c) => !chosenIds.has(c) && decoyCount.set(c, (decoyCount.get(c) ?? 0) + 1));
      }
      if (bad) break;
    }
    if (bad) continue;
    chosen.forEach((cat, gi) => groups.push({ cat, members: filled[gi], tier: gi }));

    // 3. checks: one solution, and enough decoys for the level (not so many the board is a coin flip)
    const tiles = shuffleWith(picked, r);
    if (countSolutions(p, tiles) !== 1) continue;
    const herrings = findHerrings(p, groups);
    if (herrings.length < L.herrings || herrings.length > 3 + L.herrings * 2) continue;
    return { id: `${level}-${seed.toString(36)}`, level, groups, tiles, herrings };
  }
  return null;
};

/** Today's date as YYYY-MM-DD in local time (everyone's puzzle turns over at their own midnight). */
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days since the first daily drive: the drive number. */
export const driveNumber = (d = new Date()) => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 11, 1)) / 86400000) + 1;

/** The daily: Pro level, seeded by the date; a thin day tries the next seeds. */
export const dailyPuzzle = (p: Prepared, day = dayKey()): Puzzle | null => {
  for (let k = 0; k < 20; k++) {
    const pz = makePuzzle(p, 2, hashSeed(`fourdowns:${day}:${k}`));
    if (pz) return { ...pz, id: `daily-${day}` };
  }
  return null;
};
