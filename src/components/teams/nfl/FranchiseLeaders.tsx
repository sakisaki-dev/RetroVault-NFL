import { useMemo, useState } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { STATS, useFranchiseBoards } from './useFranchiseBoards';
import TeamLogo from '@/components/brand/TeamLogo';
import { SectionHeader } from '@/components/arcade';
import { ClubPicker } from '@/components/controls';
import FootballLoader from '@/components/motion/FootballLoader';
import { Reveal, stag } from '@/components/motion/Reveal';
import { PlayerHit, StarSprite } from '@/components/season/NflSeasonExtras';
import { useGameSprites } from '@/utils/gameSprites';
import { getReadableTextOn } from '@/utils/teamColors';
import { displayName } from '@/utils/displayName';
import type { TeamSummary } from '../teamStats';
import './franchiseLeaders.css';

/**
 * Franchise leaders: pick a club, see who leads it in passing, rushing and receiving yards, sacks and interceptions.
 * A player's total is what he put up with that club (useFranchiseBoards).
 */
const FranchiseLeaders = ({ teams, league }: { teams: TeamSummary[]; league: Player[] }) => {
  const sprites = useGameSprites();
  const clubs = useMemo(() => teams.filter((t) => t.team).sort((a, b) => a.team!.name.localeCompare(b.team!.name)), [teams]);
  const [picked, setPicked] = useState<string | null>(null);
  const { board, to } = useFranchiseBoards(league);
  const club = clubs.find((c) => c.team!.name === picked)?.team ?? clubs[0]?.team;
  if (club && !board) return <FootballLoader ready={false} minHeight={360} what="franchise leaders" label="Leaders" />;
  if (!club || !board) return null;
  const mine = board.get(club.name);
  const cards = STATS.map((s) => ({ s, rows: mine?.get(s.key) ?? [] })).filter((c) => c.rows.length > 0);
  const secondary = club.secondaryColor !== club.primaryColor ? club.secondaryColor : '226 33% 18%';
  return (
    <section aria-labelledby="fl-heading" className="fl space-y-3" style={{ ['--p' as string]: `hsl(${club.primaryColor})`, ['--s' as string]: `hsl(${secondary})` }}>
      <SectionHeader kicker={`${club.city} ${club.name}`} title={<span id="fl-heading">Franchise leaders</span>} club={club.name} />
      <ClubPicker label="Club" allLabel={null} value={club.abbreviation} onChange={(a) => { const c = clubs.find((x) => x.team!.abbreviation === a); if (c) setPicked(c.team!.name); }} />
      {cards.length === 0 ? (
        <p className="sx-note">No career totals on record for this club yet.</p>
      ) : (
        <Reveal as="ul" className="fl-grid">
          {cards.map(({ s, rows }, i) => {
            const [first, ...rest] = rows;
            return (
              <li key={s.key} className="fl-card mo-rise" style={{ ...stag(i, 50), color: getReadableTextOn(club.primaryColor), background: `linear-gradient(155deg, hsl(${club.primaryColor}) 0%, hsl(${club.primaryColor}) 55%, hsl(${secondary}) 150%)` }}>
                <span aria-hidden className="fl-bg">
                  <TeamLogo team={club} size={150} decorative />
                </span>
                <p className="fl-kick">{s.label}</p>
                <PlayerHit name={first.player.name} pos={first.player.position} className="fl-top" label={`Open ${displayName(first.player.name)}'s Deep Dive`}>
                  <span className="fl-fig" aria-hidden>
                    {sprites ? <StarSprite name={first.player.name} pos={first.player.position} team={club.name} size="s" /> : <TeamLogo team={club} size={44} decorative />}
                  </span>
                  <span className="fl-who">
                    <b>{displayName(first.player.name)}</b>
                    <span className="fl-val">
                      {first.value.toLocaleString()} <small>{s.unit}</small>
                    </span>
                  </span>
                </PlayerHit>
                {rest.length > 0 && (
                  <ol className="fl-rest">
                    {rest.map((r, k) => (
                      <li key={r.player.name + r.player.position}>
                        <span>{k + 2}</span>
                        <PlayerHit name={r.player.name} pos={r.player.position} className="fl-name">
                          {displayName(r.player.name)}
                        </PlayerHit>
                        <em>{r.value.toLocaleString()}</em>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </Reveal>
      )}
      <p className="sx-note">
        Totals with this club{to ? `, through ${to}` : ''}
        <InfoTip>Pre-1999 years come from Wikipedia's season rows; from 1999 on, from the game stats. A 1999-on season split between two clubs is left out.</InfoTip>
      </p>
    </section>
  );
};

export default FranchiseLeaders;
