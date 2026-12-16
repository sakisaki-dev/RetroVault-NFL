import { IS_NFL } from '@/config/edition';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import SpritePlaceholder, { useNearViewport } from '@/components/SpritePlaceholder';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { bannerTeamOf } from '@/utils/playerExtras';
import { findNFLTeam } from '@/utils/nflTeams';
import { bodyFor, rolePose } from '@/config/bodyTypes';
import { HELMETED_SILHOUETTES, helmetSrcFor, freeAgentClub, realNumberOf, REGULAR_POSE, SPRITE_BASELINE, SPRITE_BUST, faceFor, nflSpriteFor, spritePending, useGameSprites, useSpritesLoading, type BodyPose, type FaceSubject, type SpriteAction } from '@/utils/gameSprites';
import { displayName } from '@/utils/displayName';
import { resolveSpriteKey } from '@/utils/spriteKey';

/**
 * Retro Bowl's own sprite for a player (the owner's private sprites, src/utils/gameSprites.ts). Renders nothing when
 * this machine has none (the public site), so callers can drop it in anywhere; useGameSprites() lets them choose a
 * fallback. Pixel-crisp (integer scales, image-rendering: pixelated), reduced-motion safe.
 *
 * Source, in order: the kit the owner's NFL save drew for his club; the save's neutral kit painted into the club's
 * colours (gameKitPaint.ts); for a league player the save doesn't have, one of the game's own look templates (a
 * stand-in, painted the same way), so every player is drawn in one style; the regular game's sprite recoloured to the
 * club's kit only when the save's sprites are absent; nothing.
 *
 * ONE STYLE, ONE SIZE SYSTEM. Two looks, three sizes (`size`: s = 1x, m = 2x, l = 3x):
 *   figure  the whole player in a 64 x 64 box (s 64 px, m 128, l 192), feet on the box's baseline (row 59). The NFL
 *           sprite fills it; the regular fallback is his full-body on-field sprite at three times the unit (it is
 *           16 px tall to the NFL's 51), never a portrait, so both styles stand the same height side by side.
 *   bust    head and shoulders in a 32 x 36 box (s 32 x 36, m 64 x 72, l 96 x 108): the NFL sprite cropped at the same
 *           rows for everyone, or the regular portrait. Only where every player in the view is a bust.
 *   Sizes in use: s for list rows, search, slabs, the formation and team photos; m for banners, Hall of Fame busts,
 *   game cards and the Deep Dive on a phone; l for the Deep Dive hero and the player card stage.
 *
 * `action` picks a pose with meaning (gameSprites.ts SpriteAction); the regular game's celebrate, run and stiff arm
 * animate, nothing cycles at random, and reduced motion shows the first frame.
 */
export type SpriteSize = 's' | 'm' | 'l';
export const SPRITE_UNIT: Record<SpriteSize, number> = { s: 1, m: 2, l: 3 };

export interface GameSpriteProps {
  player: FaceSubject & { team?: string; bannerTeam?: string };
  /** Club whose kit he wears (default: his banner club); his current club is used only when that is unknown */
  team?: string;
  kind?: 'figure' | 'bust' | 'helmet' | 'face' | 'body';
  size?: SpriteSize;
  action?: SpriteAction;
  /**
   * NFL edition: the season shown (a career timeline point, a season scene, a game log row). A club with a famous era kit
   * (src/config/eraKits.ts: 2001 Patriots, 1990s Lions ...) draws it for a season in its span when the player has era
   * files for that club (index `eras`); with no season he wears the kit of the middle season of his time with the club.
   */
  season?: number;
  /** A real NFL legend: his save sprite, for the arcade games only (never league pages or the Collection) */
  legend?: boolean;
  /** A small tag when the kit isn't his club's (an unpainted neutral kit, another club's kit) */
  showKit?: boolean;
  /**
   * Press and hold the sprite for his quick look (components/peek): it carries his data-player-key and
   * data-peek-through, so the quick look finds him under the finger while taps still fall through to whatever is under
   * the sprite (a story's cover, a card). Only where the sprite stands for one league player outside the games.
   */
  peek?: boolean;
  /** Name toast on hover / focus (components/hovername). Default: on for m and l sprites; pass true for a small one standing in a scene, false to opt out. */
  hoverName?: boolean;
  /** On screen for sure (the screensaver's full-screen scenes): load now, no viewport wait or lazy image */
  eager?: boolean;
  /**
   * Face the other way (a home side in a head-to-head, the right of a VS). Never mirror a sprite with CSS: the number on
   * his chest would read backwards. The NFL sprite is flipped in the pixels with the number put back the right way round
   * (gameKitPaint.ts mirrorKeepNumber); the regular recolour has no number and just flips.
   */
  flip?: boolean;
  /**
   * NFL edition: a player with no sprite of his own (the silhouette) wears his club's helmet, front view, in place of the
   * blacked-out head (silhouetteHelmet.ts); players with their own sprite are untouched. Default: the site-wide switch
   * (gameSprites.ts HELMETED_SILHOUETTES).
   */
  helmeted?: boolean;
  className?: string;
  style?: CSSProperties;
  // ---- v1 props, still read (other pages use them): kind 'face' = bust, 'body' = figure; pose → action; scale /
  // nflScale → size; animate and fps are ignored (poses carry meaning now) ----
  /** @deprecated use action */
  pose?: BodyPose;
  /** @deprecated use size */
  scale?: number;
  /** @deprecated use size */
  nflScale?: number;
  /** @deprecated */
  animate?: boolean;
  /** @deprecated */
  fps?: number;
  /** @deprecated */
  withBody?: boolean;
}

const LEGACY_ACTION: Partial<Record<BodyPose, SpriteAction>> = { celebrate: 'celebrate', run: 'run', jump: 'run', dive: 'run', stiffarm: 'stiffarm' };
const sizeOf = (n: number | undefined): SpriteSize | undefined => (n === undefined ? undefined : n <= 1 ? 's' : n === 2 ? 'm' : 'l');

/** The NFL sprite's head and shoulders: 32 x 36 from row 6, centred on his centre line (the body spans y 8-58). */
const BUST = SPRITE_BUST;
/**
 * Every figure is centred on its own centre line (the middle of his legs: index anchors for the NFL sprites, measured
 * per frame for the regular ones), not on its canvas, and stands with the bottom of his feet on row BASELINE of the
 * 64-unit box, so every sprite sits centred in its slot at every size.
 */
const BASELINE = SPRITE_BASELINE;

const useTicker = (on: boolean, fps: number) => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on || reducedMotion()) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000 / fps);
    return () => window.clearInterval(id);
  }, [on, fps]);
  return tick;
};

/**
 * The NFL sprite as drawn: painted into his club's kit when it is the neutral one, and reshaped to his body roll
 * (config/bodyTypes.ts) pixel for pixel (gameKitPaint.ts processSprite, cached per file x club x body). Null until
 * ready; the plain file when there is nothing to do.
 */
/**
 * Kits already painted on this page, by job: a sprite seen before (going back to a tab, a list scrolled back) shows on
 * its first render. Asking the painter again resolved one sprite at a time, each its own React commit with its own
 * style and layout pass, and a tab came back in pieces (owner's phone recording, 2026-12-16: Season redrew ~80 sprites
 * this way on every visit). Data URLs, so nothing here can go stale; capped like the painter's own cache.
 */
const painted = new Map<string, string>();
const PAINTED_MAX = 800;
/** Images already shown once on this page: drawn at once next time (decoded and in memory), no placeholder, no fade,
 *  and no second render waiting for their load */
const shownOnce = new Set<string>();
const markShown = (src: string) => {
  if (shownOnce.size >= PAINTED_MAX) shownOnce.delete(shownOnce.values().next().value!);
  shownOnce.add(src);
};
const rememberPainted = (key: string, url: string) => {
  if (painted.has(key)) return;
  if (painted.size >= PAINTED_MAX) painted.delete(painted.keys().next().value!);
  painted.set(key, url);
};

const useProcessed = (src: string | undefined, paint: string | undefined, rows: number, cols: number, cx: number, foot: number, number?: number, numberClub?: string, silhouette?: string, flip?: boolean, kit?: string, near = true, helmet?: string): string | null => {
  const [out, setOut] = useState<{ key: string; url: string } | null>(null);
  // a failed load (a dropped request, a network blip, a decode error) tries again, a little later each time
  const [attempt, setAttempt] = useState(0);
  const plain = !!src && !paint && !rows && !cols && !silhouette && !flip && !helmet && !(number !== undefined && numberClub);
  const key = src && !plain ? `${src}|${paint ?? ''}|${rows},${cols}|${cx},${foot}|${number ?? ''}|${numberClub ?? ''}|${silhouette ?? ''}|${flip ? `f${kit ?? ''}` : ''}|${helmet ?? ''}` : '';
  const known = key ? painted.get(key) : undefined;
  useEffect(() => {
    // not near the screen yet (a long list, a collapsed panel): its files are not asked for until it is
    // already painted once: shown straight from the page's memory, nothing to ask for
    if (!key || !near || known) return;
    let live = true;
    let release: (() => void) | undefined;
    let retry = 0;
    import('@/utils/gameKitPaint')
      .then((m) => {
        if (!live) return undefined;
        const h = m.processSpriteHeld(src!, { paint, rows, cols, cx, foot, number, numberClub, silhouette, flip, kit, helmet });
        release = h.release;
        return h.promise;
      })
      .then((url) => {
        if (!url) return;
        rememberPainted(key, url);
        if (live) setOut({ key, url });
      })
      .catch(() => {
        if (live && attempt < 6) retry = window.setTimeout(() => live && setAttempt((a) => a + 1), 800 * (attempt + 1));
      });
    return () => {
      live = false;
      window.clearTimeout(retry);
      release?.();
    };
  }, [key, near, known, src, paint, rows, cols, cx, foot, attempt, number, numberClub, silhouette, flip, kit, helmet]);
  if (plain) return src;
  if (known) return known;
  return out && out.key === key ? out.url : null;
};

/*
 * Sprite images are lazy: a page like Stats holds hundreds, and loading them all at mount queued the phone's network
 * (and the next tab's code) behind them.
 */
const px = (extra?: CSSProperties): CSSProperties => ({ imageRendering: 'pixelated', ...extra });

const GameSprite = (props: GameSpriteProps) => {
  const { player, team, season, legend = false, showKit = false, peek = false, flip = false, helmeted = HELMETED_SILHOUETTES, className, style } = props;
  const kind = props.kind === 'face' ? 'bust' : props.kind === 'body' || !props.kind ? 'figure' : props.kind;
  const size: SpriteSize = props.size ?? (kind === 'bust' ? sizeOf(props.scale) : sizeOf(props.nflScale ?? props.scale)) ?? 'm';
  const action: SpriteAction = props.action ?? (props.pose ? LEGACY_ACTION[props.pose] ?? 'idle' : 'idle');
  const sprites = useGameSprites();
  const faClub = !legend ? freeAgentClub(`${player.position ?? ''}:${player.name}`) ?? freeAgentClub(`${player.position ?? ''}:${displayName(player.name)}`) : undefined;
  const club = faClub ?? team ?? bannerTeamOf(player);
  const { name, position, spriteSkin, gameFace } = player;
  const current = player.team;
  const u = SPRITE_UNIT[size];

  const nfl = useMemo(
    () => {
      if (kind === 'helmet') return null;
      const locked = (sprites?.looks ?? sprites?.regular?.skins)?.[name]?.skin;
      const tone = typeof locked === 'string' ? locked : spriteSkin;
      // playstyle: a figure standing idle holds his role's pose (bodyTypes.ts rolePose); busts stand
      const role = kind === 'figure' ? rolePose(position) : 1;
      return nflSpriteFor(sprites?.nfl ?? null, `${position ?? ''}:${name}`, club, current, kind === 'bust' ? 'idle' : action, legend, tone, role, season, helmeted);
    },
    [sprites, kind, position, name, club, current, action, legend, spriteSkin, season, helmeted],
  );
  // his body (bodyTypes.ts): the stable roll for his position, or his locked look (sprites.json)
  const body = useMemo(
    () => bodyFor(`${position ?? ''}:${name}`, (sprites?.looks ?? sprites?.regular?.skins)?.[name]),
    [sprites, position, name],
  );
  // helmeted silhouette: the game's own helmet (the regular sheet, recoloured to his club) replaces his head; no sheet here,
  // no helmet (he stays the plain silhouette)
  // the kit drawn: an era kit wears its own helmet (uniforms.ts), else the club's home one
  const helmetSrc = useMemo(() => helmetSrcFor(sprites?.regular, nfl?.helmet), [sprites, nfl]);
  const [boxRef, nearSeen] = useNearViewport();
  const near = !!props.eager || nearSeen;
  const shaped = useProcessed(nfl?.src, nfl?.paint, nfl ? body.rows : 0, nfl ? body.cols : 0, nfl?.cx ?? 31.5, nfl?.foot ?? 58, nfl?.numberClub ? realNumberOf(sprites?.nfl ? resolveSpriteKey(sprites.nfl.players, `${position ?? ''}:${name}`) : `${position ?? ''}:${name}`) : undefined, nfl?.numberClub, nfl?.silhouette, flip, nfl?.kit, near, helmetSrc);
  // the indexes (or his shard) are still loading: his box stands with its placeholder rather than collapsing, or showing a stand-in he doesn't wear
  const indexLoading = useSpritesLoading();
  const shardWaiting = useMemo(() => {
    if (kind === 'helmet' || legend || !sprites?.nfl) return false;
    const key = `${position ?? ''}:${name}`;
    return spritePending(sprites.nfl, IS_NFL ? resolveSpriteKey(sprites.nfl.players, key) : key);
  }, [sprites, kind, legend, position, name]);
  const [loadedSrc, setLoadedSrc] = useState('');
  const onImg = (src: string) => (el: HTMLImageElement | null) => {
    if (!el) return;
    if (shownOnce.has(src)) {
      el.style.transition = 'none';
      return;
    }
    // UX audit 3.12: an image already decoded (cached) shows at once, with no opacity transition; one still on its way
    // gets the single 150 ms fade
    const decoded = el.complete && el.naturalWidth > 0;
    if (decoded && loadedSrc !== src) {
      el.style.transition = 'none';
      markShown(src);
      setLoadedSrc(src);
    } else if (!decoded) el.style.transition = '';
  };

  const regular = useMemo(() => {
    const r = sprites?.regular;
    if (!r || nfl || legend || shardWaiting) return [];
    const face = faceFor({ name, position, spriteSkin, gameFace }, r.skins);
    if (kind === 'helmet') return [r.art.helmetImage(r, club)];
    if (kind === 'bust') return [r.art.facePortrait(r, face, club)];
    const frames = r.art.bodyFrames(r, face, club, REGULAR_POSE[action]);
    return action === 'idle' ? frames.slice(0, 1) : frames;
  }, [sprites, nfl, legend, shardWaiting, kind, club, action, name, position, spriteSkin, gameFace]);

  // off screen (a long list, a scrolled-away scene) the frames stop: no re-render per tick for figures nobody sees
  const tick = useTicker(regular.length > 1 && near, action === 'run' ? 10 : 6);
  const peekKey = peek && !legend && position && name ? `${position}:${name}` : undefined;
  const cls = cn('game-sprite pointer-events-none relative inline-block shrink-0 select-none', className);
  const hoverOn = (props.hoverName ?? size !== 's') && kind !== 'helmet' && !!name;
  const hoverAttrs = hoverOn ? { 'data-hover-name': displayName(name), 'data-hover-pos': position ?? '', 'data-hover-club': club ?? '' } : {};
  const peekAttrs = { ...(peekKey ? { 'data-player-key': peekKey, 'data-peek-through': '' } : {}), ...hoverAttrs };

  const kitTag = (() => {
    if (!showKit || !nfl) return null;
    if (IS_NFL && (faClub || !player.team || player.team === 'FA')) return 'FA'; // free agent: drawn in his last club's kit
    if (nfl.kit === 'neutral') return 'Away';
    const want = findNFLTeam(club || current)?.id;
    const drawn = findNFLTeam(nfl.kit);
    return want && drawn && drawn.id !== want ? `${drawn.abbreviation} kit` : null;
  })();
  const tag = kitTag ? (
    <span className="absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-sm bg-black/80 px-1 font-pixel text-[7px] uppercase leading-[11px] text-white">{kitTag}</span>
  ) : null;

  if (nfl) {
    const src = shaped;
    const cxs = flip ? 63 - nfl.cx : nfl.cx; // a mirrored figure's centre line
    if (kind === 'bust') {
      return (
        <span ref={boxRef} aria-hidden="true" {...peekAttrs} className={cn(cls, 'overflow-hidden')} style={{ width: BUST.w * u, height: BUST.h * u, ...style }}>
          {!(src && (loadedSrc === src || shownOnce.has(src))) && <SpritePlaceholder bust still={!near} />}
          {src && (
            <img
              ref={onImg(src)}
              onLoad={() => {
                markShown(src);
                setLoadedSrc(src);
              }}
              src={src}
              alt=""
              loading={props.eager ? 'eager' : 'lazy'}
              decoding="async"
              draggable={false}
              className="absolute max-w-none transition-opacity duration-150 ease-out"
              // a taller body lifts the head by its extra rows: the crop follows the head. The fade is only for the first time
              // this image is shown (shownOnce), so a remount (a list scrolling back) never replays it
              style={{ ...px({ width: 64 * u, height: 64 * u, left: -Math.round((cxs - BUST.w / 2) * u), top: -(BUST.y - body.rows) * u, opacity: loadedSrc === src || shownOnce.has(src) ? 1 : 0 }), animation: 'none' }}
            />
          )}
        </span>
      );
    }
    return (
      <span ref={boxRef} aria-hidden="true" data-unit={u} {...peekAttrs} className={cls} style={{ width: 64 * u, height: 64 * u, ...style }}>
        {!(src && (loadedSrc === src || shownOnce.has(src))) && <SpritePlaceholder still={!near} />}
        {src && (
          <img
            ref={onImg(src)}
            onLoad={() => {
                markShown(src);
                setLoadedSrc(src);
              }}
            src={src}
            alt=""
            loading={props.eager ? 'eager' : 'lazy'}
            decoding="async"
            draggable={false}
            className="absolute max-w-none transition-opacity duration-150 ease-out"
            // centred on his legs and stood on the baseline, not on the canvas
            // UX audit 3.12: the opacity transition above is the one fade; the .game-sprite > img keyframe would be a second
            style={{ ...px({ width: 64 * u, height: 64 * u, left: Math.round((32 - cxs) * u), top: (BASELINE - 1 - nfl.foot) * u, opacity: loadedSrc === src || shownOnce.has(src) ? 1 : 0 }), animation: 'none' }}
          />
        )}
        {tag}
      </span>
    );
  }

  if (!regular.length) {
    // no sprite yet, and one may still come: hold his box (kind helmet / legends draw nothing)
    if (!(indexLoading || shardWaiting) || kind === 'helmet' || legend) return null;
    return kind === 'bust' ? (
      <span ref={boxRef} aria-hidden="true" {...peekAttrs} className={cn(cls, 'overflow-hidden')} style={{ width: BUST.w * u, height: BUST.h * u, ...style }}>
        <SpritePlaceholder bust still={!near} />
      </span>
    ) : (
      <span ref={boxRef} aria-hidden="true" data-unit={u} {...peekAttrs} className={cls} style={{ width: 64 * u, height: 64 * u, ...style }}>
        <SpritePlaceholder still={!near} />
      </span>
    );
  }
  const img = regular[tick % regular.length];
  if (kind === 'figure') {
    const s = 3 * u;
    return (
      <span aria-hidden="true" data-unit={u} {...peekAttrs} className={cls} style={{ width: 64 * u, height: 64 * u, ...style }}>
        <img
          src={img.src}
          alt=""
          draggable={false}
          className="absolute max-w-none"
          style={px({ width: img.w * s, height: img.h * s, left: Math.round(32 * u - (flip ? img.w - (img.cx ?? img.w / 2) : img.cx ?? img.w / 2) * s), top: BASELINE * u - ((img.foot ?? img.h - 1) + 1) * s, ...(flip ? { transform: 'scaleX(-1)' } : null) })}
        />
      </span>
    );
  }
  return (
    <span aria-hidden="true" {...peekAttrs} className={cls} style={{ width: img.w * u, height: img.h * u, ...style }}>
      <img src={img.src} alt="" draggable={false} className="absolute left-0 top-0 max-w-none" style={px({ width: img.w * u, height: img.h * u, ...(flip ? { transform: 'scaleX(-1)' } : null) })} />
    </span>
  );
};

export default GameSprite;
