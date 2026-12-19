import { useEffect, useId, useRef, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Pin } from 'lucide-react';
import { isLite } from '@/hooks/usePerfMode';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/brand/TeamLogo';
import { positionName } from '@/utils/playerMeta';
import { findNFLTeam } from '@/utils/nflTeams';
import type { GamePlayer } from '@/config/ovr';
import { finishLabel, prizmInfo, prizmSerial, tierLabel, variantLabel, variantShort, type Finish, type PrizmCopy, type Tier, type Variant } from '@/utils/collection';
import type { AutographChoice } from './autograph/sample';
import VariantArt from './art/VariantArt';
import type { FaceStat } from './cardStats';
import { FINISH_ICON, TIER_ICON } from './rarityIcons';
import { cardFaceVars } from './cardFace';
import { loadMarket } from '@/utils/useMarket';
import './collection.css';
import { displayName, surnameOf } from '@/utils/displayName';
import { CAREER_LABEL } from '@/config/ovr';
import { reducedMotion } from '@/utils/motion';
import { posLabel } from '@/utils/playerExtras';

const motionOk = () => {
  try {
    return !isLite() && !reducedMotion();
  } catch {
    return false;
  }
};

/**
 * One IntersectionObserver for every idle card: data-vis="on" while the card is on screen (CSS runs the idle loops only
 * then), so off-screen Holo / Legendary cards cost nothing.
 */
let idleIO: IntersectionObserver | null = null;
const observeIdle = (el: HTMLElement) => {
  if (typeof IntersectionObserver === 'undefined') return undefined;
  idleIO ??= new IntersectionObserver(
    (entries) =>
      entries.forEach((e) => {
        const t = e.target as HTMLElement;
        if (e.isIntersecting) t.dataset.vis = 'on';
        else delete t.dataset.vis;
      }),
    { rootMargin: '80px' },
  );
  idleIO.observe(el);
  return () => {
    idleIO?.unobserve(el);
    delete el.dataset.vis;
  };
};
/** Stable 0–8 s offset per player for the idle loops. */
const idleOffset = (name: string) => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(h) % 8000;
};

/** Surname for the name bar ("Odell Beckham Jr." → "Beckham"). */

/**
 * League players have no photos: a game-worn jersey in team colours (shoulder stripes, collar, sleeve numbers and the
 * big chest number), shaded so it reads as fabric. Locked cards show the same jersey as a dark silhouette.
 */
export const PlayerJersey = ({ number, id }: { number?: number | null; id: string }) => (
  <svg className="fut__sil fut__jersey" viewBox="0 0 120 110" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={`${id}-fab`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
        <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.35" />
      </linearGradient>
      <clipPath id={`${id}-clip`}>
        <path d="M38 8 C44 14 52 17 60 17 C68 17 76 14 82 8 L104 18 L118 46 L100 56 L96 48 L96 108 L24 108 L24 48 L20 56 L2 46 L16 18 Z" />
      </clipPath>
    </defs>
    <g clipPath={`url(#${id}-clip)`}>
      <rect className="fut__jersey-body" x="0" y="0" width="120" height="110" />
      {/* Shoulder / sleeve stripes */}
      <path className="fut__jersey-trim" d="M2 40 L22 30 L24 36 L4 46 Z M118 40 L98 30 L96 36 L116 46 Z" />
      <path className="fut__jersey-trim" d="M8 34 L20 28 L21 31 L9 37 Z M112 34 L100 28 L99 31 L111 37 Z" />
      {/* Side panels */}
      <path className="fut__jersey-panel" d="M24 60 L32 60 L32 108 L24 108 Z M88 60 L96 60 L96 108 L88 108 Z" />
      <rect x="0" y="0" width="120" height="110" fill={`url(#${id}-fab)`} />
    </g>
    {/* Collar */}
    <path className="fut__jersey-collar" d="M38 8 C44 14 52 17 60 17 C68 17 76 14 82 8 L78 6 C72 11 66 13 60 13 C54 13 48 11 42 6 Z" />
    <path className="fut__jersey-seam" d="M38 8 L16 18 L2 46 L20 56 L24 48 L24 108 L96 108 L96 48 L100 56 L118 46 L104 18 L82 8" fill="none" />
    {number != null && (
      <>
        <text x="60" y="80" textAnchor="middle" className="fut__jersey-num">
          {number}
        </text>
        <text x="11" y="47" textAnchor="middle" className="fut__jersey-sleeve" transform="rotate(-24 11 47)">
          {number}
        </text>
        <text x="109" y="47" textAnchor="middle" className="fut__jersey-sleeve" transform="rotate(24 109 47)">
          {number}
        </text>
      </>
    )}
  </svg>
);

const SPARKS = [
  [12, 18],
  [84, 12],
  [90, 46],
  [8, 58],
  [70, 30],
  [30, 8],
  [50, 88],
  [22, 82],
] as const;

export interface CollectibleCardProps {
  player: GamePlayer;
  /** Player tier (Common to Legendary): sets the frame colour (copper, steel blue, amethyst, black-ember) */
  tier: Tier;
  /** Finish (Base, Silver, Gold, Holo): the treatment on top; ignored while locked */
  finish: Finish;
  /** Art variant (Prizm number … Autograph); omitted = the plain baseline jersey */
  variant?: Variant;
  /** Autograph variant: the autograph it shows (a pull), or 'sample' (galleries); omitted = his best owned one, else a sample */
  autograph?: AutographChoice;
  /** Kit the art wears (a stored kit id: 'home', an alternate's or era kit's id); omitted = the old fixed roll (uniformFor) */
  kit?: string;
  /** Prizm number: the colour parallel it shows (colour + serial); omitted = plain Prizm */
  prizm?: PrizmCopy;
  owned: boolean;
  ovr?: number | null;
  number?: number | null;
  /** Six face stats (cardStats.faceStatsFor) */
  stats?: FaceStat[];
  /** Set number, e.g. 12 of 185 */
  setNo?: number;
  setTotal?: number;
  /** Shown to screen readers on locked cards */
  hint?: string;
  /** Makes the card a button (Enter / click opens it); gets the card's on-screen box for the fly-in to the large view */
  onOpen?: (from?: DOMRect) => void;
  /** Large detail size: mouse / pen tilt, plus device tilt where allowed */
  large?: boolean;
  /** Keep shimmer/sparkle running (otherwise only on hover/focus, so a full binder stays idle) */
  live?: boolean;
  /**
   * Pocket face for touch screens (binder): the same pixels on about a third fewer elements. It leaves out what a
   * touch screen can never show (the hover shadow, glare, finish light and sparks), draws the face pattern and the
   * foil / holo sheen as pseudo-elements and each stat as one element. Never at detail size.
   */
  lite?: boolean;
  /** Pack reveal stamp ("New", "Upgrade", "Dupe +5") */
  badge?: string;
  /** Provenance badges (e.g. a Perfect Season pack) */
  marks?: string[];
  /** The owner picked this variant × finish as the player's display card (a small pin on the tile) */
  pinned?: boolean;
  /** Custom player art (art lab); replaces the photo / jersey inside .fut__art when given */
  art?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * FUT-style collectible: a shield-shaped card with the OVR, position, team logo and jersey number top left,
 * player art (a real legend's photo, or a team-coloured silhouette), the surname on a name bar and six 0–99
 * face stats in two columns. Three layers, each in its own place:
 *   FACE    the club's colours (cardFace.ts: home jersey gradient, trim accent; white text, contrast-checked)
 *   TIER    the frame: an inner band, name-bar rules, the tier gem and label (copper Common, steel blue Rare,
 *           amethyst Epic, black-ember Legendary with a darker vignette, ember sparkles and a LEGEND ribbon)
 *   FINISH  the outer rim: Base a plain rim in the tier colour, brushed Silver, polished Gold, rainbow Holo (with a
 *           prismatic overlay that follows the pointer / device tilt), named by the finish chip
 * Locked cards are dark silhouettes.
 */
const CollectibleCard = ({
  player,
  tier,
  finish,
  variant,
  autograph,
  kit,
  prizm,
  owned,
  ovr,
  number,
  stats,
  setNo,
  setTotal,
  hint,
  onOpen,
  large = false,
  live = false,
  lite = false,
  badge,
  marks,
  pinned = false,
  art,
  className,
  style,
}: CollectibleCardProps) => {
  const ref = useRef<HTMLDivElement>(null);
  // One rAF-throttled pointer handler per hovered card: the box is measured once on enter, the pointer position is
  // stored on every move, and the CSS variables are written at most once a frame (no layout reads in between)
  const frame = useRef(0);
  const box = useRef<DOMRect | null>(null);
  const point = useRef<[number, number] | null>(null);
  const pressTimer = useRef(0);
  const realLegend = !!player.isRealLegend;
  const team = findNFLTeam(player.team);
  const photo = owned && realLegend && player.photo?.url ? player.photo : null;
  const jerseyId = `j${useId().replace(/:/g, '')}`;
  const posName = positionName(player.position, player.name);
  const mark = owned && marks?.length ? marks[marks.length - 1] : null;
  const FinishIcon = FINISH_ICON[finish];
  const TierIcon = TIER_ICON[tier];
  const surname = surnameOf(player.name);
  // A Prizm colour parallel only shows on the Prizm number art
  const par = owned && variant === 'number' && prizm ? prizm : undefined;
  // Idle animation (owner: subtle, super rare cards only): Holo finish or Legendary tier
  const idle = owned && (finish === 'holo' || tier === 'legendary');
  const isLite = lite && !large;
  // Lite pockets paint the card's drop shadow as one pre-blurred silhouette instead of a filter over the whole card
  // subtree. Cards with a part outside the shield (pin, mark, ribbon, badge) keep the filter: it shadows those too
  const cheapShadow = isLite && owned && tier !== 'legendary' && !badge && !mark && !(owned && pinned);
  useEffect(() => {
    const el = ref.current;
    if (!idle || !el) return;
    return observeIdle(el);
  }, [idle]);
  // Every owned card tilts toward the pointer: mouse only in grids, mouse or pen at detail size. Never a finger: a
  // touch drag there is a scroll or a swipe-to-close, and phones tilt the large card with the device instead.
  const tilts = owned;

  const setVars = (x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    x = Math.min(1, Math.max(0, x));
    y = Math.min(1, Math.max(0, y));
    el.style.setProperty('--fut-rx', `${((0.5 - y) * (large ? 18 : 16)).toFixed(2)}deg`);
    el.style.setProperty('--fut-ry', `${((x - 0.5) * (large ? 22 : 18)).toFixed(2)}deg`);
    el.style.setProperty('--fut-mx', `${(x * 100).toFixed(1)}%`);
    el.style.setProperty('--fut-my', `${(y * 100).toFixed(1)}%`);
    // Centred pointer (-0.5…0.5): drives the transform-only light, glare and shadow layers
    el.style.setProperty('--fut-px', (x - 0.5).toFixed(3));
    el.style.setProperty('--fut-py', (y - 0.5).toFixed(3));
    el.dataset.tilt = 'on';
  };
  const apply = () => {
    frame.current = 0;
    const r = box.current;
    const p = point.current;
    if (r && p && r.width) setVars((p[0] - r.left) / r.width, (p[1] - r.top) / r.height);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!tilts || !el || e.pointerType === 'touch' || (!large && e.pointerType !== 'mouse') || !motionOk()) return;
    if (!box.current) box.current = el.getBoundingClientRect();
    point.current = [e.clientX, e.clientY];
    if (!frame.current) frame.current = requestAnimationFrame(apply);
  };
  const onLeave = () => {
    const el = ref.current;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    box.current = null;
    point.current = null;
    if (!el) return;
    ['--fut-rx', '--fut-ry', '--fut-mx', '--fut-my', '--fut-px', '--fut-py'].forEach((k) => el.style.removeProperty(k));
    delete el.dataset.tilt;
  };
  // Touch: no tilt on drag; a tap shows a brief press (the springy return comes from the card's transition)
  const release = () => {
    window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      if (ref.current) delete ref.current.dataset.press;
    }, 120);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    // Intent prefetch: the card detail's market panel needs market.json (usually in already; then a no-op)
    if (onOpen) void loadMarket();
    if (e.pointerType !== 'touch' || !onOpen || !ref.current) return;
    window.clearTimeout(pressTimer.current);
    ref.current.dataset.press = 'on';
  };
  useEffect(
    () => () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      window.clearTimeout(pressTimer.current);
    },
    [],
  );

  // Large view: device tilt drives the same variables (iOS asks permission on the first tap)
  useEffect(() => {
    if (!large || !owned || typeof window === 'undefined' || !('DeviceOrientationEvent' in window) || !motionOk()) return;
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.beta == null || e.gamma == null) return;
      const x = Math.min(1, Math.max(0, 0.5 + e.gamma / 50));
      const y = Math.min(1, Math.max(0, 0.5 + (e.beta - 45) / 60));
      setVars(x, y);
    };
    const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    let asked = false;
    const ask = () => {
      if (asked || typeof DOE.requestPermission !== 'function') return;
      asked = true;
      DOE.requestPermission()
        .then((r) => r === 'granted' && window.addEventListener('deviceorientation', onTilt))
        .catch(() => undefined);
    };
    const el = ref.current;
    if (typeof DOE.requestPermission === 'function') el?.addEventListener('pointerdown', ask);
    else window.addEventListener('deviceorientation', onTilt);
    return () => {
      el?.removeEventListener('pointerdown', ask);
      window.removeEventListener('deviceorientation', onTilt);
    };
    // setVars only touches the ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [large, owned]);

  const vars = {
    ...style,
    ...(team ? { '--fut-a': `hsl(${team.primaryColor})`, '--fut-b': `hsl(${team.secondaryColor})` } : {}),
    // Team-colour face (owned cards only; locked cards stay dark silhouettes)
    ...(owned ? cardFaceVars(player.team) : {}),
    // Idle cards start their loops at different points, so a binder never pulses in sync
    ...(idle ? { '--fut-idle-delay': `-${idleOffset(player.name)}ms` } : {}),
  } as CSSProperties;

  const setLabel = setNo != null && setTotal ? `card ${setNo} of ${setTotal}` : null;
  const label = owned
    ? `${displayName(player.name)}, ${pinned ? 'your display card, ' : ''}${variant ? `${variantLabel(variant)} variant, ` : ''}${par ? `${prizmInfo(par.c).label} parallel ${prizmSerial(par)}, ` : ''}${tierLabel(tier)} tier, ${finishLabel(finish)} finish, ${ovr != null ? `${CAREER_LABEL} ${ovr}, ` : ''}${posName}${team ? `, ${team.name}` : ''}${number != null ? `, number ${number}` : ''}${setLabel ? `, ${setLabel}` : ''}${mark ? `, ${mark}` : ''}${onOpen ? '. Open card' : ''}`
    : `Locked ${tierLabel(tier)} card, ${posName}${hint ? `. ${hint}` : ''}`;

  // The Autograph variant is the whole card (owner: "i want that art to be the card … it deserves to be the full
  // card"): the signed autograph fills the face edge to edge; no OVR, number, name bar, stats or tier pip on top.
  // Only the rim, foil, holo, light and glare (and Legendary sparks) stay, so its finish and tier still read.
  const fullAuto = owned && variant === 'auto' && art == null && !photo;

  const face = (
    <>
      {cheapShadow && <i className="fut__drop" aria-hidden="true" />}
      {owned && !large && (!isLite || (idle && tier === 'legendary')) && (
        <span className="fut__aura" aria-hidden="true">
          <i />
        </span>
      )}
      <span className="fut__shape" aria-hidden="true">
      <span className="fut__face">
        {fullAuto ? (
          <span className="fut__art fut__art--auto">
            <VariantArt variant="auto" player={player} number={number} finish={finish} autograph={autograph} />
          </span>
        ) : (
        <>
        {!isLite && <span className="fut__pattern" />}
        {/* Prizm colour parallel: a refractor wash and shimmer stripes in its colour across the face, under the art */}
        {par && <span className="fut__par" />}
        <span className={cn('fut__art', art == null && photo && 'fut__art--photo')}>
          {art != null ? (
            art
          ) : photo ? (
            <img src={photo.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
          ) : owned && variant ? (
            <VariantArt variant={variant} player={player} number={number} finish={finish} kit={kit} autograph={autograph} prizm={par} />
          ) : (
            <PlayerJersey number={owned ? number : null} id={jerseyId} />
          )}
        </span>
        <span className="fut__meta">
          <span className="fut__ovr">{owned ? (ovr ?? '–') : '?'}</span>
          <span className="fut__pos">{posLabel(player.position, player.name)}</span>
          {owned && (
            <span className="fut__logo">
              {realLegend && !team ? <span className="fut__star">★</span> : <TeamLogo team={player.team} size={48} decorative />}
            </span>
          )}
          {owned && number != null && <span className="fut__num">#{number}</span>}
          {owned && (
            <span className={cn('fut__fchip', `fut__fchip--${finish}`)}>
              <FinishIcon />
              {finishLabel(finish)}
            </span>
          )}
        </span>
        <span className={cn('fut__name', surname.length > 9 && 'fut__name--long', surname.length > 12 && 'fut__name--xl')}>
          {owned ? surname : '? ? ?'}
        </span>
        <span className="fut__stats">
          {(stats ?? []).slice(0, 6).map((s) =>
            isLite ? (
              <span key={s.code} className="fut__stat" data-v={owned ? (s.value ?? '–') : '··'} data-c={s.code} />
            ) : (
              <span key={s.code} className="fut__stat">
                <b>{owned ? (s.value ?? '–') : '··'}</b>
                <span>{s.code}</span>
              </span>
            ),
          )}
        </span>
        {owned && (
          <span className="fut__pip">
            <TierIcon />
            {tierLabel(tier)}
            {variant && <span className="fut__vtag">· {par ? `${variantShort(variant)} ${prizmInfo(par.c).label}` : variantShort(variant)}</span>}
          </span>
        )}
        </>
        )}
        {owned && !isLite && finish !== 'base' && <span className="fut__foil" />}
        {owned && !isLite && finish === 'holo' && <span className="fut__holo" />}
        {owned && !isLite && <span className="fut__light" />}
        {owned && !isLite && <span className="fut__glare" />}
        {owned && !isLite && tier === 'legendary' && (
          <span className="fut__sparks">
            {SPARKS.map(([x, y], i) => (
              <i key={i} style={{ left: `${x}%`, top: `${y}%`, animationDelay: `${(i * 0.37).toFixed(2)}s` }} />
            ))}
          </span>
        )}
      </span>
      {/* Idle light, Holo and Legendary only (very slow, staggered per card, paused off screen): a faint rainbow sheen
          across rim and face, a few rising embers. The art never moves. */}
      {idle && finish === 'holo' && <span className="fut__idle" />}
      {idle && tier === 'legendary' && (
        <span className="fut__embers">
          <i />
          <i />
          <i />
        </span>
      )}
      </span>
    </>
  );

  const extras = (
    <>
      {owned && tier === 'legendary' && !fullAuto && (
        <span className="fut__ribbon" aria-hidden="true">
          {realLegend ? 'NFL Legend' : 'Legend'}
        </span>
      )}
      {badge && (
        <span className={cn('fut__badge', badge.startsWith('Dupe') && 'fut__badge--muted')} aria-hidden="true">
          {badge}
        </span>
      )}
      {mark && (
        <span className="fut__mark" aria-hidden="true" title={mark}>
          18–0
        </span>
      )}
      {owned && pinned && (
        <span className="fut__pin" aria-hidden="true" title="Your display card">
          <Pin />
        </span>
      )}
    </>
  );

  return (
    <div
      ref={ref}
      className={cn(
        'fut',
        owned ? [`fut--${tier}`, `fut--f-${finish}`, variant && `fut--v-${variant}`, par && `fut--p-${par.c}`] : 'fut--locked',
        realLegend && owned && 'fut--nfl',
        large && 'fut--lg',
        isLite && 'fut--lite',
        cheapShadow && 'fut--ds',
        isLite && fullAuto && 'fut--lite-auto',
        live && 'fut--live',
        className,
      )}
      style={vars}
      data-key={`${player.position}:${displayName(player.name)}`}
      data-idle={idle ? '' : undefined}
      onPointerMove={tilts ? onMove : undefined}
      onPointerLeave={tilts ? onLeave : undefined}
      onPointerDown={onOpen ? onDown : undefined}
      onPointerUp={onOpen ? release : undefined}
      onPointerCancel={onOpen ? release : undefined}
    >
      {owned && !large && !isLite && (
        <span className="fut__shadow" aria-hidden="true">
          <i />
        </span>
      )}
      {onOpen ? (
        <button type="button" className="fut__card" onClick={() => onOpen(ref.current?.getBoundingClientRect())} aria-label={label}>
          {face}
          {extras}
        </button>
      ) : (
        <div className="fut__card" role="img" aria-label={label}>
          {face}
          {extras}
        </div>
      )}
    </div>
  );
};

export default CollectibleCard;
