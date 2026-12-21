import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { thud, tick } from '@/utils/haptics';
import type { PackType } from '@/utils/collection';
import CollectibleCard from './CollectibleCard';
import CardBackArt from './CardBackArt';
import { Flipper, type DeckItem } from './PackDeck';
import { packRewards, type WrapperSkin } from './packRewards';
import { getTeamColors, liftForDarkBg } from '@/utils/teamColors';
import { botDy, createBlade, flightFrames, gashSlash, gashSplit, gashCover, newGash, type Blade, type Gash, type Pt as GPt } from './slasher';
import { BODY_CLIP, PackFoil, PH, PW, SHELL_CLIP, STRIP_CLIP, TY } from './PackWrap';
import './packRip.css';

/*
 * The phone's pack opening (owner, 2026-12-20: "I like A but with the C bottom line where all the cards settle and then the
 * hold to reveal", then "for the hold to reveal make sure the walkout plays ... find a way to integrate the back of the card
 * within the opening as well"):
 *
 *   sealed  the foil pack hangs in the dark; drag a finger along the top seal and the cellophane strip tears off behind it
 *           (a tap tears it too). When it is off, PackOpening rolls the pack.
 *   rise    the stack climbs out of the torn mouth from behind the pack's front (it never appears: it starts inside the pack,
 *           below the tear line, hidden by the wrapper's body), the empty pack drops away and the stack settles in the middle.
 *   play    flick the top card away (a tap flicks it too); it flies, shrinks and lands in its slot of the tray along the bottom.
 *           A card that walks out has a blank white front and a glow that builds as it nears the top: press and hold it, the
 *           bar fills and the card shakes harder, then the real walkout plays (PackOpening's Walkout) and the card settles into
 *           the tray. A pack can hold several; each is held in turn.
 *   end     the tray opens into the whole pull (a grid that fills the screen); tap any card (in the tray too, as soon as it
 *           has landed) and it comes up big; tap it to turn it over to its info back (CardBack), swipe for the next card.
 *
 * What the pack knows is PackOpening's (the roll, the walkout, the stamps, the shards, the crowd): this asks for it
 * (`onReveal`) and shows what it is told. A normal card is face up from the moment it rises and never spins; only the
 * walkout card is blank. Moves are transform / opacity only: the finger and the fling are written per frame from rAF, every
 * other move is a compositor animation or a CSS transition.
 */

export interface RipHandle {
  /** One step for the keyboard: tear, flick the top card, or finish a held walkout */
  advance: () => void;
}

interface PackRipProps {
  type: PackType;
  /** The line under the wrapper's title ("4 cards · Silver+ inside") */
  sub: string;
  items: DeckItem[];
  /** Which cards the pack has turned up (walkouts turn up when their hold is done and the walkout has played) */
  revealed: boolean[];
  total: number;
  /** The strip is off: PackOpening rolls the pack (items arrive on the next render) */
  onTear: () => void;
  /** A finger (or mouse) has started on the seal: the pack can be rolled now, while nothing moves yet */
  onArm?: () => void;
  /** Card k is let go (flicked, or its hold is done): the pack turns it up, and may start its walkout */
  onReveal: (k: number) => void;
  /** The stack has settled and takes touch */
  onReady: () => void;
  /** Every card is in the tray and the tray has opened (called once) */
  onEnd: () => void;
  /** The pack was finished from outside (Skip, reduced motion): everything goes to the end layout at once */
  ended?: boolean;
  /** A walkout is playing over the pack */
  walking?: boolean;
  summary?: ReactNode;
  registerEl?: (k: number, el: HTMLElement | null) => void;
  extras?: (k: number) => ReactNode;
  onFlash?: (n: number) => void;
  onDrag?: (on: boolean) => void;
  controlRef?: MutableRefObject<RipHandle | null>;
}

const OFFS: [number, number, number][] = [
  [0, 0, 0],
  [6, 9, -3],
  [-7, 17, 2.5],
  [8, 24, -2],
  [-5, 30, 1.5],
];
const DIMS = [0, 0.32, 0.5, 0.62, 0.7];
const HOLD_MS = 1150;
const TAP_PX = 8;
interface RevealState {
  k: number;
  mode: 'slash' | 'scratch';
  r: DOMRect;
  g: Gash;
  prev: Pt | null;
  done: boolean;
}
/** A walkout card's scratch-off: a grid of cells, each rubbed clear by the blade; the card back is clipped with the holes */
interface Scratch {
  cols: number;
  rows: number;
  /** cell size in the card's layout px */
  cw: number;
  chh: number;
  hit: Uint8Array;
  n: number;
  raf: number;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const tf = (x: number, y: number, r: number, s: number) => `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) rotate(${r.toFixed(2)}deg) scale(${s.toFixed(4)})`;
const now = () => performance.now();
const calm = () => reducedMotion() || document.documentElement.dataset.perf === 'lite';

interface Pt {
  x: number;
  y: number;
}
interface Lay {
  W: number;
  H: number;
  sc: number;
  /** pack top-left in the root's box */
  px: number;
  py: number;
  CW: number;
  CH: number;
  /** the header's bottom edge in the root's box (the card never goes above it) */
  hb: number;
  /** the stack's anchor (card centre of the top card) */
  cy: number;
  tw: number;
  trayTop: number;
  barTop: number;
  tray: Pt[];
  gw: number;
  grid: Pt[];
  hintH: number;
}
const HINT_H = 50;
/** Row-by-row positions of n tiles of width `w` (rows centred), starting at `top` */
const rowsOf = (n: number, per: number, w: number, gap: number, W: number, top: number): Pt[] => {
  const th = w * 1.42;
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const r = Math.floor(k / per);
    const inRow = Math.min(per, n - r * per);
    const c = k - r * per;
    out.push({ x: W / 2 + (c - (inRow - 1) / 2) * (w + gap), y: top + r * (th + gap) + th / 2 });
  }
  return out;
};
const layoutFor = (W: number, H: number, n0: number, hb = 0): Lay => {
  const n = Math.max(1, n0);
  // the tray: one row of up to 6 (two rows beyond that), the tile as wide as the row allows
  const per = n <= 6 ? n : Math.ceil(n / Math.ceil(n / 6));
  const gap = 7;
  const tw = Math.floor(Math.min(66, (W - 24 - gap * (per - 1)) / per));
  const rows = Math.ceil(n / per);
  const trayH = rows * tw * 1.42 + (rows - 1) * gap;
  const trayTop = H - HINT_H - 6 - trayH;
  const barTop = trayTop - 26;
  const playBottom = barTop - 6;
  const playTop = Math.max(4, hb + 4);
  const CW = Math.max(120, Math.min(0.7 * W, (playBottom - playTop - 36) / 1.42, 310));
  const CH = CW * 1.42;
  const cy = playTop + (playBottom - playTop - CH - 34) / 2 + CH / 2;
  const sc = Math.min(1.15, (W - 56) / PW, (H - HINT_H - 60) / PH);
  // the end layout: the whole pull as big as the screen allows
  const ggap = 10;
  // (under the header's second row: the shards chip)
  const gridTop = Math.max(52, hb + 6);
  const areaH = H - HINT_H - 12 - gridTop;
  // as many columns as give the biggest tiles
  let cols = 1;
  let gw = 0;
  for (let c = n; c >= 1; c--) {
    const rws = Math.ceil(n / c);
    const w = Math.floor(Math.min(170, (W - 28 - ggap * (c - 1)) / c, (areaH - ggap * (rws - 1)) / rws / 1.42));
    if (w > gw + 0.5) {
      gw = w;
      cols = c;
    }
  }
  const grows = Math.ceil(n / cols);
  const gridH = grows * gw * 1.42 + (grows - 1) * ggap;
  return {
    W,
    H,
    sc,
    px: W / 2 - (PW * sc) / 2,
    py: H - HINT_H - 22 - PH * sc,
    CW,
    CH,
    hb,
    cy,
    tw,
    trayTop,
    barTop,
    tray: rowsOf(n, per, tw, gap, W, trayTop),
    gw,
    grid: rowsOf(n, cols, gw, ggap, W, gridTop + (areaH - gridH) / 2),
    hintH: HINT_H,
  };
};

/** One card's two faces. Memoized on what it draws, so moving the card never re-renders it. */
const CardFace = memo(({ item, total, live, walkout, mark }: { item: DeckItem; total: number; live: boolean; walkout: boolean; mark: string }) => {
  const c = item.info;
  return (
    <>
      <div className="pr-front">
        <CollectibleCard
          owned
          player={c.player}
          tier={item.tier}
          finish={item.finish}
          variant={item.variant}
          kit={item.kit}
          prizm={item.prizm}
          live={live}
          ovr={c.ovr}
          number={c.number}
          stats={c.stats}
          setNo={c.setNo}
          setTotal={total}
          {...item.front}
        />
      </div>
      {walkout && (
        <div className="pr-under" aria-hidden="true" />
      )}
      {walkout && (
        <div className="pr-blank" aria-hidden="true">
          <CardBackArt mark={mark} />
        </div>
      )}
    </>
  );
});
CardFace.displayName = 'CardFace';

/** The foil pack: three drawings of one wrapper (body, the strip still sealed, the strip being peeled) */
const Wrapper = memo(({ type, sub, skin }: { type: PackType; sub: string; skin?: WrapperSkin }) => (
  <>
    {(['is-body', 'is-ss', 'is-peel'] as const).map((cls) => (
      <div key={cls} className={cn('pr-part', cls)}>
        <div className="pr-cw">
          <div className="pr-pc" style={{ clipPath: SHELL_CLIP }}>
            <div className="pr-jc" style={{ clipPath: cls === 'is-body' ? BODY_CLIP : STRIP_CLIP }}>
              <PackFoil type={type} sub={sub} skin={skin} />
            </div>
          </div>
        </div>
      </div>
    ))}
  </>
));
Wrapper.displayName = 'Wrapper';

type Stage = 'sealed' | 'rise' | 'play' | 'end';
type Pos = 'stack' | 'fly' | 'tray' | 'grid';

interface Engine {
  stage: Stage;
  top: number;
  pos: Pos[];
  flying: number;
  lay: Layout | null;
  endReq: boolean;
  endSent: boolean;
  walkK: number;
  /** the pack was slashed open: the cards start in the pack's base, clipped there */
  cutBase: boolean;
  insp: boolean;
  drag: { id: number; x0: number; y0: number; dx: number; dy: number; k: number; moved: boolean; t0: number; pts: { t: number; x: number; y: number }[]; hold: boolean; raf: number } | null;
  hold: { k: number; t0: number; raf: number; ticks: number } | null;
  timers: number[];
  anims: Animation[];
  tear: { p: number; target: number; drag: boolean; done: boolean; raf: number; started: boolean; tickAt: number };
  confetti: Record<number, boolean>;
}
type Layout = Lay;

const PackRip = ({ type, sub, items, revealed, total, onTear, onArm, onReveal, onReady, onEnd, ended, walking, summary, registerEl, extras, onFlash, onDrag, controlRef }: PackRipProps) => {
  const n = items.length;
  const rootRef = useRef<HTMLDivElement>(null);
  const rigBox = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const pwRef = useRef<HTMLDivElement>(null);
  const zoneRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [rw] = useState(packRewards);
  const slashRef = useRef<HTMLDivElement>(null);
  const slashCv = useRef<HTMLCanvasElement>(null);
  const slRef = useRef<Blade | null>(null);
  const revRef = useRef<RevealState | null>(null);
  const scratches = useRef<Record<number, Scratch>>({});
  const cardGash = useRef<Record<number, Gash>>({});
  const revealMode = rw.reveal;
  const slashOn = rw.tear != null && rw.tear !== undefined;
  const chevRef = useRef<HTMLDivElement>(null);
  const perfRef = useRef<HTMLDivElement>(null);
  const cardsRef = useRef<HTMLDivElement>(null);
  const stkRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLSpanElement>(null);
  const cardEls = useRef<(HTMLDivElement | null)[]>([]);
  const [lay, setLay] = useState<Lay | null>(null);
  const [stage, setStageS] = useState<Stage>('sealed');
  const [top, setTop] = useState(0);
  const [landed, setLanded] = useState<boolean[]>([]);
  const [insp, setInsp] = useState<{ k: number; from: 'tile' | 'left' | 'right' } | null>(null);
  const [torn, setTorn] = useState(false);
  const [hint, setHintS] = useState({ t: rw.tear ? 'Slash across the pack' : 'Drag across the top to tear', hot: false });
  const E = useRef<Engine>({
    stage: 'sealed',
    top: 0,
    pos: [],
    flying: 0,
    lay: null,
    endReq: false,
    endSent: false,
    walkK: -1,
    cutBase: false,
    insp: false,
    drag: null,
    hold: null,
    timers: [],
    anims: [],
    tear: { p: 0, target: 0, drag: false, done: false, raf: 0, started: false, tickAt: 0 },
    confetti: {},
  });
  const armed = useRef(false);
  const P = useRef({ items, revealed, onTear, onArm, onReveal, onReady, onEnd, onFlash, onDrag, walking: !!walking, ended: !!ended });
  P.current = { items, revealed, onTear, onArm, onReveal, onReady, onEnd, onFlash, onDrag, walking: !!walking, ended: !!ended };

  const setStage = (s: Stage) => {
    E.current.stage = s;
    setStageS(s);
  };
  const later = (fn: () => void, ms: number) => {
    E.current.timers.push(window.setTimeout(fn, ms));
  };
  const track = (a: Animation) => {
    E.current.anims.push(a);
    return a;
  };
  const card = (k: number) => cardEls.current[k] ?? null;
  const setHint = (t: string, hot = false) => setHintS({ t, hot });
  const slotPose = (L: Lay, k: number) => {
    const p = L.tray[k];
    return tf(p.x - L.W / 2, p.y - L.cy, 0, L.tw / L.CW);
  };
  const gridPose = (L: Lay, k: number) => {
    const p = L.grid[k];
    return tf(p.x - L.W / 2, p.y - L.cy, 0, L.gw / L.CW);
  };

  // ---------- Layout ----------
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const set = () => {
      const r = root.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const W = Math.round(r.width);
      const H = Math.round(r.height);
      // the dialog header (title, description, the shards chip, which wraps to a second row on a phone) is
      // drawn over this box: the card stays below its bottom edge
      const head = root.closest('.tn-ui')?.querySelector<HTMLElement>('.tn-head') ?? null;
      const hb = head ? Math.max(0, Math.ceil(head.getBoundingClientRect().bottom - r.top)) : 0;
      setLay((old) => (old && old.W === W && old.H === H && old.hb === hb && old.tray.length === Math.max(1, n) ? old : layoutFor(W, H, n, hb)));
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(root);
    const headEl = root.closest('.tn-ui')?.querySelector<HTMLElement>('.tn-head');
    if (headEl) ro.observe(headEl);
    return () => ro.disconnect();
  }, [n]);
  useLayoutEffect(() => {
    E.current.lay = lay;
    if (lay) {
      // a resize while cards are in the tray or the grid re-seats them where they belong (no animation)
      const e = E.current;
      if (e.stage === 'play' || e.stage === 'end') poseAll(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lay]);

  // ---------- Poses ----------
  const stackPose = (k: number) => {
    const e = E.current;
    const d = k - e.top;
    const o = OFFS[Math.min(Math.max(d, 0), 4)];
    const s = 1 - Math.min(Math.max(d, 0), 4) * 0.035;
    if (d === 1 && items[k]?.walkout) return tf(15, 13, 5, 0.97);
    return tf(o[0], o[1], o[2], s);
  };
  /** Seats every card that is not in flight where it belongs for the stage */
  const poseAll = (instant = false) => {
    const e = E.current;
    const L = e.lay;
    if (!L || L.tray.length !== items.length) return;
    items.forEach((it, k) => {
      const el = card(k);
      if (!el || e.pos[k] === 'fly') return;
      if (e.drag?.k === k) return;
      const d = k - e.top;
      if (instant) el.style.transition = 'none';
      const p = e.pos[k] ?? 'stack';
      if (p === 'tray') el.style.transform = slotPose(L, k);
      else if (p === 'grid') el.style.transform = gridPose(L, k);
      else if (e.stage === 'play') {
        el.style.transform = stackPose(k);
        el.style.zIndex = String(50 - d);
        el.style.setProperty('--dim', String(DIMS[Math.min(Math.max(d, 0), 4)]));
        if (it.walkout && it.show !== false) {
          if (d >= 0 && d <= 2) el.dataset.tease = d === 2 ? '1' : '2';
          else delete el.dataset.tease;
        }
      }
      if (instant) {
        void el.offsetWidth;
        el.style.transition = '';
      }
    });
  };

  // ---------- The tear ----------
  const renderTear = () => {
    const t = E.current.tear;
    t.raf = 0;
    t.p += (t.target - t.p) * 0.45;
    if (t.target - t.p < 0.4) t.p = t.target;
    const p = t.p;
    const root = rigRef.current;
    const ss = root?.querySelector<HTMLElement>('.is-ss > .pr-cw');
    const sp = root?.querySelector<HTMLElement>('.is-peel');
    const spc = sp?.firstElementChild as HTMLElement | null;
    if (!ss || !sp || !spc) return;
    // The cut is a sliding window (overflow box moved one way, its drawing the other): transforms only, so the phone's
    // compositor moves it without repainting. An animated clip-path repainted both full-size wrapper drawings each frame.
    const ssIn = ss.firstElementChild as HTMLElement | null;
    const spIn = spc.firstElementChild as HTMLElement | null;
    ss.style.transform = `translateX(${p}px)`;
    if (ssIn) ssIn.style.transform = `translateX(${-p}px)`;
    spc.style.transform = `translateX(${p - PW}px)`;
    if (spIn) spIn.style.transform = `translateX(${PW - p}px)`;
    sp.style.transformOrigin = `${p}px ${TY}px`;
    const th = p > 1 ? 9 + 30 * (p / PW) : 0;
    sp.style.transform = `rotate(${th}deg) translate(0,-2px)`;
    const tip = tipRef.current;
    if (tip) {
      tip.style.transform = `translate(${p}px,${TY}px)`;
      tip.style.opacity = t.drag ? '1' : '0';
    }
    // a light tap every so often along the tear
    const stepAt = Math.floor(p / 26);
    if (t.drag && stepAt > t.tickAt) {
      t.tickAt = stepAt;
      tick();
    }
    if (p !== t.target || t.drag) t.raf = requestAnimationFrame(renderTear);
    if (p >= PW - 1 && !t.done) finishTear();
  };
  const kickTear = () => {
    const t = E.current.tear;
    if (!t.raf) t.raf = requestAnimationFrame(renderTear);
  };
  const startTearUi = () => {
    const t = E.current.tear;
    if (t.started) return;
    t.started = true;
    if (perfRef.current) perfRef.current.style.display = 'none';
    if (chevRef.current) chevRef.current.style.display = 'none';
    setHint('');
  };
  /** where the pack sits on the slasher canvas: origin px and px per pack unit */
  const packGeom = () => {
    const pw = pwRef.current;
    const cv = slashCv.current;
    if (!pw || !cv) return null;
    const r = pw.getBoundingClientRect();
    const c = cv.getBoundingClientRect();
    return { ox: r.left - c.left, oy: r.top - c.top, k: r.width / PW, r };
  };
  /** a plain tear (tap or Enter) in slasher mode: the blade's edge runs along the seal */
  function plainBladeFx() {
    const sl = slRef.current;
    const g = packGeom();
    if (!sl || !g) return;
    sl.target(null, g.ox, g.oy, g.k);
    sl.cut([{ x: 0, y: TY }, { x: PW, y: TY }], 1, () => 0);
  }
  /** shake the whole rig for a beat (the cut's blow) */
  const shakeRig = () => {
    const rig = rigRef.current;
    if (!rig || calm()) return;
    const f: Keyframe[] = [];
    for (let i = 0; i < 9; i++) {
      const a = (1 - i / 9) * 6;
      f.push({ transform: `translate(${((Math.random() - 0.5) * 2 * a).toFixed(1)}px,${((Math.random() - 0.5) * 2 * a).toFixed(1)}px)` });
    }
    f.push({ transform: 'translate(0,0)' });
    rig.animate(f, { duration: 320, delay: 75, easing: 'linear' });
  };
  /** The swipes have run edge to edge: the real wrapper is cut along the fitted line, the top flies off, the rest settles */
  function finishCut(g: Gash, dir: number) {
    const e = E.current;
    const t = e.tear;
    if (t.done) return;
    t.done = true;
    t.drag = false;
    if (zoneRef.current) zoneRef.current.style.display = 'none';
    if (tipRef.current) tipRef.current.style.display = 'none';
    if (perfRef.current) perfRef.current.style.display = 'none';
    if (chevRef.current) chevRef.current.style.display = 'none';
    setHint('');
    P.current.onDrag?.(false);
    const pw = pwRef.current;
    const rig = rigRef.current;
    const { path, top, bot } = gashSplit(g);
    const parts = rig ? Array.from(rig.querySelectorAll<HTMLElement>('.is-body, .is-ss')) : [];
    if (pw && parts.length) {
      const poly = (pts: Pt[]) => `polygon(${pts.map((q) => `${q.x.toFixed(1)}px ${q.y.toFixed(1)}px`).join(',')})`;
      const mk = (pts: Pt[], half: string) => {
        const w = document.createElement('div');
        w.className = 'pr-cutp';
        w.dataset.half = half;
        w.style.clipPath = poly(pts);
        parts.forEach((q) => w.appendChild(q.cloneNode(true)));
        pw.appendChild(w);
        return w;
      };
      const wTop = mk(top, 'top');
      const wBot = mk(bot, 'bot');
      parts.forEach((q) => (q.style.display = 'none'));
      // the peel's copy of the strip sits on top of both; left showing, the top looked like it stayed on the pack (owner)
      rig?.querySelectorAll<HTMLElement>('.is-peel').forEach((q) => (q.style.display = 'none'));
      if (calm()) {
        wTop.style.display = 'none';
      } else {
        const c = top.reduce((m, q) => ({ x: m.x + q.x / top.length, y: m.y + q.y / top.length }), { x: 0, y: 0 });
        const f = flightFrames(dir, c, 1);
        wTop.style.transformOrigin = `${c.x}px ${c.y}px`;
        wTop.animate(f.top, { duration: 1100, delay: 75, easing: 'linear', fill: 'both' }).onfinish = () => (wTop.style.display = 'none');
        wBot.animate(f.bot, { duration: 1100, delay: 75, easing: 'linear', fill: 'both' });
      }
    }
    const sl = slRef.current;
    const geo = packGeom();
    if (sl && geo) {
      sl.target(g, geo.ox, geo.oy, geo.k);
      sl.cut(path, dir, (age) => botDy(Math.max(0, age - 0.075)) * geo.k);
    }
    shakeRig();
    e.cutBase = true;
    P.current.onFlash?.(3);
    P.current.onTear();
    setTorn(true);
  }

  function finishTear() {
    const e = E.current;
    const t = e.tear;
    if (t.done) return;
    t.done = true;
    t.drag = false;
    if (zoneRef.current) zoneRef.current.style.display = 'none';
    if (tipRef.current) tipRef.current.style.display = 'none';
    plainBladeFx();
    P.current.onDrag?.(false);
    const rig = rigRef.current;
    const ssEl = rig?.querySelector<HTMLElement>('.is-ss');
    if (ssEl) ssEl.style.display = 'none';
    const sp = rig?.querySelector<HTMLElement>('.is-peel');
    if (sp) {
      const th = 39;
      const a = sp.animate(
        [
          { transform: `rotate(${th}deg) translate(0,-2px)`, opacity: 1 },
          { transform: `rotate(${th + 50}deg) translate(60px,-260px)`, opacity: 0 },
        ],
        { duration: calm() ? 1 : 560, easing: 'cubic-bezier(.3,0,.9,.6)', fill: 'forwards' },
      );
      a.onfinish = () => (sp.style.display = 'none');
    }
    P.current.onFlash?.(3);
    P.current.onTear();
    setTorn(true);
  }
  // the tear: drag along the top seal, or tap it
  useEffect(() => {
    const zone = zoneRef.current;
    if (!zone) return;
    const t = E.current.tear;
    let down: { x: number; at: number; id: number } | null = null;
    const X = (ev: PointerEvent) => {
      const r = zone.getBoundingClientRect();
      return (ev.clientX - r.left) * (PW / r.width);
    };
    const onDown = (ev: PointerEvent) => {
      if (t.done || E.current.stage !== 'sealed') return;
      const x = X(ev);
      // (a finger must start near where the tear has got to; a mouse can click anywhere on the seal)
      if (ev.pointerType !== 'mouse' && x > t.p + 96) return;
      zone.setPointerCapture?.(ev.pointerId);
      down = { x: ev.clientX, at: now(), id: ev.pointerId };
      if (!armed.current) {
        armed.current = true;
        P.current.onArm?.();
      }
      t.drag = true;
      t.target = Math.max(t.target, clamp(x, 0, PW));
      startTearUi();
      P.current.onDrag?.(true);
      kickTear();
    };
    const onMove = (ev: PointerEvent) => {
      if (!t.drag || !down || ev.pointerId !== down.id) return;
      t.target = Math.max(t.target, clamp(X(ev), 0, PW));
      kickTear();
    };
    const onUp = (ev: PointerEvent) => {
      if (!t.drag) return;
      t.drag = false;
      P.current.onDrag?.(false);
      const moved = down ? Math.abs(ev.clientX - down.x) : 0;
      // a tap, or a drag past halfway, tears it the rest of the way
      if (moved < TAP_PX || t.target > PW * 0.55) t.target = PW;
      kickTear();
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      ev.stopPropagation();
      autoTear();
    };
    if (slashOn) {
      // the free-roam slasher layer takes the pointer; the seal keeps only the keyboard
      zone.addEventListener('keydown', onKey);
      return () => zone.removeEventListener('keydown', onKey);
    }
    zone.addEventListener('pointerdown', onDown);
    zone.addEventListener('pointermove', onMove);
    zone.addEventListener('pointerup', onUp);
    zone.addEventListener('pointercancel', onUp);
    zone.addEventListener('keydown', onKey);
    return () => {
      zone.removeEventListener('pointerdown', onDown);
      zone.removeEventListener('pointermove', onMove);
      zone.removeEventListener('pointerup', onUp);
      zone.removeEventListener('pointercancel', onUp);
      zone.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!lay]);

  // the slasher: one canvas over the dialog draws the blade. Slash anywhere across the pack: every move over it adds to the
  // cut; once the swipes run edge to edge the pack is cut along the fitted line.
  useEffect(() => {
    const layer = slashRef.current;
    const cv = slashCv.current;
    if (!layer || !cv) return;
    const sl = createBlade(cv, rw.tear ?? 'blade', calm());
    slRef.current = sl;
    sl.resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => sl.resize()) : null;
    ro?.observe(cv);
    const t = E.current.tear;
    const gash = newGash(PW, PH);
    let pct = -1;
    let st: { id: number; pu: number | null; pv: number; len: number; lastX: number; lastY: number } | null = null;
    const pt = (ev: PointerEvent) => {
      const geo = packGeom();
      if (!st || !geo) return;
      const c = cv.getBoundingClientRect();
      const u = (ev.clientX - geo.r.left) / geo.k;
      const v = (ev.clientY - geo.r.top) / geo.k;
      sl.move(ev.clientX - c.left, ev.clientY - c.top);
      st.len += Math.hypot(ev.clientX - st.lastX, ev.clientY - st.lastY);
      st.lastX = ev.clientX;
      st.lastY = ev.clientY;
      if (st.pu != null) {
        const res = gashSlash(gash, { x: st.pu, y: st.pv }, { x: u, y: v }, performance.now());
        if (res.t === 'hit') {
          if (!armed.current) {
            armed.current = true;
            P.current.onArm?.();
            if (perfRef.current) perfRef.current.style.display = 'none';
            if (chevRef.current) chevRef.current.style.display = 'none';
          }
          sl.hit((res.p0.x + res.p1.x) / 2, (res.p0.y + res.p1.y) / 2, res.dir, 5);
          tick();
          if (res.complete) {
            finishCut(gash, res.dir);
            st = null;
            return;
          }
          const p = Math.round(gashCover(gash) * 100);
          if (p !== pct) {
            pct = p;
            setHint(`${p}% cut · keep slashing`);
          }
        }
      }
      st.pu = u;
      st.pv = v;
    };
    const down = (ev: PointerEvent) => {
      if (t.done || E.current.stage !== 'sealed') return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      layer.setPointerCapture?.(ev.pointerId);
      // the pack holds still while it is slashed
      if (pwRef.current) pwRef.current.style.animation = 'none';
      sl.resize();
      const geo = packGeom();
      if (!geo) return;
      const c = cv.getBoundingClientRect();
      sl.target(gash, geo.ox, geo.oy, geo.k);
      sl.down(ev.clientX - c.left, ev.clientY - c.top);
      st = { id: ev.pointerId, pu: null, pv: 0, len: 0, lastX: ev.clientX, lastY: ev.clientY };
      pt(ev);
    };
    const move = (ev: PointerEvent) => {
      if (!st || ev.pointerId !== st.id || t.done) return;
      const evs = ev.getCoalescedEvents?.();
      if (evs && evs.length > 1) for (const e2 of evs) pt(e2);
      else pt(ev);
    };
    const up = (ev: PointerEvent, cancelled: boolean) => {
      if (!st || ev.pointerId !== st.id) return;
      const s0 = st;
      st = null;
      sl.up();
      if (t.done || cancelled) return;
      if (s0.len < TAP_PX) {
        // a tap on the pack tears it open (as Enter does)
        const geo = packGeom();
        if (geo && ev.clientX >= geo.r.left && ev.clientX <= geo.r.right && ev.clientY >= geo.r.top && ev.clientY <= geo.r.bottom) {
          if (!armed.current) {
            armed.current = true;
            P.current.onArm?.();
          }
          autoTear();
        }
      }
    };
    const upH = (ev: PointerEvent) => up(ev, false);
    const cancelH = (ev: PointerEvent) => up(ev, true);
    if (slashOn) {
      layer.addEventListener('pointerdown', down);
      layer.addEventListener('pointermove', move);
      layer.addEventListener('pointerup', upH);
      layer.addEventListener('pointercancel', cancelH);
    }
    return () => {
      layer.removeEventListener('pointerdown', down);
      layer.removeEventListener('pointermove', move);
      layer.removeEventListener('pointerup', upH);
      layer.removeEventListener('pointercancel', cancelH);
      ro?.disconnect();
      sl.destroy();
      slRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!lay]);
  function autoTear() {
    const t = E.current.tear;
    if (t.done || E.current.stage !== 'sealed') return;
    startTearUi();
    t.target = PW;
    kickTear();
  }

  // ---------- Out of the pack ----------
  const [didRise, setDidRise] = useState(false);
  useEffect(() => {
    const e = E.current;
    // (wait for the layout that knows how many cards there are)
    if (!n || e.stage !== 'sealed' || didRise || !lay || lay.tray.length !== n) return;
    // reduced motion, and the pack was finished from outside: the cards are simply there
    if (P.current.ended && reducedMotion()) {
      setDidRise(true);
      jumpToEnd();
      return;
    }
    // the pack was rolled from outside (Skip) before it was torn: the strip tears itself (rolled at the first touch,
    // the hand is still tearing: it finishes the tear)
    if (!e.tear.done) {
      if (!armed.current) autoTear();
      return;
    }
    if (!torn) return;
    setDidRise(true);
    beginRise(lay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, torn, lay, didRise]);

  const beginRise = (L: Lay) => {
    const e = E.current;
    const stk = stkRef.current;
    if (!stk) return;
    setStage('rise');
    e.pos = items.map(() => 'stack');
    setLanded(items.map(() => false));
    // the stack starts inside the pack, its top edge just under the tear line (the wrapper's body hides it)
    const tearY = L.py + TY * L.sc;
    // (and no taller than the room between the header and the mouth, so a short phone shrinks the rising stack a little, not the card in play)
    const s0 = Math.min((PW * L.sc * 0.8) / L.CW, ((PH - TY - 52) * L.sc) / L.CH, Math.max(0.5, (tearY - 8 - L.hb - 6) / L.CH));
    // slashed open: the stack starts inside the pack's base (bottom at the wrapper's lower seal), clipped there while it rises
    const baseY = L.py + (PH - 12) * L.sc;
    const startDY = e.cutBase ? baseY - (L.CH * s0) / 2 - L.cy : tearY + 8 + (L.CH * s0) / 2 - L.cy;
    if (e.cutBase && cardsRef.current) cardsRef.current.style.clipPath = `inset(0 0 ${Math.max(0, L.H - (L.py + (PH - 8) * L.sc))}px 0)`;
    const riseDY = Math.max(tearY - 8 - (L.CH * s0) / 2 - 16 - L.cy, L.hb + 6 + (L.CH * s0) / 2 - L.cy);
    items.forEach((_, k) => {
      const el = card(k);
      if (!el) return;
      const o = OFFS[Math.min(k, 4)];
      el.style.transition = 'none';
      el.style.zIndex = String(50 - k);
      el.style.setProperty('--dim', '0');
      el.style.transform = tf(o[0] * 0.4, o[1] * 0.4, o[2] * 0.6, 1 - Math.min(k, 4) * 0.02);
    });
    stk.style.transform = `translate3d(0,${startDY}px,0) scale(${s0})`;
    void stk.offsetWidth;
    const fast = calm();
    const riseMs = fast ? 1 : 1150;
    const rise = track(
      stk.animate(
        [{ transform: `translate3d(0,${startDY}px,0) scale(${s0})` }, { transform: `translate3d(0,${riseDY}px,0) scale(${s0})` }],
        { duration: riseMs, delay: fast ? 0 : 160, easing: 'cubic-bezier(.3,.15,.2,1)', fill: 'forwards' },
      ),
    );
    const flashAt = fast ? 0 : 500;
    later(() => P.current.onFlash?.(2), flashAt);
    rise.onfinish = () => {
      stk.style.transform = `translate3d(0,${riseDY}px,0) scale(${s0})`;
      rise.cancel();
      // the cards are clear of the mouth: now safe to put them in front, and the empty pack drops away
      cardsRef.current?.setAttribute('data-front', '');
      if (cardsRef.current) cardsRef.current.style.clipPath = '';
      const pw = pwRef.current;
      pw?.classList.add('is-gone');
      const body = rigRef.current?.querySelector<HTMLElement>('.pr-cutp[data-half="bot"]') ?? rigRef.current?.querySelector<HTMLElement>('.is-body');
      const done = () => {
        if (rigBox.current) rigBox.current.style.display = 'none';
      };
      if (body && !fast) {
        const a = body.animate(
          [
            { transform: 'translate(0,0)', opacity: 1 },
            { transform: 'translate(0,520px) rotate(8deg)', opacity: 0 },
          ],
          { duration: 650, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'forwards' },
        );
        a.onfinish = done;
      } else done();
      // the stack settles into its place and the cards fan to their poses
      items.forEach((it, k) => {
        const el = card(k);
        if (!el) return;
        el.style.transition = '';
        el.style.transform = stackPose(k);
        const d = k - e.top;
        el.style.setProperty('--dim', String(DIMS[Math.min(Math.max(d, 0), 4)]));
        if (it.walkout && it.show !== false) {
          if (d <= 2) el.dataset.tease = d === 2 ? '1' : '2';
        }
      });
      const hand = track(
        stk.animate(
          [{ transform: `translate3d(0,${riseDY}px,0) scale(${s0})` }, { transform: 'translate3d(0,0,0) scale(1)' }],
          { duration: fast ? 1 : 620, delay: fast ? 0 : 140, easing: 'cubic-bezier(.25,.9,.3,1)', fill: 'forwards' },
        ),
      );
      hand.onfinish = () => {
        stk.style.transform = '';
        hand.cancel();
        setStage('play');
        poseAll();
        P.current.onReady();
        if (P.current.ended || e.endReq) {
          endNow();
          return;
        }
        playHint();
      };
    };
  };

  const playHint = () => {
    const e = E.current;
    if (e.stage !== 'play') return;
    const k = e.top;
    if (k >= n) {
      setHint('');
      return;
    }
    if (items[k]?.walkout && revealMode === 'off' && items[k]?.show !== false) {
      // Reveal off: no blank card to work at, the walkout starts by itself
      setHint('');
      later(() => {
        const e2 = E.current;
        if (e2.stage === 'play' && e2.top === k && e2.walkK === -1 && !e2.drag && !e2.endReq && !P.current.walking && !P.current.revealed[k]) completeHold(k);
      }, calm() ? 150 : 650);
    } else if (items[k]?.walkout) setHint(revealMode === 'slash' ? 'Slash the card to reveal' : revealMode === 'scratch' ? 'Scratch the card to reveal' : 'Press and hold to reveal', true);
    else setHint(`Flick the card away${n - k > 1 ? ` · ${n - k - 1} to go` : ''}`);
  };

  // ---------- Fx ----------
  const flash = (ms = 650) => {
    const f = flashRef.current;
    if (!f || calm()) return;
    f.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.2 }, { opacity: 0 }], { duration: ms });
  };
  const burst = (x: number, y: number) => {
    const root = rootRef.current;
    if (!root || calm()) return;
    const cols = ['#ffd23d', '#fff3b0', '#ff6ec7', '#59d1ff', '#59ffa0', '#ffffff'];
    const ring = document.createElement('i');
    ring.className = 'pr-fx';
    ring.style.cssText = `left:${x - 60}px;top:${y - 60}px;width:120px;height:120px;border-radius:50%;border:3px solid hsl(45 100% 62%)`;
    root.appendChild(ring);
    ring.animate([{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(3.4)', opacity: 0 }], { duration: 750, easing: 'cubic-bezier(.1,.7,.3,1)' }).onfinish = () => ring.remove();
    for (let i = 0; i < 18; i++) {
      const d = document.createElement('i');
      d.className = 'pr-fx';
      d.style.cssText = `left:${x}px;top:${y}px;width:7px;height:12px;border-radius:2px;background:${cols[i % cols.length]}`;
      root.appendChild(d);
      const a = Math.random() * 6.283;
      const v = 90 + Math.random() * 170;
      d.animate(
        [
          { transform: 'translate(-50%,-50%) rotate(0) scale(1)', opacity: 1 },
          { transform: `translate(calc(-50% + ${Math.cos(a) * v}px),calc(-50% + ${Math.sin(a) * v + 40}px)) rotate(${Math.random() * 600 - 300}deg) scale(.3)`, opacity: 0 },
        ],
        { duration: 700 + Math.random() * 400, easing: 'cubic-bezier(.1,.7,.3,1)' },
      ).onfinish = () => d.remove();
    }
  };

  // ---------- Pull confetti (milestone reward): pixel footballs and streamers in the player's club colours ----------
  const confettiFor = (k: number) => {
    const root = rootRef.current;
    const it = items[k];
    if (!rw.confetti || !root || !it || calm() || (it.tier !== 'epic' && it.tier !== 'legendary')) return;
    if (E.current.confetti[k]) return;
    E.current.confetti[k] = true;
    const tc = getTeamColors(it.info.player.team);
    const cols = tc ? [liftForDarkBg(tc.primary), liftForDarkBg(tc.secondary), '#ffffff'] : ['#ffd23d', '#fff3b0', '#ffffff'];
    const layer = document.createElement('div');
    layer.className = 'pr-conf';
    layer.setAttribute('aria-hidden', 'true');
    const W = root.clientWidth;
    const H = root.clientHeight;
    for (let i = 0; i < 30; i++) {
      const p = document.createElement('i');
      const ball = i % 3 === 0;
      p.className = ball ? 'pr-cf pr-cf--ball' : 'pr-cf';
      if (!ball) p.style.background = cols[i % cols.length];
      p.style.cssText += `;left:${(Math.random() * 0.96 + 0.02) * W}px;--fy:${H * (0.55 + Math.random() * 0.4)}px;--dx:${(Math.random() - 0.5) * 90}px;--r:${(Math.random() - 0.5) * 900}deg;animation-duration:${1.9 + Math.random() * 0.6}s;animation-delay:${Math.random() * 0.35}s`;
      layer.appendChild(p);
    }
    root.appendChild(layer);
    later(() => layer.remove(), 3100);
  };
  // a normal Epic / Legendary card gets it as it comes up on top of the stack (a walkout's is in landWalk)
  useEffect(() => {
    if (stage === 'play' && top < n && !items[top]?.walkout) confettiFor(top);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, top]);

  // ---------- Flick, settle ----------
  const landedAll = () => {
    const e = E.current;
    return e.pos.length === n && e.pos.every((p) => p === 'tray' || p === 'grid');
  };
  const markLanded = (k: number) => {
    const e = E.current;
    e.pos[k] = e.stage === 'end' ? 'grid' : 'tray';
    const el = card(k);
    if (el) {
      el.dataset.pos = e.pos[k];
      el.style.zIndex = '20';
    }
    setLanded((l) => l.map((v, j) => v || j === k));
  };
  /** Flies card k from where it is into its tray slot (shrinking and levelling out) */
  const settle = (k: number, from: { x: number; y: number; r: number; s: number }, ms = 620, frames?: Keyframe[]) => {
    const e = E.current;
    const L = e.lay;
    const el = card(k);
    if (!L || !el) return;
    const target = slotPose(L, k);
    let a: Animation | null = null;
    // Lands with transitions off: Safari started the card's .45s transform transition from the stale inline pose (where the
    // finger let go), so the card jumped back up and slid down again (owner: "swiping away cards causes them to go down then
    // snap up and go down again"). The inline pose is also set to the slot before the flight, so the base never jumps.
    const land = () => {
      el.style.transition = 'none';
      el.style.transform = e.stage === 'end' && L ? gridPose(L, k) : target;
      el.removeAttribute('data-fly');
      a?.cancel();
      void el.offsetWidth;
      el.style.transition = '';
      e.flying = Math.max(0, e.flying - 1);
      markLanded(k);
      if (landedAll() || (e.endReq && e.flying === 0)) later(toEnd, calm() ? 0 : 380);
    };
    if (calm()) {
      land();
      return;
    }
    el.style.transform = target;
    a = track(
      frames
        ? el.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' })
        : el.animate([{ transform: tf(from.x, from.y, from.r, from.s) }, { transform: target }], { duration: ms, easing: 'cubic-bezier(.3,.75,.25,1)', fill: 'forwards' }),
    );
    a.onfinish = land;
  };
  const flick = (k: number, x: number, y: number, vx0: number, vy0: number, sp0: number) => {
    const e = E.current;
    const el = card(k);
    if (!el || e.pos[k] !== 'stack') return;
    e.pos[k] = 'fly';
    e.flying += 1;
    el.dataset.pos = 'fly';
    el.removeAttribute('data-drag');
    el.setAttribute('data-fly', '');
    el.style.zIndex = '90';
    e.top = k + 1;
    setTop(k + 1);
    el.removeAttribute('data-tease');
    tick();
    poseAll();
    playHint();
    P.current.onReveal(k);
    let vx = vx0;
    let vy = vy0;
    if (sp0 < 1) {
      const d = Math.hypot(x, y) || 1;
      vx = (x / d) * 1.1;
      vy = (y / d) * 1.1;
    }
    const rot = x * 0.07;
    if (calm()) {
      settle(k, { x, y, r: rot, s: 1 });
      return;
    }
    // One flight from the finger to the tray (owner: "check the animations for the phone swipe away ... make it smoother"). It
    // was 300 ms of per-frame physics on the main thread (stuttering while the next card mounts) handed to a second animation
    // with its own speed and the spin undone, a visible kink. Now one compositor animation along a curve that leaves at the
    // finger's speed and direction, curves round into the slot and lands at rest: position on a cubic Bezier whose first leg
    // is the throw, time eased so the start speed is the finger's and the end speed is zero; the spin carries on, then
    // levels out; the card shrinks to its slot size as it goes.
    const L = e.lay;
    if (!L) return void settle(k, { x, y, r: rot, s: 1 });
    const slot = L.tray[k];
    const tx = slot.x - L.W / 2;
    const ty = slot.y - L.cy;
    const ts = L.tw / L.CW;
    const D = Math.round(clamp(620 + Math.hypot(tx - x, ty - y) * 0.3, 680, 860));
    // the throw's leg: velocity x a third of the flight (the Bezier's start speed), kept within reach of the screen
    let lx = (vx * D) / 3;
    let ly = (vy * D) / 3;
    const ll = Math.hypot(lx, ly);
    if (ll > 240) {
      lx *= 240 / ll;
      ly *= 240 / ll;
    }
    // The throw's leg carries on past the finger, but never far past the slot or far away from it: a swipe down let go below
    // the tray went on down, came back up past the slot and dropped into it (owner: "go down then snap up and go down
    // again"). The last leg now comes into the slot from the throw's side instead of always from above.
    const leg = (v: number, from: number, to: number) => {
      const gap = Math.abs(to - from);
      if (!v) return 1;
      if (Math.sign(v) !== Math.sign(to - from) || gap < 1) return Math.abs(v) > 36 ? 36 / Math.abs(v) : 1;
      return Math.abs(v) > gap * 0.6 ? (gap * 0.6) / Math.abs(v) : 1;
    };
    const k1 = Math.min(leg(lx, x, tx), leg(ly, y, ty));
    lx *= k1;
    ly *= k1;
    const P1 = { x: x + lx, y: y + ly };
    const al = Math.hypot(P1.x - tx, P1.y - ty) || 1;
    const reach = Math.min(70, al * 0.5);
    const P2 = { x: tx + ((P1.x - tx) / al) * reach, y: ty + ((P1.y - ty) / al) * reach };
    const spin = clamp(vx * 0.07, -0.32, 0.32) * (D / 3) || 6;
    const frames: Keyframe[] = [];
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      // time to path: u'(0) = 1 (the finger's speed), u'(1) = 0 (at rest in the slot)
      const u = t + t * t - t * t * t;
      const m = 1 - u;
      const px = m * m * m * x + 3 * m * m * u * P1.x + 3 * m * u * u * P2.x + u * u * u * tx;
      const py = m * m * m * y + 3 * m * m * u * P1.y + 3 * m * u * u * P2.y + u * u * u * ty;
      // spin: Hermite from the drag's tilt, leaving at the throw's spin rate, level and still at the end
      const h00 = 2 * t * t * t - 3 * t * t + 1;
      const h10 = t * t * t - 2 * t * t + t;
      const r = h00 * rot + h10 * spin * 3;
      const sc = 1 + (ts - 1) * t * t * (3 - 2 * t);
      frames.push({ transform: tf(px, py, r, sc), offset: t });
    }
    settle(k, { x, y, r: rot, s: 1 }, D, frames);
  };

  // ---------- The hold ----------
  const stopHold = (complete: boolean) => {
    const e = E.current;
    const h = e.hold;
    if (!h) return;
    cancelAnimationFrame(h.raf);
    e.hold = null;
    const el = card(h.k);
    const bar = barRef.current;
    if (bar) {
      bar.style.opacity = '0';
      const fill = bar.firstElementChild as HTMLElement | null;
      if (!complete && fill) fill.style.transform = 'scaleX(0)';
    }
    if (el) {
      el.removeAttribute('data-drag');
      el.removeAttribute('data-hold');
      el.style.removeProperty('--gl');
      el.style.transition = 'transform .38s cubic-bezier(.2,1.5,.4,1)';
      el.style.transform = complete ? tf(0, -10, 0, 1.06) : stackPose(h.k);
      window.setTimeout(() => {
        if (el.style.transition.includes('1.5')) el.style.transition = '';
      }, 420);
    }
  };
  const startHold = (k: number) => {
    const e = E.current;
    const el = card(k);
    const bar = barRef.current;
    if (!el || !bar || e.hold) return;
    const fill = bar.firstElementChild as HTMLElement;
    el.setAttribute('data-drag', '');
    el.setAttribute('data-hold', '');
    bar.style.opacity = '1';
    const h = { k, t0: now(), raf: 0, ticks: 0 };
    e.hold = h;
    const loop = () => {
      if (E.current.hold !== h) return;
      const p = clamp((now() - h.t0) / HOLD_MS, 0, 1);
      fill.style.transform = `scaleX(${p})`;
      const amp = calm() ? 0 : p * p * 7;
      el.style.transform = tf((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp, 0, 1 + p * 0.07);
      el.style.setProperty('--gl', String(0.25 + p * 0.75));
      const stepN = Math.floor(p * 3);
      if (stepN > h.ticks && p < 1) {
        h.ticks = stepN;
        tick();
      }
      if (p >= 1) {
        stopHold(true);
        completeHold(k);
        return;
      }
      h.raf = requestAnimationFrame(loop);
    };
    h.raf = requestAnimationFrame(loop);
  };
  const completeHold = (k: number) => {
    const e = E.current;
    e.walkK = k;
    thud();
    flash(700);
    P.current.onFlash?.(8);
    setHint('');
    P.current.onReveal(k);
    // the walkout never started (nothing took the reveal): the card comes back, the hold can be made again
    later(() => {
      if (E.current.walkK === k && !P.current.revealed[k] && !P.current.walking) {
        E.current.walkK = -1;
        resetReveal(k);
        const el = card(k);
        if (el) {
          el.style.transition = '';
          el.style.transform = stackPose(k);
        }
        playHint();
      }
    }, 1500);
  };
  // ---------- Reveal styles for the walkout's face-down card: slash it open, or scratch it away (hold is above) ----------
  const blankOf = (k: number) => card(k)?.querySelector<HTMLElement>(':scope > .pr-blank') ?? null;
  const resetReveal = (k: number) => {
    const el = card(k);
    const sc = scratches.current[k];
    if (sc) cancelAnimationFrame(sc.raf);
    delete scratches.current[k];
    delete cardGash.current[k];
    const shape = blankOf(k)?.querySelector<HTMLElement>('.pk-back__shape');
    if (shape) shape.style.clipPath = '';
    const b = blankOf(k);
    if (b) {
      b.style.opacity = '';
      b.style.transition = '';
    }
    el?.removeAttribute('data-split');
    el?.removeAttribute('data-scratch');
    el?.querySelectorAll('.pr-split').forEach((n) => n.remove());
  };
  const startReveal = (k: number, ev: PointerEvent, mode: 'slash' | 'scratch') => {
    const el = card(k);
    const cv = slashCv.current;
    const sl = slRef.current;
    if (!el || !cv || !sl) return;
    const r = el.getBoundingClientRect();
    const g = (cardGash.current[k] ??= newGash(r.width, r.height));
    revRef.current = { k, mode, r, g, prev: null, done: false };
    const c = cv.getBoundingClientRect();
    sl.resize();
    sl.target(mode === 'slash' ? g : null, r.left - c.left, r.top - c.top, 1);
    sl.down(ev.clientX - c.left, ev.clientY - c.top);
    if (mode === 'scratch' && !scratches.current[k]) {
      const cols = 16;
      const cwid = el.offsetWidth || 260;
      const chei = el.offsetHeight || 369;
      const size = cwid / cols;
      const rows = Math.ceil(chei / size);
      scratches.current[k] = { cols, rows, cw: size, chh: size, hit: new Uint8Array(cols * rows), n: 0, raf: 0 };
      el.setAttribute('data-scratch', '');
    }
    moveReveal(ev);
  };
  /** the card back's holes: one rect per run of scratched cells, clipped out of the back (path, evenodd): no images, no per-frame encoding */
  const applyScratch = (k: number) => {
    const sc = scratches.current[k];
    const el = card(k);
    const shape = blankOf(k)?.querySelector<HTMLElement>('.pk-back__shape');
    if (!sc || !el || !shape) return;
    sc.raf = 0;
    const W = sc.cols * sc.cw;
    const H = sc.rows * sc.chh;
    let d = `M0 0H${W.toFixed(1)}V${H.toFixed(1)}H0Z`;
    for (let y = 0; y < sc.rows; y++) {
      let x = 0;
      while (x < sc.cols) {
        if (!sc.hit[y * sc.cols + x]) {
          x++;
          continue;
        }
        let x2 = x;
        while (x2 < sc.cols && sc.hit[y * sc.cols + x2]) x2++;
        d += `M${(x * sc.cw).toFixed(1)} ${(y * sc.chh).toFixed(1)}h${((x2 - x) * sc.cw).toFixed(1)}v${sc.chh.toFixed(1)}h-${((x2 - x) * sc.cw).toFixed(1)}Z`;
        x = x2;
      }
    }
    shape.style.clipPath = `path(evenodd, "${d}")`;
    const v = revRef.current;
    if (v && !v.done && sc.n / (sc.cols * sc.rows) >= 0.55) finishReveal();
  };
  const finishReveal = () => {
    const v = revRef.current;
    if (!v || v.done) return;
    v.done = true;
    const cv = slashCv.current;
    const sl = slRef.current;
    const c = cv?.getBoundingClientRect();
    if (v.mode === 'scratch') {
      const b = blankOf(v.k);
      if (b) {
        b.style.transition = calm() ? 'none' : 'opacity .25s';
        b.style.opacity = '0';
      }
      if (sl && c) {
        sl.target(null, v.r.left - c.left, v.r.top - c.top, 1);
        for (let i = 0; i < 6; i++) sl.hit(v.r.width * (0.1 + 0.16 * i), v.r.height * (0.3 + 0.4 * Math.random()), 1, 5);
      }
    }
    completeHold(v.k);
  };
  const splitCard = (k: number, g: Gash, dir: number) => {
    const el = card(k);
    const v = revRef.current;
    const sl = slRef.current;
    const cv = slashCv.current;
    if (!el || !v) return;
    el.setAttribute('data-split', '');
    const { path, top, bot } = gashSplit(g);
    if (sl && cv) {
      const c = cv.getBoundingClientRect();
      sl.target(g, v.r.left - c.left, v.r.top - c.top, 1);
      sl.cut(path, dir, (age) => botDy(Math.max(0, age - 0.075)));
    }
    if (calm()) return;
    const blank = blankOf(k);
    if (!blank) return;
    const r = v.r;
    const cen = top.reduce((m, q) => ({ x: m.x + q.x / top.length, y: m.y + q.y / top.length }), { x: 0, y: 0 });
    const f = flightFrames(dir, cen, r.width / 220);
    const mk = (poly: GPt[], half: 'top' | 'bot') => {
      const w = document.createElement('div');
      w.className = 'pr-split';
      w.style.clipPath = `polygon(${poly.map((q) => `${((q.x / r.width) * 100).toFixed(2)}% ${((q.y / r.height) * 100).toFixed(2)}%`).join(',')})`;
      w.appendChild(blank.cloneNode(true));
      el.appendChild(w);
      if (half === 'top') w.style.transformOrigin = `${cen.x}px ${cen.y}px`;
      const a = w.animate(half === 'top' ? f.top : f.bot, { duration: 1100, delay: 75, easing: 'linear', fill: 'both' });
      a.onfinish = () => w.remove();
      if (half === 'bot') w.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: 1100, delay: 75, fill: 'both' });
    };
    mk(top, 'top');
    mk(bot, 'bot');
  };
  const moveReveal = (ev: PointerEvent) => {
    const v = revRef.current;
    const sl = slRef.current;
    const cv = slashCv.current;
    if (!v || v.done || !sl || !cv) return;
    const c = cv.getBoundingClientRect();
    sl.move(ev.clientX - c.left, ev.clientY - c.top);
    const cur = { x: ev.clientX - v.r.left, y: ev.clientY - v.r.top };
    const r = v.r;
    if (v.mode === 'slash') {
      if (v.prev) {
        const res = gashSlash(v.g, v.prev, cur, performance.now());
        if (res.t === 'hit') {
          sl.hit((res.p0.x + res.p1.x) / 2, (res.p0.y + res.p1.y) / 2, res.dir, 5);
          if (res.complete) {
            v.done = true;
            splitCard(v.k, v.g, res.dir);
            completeHold(v.k);
          }
        }
      }
      v.prev = cur;
    } else {
      const sc = scratches.current[v.k];
      const el = card(v.k);
      if (sc && el && cur.x >= -10 && cur.y >= -10 && cur.x <= r.width + 10 && cur.y <= r.height + 10) {
        const s = sc.cols * sc.cw / r.width;
        const prev = v.prev ?? cur;
        const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
        const steps = Math.max(1, Math.ceil(dist / 6));
        let fresh = 0;
        for (let i = 1; i <= steps; i++) {
          const x = (prev.x + ((cur.x - prev.x) * i) / steps) * s;
          const y = (prev.y + ((cur.y - prev.y) * i) / steps) * s;
          const R = 1.6;
          for (let cy = Math.floor((y - R * sc.chh) / sc.chh); cy <= Math.floor((y + R * sc.chh) / sc.chh); cy++) {
            for (let cx = Math.floor((x - R * sc.cw) / sc.cw); cx <= Math.floor((x + R * sc.cw) / sc.cw); cx++) {
              if (cx < 0 || cy < 0 || cx >= sc.cols || cy >= sc.rows || sc.hit[cy * sc.cols + cx]) continue;
              const dx = (cx + 0.5) * sc.cw - x;
              const dy = (cy + 0.5) * sc.chh - y;
              if (dx * dx + dy * dy > (R * sc.cw) * (R * sc.cw)) continue;
              sc.hit[cy * sc.cols + cx] = 1;
              sc.n++;
              fresh++;
            }
          }
        }
        if (fresh) {
          sl.hit(cur.x, cur.y, 1, 1);
          if (!sc.raf) sc.raf = requestAnimationFrame(() => applyScratch(v.k));
        }
      }
      v.prev = cur;
    }
  };
  const endReveal = () => {
    slRef.current?.up();
    revRef.current = null;
  };
  /** The walkout has played: the blank front gives way to the card, it holds for a beat, then settles into the tray */
  const landWalk = (k: number) => {
    const e = E.current;
    const el = card(k);
    const L = e.lay;
    if (!el || !L) return;
    el.removeAttribute('data-blank');
    el.removeAttribute('data-tease');
    const r = el.getBoundingClientRect();
    const root = rootRef.current?.getBoundingClientRect();
    if (root) burst(r.left + r.width / 2 - root.left, r.top + r.height * 0.4 - root.top);
    flash(600);
    confettiFor(k);
    if (!calm()) {
      el.animate([{ scale: '1' }, { scale: '1.07', offset: 0.4 }, { scale: '1' }], { duration: 650, easing: 'ease-in-out' });
    }
    later(
      () => {
        if (e.stage !== 'play' || e.endReq) return;
        el.setAttribute('data-fly', '');
        const cs = { x: 0, y: -10, r: 0, s: 1.06 };
        el.style.transition = 'none';
        el.style.transform = tf(cs.x, cs.y, cs.r, cs.s);
        e.walkK = -1;
        el.dataset.pos = 'fly';
        e.pos[k] = 'fly';
        e.flying += 1;
        e.top = k + 1;
        setTop(k + 1);
        el.style.zIndex = '90';
        poseAll();
        playHint();
        settle(k, cs);
      },
      calm() ? 200 : 1000,
    );
  };
  useEffect(() => {
    const e = E.current;
    const k = e.walkK;
    if (k >= 0 && revealed[k] && !walking) {
      e.walkK = -2;
      landWalk(k);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, walking]);

  // ---------- The end: the tray opens into the whole pull ----------
  function toEnd() {
    const e = E.current;
    const L = e.lay;
    if (!L || e.stage !== 'play') return;
    if (e.flying > 0 || e.drag || e.hold || e.walkK !== -1) return;
    if (!e.pos.every((p) => p === 'tray' || p === 'grid')) return;
    setStage('end');
    setHint('Tap a card for its back', true);
    items.forEach((_, k) => {
      const el = card(k);
      if (!el) return;
      e.pos[k] = 'grid';
      el.dataset.pos = 'grid';
      el.style.transitionDuration = calm() ? '0.01s' : '0.6s';
      el.style.transitionDelay = calm() ? '0s' : `${k * 45}ms`;
      el.style.transform = gridPose(L, k);
    });
    later(() => {
      items.forEach((_, k) => {
        const el = card(k);
        if (el) {
          el.style.transitionDuration = '';
          el.style.transitionDelay = '';
        }
      });
    }, 1200);
    if (!e.endSent) {
      e.endSent = true;
      P.current.onEnd();
    }
  }
  /** Finished from outside (Skip): whatever is in the stack goes to the end layout, what is in flight lands first */
  function endNow() {
    const e = E.current;
    if (e.stage === 'end') return;
    if (e.stage !== 'play') {
      e.endReq = true;
      return;
    }
    e.endReq = true;
    stopHold(false);
    const d = e.drag;
    if (d) {
      cancelAnimationFrame(d.raf);
      e.drag = null;
      card(d.k)?.removeAttribute('data-drag');
    }
    e.walkK = -1;
    items.forEach((_, k) => {
      const el = card(k);
      el?.removeAttribute('data-blank');
      el?.removeAttribute('data-tease');
      if (e.pos[k] === 'stack') {
        e.pos[k] = 'tray';
        if (el) el.dataset.pos = 'tray';
      }
    });
    e.top = n;
    setTop(n);
    setLanded(items.map(() => true));
    if (e.flying === 0) toEnd();
  }
  function jumpToEnd() {
    const e = E.current;
    const L = e.lay;
    if (!L) return;
    e.pos = items.map(() => 'grid');
    setLanded(items.map(() => true));
    setStage('end');
    e.top = n;
    setTop(n);
    if (rigBox.current) rigBox.current.style.display = 'none';
    cardsRef.current?.setAttribute('data-front', '');
    items.forEach((_, k) => {
      const el = card(k);
      if (!el) return;
      el.removeAttribute('data-blank');
      el.dataset.pos = 'grid';
      el.style.zIndex = '20';
      el.style.transition = 'none';
      el.style.transform = gridPose(L, k);
    });
    setHint('Tap a card for its back', true);
    if (!e.endSent) {
      e.endSent = true;
      P.current.onEnd();
    }
  }
  useEffect(() => {
    if (!ended) return;
    const e = E.current;
    if (e.stage === 'play') endNow();
    else if (e.stage === 'end') return;
    else e.endReq = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);
  useEffect(() => {
    const e = E.current;
    return () => {
      e.timers.forEach((id) => window.clearTimeout(id));
      e.anims.forEach((a) => {
        try {
          a.cancel();
        } catch {
          /* gone */
        }
      });
      cancelAnimationFrame(e.tear.raf);
      if (e.hold) cancelAnimationFrame(e.hold.raf);
    };
  }, []);

  // ---------- Pointer: flick the top card, hold the walkout card ----------
  // (the listeners below are added once: they call the engine through this ref so they always see the latest render)
  const F = useRef({ flick, startHold, stopHold, stackPose, startReveal, moveReveal, endReveal });
  F.current = { flick, startHold, stopHold, stackPose, startReveal, moveReveal, endReveal };
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const apply = () => {
      const d = E.current.drag;
      if (!d) return;
      d.raf = 0;
      const el = card(d.k);
      if (el) el.style.transform = tf(d.dx, d.dy, d.dx * 0.07, 1);
    };
    const down = (ev: PointerEvent) => {
      const e = E.current;
      if (e.stage !== 'play' || e.insp || e.drag) return;
      if ((ev.target as HTMLElement).closest?.('button, .pr-hit, .pr-insp')) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const k = e.top;
      const it = P.current.items[k];
      if (!it || e.pos[k] !== 'stack' || e.walkK !== -1) return;
      e.drag = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, dx: 0, dy: 0, k, moved: false, t0: now(), pts: [{ t: now(), x: 0, y: 0 }], hold: !!it.walkout, raf: 0 };
      try {
        root.setPointerCapture(ev.pointerId);
      } catch {
        /* gone */
      }
      const el = card(k);
      if (it.walkout) {
        if (revealMode === 'slash' || revealMode === 'scratch') F.current.startReveal(k, ev, revealMode);
        else F.current.startHold(k);
      }
      else if (el) el.setAttribute('data-drag', '');
    };
    const move = (ev: PointerEvent) => {
      const d = E.current.drag;
      if (d && ev.pointerId === d.id && d.hold) {
        if (revRef.current) F.current.moveReveal(ev);
        return;
      }
      if (!d || ev.pointerId !== d.id) return;
      d.dx = ev.clientX - d.x0;
      d.dy = ev.clientY - d.y0;
      d.pts.push({ t: now(), x: d.dx, y: d.dy });
      if (d.pts.length > 12) d.pts.shift();
      if (!d.moved && Math.hypot(d.dx, d.dy) >= TAP_PX) d.moved = true;
      if (d.moved && !d.raf) d.raf = requestAnimationFrame(apply);
    };
    const up = (ev: PointerEvent, cancelled: boolean) => {
      const e = E.current;
      const d = e.drag;
      if (!d || ev.pointerId !== d.id) return;
      cancelAnimationFrame(d.raf);
      e.drag = null;
      try {
        root.releasePointerCapture(ev.pointerId);
      } catch {
        /* gone */
      }
      if (d.hold) {
        // let go early: the card eases back (a finished hold already ended itself)
        if (e.hold) F.current.stopHold(false);
        else if (revRef.current) F.current.endReveal();
        return;
      }
      const el = card(d.k);
      el?.removeAttribute('data-drag');
      if (!el || e.pos[d.k] !== 'stack') return;
      let vx = 0;
      let vy = 0;
      const t1 = d.pts[d.pts.length - 1];
      let a = d.pts[0];
      for (const s of d.pts) {
        if (t1.t - s.t <= 90) {
          a = s;
          break;
        }
      }
      const dt = Math.max(1, t1.t - a.t);
      vx = (t1.x - a.x) / dt;
      vy = (t1.y - a.y) / dt;
      const sp = Math.hypot(vx, vy);
      const dist = Math.hypot(d.dx, d.dy);
      if (!cancelled && !d.moved) {
        // a tap sends the card off to the side
        F.current.flick(d.k, 0, 0, 1.1, -0.15, 1.2);
      } else if (!cancelled && (sp > 0.45 || dist > 120)) F.current.flick(d.k, d.dx, d.dy, vx, vy, sp);
      else {
        el.style.transition = 'transform .5s cubic-bezier(.2,1.5,.4,1)';
        el.style.transform = F.current.stackPose(d.k);
        window.setTimeout(() => {
          if (el.style.transition.includes('1.5')) el.style.transition = '';
        }, 540);
      }
    };
    const upH = (ev: PointerEvent) => up(ev, false);
    const cancelH = (ev: PointerEvent) => up(ev, true);
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', upH);
    root.addEventListener('pointercancel', cancelH);
    root.addEventListener('lostpointercapture', cancelH);
    return () => {
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', upH);
      root.removeEventListener('pointercancel', cancelH);
      root.removeEventListener('lostpointercapture', cancelH);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the keyboard: tear, flick, or finish the hold
  useEffect(() => {
    if (!controlRef) return;
    controlRef.current = {
      advance: () => {
        const e = E.current;
        if (e.stage === 'sealed') autoTear();
        else if (e.stage === 'play' && !e.drag && e.walkK === -1) {
          const k = e.top;
          if (k >= n || e.pos[k] !== 'stack') return;
          if (items[k].walkout) {
            thud();
            completeHold(k);
          } else flick(k, 0, 0, 1.1, -0.15, 1.2);
        }
      },
    };
    return () => {
      controlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  // ---------- The inspector ----------
  const ks = landed.map((v, k) => (v ? k : -1)).filter((k) => k >= 0);
  const openInsp = useCallback(
    (k: number) => {
      const e = E.current;
      if (e.insp || !landed[k]) return;
      e.insp = true;
      setInsp({ k, from: 'tile' });
    },
    [landed],
  );
  useEffect(() => {
    // the card in the inspector leaves its tile for now
    cardEls.current.forEach((el, k) => {
      if (el) el.style.opacity = insp && insp.k === k ? '0' : '';
    });
  }, [insp]);
  const closeInsp = useCallback(() => {
    E.current.insp = false;
    setInsp(null);
  }, []);
  const stepInsp = useCallback(
    (d: -1 | 1) => {
      setInsp((cur) => {
        if (!cur) return cur;
        const i = ks.indexOf(cur.k);
        const nk = ks[i + d];
        return nk == null ? cur : { k: nk, from: d > 0 ? 'right' : 'left' };
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [landed],
  );

  // ---------- Render ----------
  const cardVars = lay ? ({ '--cw': `${lay.CW}px`, '--ch': `${lay.CH}px`, '--hint-h': `${lay.hintH}px` } as CSSProperties) : undefined;
  const inGrid = stage === 'end';
  const pts = inGrid ? lay?.grid : lay?.tray;
  const tileW = lay ? (inGrid ? lay.gw : lay.tw) : 0;
  return (
    <div ref={rootRef} className={cn('pr', `pr--${stage}`, slashOn && 'pr--slashtear')} style={cardVars} data-no-swipe="" data-stage={stage} data-blade={rw.tear} data-reveal={revealMode} aria-label="Pack opening">

      {lay && n > 0 && (
        <div ref={cardsRef} className="pr-cards">
          <div ref={stkRef} className="pr-stk" style={{ top: lay.cy }}>
            {items.map((item, k) => (
              <div
                key={`${item.key}-${k}`}
                ref={(el) => {
                  cardEls.current[k] = el;
                }}
                className="pr-card"
                data-k={k}
                data-pos="stack"
                data-walk={item.walkout ? '' : undefined}
                data-blank={item.walkout ? '' : undefined}
              >
                <span className="pr-glow" aria-hidden="true" />
                <span className="pr-sh" aria-hidden="true" />
                <CardFace item={item} total={total} live={k === top && stage === 'play'} walkout={!!item.walkout} mark="RV" />
                <span className="pr-dim" aria-hidden="true" />
                <div className="pr-ex">{!landed[k] && k <= top && stage !== 'rise' && extras?.(k)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {lay && (
        <div ref={rigBox} className="pr-rigbox" style={{ transform: `translate(${lay.px}px, ${lay.py}px) scale(${lay.sc})` }}>
          <div ref={rigRef} className="pr-rig">
            <div ref={pwRef} className="pr-pw">
              <Wrapper type={type} sub={sub} skin={rw.wrapper} />
              <div ref={perfRef} className="pr-perf" aria-hidden="true" />
              <div ref={chevRef} className="pr-chev" aria-hidden="true">
                <i>&rsaquo;&rsaquo;&rsaquo;</i>
              </div>
              <div ref={tipRef} className="pr-tip" aria-hidden="true" />
              <div ref={zoneRef} className="pr-zone" role="button" tabIndex={0} aria-label="Tear open the pack: drag along the top seal, or press Enter" />
            </div>
          </div>
        </div>
      )}

      {lay && n > 0 && pts && (
        <div className="pr-hits">
          {pts.map((p, k) => (
            <button
              key={k}
              type="button"
              className="pr-hit"
              data-in={landed[k] ? '' : undefined}
              disabled={!landed[k]}
              aria-label={`Card ${k + 1} of ${n}: show its back`}
              style={{ width: tileW, height: tileW * 1.42, transform: `translate(${p.x - tileW / 2}px, ${p.y - (tileW * 1.42) / 2}px)` }}
              ref={(el) => registerEl?.(k, el)}
              onClick={() => openInsp(k)}
            />
          ))}
        </div>
      )}

      {lay && <div ref={barRef} className="pr-bar" style={{ top: lay.barTop }} aria-hidden="true"><i /></div>}
      <span ref={flashRef} className="pr-flash" aria-hidden="true" />
      {lay && (slashOn || revealMode === 'slash' || revealMode === 'scratch') && (
        <div ref={slashRef} className="pr-slash" aria-hidden="true">
          <canvas ref={slashCv} />
        </div>
      )}

      <div className="pr-ui">
        {stage === 'end' && summary}
        <div className="pr-hint" data-hot={hint.hot ? '' : undefined} aria-live="polite">
          {hint.t}
        </div>
      </div>

      {insp && lay && (
        <Inspector
          key={`${insp.k}-${insp.from}`}
          item={items[insp.k]}
          k={insp.k}
          from={insp.from}
          total={total}
          W={lay.W}
          H={lay.H + 142}
          hasPrev={ks.indexOf(insp.k) > 0}
          hasNext={ks.indexOf(insp.k) < ks.length - 1}
          getRect={() => card(insp.k)?.getBoundingClientRect() ?? null}
          onStep={stepInsp}
          onClose={closeInsp}
        />
      )}
    </div>
  );
};

interface InspProps {
  item: DeckItem;
  k: number;
  from: 'tile' | 'left' | 'right';
  total: number;
  W: number;
  H: number;
  hasPrev: boolean;
  hasNext: boolean;
  getRect: () => DOMRect | null;
  onStep: (d: -1 | 1) => void;
  onClose: () => void;
}
/** One landed card, big: tap turns it over to its info back (and back), swipe sideways for the next card, down (or the cross) closes */
const Inspector = ({ item, from, total, W, H, hasPrev, hasNext, getRect, onStep, onClose }: InspProps) => {
  const [back, setBack] = useState(false);
  const [ready, setReady] = useState(false);
  const ovRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const gone = useRef(false);
  const iw = Math.floor(Math.min(W * 0.9, (H - 170) / 1.42));
  const ih = iw * 1.42;
  const cy = H / 2 - 6;
  const pt = useRef<{ x: number; y: number; id: number } | null>(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const ov = ovRef.current;
    if (!card || !ov || from !== 'tile' || calm()) return;
    const r = getRect();
    const o = ov.getBoundingClientRect();
    const c = card.getBoundingClientRect();
    if (!r || !c.width) return;
    const dx = r.left + r.width / 2 - (c.left + c.width / 2);
    const dy = r.top + r.height / 2 - (c.top + c.height / 2);
    void o;
    card.animate([{ transform: `translate3d(${dx}px,${dy}px,0) scale(${r.width / c.width})` }, { transform: 'translate3d(0,0,0) scale(1)' }], { duration: 400, easing: 'cubic-bezier(.2,.9,.25,1)' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // the info back is built after the card has come up, so the first turn is smooth
    const id = window.setTimeout(() => setReady(true), 420);
    return () => window.clearTimeout(id);
  }, []);
  const close = () => {
    if (gone.current) return;
    gone.current = true;
    const card = cardRef.current;
    const r = getRect();
    const c = card?.getBoundingClientRect();
    ovRef.current?.setAttribute('data-out', '');
    if (card && r && c && c.width && !calm()) {
      const dx = r.left + r.width / 2 - (c.left + c.width / 2);
      const dy = r.top + r.height / 2 - (c.top + c.height / 2);
      const a = card.animate([{ transform: 'translate3d(0,0,0) scale(1)' }, { transform: `translate3d(${dx}px,${dy}px,0) scale(${r.width / c.width})` }], { duration: 260, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
      a.onfinish = onClose;
    } else window.setTimeout(onClose, 20);
  };
  const down = (ev: React.PointerEvent) => {
    if ((ev.target as HTMLElement).closest('button')) return;
    pt.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  };
  const up = (ev: React.PointerEvent) => {
    const p = pt.current;
    pt.current = null;
    if (!p || (ev.target as HTMLElement).closest('button')) return;
    const dx = ev.clientX - p.x;
    const dy = ev.clientY - p.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0 && hasNext) onStep(1);
      else if (dx > 0 && hasPrev) onStep(-1);
      return;
    }
    if (dy > 90) return close();
    if (Math.hypot(dx, dy) < 10) {
      const c = cardRef.current?.getBoundingClientRect();
      const inside = !!c && ev.clientX >= c.left && ev.clientX <= c.right && ev.clientY >= c.top && ev.clientY <= c.bottom;
      if (inside) {
        setReady(true);
        setBack((b) => !b);
        tick();
      } else close();
    }
  };
  return (
    <div ref={ovRef} className="pr-insp" onPointerDown={down} onPointerUp={up} role="dialog" aria-label="Card">
      <div
        ref={cardRef}
        className="pr-insp__card"
        data-from={from === 'tile' ? undefined : from}
        style={{ left: (W - iw) / 2, top: cy - ih / 2, width: iw, height: ih, ['--hd-s' as string]: iw / 300 } as CSSProperties}
      >
        <Flipper item={item} total={total} flipped={back} live={!back} chromeOn={false} backInfo={ready || back} />
      </div>
      <button type="button" className="pr-insp__x" style={{ top: cy + ih / 2 + 40 }} onClick={close} aria-label="Close">
        <X className="h-5 w-5" aria-hidden="true" />
      </button>
      <p className="pr-insp__hint" style={{ top: cy + ih / 2 + 16 }}>
        {back ? 'Tap for the front' : 'Tap for the back'}
        {hasPrev || hasNext ? ' · swipe for the next' : ''}
      </p>
    </div>
  );
};

export default PackRip;
