import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { openPlayerCard } from '@/utils/playerCardLink';
import { cn } from '@/lib/utils';
import { isLegend, playerKey, type GamePlayer } from './gameUtils';
import { displayName } from '@/utils/displayName';

/*
 * End screens open the player's card like the rest of the site (tap = card, hold = quick look through data-player-key).
 * Real NFL legends have no card, so they stay plain.
 */

type P = Pick<GamePlayer, 'name' | 'position'> & { isRealLegend?: boolean };
const hasCard = (p: P) => !isLegend(p as GamePlayer);

/** Props that make a whole banner/slab a button to the player's card; nothing when `on` is false or he has no card. */
export const cardLinkProps = (p: P, on = true) => {
  if (!on || !hasCard(p)) return {};
  const key = playerKey(p);
  return {
    role: 'button' as const,
    tabIndex: 0,
    'data-player-key': key,
    'aria-label': `${displayName(p.name)}: open his card`,
    onClick: () => openPlayerCard(key),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openPlayerCard(key);
      }
    },
  };
};

/** A name inside a sentence or list as a club-colour strip button (never an underline). */
export const CardName = ({ player, children, style, className }: { player: P; children?: ReactNode; style?: CSSProperties; className?: string }) => {
  if (!hasCard(player)) return <b style={style} className={className}>{children ?? displayName(player.name)}</b>;
  const key = playerKey(player);
  return (
    <button type="button" className={cn('cardname', className)} style={style} data-player-key={key} onClick={() => openPlayerCard(key)} aria-label={`${displayName(player.name)}: open his card`}>
      {children ?? displayName(player.name)}
    </button>
  );
};
