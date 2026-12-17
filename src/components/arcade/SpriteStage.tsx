import { displayName } from '@/utils/displayName';
import { useCallback, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Player } from '@/types/player';
import { cn } from '@/lib/utils';
import { useGameSprites, useSpritesLoading, type SpriteAction } from '@/utils/gameSprites';
import PixelLoader from '@/components/ui/PixelLoader';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import GameSprite, { type SpriteSize } from '../GameSprite';
import TeamLogo from '../brand/TeamLogo';
import { bannerTeamOf } from '@/utils/playerExtras';
import { clubVars } from './clubInk';
import { stag, useArrive, useReveal } from '@/components/motion/Reveal';
import { peekProps } from '@/components/peek/peekProps';
import { openPlayerCard } from '@/utils/playerCardLink';
import './arcade.css';

/**
 * SpriteStage: a strip of the game's own stadium (the crowd on top, the turf below, painted to a club's colours with
 * useFieldArt; flat CSS crowd and turf in the public build) with N GameSprite figures standing on it. The section
 * hero for pages that want a stadium and sprites rather than a plain header.
 * Props: club (colours and kit; the stadium), players ({player, action?}[] or Player[]; the middle one is the star),
 * time? 'day' | 'night' (default night), kind? 'figure' | 'bust', size? 's' | 'm' | 'l' (default m), action? (the default
 * pose), maxMobile? (how many stand at 400px, default 3, outermost hidden first), height? (px, default from size),
 * children? (overlay, e.g. a title block), className?. Without private sprites each player shows his club's logo.
 *
 * StadiumHeader: the same stage with a title over the crowd. Props: title, kicker?, right?, plus all SpriteStage props.
 * The text sits on a flat plate for contrast, the sprites stand on the turf below it.
 *
 * CrowdDivider (re-exported from stats/visual): a thin crowd strip between sections.
 */
export interface StagePlayer {
  player: Player;
  action?: SpriteAction;
  club?: string;
}
export interface SpriteStageProps {
  club: string;
  players?: (StagePlayer | Player)[];
  time?: 'day' | 'night';
  kind?: 'figure' | 'bust';
  size?: SpriteSize;
  action?: SpriteAction;
  maxMobile?: number;
  /** A tap on a figure calls this instead of opening his Deep Dive (a sheet that must close first) */
  onPlayer?: (p: Player) => void;
  height?: number;
  children?: ReactNode;
  className?: string;
  /** The first time this stage is shown in a session it plays its arrival (src/hooks/arrive.css): curtain, light sweep, sprites jogging in */
  arrive?: boolean;
}
const isStage = (p: StagePlayer | Player): p is StagePlayer => 'player' in p;
const SIZE_H: Record<SpriteSize, number> = { s: 150, m: 220, l: 290 };

export const SpriteStage = ({ club, players = [], time = 'night', kind = 'figure', size = 'm', action = 'idle', maxMobile = 3, onPlayer, height, children, className, arrive }: SpriteStageProps) => {
  const art = useFieldArt(club, time);
  const sprites = useGameSprites();
  // the painted stadium and the sprite index are fetched: until they land the stage holds its size under a veil and the
  // football, then the veil fades out (no CSS-turf flash, no logos swapping to sprites)
  const spritesLoading = useSpritesLoading();
  const waiting = !!art.pending || (spritesLoading && players.length > 0);
  const waited = useRef(false);
  if (waiting) waited.current = true;
  const list = useMemo(() => players.map((p) => (isStage(p) ? p : { player: p })), [players]);
  const hidden = useMemo(() => {
    const mid = (list.length - 1) / 2;
    const byDist = list.map((_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
    return new Set(byDist.slice(maxMobile));
  }, [list, maxMobile]);
  const h = height ?? (kind === 'bust' ? Math.round(SIZE_H[size] * 0.72) : SIZE_H[size]);
  const style = {
    ...clubVars(club),
    '--ax-stage-h': `${h}px`,
    ...(art.crowd ? { '--ax-crowd': `url(${art.crowd})` } : {}),
    ...(art.turf ? { '--ax-turf': `url(${art.turf})` } : {}),
    ...(art.stands ? { '--ax-stands': `url(${art.stands})` } : {}),
  } as CSSProperties;
  const mid = (list.length - 1) / 2;
  const reveal = useReveal<HTMLDivElement>();
  const arrival = useArrive<HTMLDivElement>(!waiting);
  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      reveal(el);
      if (arrive) arrival(el);
    },
    [reveal, arrival, arrive],
  );
  return (
    <div ref={setRef} className={cn('ax-stage', `ax-stage--${time}`, art.turf && 'ax-stage--art', className)} style={style}>
      <div className="ax-stage__stands" aria-hidden="true" />
      <div className="ax-stage__crowd" aria-hidden="true" />
      <div className="ax-stage__turf" aria-hidden="true" />
      <div className="ax-stage__rail" aria-hidden="true" />
      {(waiting || waited.current) && (
        <div className={cn('ax-stage__veil', !waiting && 'is-out')} aria-hidden={!waiting}>
          {waiting && <PixelLoader size="sm" what="the stadium" variant="block" className="ax-stage__loader" />}
        </div>
      )}
      {list.length > 0 && (
        <div className="ax-stage__line">
          {list.map((p, i) => {
            const c = p.club ?? bannerTeamOf(p.player) ?? club;
            const star = i === Math.round(mid);
            // owner: "there's sprites on the field but they're not clickable": a tap opens his Deep Dive, a hold the quick look
            const tappable = !p.player.isRealLegend && !!p.player.position && !!p.player.name;
            const Tag = tappable ? 'button' : 'span';
            return (
              <Tag
                key={`${p.player.name}-${i}`}
                {...(tappable
                  ? {
                      type: 'button' as const,
                      ...peekProps(p.player),
                      'aria-label': `Open ${p.player.name}'s card`,
                      onClick: () => {
                        if (onPlayer) return onPlayer(p.player);
                        openPlayerCard(`${p.player.position}:${displayName(p.player.name)}`);
                      },
                    }
                  : { 'aria-hidden': true })}
                className={cn('ax-stage__fig', tappable && 'ax-stage__fig--btn', star ? 'mo-pop' : i < mid ? 'mo-run-l' : 'mo-run-r', hidden.has(i) && 'ax-stage__fig--extra')}
                style={{ zIndex: star ? 2 : 1, ...stag(star ? 3 : Math.abs(i - mid) + 1, 90) }}
              >
                {waiting ? null : sprites && !p.player.isRealLegend ? (
                  <GameSprite player={p.player} team={c} kind={kind} size={size} action={p.action ?? (star && action === 'idle' && list.length > 1 ? 'idle' : action)} />
                ) : (
                  <TeamLogo team={c} size={size === 's' ? 44 : size === 'm' ? 72 : 96} decorative />
                )}
              </Tag>
            );
          })}
        </div>
      )}
      {children && <div className="ax-stage__over">{children}</div>}
    </div>
  );
};

export const StadiumHeader = ({ title, kicker, right, children, ...stage }: { title: ReactNode; kicker?: ReactNode; right?: ReactNode } & SpriteStageProps) => (
  <SpriteStage {...stage}>
    <div className="ax-stadium__plate">
      <div className="ax-stadium__text">
        {kicker && <span className="ax-kicker">{kicker}</span>}
        <h2 className="ax-stadium__title">{title}</h2>
      </div>
      {right && <div className="ax-stadium__right">{right}</div>}
    </div>
    {children}
  </SpriteStage>
);

export { default as CrowdDivider } from '../stats/visual/CrowdDivider';
export default SpriteStage;
