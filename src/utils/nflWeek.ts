import { useMemo } from 'react';
import { useLiveSlice, type ProvGame } from '@/utils/liveLayer';
import { upcomingLeft, useUpcoming, type UpcomingFile } from '@/utils/seasonLive';

/**
 * The season's "now" for labels: the bundled files stop short of the live weeks (their last played week can be weeks old),
 * so the current week is the first week with a game ESPN has not finished, the same week the Scores tab names.
 */
type G = UpcomingFile['games'][number];

/** Games still to play: the bundled schedule minus every game the live layer says is final. */
export const gamesLeft = (games: G[], season: number, live: ProvGame[]): G[] => upcomingLeft({ season, games }, live)?.games ?? games;

/** The first week with a game left to play, or null when the schedule is not loaded (or the season is done). */
export const currentWeekOf = (games: Pick<G, 'week'>[] | undefined): number | null => (games?.length ? Math.min(...games.map((g) => g.week)) : null);

export const useCurrentWeek = (): number | null => {
  const up = useUpcoming();
  const live = useLiveSlice('games');
  return useMemo(() => currentWeekOf(upcomingLeft(up, live)?.games), [up, live]);
};
