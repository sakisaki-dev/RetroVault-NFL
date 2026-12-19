import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Player, Position } from '@/types/player';
import { IS_NFL } from '@/config/edition';
import { dataJson } from '@/utils/dataStore';
import { displayName } from '@/utils/displayName';
import { twoWayOf, usePlayerExtras } from '@/utils/playerExtras';

/**
 * A two-way player's other side for the Deep Dive (public/data/nfl/two_way.json, scripts/nfl/two_way.py): his career line and
 * each season's line in Player fields (graded like any player at that position), each season's snaps on both sides (`m` his
 * main side, `x` the other) and this season's panel numbers with their rank among that position.
 */
export interface TwoWayData {
  p: Position;
  /** the label shown after the slash ("CB") */
  l: string;
  career: Record<string, number>;
  seasons: Record<string, { m: number; x: number; line: Record<string, number> }>;
  now?: { season: number; g: number; s: Array<[string, number, number | null, number | null]> };
}
export type Side = 'main' | 'two';

let job: Promise<Record<string, TwoWayData> | null> | null = null;
let loaded: Record<string, TwoWayData> | null | undefined;
const load = () => (job ??= dataJson<Record<string, TwoWayData>>('data/nfl/two_way.json').catch(() => null).then((d) => (loaded = d)));

/** His other side's data when he is two-way (null for everyone else, and until the file is in). */
export const useTwoWayData = (player: Player | null | undefined): TwoWayData | null => {
  usePlayerExtras(); // twoWayOf reads the loaded extras; this re-renders when they land
  const [raw, setRaw] = useState(loaded);
  const is = IS_NFL && !!player && !!twoWayOf(player.position, player.name);
  useEffect(() => {
    if (!is || loaded !== undefined) return void setRaw(loaded);
    let alive = true;
    load().then((d) => alive && setRaw(d));
    return () => { alive = false; };
  }, [is]);
  if (!is || !raw || !player) return null;
  return raw[`${player.position}:${displayName(player.name)}`] ?? raw[`${player.position}:${player.name}`] ?? null;
};

/** The side with more snaps: in one season, or over the whole career when `year` is null. A tie keeps his main side. */
export const busierSide = (d: TwoWayData, year: number | null | undefined): Side => {
  const rows = year != null && d.seasons[String(year)] ? [d.seasons[String(year)]] : Object.values(d.seasons);
  return rows.reduce((a, r) => a + r.x, 0) > rows.reduce((a, r) => a + r.m, 0) ? 'two' : 'main';
};

// One pick per player, shared by every Deep Dive section (owner: "the toggle at the top should cascade to all lower sections").
const picks = new Map<string, Side>();
const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
/** [his pick or null (follow the default), set]. */
export const useSidePick = (key: string): [Side | null, (s: Side) => void] => {
  const pick = useSyncExternalStore(subscribe, () => picks.get(key) ?? null, () => null);
  return [pick, (s) => { picks.set(key, s); subs.forEach((f) => f()); }];
};

/**
 * The side every section shows: his pick from the one switch (Skill ratings, the top of the Deep Dive), else the side he
 * played more in his latest season on file. 'main' for everyone who is not two-way.
 */
export const useTwoWaySide = (player: Player, tw: TwoWayData | null): [Side, (s: Side) => void] => {
  const [pick, set] = useSidePick(`${player.position}:${player.name}`);
  if (!tw) return ['main', set];
  const years = Object.keys(tw.seasons).map(Number).filter(Number.isFinite);
  return [pick ?? busierSide(tw, years.length ? Math.max(...years) : null), set];
};
