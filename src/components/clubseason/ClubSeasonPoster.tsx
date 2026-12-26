import { useMemo } from 'react';
import type { Player } from '@/types/player';
import { findNFLTeam } from '@/utils/nflTeams';
import type { SeasonResult, Ticket } from '@/utils/clubSeason';
import type { TableRow } from '@/utils/schedule';
import ClubPoster, { type PosterStat } from './ClubPoster';
import { coverStar, ordinal } from './ClubSeasonHero';
import type { RosterEntry } from './ClubSeasonParts';

interface Props {
  club: string;
  year: number;
  record: string;
  cell: TableRow | null;
  result: SeasonResult;
  tickets: Ticket[];
  rows: RosterEntry[];
  /** The league's player for a roster key ("QB:Patrick Mahomes"); undefined when the league has no such player */
  playerFor: (key: string) => Player | undefined;
  onPlayer: (p: Player) => void;
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;

/**
 * The This season tab's poster: the Franchise poster (ClubPoster) with the season's own numbers. The year stands outlined
 * behind the figures; the star is the season's best SZN on the club (coverStar), flanked by its passing leader and its
 * best rusher or receiver; the corner shows record, division place, point differential and power rank. Every figure is
 * the season table's, the roster lines' or the game log's.
 */
const ClubSeasonPoster = ({ club, year, record, cell, result, tickets, rows, playerFor, onPlayer }: Props) => {
  const team = findNFLTeam(club);
  const { star, flanks } = useMemo(() => {
    const ok = (r: RosterEntry | null | undefined): r is RosterEntry => !!r && !!playerFor(r.k);
    const star = coverStar(rows.filter((r) => !!playerFor(r.k)));
    const by = (f: (r: RosterEntry) => number | undefined, pos?: string[]) =>
      rows
        .filter((r) => ok(r) && r.k !== star?.k && (!pos || pos.includes(r.pos)) && (f(r) ?? 0) > 0)
        .sort((a, b) => (f(b) ?? 0) - (f(a) ?? 0) || a.k.localeCompare(b.k))[0];
    const picks = [by((r) => r.pyds, ['QB']), by((r) => Math.max(r.ryds ?? 0, r.recyds ?? 0), ['RB', 'WR', 'TE'])];
    const flanks = picks.filter((r): r is RosterEntry => !!r).map((r) => playerFor(r.k)).filter((p): p is Player => !!p);
    return { star: star ? playerFor(star.k) ?? null : null, flanks };
  }, [rows, playerFor]);

  const lastPlayed = [...tickets].reverse().find((t) => t.type === 'REG' && !t.bye && t.r);
  const lastPost = [...tickets].reverse().find((t) => t.type !== 'REG' && t.r);
  const stats: PosterStat[] = [{ value: record || '–', label: 'Record' }];
  if (cell) {
    if (cell.division && cell.divisionRank) stats.push({ value: ordinal(cell.divisionRank), label: cell.division });
    stats.push({ value: signed(cell.diff), label: 'Diff' });
    if (cell.power) stats.push({ value: `No. ${cell.power}`, label: 'Power' });
  }
  const chips = result.live
    ? [cell?.streak ? `${cell.streak} streak` : '', lastPlayed ? `Week ${lastPlayed.week}` : ''].filter(Boolean)
    : [lastPost ? `${lastPost.home ? 'vs' : '@'} ${lastPost.opp} ${lastPost.pf}-${lastPost.pa}` : ''].filter(Boolean);
  const status = result.live ? 'in progress' : result.text;
  const kicker = [team?.city, `${year} season`, status].filter(Boolean).join(' · ');
  return (
    <div className="cs-poster">
      <ClubPoster club={team?.name ?? club} word={String(year)} season={year} kicker={kicker} star={star} flanks={flanks} stats={stats} chips={chips} tiles onPlayer={onPlayer} />
    </div>
  );
};

export default ClubSeasonPoster;
