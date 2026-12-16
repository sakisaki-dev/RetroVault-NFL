import { useEffect, useState } from 'react';
import { IS_NFL } from '@/config/edition';
import { dataResponse } from '@/utils/dataStore';
import { useLiveSlice } from '@/utils/liveLayer';

/**
 * NFL edition: who is hurt (public/data/nfl/injuries.json, scripts/nfl/injuries.py): IR from the club's reserve /
 * injured list, Out / Doubtful / Questionable from the latest week's report. [code, body part]; the part shows only in
 * the tag's tooltip. Loaded once, on demand.
 */
export type InjuryCode = 'IR' | 'Out' | 'Doubtful' | 'Questionable';
interface InjuryFile {
  season: number;
  week: number;
  p: Record<string, [InjuryCode, string]>;
}

let job: Promise<InjuryFile | null> | null = null;
let loaded: InjuryFile | null = null;
/** the file's request has finished (loaded, or failed: then there are simply no injuries) */
let settled = false;
const listeners = new Set<() => void>();

const load = () =>
  (job ??= dataResponse('data/nfl/injuries.json')
    .then((r) => (r.ok ? (r.json() as Promise<InjuryFile>) : null))
    .catch(() => null)
    .then((d) => {
      loaded = d;
      settled = true;
      listOf = null;
      listeners.forEach((l) => l());
      return d;
    }));

type Entries = Record<string, [InjuryCode, string]>;
let mergedFor: { file: InjuryFile; live: Entries; p: Entries } | null = null;
/**
 * The static report with ESPN's live list laid over it (the live layer): ESPN's status wins for everyone it lists; a static
 * Out / Doubtful / Questionable ESPN no longer lists is dropped (he is off the report); roster IR from the static file stays.
 */
const mergeLive = (file: InjuryFile, live: Entries | null): Entries => {
  if (!live) return file.p;
  if (mergedFor && mergedFor.file === file && mergedFor.live === live) return mergedFor.p;
  const p: Entries = {};
  Object.entries(file.p).forEach(([k, v]) => (v[0] === 'IR' || live[k]) && (p[k] = v));
  Object.assign(p, live);
  mergedFor = { file, live, p };
  return p;
};

/** His injury now, or undefined; NFL edition only (the hook loads the file the first time it is used). */
export const useInjury = (key: string | undefined): { code: InjuryCode; part: string; week: number } | undefined => {
  const live = useLiveSlice('injuries');
  const [, tick] = useState(0);
  useEffect(() => {
    if (!IS_NFL) return;
    const l = () => tick((n) => n + 1);
    listeners.add(l);
    void load();
    return () => {
      listeners.delete(l);
    };
  }, []);
  const e = IS_NFL && key && loaded ? mergeLive(loaded, live)[key] : undefined;
  return e ? { code: e[0], part: e[1], week: loaded!.week } : undefined;
};

/**
 * True once the injury file has come back (or failed). Pages that build a lineup from the injury list wait for it, so the
 * same page gives the same lineup and grades whichever file lands first (UX audit FANTASY-3).
 */
export const useInjuriesSettled = (): boolean => {
  useInjury(undefined);
  return !IS_NFL || settled;
};

/** Everyone listed, for the Season page's injury report. */
export const useInjuryList = (): { season: number; week: number; entries: Array<{ key: string; code: InjuryCode; part: string }> } | null => {
  useInjury(undefined);
  const live = useLiveSlice('injuries');
  if (!IS_NFL || !loaded) return null;
  if (listOf && listLive !== live) listOf = null;
  listLive = live;
  // one list per loaded file: a new object every render made every memo keyed on it (the lab's injured map, the fantasy candidates,
  // the trade model) rebuild on each render of the page
  return (listOf ??= { season: loaded.season, week: loaded.week, entries: Object.entries(mergeLive(loaded, live)).map(([key, [code, part]]) => ({ key, code, part })) });
};
let listLive: Entries | null = null;
let listOf: { season: number; week: number; entries: Array<{ key: string; code: InjuryCode; part: string }> } | null = null;
