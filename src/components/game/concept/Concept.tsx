import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/timeline/TeamLogo';
import { ClubStrip, clubPlate } from '@/components/arcade';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import { useGameSprites, type SpriteAction } from '@/utils/gameSprites';
import { SpriteHit } from '../spriteHit';
import { findNFLTeam } from '@/utils/nflTeams';
import { openTeamPage } from '@/utils/teamSearch';
import { openPlayerCard } from '@/utils/playerCardLink';
import { displayName } from '@/utils/displayName';
import type { GameDetail } from '@/utils/nflGames';
import { roofLabel, roundLabel } from '../gameModel';
import { stag, useReveal } from '@/components/motion/Reveal';
import './concept.css';
import CountUp from '@/components/brand/CountUp';

/**
 * The game page's arcade pieces (owner-approved mockup "Game View Concepts": A versus final, B gameday ticket, C live
 * HUD): the versus stage, the move list of segmented bars, the gameday ticket (full, stamped, torn stub), the stadium sky
 * scene, "who you got" and players to watch. Each takes only the data its state has and draws nothing it lacks.
 */

const nick = (a: string) => findNFLTeam(a)?.name ?? a;
const city = (a: string) => {
  const t = findNFLTeam(a);
  return t ? t.fullName.replace(new RegExp(`\\s*${t.name}$`), '') : '';
};
const abbr = (a: string) => findNFLTeam(a)?.abbreviation ?? a;
/** The club's colour for a big fill (its primary, or the secondary when the primary is near-black) and its trim */
const fill = (a: string) => clubPlate(a).fill;
const edge = (a: string) => clubPlate(a).edge;
/** The club's primary as ink on the cream ticket */
const inkOn = (a: string) => {
  const t = findNFLTeam(a);
  return t ? `hsl(${t.primaryColor})` : '#2a1a08';
};

/* ---------------- sprites ---------------- */

export interface Fig {
  name: string;
  /** site position (QB, RB, WR, TE, OL, DL, LB, DB, K, P) */
  pos: string;
  /** the player's card key, when he has one */
  key?: string | null;
}

const ROWS = [
  '....HHHH....', '...HHHHHH...', '...HFFFFH...', '...HFFFF....', '....FFFF....', '..JJJJJJJJ..', '.JJJJNNJJJJ.', '.JJJJNNJJJJ.',
  '.FJJJJJJJJF.', '..JJJJJJJJ..', '...PPPPPP...', '...PPPPPP...', '...PP..PP...', '...SS..SS...', '...SS..SS...', '..KKK..KKK..',
];
const SKIN = ['#e9c7a5', '#8d5a3b', '#6b4430', '#c99a72'];
/** A pixel player in a club's kit: the feed's icon, and the stand-in where a build has no sprites */
export const KitMan = ({ club, n = 0, w = 24, flip }: { club: string; n?: number; w?: number; flip?: boolean }) => {
  const p = clubPlate(club);
  const ink: Record<string, string> = { H: p.fill, J: p.fill, N: p.ink, P: p.edge, S: p.fill, K: '#111', F: SKIN[n % SKIN.length] };
  return (
    <svg viewBox="0 0 12 16" width={w} height={(w * 16) / 12} shapeRendering="crispEdges" aria-hidden className="cx-kitman" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
      {ROWS.flatMap((r, y) => [...r].map((c, x) => (c === '.' ? null : <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={ink[c]} />)))}
    </svg>
  );
};

export const FigSprite = ({ f, club, season, size = 's', flip, action, n = 0 }: { f: Fig; club: string; season: number; size?: 's' | 'm' | 'l'; flip?: boolean; action?: SpriteAction; n?: number }) => {
  const sprites = useGameSprites();
  const art = !sprites
    ? <KitMan club={club} n={n} w={size === 's' ? 36 : size === 'm' ? 72 : 108} flip={flip} />
    : <GameSprite player={{ name: f.name, position: f.pos, team: club, bannerTeam: club }} team={club} season={season} kind="figure" size={size} flip={flip} action={action} hoverName />;
  return <SpriteHit k={f.key} name={f.name}>{art}</SpriteHit>;
};

/* ---------------- A: the versus stage ---------------- */

export interface VersusScore {
  a: string | number;
  h: string | number;
  /** which number is lit gold */
  lead?: 0 | 1 | null;
  /** a unit after each number (the preview's win chance) */
  unit?: string;
}

export const VersusStage = ({
  away, home, season, tag, live, score, sub, figs, strips, night, className, children,
}: {
  away: string; home: string; season: number; tag: string; live?: boolean; score?: VersusScore | null; sub?: string;
  figs: [Fig | undefined, Fig | undefined]; strips: [string, string]; night?: boolean; className?: string; children?: ReactNode;
}) => {
  const art = useFieldArt(home, night ? 'night' : 'day');
  const style = {
    ['--cx-a' as string]: fill(away), ['--cx-ae' as string]: edge(away),
    ['--cx-h' as string]: fill(home), ['--cx-he' as string]: edge(home),
    ...(art.crowd ? { ['--cx-crowd' as string]: `url(${art.crowd})` } : {}),
    ...(art.turf ? { ['--cx-turf' as string]: `url(${art.turf})` } : {}),
  } as CSSProperties;
  const lit = (s: 0 | 1) => score?.lead === s;
  return (
    <div className={cn('cx-vs', art.crowd && 'has-crowd', art.turf && 'has-turf', className)} style={style}>
      <div className="cx-vs__l" aria-hidden><TeamLogo team={away} decorative className="cx-vs__mark" /></div>
      <div className="cx-vs__r" aria-hidden><TeamLogo team={home} decorative className="cx-vs__mark" /></div>
      <div className="cx-vs__crowd" aria-hidden />
      <span className={cn('cx-vs__tag', live && 'is-live')}>{live && <i aria-hidden />}{tag}</span>
      {score && (
        <div className="cx-vs__sc" role="img" aria-label={`${nick(away)} ${score.a}${score.unit ?? ''}, ${nick(home)} ${score.h}${score.unit ?? ''}`}>
          <div className="cx-vs__n">
            <b className={cn(lit(0) && 'is-lit')}>{typeof score.a === 'number' ? <CountUp value={score.a} /> : score.a}{score.unit && <small>{score.unit}</small>}</b>
            <u>–</u>
            <b className={cn(lit(1) && 'is-lit')}>{typeof score.h === 'number' ? <CountUp value={score.h} /> : score.h}{score.unit && <small>{score.unit}</small>}</b>
          </div>
          {sub && <span className="cx-vs__sub">{sub}</span>}
        </div>
      )}
      <span className="cx-vs__bolt" aria-hidden>VS</span>
      <div className="cx-vs__turf" aria-hidden />
      {figs[0] && <span className="cx-vs__p cx-vs__p--a"><FigSprite f={figs[0]} club={away} season={season} size="l" action={score?.lead === 0 ? 'celebrate' : undefined} /></span>}
      {figs[1] && <span className="cx-vs__p cx-vs__p--h"><FigSprite f={figs[1]} club={home} season={season} size="l" flip action={score?.lead === 1 ? 'celebrate' : undefined} /></span>}
      <ClubStrip club={away} size="md" className="cx-vs__nm cx-vs__nm--a" onClick={() => openTeamPage(nick(away))}>{strips[0]}</ClubStrip>
      <ClubStrip club={home} size="md" className="cx-vs__nm cx-vs__nm--h" onClick={() => openTeamPage(nick(home))}>{strips[1]}</ClubStrip>
      {children}
    </div>
  );
};

/* ---------------- A: the move list ---------------- */

export interface MoveRow {
  id: string;
  label: string;
  a: number;
  h: number;
  sa?: string;
  sh?: string;
  lowerBetter?: boolean;
}

const SEGS = 10;
/** Lit segments out of ten: the larger value fills the bar (the smaller one, where lower is better) */
const litOf = (x: number, o: number, low?: boolean): number => {
  const lo = Math.min(0, x, o);
  const X = x - lo;
  const O = o - lo;
  if (low) return X + O === 0 ? SEGS : Math.round((SEGS * O) / (X + O));
  const max = Math.max(X, O);
  return max === 0 ? 0 : Math.max(X > 0 ? 1 : 0, Math.round((SEGS * X) / max));
};

const Hp = ({ n, right, i = 0 }: { n: number; right?: boolean; i?: number }) => (
  <span className={cn('cx-hp mo-grow', !right && 'mo-grow--r')} style={stag(i)} aria-hidden>
    {Array.from({ length: SEGS }, (_, i) => <i key={i} className={i < n ? 'on' : ''} />)}
  </span>
);

export const MoveList = ({ away, home, rows, title = 'Move list', className }: { away: string; home: string; rows: MoveRow[]; title?: string; className?: string }) => {
  const reveal = useReveal<HTMLDivElement>();
  if (!rows.length) return null;
  return (
    <div ref={reveal} className={cn('cx-ml', className)} style={{ ['--cx-a' as string]: fill(away), ['--cx-h' as string]: fill(home) } as CSSProperties}>
      <div className="cx-ml__t">
        <span className="cx-ml__club"><TeamLogo team={away} decorative className="cx-ml__logo" />{abbr(away)}</span>
        <span className="cx-k cx-ml__title">{title}</span>
        <span className="cx-ml__club is-r">{abbr(home)}<TeamLogo team={home} decorative className="cx-ml__logo" /></span>
      </div>
      {rows.map((r, ri) => {
        const aw = r.a === r.h ? false : r.lowerBetter ? r.a < r.h : r.a > r.h;
        const hw = r.a === r.h ? false : !aw;
        return (
          <div key={r.id} className="cx-ml__row">
            <span className={cn('cx-ml__v', aw && 'is-win')}>{r.sa ?? r.a}</span>
            <span className="cx-ml__lab">{r.label}</span>
            <span className={cn('cx-ml__v is-r', hw && 'is-win')}>{r.sh ?? r.h}</span>
            <Hp n={litOf(r.a, r.h, r.lowerBetter)} i={ri} />
            <span className="cx-ml__gap" />
            <Hp n={litOf(r.h, r.a, r.lowerBetter)} right i={ri} />
          </div>
        );
      })}
    </div>
  );
};

/* ---------------- B: the gameday ticket ---------------- */

const tkDate = (g: GameDetail) => {
  const d = new Date(`${g.date}T12:00:00`);
  return Number.isNaN(d.getTime()) ? g.date : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
};
const tkTime = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return Number.isNaN(h) ? t : `${h % 12 || 12}:${String(m ?? 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const tkRound = (g: GameDetail) => (g.type === 'REG' ? `WK ${g.week} · REG` : roundLabel(g).replace(/^\d{4} /, ''));
const SURF: Record<string, string> = { grass: 'Grass', fieldturf: 'FieldTurf', astroturf: 'AstroTurf', sportturf: 'SportTurf', matrixturf: 'MatrixTurf', a_turf: 'A-Turf', astroplay: 'AstroPlay', dessograss: 'Desso grass' };

export const Ticket = ({ g, mode = 'full', stamp, status }: { g: GameDetail; mode?: 'full' | 'stub'; stamp?: { a: number; h: number; ot?: boolean } | null; status?: string }) => {
  const info: [string, string][] = [];
  if (g.stadium) info.push(['Venue', g.stadium]);
  const surface = [g.surface ? SURF[g.surface.toLowerCase()] ?? g.surface : null, g.roof ? roofLabel(g.roof) : null].filter(Boolean).join(' · ');
  if (surface) info.push(['Surface', surface]);
  if (g.awayCoach) info.push(['Away coach', g.awayCoach]);
  if (g.homeCoach) info.push(['Home coach', g.homeCoach]);
  const wx = [g.temp !== undefined ? `${Math.round(g.temp)}°F` : null, g.wind !== undefined ? `${Math.round(g.wind)} mph` : null].filter(Boolean).join(' · ');
  if (wx) info.push(['Weather', wx]);
  if (g.spread !== undefined) info.push(['Line', `${g.spread === 0 ? 'Pick' : `${abbr(g.spread > 0 ? g.home : g.away)} −${Math.abs(g.spread)}`}${g.total !== undefined ? ` · O/U ${g.total}` : ''}`]);
  const team = (a: string) => (
    <button type="button" className="cx-tk__tm" onClick={() => openTeamPage(nick(a))} style={{ color: inkOn(a) }} aria-label={`${nick(a)} team page`}>
      <TeamLogo team={a} decorative className="cx-tk__logo" />
      <span className="cx-tk__nm">{nick(a)}</span>
      <small>{city(a)}</small>
    </button>
  );
  if (mode === 'stub') {
    return (
      <div className="cx-tk cx-tk--stub" aria-label={`Ticket: ${nick(g.away)} at ${nick(g.home)}`}>
        <div className="cx-tk__hd"><span>{tkDate(g)}{g.time ? ` · ${tkTime(g.time)}` : ''}</span><span>{tkRound(g)}</span></div>
        <div className="cx-tk__mu">{team(g.away)}<span className="cx-tk__at">@</span>{team(g.home)}</div>
        <div className="cx-tk__perf" />
        <div className="cx-tk__foot">
          {status && <span className="cx-tk__live"><i aria-hidden />{status}</span>}
          {g.stadium && <b>{g.stadium}</b>}
        </div>
      </div>
    );
  }
  return (
    <div className={cn('cx-tk', stamp && 'is-stamped')} aria-label={`Ticket: ${nick(g.away)} at ${nick(g.home)}`}>
      <div className="cx-tk__hd"><span>{tkDate(g)}{g.time ? ` · ${tkTime(g.time)} ET` : ''}</span><span>{tkRound(g)}</span></div>
      <div className="cx-tk__mu">{team(g.away)}<span className="cx-tk__at">@</span>{team(g.home)}</div>
      <div className="cx-tk__perf" />
      {info.length > 0 && (
        <div className="cx-tk__info">
          {/* the grid ends on a full row: an odd last item spans both columns */}
          {info.map(([k, val], i) => <div key={k} className={cn(info.length % 2 === 1 && i === info.length - 1 && 'is-wide')}>{k}<b>{val}</b></div>)}
        </div>
      )}
      <div className="cx-tk__admit">
        <span>Admit one</span>
        <span className="cx-tk__code" aria-hidden />
        {stamp ? (
          <span className="cx-tk__stamp" role="img" aria-label={`Final ${stamp.a} to ${stamp.h}`}>
            <small>Final{stamp.ot ? ' · OT' : ''}</small>
            {stamp.a}–{stamp.h}
          </span>
        ) : (
          g.season
        )}
      </div>
    </div>
  );
};

/* ---------------- B: the stadium sky ---------------- */

export const SkyScene = ({ away, home, season, tag, a, h, night }: { away: string; home: string; season: number; tag: string; a: Fig[]; h: Fig[]; night?: boolean }) => {
  const art = useFieldArt(home, night ? 'night' : 'day');
  const style = {
    ...(art.crowd ? { ['--cx-crowd' as string]: `url(${art.crowd})` } : {}),
    ...(art.turf ? { ['--cx-turf' as string]: `url(${art.turf})` } : {}),
    ['--cx-h' as string]: fill(home),
    ['--cx-he' as string]: edge(home),
  } as CSSProperties;
  const line = (list: Fig[], club: string, flip: boolean) =>
    list.map((f, i) => (
      <span key={f.name} className={cn('cx-sky__man', i === 1 && 'is-mid')} style={{ ['--d' as string]: i } as CSSProperties}>
        <FigSprite f={f} club={club} season={season} size={i === 1 ? 'm' : 's'} flip={flip} n={i} />
      </span>
    ));
  // the middle of three stands tallest: the list comes in as [star, 2nd, 3rd]
  const order = (l: Fig[]) => (l.length >= 3 ? [l[1], l[0], l[2]] : l.length === 2 ? [l[1], l[0]] : l);
  return (
    <div className={cn('cx-sky', night && 'is-night', art.crowd && 'has-crowd', art.turf && 'has-turf')} style={style}>
      {night ? <i className="cx-sky__stars" aria-hidden /> : <><i className="cx-sky__cl" style={{ left: '8%', top: 34 }} aria-hidden /><i className="cx-sky__cl" style={{ right: '12%', top: 18 }} aria-hidden /><i className="cx-sky__cl is-s" style={{ left: '46%', top: 12 }} aria-hidden /></>}
      <div className="cx-sky__bowl" aria-hidden><div className="cx-sky__crowd" /></div>
      <span className="cx-sky__tag">{tag}</span>
      <div className="cx-sky__fld" aria-hidden />
      <TeamLogo team={home} decorative className="cx-sky__mid" />
      <div className="cx-sky__t cx-sky__t--a">{line(order(a), away, false)}</div>
      <div className="cx-sky__t cx-sky__t--h">{line(order(h), home, true)}</div>
    </div>
  );
};

/* ---------------- B: who you got ---------------- */

const pickKey = (id: string) => `rv-game-pick:${id}`;
export const WhoYouGot = ({ id, away, home, pA, line }: { id: string; away: string; home: string; pA?: number; line?: string }) => {
  const reveal = useReveal<HTMLDivElement>();
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => {
    try {
      setPick(localStorage.getItem(pickKey(id)));
    } catch {
      /* private window: no memory */
    }
  }, [id]);
  const choose = (a: string) => {
    const next = pick === a ? null : a;
    setPick(next);
    try {
      if (next) localStorage.setItem(pickKey(id), next);
      else localStorage.removeItem(pickKey(id));
    } catch {
      /* ignore */
    }
  };
  const pct = (a: string) => (pA === undefined ? null : Math.round((a === away ? pA : 1 - pA) * 100));
  const segs = 20;
  const litA = pA === undefined ? 0 : Math.round(pA * segs);
  const btn = (a: string) => {
    const p = clubPlate(a);
    const n = pct(a);
    return (
      <button key={a} type="button" className={cn('cx-pick__b', pick === a && 'is-on', pick && pick !== a && 'is-off')} aria-pressed={pick === a} onClick={() => choose(a)} style={{ ['--sc' as string]: p.fill, ['--se' as string]: p.edge, color: p.ink } as CSSProperties}>
        <TeamLogo team={a} decorative backed className="cx-pick__logo" />
        <span className="cx-pick__nm">{nick(a)}</span>
        <small>{pick === a ? 'Your pick' : n !== null ? `${n}% to win` : 'Pick'}</small>
      </button>
    );
  };
  return (
    <div ref={reveal} className="cx-pick" style={{ ['--cx-a' as string]: fill(away), ['--cx-h' as string]: fill(home) } as CSSProperties}>
      <div className="cx-pick__row">{btn(away)}{btn(home)}</div>
      {pA !== undefined && (
        <div className="cx-pick__bar" role="img" aria-label={`Win chance: ${abbr(away)} ${pct(away)}%, ${abbr(home)} ${pct(home)}%`}>
          <b style={{ color: 'var(--cx-a)' }}>{pct(away)}%</b>
          <span className="cx-seg mo-grow" style={stag(1)}>{Array.from({ length: segs }, (_, i) => <i key={i} className={i < litA ? 'a' : 'h'} />)}</span>
          <b style={{ color: 'var(--cx-h)' }}>{pct(home)}%</b>
        </div>
      )}
      {line && <span className="cx-k cx-pick__line">{line}</span>}
    </div>
  );
};

/* ---------------- B: players to watch ---------------- */

export interface WatchItem {
  club: string;
  fig: Fig;
  label: string;
  line: string;
}
export const Watch = ({ items, season }: { items: WatchItem[]; season: number }) => {
  if (!items.length) return null;
  return (
    <div className="cx-watch">
      {items.map((w, i) => (
        <div key={w.fig.name + w.label} className="cx-watch__w" style={{ ['--sc' as string]: fill(w.club) } as CSSProperties}>
          <span className="cx-watch__spr"><FigSprite f={w.fig} club={w.club} season={season} size="s" n={i} /></span>
          <span className="cx-watch__tx">
            <span className="cx-k">{w.label}</span>
            <ClubStrip club={w.club} size="sm" logo={false} className="cx-watch__nm" {...(w.fig.key ? { onClick: () => openPlayerCard(w.fig.key!), title: `${displayName(w.fig.name)}: open card` } : {})}>{displayName(w.fig.name)}</ClubStrip>
            <span className="cx-watch__ln">{w.line}</span>
          </span>
        </div>
      ))}
    </div>
  );
};

/** A segmented bar (pixel cells) of a share 0..1 in a colour */
export const SegBar = ({ share, n = 10, color, className }: { share: number; n?: number; color: string; className?: string }) => {
  const lit = Math.max(0, Math.min(n, Math.round(share * n)));
  return (
    <span className={cn('cx-seg cx-seg--one', className)} style={{ ['--sc' as string]: color } as CSSProperties} aria-hidden>
      {Array.from({ length: n }, (_, i) => <i key={i} className={i < lit ? 'on' : ''} />)}
    </span>
  );
};
