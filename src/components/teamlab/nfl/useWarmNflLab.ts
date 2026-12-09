import { useEffect } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { useGamePool } from '@/utils/useOfficialOvr';
import { IS_NFL } from '@/config/edition';

/**
 * Builds the profiles Fantasy, Team Lab and live games share (useNflLab.ts) in an idle slot once the league is in, so
 * the first open of those tabs finds them ready. Mount once, in the header. The lab code is fetched here, lazily, so
 * it stays out of the first-load bundle.
 */
export const useWarmNflLab = () => {
  const { careerData, getAllPlayers } = useLeague();
  const { ovrMap, careerOvrMap, seasonOvr, loaded } = useGamePool();
  useEffect(() => {
    if (!IS_NFL || !careerData || !loaded || ovrMap.size === 0) return;
    let live = true;
    const run = () =>
      void import('@/components/teamlab/nfl/useNflLab').then((m) => {
        const league = getAllPlayers();
        if (live && league.length) m.warmNflCtx(league, ovrMap, careerOvrMap, seasonOvr?.ovr);
      });
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(run, { timeout: 4000 });
      return () => {
        live = false;
        w.cancelIdleCallback?.(h);
      };
    }
    const t = window.setTimeout(run, 1200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [careerData, loaded, getAllPlayers, ovrMap, careerOvrMap, seasonOvr]);
};
