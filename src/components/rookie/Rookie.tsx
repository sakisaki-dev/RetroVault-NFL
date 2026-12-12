import type { Player } from '@/types/player';
import { useIsRookie } from '@/utils/rookies';
import './rookie.css';

type Who = Pick<Player, 'position' | 'name' | 'status' | 'team'> & { isRealLegend?: boolean };

/**
 * The rookie badge (owner: "give the rookies a little rookie badge", then "check the retrobowl rookie icon can we use that
 * actually?"): the game's own rookie mark, redrawn pixel for pixel from the player screen beside "21 ROOKIE" (an 11×11
 * yellow-ringed black square with a white pixel R). Like the Active tag: search rows, pickers and player pages, never on a
 * collectible card's face and never in the games.
 */
const Mark = ({ size }: { size: number }) => (
    <svg className="rk-badge" viewBox="0 0 11 11" width={size} height={size} shapeRendering="crispEdges" role="img" aria-label="Rookie">
      <title>Rookie: his first season</title>
      <rect x="2" y="0" width="7" height="11" fill="#000a00" />
      <rect x="0" y="2" width="11" height="7" fill="#000a00" />
      <rect x="1" y="1" width="9" height="9" fill="#000a00" />
      <rect x="2" y="1" width="7" height="9" fill="#ffff00" />
      <rect x="1" y="2" width="9" height="7" fill="#ffff00" />
      <rect x="2" y="2" width="7" height="7" fill="#001100" />
      <path d="M3 3h5v1H3zM3 4h2v4H3zM6 4h2v1H6zM5 5h2v1H5zM6 6h2v2H6z" fill="#f9fff3" />
    </svg>
);

/** `label`: the mark and the word in one pill-ready span (the Deep Dive header's fact pills) */
export const RookieBadge = ({ player, size = 16, label = false }: { player: Who; size?: number; label?: boolean }) =>
  useIsRookie(player) ? (
    label ? (
      <span className="rk-pill">
        <Mark size={size} />
        Rookie
      </span>
    ) : (
      <Mark size={size} />
    )
  ) : null;

export default RookieBadge;
