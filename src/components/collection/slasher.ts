/**
 * The pack slashers (tear rewards). Slash anywhere across the pack: each move that crosses it adds its x-span to the cut,
 * a least-squares line (slope clamped to ±0.45) is fitted through the points, and once the spans run edge to edge the part
 * above the line comes off. The same Gash geometry cuts the walkout's blank card (and drives the scratch brush's trail).
 *
 * One canvas over the dialog draws the blade's trail (a thick tapered ribbon), the slit each slash leaves with the blade's
 * edge glow, a small pooled set of particles, and the burning / cooling edge of a finished cut. It paints only while
 * something moves or fades, then stops its rAF. Reduced motion / lite mode: a plain line and a plain edge, no particles.
 * Glow is stacked translucent strokes (canvas 'lighter'); there are no CSS filters.
 */
export type SlashKind = 'blade' | 'fire' | 'bolt' | 'laser' | 'gold';
export const SLASH_KINDS: readonly SlashKind[] = ['blade', 'fire', 'bolt', 'laser', 'gold'];
export const isSlashKind = (v: unknown): v is SlashKind => typeof v === 'string' && (SLASH_KINDS as readonly string[]).includes(v);
export const SLASH_INFO: Record<SlashKind, { name: string; blurb: string; swatch: string }> = {
  blade: { name: 'Blade', blurb: 'White-hot edge, steel sparks.', swatch: 'linear-gradient(90deg,#9fd0ff,#fff)' },
  fire: { name: 'Fire', blurb: 'Flame trail; the cut burns and smoulders.', swatch: 'linear-gradient(90deg,#d8360b,#ffd36a)' },
  bolt: { name: 'Lightning', blurb: 'Forked bolt, white flash, crackle.', swatch: 'linear-gradient(90deg,#5ee7ff,#fff)' },
  laser: { name: 'Laser cut', blurb: 'Red beam, a molten edge that cools.', swatch: 'linear-gradient(90deg,#ff2a2a,#ffb070)' },
  gold: { name: 'Gold rush', blurb: 'Gold blade, coins and confetti.', swatch: 'linear-gradient(90deg,#b98a1c,#ffe08a)' },
};

// ---------- the cut's geometry (units are the caller's: pack units for the pack, px for a card) ----------
export interface Pt {
  x: number;
  y: number;
}
interface Mark {
  x1: number;
  x2: number;
  t: number;
}
export interface Gash {
  w: number;
  h: number;
  /** a later slash counts only within this distance of the cut so far */
  tol: number;
  pts: Pt[];
  spans: [number, number][];
  line: { a: number; b: number } | null;
  marks: Mark[];
}
export const newGash = (w: number, h: number, tol: number): Gash => ({ w, h, tol, pts: [], spans: [], line: null, marks: [] });
export const gashY = (g: Gash, x: number) => (g.line ? g.line.a + g.line.b * x : g.h / 2);
export const gashCover = (g: Gash) => g.spans.reduce((s, iv) => s + iv[1] - iv[0], 0) / g.w;
const fit = (g: Gash) => {
  const n = g.pts.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of g.pts) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
  }
  const d = n * sxx - sx * sx;
  let b = d > 1e-6 ? (n * sxy - sx * sy) / d : 0;
  b = Math.max(-0.45, Math.min(0.45, b));
  g.line = { a: (sy - b * sx) / n, b };
};
const addSpan = (g: Gash, x1: number, x2: number) => {
  const s = [...g.spans, [Math.min(x1, x2), Math.max(x1, x2)] as [number, number]].sort((a, b) => a[0] - b[0]);
  const m: [number, number][] = [];
  for (const iv of s) {
    if (m.length && iv[0] <= m[m.length - 1][1] + g.w * 0.036) m[m.length - 1][1] = Math.max(m[m.length - 1][1], iv[1]);
    else m.push([iv[0], iv[1]]);
  }
  g.spans = m;
};
export type SlashResult = { t: 'none' } | { t: 'nick'; x: number; y: number } | { t: 'hit'; p0: Pt; p1: Pt; dir: number; complete: boolean };
/** One move a -> b in the gash's local coordinates (a move that never crosses the box, or strays off the cut, adds nothing) */
export const gashSlash = (g: Gash, a: Pt, b: Pt, t: number): SlashResult => {
  const dx = b.x - a.x;
  if (Math.abs(dx) < 0.5) return { t: 'none' };
  const tl = (0 - a.x) / dx;
  const tr = (g.w - a.x) / dx;
  const t0 = Math.max(0, Math.min(tl, tr));
  const t1 = Math.min(1, Math.max(tl, tr));
  if (t0 >= t1) return { t: 'none' };
  const P = (u: number): Pt => ({ x: a.x + dx * u, y: a.y + (b.y - a.y) * u });
  const p0 = P(t0);
  const p1 = P(t1);
  if (Math.max(p0.y, p1.y) < g.h * 0.012 || Math.min(p0.y, p1.y) > g.h * 0.9) return { t: 'none' };
  if (g.line && (Math.abs(p0.y - gashY(g, p0.x)) > g.tol || Math.abs(p1.y - gashY(g, p1.x)) > g.tol)) return { t: 'nick', x: b.x, y: b.y };
  const n = Math.max(2, Math.ceil(Math.abs(p1.x - p0.x) / (g.w * 0.055)));
  for (let i = 0; i <= n; i++) g.pts.push(P(t0 + ((t1 - t0) * i) / n));
  fit(g);
  addSpan(g, p0.x, p1.x);
  g.marks.push({ x1: Math.min(p0.x, p1.x), x2: Math.max(p0.x, p1.x), t });
  const edge = g.w * 0.014;
  const complete = g.spans.length === 1 && g.spans[0][0] <= edge && g.spans[0][1] >= g.w - edge;
  return { t: 'hit', p0, p1, dir: Math.sign(dx) || 1, complete };
};
const clipPoly = (poly: Pt[], A: Pt, B: Pt, s: number): Pt[] => {
  const side = (p: Pt) => s * ((B.x - A.x) * (p.y - A.y) - (B.y - A.y) * (p.x - A.x));
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const P = poly[i];
    const Q = poly[(i + 1) % poly.length];
    const sp = side(P);
    const sq = side(Q);
    if (sp >= 0) out.push(P);
    if (sp >= 0 !== sq >= 0) {
      const u = sp / (sp - sq);
      out.push({ x: P.x + (Q.x - P.x) * u, y: P.y + (Q.y - P.y) * u });
    }
  }
  return out;
};
/** The two sides of a finished cut: the polygon above the line and the one below it */
export const gashSplit = (g: Gash): { A: Pt; B: Pt; top: Pt[]; bot: Pt[] } => {
  const A = { x: 0, y: gashY(g, 0) };
  const B = { x: g.w, y: gashY(g, g.w) };
  const rect = [{ x: 0, y: 0 }, { x: g.w, y: 0 }, { x: g.w, y: g.h }, { x: 0, y: g.h }];
  const sTop = (B.x - A.x) * (-g.h * 0.15 - A.y) - (B.y - A.y) * (g.w / 2 - A.x) > 0 ? 1 : -1;
  return { A, B, top: clipPoly(rect, A, B, sTop), bot: clipPoly(rect, A, B, -sTop) };
};
/** The flying top piece (transform keyframes in the piece's own units) and the settling bottom: shared by the pack and the card */
export const flightFrames = (dir: number, c: Pt, unit: number, ms = 1100) => {
  const r = (a: number, b: number) => a + Math.random() * (b - a);
  const vx = dir * r(240, 360) * unit;
  const vy = r(-420, -320) * unit;
  const vr = dir * r(3, 6);
  const top: Keyframe[] = [];
  const bot: Keyframe[] = [];
  const n = Math.round(ms / 50);
  for (let i = 0; i <= n; i++) {
    const t = (i * 50) / 1000;
    const x = vx * t;
    const y = vy * t + 0.5 * 1500 * unit * t * t;
    top.push({ transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(vr * t).toFixed(3)}rad)`, opacity: y > 700 * unit ? 0 : 1, offset: i / n });
    bot.push({ transform: `translate(0,${botDy(t, unit).toFixed(2)}px)`, offset: i / n });
  }
  void c;
  return { top, bot };
};
/** The bottom piece dips under the blow and settles */
export const botDy = (t: number, unit = 1) => 90 * unit * t * Math.exp(-8 * t) * 1.6;

// ---------- the blade engine ----------
interface Particle {
  on: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  kind: string;
  c: string;
  s: number;
  r: number;
  vr: number;
}
interface TrailPt {
  x: number;
  y: number;
  t: number;
}
export interface Blade {
  resize: () => void;
  /** where the gash lives on the canvas: its origin and px per unit (null = nothing to draw) */
  target: (g: Gash | null, ox: number, oy: number, k: number) => void;
  down: (x: number, y: number) => void;
  move: (x: number, y: number) => void;
  up: () => void;
  /** a slash landed on the cut (gash-local coordinates) */
  hit: (x: number, y: number, dir: number, n: number) => void;
  nick: (cx: number, cy: number) => void;
  /** the finished cut: the edge burns / cools / sparkles; `dy` is how far the bottom piece has dipped (px) at time t (s) */
  cut: (A: Pt, B: Pt, dir: number, dy: (t: number) => number) => void;
  clear: () => void;
  destroy: () => void;
}
const POOL = 220;
const EDGE: Record<SlashKind, [number, number, number]> = { blade: [235, 245, 255], fire: [255, 120, 20], bolt: [140, 240, 255], laser: [255, 140, 40], gold: [255, 220, 120] };
const CUT_LIFE: Record<SlashKind, number> = { blade: 1.2, fire: 2.6, bolt: 0.8, laser: 2.2, gold: 1.6 };
const GRAV: Record<string, number> = { spark: 900, streak: 700, arc: 0, smoke: -40, ember: 500, conf: 600, coin: 1300, twinkle: 0, flame: -120 };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export const createBlade = (canvas: HTMLCanvasElement, kind: SlashKind, simple: boolean): Blade => {
  const ctx = canvas.getContext('2d');
  const pool: Particle[] = simple ? [] : Array.from({ length: POOL }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, kind: '', c: '', s: 1, r: 0, vr: 0 }));
  let trail: TrailPt[] = [];
  let gash: Gash | null = null;
  let gx = 0;
  let gy = 0;
  let gk = 1;
  let cutFx: { A: Pt; B: Pt; t: number; dy: (t: number) => number } | null = null;
  let flash = 0;
  let stopUntil = 0;
  let down = false;
  let raf = 0;
  let lastT = 0;
  let dpr = 1;
  let cw = 0;
  let ch = 0;
  let live = 0;
  let markT = 0;

  const resize = () => {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    cw = r.width;
    ch = r.height;
  };
  const add = (kindP: string, x: number, y: number, vx: number, vy: number, life: number, s: number, c = '', r = 0, vr = 0) => {
    if (simple) return;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (p.on) continue;
      p.on = true;
      p.kind = kindP;
      p.x = x;
      p.y = y;
      p.vx = vx;
      p.vy = vy;
      p.life = life;
      p.max = life;
      p.s = s;
      p.c = c;
      p.r = r;
      p.vr = vr;
      return;
    }
  };
  const hitFx = (x: number, y: number, dir: number, n: number) => {
    for (let i = 0; i < n; i++) {
      if (kind === 'blade') add('streak', x, y, dir * rnd(80, 420), rnd(-380, 40), rnd(0.25, 0.5), rnd(1.5, 3), Math.random() < 0.5 ? '#ffffff' : '#bfe3ff');
      if (kind === 'fire') {
        add('flame', x, y, rnd(-40, 40), rnd(-160, -60), rnd(0.35, 0.7), rnd(5, 10));
        if (Math.random() < 0.6) add('ember', x, y, rnd(-160, 160), rnd(-320, -90), rnd(0.4, 0.9), 2, '#ffb347');
        if (Math.random() < 0.3) add('smoke', x, y, rnd(-20, 20), rnd(-60, -25), rnd(1, 1.6), rnd(6, 10), 'rgba(90,80,75,');
      }
      if (kind === 'bolt' && Math.random() < 0.5) add('arc', x, y, rnd(-160, 160), rnd(-200, 60), rnd(0.15, 0.3), rnd(10, 22), '#9ff3ff');
      if (kind === 'laser') {
        if (Math.random() < 0.5) add('smoke', x, y, rnd(-30, 30), rnd(-70, -30), rnd(0.9, 1.5), rnd(6, 11), 'rgba(160,160,170,');
        add('ember', x, y, rnd(-140, 140), rnd(-300, -80), rnd(0.3, 0.6), 2, '#ffb070');
      }
      if (kind === 'gold') {
        add('conf', x, y, rnd(-240, 240), rnd(-500, -180), rnd(1, 1.5), rnd(4, 7), ['#f2c25a', '#fff1b8', '#e0a030', '#ffffff'][(Math.random() * 4) | 0], rnd(0, 6), rnd(-12, 12));
        if (Math.random() < 0.25) add('coin', x, y, rnd(-180, 180), rnd(-460, -240), 1.3, 6, '#f2c25a', 0, rnd(6, 14));
      }
    }
  };

  const ribbon = (pts: TrailPt[], maxW: number, fill: string, jag = 0) => {
    if (pts.length < 2 || !ctx) return;
    const L: number[][] = [];
    const R: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      let nx = -(b.y - a.y);
      let ny = b.x - a.x;
      const d = Math.hypot(nx, ny) || 1;
      nx /= d;
      ny /= d;
      const w = maxW * Math.pow(i / (pts.length - 1), 0.9) * 0.5;
      const j = jag ? rnd(-jag, jag) : 0;
      L.push([pts[i].x + nx * (w + j), pts[i].y + ny * (w + j)]);
      R.push([pts[i].x - nx * (w - j * 0.5), pts[i].y - ny * (w - j * 0.5)]);
    }
    ctx.beginPath();
    ctx.moveTo(L[0][0], L[0][1]);
    for (const p of L) ctx.lineTo(p[0], p[1]);
    for (let i = R.length - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const smooth = (pts: TrailPt[]): TrailPt[] => {
    if (pts.length < 3) return pts;
    const o = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      o.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, t: b.t }, b);
    }
    return o;
  };
  const drawTrail = (now: number) => {
    if (!ctx) return;
    const life = simple ? 200 : kind === 'fire' ? 190 : kind === 'laser' ? 110 : 150;
    trail = trail.filter((p) => now - p.t < life);
    if (trail.length < 2) return;
    if (simple) {
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      trail.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
      return;
    }
    const pts = smooth(trail);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (kind === 'blade') {
      ribbon(pts, 34, 'rgba(110,180,255,.22)');
      ribbon(pts, 18, 'rgba(180,220,255,.5)');
      ribbon(pts, 8, '#ffffff');
    } else if (kind === 'fire') {
      ribbon(pts, 40, 'rgba(220,50,0,.35)', 5);
      ribbon(pts, 22, 'rgba(255,130,20,.75)', 3);
      ribbon(pts, 8, '#fff1b0');
      if (down) {
        const p = trail[trail.length - 1];
        for (let k = 0; k < 2; k++) add('flame', p.x + rnd(-6, 6), p.y + rnd(-6, 6), rnd(-30, 30), rnd(-140, -50), rnd(0.25, 0.5), rnd(4, 9));
      }
    } else if (kind === 'bolt') {
      const jag = pts.map((p, i) => ({ x: p.x + (i % 2 ? rnd(-9, 9) : 0), y: p.y + (i % 2 ? rnd(-9, 9) : 0) }));
      ctx.lineJoin = 'miter';
      for (const [w, c] of [[16, 'rgba(60,200,255,.25)'], [6, 'rgba(140,240,255,.7)'], [2, '#fff']] as const) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        jag.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.stroke();
      }
    } else if (kind === 'laser') {
      ribbon(pts, 26, 'rgba(255,30,30,.25)');
      ribbon(pts, 9, 'rgba(255,80,60,.8)');
      ribbon(pts, 3, '#fff2e0');
    } else {
      ribbon(pts, 30, 'rgba(242,194,90,.25)');
      ribbon(pts, 14, 'rgba(255,214,120,.75)');
      ribbon(pts, 5, '#fffbe8');
      if (down) {
        const p = trail[trail.length - 1];
        add('twinkle', p.x, p.y, rnd(-50, 50), rnd(-60, 40), 0.5, rnd(2, 4), '#fff1b8');
      }
    }
    ctx.restore();
  };
  const edgeStroke = (x1: number, y1: number, x2: number, y2: number, a: number, now: number) => {
    if (!ctx) return;
    const [r, g, b] = EDGE[kind];
    ctx.save();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = `rgba(20,10,0,${(Math.min(1, a + 0.4) * 0.75).toFixed(2)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (!simple) {
      ctx.globalCompositeOperation = 'lighter';
      if (kind === 'fire' || kind === 'laser') {
        const f = kind === 'fire' ? 0.75 + Math.sin(now / 60) * 0.25 : 1;
        ctx.strokeStyle = kind === 'fire' ? `rgba(255,60,0,${(a * 0.35 * f).toFixed(2)})` : `rgba(255,60,20,${(a * 0.35).toFixed(2)})`;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = `rgba(${r},${g},${b},${a.toFixed(2)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };
  const drawGash = (now: number) => {
    if (!gash || !gash.line || cutFx) return;
    for (const m of gash.marks) {
      const age = (now - m.t) / 1000;
      const a = Math.max(0.25, 1 - age / 1.2);
      edgeStroke(gx + m.x1 * gk, gy + gashY(gash, m.x1) * gk, gx + m.x2 * gk, gy + gashY(gash, m.x2) * gk, a, now);
      if (kind === 'fire' && age < 1.2 && Math.random() < 0.25) {
        const x = rnd(m.x1, m.x2);
        add('flame', gx + x * gk, gy + gashY(gash, x) * gk, rnd(-10, 10), rnd(-70, -30), rnd(0.25, 0.45), rnd(3, 6));
      }
    }
  };
  const drawEdge = (now: number) => {
    if (!cutFx) return;
    const age = (now - cutFx.t) / 1000;
    const a = Math.max(0, 1 - age / CUT_LIFE[kind]);
    if (a <= 0) return;
    const dy = cutFx.dy(age);
    const x1 = gx + cutFx.A.x * gk;
    const y1 = gy + cutFx.A.y * gk + dy;
    const x2 = gx + cutFx.B.x * gk;
    const y2 = gy + cutFx.B.y * gk + dy;
    edgeStroke(x1, y1, x2, y2, a, now);
    if (kind === 'fire' && Math.random() < 0.5 * a) {
      const u = Math.random();
      add('flame', x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, rnd(-10, 10), rnd(-80, -30), rnd(0.3, 0.55), rnd(3, 7));
    }
    if (kind === 'laser' && Math.random() < 0.18 * a) {
      const u = Math.random();
      add('smoke', x1 + (x2 - x1) * u, y1 + (y2 - y1) * u, rnd(-10, 10), rnd(-50, -20), rnd(0.9, 1.4), rnd(6, 10), 'rgba(160,160,170,');
    }
  };
  const drawParts = (dt: number) => {
    if (!ctx) return;
    live = 0;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.on) continue;
      p.vy += (GRAV[p.kind] ?? 0) * dt;
      if (p.kind === 'conf') {
        p.vx *= 0.985;
        p.vy = Math.min(p.vy, 160);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      p.r += p.vr * dt;
      if (p.life <= 0 || p.y > ch + 40) {
        p.on = false;
        continue;
      }
      live++;
      const a = Math.max(0, p.life / p.max);
      ctx.save();
      if (p.kind !== 'smoke' && p.kind !== 'conf' && p.kind !== 'coin') ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      if (p.kind === 'streak') {
        ctx.strokeStyle = p.c;
        ctx.lineWidth = p.s;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
        ctx.stroke();
      } else if (p.kind === 'arc') {
        ctx.strokeStyle = p.c;
        ctx.lineWidth = 2;
        ctx.beginPath();
        let x = p.x;
        let y = p.y;
        ctx.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += rnd(-p.s, p.s);
          y += rnd(-p.s, p.s);
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (p.kind === 'smoke') {
        ctx.fillStyle = `${p.c}${(a * 0.35).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s * (2 - a), 0, 7);
        ctx.fill();
      } else if (p.kind === 'flame') {
        const c = a > 0.66 ? '255,240,170' : a > 0.33 ? '255,150,30' : '220,50,10';
        ctx.fillStyle = `rgba(${c},.9)`;
        const s = p.s * (0.4 + a * 0.6);
        ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      } else if (p.kind === 'conf') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      } else if (p.kind === 'coin') {
        ctx.translate(p.x, p.y);
        ctx.scale(Math.cos(p.r), 1);
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(0, 0, p.s, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#fff1b8';
        ctx.fillRect(-1, -p.s * 0.6, 2, p.s * 1.2);
      } else {
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s);
      }
      ctx.restore();
    }
  };

  const busy = (now: number) => {
    if (trail.length || live || flash > 0 || now < stopUntil) return true;
    if (cutFx && (now - cutFx.t) / 1000 < CUT_LIFE[kind]) return true;
    if (gash && !cutFx && gash.marks.length && now - markT < 1250) return true;
    return false;
  };
  const frame = (now: number) => {
    raf = 0;
    if (!ctx) return;
    let dt = Math.min(0.033, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    if (now < stopUntil) dt = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    drawGash(now);
    drawEdge(now);
    drawParts(dt);
    drawTrail(now);
    if (flash > 0) {
      ctx.fillStyle = `rgba(200,245,255,${(flash * 0.55).toFixed(2)})`;
      ctx.fillRect(0, 0, cw, ch);
      flash = Math.max(0, flash - dt * 6);
    }
    if (busy(now)) raf = requestAnimationFrame(frame);
    else {
      lastT = 0;
      // a finished cut and an empty canvas clear; a partial cut's slit stays drawn
      if (!(gash && !cutFx && gash.marks.length)) ctx.clearRect(0, 0, cw, ch);
    }
  };
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  return {
    resize,
    target: (g, ox, oy, k) => {
      gash = g;
      gx = ox;
      gy = oy;
      gk = k;
      cutFx = null;
      markT = performance.now();
      kick();
    },
    down: (x, y) => {
      down = true;
      trail = [{ x, y, t: performance.now() }];
      kick();
    },
    move: (x, y) => {
      trail.push({ x, y, t: performance.now() });
      if (trail.length > 60) trail.shift();
      kick();
    },
    up: () => {
      down = false;
      kick();
    },
    hit: (x, y, dir, n) => {
      markT = performance.now();
      hitFx(gx + x * gk, gy + y * gk, dir, n);
      kick();
    },
    nick: (cx, cy) => {
      for (let i = 0; i < 3; i++) add('spark', cx, cy, rnd(-140, 140), rnd(-160, -40), 0.25, 2, '#fff');
      kick();
    },
    cut: (A, B, dir, dy) => {
      const now = performance.now();
      cutFx = { A, B, t: now, dy };
      stopUntil = now + 75;
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        hitFx(gx + (A.x + (B.x - A.x) * u) * gk, gy + (A.y + (B.y - A.y) * u) * gk, dir, 1);
      }
      if (kind === 'bolt' && !simple) flash = 1;
      kick();
    },
    clear: () => {
      gash = null;
      cutFx = null;
      trail = [];
      kick();
    },
    destroy: () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
};
