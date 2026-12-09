import { useEffect, useState } from 'react';
import { isInLeague } from '@/components/InLeague';
import { loadDraftFile } from '@/utils/draftInfo';
import type { Player } from '@/types/player';

/**
 * Rookies (owner: "give the rookies a little rookie badge"): players in their first season. Here, an active player on a
 * club who was taken in the newest draft class in draft.json (scripts/nfl/draft.py). Undrafted rookies aren't marked
 * (draft.json carries no year for them). "POS:Name" keys; empty until the file has loaded.
 */
let rookies: Set<string> | null | undefined;
let job: Promise<Set<string> | null> | null = null;
const load = () =>
  (job ??= loadDraftFile().then((d) => {
    if (!d) return (rookies = null);
    const drafted = Object.entries(d.p).filter(([, r]) => r.length > 2 && r[1] != null && r[2] != null);
    const newest = Math.max(0, ...drafted.map(([, r]) => r[1] as number));
    return (rookies = new Set(drafted.filter(([, r]) => r[1] === newest).map(([k]) => k)));
  }));

type Who = Pick<Player, 'position' | 'name' | 'status' | 'team'> & { isRealLegend?: boolean };

export const useIsRookie = (p: Who | null | undefined): boolean => {
  const [set, setSet] = useState(rookies);
  useEffect(() => {
    if (rookies !== undefined) return void setSet(rookies);
    let alive = true;
    load().then((r) => alive && setSet(r));
    return () => {
      alive = false;
    };
  }, []);
  return !!p && !!set && isInLeague(p) && set.has(`${p.position}:${p.name}`);
};
