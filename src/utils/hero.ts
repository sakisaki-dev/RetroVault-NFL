import { useLayoutEffect, useRef } from 'react';
import { isReducedMotion } from '@/hooks/usePerfMode';
import { findNFLTeam } from '@/utils/nflTeams';
import { preloadChunks } from '@/utils/lazyRetry';
import { loadGameIds, loadStaticGameSeason, yearOfGame } from '@/utils/nflGames';
import { loadPlayerExtras } from '@/utils/playerExtras';

/*
 * Hero transitions: the thing you tap becomes the matching thing on the next screen (motion plan, phases 1 and 2).
 *
 * Phones never use View Transitions (hashRoute.ts), so every flight here is FLIP with the Web Animations API:
 *   - ONE pointer listener on the document (capture, passive) finds the nearest [data-hero] (or [data-player-key]) under a
 *     tap and, once the tap is a tap (it lifted, or held 60 ms without moving), snapshots the pieces that will fly: both
 *     logos and the score of a game card, the name (and sprite) of a player row, the crest of a club. The open functions
 *     (openGame, openPlayerCard, openClub) keep their signatures: the capture is keyed, not passed.
 *   - the destination calls useHeroLanding(key, resolve) (in a layout effect). A fresh capture with the same key flies as
 *     ghosts (fixed, pointer-events: none) from the old spot to the new one; the real source and target are held at
 *     opacity 0 by a Web Animation of the flight's length, so whatever happens to the flight they come back by themselves.
 *   - a Back (popstate) or a sheet closing snapshots the destination's pieces and flies them into the source if it is
 *     on the returned page, else nothing happens (the page's own entrance stays).
 * Fail soft: no capture, a stale one, a missing or empty target, reduced motion, an error: no hero, the normal entrance.
 * Interruptible: a tap or Back during a flight finishes it at once; there is never a queue. Never blocks input.
 * Compositor only: transform and opacity.
 */

export type Rect = { x: number; y: number; w: number; h: number };
type Kind = 'img' | 'text' | 'box';
interface Snap {
  el: Element;
  rect: Rect;
  kind: Kind;
  /** a ready ghost node (not attached) with the piece's look */
  node: HTMLElement;
  /** opacity of the piece as seen (its ancestors' too) */
  op: number;
  text: string;
}
interface Capture {
  key: string;
  t: number;
  src: Element;
  pieces: Map<string, Snap>;
  gateDone: boolean;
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
const GATE_AT = 0.4;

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
  return { el, rect, kind, node, op, text };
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

const abbrOfId = (id: string, i: 2 | 3) => id.split('_')[i] ?? '';
const logoOf = (abbr: string) => findNFLTeam(abbr)?.logoUrl ?? '';
const slugOf = (u: string) => u.match(/teamlogos\/nfl\/500\/([a-z0-9]+)\.png/)?.[1] ?? u;
const sameSrc = (img: HTMLImageElement, url: string) => !!url && slugOf(img.currentSrc || img.src) === slugOf(url);
const normName = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** The pieces of a source (a tile, a row) in the page it sits on: role -> element */
export const piecesOf = (key: string, root: Element): Record<string, Element> => {
  const out: Record<string, Element> = {};
  const tag = (role: string) => root.querySelector(`[data-hp="${role}"]`);
  if (key.startsWith('game:')) {
    const id = key.slice(5);
    const imgs = [...root.querySelectorAll<HTMLImageElement>('img')].sort((x, y) => Number(!!x.closest('[aria-hidden="true"]')) - Number(!!y.closest('[aria-hidden="true"]')));
    const a = imgs.find((i) => sameSrc(i, logoOf(abbrOfId(id, 2))));
    const h = imgs.find((i) => i !== a && sameSrc(i, logoOf(abbrOfId(id, 3))));
    if (tag('lA') || a) out.lA = (tag('lA') ?? a)!;
    if (tag('lH') || h) out.lH = (tag('lH') ?? h)!;
    const sA = tag('sA');
    const sH = tag('sH');
    if (sA && sH) {
      out.sA = sA;
      out.sH = sH;
    }
  } else if (key.startsWith('player:')) {
    const pk = key.slice(7);
    const nm = tag('name');
    if (nm) out.name = nm;
    else {
      const last = normName(pk.split(':').slice(1).join(':').split(' ').slice(-1)[0] ?? '');
      if (last.length > 2) {
        let best: Element | null = null;
        const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
        for (let n = w.nextNode() as Element | null; n; n = w.nextNode() as Element | null) {
          if (n.children.length > 1) continue;
          const t = n.textContent ?? '';
          if (t.length > 40 || !normName(t).includes(last)) continue;
          if (!best || best.contains(n)) best = n;
        }
        if (best) out.name = best;
      }
    }
    const sp = tag('sprite') ?? root.querySelector('.game-sprite');
    if (sp) out.sprite = sp;
  } else if (key.startsWith('club:')) {
    const lg = tag('logo');
    const inner = lg instanceof HTMLImageElement ? lg : lg?.querySelector('img');
    if (inner) out.logo = inner;
    else {
      const url = logoOf(key.slice(5));
      // a watermark (inside aria-hidden art) is never the crest: the visible logo first
      const all = [...root.querySelectorAll<HTMLImageElement>('img')].filter((i) => sameSrc(i, url));
      const img = all.find((i) => !i.closest('[aria-hidden="true"]')) ?? all[0];
      if (img) out.logo = img;
      else if (root instanceof HTMLImageElement && sameSrc(root, url)) out.logo = root;
    }
  }
  return out;
};

const heroOf = (n: EventTarget | null): { key: string; el: HTMLElement } | null => {
  if (!(n instanceof Element)) return null;
  const h = n.closest<HTMLElement>('[data-hero]');
  if (h?.dataset.hero) return { key: h.dataset.hero, el: h };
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
      jobs.push(preloadChunks(['career', 'game']), loadStaticGameSeason(yearOfGame(id)), loadGameIds());
    } else if (key.startsWith('player:')) {
      jobs.push(loadPlayerExtras());
    } else if (key.startsWith('club:')) {
      jobs.push(import('@/components/clubseason/ClubSeasonSheet'));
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
    if (!heroOk()) return;
    const pieces = new Map<string, Snap>();
    for (const [role, el] of Object.entries(piecesOf(d.key, d.el))) pieces.set(role, snap(el, true));
    cap = { key: d.key, t: performance.now(), src: d.el, pieces, gateDone: false };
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

/** Is a fresh tap on `key` waiting to fly? (hashRoute asks, to fade the page instead of sliding it) */
export const heroPending = (key: string): boolean => fresh() && cap!.key === key && cap!.pieces.size > 0 && heroOk();
/** The page about to open should hold its first cascade until the hero is under way (reveal.tsx asks) */
export const heroGate = (prefix = 'game:'): Promise<void> | null => {
  if (!fresh() || !cap!.key.startsWith(prefix) || cap!.gateDone || !heroOk()) return null;
  return gatePromise();
};
let gateRes: (() => void) | null = null;
let gateP: Promise<void> | null = null;
const gatePromise = () => {
  if (!gateP) {
    gateP = new Promise<void>((r) => (gateRes = r));
    window.setTimeout(openGate, FRESH_MS + 400);
  }
  return gateP;
};
const openGate = () => {
  gateRes?.();
  gateRes = null;
  gateP = null;
  if (cap) cap.gateDone = true;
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

const place = (n: HTMLElement, r: Rect, kind: Kind) => {
  n.setAttribute('aria-hidden', 'true');
  n.className = `hero-ghost${n.className && kind === 'box' ? ` ${n.className}` : ''}`;
  const st = n.style;
  st.position = 'fixed';
  st.left = `${r.x}px`;
  st.top = `${r.y}px`;
  st.width = `${r.w}px`;
  st.height = `${r.h}px`;
  st.margin = '0';
  st.pointerEvents = 'none';
  st.transformOrigin = '50% 50%';
  st.contain = kind === 'text' ? 'layout style' : 'layout paint';
  st.animation = 'none';
  st.transition = 'none';
  st.visibility = 'visible';
  st.translate = 'none';
  if (kind === 'text') st.lineHeight = `${r.h}px`;
};

const centre = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

interface FlyOpts {
  dur: number;
  ease: string;
  holdSource?: boolean;
  sheet?: boolean;
}
/** One flight: pieces `a` (where they are) fly to `b` (where they land). Same shape: one ghost. Text: two ghosts, cross-fading over the last 30%. */
const fly = (key: string, pairs: { role: string; a: Snap; b: Snap }[], o: FlyOpts): Flight | null => {
  if (!pairs.length) return null;
  current?.finish();
  const layer = document.createElement('div');
  layer.className = 'hero-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  const anims: Animation[] = [];
  const holds: Animation[] = [];
  const timing = (extra: KeyframeAnimationOptions = {}): KeyframeAnimationOptions => ({ duration: o.dur, easing: o.ease, fill: 'both', ...extra });
  const f: Flight = {
    key,
    layer,
    anims,
    holds,
    roles: new Set(pairs.map((p) => p.role)),
    ended: false,
    until: performance.now() + o.dur,
    sheet: !!o.sheet,
    finish: () => {
      if (f.ended) return;
      f.ended = true;
      anims.forEach((a) => {
        try {
          a.cancel();
        } catch {
          /* gone */
        }
      });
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
  const hold = (el: Element, ms: number) => {
    try {
      holds.push(el.animate({ opacity: [0, 0] }, { duration: ms }));
    } catch {
      /* not animatable */
    }
  };
  for (const { a, b } of pairs) {
    const ca = centre(a.rect);
    const cb = centre(b.rect);
    const dx = cb.x - ca.x;
    const dy = cb.y - ca.y;
    const s = a.kind === 'text' ? b.rect.h / (a.rect.h || 1) : b.rect.w / (a.rect.w || 1);
    const ghostA = a.node;
    place(ghostA, a.rect, a.kind);
    layer.appendChild(ghostA);
    const to = `translate(${dx}px, ${dy}px) scale(${s})`;
    anims.push(ghostA.animate([{ transform: 'translate(0px, 0px) scale(1)' }, { transform: to }], timing()));
    if (a.kind === 'text') {
      const ghostB = b.node;
      place(ghostB, b.rect, b.kind);
      layer.appendChild(ghostB);
      anims.push(ghostB.animate([{ transform: `translate(${-dx}px, ${-dy}px) scale(${1 / s})` }, { transform: 'translate(0px, 0px) scale(1)' }], timing()));
      const fade = { duration: o.dur * 0.3, delay: o.dur * 0.7, easing: 'linear' };
      anims.push(ghostA.animate([{ opacity: a.op }, { opacity: 0 }], timing(fade)));
      anims.push(ghostB.animate([{ opacity: 0 }, { opacity: 1 }], timing(fade)));
    } else if (a.op < 1) {
      anims.push(ghostA.animate([{ opacity: a.op }, { opacity: 1 }], timing({ easing: 'linear' })));
    }
    hold(b.el, o.dur);
    if (o.holdSource !== false) hold(a.el, o.dur);
  }
  current = f;
  const last = anims.map((a) => a.finished.catch(() => undefined));
  void Promise.all(last).then(f.finish);
  window.setTimeout(f.finish, o.dur * 3 + 600); // never leave a ghost behind
  return f;
};

/* ---------------- landing ---------------- */

interface Landing {
  key: string[];
  resolve: () => Record<string, Element | null | undefined>;
  mode: 'page' | 'sheet';
}
const live = new Map<symbol, Landing>();

type Resolved = Record<string, Element | null | undefined>;
const sized = (el: Element | null | undefined): el is Element => {
  if (!el || !el.isConnected) return false;
  const r = layoutRect(el);
  return r.w > 0 && r.h > 0;
};

const waitFor = (get: () => Resolved, roles: string[], ms: number): Promise<Resolved> =>
  new Promise((resolve) => {
    const t0 = performance.now();
    const look = () => {
      let r: Resolved = {};
      try {
        r = get();
      } catch {
        r = {};
      }
      if (roles.some((k) => sized(r[k])) || performance.now() - t0 > ms) return resolve(r);
      requestAnimationFrame(look);
    };
    look();
  });

/** The key a landing answers to: a capture's key may carry the raw or the shown name, so both are tried */
const matches = (keys: string[]) => !!cap && keys.includes(cap.key);

const land = async (keys: string[], resolve: Landing['resolve'], mode: 'page' | 'sheet', id: symbol) => {
  // a second landing on the same key while the flight is on (the skeleton giving way to the real page) takes its targets over
  if (current && !current.ended && keys.includes(current.key)) return retarget(current, resolve);
  if (!matches(keys) || !fresh()) return;
  const c = cap!;
  cap = null;
  const finishGate = () => {
    if (!c.gateDone) openGate();
  };
  try {
    const roles = [...c.pieces.keys()];
    const found = await waitFor(resolve, roles, mode === 'sheet' ? 600 : 250);
    if (!live.has(id)) return finishGate();
    const pairs: { role: string; a: Snap; b: Snap }[] = [];
    let heroes = 0;
    const scored = new Set<string>();
    for (const role of roles) {
      const el = found[role];
      if (!sized(el) || !inView(layoutRect(el))) continue;
      const group = role === 'sA' || role === 'sH' ? 'score' : role;
      if (!scored.has(group)) {
        if (heroes >= MAX_HEROES) continue;
        scored.add(group);
        heroes++;
      }
      const a = c.pieces.get(role)!;
      // the real source is on the page being left: when it is still here, measure it afresh (a scroll since the tap)
      let b = snap(el, false);
      if (a.kind === 'text' && /^\d+$/.test(a.text)) b = { ...b, node: textLike(b.node, a.text) };
      if (a.kind === 'text' && b.kind !== 'text') continue;
      if (a.kind !== 'text' && b.kind === 'text') continue;
      pairs.push({ role, a, b });
    }
    if (!pairs.length) return finishGate();
    const dur = mode === 'page' ? pageMs() : sheetMs();
    const ease = mode === 'page' ? viewEase() : drawerEase();
    const f = fly(c.key, pairs, { dur, ease, sheet: mode === 'sheet' });
    if (f && mode === 'page') flewIn = c.key;
    if (!f) return finishGate();
    window.setTimeout(finishGate, dur * GATE_AT);
  } catch {
    current?.finish();
    finishGate();
  }
};
const textLike = (n: HTMLElement, text: string) => {
  n.textContent = text;
  return n;
};

/** A flight already under way whose target page was swapped (skeleton to page): hold the new targets for what is left of it */
const retarget = (f: Flight, resolve: Landing['resolve']) => {
  const left = f.until - performance.now();
  if (left <= 30) return;
  void waitFor(resolve, [...f.roles], 120).then((found) => {
    if (f.ended) return;
    for (const role of f.roles) {
      const el = found[role];
      if (!sized(el)) continue;
      try {
        f.holds.push(el.animate({ opacity: [0, 0] }, { duration: Math.max(0, f.until - performance.now()) }));
      } catch {
        /* not animatable */
      }
    }
  });
};

/**
 * The destination of a hero: in a layout effect, offers `keys` (the same key a source carries: game:<id>, player:<POS:Name>,
 * club:<abbr>) and a resolver from role to element. Pages fly over the view duration, sheets over the sheet's. The same
 * registration is what a Back reads to fly the pieces home (`mode: 'page'`).
 */
export const useHeroLanding = (keys: string[], resolve: Landing['resolve'], mode: 'page' | 'sheet' = 'page', active = true) => {
  const id = useRef(Symbol('hero'));
  const res = useRef(resolve);
  res.current = resolve;
  const k = keys.join('|');
  useLayoutEffect(() => {
    if (!active || !keys.length) return;
    const me = id.current;
    const go = () => res.current();
    live.set(me, { key: keys, resolve: go, mode });
    // after this commit has finished (the scroll reset, the route's own layout effects) and before it paints
    queueMicrotask(() => void land(keys, go, mode, me));
    return () => {
      live.delete(me);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, mode, active]);
};

/* ---------------- flying home (Back, a sheet closing) ---------------- */

const inView = (r: Rect) => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const ix = Math.max(0, Math.min(r.x + r.w, vw) - Math.max(r.x, 0));
  const iy = Math.max(0, Math.min(r.y + r.h, vh) - Math.max(r.y, 0));
  return r.w > 0 && r.h > 0 && (ix * iy) / (r.w * r.h) >= 0.5;
};

/** A source on the page for `key`: a [data-hero] with that key, or (players) a row carrying the player's key; never inside `not` */
const sourcesFor = (key: string, not?: Element | null): HTMLElement[] => {
  const sel = key.startsWith('player:') ? `[data-hero="${CSS.escape(key)}"], [data-player-key="${CSS.escape(key.slice(7))}"]` : `[data-hero="${CSS.escape(key)}"]`;
  return [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => !(not && not.contains(e)) && !e.closest('[role="dialog"]'));
};

/** The page that opened with a flight (its source is on the page Back returns to); only that page flies home */
let flewIn: string | null = null;
let back: { key: string; pieces: Map<string, Snap>; t: number } | null = null;
/** Is a Back's flight home waiting for its page (hashRoute asks, to fade the returned page instead of sliding it) */
export const heroBackPending = (): boolean => !!back && performance.now() - back.t < 800 && heroOk();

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

const onPop = () => {
  if (current && !current.sheet) current.finish();
  back = null;
  if (!heroOk()) return;
  for (const l of live.values()) {
    if (l.mode !== 'page') continue;
    try {
      const pieces = snapPieces(l.resolve());
      if (pieces.size && flewIn === l.key[0]) back = { key: l.key[0], pieces, t: performance.now() };
    } catch {
      back = null;
    }
    if (back) break;
  }
};

/** The route has committed after a Back: fly the old page's pieces into the source on the page that came back, if it is there (up to 300 ms) */
const onRouted = () => {
  const b = back;
  if (!b || performance.now() - b.t > 900) return;
  back = null;
  flewIn = null;
  const t0 = performance.now();
  const look = () => {
    if (current && !current.ended) return;
    const srcs = sourcesFor(b.key).filter((e) => inView(layoutRect(e)));
    for (const el of srcs) {
      const dst = piecesOf(b.key, el);
      const pairs: { role: string; a: Snap; b: Snap }[] = [];
      let heroes = 0;
      const seen = new Set<string>();
      for (const [role, a] of b.pieces) {
        const d = dst[role];
        if (!sized(d)) continue;
        const g = role === 'sA' || role === 'sH' ? 'score' : role;
        if (!seen.has(g)) {
          if (heroes >= MAX_HEROES) continue;
          seen.add(g);
          heroes++;
        }
        const bs = snap(d, false);
        if ((a.kind === 'text') !== (bs.kind === 'text')) continue;
        if (a.kind === 'text' && /^\d+$/.test(bs.text)) a.node = textLike(a.node, bs.text);
        pairs.push({ role, a, b: bs });
      }
      if (pairs.length) {
        try {
          fly(b.key, pairs, { dur: pageMs(), ease: viewEase() });
        } catch {
          current?.finish();
        }
        return;
      }
    }
    if (performance.now() - t0 < 300) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};

/**
 * A sheet is closing (or about to): fly its pieces into the source row if it is still on screen. Call at the start of the exit,
 * while the sheet is still in the DOM. Returns true when a flight started (the sheet then fades under it).
 */
export const heroFlyHome = (keys: string[], resolve: Landing['resolve'], ms?: number): boolean => {
  if (!heroOk()) return false;
  try {
    const pieces = snapPieces(resolve());
    if (!pieces.size) return false;
    for (const key of keys) {
      for (const el of sourcesFor(key)) {
        if (!inView(layoutRect(el))) continue;
        const dst = piecesOf(key, el);
        const pairs: { role: string; a: Snap; b: Snap }[] = [];
        for (const [role, a] of pieces) {
          const d = dst[role];
          if (!sized(d)) continue;
          const bs = snap(d, false);
          if ((a.kind === 'text') !== (bs.kind === 'text')) continue;
          pairs.push({ role, a, b: bs });
        }
        if (pairs.length && pairs.length <= 4) return !!fly(key, pairs.slice(0, 4), { dur: ms ?? sheetCloseMs(), ease: drawerEase(), sheet: true });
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
/** Once, from the app's entry: the tap listener and the Back / route listeners */
export const installHero = () => {
  if (installed || !vis()) return;
  installed = true;
  const cap0 = { capture: true, passive: true } as const;
  document.addEventListener('pointerdown', onDown, cap0);
  document.addEventListener('pointermove', onMove, cap0);
  document.addEventListener('pointerup', onUp, cap0);
  document.addEventListener('pointercancel', onCancel, cap0);
  window.addEventListener('popstate', onPop, true);
  window.addEventListener('rv:routed', onRouted);
};
