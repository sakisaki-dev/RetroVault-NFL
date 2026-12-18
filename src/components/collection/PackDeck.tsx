import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { tierLabel, tierRank, type Finish, type PrizmCopy, type Tier, type Variant } from '@/utils/collection';
import CollectibleCard from './CollectibleCard';
import CardBack from './CardBack';
import CardBackArt from './CardBackArt';
import type { CardInfo } from './useCardPool';
import './packDeck.css';

/*
 * The phone's pack reveal: a draw deck (owner, 2026-12-17: "drawn hand fan is nice, i like the background for the pack
 * draw in general so make sure it works and the swipe is intuitive and doesn't get stuck", then "wait i mean pack open
 * not collections page in general"). PackOpening.tsx renders this in place of the tunnel floor's row of cards on a
 * phone: the pack's cards lie face down on the tunnel floor (best last). Tap, or swipe up, turns the top one over (the
 * chrome back is the real CardBackArt, the front the real CollectibleCard); swipe it sideways and it joins the hand
 * fanned at the bottom; tap a revealed card (or Flip) to see its real CardBack. After the last card the hand spreads
 * into one big fan; tap any card to pull it forward onto its back; Continue goes on to the summary.
 *
 * What is revealed is the pack's: PackOpening owns the flip (walkouts, shards, stamps, the crowd, the tunnel's light),
 * this only asks for it (`onReveal`) and shows what it is told (`revealed`). Dragging writes only transform (and the faces' visibility)
 * on the card being held, and all of it is cleared on release in the same task as the state change, so the CSS
 * transition carries the card from where the finger left it. Pointer events with pointer capture, one pointer at a
 * time; a cancelled, lost or stale pointer always ends the drag and snaps the card back.
 */

const HAND_MAX = 10;
const FAN_MAX = 18;
const DEPTH = 4;
/** The flip's length and when it passes edge-on (the same spring as .cd__flipper in collection.css, shorter) */
const FLIP_MS = 620;
const EDGE_MS = 85;
/** Distance of a drag that counts as a gesture, not a tap */
const TAP_PX = 8;
/** A swipe up (or sideways) this far turns the card over completely */
const FLIP_PX = 110;

interface S {
  i: number;
  /** The card showing its info back (the top card, or the picked card in the closing fan) */
  info: number | null;
  /** Cards whose info back has been shown: the back stays mounted */
  seen: Record<number, true>;
}
const START: S = { i: 0, info: null, seen: {} };

/** One card's two faces. Memoized on what it draws, so moving the card around never re-renders the card itself. */
export interface DeckItem {
  key: string;
  info: CardInfo;
  tier: Tier;
  finish: Finish;
  variant?: Variant;
  kit?: string;
  prizm?: PrizmCopy;
  /** The rest of the face (autograph, marks) */
  front?: Partial<ComponentProps<typeof CollectibleCard>>;
}
interface FlipperProps {
  item: DeckItem;
  mark?: string;
  total: number;
  flipped: boolean;
  live: boolean;
  chromeOn: boolean;
  backInfo: boolean;
}
const Flipper = memo(({ item, mark, total, flipped, live, chromeOn, backInfo }: FlipperProps) => {
  const [face, setFace] = useState<'front' | 'back'>(flipped ? 'back' : 'front');
  const [turning, setTurning] = useState(false);
  const prev = useRef(flipped);
  // The far face is hidden outright once the card is edge-on (iOS Safari does not honour backface-visibility on faces
  // with blend modes and animated layers); the same approach as useFlipFaces.ts
  useEffect(() => {
    if (prev.current === flipped) return;
    prev.current = flipped;
    const to = flipped ? 'back' : 'front';
    if (reducedMotion()) {
      setFace(to);
      setTurning(false);
      return;
    }
    setTurning(true);
    const a = window.setTimeout(() => setFace(to), EDGE_MS);
    const b = window.setTimeout(() => setTurning(false), FLIP_MS);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [flipped]);
  const c = item.info;
  return (
    <div className={cn('cd__flipper hd-flip', flipped && 'is-flipped')} data-face={face} data-turning={turning ? '' : undefined}>
      <div className="cd__face hd-front" aria-hidden={flipped}>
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
      <div className="cd__face cd__face--back hd-back" aria-hidden={!flipped}>
        {backInfo ? (
          <div className="hd-info">
            <CardBack info={c} tier={item.tier} total={total} variant={item.variant} finish={item.finish} kit={item.kit} prizm={item.prizm} />
          </div>
        ) : chromeOn ? (
          <div className="hd-chrome">
            <CardBackArt mark={mark} />
          </div>
        ) : null}
      </div>
    </div>
  );
});
Flipper.displayName = 'Flipper';

interface Drag {
  id: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  moved: boolean;
  k: number;
  rev: boolean;
  pr: number;
  el: HTMLElement | null;
  flip: HTMLElement | null;
  faces: HTMLElement[];
  next: HTMLElement | null;
  tapK: number;
  pts: { t: number; x: number; y: number }[];
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const GLOW: Record<string, string> = {
  common: 'hsl(25 60% 55%)',
  rare: 'hsl(210 80% 66%)',
  epic: 'hsl(270 90% 72%)',
  legendary: 'hsl(28 100% 60%)',
};

interface PackDeckProps {
  /** The pack's cards in reveal order: the last is the best */
  items: DeckItem[];
  /** Which cards the pack has turned face up (PackOpening's `open`) */
  revealed: boolean[];
  /** Cards that landed without a turn (after their walkout): no flip when they show */
  still: boolean[];
  total: number;
  /** The mark on the chrome back ("18–0" for a Perfect Season pack) */
  mark?: string;
  /** Ask the pack to turn card k face up (it may start that card's walkout instead) */
  onReveal: (k: number) => void;
  /** The last card is in the hand and the deck has spread into the fan (called once) */
  onEnd: () => void;
  /** The pack is finished from outside (Skip, the summary is showing): show the fan at once */
  ended?: boolean;
  /** The deck is rising out of the torn pack: cards take no touch until it has settled */
  rising?: boolean;
  /** Under the fan once the pack is done: the short summary (new, duplicates, shards) */
  summary?: ReactNode;
  /** The element of card k (the shards fly from it) */
  registerEl?: (k: number, el: HTMLElement | null) => void;
  /** Stamps over the face-up top card (NEW, HOLO, autograph, kit, Prizm) */
  extras?: (k: number) => ReactNode;
}

const PackDeck = ({ items: list, revealed, still, total, mark, onReveal, onEnd, ended, rising, summary, registerEl, extras }: PackDeckProps) => {
  const L = list.length;
  const reduced = reducedMotion();
  // (a pack that was skipped shows the fan from the first frame; a torn one lifts the stack out of the pack)
  const first = useRef<S>(ended ? { ...START, i: list.length } : START);
  const [s, setS] = useState<S>(first.current);
  const sRef = useRef<S>(first.current);
  const rise0 = useRef(!ended);
  const listRef = useRef(list);
  listRef.current = list;
  const revRef = useRef(revealed);
  revRef.current = revealed;
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  const regRef = useRef(registerEl);
  regRef.current = registerEl;
  const stageRef = useRef<HTMLDivElement>(null);
  const els = useRef(new Map<number, HTMLElement>());
  const dragRef = useRef<Drag | null>(null);
  const lock = useRef({ k: -1, until: 0 });
  const faceTimers = useRef(new WeakMap<HTMLElement, number>());
  const [pop, setPop] = useState<{ k: number; n: number } | null>(null);
  const popN = useRef(0);

  // A card turning up (not one that landed after its walkout) pops its tier's light
  const prevRev = useRef(revealed);
  useEffect(() => {
    const before = prevRev.current;
    prevRev.current = revealed;
    revealed.forEach((v, k) => {
      if (v && !before[k] && !still[k] && tierRank(list[k].tier) >= 1) {
        popN.current += 1;
        setPop({ k, n: popN.current });
      }
    });
  }, [revealed, still, list]);

  /** All state changes go through here: the ref is current at once, so a second event in the same task sees it */
  const apply = useCallback((next: S) => {
    sRef.current = next;
    setS(next);
  }, []);

  // The fan is the end of the pack: reached by the last throw, or at once when the pack was skipped
  const endSent = useRef(false);
  useEffect(() => {
    if (s.i >= L && L > 0 && !endSent.current) {
      endSent.current = true;
      onEndRef.current();
    }
  }, [s.i, L]);
  useEffect(() => {
    const cur = sRef.current;
    if (ended && L > 0 && cur.i < L) {
      cancelRef.current();
      apply({ ...cur, i: L, info: null });
    }
  }, [ended, L, apply]);

  const locked = (k: number) => {
    const l = lock.current;
    return l.k === k && performance.now() < l.until;
  };
  const lockFor = (k: number) => {
    lock.current = { k, until: performance.now() + (reducedMotion() ? 0 : 420) };
  };

  const reveal = () => {
    const k = sRef.current.i;
    if (!listRef.current[k] || revRef.current[k] || locked(k)) return false;
    lockFor(k);
    onRevealRef.current(k);
    return true;
  };
  const toggleInfo = () => {
    const cur = sRef.current;
    const k = cur.i;
    if (k >= listRef.current.length || !revRef.current[k] || locked(k)) return false;
    lockFor(k);
    apply({ ...cur, info: cur.info === k ? null : k, seen: { ...cur.seen, [k]: true } });
    return true;
  };
  const throwTop = () => {
    const cur = sRef.current;
    if (cur.i >= listRef.current.length || !revRef.current[cur.i]) return false;
    apply({ ...cur, i: cur.i + 1, info: null });
    return true;
  };
  const prev = () => {
    const cur = sRef.current;
    if (cur.i <= 0) return;
    apply({ ...cur, i: cur.i - 1, info: null });
  };
  const next = () => {
    const cur = sRef.current;
    if (cur.i >= listRef.current.length) return;
    if (!revRef.current[cur.i]) reveal();
    else throwTop();
  };
  const flip = () => {
    const cur = sRef.current;
    if (cur.i >= listRef.current.length) return;
    if (!revRef.current[cur.i]) reveal();
    else toggleInfo();
  };
  const pick = (k: number) => {
    const cur = sRef.current;
    if (cur.i < listRef.current.length || k < 0 || k >= listRef.current.length || locked(k)) return;
    lockFor(k);
    apply({ ...cur, info: cur.info === k ? null : k, seen: { ...cur.seen, [k]: true } });
  };

  // ---------- Drag ----------
  const holdFaces = (faces: HTMLElement[]) => {
    // The faces keep the visibility the finger left until React's own edge-on swap has happened (Flipper)
    faces.forEach((f) => {
      const old = faceTimers.current.get(f);
      if (old) window.clearTimeout(old);
      faceTimers.current.set(
        f,
        window.setTimeout(() => {
          f.style.visibility = '';
          faceTimers.current.delete(f);
        }, EDGE_MS + 110),
      );
    });
  };
  const tidy = (d: Drag) => {
    d.el?.classList.remove('hd-drag');
    if (d.el) d.el.style.transform = '';
    if (d.flip) {
      d.flip.style.transform = '';
      d.flip.removeAttribute('data-drag');
    }
    if (d.next) {
      d.next.classList.remove('hd-drag');
      d.next.style.transform = '';
    }
    if (d.faces.length) holdFaces(d.faces);
  };
  /** End a drag with the card back where it was (a cancel, a lost pointer, a stale drag) */
  const cancelDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    try {
      stageRef.current?.releasePointerCapture(d.id);
    } catch {
      /* already released */
    }
    tidy(d);
  };
  const cancelRef = useRef(cancelDrag);
  cancelRef.current = cancelDrag;

  const endDrag = (ev: PointerEvent | null, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d || (ev && ev.pointerId !== d.id)) return;
    dragRef.current = null;
    try {
      stageRef.current?.releasePointerCapture(d.id);
    } catch {
      /* already released */
    }
    const cur = sRef.current;
    const n = listRef.current.length;
    // State moved under the finger (a button was pressed mid-drag): just put the card back
    if (d.k !== cur.i && !(cur.i >= n && d.k >= n)) return void tidy(d);
    const last = d.pts[d.pts.length - 1];
    const first = d.pts[0];
    const span = last && first ? Math.max(1, last.t - first.t) : 1;
    const vx = last && first ? (last.x - first.x) / span : 0;
    const vy = last && first ? (last.y - first.y) / span : 0;
    let act: 'snap' | 'tap' | 'reveal' | 'throw' = 'snap';
    if (!cancelled) {
      if (!d.moved) act = 'tap';
      else if (cur.i >= n) act = 'snap';
      else if (!d.rev) act = d.pr > 0.35 || vy < -0.55 || Math.abs(vx) > 0.7 ? 'reveal' : 'snap';
      else act = Math.abs(d.dx) > 70 || (Math.abs(vx) > 0.4 && Math.abs(d.dx) > 18 && Math.sign(vx) === Math.sign(d.dx)) ? 'throw' : 'snap';
    }
    // One task: the state change commits and the held styles are cleared before the browser computes a style, so the
    // card's transition starts from where the finger left it and goes to its new place
    flushSync(() => {
      if (act === 'tap') {
        if (cur.i >= n) pick(d.tapK);
        else if (!revRef.current[cur.i]) reveal();
        else toggleInfo();
      } else if (act === 'reveal') reveal();
      else if (act === 'throw') throwTop();
    });
    tidy(d);
  };
  const endRef = useRef(endDrag);
  endRef.current = endDrag;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const down = (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if ((ev.target as HTMLElement).closest?.('button')) return;
      // A drag that never got its end (anything odd) is finished first: nothing stays half-held
      cancelRef.current();
      const cur = sRef.current;
      const n = listRef.current.length;
      const k = cur.i;
      const el = k < n ? (els.current.get(k) ?? null) : null;
      const tap = Number((ev.target as HTMLElement).closest?.<HTMLElement>('.hd-dk')?.dataset.k ?? -1);
      const flipEl = el?.querySelector<HTMLElement>('.hd-flip') ?? null;
      const faces = flipEl ? Array.from(flipEl.querySelectorAll<HTMLElement>(':scope > .cd__face')) : [];
      faces.forEach((f) => {
        const t = faceTimers.current.get(f);
        if (t) window.clearTimeout(t);
        faceTimers.current.delete(f);
        f.style.visibility = '';
      });
      dragRef.current = {
        id: ev.pointerId,
        x0: ev.clientX,
        y0: ev.clientY,
        dx: 0,
        dy: 0,
        moved: false,
        k,
        rev: !!revRef.current[k],
        pr: 0,
        el,
        flip: flipEl,
        faces,
        next: k + 1 < n ? (els.current.get(k + 1) ?? null) : null,
        tapK: tap,
        pts: [{ t: performance.now(), x: ev.clientX, y: ev.clientY }],
      };
      try {
        stage.setPointerCapture(ev.pointerId);
      } catch {
        /* the pointer is already gone: its up/cancel will not come, so end it here */
        cancelRef.current();
      }
    };
    const move = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d || ev.pointerId !== d.id) return;
      const dx = ev.clientX - d.x0;
      const dy = ev.clientY - d.y0;
      const now = performance.now();
      d.pts.push({ t: now, x: ev.clientX, y: ev.clientY });
      while (d.pts.length > 2 && now - d.pts[0].t > 90) d.pts.shift();
      if (!d.moved && Math.hypot(dx, dy) < TAP_PX) return;
      d.moved = true;
      d.dx = dx;
      d.dy = dy;
      const el = d.el;
      if (!el || sRef.current.i >= listRef.current.length) return;
      if (!el.classList.contains('hd-drag')) {
        el.classList.add('hd-drag');
        d.flip?.setAttribute('data-drag', '');
        d.next?.classList.add('hd-drag');
      }
      if (!d.rev) {
        const pr = clamp(Math.max(Math.abs(dx), -dy) / FLIP_PX, 0, 1);
        d.pr = pr;
        if (d.flip) d.flip.style.transform = `rotateY(${180 - 180 * pr}deg)`;
        if (d.faces[0]) d.faces[0].style.visibility = pr > 0.5 ? 'visible' : 'hidden';
        if (d.faces[1]) d.faces[1].style.visibility = pr > 0.5 ? 'hidden' : 'visible';
        el.style.transform = `translate(${dx * 0.35}px, ${dy * 0.35}px) rotate(${dx / 40}deg)`;
      } else {
        el.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 14}deg)`;
        if (d.next) {
          const q = Math.min(1, Math.abs(dx) / 160);
          d.next.style.transform = `translateY(${4.8 - 4.8 * q}%) scale(${0.94 + 0.06 * q})`;
        }
      }
    };
    const up = (ev: PointerEvent) => endRef.current(ev, false);
    const cancel = (ev: PointerEvent) => endRef.current(ev, true);
    const lost = (ev: PointerEvent) => endRef.current(ev, true);
    const away = () => cancelRef.current();
    const hide = () => document.hidden && cancelRef.current();
    stage.addEventListener('pointerdown', down);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', cancel);
    stage.addEventListener('lostpointercapture', lost);
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', hide);
    return () => {
      stage.removeEventListener('pointerdown', down);
      stage.removeEventListener('pointermove', move);
      stage.removeEventListener('pointerup', up);
      stage.removeEventListener('pointercancel', cancel);
      stage.removeEventListener('lostpointercapture', lost);
      window.removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  // ---------- Layout ----------
  const end = s.i >= L;
  const hi = end ? L - 1 : Math.min(L - 1, s.i + DEPTH - 1);
  const lo = end ? Math.max(0, L - FAN_MAX) : Math.max(0, s.i - HAND_MAX);
  const handN = (end ? L : s.i) - lo;
  const hidden = end ? lo : Math.max(0, s.i - HAND_MAX);
  const slots: { k: number; c: DeckItem }[] = [];
  for (let k = lo; k <= hi; k++) slots.push({ k, c: list[k] });

  const slotStyle = (k: number): CSSProperties | undefined => {
    if (k >= s.i && !end) return undefined;
    const j = k - lo;
    const u = handN > 1 ? (2 * j) / (handN - 1) - 1 : 0;
    if (end) {
      return { '--hx': `${u * 36}%`, '--hy': `${26 + 9 * u * u}%`, '--hr': `${u * 26}deg`, '--hs': 0.52, '--z': j } as CSSProperties;
    }
    return {
      '--hx': `${u * Math.min(48, handN * 5)}%`,
      '--hy': `calc(${66 + 4 * u * u}% + 16px)`,
      '--hr': `${u * Math.min(32, handN * 3.4)}deg`,
      '--hs': 0.3,
      '--z': j,
      // the oldest cards of a long hand fade out as they leave it
      opacity: j === 0 && hidden > 0 ? 0.35 : undefined,
    } as CSSProperties;
  };

  // The info back is drawn 300px wide and scaled to the card
  const rootRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const st = stageRef.current;
    const root = rootRef.current;
    if (!st || !root) return;
    const set = () => root.style.setProperty('--hd-s', String(st.offsetWidth / 300));
    set();
    const ro = new ResizeObserver(set);
    ro.observe(st);
    return () => ro.disconnect();
  }, []);

  const cur = list[Math.min(s.i, L - 1)];
  const topRev = !end && !!revealed[s.i];
  const hint = end ? 'Tap a card for its back' : topRev ? 'Swipe it away, tap for its back' : 'Tap or swipe up to flip';

  return (
    <div ref={rootRef} className={cn('hd', end && 'hd--end', rise0.current && 'hd--rise', rising && 'hd--rising', reduced && 'hd--rm')} data-i={s.i} data-count={L}>
      <div ref={stageRef} className={cn('hd-stage', end && 'hd-stage--fan')} data-no-swipe="" aria-label="Card deck">
        {slots.map(({ k, c: item }) => {
          const c = item.info;
          const d = end || k < s.i ? 'past' : String(k - s.i);
          const isTop = !end && k === s.i;
          const picked = end && s.info === k;
          return (
            <div
              key={`${item.key}-${k}`}
              ref={(el) => {
                if (el) els.current.set(k, el);
                else els.current.delete(k);
                regRef.current?.(k, el);
              }}
              className={cn('hd-dk', `hd-t-${item.tier}`, picked && 'hd-sel', still[k] && !s.seen[k] && 'hd-still')}
              data-d={d}
              data-k={k}
              style={{ ...slotStyle(k), '--glow': GLOW[item.tier], '--pk-pop': GLOW[item.tier], '--flip-ms': '620ms' } as CSSProperties}
            >
              <span className="hd-shadow" aria-hidden="true" />
              <Flipper
                item={item}
                mark={mark}
                total={total}
                flipped={!revealed[k] || s.info === k}
                live={(isTop || picked) && !!revealed[k]}
                chromeOn={!s.seen[k] && k >= s.i - 1}
                backInfo={!!s.seen[k]}
              />
              <span className="hd-dim" aria-hidden="true" />
              {(isTop || picked) && revealed[k] && extras?.(k)}
              {pop?.k === k && <span key={pop.n} className="pk-flip__pop" aria-hidden="true" style={{ '--flip-ms': '620ms' } as CSSProperties} />}
            </div>
          );
        })}
        {hidden > 0 && (
          <span className="hd-more" aria-hidden="true">
            +{hidden}
          </span>
        )}
      </div>

      <div className="hd-ui">
        {end ? (
          <>
            <p className="hd-hint">{hint}</p>
            {summary}
          </>
        ) : (
          <>
            <p className="hd-count" aria-live="polite">
              <b>{Math.min(s.i + 1, L)}</b> <small>/ {L}</small>
            </p>
            <div className="hd-ctr">
              <button type="button" className="hd-arrow" onClick={prev} disabled={s.i === 0} aria-label="Previous card">
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button type="button" className="hd-flipbtn" onClick={flip} aria-label={topRev ? 'Show the other side of this card' : 'Flip this card'}>
                Flip
              </button>
              <button type="button" className="hd-arrow" onClick={next} aria-label={topRev ? 'Next card' : 'Flip this card'}>
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="hd-hint">{hint}</p>
          </>
        )}
      </div>
      <p className="sr-only" role="status">
        {cur && !end ? `${revealed[s.i] ? `${tierLabel(cur.tier)}, ` : 'Face-down card, '}${s.i + 1} of ${L}` : `All ${L} cards drawn`}
      </p>
    </div>
  );
};

export default PackDeck;
