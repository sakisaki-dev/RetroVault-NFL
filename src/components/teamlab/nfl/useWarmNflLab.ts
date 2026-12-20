import { useEffect } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { useGamePool } from '@/utils/useOfficialOvr';
import { IS_NFL } from '@/config/edition';
import { jerseyIndexFor } from '@/utils/jerseys';
import { usePlayerExtras } from '@/utils/playerExtras';
import { whenFree } from '@/utils/quiet';

const idle = (cb: () => void) => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  // (a pack opening holds it: whenFree)
  const go = () => whenFree(cb);
  if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 8000 });
  else window.setTimeout(go, 600);
};
/** The page's own opening (data, the first tab, its entrance) gets this long to itself before any warm-up starts: begun
 * in the first idle slot, the ~0.4 s of lab building landed inside the opening and stuttered it */
const QUIET_MS = 6000;

/**
 * Builds the profiles Fantasy, Team Lab and live games share (useNflLab.ts) in an idle slot once the league is in, so
 * the first open of those tabs finds them ready. Mount once, in the header. The lab code is fetched here, lazily, so
 * it stays out of the first-load bundle.
 */
export const useWarmNflLab = () => {
  const { careerData, getAllPlayers, dataVersion } = useLeague();
  const extras = usePlayerExtras();
  const { ovrMap, careerOvrMap, seasonOvr, loaded } = useGamePool();
  useEffect(() => {
    if (!IS_NFL || !careerData || !loaded || ovrMap.size === 0) return;
    let live = true;
    const run = () =>
      void import('@/components/teamlab/nfl/useNflLab').then((m) => {
        const league = getAllPlayers();
        const slot = (cb: () => void) => idle(() => live && cb());
        const rest = () => {
          // the jersey index (a sort over 10,000 players) is the next stall in the lab's first open: its own idle slot
          if (live) idle(() => live && jerseyIndexFor(getAllPlayers, dataVersion, extras));
          if (live && league.length) void m.warmNflBench(league, ovrMap, careerOvrMap, seasonOvr?.ovr, slot);
        };
        // the profile build runs a slice per idle slot (it was one ~0.4 s task at 4x slowdown)
        if (live && league.length) m.warmNflCtx(league, ovrMap, careerOvrMap, seasonOvr?.ovr, slot, rest);
        else rest();
      });
    const wait = Math.max(0, QUIET_MS - performance.now());
    const t = window.setTimeout(() => live && idle(() => live && run()), wait);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [careerData, loaded, getAllPlayers, dataVersion, extras, ovrMap, careerOvrMap, seasonOvr]);
};
