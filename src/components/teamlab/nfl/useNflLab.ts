import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { useGamePool } from '@/utils/useOfficialOvr';
import { useInjuryList, type InjuryCode } from '@/utils/injuries';
import { loadNflLabData, useNflLabData, type DepthFile } from '@/utils/nflLabData';
import { createNflCtx, createNflCtxSteps, runSliced, warmBenchSliced, withStarters, type NLineup, type NflCtx } from '@/utils/nflLab';
import { useLiveSlice } from '@/utils/liveLayer';
import { gamesLeft, useCurrentWeek } from '@/utils/nflWeek';
import { buildSched, type FLineup, type Scoring, type ScoringId } from '@/utils/nflFantasy';
import { NFL_TEAMS } from '@/utils/nflTeams';
import type { Player } from '@/types/player';

// One profile build for the whole visit: Fantasy, Team Lab and live games all read it, and rebuilding it on each tab
// open was the stall in the tab's slide-in. Same inputs, same object (only its bench lookup cache fills in).
let slot: { k: unknown[]; ctx: NflCtx } | null = null;
const sharedCtx = (league: Player[], ovr: Map<string, number>, car: Map<string, number>, szn: Record<string, number> | undefined): NflCtx => {
  const k = [league, ovr, car, szn];
  if (slot && slot.k.every((x, i) => x === k[i])) return slot.ctx;
  slot = { k, ctx: createNflCtx(league, ovr, { car, szn: szn ?? {} }) };
  return slot.ctx;
};

// withStarters starts an empty bench cache, so it is shared too: the 500-lineup bench behind the report is built once
let starters: { base: NflCtx; depth: DepthFile; ctx: NflCtx } | null = null;
const sharedStarters = (base: NflCtx, depth: DepthFile): NflCtx => {
  if (starters && starters.base === base && starters.depth === depth) return starters.ctx;
  starters = { base, depth, ctx: withStarters(base, depth) };
  return starters.ctx;
};

/** Warm-up entry (useWarmNflLab.ts loads this module lazily): the same profile build as `sharedCtx`, a slice per idle slot. */
export const warmNflCtx = (league: Player[], ovr: Map<string, number>, car: Map<string, number>, szn: Record<string, number> | undefined, idle: (cb: () => void) => void, done: () => void) => {
  const k = [league, ovr, car, szn];
  const have = () => !!slot && slot.k.every((x, i) => x === k[i]);
  if (have()) return done();
  runSliced(createNflCtxSteps(league, ovr, { car, szn: szn ?? {} }), idle, have, (ctx) => {
    if (ctx) slot = { k, ctx };
    done();
  });
};

/**
 * The rest of the lab's first open, in idle slots (`idle` schedules one): the depth charts and numbers (shared with the lab's
 * own load), the starters' profiles, and the two bases' 500-lineup benchmarks (4-3 and 3-4, 11 personnel, the default rating
 * source) that the first scouting report waited on (~0.4 s of the lab's first open on a phone).
 */
export const warmNflBench = (league: Player[], ovr: Map<string, number>, car: Map<string, number>, szn: Record<string, number> | undefined, idle: (cb: () => void) => void) =>
  loadNflLabData().then((d) => {
    if (!d.depth) return;
    const depth = d.depth;
    idle(() => {
      const ctx = sharedStarters(sharedCtx(league, ovr, car, szn), depth);
      warmBenchSliced(ctx, '11', '4-3', 'szn', idle, () => warmBenchSliced(ctx, '11', '3-4', 'szn', idle));
    });
  });

/** Everything the NFL Team Lab reads: the profiles, the real data files, the injuries and the schedule. */
export const useNflLab = () => {
  const { careerData, getAllPlayers } = useLeague();
  const { ovrMap, careerOvrMap, seasonOvr, loaded } = useGamePool();
  const league = useMemo(() => getAllPlayers(), [getAllPlayers]);
  const ready = !!careerData && loaded && league.length > 0;
  const base = useMemo<NflCtx | null>(() => (ready ? sharedCtx(league, ovrMap, careerOvrMap, seasonOvr?.ovr) : null), [ready, league, ovrMap, careerOvrMap, seasonOvr]);
  const data = useNflLabData();
  const ctx = useMemo(() => (base && data?.depth ? sharedStarters(base, data.depth) : base), [base, data]);
  const list = useInjuryList();
  const injured = useMemo(() => new Map<string, InjuryCode>((list?.entries ?? []).map((e) => [e.key, e.code])), [list]);
  // the bundled schedule still lists games ESPN has finished: only the games left make the slate
  const liveGames = useLiveSlice('games');
  const sched = useMemo(
    () => (data ? buildSched(data.lab ? gamesLeft(data.games, data.lab.season, liveGames) : data.games, NFL_TEAMS.map((t) => t.abbreviation)) : null),
    [data, liveGames],
  );
  const nowWeek = useCurrentWeek();
  return { ctx, data, injured, injuryWeek: nowWeek ?? list?.week ?? 0, sched };
};

export type NflLab = ReturnType<typeof useNflLab>;
/** The lab state once the league has loaded (ctx is there). */
export type NflLabReady = Omit<NflLab, 'ctx'> & { ctx: NflCtx };

// ---------- Per-viewer storage (the NFL edition's "nfl:" namespace is added by installNflStorage) ----------

const SAVED = 'retroVault:nflLab:saved';
const PREFS = 'retroVault:nflLab:prefs';

export type SavedLab =
  | { id: string; name: string; kind: 'team'; lineup: NLineup; savedAt: number }
  | { id: string; name: string; kind: 'fantasy'; lineup: FLineup; savedAt: number };

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key: string, v: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // storage blocked or full: the list still works for this visit
  }
};

export const useSavedLabs = () => {
  const [list, setList] = useState<SavedLab[]>(() => read<SavedLab[]>(SAVED, []).filter((t) => t && t.id && t.lineup));
  const update = useCallback((fn: (p: SavedLab[]) => SavedLab[]) => {
    setList((p) => {
      const n = fn(p);
      write(SAVED, n);
      return n;
    });
  }, []);
  return {
    list,
    add: (s: Omit<SavedLab, 'id' | 'savedAt'>) => update((p) => [{ ...s, id: `n${Date.now().toString(36)}`, savedAt: Date.now() } as SavedLab, ...p]),
    rename: (id: string, name: string) => update((p) => p.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t))),
    remove: (id: string) => update((p) => p.filter((t) => t.id !== id)),
  };
};

export interface Prefs {
  mode: 'team' | 'fantasy';
  club: string;
  scoring: ScoringId;
  custom: Scoring | null;
  fmode: 'free' | 'cap' | 'draft';
}
const DEFAULT_PREFS: Prefs = { mode: 'team', club: 'BAL', scoring: 'ppr', custom: null, fmode: 'free' };
export const usePrefs = () => {
  const [p, setP] = useState<Prefs>(() => ({ ...DEFAULT_PREFS, ...read<Partial<Prefs>>(PREFS, {}) }));
  useEffect(() => write(PREFS, p), [p]);
  return [p, (patch: Partial<Prefs>) => setP((x) => ({ ...x, ...patch }))] as const;
};
