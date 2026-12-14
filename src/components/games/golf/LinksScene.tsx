import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
 * The hole, side-on: the game's own field (goal line to goal line, painted in the hole's club colours) runs left to
 * right under the painted crowd, with the tee box at the left goal line, the pin on the right one, the end zone past
 * it and the out-of-bounds wall beyond. Drawn into a canvas one screen row at a time with a slight camera tilt (the
 * far sideline a little narrower), so it is the same picture in every browser and nothing composites in 3D.
 *
 * Every pick is a shot: the ball flies left to right by his share of the target (Web Animations, transform only), a
 * tracer arc stays on the turf, and he stands where it landed (a tap opens his quick look).
 * Yards: the target is the 100-yard goal line; the end zone runs to 110 (past it is out of bounds), the tee box at -6.
 */
const NEAR = 6; // tee box yards before the first goal line
const FAR = 114; // the out-of-bounds wall past the end zone
const SPAN = FAR + NEAR;
const PX = 10; // strip pixels per yard (the field art is 1000 px for 100 yards, 237 px across)
const ACROSS_PX = 237;
const SHRINK = 0.84; // the far sideline's width against the near one
const LANES = [0.3, 0.68, 0.42, 0.58, 0.5];

export interface Shot {
  player: Player;
  /** his number on the hole */
  n: number;
  /** running yards after the shot */
  at: number;
}
export interface SceneHandle {
  /** Flies the ball from one spot to the next; resolves when it lands. `cup` drops it in the hole. */
  fly: (from: number, to: number, shot: number, cup: boolean) => Promise<void>;
  /** A camera punch (landed / holed) or a shake (out of bounds) */
  punch: (kind: 'hit' | 'bust') => void;
}

const clampY = (y: number) => Math.max(-NEAR + 0.5, Math.min(FAR - 0.5, y));

/** The camera: a ground point (yards along, `a` across: 0 near sideline, 1 far) to the screen, with its scale */
const camera = (w: number, h: number) => {
  const yTop = Math.round(h * 0.36); // far sideline, just under the crowd
  const yBot = h - 10; // near sideline
  const zf = 1 / SHRINK;
  const ppy = w / SPAN; // pixels a yard on the near sideline
  const at = (yards: number, a = 0.5) => {
    const z = 1 + a * (zf - 1);
    const t = (1 / z - 1 / zf) / (1 - 1 / zf); // 0 far .. 1 near
    return { x: w / 2 + ((yards - (FAR - NEAR) / 2) * ppy) / z, y: yTop + t * (yBot - yTop), s: 1 / z };
  };
  /** across (0 near .. 1 far) under a screen row, or null off the field */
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
  // field
  if (field) g.drawImage(field, 0, 0, field.width, field.height, x(0), 0, 100 * PX, ACROSS_PX);
  else {
    for (let y = 0; y < 100; y += 5) {
      g.fillStyle = (y / 5) % 2 ? '#24702f' : '#2a7a37';
      g.fillRect(x(y), 0, 5 * PX, ACROSS_PX);
    }
    g.fillStyle = '#ffffffcc';
    for (let y = 0; y <= 100; y += 10) g.fillRect(x(y) - 1, 8, 3, ACROSS_PX - 16);
    g.fillRect(x(0), 8, 100 * PX, 3);
    g.fillRect(x(0), ACROSS_PX - 11, 100 * PX, 3);
  }
  // tee box (the near end zone) and the end zone past the pin, in club colours
  g.fillStyle = c1;
  g.fillRect(0, 0, x(0), ACROSS_PX);
  g.fillRect(x(100), 0, 10 * PX, ACROSS_PX);
  g.fillStyle = '#fff';
  g.fillRect(x(0) - 2, 0, 3, ACROSS_PX);
  g.fillRect(x(100) - 1, 0, 3, ACROSS_PX);
  g.fillRect(x(110) - 2, 0, 3, ACROSS_PX);
  g.fillStyle = c2;
  g.fillRect(x(-3) - 2, ACROSS_PX * 0.38, 4, ACROSS_PX * 0.24);
  // the end zone's name, running up the zone like a painted end zone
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
  // the wall past the end zone
  g.fillStyle = '#163a1b';
  g.fillRect(x(110) + 1, 0, s.width - x(110), ACROSS_PX);
  // the green: a lighter cut within 5% of the pin, lighter still within 2%
  g.fillStyle = 'rgba(255,255,255,0.10)';
  g.fillRect(x(95), 0, 10 * PX, ACROSS_PX);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(x(98), 0, 4 * PX, ACROSS_PX);
  return s;
};

const LinksScene = forwardRef<SceneHandle, { club: string; shots: Shot[]; landed: number; holeNo: number; holed?: boolean; done?: boolean; label: string }>(
  ({ club, shots, landed, holeNo, holed, done, label }, ref) => {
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
    const ball = useRef<HTMLDivElement>(null);
    const shadow = useRef<HTMLDivElement>(null);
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
    // sprites shrink on a phone-width field
    const fig = Math.max(0.6, Math.min(1, size.w / 700));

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
      // the strip is shrunk to a phone's width: smooth it so yard lines don't drop out
      g.imageSmoothingEnabled = view.ppy * dpr < PX;
      g.imageSmoothingQuality = 'high';
      const y0 = Math.floor((view.yTop - 12) * dpr);
      for (let yd = Math.max(0, y0); yd < cv.height; yd++) {
        const y = (yd + 0.5) / dpr;
        const a = view.rowAcross(y);
        // grass beyond the sidelines, mown in bands
        g.fillStyle = Math.floor(y / 9) % 2 ? '#1b4d22' : '#1f5726';
        g.fillRect(0, yd, cv.width, 1);
        if (a == null) continue;
        const left = view.at(-NEAR, a);
        const right = view.at(FAR, a);
        const r = Math.min(ACROSS_PX - 1, Math.max(0, Math.floor((1 - a) * ACROSS_PX)));
        g.drawImage(strip, 0, r, strip.width, 1, left.x * dpr, yd, (right.x - left.x) * dpr, 1);
      }
      // the sideline chalk
      const chalk = (a: number) => {
        const l = view.at(-NEAR, a);
        const rr = view.at(FAR, a);
        g.fillStyle = '#e9eefc';
        g.fillRect(l.x * dpr, l.y * dpr - dpr, (rr.x - l.x) * dpr, 2 * dpr);
      };
      chalk(1);
      chalk(0);
    }, [view, size, field, c1, c2, zoneName, fontsIn]);

    // ---- shot geometry
    const laneOf = (i: number, cupShot: boolean) => (cupShot ? 0.5 : LANES[i % LANES.length]);
    const arc = (from: number, to: number, a0: number, a1: number, steps = 20) => {
      const p0 = view.at(clampY(from), a0);
      const p1 = view.at(clampY(to), a1);
      const H = 18 + Math.min(90, Math.abs(p1.x - p0.x) * 0.42);
      return Array.from({ length: steps + 1 }, (_, i) => {
        const t = i / steps;
        const p = view.at(clampY(from + (to - from) * t), a0 + (a1 - a0) * t);
        return { x: p.x, y: p.y - 4 * t * (1 - t) * H, gy: p.y, s: p.s };
      });
    };
    const drawArc = (g: CanvasRenderingContext2D, pts: { x: number; y: number }[], dpr: number, alpha: number) => {
      g.save();
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = `rgba(255,255,255,${alpha})`;
      g.shadowColor = c2;
      g.shadowBlur = 8 * dpr;
      g.lineWidth = 2.5 * dpr;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p.x * dpr, p.y * dpr) : g.moveTo(p.x * dpr, p.y * dpr)));
      g.stroke();
      g.restore();
    };
    const prep = (cv: HTMLCanvasElement | null) => {
      if (!cv) return null;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(size.w * dpr);
      cv.height = Math.round(size.h * dpr);
      const g = cv.getContext('2d');
      return g ? { g, dpr } : null;
    };
    const tf = (x: number, y: number, sc: number) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${sc.toFixed(3)})`;

    // tracers for the shots that have landed, and the ball where the last one stopped (redrawn on resize / hole change)
    useLayoutEffect(() => {
      const c = prep(trails.current);
      if (!c) return;
      let from = 0;
      shots.slice(0, landed).forEach((s, i) => {
        drawArc(c.g, arc(from, s.at, i ? laneOf(i - 1, false) : 0.5, laneOf(i, !!holed && i === landed - 1)), c.dpr, 0.5);
        from = s.at;
      });
      const last = shots[landed - 1];
      const p = view.at(clampY(last?.at ?? 0), landed ? laneOf(landed - 1, !!holed) : 0.5);
      ball.current?.getAnimations().forEach((a) => a.cancel());
      shadow.current?.getAnimations().forEach((a) => a.cancel());
      for (const el of [ball.current, shadow.current]) {
        if (!el) continue;
        el.style.transform = tf(p.x, p.y, p.s * fig);
        el.style.opacity = holed && landed ? '0' : '1';
      }
      const l = live.current;
      if (l) l.getContext('2d')?.clearRect(0, 0, l.width, l.height);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, holeNo, landed, holed, shots.length === 0, fig]);

    useImperativeHandle(ref, () => ({
      fly: (from, to, i, cupShot) =>
        new Promise<void>((resolve) => {
          const b = ball.current;
          const s = shadow.current;
          const pts = arc(from, to, i ? laneOf(i - 1, false) : 0.5, laneOf(i, cupShot));
          const end = pts[pts.length - 1];
          if (!b || !s || reducedMotion()) {
            if (b) b.style.transform = tf(end.x, end.y, end.s * fig);
            if (s) s.style.transform = tf(end.x, end.gy, end.s * fig);
            resolve();
            return;
          }
          const dist = Math.abs(end.x - pts[0].x);
          const dur = Math.round(700 + Math.min(650, dist * 2.2));
          const opt: KeyframeAnimationOptions = { duration: dur, easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'forwards' };
          b.style.opacity = '1';
          s.style.opacity = '1';
          b.animate(pts.map((p, k) => ({ transform: `${tf(p.x, p.y, p.s * fig)} rotate(${k * 24}deg)` })), opt);
          s.animate(pts.map((p) => ({ transform: tf(p.x, p.gy, p.s * fig) })), opt);
          const c = prep(live.current);
          if (c && live.current) {
            drawArc(c.g, pts, c.dpr, 0.9);
            live.current.animate([{ opacity: 0 }, { opacity: 1, offset: 0.7 }, { opacity: 0.85 }], { duration: dur, fill: 'forwards' });
          }
          if (cupShot) b.animate([{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: dur + 160, fill: 'forwards' });
          window.setTimeout(resolve, dur);
        }),
      punch: (kind) => {
        const c = cam.current;
        if (!c || reducedMotion()) return;
        if (kind === 'hit') c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.035)', offset: 0.25 }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
        else
          c.animate(
            [{ transform: 'translateX(0px)' }, { transform: 'translateX(-9px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(0px)' }],
            { duration: 420, easing: 'ease-out' },
          );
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
    const place = (p: { x: number; y: number; s: number }, z: number): CSSProperties => ({
      transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`,
      zIndex: z,
      ['--s' as string]: (p.s * fig).toFixed(3),
    });

    return (
      <div ref={box} className={cn('gx-scene', art.crowd && 'has-art', done && 'is-done')} style={style} role="img" aria-label={label}>
        <div className="gx-sky" aria-hidden="true" />
        <div className="gx-stands" aria-hidden="true" />
        <div className="gx-crowd" aria-hidden="true" />
        <div ref={cam} className="gx-cam">
          <canvas ref={floor} className="gx-floor" aria-hidden="true" />
          <canvas ref={trails} className="gx-trails" aria-hidden="true" />
          <canvas ref={live} className="gx-trails" aria-hidden="true" />
          <div className="gx-at gx-cup" style={place(pin, 2)} aria-hidden="true" />
          <div className="gx-at gx-pin" style={place(pin, 50)} aria-hidden="true">
            <span className="gx-pin-pole" />
            <span className="gx-pin-flag">
              <b>{holeNo}</b>
            </span>
          </div>
          {shots.slice(0, landed).map((s, i) => {
            const p = view.at(clampY(s.at), laneOf(i, !!holed && i === landed - 1));
            return (
              <div key={`${s.player.name}-${i}`} className="gx-at gx-man" style={place(p, 100 + Math.round(p.y))}>
                <button
                  type="button"
                  className="gx-man-hit"
                  aria-label={`${displayName(s.player.name)}, quick look`}
                  data-player-key={`${s.player.position}:${s.player.name}`}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    openPlayerPeek(`${s.player.position}:${s.player.name}`, r.left + r.width / 2, r.top + r.height / 2);
                  }}
                >
                  <span className="gx-man-fig">
                    <GameSprite player={s.player} team={bannerTeamOf(s.player)} kind="figure" size="s" action={i === landed - 1 ? 'celebrate' : 'idle'} hoverName={false} />
                  </span>
                  <span className="gx-man-tag">{i + 1}</span>
                </button>
              </div>
            );
          })}
          <div ref={shadow} className="gx-shadow" aria-hidden="true" />
          <div ref={ball} className="gx-ball" aria-hidden="true">
            <i />
          </div>
        </div>
        <div className="gx-vignette" aria-hidden="true" />
      </div>
    );
  },
);
LinksScene.displayName = 'LinksScene';
export default LinksScene;
