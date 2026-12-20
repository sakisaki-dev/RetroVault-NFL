import { useEffect, useState } from 'react';
import type { Player } from '@/types/player';
import { displayName } from '@/utils/displayName';
import { findNFLTeam } from '@/utils/nflTeams';
import { loadClubRoster, type ClubRosterFile, type RosterRow } from '@/utils/clubSeason';
import { loadNflLabData, type DepthClub } from '@/utils/nflLabData';

/**
 * Who may stand on a club's banner. A player's bundled team can lag a release or a trade (a third-string QB the Colts
 * cut still read as Colts, and with the highest Career Legacy among the Colts QBs he led their banner), so faces are
 * drawn from the season's own roster lines: the players with games for that club (clubseason/<year>.json). A club with
 * no lines on file keeps the team-field rule.
 */
const seen = new Map<number, ClubRosterFile | null>();
export const useSeasonRoster = (season: number | undefined): ClubRosterFile | null | undefined => {
  // a file seen once is there on the first render of the next mount (no empty stage, no shifted page on Back)
  const [file, setFile] = useState<ClubRosterFile | null | undefined>(season ? seen.get(season) : undefined);
  useEffect(() => {
    let off = false;
    if (!season) return;
    setFile(seen.get(season));
    // the depth chart's starting QB rides along (the current starter leads a banner, not last month's)
    void Promise.all([loadClubRoster(season), loadNflLabData().catch(() => null)]).then(([r, lab]) => {
      if (r && lab?.depth && lab.depth.season === season) {
        const qb1: Record<string, string> = {};
        Object.entries(lab.depth.clubs).forEach(([abbr, c]: [string, DepthClub]) => c.o?.QB?.[0] && (qb1[abbr] = c.o.QB[0]));
        (r as ClubRosterFile & { qb1?: Record<string, string> }).qb1 = qb1;
      }
      seen.set(season, r);
      if (!off) setFile(r);
    });
    return () => void (off = true);
  }, [season]);
  return season ? file : null;
};

const lineOf = (file: ClubRosterFile | null | undefined, club: string, p: Player): RosterRow | undefined | null => {
  const rows = file?.clubs[findNFLTeam(club)?.abbreviation ?? '']?.filter((r) => r.g > 0);
  if (!rows?.length) return null; // no lines on file for this club
  return rows.find((r) => r.k === `${p.position}:${p.name}` || r.k === `${p.position}:${displayName(p.name)}`);
};

/** True unless the season's roster lines for the club exist and the player has none with games; false while they load (no wrong face first) */
export const playedFor = (file: ClubRosterFile | null | undefined, club: string, p: Player): boolean => file !== undefined && lineOf(file, club, p) !== undefined;

/** A club's quarterback to lead its banner: the one with the most pass attempts on the season's lines, else the best Legacy */
export const leadQb = (file: ClubRosterFile | null | undefined, club: string, byLegacy: Player[]): Player | undefined => {
  const qbs = byLegacy.filter((p) => p.position === 'QB');
  // the depth chart's QB1 first (owner: "why do vikings say kyler murray? and then when i click its kirk cousins": Murray
  // had more attempts for the club this season, but Cousins starts now)
  const k = (file as (ClubRosterFile & { qb1?: Record<string, string> }) | null | undefined)?.qb1?.[findNFLTeam(club)?.abbreviation ?? ''];
  const starter = k ? qbs.find((p) => `${p.position}:${p.name}` === k || `${p.position}:${displayName(p.name)}` === k) : undefined;
  if (starter) return starter;
  return qbs.reduce<Player | undefined>((best, p) => (!best || (lineOf(file, club, p)?.att ?? 0) > (lineOf(file, club, best)?.att ?? 0) ? p : best), undefined);
};
