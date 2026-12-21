import { useEffect, useSyncExternalStore } from 'react';
import { etInstant } from '@/utils/liveMatch';
import type { PickGame, PlayoffOdds } from '@/utils/playoffOdds';

/**
 * Pick'em: the owner's calls on each week's games, kept in this browser only. Stored under "retroVault:pickem:v1"
 * (the NFL edition's storage layer makes it "nfl:retroVault:pickem:v1"): { p: { "<season>-<week>": { <gameId>: "a"|"h" } },
 * r: { "<season>": { <gameId>: "w"|"l"|"t" } } }. r holds the graded results, so a season's record outlives the
 * weekly schedule file. A second key remembers which kickoff slots the reminder has already shown.
 */
const KEY = 'retroVault:pickem:v1';
const SEEN_KEY = 'retroVault:pickemSeen:v1';
const EVENT = 'retroVault:pickem';
export const DAY = 24 * 3600_000;

export type Side = 'a' | 'h';
export type Result = 'w' | 'l' | 't';
interface Store {
  p: Record<string, Record<string, Side>>;
  r: Record<string, Record<string, Result>>;
}
const EMPTY: Store = { p: {}, r: {} };

let cache: { raw: string | null; data: Store } | null = null;
const read = (): Store => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    /* storage unavailable */
  }
  if (cache && cache.raw === raw) return cache.data;
  let data = EMPTY;
  try {
    const j = raw ? (JSON.parse(raw) as Partial<Store>) : null;
    if (j && typeof j === 'object') data = { p: j.p && typeof j.p === 'object' ? j.p : {}, r: j.r && typeof j.r === 'object' ? j.r : {} };
  } catch {
    /* unreadable: start clean */
  }
  cache = { raw, data };
  return data;
};
const write = (s: Store) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: the picks live for this visit only */
    cache = { raw: null, data: s };
  }
  window.dispatchEvent(new Event(EVENT));
};
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener('storage', cb);
  };
};
export const usePickemStore = (): Store => useSyncExternalStore(subscribe, read, () => EMPTY);

export const weekKey = (season: number, week: number) => `${season}-${week}`;
export const setPick = (season: number, week: number, id: string, side: Side | null) => {
  const s = read();
  const k = weekKey(season, week);
  const week_ = { ...(s.p[k] ?? {}) };
  if (side) week_[id] = side;
  else delete week_[id];
  write({ ...s, p: { ...s.p, [k]: week_ } });
};
/** Saves graded results (idempotent: nothing is written when they are already stored) */
export const saveResults = (season: number, res: Record<string, Result>) => {
  const s = read();
  const have = s.r[String(season)] ?? {};
  if (Object.keys(res).every((id) => have[id] === res[id])) return;
  write({ ...s, r: { ...s.r, [String(season)]: { ...have, ...res } } });
};
export const tally = (res: Iterable<Result>) => {
  const t = { w: 0, l: 0, t: 0 };
  for (const r of res) t[r]++;
  return t;
};

// ---------- the reminder ----------
const readSeen = (): number[] => {
  try {
    const j = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]');
    return Array.isArray(j) ? j.filter((x) => typeof x === 'number') : [];
  } catch {
    return [];
  }
};
export const slotSeen = (slot: number) => readSeen().includes(slot);
export const markSlotSeen = (slot: number) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...readSeen().filter((x) => x > Date.now() - 7 * DAY), slot]));
  } catch {
    /* storage unavailable */
  }
};

export interface Nudge {
  /** unpicked games kicking off within 24 hours */
  count: number;
  /** the first of them (a kickoff slot is its instant) */
  slot: number;
}
/** Unpicked games not yet kicked off and starting within a day, from the week's schedule and the saved picks */
export const nudgeOf = (odds: PlayoffOdds | null, store: Store, now = Date.now()): Nudge | null => {
  if (!odds || odds.status !== 'live') return null;
  const mine = store.p[weekKey(odds.season, odds.picks.week)] ?? {};
  const open = odds.picks.games
    .filter((g: PickGame) => !mine[g.id])
    .map((g) => etInstant(g.date, g.time))
    .filter((k) => k > now && k - now <= DAY)
    .sort((a, b) => a - b);
  return open.length ? { count: open.length, slot: open[0] } : null;
};

// the dot on the Season tab reads this
let current: Nudge | null = null;
const listeners = new Set<() => void>();
export const setNudge = (n: Nudge | null) => {
  if (n?.count === current?.count && n?.slot === current?.slot) return;
  current = n;
  listeners.forEach((l) => l());
};
export const useNudge = (): Nudge | null =>
  useSyncExternalStore(
    (cb) => (listeners.add(cb), () => void listeners.delete(cb)),
    () => current,
    () => null,
  );

/** Re-evaluates the reminder now, every minute while visible, and when the page returns to the foreground */
export const useNudgeClock = (fn: () => void) => {
  useEffect(() => {
    fn();
    const t = window.setInterval(() => !document.hidden && fn(), 60_000);
    const vis = () => !document.hidden && fn();
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pageshow', vis);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pageshow', vis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn]);
};
