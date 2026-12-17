import { findNFLTeam } from '@/utils/nflTeams';
import type { LiveGame } from '@/utils/liveGames';
import { etInstant } from '@/utils/tz';

/**
 * Pairing ESPN's live games with the site's own: the site keys a game by season, week and the two clubs (nflverse id
 * `2026_12_DEN_PIT`, odds `picks.games`), ESPN keys it by its own event id, so a live game is found by the two clubs'
 * abbreviations (both normalised, WSH/WAS, LA/LAR) and a kickoff within 36 hours of the site's date. A club pair does
 * not meet twice in a week, so that is unique.
 */
export { etInstant };

const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

/** The ESPN game for a site game (clubs as the site names them, kickoff as an instant), or undefined */
export const matchLive = (games: LiveGame[], away: string, home: string, kick: number): LiveGame | undefined =>
  games.find((x) => norm(x.home.abbr) === norm(home) && norm(x.away.abbr) === norm(away) && Math.abs(x.kick - kick) < 36 * 3600_000);
