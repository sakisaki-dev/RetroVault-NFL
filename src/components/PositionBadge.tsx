import { cn } from '@/lib/utils';
import type { Position } from '@/types/player';
import { POSITION_NAMES } from '@/utils/playerMeta';
import { posLabel } from '@/utils/playerExtras';

const POSITION_CLASSES: Record<Position, string> = {
  QB: 'position-qb',
  RB: 'position-rb',
  WR: 'position-wr',
  TE: 'position-te',
  OL: 'position-ol',
  LB: 'position-lb',
  DB: 'position-db',
  DL: 'position-dl',
  K: 'position-k',
};

interface PositionBadgeProps {
  position: Position;
  /** his name: a two-way player reads "WR/CB" */
  name?: string;
  className?: string;
}

/** Position chip; the abbreviation expands to the full name on hover and for assistive tech. */
const PositionBadge = ({ position, name, className }: PositionBadgeProps) => (
  <abbr
    title={POSITION_NAMES[position] ?? position}
    className={cn('position-badge no-underline', POSITION_CLASSES[position], className)}
  >
    {posLabel(position, name)}
  </abbr>
);

export default PositionBadge;
