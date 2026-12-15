import GameSprite, { type GameSpriteProps, type SpriteSize } from './GameSprite';
import { HELMETED_SILHOUETTES, drawnAsSilhouette, useGameSprites } from '@/utils/gameSprites';
import { cn } from '@/lib/utils';

/**
 * A player's bust, or his club's front-on helmet when the NFL edition would draw him as the black silhouette (at list
 * and card sizes the blacked-out head reads as a blob). The helmet takes its own whole-pixel size; until the helmet art
 * has loaded he keeps the bust. Never a made-up face. First used by Four Downs' cards; shared with Gridiron Links.
 */
const HelmetOrBust = ({
  player,
  size = 'm',
  helmet = 's',
  className,
  helmetClassName,
  ...rest
}: Omit<GameSpriteProps, 'kind' | 'size'> & { size?: SpriteSize; helmet?: SpriteSize; helmetClassName?: string }) => {
  const sprites = useGameSprites();
  // with helmeted silhouettes on, the bust itself wears the helmet, so the stand-alone helmet is only the fallback
  if (!HELMETED_SILHOUETTES && sprites?.regular && drawnAsSilhouette(sprites.nfl, `${player.position ?? ''}:${player.name}`))
    return <GameSprite {...rest} player={player} kind="helmet" size={helmet} hoverName={false} className={cn('is-helmet', className, helmetClassName)} />;
  return <GameSprite {...rest} player={player} kind="bust" size={size} className={className} />;
};

export default HelmetOrBust;
