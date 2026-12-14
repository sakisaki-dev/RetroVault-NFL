/**
 * The arcade's one random source. Solo play uses Math.random; pass-and-play deals under a seed (withSeed), so every
 * player in a round gets the same board. Deal code calls rand() (or randomItem / shuffle in gameUtils), never
 * Math.random, so a seeded deal stays seeded all the way down.
 */
let current: () => number = Math.random;

export const rand = () => current();

const hashSeed = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** mulberry32: small, fast, good enough for dealing cards. */
export const seededRng = (seed: string): (() => number) => {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Runs `fn` with rand() seeded by `seed` (no seed: plain Math.random), then puts the previous source back. */
export const withSeed = <T,>(seed: string | null | undefined, fn: () => T): T => {
  if (!seed) return fn();
  const prev = current;
  current = seededRng(seed);
  try {
    return fn();
  } finally {
    current = prev;
  }
};
