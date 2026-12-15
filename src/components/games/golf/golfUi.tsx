import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import GameSprite from '../../GameSprite';
import { LedDigits } from '@/components/arcade/LedBoard';
import TeamLogo from '@/components/brand/TeamLogo';
import { clubVars } from '@/components/arcade';
import { findNFLTeam } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import type { Player } from '@/types/player';
import { reducedMotion } from '@/utils/motion';
import { cn } from '@/lib/utils';
import { PAR, toParLabel, type Hole, type StatDef } from './course';

/**
 * Desktop and tablet (owner: "the player views are too small, use something similar to the full screen view for the
 * league grid with the players showing up on the right side as a column"): from 1100 px the field sits left and the
 * players dock in a tall column on the right.
 */
const WIDE = '(min-width: 1100px)';
export const useWide = () => {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq) return;
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
};

/**
 * One player, big enough to read: his bust, his name, his club's badge and nickname, his position. No number: values
 * stay hidden until the reveal.
 */
export const PlayerRow = ({ p, eager = false }: { p: Player; eager?: boolean }) => {
  const club = bannerTeamOf(p);
  const team = findNFLTeam(club);
  const words = displayName(p.name).split(' ');
  const cut = words.length > 2 && /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(words[words.length - 1]) ? -2 : -1;
  return (
    <span className="gx-prow" style={clubVars(club)}>
      <span className="gx-prow-fig" aria-hidden="true">
        <GameSprite player={p} team={club} kind="bust" size="m" hoverName={false} eager={eager} />
      </span>
      <span className="gx-prow-id">
        <span className="gx-prow-nm">
          <span className="gx-prow-first">{words.slice(0, cut).join(' ')} </span>
          {words.slice(cut).join(' ')}
        </span>
        {team && (
          <span className="gx-prow-club">
            <span className="gx-prow-badge">
              <TeamLogo team={club} size={18} decorative />
            </span>
            {team.name}
          </span>
        )}
      </span>
      <span className="gx-prow-pos">{p.position}</span>
    </span>
  );
};

export const fmtN = (n: number) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10).toLocaleString('en-US');

/** A golfer on the course: a seat in a match, or you in solo */
export interface Golfer {
  name: string;
  club: string;
  seat: number;
}

/** Fallback tones, far apart on the wheel: [css, hue] */
const SEAT_TONES: [string, number][] = [
  ['#ffc83d', 45],
  ['#5ce0c6', 168],
  ['#ff6fa8', 334],
  ['#b48cff', 263],
];
const hslOf = (hsl: string) => {
  const [h, s, l] = hsl.trim().split(/\s+/).map((x) => Number(x.replace('%', '')));
  return { h: h || 0, s: s || 0, l: l || 0 };
};
const hueGap = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
interface Tone {
  css: string;
  /** hue, or -1 for a grey */
  h: number;
}
const clash = (h: number, taken: Tone[]) => taken.some((t) => (h < 0 || t.h < 0 ? h === t.h : hueGap(h, t.h) < 50));
/**
 * The golfers' tracer and tag colours: each one's club colour (the brighter of the two, light enough to read on the
 * turf), unless it sits too close on the colour wheel to someone already placed; then a seat colour far from the rest.
 */
export const tonesFor = (golfers: Golfer[]) => {
  const taken: Tone[] = [];
  for (const g of golfers) {
    const t = findNFLTeam(g.club);
    let pick: Tone | null = null;
    if (t) {
      const cs = [t.primaryColor, t.secondaryColor].map(hslOf).sort((a, b) => b.l - a.l);
      for (const c of cs) {
        const h = c.s < 15 ? -1 : c.h;
        if (c.l >= 45 && !clash(h, taken)) {
          pick = { css: `hsl(${c.h} ${c.s}% ${c.l}%)`, h };
          break;
        }
      }
    }
    if (!pick) {
      const f = SEAT_TONES.find(([, h]) => !clash(h, taken)) ?? SEAT_TONES[g.seat % 4];
      pick = { css: f[0], h: f[1] };
    }
    taken.push(pick);
  }
  return taken.map((t) => t.css);
};

/** Lanes across the field, one per golfer, so their balls never sit on top of each other */
export const lanesFor = (n: number) => (n <= 1 ? [0.5] : n === 2 ? [0.36, 0.64] : n === 3 ? [0.26, 0.5, 0.74] : [0.2, 0.4, 0.6, 0.8]);

export const clubColors = (club: string) => {
  const t = findNFLTeam(club);
  return t ? [`hsl(${t.primaryColor})`, `hsl(${t.secondaryColor})`] : ['#1d2a55', '#ffc83d'];
};

/** Club-colour confetti (a canvas over the page; nothing in the page moves) */
export const burst = (colors: string[], y = 0.38) => {
  if (reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'gx-confetti';
  c.width = window.innerWidth;
  c.height = window.innerHeight;
  document.body.appendChild(c);
  const g = c.getContext('2d');
  if (!g) return c.remove();
  const bits = Array.from({ length: 140 }, () => ({
    x: c.width / 2 + (Math.random() - 0.5) * 80,
    y: c.height * y,
    vx: (Math.random() - 0.5) * 12,
    vy: -6 - Math.random() * 9,
    s: 4 + Math.floor(Math.random() * 4),
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  let f = 0;
  const draw = () => {
    g.clearRect(0, 0, c.width, c.height);
    bits.forEach((b) => {
      b.x += b.vx;
      b.y += b.vy;
      b.vy += 0.32;
      b.vx *= 0.985;
      g.fillStyle = b.c;
      g.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);
    });
    if (++f < 150) requestAnimationFrame(draw);
    else c.remove();
  };
  requestAnimationFrame(draw);
};

/**
 * The stadium jumbotron: a bulb-framed screen over the field carrying the hole card (hole, par, the career stat, the
 * target on the LED matrix). `children` is the live line under it (who is on the tee, or the shot in the air).
 */
export const Jumbotron = ({ hole, stat, holeNo, holes, club, children, className }: { hole: Hole; stat: StatDef; holeNo: number; holes?: number; club: string; children?: ReactNode; className?: string }) => (
  <header className={cn('gx-jumbo', className)} style={clubVars(club)}>
    <span className="gx-jumbo-bulbs" aria-hidden="true" />
    <div className="gx-jumbo-screen">
      <div className="gx-jumbo-hole">
        <span className="gx-k">Hole</span>
        <b>{holeNo}</b>
        <span className="gx-par">{holes ? `of ${holes} · ` : ''}Par {PAR}</span>
      </div>
      <div className="gx-jumbo-main">
        <span className="gx-k">Career {stat.label.replace(/^\w+/, (w) => w.toLowerCase())}</span>
        <div className="gx-target">
          <LedDigits value={fmtN(hole.target)} color="amber" dot={3} matrix label={`${fmtN(hole.target)} ${stat.unit}`} />
          <span className="gx-unit">{stat.unit}</span>
        </div>
      </div>
      <TeamLogo team={club} size={44} decorative className="gx-jumbo-logo" />
    </div>
    {children && <div className="gx-jumbo-live">{children}</div>}
  </header>
);

export const markOf = (d: number) => (d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double');

/** The broadcast scorecard: one row per golfer, circles under par, squares over */
export const GolfCard = ({ golfers, scores, holes, cur, tones }: { golfers: Golfer[]; scores: (number | null)[][]; holes: number; cur?: number; tones?: string[] }) => (
  <div className="gx-card" role="table" aria-label="Scorecard" style={{ '--h': holes } as CSSProperties}>
    <div className="gx-card-row gx-card-head" role="row">
      <span role="rowheader">Hole</span>
      {Array.from({ length: holes }, (_, i) => (
        <span key={i} role="columnheader" className={cn(i === cur && 'is-cur')}>
          {i + 1}
        </span>
      ))}
      <span role="columnheader">Tot</span>
    </div>
    <div className="gx-card-row" role="row">
      <span role="rowheader">Par</span>
      {Array.from({ length: holes }, (_, i) => (
        <span key={i} role="cell" className={cn(i === cur && 'is-cur')}>
          {PAR}
        </span>
      ))}
      <span role="cell">{PAR * holes}</span>
    </div>
    {golfers.map((g, gi) => {
      const row = scores[gi] ?? [];
      const done = row.filter((v): v is number => v != null);
      return (
        <div key={g.seat} className="gx-card-row gx-card-score" role="row" style={{ ...clubVars(g.club), ...(tones ? { ['--tone' as string]: tones[gi] } : {}) }}>
          <span role="rowheader" className="gx-card-nm">
            <i aria-hidden="true" />
            <span>{g.name}</span>
          </span>
          {Array.from({ length: holes }, (_, i) => {
            const d = row[i];
            return (
              <span key={i} role="cell" className={cn(i === cur && 'is-cur')}>
                {d != null && <b className={cn('gx-mark', markOf(d))}>{PAR + d}</b>}
              </span>
            );
          })}
          <span role="cell" className="gx-card-tot">
            {done.length ? toParLabel(done.reduce((s, v) => s + v, 0)) : ''}
          </span>
        </div>
      );
    })}
  </div>
);
