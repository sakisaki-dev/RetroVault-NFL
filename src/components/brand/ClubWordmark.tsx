import { useState, type ReactNode } from 'react';
import { findNFLTeam } from '@/utils/nflTeams';

/** Clubs whose logo already is their wordmark: the header shows the wordmark alone, not the same mark twice */
const LOGO_IS_WORDMARK = new Set(['NYJ']);
export const logoIsWordmark = (team: string) => LOGO_IS_WORDMARK.has(findNFLTeam(team)?.abbreviation ?? '');

/**
 * A club's official wordmark (public/data/nfl/wordmarks, scripts/nfl/fetch_wordmarks.py) in place of its name, drawn as a
 * white silhouette by its stylesheet (owner picked B: "logo, white wordmark under", for the game header and scoreboard).
 * Until it loads, or for a club without one, the name in type (`fallback`) stands in.
 */
const ClubWordmark = ({ team, className, fallback }: { team: string; className?: string; fallback: ReactNode }) => {
  const t = findNFLTeam(team);
  const [bad, setBad] = useState(false);
  if (!t || bad) return <>{fallback}</>;
  return (
    <img
      src={`${import.meta.env.BASE_URL}data/nfl/wordmarks/${t.abbreviation}.png`}
      alt={t.name}
      className={className}
      decoding="async"
      draggable={false}
      onError={() => setBad(true)}
    />
  );
};

export default ClubWordmark;
