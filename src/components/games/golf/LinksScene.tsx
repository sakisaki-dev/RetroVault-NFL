import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import GameSprite from '../../GameSprite';
import { useFieldArt, useFieldArtPalette, type FieldPalette } from '@/components/teamlab/fieldArt';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { findNFLTeam } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { reducedMotion } from '@/utils/motion';

/**
 * The hole flyover, drawn the way 16-bit golf games drew theirs (a "mode 7" floor): the game's own field, goal line
 * to goal line and painted in the hole's club colours, is laid into a canvas in perspective, one screen row at a
 * time, with the tee box at the near end, the pin on the far goal line, the end zone past it and the crowd behind.
 * A canvas rather than CSS 3D: the same picture in every browser, drawn once per hole and size, nothing to composite.
 *
 * Every pick is a shot: the ball flies up the field by his share of the target (Web Animations, transform only),
 * a tracer arc stays on the turf, and he stands where it landed (a tap opens his quick look).
 * Yards: the target is 100 yards; the end zone runs to 110 (past it is out of bounds), the tee box sits at -6.
 */
const NEAR = 6; // tee box yards before the first goal line
const FAR = 114; // the back wall past the end zone
const ACROSS = 23.7; // the field art is 237 px across for 1000 px (100 yards): 23.7 yards across in its units
const PX = 10; // strip pixels per yard
const LANES = [-0.28, 0.26, -0.13, 0.12, -0.36].map((l) => l * ACROSS);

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
export interface SceneLook {
  club: string;
  college: { name: string; c?: string | null; a?: string | null } | null;
}

const hex = (h?: string | null, fb = '#1d2a55') => (h ? `#${h.replace('#', '')}` : fb);
const clampY = (y: number) => Math.max(-NEAR + 0.5, Math.min(FAR - 1, y));

/** The camera: a ground point (yards up the field, across) to the screen, plus its scale against the tee */
const camera = (w: number, h: number) => {
  const yH = -0.55 * h; // horizon, above the frame: the camera looks down the hole
  const yFar = 0.27 * h; // the back wall meets the crowd
  const z0 = ((yFar - yH) * (FAR + NEAR)) / (h - yFar);
  const k = (h - yH) * z0;
  const near = Math.min(w * 0.8, 340); // the tee end's width on screen
  const f = (near * z0) / ACROSS;
  const cx = w / 2;
  const at = (yards: number, u = 0) => {
    const z = yards + NEAR + z0;
    return { x: cx + (f * u) / z, y: yH + k / z, s: z0 / z };
  };
  /** the ground yard under a screen row (null above the field) */
  const rowYards = (y: number) => {
    if (y <= yH) return null;
    const yards = k / (y - yH) - z0 - NEAR;
    return yards > FAR ? null : yards;
  };
  return { at, rowYards, f, z0, cx, yH, k };
};

/** The hole as one long strip, 23.7 yards across by 120 long (tee, field, end zone, back wall), 10 px a yard */
const buildStrip = (field: HTMLImageElement | null, c1: string, c2: string, zone: string): HTMLCanvasElement => {
  const s = document.createElement('canvas');
  const W = Math.round(ACROSS * PX);
  s.width = W;
  s.height = (FAR + NEAR) * PX;
  const g = s.getContext('2d');
  if (!g) return s;
  g.imageSmoothingEnabled = false;
  const row = (yards: number) => s.height - (yards + NEAR) * PX; // y = 0 is the far end
  // back wall
  g.fillStyle = '#163a1b';
  g.fillRect(0, 0, W, row(110));
  // end zone, with the name across it, reading toward the camera
  g.fillStyle = c1;
  g.fillRect(0, row(110), W, 10 * PX);
  g.fillStyle = '#fff';
  g.fillRect(0, row(110), W, 3);
  g.fillRect(0, row(100) - 3, W, 3);
  g.fillStyle = c2;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  let size = 64;
  g.font = `italic 800 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  const tw = g.measureText(zone.toUpperCase()).width;
  if (tw > W * 0.86) size = Math.floor((size * W * 0.86) / tw);
  g.font = `italic 800 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
  g.fillText(zone.toUpperCase(), W / 2, row(105));
  // the field: the game's art turned to run up the strip, or painted stripes without it
  if (field) {
    g.save();
    g.translate(0, row(0));
    g.rotate(-Math.PI / 2);
    g.drawImage(field, 0, 0, field.width, field.height, 0, 0, 100 * PX, W);
    g.restore();
  } else {
    for (let y = 0; y < 100; y += 5) {
      g.fillStyle = (y / 5) % 2 ? '#24702f' : '#2a7a37';
      g.fillRect(0, row(y + 5), W, 5 * PX);
    }
    g.fillStyle = '#ffffffcc';
    for (let y = 0; y <= 100; y += 10) g.fillRect(6, row(y) - 2, W - 12, 3);
    g.fillRect(6, row(100), 3, 100 * PX);
    g.fillRect(W - 9, row(100), 3, 100 * PX);
  }
  // tee box
  g.fillStyle = c1;
  g.fillRect(0, row(0), W, NEAR * PX);
  g.fillStyle = c2;
  g.fillRect(W * 0.3, row(-2.6), W * 0.4, 4);
  g.fillStyle = '#fff';
  g.fillRect(0, row(0), W, 3);
  return s;
};

const LinksScene = forwardRef<
  SceneHandle,
  { look: SceneLook; shots: Shot[]; landed: number; holeNo: number; holed?: boolean; done?: boolean; label: string }
>(({ look, shots, landed, holeNo, holed, done, label }, ref) => {
  const team = findNFLTeam(look.club);
  const palette: FieldPalette | null = look.college ? { primary: hex(look.college.c), secondary: hex(look.college.a, '#ffffff'), trim: '#ffffff' } : null;
  const clubArt = useFieldArt(look.club, 'night', false, true);
  const colArt = useFieldArtPalette(`golf:${look.college?.name ?? ''}`, palette, 'night');
  const crowd = (look.college ? colArt.crowd : null) ?? clubArt.crowd;
  const stands = (look.college ? colArt.stands : null) ?? clubArt.stands;
  const c1 = look.college ? hex(look.college.c) : team ? `hsl(${team.primaryColor})` : '#1d2a55';
  const c2 = look.college ? hex(look.college.a, '#ffffff') : team ? `hsl(${team.secondaryColor})` : '#ffc83d';
  const zoneName = look.college ? look.college.name : team?.name ?? look.club;

  const box = useRef<HTMLDivElement>(null);
  const cam = useRef<HTMLDivElement>(null);
  const floor = useRef<HTMLCanvasElement>(null);
  const trails = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 360 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize((o) => (o.w === el.clientWidth && o.h === el.clientHeight ? o : { w: el.clientWidth || 360, h: el.clientHeight || 360 }));
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);
  const view = useMemo(() => camera(size.w, size.h), [size]);

  // ---- the floor: field art into a strip, then the strip into the frame row by row
  const [field, setField] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!clubArt.turf) return setField(null);
    const img = new Image();
    img.onload = () => setField(img);
    img.src = clubArt.turf;
  }, [clubArt.turf]);
  const [fontsIn, setFontsIn] = useState(false);
  useEffect(() => {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts) return setFontsIn(true);
    fonts.load('italic 800 40px "Barlow Condensed"').finally(() => setFontsIn(true));
  }, []);
  useLayoutEffect(() => {
    const cv = floor.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    g.imageSmoothingEnabled = false;
    const strip = buildStrip(field, c1, c2, zoneName);
    const W = strip.width;
    for (let yd = 0; yd < cv.height; yd++) {
      const y = (yd + 0.5) / dpr;
      const yards = view.rowYards(y);
      if (yards == null) continue;
      const z = yards + NEAR + view.z0;
      const half = (view.f * ACROSS) / 2 / z;
      // grass either side, mown in 5-yard bands, darker toward the stands
      g.fillStyle = Math.floor((yards + 60) / 5) % 2 ? '#1b4d22' : '#1f5726';
      g.fillRect(0, yd, cv.width, 1);
      const r = Math.min(strip.height - 1, Math.max(0, Math.floor(strip.height - (yards + NEAR) * PX)));
      const x0 = (view.cx - half) * dpr;
      g.drawImage(strip, 0, r, W, 1, Math.round(x0), yd, Math.round(half * 2 * dpr), 1);
      // the white sideline border
      g.fillStyle = '#e9eefc';
      g.fillRect(Math.round(x0) - Math.max(1, Math.round(dpr * 2 * (view.z0 / z))), yd, Math.max(1, Math.round(dpr * 2 * (view.z0 / z))), 1);
      g.fillRect(Math.round(x0 + half * 2 * dpr), yd, Math.max(1, Math.round(dpr * 2 * (view.z0 / z))), 1);
    }
    // haze toward the far end
    const haze = g.createLinearGradient(0, view.at(FAR).y * dpr, 0, view.at(40).y * dpr);
    haze.addColorStop(0, '#0b102055');
    haze.addColorStop(1, '#0b102000');
    g.fillStyle = haze;
    g.fillRect(0, view.at(FAR).y * dpr, cv.width, (view.at(40).y - view.at(FAR).y) * dpr);
  }, [view, size, field, c1, c2, zoneName, fontsIn]);

  // ---- shot geometry
  const laneOf = (i: number, cupShot: boolean) => (cupShot ? 0 : LANES[i % LANES.length]);
  const arc = (from: number, to: number, u0: number, u1: number, steps = 18) => {
    const dist = Math.abs(to - from);
    const H = 3 + Math.min(16, dist * 0.22); // apex in yards of height
    return Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const e = 1 - (1 - t) ** 1.6;
      const yards = clampY(from + (to - from) * e);
      const p = view.at(yards, u0 + (u1 - u0) * e);
      const lift = 4 * t * (1 - t) * H * PX * 0.42 * p.s;
      return { x: p.x, y: p.y - lift, gy: p.y, s: p.s };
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
  // tracer arcs for the shots that have landed (redrawn on resize / hole change)
  useLayoutEffect(() => {
    const c = prep(trails.current);
    if (!c) return;
    let from = 0;
    shots.slice(0, landed).forEach((s, i) => {
      const cupShot = !!holed && i === landed - 1;
      drawArc(c.g, arc(from, s.at, i ? laneOf(i - 1, false) : 0, laneOf(i, cupShot)), c.dpr, 0.55);
      from = s.at;
    });
    // the ball rests where the last shot landed
    const last = shots[landed - 1];
    const p = view.at(clampY(last?.at ?? 0), landed ? laneOf(landed - 1, !!holed) : 0);
    const t = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) scale(${p.s.toFixed(3)})`;
    ball.current?.getAnimations().forEach((a) => a.cancel());
    shadow.current?.getAnimations().forEach((a) => a.cancel());
    if (ball.current) {
      ball.current.style.transform = t;
      ball.current.style.opacity = holed && landed ? '0' : '1';
    }
    if (shadow.current) {
      shadow.current.style.transform = t;
      shadow.current.style.opacity = holed && landed ? '0' : '1';
    }
    const l = live.current;
    if (l) l.getContext('2d')?.clearRect(0, 0, l.width, l.height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, holeNo, landed, holed, shots.length === 0]);

  useImperativeHandle(ref, () => ({
    fly: (from, to, i, cupShot) =>
      new Promise<void>((resolve) => {
        const b = ball.current;
        const s = shadow.current;
        const pts = arc(from, to, i ? laneOf(i - 1, false) : 0, laneOf(i, cupShot));
        const end = pts[pts.length - 1];
        const tf = (x: number, y: number, sc: number) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${sc.toFixed(3)})`;
        if (!b || !s || reducedMotion()) {
          if (b) b.style.transform = tf(end.x, end.y, end.s);
          if (s) s.style.transform = tf(end.x, end.gy, end.s);
          resolve();
          return;
        }
        const dist = Math.abs(to - from);
        const dur = Math.round(700 + Math.min(650, dist * 9));
        const opt: KeyframeAnimationOptions = { duration: dur, easing: 'linear', fill: 'forwards' };
        b.style.opacity = '1';
        s.style.opacity = '1';
        b.animate(pts.map((p) => ({ transform: `${tf(p.x, p.y, p.s)} rotate(${Math.round((p.y - pts[0].y) * -2)}deg)` })), opt);
        s.animate(pts.map((p) => ({ transform: tf(p.x, p.gy, p.s) })), opt);
        // the tracer draws itself in under the ball (a fresh canvas fading up: opacity only)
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
      if (kind === 'hit') c.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.04)', offset: 0.25 }, { transform: 'scale(1)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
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
    ...(crowd ? { '--gx-crowd': `url(${crowd})` } : {}),
    ...(stands ? { '--gx-stands': `url(${stands})` } : {}),
  } as CSSProperties;
  const pin = view.at(100, 0);
  const place = (p: { x: number; y: number; s: number }, z: number): CSSProperties => ({
    transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`,
    zIndex: z,
    ['--s' as string]: p.s.toFixed(3),
  });

  return (
    <div ref={box} className={cn('gx-scene', crowd && 'has-art', done && 'is-done')} style={style} role="img" aria-label={label}>
      <div className="gx-sky" aria-hidden="true" />
      <div className="gx-stands" aria-hidden="true" />
      <div className="gx-crowd" aria-hidden="true" />
      <div ref={cam} className="gx-cam">
        <canvas ref={floor} className="gx-floor" aria-hidden="true" />
        <canvas ref={trails} className="gx-trails" aria-hidden="true" />
        <canvas ref={live} className="gx-trails" aria-hidden="true" />
        {/* the cup and the pin on the far goal line */}
        <div className="gx-at gx-cup" style={place(pin, 2)} aria-hidden="true" />
        <div className="gx-at gx-pin" style={place(pin, 3)} aria-hidden="true">
          <span className="gx-pin-pole" />
          <span className="gx-pin-flag">
            <b>{holeNo}</b>
          </span>
        </div>
        {/* where each shot landed: the player who hit it */}
        {shots.slice(0, landed).map((s, i) => {
          const p = view.at(clampY(s.at), laneOf(i, false));
          return (
            <div key={`${s.player.name}-${i}`} className="gx-at gx-man" style={place(p, 100 + Math.round(p.s * 100))}>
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
});
LinksScene.displayName = 'LinksScene';
export default LinksScene;
