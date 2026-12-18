import { useLayoutEffect, useRef } from 'react';
import { isReducedMotion } from '@/hooks/usePerfMode';
import { preloadChunks } from '@/utils/lazyRetry';
import { loadStaticGameSeason, yearOfGame } from '@/utils/nflGames';
import { loadPlayerExtras } from '@/utils/playerExtras';

/*
 * Hero transitions: the tapped player row's name and sprite become the card's (motion plan phase 1; the game and club
 * flights were dropped, owner: "not a fan of the team logos moving into the game pages ... impedes the flow").
 *
 * Phones never use View Transitions (hashRoute.ts), so the flight is the Web Animations API plus one rAF loop:
 *   - ONE pointer listener on the document (capture, passive) finds the tapped player row ([data-player-key]) and, once
 *     the tap is a tap (it lifted, or held 60 ms without moving), snapshots the pieces that fly: its name (and sprite).
 *     A tapped [data-preload="game:<id>"] only starts the game's chunk and season file (Phase 2: no flight).
 *   - the card calls useHeroLanding(key, resolve) (layout effect). A fresh capture with the same key flies as ghosts
 *     (fixed, pointer-events: none). The ghosts track the REAL target every frame (its rect while the sheet is still rising)
 *     and run on the sheet's own animation clock, so they land on the exact spot as the sheet settles and are removed
 *     the same frame the real piece is shown again (no gap, no hang). Real source and target are held at opacity 0.
 *   - a sheet closing snapshots its pieces and flies them into the row if it is on screen (close path).
 * Fail soft: no capture, a stale one, a missing or empty target, reduced motion, an error: no hero, the normal entrance.
 * Interruptible: a tap during a flight finishes it at once; there is never a queue. Never blocks input.
 */

export type Rect = { x: number; y: number; w: number; h: number };
type Kind = 'img' | 'text' | 'box';
interface Snap {
  el: Element;
  rect: Rect;
  kind: Kind;
  /** a ready ghost node (not attached) with the piece's look */
  node: HTMLElement;
  /** the size it lays out at before any transform on it or its ancestors (a scaled tile shows it smaller than this) */
  nat: { w: number; h: number };
  /** opacity of the piece as seen (its ancestors' too) */
  op: number;
  text: string;
}
interface Capture {
  key: string;
  t: number;
  src: Element;
  pieces: Map<string, Snap>;
}
interface Flight {
  key: string;
  layer: HTMLElement;
  anims: Animation[];
  holds: Animation[];
  roles: Set<string>;
  ended: boolean;
  /** retarget: roles of the flight whose targets must be held until it ends */
  until: number;
  /** a sheet's flight rides the sheet's own history entry: a popstate does not end it */
  sheet: boolean;
  finish: () => void;
}

const FRESH_MS = 1500;
const TAP_MS = 60;
const SLOP = 8;
const MAX_HEROES = 3;

const vis = () => typeof document !== 'undefined';
export const heroOk = (): boolean => vis() && typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function' && !isReducedMotion();

/* ---------------- measuring ---------------- */

const asRect = (r: DOMRect): Rect => ({ x: r.left, y: r.top, w: r.width, h: r.height });

/** Where an element sits in the viewport by layout alone: running entrance transforms (a block still rising, a page sliding) do not count */
export const layoutRect = (el: Element): Rect => {
  if (!(el instanceof HTMLElement)) return asRect(el.getBoundingClientRect());
  let x = 0;
  let y = 0;
  let n: HTMLElement | null = el;
  let last: HTMLElement = el;
  while (n) {
    x += n.offsetLeft;
    y += n.offsetTop;
    last = n;
    const p = n.offsetParent as HTMLElement | null;
    if (p) {
      x += p.clientLeft - (p === document.body || p === document.documentElement ? 0 : p.scrollLeft);
      y += p.clientTop - (p === document.body || p === document.documentElement ? 0 : p.scrollTop);
    }
    n = p;
  }
  // an element whose chain ends below <body> is position: fixed (or hidden): offsets are already viewport ones
  if (last === document.body || last === document.documentElement) {
    x -= window.scrollX;
    y -= window.scrollY;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
};

const textRect = (el: Element, base: Rect): Rect => {
  try {
    const rg = document.createRange();
    rg.selectNodeContents(el);
    const rr = rg.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (!rr.width || !rr.height) return base;
    return { x: base.x + (rr.left - er.left), y: base.y + (rr.top - er.top), w: rr.width, h: rr.height };
  } catch {
    return base;
  }
};

const kindOf = (el: Element): Kind => (el instanceof HTMLImageElement ? 'img' : el.matches('.game-sprite, [data-hp-box]') || el.querySelector('img, canvas, svg, picture') ? 'box' : 'text');
/** A figure that counts up shows its final value as data-final: that is the text that flies, whatever the count has reached */
const textOf = (el: Element) => ((el as HTMLElement).dataset?.final ?? (el.textContent ?? '')).trim();

const opacityOf = (el: Element) => {
  let op = 1;
  for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity) || 1;
  return op;
};

const TEXT_STYLES = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'textTransform', 'color', 'textShadow', 'fontVariantNumeric', 'fontFeatureSettings'] as const;

/** A piece: its place, and a styled copy that can fly on its own (text keeps its font and is never stretched) */
export const snap = (el: Element, live: boolean): Snap => {
  const kind = kindOf(el);
  const base = live ? asRect(el.getBoundingClientRect()) : layoutRect(el);
  const rect = kind === 'text' && !(el as HTMLElement).dataset?.final ? textRect(el, base) : base;
  const cs = getComputedStyle(el);
  const op = live ? opacityOf(el) : 1;
  let node: HTMLElement;
  const text = textOf(el);
  if (kind === 'img') {
    const img = new Image();
    const s = el as HTMLImageElement;
    img.src = s.currentSrc || s.src;
    img.alt = '';
    img.decoding = 'sync';
    img.style.objectFit = 'contain';
    if (cs.imageRendering === 'pixelated') img.style.imageRendering = 'pixelated';
    node = img;
  } else if (kind === 'box') {
    node = el.cloneNode(true) as HTMLElement;
    node.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    node.removeAttribute('id');
  } else {
    node = document.createElement('span');
    node.textContent = text;
    for (const k of TEXT_STYLES) (node.style as unknown as Record<string, string>)[k] = cs[k];
    node.style.lineHeight = `${rect.h}px`;
    node.style.whiteSpace = 'nowrap';
  }
  const nat = kind !== 'text' && el instanceof HTMLElement && el.offsetWidth > 0 && el.offsetHeight > 0 ? { w: el.offsetWidth, h: el.offsetHeight } : { w: rect.w, h: rect.h };
  return { el, rect, kind, node, nat, op, text };
};

/**
 * FLIP between two boxes (the first and last positions of the same thing): the translate of the centres and the scale of
 * the widths, for a transform on a copy placed at `to`. The one piece the Collection's tile-to-card flight and the heroes share.
 */
export const flipDelta = (from: { left: number; top: number; width: number; height: number }, to: { left: number; top: number; width: number; height: number }) => ({
  s: from.width / (to.width || 1),
  dx: from.left + from.width / 2 - (to.left + to.width / 2),
  dy: from.top + from.height / 2 - (to.top + to.height / 2),
});

/** A fixed-position copy of `face` at `r`, above the dialogs: what a flight of a whole element (a card) moves. Remove it when the flight ends. */
export const ghostOf = (face: HTMLElement, r: DOMRect) => {
  const ghost = document.createElement('div');
  ghost.className = 'cd-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
  const copy = face.cloneNode(true) as HTMLElement;
  copy.style.visibility = '';
  copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  ghost.appendChild(copy);
  document.body.appendChild(ghost);
  return ghost;
};

/* ---------------- what flies, by key ---------------- */

const normName = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/**
 * True when the sprite is shown cut off: its own box hides most of its picture (a bust crop shows the head of a figure), or an
 * ancestor that clips (overflow, clip-path: a tile, a scroller) or the screen's edge hides more than a sliver of it
 */
const cropped = (el: Element): boolean => {
  const pic = el.querySelector('img') ?? el;
  const r = pic.getBoundingClientRect();
  const area = r.width * r.height;
  if (!area) return true;
  let l = Math.max(r.left, 0);
  let t = Math.max(r.top, 0);
  let rt = Math.min(r.right, window.innerWidth);
  let b = Math.min(r.bottom, window.innerHeight);
  for (let a: Element | null = pic === el ? el.parentElement : pic.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX === 'visible' && cs.overflowY === 'visible' && cs.clipPath === 'none') continue;
    const ar = a.getBoundingClientRect();
    l = Math.max(l, ar.left);
    t = Math.max(t, ar.top);
    rt = Math.min(rt, ar.right);
    b = Math.min(b, ar.bottom);
    if (rt <= l || b <= t) return true;
  }
  return ((rt - l) * (b - t)) / area < 0.9;
};

/** The pieces of a source (a tile, a row) in the page it sits on: role -> element */
export const piecesOf = (key: string, root: Element): Record<string, Element> => {
  const out: Record<string, Element> = {};
  const tag = (role: string) => root.querySelector(`[data-hp="${role}"]`);
  if (key.startsWith('player:')) {
    // only the sprite flies; names stay put (owner: "don't map names to the card, only map the avatar")
    const sp = tag('sprite') ?? root.querySelector('.game-sprite');
    // a sprite its tile crops (the tile hides its overflow) would fly as a whole figure out of a cut-off one: it stays put
    if (sp && !cropped(sp)) out.sprite = sp;
  }
  return out;
};

const heroOf = (n: EventTarget | null): { key: string; el: HTMLElement } | null => {
  if (!(n instanceof Element)) return null;
  // a game's card: only its page's chunk and data start loading at the press (no flight)
  const h = n.closest<HTMLElement>('[data-preload]');
  if (h?.dataset.preload) return { key: h.dataset.preload, el: h };
  const p = n.closest<HTMLElement>('[data-player-key]');
  if (p?.dataset.playerKey && !n.closest('[data-no-hero]')) return { key: `player:${p.dataset.playerKey}`, el: p };
  return null;
};

/* ---------------- capture ---------------- */

let cap: Capture | null = null;
let down: { id: number; x: number; y: number; key: string; el: HTMLElement; timer: number } | null = null;
let current: Flight | null = null;

const fresh = () => !!cap && performance.now() - cap.t < FRESH_MS;

const readyFor = (key: string): Promise<unknown> => {
  const jobs: Promise<unknown>[] = [];
  try {
    if (key.startsWith('game:')) {
      const id = key.slice(5);
      jobs.push(preloadChunks(['career', 'game']), loadStaticGameSeason(yearOfGame(id)));
    } else if (key.startsWith('player:')) {
      jobs.push(loadPlayerExtras());
    }
  } catch {
    /* a preload never fails a tap */
  }
  return Promise.all(jobs.map((j) => j.catch(() => undefined)));
};
const preloads = new Map<string, Promise<unknown>>();
/** Starts what the destination of `key` needs (its code chunk, its data), once per key: the tap that follows finds it ready */
export const heroPreload = (key: string): Promise<unknown> => {
  let p = preloads.get(key);
  if (!p) {
    p = readyFor(key);
    preloads.set(key, p);
    // a finished game season or chunk is in its own cache; the memo only dedupes the burst of a tap
    void p.then(() => window.setTimeout(() => preloads.get(key) === p && preloads.delete(key), 4000));
  }
  return p;
};
/**
 * Waits for what `key`'s page needs, for at most `ms`: the "hold briefly before committing" of the motion plan (never inside a
 * View Transition's callback; callers wait first, then commit)
 */
export const heroReady = (key: string, ms = 150): Promise<void> =>
  Promise.race([heroPreload(key).then(() => undefined), new Promise<void>((r) => window.setTimeout(r, ms))]);

const take = () => {
  if (!down) return;
  const d = down;
  down = null;
  window.clearTimeout(d.timer);
  if (!d.el.isConnected) return;
  try {
    heroPreload(d.key);
    if (!heroOk() || !d.key.startsWith('player:')) return;
    const pieces = new Map<string, Snap>();
    for (const [role, el] of Object.entries(piecesOf(d.key, d.el))) pieces.set(role, snap(el, true));
    cap = { key: d.key, t: performance.now(), src: d.el, pieces };
  } catch {
    cap = null;
  }
};

const onDown = (e: PointerEvent) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  // a tap while a flight is on ends it at once
  current?.finish();
  if (down) {
    window.clearTimeout(down.timer);
    down = null;
  }
  const h = heroOf(e.target);
  if (!h) return;
  down = { id: e.pointerId, x: e.clientX, y: e.clientY, ...h, timer: window.setTimeout(take, TAP_MS) };
};
const onMove = (e: PointerEvent) => {
  if (!down || e.pointerId !== down.id) return;
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > SLOP) {
    window.clearTimeout(down.timer);
    down = null;
  }
};
const onUp = (e: PointerEvent) => {
  if (down && e.pointerId === down.id) take();
};
const onCancel = (e: PointerEvent) => {
  if (!down || e.pointerId !== down.id) return;
  window.clearTimeout(down.timer);
  down = null;
};

/* ---------------- flights ---------------- */

const cssMs = (name: string, fallback: number) => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? (v.endsWith('ms') ? n : v.endsWith('s') ? n * 1000 : n) : fallback;
};
const cssStr = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
const pageMs = () => cssMs('--dur-view', 440);
const sheetMs = () => cssMs('--dur-sheet-open', 440);
const sheetCloseMs = () => cssMs('--dur-sheet-close', 340);
const viewEase = () => cssStr('--ease-view', 'cubic-bezier(0.32, 0.72, 0, 1)');
const drawerEase = () => cssStr('--ease-drawer', 'cubic-bezier(0.32, 0.72, 0, 1)');

/** A ghost sits centred on `r` (what the eye sees) at its natural layout size `nat`: the transform then scales it to the seen size */
const place = (n: HTMLElement, r: Rect, kind: Kind, nat: { w: number; h: number } = r) => {
  n.setAttribute('aria-hidden', 'true');
  // a sprite copy keeps only what draws it: the classes the page gave it (a tile's !important position, scale or offsets) must not steer the flight
  n.className = `hero-ghost${kind === 'box' ? (n.classList.contains('game-sprite') ? ` game-sprite${n.classList.contains('overflow-hidden') ? ' overflow-hidden' : ''}` : n.className ? ` ${n.className}` : '') : ''}`;
  const st = n.style;
  st.position = 'fixed';
  st.left = `${r.x + r.w / 2 - nat.w / 2}px`;
  st.top = `${r.y + r.h / 2 - nat.h / 2}px`;
  st.width = `${nat.w}px`;
  st.height = `${nat.h}px`;
  st.margin = '0';
  st.pointerEvents = 'none';
  st.transformOrigin = '50% 50%';
  st.contain = kind === 'text' ? 'layout style' : 'layout paint';
  st.animation = 'none';
  st.transition = 'none';
  st.visibility = 'visible';
  // the copy carries the source's own look; its individual transform properties would stack on the flight's transform
  st.translate = 'none';
  st.scale = 'none';
  st.rotate = 'none';
  st.zoom = '1';
  if (kind === 'text') st.lineHeight = `${nat.h}px`;
};

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

const liveRect = (el: Element, kind: Kind): Rect => {
  const base = asRect(el.getBoundingClientRect());
  return kind === 'text' && !(el as HTMLElement).dataset?.final ? textRect(el, base) : base;
};

/** A CSS cubic-bezier() as a function of time (0..1) to progress (0..1); anything else is linear */
const easeFn = (css: string): ((x: number) => number) => {
  const m = css.match(/cubic-bezier\(([^)]+)\)/);
  const [x1, y1, x2, y2] = m ? m[1].split(',').map(parseFloat) : [0, 0, 1, 1];
  if (![x1, y1, x2, y2].every(Number.isFinite)) return (x) => x;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 24; i++) {
      const v = ((ax * t + bx) * t + cx) * t;
      if (Math.abs(v - x) < 1e-5) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return ((ay * t + by) * t + cy) * t;
  };
};

/**
 * The clock a sheet's flight runs on: the sheet's own entrance animation (the longest one still running on the target or
 * its ancestors), so the ghosts and the sheet have one timeline and settle on the same frame; else our own, over `ms`.
 */
const sheetClock = (target: Element, ms: number, ease: string) => {
  let anim: Animation | null = null;
  let end = 0;
  let timing = ease;
  try {
    for (let e: Element | null = target; e && e !== document.documentElement; e = e.parentElement) {
      for (const a of e.getAnimations()) {
        if (!('animationName' in a)) continue; // our own holds are not the sheet
        const t = a.effect?.getComputedTiming();
        const endTime = Number(t?.endTime ?? 0);
        if (a.playState !== 'running' || endTime < 100 || Number(a.currentTime ?? 0) >= endTime) continue;
        if (endTime - Number(a.currentTime ?? 0) > end - Number(anim?.currentTime ?? 0)) {
          anim = a;
          end = endTime;
          const tf = getComputedStyle(e).animationTimingFunction.split(/,(?![^(]*\))/)[0]?.trim();
          if (tf && /cubic-bezier/.test(tf)) timing = tf;
        }
      }
    }
  } catch {
    anim = null;
  }
  const t0 = performance.now();
  const f = easeFn(timing);
  return {
    /** linear progress of the entrance, 0..1 */
    lin: () => Math.min(1, Math.max(0, anim ? Number(anim.currentTime ?? 0) / end : (performance.now() - t0) / ms)),
    ease: f,
    done: () => (anim ? anim.playState !== 'running' || Number(anim.currentTime ?? 0) >= end : performance.now() - t0 >= ms),
  };
};

/**
 * The sheet-open flight. Each ghost is placed every frame from the REAL target's rect (measured live, so the sheet's rise and
 * the target's own scale count) plus a start offset that melts away with the sheet's eased progress: it starts exactly on the
 * source piece, rides up with the card, and sits exactly on the target on the frame the card settles; that frame the ghosts
 * are removed and the real pieces come back (one task: no gap, no double). A small arc keeps the path from being a ruler line.
 */
const flyOpen = (key: string, pairs: { role: string; a: Snap; b: Snap }[], dur: number, ease: string): Flight | null => {
  if (!pairs.length) return null;
  current?.finish();
  const layer = document.createElement('div');
  layer.className = 'hero-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  const holds: Animation[] = [];
  let raf = 0;
  const f: Flight = {
    key,
    layer,
    anims: [],
    holds,
    roles: new Set(pairs.map((p) => p.role)),
    ended: false,
    until: performance.now() + dur,
    sheet: true,
    finish: () => {
      if (f.ended) return;
      f.ended = true;
      cancelAnimationFrame(raf);
      holds.forEach((a) => {
        try {
          a.cancel();
        } catch {
          /* gone */
        }
      });
      layer.remove();
      if (current === f) current = null;
    },
  };
  const hold = (el: Element) => {
    try {
      holds.push(el.animate({ opacity: [0, 0] }, { duration: dur * 3 + 600 }));
    } catch {
      /* not animatable */
    }
  };
  const clock = sheetClock(pairs[0].b.el, dur, ease);
  type Item = { a: Snap; b: Snap; ga: HTMLElement; gb: HTMLElement | null; sx: number; sy: number; ox: number; oy: number; text: boolean };
  const items: Item[] = [];
  // started late (the card's pieces were not there at the tap's first frame): the offset is scaled so the ghost still starts on its source
  const e0 = Math.min(0.9, clock.ease(clock.lin()));
  for (const { a, b } of pairs) {
    const text = a.kind === 'text';
    place(a.node, a.rect, a.kind, a.nat);
    layer.appendChild(a.node);
    let gb: HTMLElement | null = null;
    if (text) {
      gb = b.node;
      place(gb, b.rect, b.kind);
      gb.style.opacity = '0';
      layer.appendChild(gb);
    }
    const t0 = liveRect(b.el, b.kind);
    const ca = centre(a.rect);
    const ct = centre(t0);
    items.push({ a, b, ga: a.node, gb, sx: ca.x, sy: ca.y, ox: (ca.x - ct.x) / (1 - e0), oy: (ca.y - ct.y) / (1 - e0), text });
    hold(b.el);
    hold(a.el);
  }
  const frame = () => {
    if (f.ended) return;
    const lin = clock.lin();
    const done = clock.done();
    const e = done ? 1 : clock.ease(lin);
    try {
      for (const it of items) {
        const t = liveRect(it.b.el, it.b.kind);
        const ct = centre(t);
        const dist = Math.hypot(it.ox, it.oy);
        // a perpendicular bulge, 0 at both ends, towards the top of the screen
        const k = Math.min(36, dist * 0.12) * 4 * e * (1 - e);
        const nx = dist ? -it.oy / dist : 0;
        const ny = dist ? it.ox / dist : 0;
        const sign = ny > 0 ? -1 : 1;
        const cx = ct.x + it.ox * (1 - e) + nx * sign * k;
        const cy = ct.y + it.oy * (1 - e) + ny * sign * k;
        const sz = (it.text ? it.a.rect.h : it.a.rect.w) * (1 - e) + (it.text ? t.h : t.w) * e;
        const place1 = (g: HTMLElement, base: Rect, s: number) => {
          const c0 = centre(base);
          g.style.transform = `translate(${cx - c0.x}px, ${cy - c0.y}px) scale(${s})`;
        };
        place1(it.ga, it.a.rect, sz / ((it.text ? it.a.rect.h : it.a.nat.w) || 1));
        if (it.gb) {
          // the target-styled copy is rebuilt on the live target every frame (the card may still be settling its fonts and
          // layout after the snapshot), so on the last frame it is exactly the real text
          const st = it.gb.style;
          const cs = getComputedStyle(it.b.el);
          st.left = `${t.x}px`;
          st.top = `${t.y}px`;
          st.width = `${t.w}px`;
          st.height = `${t.h}px`;
          st.lineHeight = `${t.h}px`;
          st.fontSize = cs.fontSize;
          st.letterSpacing = cs.letterSpacing;
          place1(it.gb, t, sz / (t.h || 1));
          const x = Math.min(1, Math.max(0, (lin - 0.3) / 0.45));
          it.ga.style.opacity = String(it.a.op * (1 - x));
          it.gb.style.opacity = String(x);
        } else if (it.a.op < 1) it.ga.style.opacity = String(it.a.op + (1 - it.a.op) * e);
      }
    } catch {
      return f.finish();
    }
    // the sheet has settled: the real pieces come back on this very frame
    if (done) return f.finish();
    raf = requestAnimationFrame(frame);
  };
  current = f;
  frame();
  window.setTimeout(f.finish, dur * 3 + 600); // never leave a ghost behind
  return f;
};

/* ---------------- landing ---------------- */

interface Landing {
  key: string[];
  resolve: () => Record<string, Element | null | undefined>;
}

type Resolved = Record<string, Element | null | undefined>;
const sized = (el: Element | null | undefined): el is Element => {
  if (!el || !el.isConnected) return false;
  const r = layoutRect(el);
  return r.w > 0 && r.h > 0;
};

const waitFor = (get: () => Resolved, roles: string[], ms: number, all = false, grace = 0): Promise<Resolved> =>
  new Promise((resolve) => {
    const t0 = performance.now();
    const look = () => {
      let r: Resolved = {};
      try {
        r = get();
      } catch {
        r = {};
      }
      const n = performance.now() - t0;
      // any piece is enough to start; with `all`, the rest get `grace` ms more (the card's sprite stage mounts a beat after its name)
      if ((all ? roles.every((k) => sized(r[k])) || (roles.some((k) => sized(r[k])) && n > grace) : roles.some((k) => sized(r[k]))) || n > ms) return resolve(r);
      requestAnimationFrame(look);
    };
    look();
  });

/** The key a landing answers to: a capture's key may carry the raw or the shown name, so both are tried */
const matches = (keys: string[]) => !!cap && keys.includes(cap.key);

/** The row or tile the open card was tapped from: the close flies back to it, not to another copy of the same player */
let homeSrc: { key: string; el: Element } | null = null;

const land = async (keys: string[], resolve: Landing['resolve'], id: symbol) => {
  // a second landing on the same key while the flight is on (a re-render of the same card) leaves it be
  if (current && !current.ended && keys.includes(current.key)) return;
  if (!matches(keys) || !fresh()) {
    if (!(homeSrc && keys.includes(homeSrc.key))) homeSrc = null;
    return;
  }
  const c = cap!;
  cap = null;
  homeSrc = { key: c.key, el: c.src };
  try {
    const roles = [...c.pieces.keys()];
    const found = await waitFor(resolve, roles, 600, true, 200);
    if (!mounted.has(id)) return;
    const pairs: { role: string; a: Snap; b: Snap }[] = [];
    for (const role of roles) {
      const el = found[role];
      if (!sized(el) || pairs.length >= MAX_HEROES) continue;
      const a = c.pieces.get(role)!;
      let b = snap(el, true);
      if (a.kind === 'text' && /^\d+$/.test(a.text)) b = { ...b, node: textLike(b.node, a.text) };
      if ((a.kind === 'text') !== (b.kind === 'text')) continue;
      if (a.kind !== 'text' && !sameShape(a, b)) continue;
      pairs.push({ role, a, b });
    }
    flyOpen(c.key, pairs, sheetMs(), drawerEase());
  } catch {
    current?.finish();
  }
};
/** Two pictures of one figure are the same shape (a bust crop and a full figure are not: they would stretch) */
const sameShape = (a: Snap, b: Snap) => {
  const ra = a.nat.w / (a.nat.h || 1);
  const rb = b.nat.w / (b.nat.h || 1);
  return Math.abs(ra / (rb || 1) - 1) < 0.12;
};
const textLike = (n: HTMLElement, text: string) => {
  n.textContent = text;
  return n;
};
const mounted = new Set<symbol>();

/**
 * The destination of a hero: in a layout effect, offers `keys` (the key a source carries: player:<POS:Name>) and a resolver
 * from role to element. The card's pieces fly on the sheet's own clock (flyOpen).
 */
export const useHeroLanding = (keys: string[], resolve: Landing['resolve'], active = true) => {
  const id = useRef(Symbol('hero'));
  const res = useRef(resolve);
  res.current = resolve;
  const k = keys.join('|');
  useLayoutEffect(() => {
    if (!active || !keys.length) return;
    const me = id.current;
    const go = () => res.current();
    mounted.add(me);
    // after this commit has finished and before it paints
    queueMicrotask(() => void land(keys, go, me));
    return () => {
      mounted.delete(me);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, active]);
};

/* ---------------- flying home (Back, a sheet closing) ---------------- */

const inView = (r: Rect, min = 0.5) => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const ix = Math.max(0, Math.min(r.x + r.w, vw) - Math.max(r.x, 0));
  const iy = Math.max(0, Math.min(r.y + r.h, vh) - Math.max(r.y, 0));
  return r.w > 0 && r.h > 0 && (ix * iy) / (r.w * r.h) >= min;
};

/** A source on the page for `key`: a [data-hero] with that key, or (players) a row carrying the player's key; never inside `not` */
const sourcesFor = (key: string, not?: Element | null): HTMLElement[] => {
  const sel = key.startsWith('player:') ? `[data-hero="${CSS.escape(key)}"], [data-player-key="${CSS.escape(key.slice(7))}"]` : `[data-hero="${CSS.escape(key)}"]`;
  return [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => !(not && not.contains(e)) && !e.closest('[role="dialog"]'));
};

const snapPieces = (r: Resolved, roles?: string[]) => {
  const m = new Map<string, Snap>();
  for (const [role, el] of Object.entries(r)) {
    if (roles && !roles.includes(role)) continue;
    if (!sized(el)) continue;
    const s = snap(el, true);
    if (inView(s.rect)) m.set(role, s);
  }
  return m;
};

/**
 * The close flight: the card's sprite flies into the source sprite. The ghost follows the LIVE source rect every frame (the
 * page under the sheet is still settling: the scroll lock lifts, a scroller snaps, a view eases back), so it lands on the
 * exact spot and size; it is handed over only once the source has held still for a few frames, so nothing shifts after it.
 */
const flyClose = (key: string, pairs: { role: string; a: Snap; b: Snap }[], dur: number, ease: string): Flight | null => {
  if (!pairs.length) return null;
  current?.finish();
  const layer = document.createElement('div');
  layer.className = 'hero-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  const holds: Animation[] = [];
  let raf = 0;
  const f: Flight = {
    key,
    layer,
    anims: [],
    holds,
    roles: new Set(pairs.map((p) => p.role)),
    ended: false,
    until: performance.now() + dur,
    sheet: true,
    finish: () => {
      if (f.ended) return;
      f.ended = true;
      cancelAnimationFrame(raf);
      holds.forEach((h) => {
        try {
          h.cancel();
        } catch {
          /* gone */
        }
      });
      layer.remove();
      if (current === f) current = null;
    },
  };
  const hold = (el: Element) => {
    try {
      holds.push(el.animate({ opacity: [0, 0] }, { duration: dur * 3 + 600 }));
    } catch {
      /* not animatable */
    }
  };
  const ef = easeFn(ease);
  const t0 = performance.now();
  const items = pairs.map(({ a, b }) => {
    place(a.node, a.rect, a.kind, a.nat);
    layer.appendChild(a.node);
    hold(a.el);
    hold(b.el);
    return { a, b, last: '', still: 0 };
  });
  const frame = () => {
    if (f.ended) return;
    const now = performance.now();
    const lin = Math.min(1, (now - t0) / dur);
    const e = ef(lin);
    let allStill = true;
    try {
      for (const it of items) {
        const t = asRect(it.b.el.getBoundingClientRect());
        const ct = centre(t);
        const ca = centre(it.a.rect);
        const w = it.a.rect.w * (1 - e) + t.w * e;
        const cx = ca.x * (1 - e) + ct.x * e;
        const cy = ca.y * (1 - e) + ct.y * e;
        it.a.node.style.transform = `translate(${cx - ca.x}px, ${cy - ca.y}px) scale(${w / (it.a.nat.w || 1)})`;
        const sig = `${Math.round(t.x * 2)},${Math.round(t.y * 2)},${Math.round(t.w * 2)}`;
        it.still = sig === it.last ? it.still + 1 : 0;
        it.last = sig;
        if (it.still < 3) allStill = false;
      }
    } catch {
      return f.finish();
    }
    // the flight's time is up and the source has stopped moving (or a beat has passed): the real pieces come back this frame
    if (lin >= 1 && (allStill || now - t0 > dur + 450)) return f.finish();
    raf = requestAnimationFrame(frame);
  };
  current = f;
  frame();
  window.setTimeout(f.finish, dur * 3 + 600); // never leave a ghost behind
  return f;
};

/**
 * A sheet is closing (or about to): fly its pieces into the source tile it was opened from (else the first copy of the player
 * on screen) if his sprite is there, whole and on screen. Call at the start of the exit, while the sheet is still in the DOM.
 * Returns true when a flight started (the sheet then fades under it).
 */
export const heroFlyHome = (keys: string[], resolve: Landing['resolve'], ms?: number): boolean => {
  if (!heroOk()) return false;
  try {
    const pieces = snapPieces(resolve());
    if (!pieces.size) return false;
    // never back into the sheet that is closing (a card opened from inside a card)
    const own = Object.values(resolve()).find((e): e is Element => !!e)?.closest('[role="dialog"]');
    const home = homeSrc && homeSrc.el.isConnected && keys.includes(homeSrc.key) && !own?.contains(homeSrc.el) ? homeSrc : null;
    for (const key of keys) {
      const srcs = home ? (home.key === key ? [home.el] : []) : sourcesFor(key);
      for (const el of srcs) {
        const dst = piecesOf(key, el);
        const pairs: { role: string; a: Snap; b: Snap }[] = [];
        for (const [role, a] of pieces) {
          const d = dst[role];
          if (!sized(d)) continue;
          const bs = snap(d, true);
          if (a.kind === 'text' || bs.kind === 'text' || !sameShape(a, bs) || !inView(bs.rect, 0.9)) continue;
          pairs.push({ role, a, b: bs });
        }
        if (pairs.length && pairs.length <= 4) return !!flyClose(key, pairs.slice(0, 4), ms ?? sheetCloseMs(), drawerEase());
      }
    }
  } catch {
    current?.finish();
  }
  return false;
};

/** A sheet's exit: when `open` turns false, its pieces fly into the source row if that is still on screen (else the sheet's own exit is all there is) */
export const useHeroClose = (open: boolean, keys: string[], resolve: Landing['resolve']) => {
  const was = useRef(open);
  const res = useRef(resolve);
  res.current = resolve;
  useLayoutEffect(() => {
    // the sheet closed first (ui/dialog closeFirst): its flight started with the tap
    const flying = !!current && !current.ended && current.sheet && keys.includes(current.key);
    if (was.current && !open && keys.length && !flying) heroFlyHome(keys, () => res.current());
    was.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
};

/* ---------------- install ---------------- */

let installed = false;
/** Once, from the app's entry: the tap listener */
export const installHero = () => {
  if (installed || !vis()) return;
  installed = true;
  const cap0 = { capture: true, passive: true } as const;
  document.addEventListener('pointerdown', onDown, cap0);
  document.addEventListener('pointermove', onMove, cap0);
  document.addEventListener('pointerup', onUp, cap0);
  document.addEventListener('pointercancel', onCancel, cap0);
};
