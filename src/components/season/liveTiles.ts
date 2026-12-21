import { useMemo } from 'react';
import { useLiveLayer } from '@/utils/liveLayer';
import { useLiveGames } from '@/utils/liveGames';
import { findNFLTeam } from '@/utils/nflTeams';
import { phaseText } from './NextUp';

/** A game ESPN says is on now, for a Scores tile: score so far and the clock ("Q3 4:12"), as the Next up strip shows it. */
export interface LiveTile {
  away: number;
  home: number;
  text: string;
}
const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

/**
 * The games in progress by the site's game id (QA pass 4, SEASON-4: the Scores tiles and Around the league showed them as TO PLAY).
 * The live layer (already polling while a game is on) holds the score; the shared live-games poller adds the clock.
 */
export const useLiveTiles = (): Map<string, LiveTile> => {
  const layer = useLiveLayer();
  const on = useMemo(() => layer.games.filter((g) => g.state === 'in'), [layer.games]);
  const snap = useLiveGames(on.length > 0);
  return useMemo(() => {
    const m = new Map<string, LiveTile>();
    on.forEach((g) => {
      const lg = snap.live.find((x) => norm(x.away.abbr) === norm(g.away) && norm(x.home.abbr) === norm(g.home));
      m.set(g.gameId, { away: lg?.away.score ?? g.awayScore, home: lg?.home.score ?? g.homeScore, text: lg ? phaseText(lg) : '' });
    });
    return m;
  }, [on, snap.live]);
};
