import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import GameSprite from '../../GameSprite';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { findNFLTeam } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { reducedMotion } from '@/utils/motion';

/**
 * The hole, side-on: the game's own field (goal line to goal line, painted in a club's colours) runs left to right under
 * the painted crowd, with the tee box at the left goal line, the pin on the right one, the end zone past it and the
 * out-of-bounds wall beyond. Drawn into a canvas one screen row at a time with a slight camera tilt (the far sideline
 * a little narrower), so it is the same picture in every browser and nothing composites in 3D.
 *
 * Yards: the target is the 100-yard goal line; the end zone runs to 110 (past it is out of bounds), the tee box at -6.
 * Up to four balls (one per golfer in a match), each with its own tracer colour; `men` stand where they landed. Every
 * flight is a Web Animation with literal transforms, started before any React render.
 */
const NEAR = 6;
const FAR = 114;
const SPAN = FAR + NEAR;
const PX = 10; // strip pixels per yard (the field art is 1000 px for 100 yards, 237 px across)
const ACROSS_PX = 237;
const SHRINK = 0.84; // the far sideline's width against the near one
const BALLS = 4;

export interface Man {
  id: string;
  player: Player;
  yards: number;
  /** across the field: 0 near sideline .. 1 far */
  lane: number;
  tag?: string;
  /** the tag's colour (the golfer's club) */
  tone?: string;
  celebrate?: boolean;
}
export interface FlyOpts {
  tone: string;
  dur?: number;
  /** drops into the cup at the end */
  cup?: boolean;
}
export interface SceneHandle {
  fly: (ball: number, from: number, to: number, lane0: number, lane1: number, o: FlyOpts) => Promise<void>;
  /** sets a ball at rest (or hides it) */
  place: (ball: number, yards: number | null, lane?: number) => void;
  /** wipes the tracers and hides every ball */
  clear: () => void;
  /** a camera punch (landed / holed) or a shake (out of bounds) */
  punch: (kind: 'hit' | 'bust') => void;
  /** the camera leans in on the pin for a tense shot, then back out */
  lean: (on: boolean) => void;
}

const clampY = (y: number) => Math.max(-NEAR + 0.5, Math.min(FAR - 0.8, y));

/** The camera: a ground point (yards along, `a` across: 0 near sideline, 1 far) to the screen, with its scale */
const camera = (w: number, h: number) => {
  const yTop = Math.round(h * 0.36);
  const yBot = h - 10;
  const zf = 1 / SHRINK;
  const ppy = w / SPAN;
  const at = (yards: number, a = 0.5) => {
    const z = 1 + a * (zf - 1);
    const t = (1 / z - 1 / zf) / (1 - 1 / zf);
    return { x: w / 2 + ((yards - (FAR - NEAR) / 2) * ppy) / z, y: yTop + t * (yBot - yTop), s: 1 / z };
  };
  const rowAcross = (y: number) => {
    if (y < yTop || y > yBot) return null;
    const t = (y - yTop) / (yBot - yTop);
    const invz = 1 / zf + t * (1 - 1 / zf);
    return (1 / invz - 1) / (zf - 1);
  };
  return { at, rowAcross, ppy, yTop, yBot };
};

/** The hole as one strip, 120 yards long by the field's width: tee box, field, end zone, wall (10 px a yard) */
const buildStrip = (field: HTMLImageElement | null, c1: string, c2: string, zone: string): HTMLCanvasElement => {
  const s = document.createElement('canvas');
  s.width = SPAN * PX;
  s.height = ACROSS_PX;
  const g = s.getContext('2d');
  if (!g) return s;
  const x = (yards: number) => (yards + NEAR) * PX;
  if (field) g.drawImage(field, 0, 0, field.width, field.height, x(0), 0, 100 * PX, ACROSS_PX);
  else {
    for (let y = 0; y < 100; y += 5) {
      g.fillStyle = (y / 5) % 2 ? '#24702f' : '#2a7a37';
      g.fillRect(x(y), 0, 5 * PX, ACROSS_PX);
    }
    g.fillStyle = '#ffffffcc';
    for (let y = 0; y <= 100; y += 10) g.fillRect(x(y) - 1, 8, 3, ACROSS_PX - 16);
  }
  g.fillStyle = c1;
  g.fillRect(0, 0, x(0), ACROSS_PX);
  g.fillRect(x(100), 0, 10 * PX, ACROSS_PX);
  g.fillStyle = '#fff';
  g.fillRect(x(0) - 2, 0, 3, ACROSS_PX);
  g.fillRect(x(100) - 1, 0, 3, ACROSS_PX);
  g.fillRect(x(110) - 2, 0, 3, ACROSS_PX);
  g.fillStyle = c2;
  g.fillRect(x(-3) - 2, ACROSS_PX * 0.38, 4, ACROSS_PX * 0.24);
  g.save();
  g.translate(x(105), ACROSS_PX / 2);
  g.rotate(-Math.PI / 2);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 74;
  g.font = `italic 800 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const tw = g.measureText(zone.toUpperCase()).width;
  if (tw > ACROSS_PX * 0.9) size = Math.floor((size * ACROSS_PX * 0.9) / tw);
  g.font = `italic 800 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.fillStyle = c2;
  g.fillText(zone.toUpperCase(), 0, 4);
  g.restore();
  g.fillStyle = '#163a1b';
  g.fillRect(x(110) + 1, 0, s.width - x(110), ACROSS_PX);
  // the green: a lighter cut within 5% of the pin, lighter still within 2%
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(x(95), 0, 10 * PX, ACROSS_PX);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(x(98), 0, 4 * PX, ACROSS_PX);
  return s;
};

const tf = (x: number, y: number, sc: number) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${sc.toFixed(3)})`;

const LinksScene = forwardRef<
  SceneHandle,
  { club: string; holeNo: number; label: string; men?: Man[]; tee?: ReactNode; roar?: boolean; dim?: boolean; className?: string; children?: ReactNode }
>(({ club, holeNo, label, men = [], tee, roar, dim, className, children }, ref) => {
  const team = findNFLTeam(club);
  const art = useFieldArt(club, 'night', false, true);
  const c1 = team ? `hsl(${team.primaryColor})` : '#1d2a55';
  const c2 = team ? `hsl(${team.secondaryColor})` : '#ffc83d';
  const zoneName = team?.name ?? club;

  const box = useRef<HTMLDivElement>(null);
  const cam = useRef<HTMLDivElement>(null);
  const floor = useRef<HTMLCanvasElement>(null);
  const trails = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const balls = useRef<(HTMLDivElement | null)[]>([]);
  const shadows = useRef<(HTMLDivElement | null)[]>([]);
  const [size, setSize] = useState({ w: 360, h: 270 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth || 360, h: el.clientHeight || 270 }));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  const view = useMemo(() => camera(size.w, size.h), [size]);
  const fig = Math.max(0.6, Math.min(1, size.w / 700));
  const viewRef = useRef(view);
  viewRef.current = view;
  const figRef = useRef(fig);
  figRef.current = fig;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const [field, setField] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!art.turf) return setField(null);
    const img = new Image();
    img.onload = () => setField(img);
    img.src = art.turf;
  }, [art.turf]);
  const [fontsIn, setFontsIn] = useState(false);
  useEffect(() => {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) return setFontsIn(true);
    fonts.load('italic 800 40px "Barlow Condensed"').finally(() => setFontsIn(true));
  }, []);

  // ---- the floor, row by row
  useLayoutEffect(() => {
    const cv = floor.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    const strip = buildStrip(field, c1, c2, zoneName);
    g.imageSmoothingEnabled = view.ppy * dpr < PX;
    g.imageSmoothingQuality = 'high';
    const y0 = Math.floor((view.yTop - 12) * dpr);
    for (let yd = Math.max(0, y0); yd < cv.height; yd++) {
      const y = (yd + 0.5) / dpr;
      const a = view.rowAcross(y);
      g.fillStyle = Math.floor(y / 9) % 2 ? '#1b4d22' : '#1f5726';
      g.fillRect(0, yd, cv.width, 1);
      if (a == null) continue;
      const left = view.at(-NEAR, a);
      const right = view.at(FAR, a);
      const r = Math.min(ACROSS_PX - 1, Math.max(0, Math.floor((1 - a) * ACROSS_PX)));
      g.drawImage(strip, 0, r, strip.width, 1, left.x * dpr, yd, (right.x - left.x) * dpr, 1);
    }
    const chalk = (a: number) => {
      const l = view.at(-NEAR, a);
      const rr = view.at(FAR, a);
      g.fillStyle = '#e9eefc';
      g.fillRect(l.x * dpr, l.y * dpr - dpr, (rr.x - l.x) * dpr, 2 * dpr);
    };
    chalk(1);
    chalk(0);
  }, [view, size, field, c1, c2, zoneName, fontsIn]);

  // tracers are kept as data so a resize redraws them
  const arcs = useRef<{ from: number; to: number; l0: number; l1: number; tone: string }[]>([]);
  const arcPts = (from: number, to: number, a0: number, a1: number, steps = 22) => {
    const v = viewRef.current;
    const p0 = v.at(clampY(from), a0);
    const p1 = v.at(clampY(to), a1);
    const H = 16 + Math.min(96, Math.abs(p1.x - p0.x) * 0.45);
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const p = v.at(clampY(from + (to - from) * t), a0 + (a1 - a0) * t);
      return { x: p.x, y: p.y - 4 * t * (1 - t) * H, gy: p.y, s: p.s };
    });
  };
  const stroke = (g: CanvasRenderingContext2D, pts: { x: number; y: number }[], dpr: number, tone: string, alpha: number) => {
    g.save();
    g.globalAlpha = alpha;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = '#000';
    g.lineWidth = 4.5 * dpr;
    g.globalAlpha = alpha * 0.45;
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p.x * dpr, p.y * dpr) : g.moveTo(p.x * dpr, p.y * dpr)));
    g.stroke();
    g.globalAlpha = alpha;
    g.strokeStyle = tone;
    g.lineWidth = 2.5 * dpr;
    g.stroke();
    g.restore();
  };
  const prep = (cv: HTMLCanvasElement | null, keep = false) => {
    if (!cv) return null;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(sizeRef.current.w * dpr);
    const h = Math.round(sizeRef.current.h * dpr);
    if (!keep || cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const g = cv.getContext('2d');
    return g ? { g, dpr } : null;
  };
  const redrawTrails = () => {
    const c = prep(trails.current);
    if (!c) return;
    arcs.current.forEach((a) => stroke(c.g, arcPts(a.from, a.to, a.l0, a.l1), c.dpr, a.tone, 0.6));
  };
  // ball rest spots, so a resize puts them back
  const rest = useRef<({ y: number; l: number } | null)[]>(Array(BALLS).fill(null));
  const setBall = (i: number) => {
    const b = balls.current[i];
    const s = shadows.current[i];
    const r = rest.current[i];
    b?.getAnimations().forEach((a) => a.cancel());
    s?.getAnimations().forEach((a) => a.cancel());
    for (const el of [b, s]) {
      if (!el) continue;
      if (!r) {
        el.style.opacity = '0';
        continue;
      }
      const p = viewRef.current.at(clampY(r.y), r.l);
      el.style.transform = tf(p.x, p.y, p.s * figRef.current);
      el.style.opacity = '1';
    }
  };
  useLayoutEffect(() => {
    redrawTrails();
    for (let i = 0; i < BALLS; i++) setBall(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, fig]);

  useImperativeHandle(ref, () => ({
    fly: (i, from, to, l0, l1, o) =>
      new Promise<void>((resolve) => {
        const b = balls.current[i];
        const s = shadows.current[i];
        const pts = arcPts(from, to, l0, l1);
        const end = pts[pts.length - 1];
        const fg = figRef.current;
        const land = () => {
          arcs.current.push({ from, to, l0, l1, tone: o.tone });
          const c = prep(trails.current, true);
          if (c) stroke(c.g, pts, c.dpr, o.tone, 0.6);
          const l = live.current;
          if (l) {
            l.getAnimations().forEach((a) => a.cancel());
            l.style.opacity = '0';
          }
          rest.current[i] = o.cup ? null : { y: to, l: l1 };
          resolve();
        };
        if (b) b.style.setProperty('--tone', o.tone);
        if (!b || !s || reducedMotion()) {
          land();
          setBall(i);
          return;
        }
        const dur = o.dur ?? Math.round(650 + Math.min(600, Math.abs(end.x - pts[0].x) * 2));
        const opt: KeyframeAnimationOptions = { duration: dur, easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'forwards' };
        b.getAnimations().forEach((a) => a.cancel());
        s.getAnimations().forEach((a) => a.cancel());
        b.style.opacity = '1';
        s.style.opacity = '1';
        b.animate(
          pts.map((p, k) => ({ transform: `${tf(p.x, p.y, p.s * fg)} rotate(${k * 24}deg)` })),
          opt,
        );
        s.animate(pts.map((p) => ({ transform: tf(p.x, p.gy, p.s * fg) })), opt);
        const c = prep(live.current);
        if (c && live.current) {
          stroke(c.g, pts, c.dpr, o.tone, 0.95);
          live.current.animate([{ opacity: 0 }, { opacity: 1, offset: 0.6 }, { opacity: 1 }], { duration: dur, fill: 'forwards' });
        }
        if (o.cup) {
          b.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.92 }, { opacity: 0 }], { duration: dur + 160, fill: 'forwards', composite: 'replace' });
        }
        window.setTimeout(land, dur);
      }),
    place: (i, yards, lane = 0.5) => {
      rest.current[i] = yards == null ? null : { y: yards, l: lane };
      setBall(i);
    },
    clear: () => {
      arcs.current = [];
      rest.current = Array(BALLS).fill(null);
      redrawTrails();
      for (let i = 0; i < BALLS; i++) setBall(i);
      const l = live.current;
      if (l) l.style.opacity = '0';
    },
    punch: (kind) => {
      const c = box.current;
      if (!c || reducedMotion()) return;
      if (kind === 'hit') c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)', offset: 0.25 }, { transform: 'scale(1)' }], { duration: 480, easing: 'cubic-bezier(.2,.8,.2,1)' });
      else
        c.animate(
          [{ transform: 'translateX(0px)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(9px)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0px)' }],
          { duration: 460, easing: 'ease-out' },
        );
    },
    lean: (on) => {
      const c = cam.current;
      if (!c || reducedMotion()) return;
      const pin = viewRef.current.at(100, 0.5);
      c.style.transformOrigin = `${pin.x.toFixed(0)}px ${pin.y.toFixed(0)}px`;
      c.getAnimations().forEach((a) => a.cancel());
      if (on) c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.14)' }], { duration: 900, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'forwards' });
      else c.animate([{ transform: 'scale(1.14)' }, { transform: 'scale(1)' }], { duration: 500, easing: 'cubic-bezier(.3,.7,.3,1)' });
    },
  }));

  const style = {
    '--gx-c1': c1,
    '--gx-c2': c2,
    '--gx-fig': fig.toFixed(3),
    ...(art.crowd ? { '--gx-crowd': `url(${art.crowd})` } : {}),
    ...(art.stands ? { '--gx-stands': `url(${art.stands})` } : {}),
  } as CSSProperties;
  const pin = view.at(100, 0.5);
  const teeAt = view.at(-2.5, 0.4);
  const place = (p: { x: number; y: number; s: number }, z: number): CSSProperties => ({
    transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`,
    zIndex: z,
    ['--s' as string]: (p.s * fig).toFixed(3),
  });

  return (
    <div ref={box} className={cn('gx-scene', art.crowd && 'has-art', roar && 'is-roar', dim && 'is-dim', className)} style={style} role="img" aria-label={label}>
      <div className="gx-sky" aria-hidden="true" />
      <div className="gx-stands" aria-hidden="true" />
      <div className="gx-crowd" aria-hidden="true">
        <i />
      </div>
      <div ref={cam} className="gx-cam">
        <canvas ref={floor} className="gx-floor" aria-hidden="true" />
        <canvas ref={trails} className="gx-trails" aria-hidden="true" />
        <canvas ref={live} className="gx-trails" style={{ opacity: 0 }} aria-hidden="true" />
        <div className="gx-at gx-cup" style={place(pin, 2)} aria-hidden="true" />
        <div className="gx-at gx-pin" style={place(pin, 50)} aria-hidden="true">
          <span className="gx-pin-pole" />
          <span className="gx-pin-flag">
            <b>{holeNo}</b>
          </span>
        </div>
        {tee && (
          <div className="gx-at gx-tee" style={place(teeAt, 90)} aria-hidden="true">
            <span className="gx-man-fig">{tee}</span>
          </div>
        )}
        {men.map((m) => {
          const p = view.at(clampY(m.yards), m.lane);
          return (
            <div key={m.id} className="gx-at gx-man" style={{ ...place(p, 100 + Math.round(p.y)), ...(m.tone ? { ['--tone' as string]: m.tone } : {}) }}>
              <button
                type="button"
                className="gx-man-hit"
                aria-label={`${displayName(m.player.name)}, quick look`}
                data-player-key={`${m.player.position}:${m.player.name}`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  openPlayerPeek(`${m.player.position}:${m.player.name}`, r.left + r.width / 2, r.top + r.height / 2);
                }}
              >
                <span className="gx-man-fig">
                  <GameSprite player={m.player} team={bannerTeamOf(m.player)} kind="figure" size="s" action={m.celebrate ? 'celebrate' : 'idle'} hoverName={false} eager />
                </span>
                {m.tag && <span className="gx-man-tag">{m.tag}</span>}
              </button>
            </div>
          );
        })}
        {Array.from({ length: BALLS }, (_, i) => (
          <div
            key={`s${i}`}
            ref={(el) => {
              shadows.current[i] = el;
            }}
            className="gx-shadow"
            style={{ opacity: 0 }}
            aria-hidden="true"
          />
        ))}
        {Array.from({ length: BALLS }, (_, i) => (
          <div
            key={`b${i}`}
            ref={(el) => {
              balls.current[i] = el;
            }}
            className="gx-ball"
            style={{ opacity: 0 }}
            aria-hidden="true"
          >
            <i />
          </div>
        ))}
      </div>
      <div className="gx-vignette" aria-hidden="true" />
      {children}
    </div>
  );
});
LinksScene.displayName = 'LinksScene';
export default LinksScene;
