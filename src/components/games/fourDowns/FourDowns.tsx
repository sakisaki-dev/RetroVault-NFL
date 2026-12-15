import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';
import { dataJson } from '@/utils/dataStore';
import { displayName, firstAndLast } from '@/utils/displayName';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import GameSprite from '../../GameSprite';
import TeamLogo from '@/components/brand/TeamLogo';
import { useJerseyNumbers } from '@/utils/jerseys';
import { drawnAsSilhouette, useGameSprites } from '@/utils/gameSprites';
import { ArcadeButton } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { awardPack, loadGameStat, playerKey, saveGameStat, useGamePlayers, type GamePlayer } from '../gameUtils';
import type { MpTurn } from '../passPlay/types';
import { teamLook, useMedia } from '../rosterKit';
import { dailyPuzzle, dayKey, driveNumber, hashSeed, LEVELS, makePuzzle, prepare, type Bank, type Group, type Level, type Prepared, type Puzzle } from './puzzle';
import '@/components/season/nflPodium.css';
import './fourDowns.css';

/**
 * Four Downs: sixteen league players, four hidden groups of four (a college, a draft round, an award, teammates of a
 * star, a club pair, a birthday ...). Pick four, snap the ball; a wrong snap costs a down, and the fourth miss is a
 * turnover on downs. Groups and puzzles come from rules over the data (scripts/nfl/category_bank.py, ./puzzle.ts).
 * A daily drive (the same board for everyone, seeded by the date) and endless practice at three levels.
 */

const BEST_KEY = 'fourdowns:best';
const STREAK_KEY = 'fourdowns:streak';
const LEVEL_KEY = 'fourdowns:level';
const DOWNS = ['1st', '2nd', '3rd', '4th'];
/** Tier colours (literal, so Web Animations and keyframes never read a var) and the share squares. */
const TIER_COLOR = ['#5cc8ff', '#ff8a3d', '#ff4f61', '#ffc83d'];
const TIER_SQUARE = ['🟦', '🟧', '🟥', '🟨'];
const TIER_NAME = ['Short yardage', 'Midfield', 'Deep shot', 'Hail Mary'];
/** Where the ball sits on the yard strip (percent of the field) after 0-4 groups: own 25, midfield, their 25, the goal line. */
const SPOT = [25, 50, 75, 92, 100];
/** The referee's arm angles over a signal (left arm, right arm; 0 hangs down, 180 straight up). */
const REF_SIGNALS: Record<'first' | 'incomplete' | 'touchdown' | 'short', [number[], number[]]> = {
  first: [[0, 0, 0, 0], [0, -95, -88, -95, -90, 0]],
  incomplete: [[0, 90, 40, 120, 40, 90, 0], [0, -90, -40, -120, -40, -90, 0]],
  touchdown: [[0, 175, 165, 175, 165, 175, 0], [0, -175, -165, -175, -165, -175, 0]],
  short: [[0, 60, 60, 60, 0], [0, -60, -60, -60, 0]],
};
interface Offset {
  dx: number;
  dy: number;
  s: number;
}
/** Drops an element's finished fill-forwards animations (the next one starts from the same spot). */
const settle = (el: Element | null | undefined) => {
  try {
    (el as HTMLElement | null)?.getAnimations?.().forEach((a) => a.cancel());
  } catch {
    /* no Web Animations: nothing to drop */
  }
};

// ---------------------------------------------------------------- data

let bankJob: Promise<Bank | null> | null = null;
const loadBank = () => (bankJob ??= dataJson<Bank>('data/nfl/category_bank.json').catch(() => null));

// ---------------------------------------------------------------- motion (transform / opacity only; literal values)

const still = () => {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
};
const play = (el: Element | null | undefined, frames: Keyframe[], o: KeyframeAnimationOptions): Promise<void> => {
  if (!el || still() || typeof (el as HTMLElement).animate !== 'function') return Promise.resolve();
  const a = (el as HTMLElement).animate(frames, o);
  return a.finished.then(
    () => undefined,
    () => undefined,
  );
};
const punch = (el: Element | null) => play(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.016)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.2,.8,.3,1)' });

// ---------------------------------------------------------------- saved daily progress (per browser, convenience only)

interface Saved {
  solved: number[];
  guesses: number[][];
  mistakes: number;
}
const savedKey = (id: string) => `retroVault:games:fourdowns:${id}`;
const readSaved = (id: string): Saved | null => {
  try {
    const v = localStorage.getItem(savedKey(id));
    return v ? (JSON.parse(v) as Saved) : null;
  } catch {
    return null;
  }
};
const writeSaved = (id: string, s: Saved) => {
  try {
    localStorage.setItem(savedKey(id), JSON.stringify(s));
  } catch {
    /* storage off: the drive just isn't remembered */
  }
};

// ---------------------------------------------------------------- the game

const FourDowns = ({ players, mp }: { players: GamePlayer[]; mp?: MpTurn }) => {
  const [bank, setBank] = useState<Bank | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    loadBank().then((b) => alive && setBank(b));
    return () => {
      alive = false;
    };
  }, []);

  // The daily board is everyone's: the whole league, whatever the arcade's Players / era switches say
  const { players: everyone } = useGamePlayers(false, 'car', 'all');
  const [mode, setMode] = useState<'daily' | 'practice'>('daily');
  const [level, setLevel] = useState<Level>(() => (Math.min(3, Math.max(1, loadGameStat(LEVEL_KEY, 2))) as Level));
  const [deal, setDeal] = useState(() => Math.floor(Math.random() * 1e9));

  // Pass-and-play: everyone in a round gets the same seeded practice board, at the level last picked on this device
  const daily = mode === 'daily' && !mp;
  const pool = daily ? everyone : players;
  const byKey = useMemo(() => new Map(pool.filter((p) => !p.isRealLegend).map((p) => [playerKey(p), p])), [pool]);
  const prepared = useMemo(() => (bank ? prepare(bank, (k) => byKey.has(k)) : null), [bank, byKey]);
  const day = useMemo(() => dayKey(), []);
  const puzzle = useMemo(() => {
    if (!prepared) return null;
    if (daily) return dailyPuzzle(prepared, day);
    for (let k = 0; k < 6; k++) {
      const pz = makePuzzle(prepared, level, hashSeed(mp ? `${mp.seed}:fourdowns:${k}` : `practice:${deal}:${k}`));
      if (pz) return pz;
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared, daily, level, deal, day, mp?.seed]);

  const chooseLevel = (l: Level) => {
    setLevel(l);
    saveGameStat(LEVEL_KEY, l);
    setMode('practice');
    setDeal(Math.floor(Math.random() * 1e9));
  };

  const head = (
    <>
      <HowToStrip
        id="fourdowns"
        accent="#ffc83d"
        steps={[
          <>Sixteen players hide four groups of four: a college, a draft, an award, a club, a birthday ...</>,
          <>
            Pick four and <b>snap</b>. A miss costs a down; four misses is a turnover.
          </>,
          <>Some players look like they fit two groups. Only one is right.</>,
        ]}
      />
      {!mp && (
      <nav className="fd-modes" aria-label="Board">
        <button type="button" className={cn('fd-mode', mode === 'daily' && 'on')} aria-pressed={mode === 'daily'} onClick={() => setMode('daily')}>
          <i>Daily drive</i>
          <b>#{driveNumber()}</b>
        </button>
        <span className="fd-mode-sep" aria-hidden="true" />
        {([1, 2, 3] as Level[]).map((l) => (
          <button
            key={l}
            type="button"
            className={cn('fd-mode', mode === 'practice' && level === l && 'on')}
            aria-pressed={mode === 'practice' && level === l}
            onClick={() => chooseLevel(l)}
          >
            <i>Practice</i>
            <b>{LEVELS[l].name}</b>
          </button>
        ))}
      </nav>
      )}
    </>
  );

  if (bank === null) return <p className="arc-empty">The category bank didn't load. Try again in a moment.</p>;
  if (!prepared || bank === undefined) return <div className="fd">{head}<div className="fd-loading">Calling the play …</div></div>;
  if (!puzzle)
    return (
      <div className="fd">
        {head}
        <p className="arc-empty">Not enough players in this pool for a board. Switch Players to All.</p>
      </div>
    );

  return (
    <div className="fd">
      {head}
      <Drive
        key={puzzle.id}
        puzzle={puzzle}
        prepared={prepared}
        byKey={byKey}
        daily={daily}
        mp={mp}
        onNext={() => {
          setMode('practice');
          setDeal(Math.floor(Math.random() * 1e9));
        }}
      />
    </div>
  );
};

// ---------------------------------------------------------------- one drive (one board)

type Note = { text: string; tone: 'idle' | 'good' | 'bad' | 'warn' };

const Drive = ({ puzzle, prepared, byKey, daily, mp, onNext }: { puzzle: Puzzle; prepared: Prepared; byKey: Map<string, GamePlayer>; daily: boolean; mp?: MpTurn; onNext: () => void }) => {
  const saved = daily ? readSaved(puzzle.id) : null;
  const [solved, setSolved] = useState<number[]>(saved?.solved ?? []);
  const [guesses, setGuesses] = useState<number[][]>(saved?.guesses ?? []);
  const [mistakes, setMistakes] = useState(saved?.mistakes ?? 0);
  const [order, setOrder] = useState<number[]>(puzzle.tiles);
  const [sel, setSel] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(() =>
    saved && saved.mistakes >= 4
      ? { text: 'Turnover on downs', tone: 'bad' }
      : saved && saved.solved.length === 4
        ? { text: 'Touchdown!', tone: 'good' }
        : { text: 'Pick four that belong together', tone: 'idle' },
  );
  const [fresh, setFresh] = useState<number | null>(null);
  const [revealing, setRevealing] = useState(false);
  const tileEls = useRef(new Map<number, HTMLElement>());
  // the cards: his number on the back, the bust a size up on wide screens (whole-pixel scales only)
  const { numberFor } = useJerseyNumbers();
  const wide = useMedia('(min-width: 720px)');
  const stageRef = useRef<HTMLDivElement>(null);
  const flagRef = useRef<HTMLSpanElement>(null);
  const downRef = useRef<HTMLElement>(null);
  const huddlesRef = useRef<HTMLOListElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  // game-day beats: all drawn by Web Animations on elements that are always mounted (no render needed to start them)
  const crowdRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLSpanElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const tickerRef = useRef<HTMLSpanElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const beatRef = useRef<HTMLDivElement>(null);
  const ballRef = useRef<HTMLSpanElement>(null);
  const chainsRef = useRef<HTMLDivElement>(null);
  const stampRef = useRef<HTMLSpanElement>(null);
  const goalRef = useRef<HTMLSpanElement>(null);
  const refRef = useRef<HTMLDivElement>(null);
  const callRef = useRef<HTMLSpanElement>(null);
  const tdRef = useRef<HTMLDivElement>(null);
  const yardBallRef = useRef<HTMLSpanElement>(null);
  const endZoneRef = useRef<HTMLSpanElement>(null);

  const won = solved.length === 4 && mistakes < 4;
  const lost = mistakes >= 4;
  // a match turn ends on the turnover itself: the groups left on the field stay hidden for the next player
  const over = won || (lost && !revealing && (solved.length === 4 || !!mp));
  // and once the score is in, the whole board is sealed (the next player gets the same sixteen)
  const [sealed, setSealed] = useState(false);
  const playerOf = (i: number) => byKey.get(prepared.players[i]);
  const groupOf = useMemo(() => {
    const m = new Map<number, number>();
    puzzle.groups.forEach((g, gi) => g.members.forEach((x) => m.set(x, gi)));
    return m;
  }, [puzzle]);
  const left = order.filter((t) => !solved.some((gi) => puzzle.groups[gi].members.includes(t)));

  // The stadium wears the colours of the club most of the sixteen are known for
  const club = useMemo(() => {
    const n = new Map<string, number>();
    puzzle.tiles.forEach((t) => {
      const team = playerOf(t) ? teamLook(playerOf(t)!).team?.name : undefined;
      if (team) n.set(team, (n.get(team) ?? 0) + 1);
    });
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? 'Eagles';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle]);
  const art = useFieldArt(club, 'night');
  const tintTeam = useMemo(() => {
    const p = puzzle.tiles.map(playerOf).find((x) => x && teamLook(x).team?.name === club);
    return p ? teamLook(p).team : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [club, puzzle]);
  const tint = tintTeam ? `hsl(${tintTeam.primaryColor})` : '#ffc83d';

  useEffect(() => {
    if (daily) writeSaved(puzzle.id, { solved, guesses, mistakes });
  }, [daily, puzzle.id, solved, guesses, mistakes]);

  // Records: a finished drive counts once (a drive reopened finished neither counts nor throws confetti)
  const counted0 = useRef(over);
  const counted = useRef(over);
  const confettiColors = useMemo(
    () => (tintTeam ? [`hsl(${tintTeam.primaryColor})`, `hsl(${tintTeam.secondaryColor})`, '#ffc83d', '#f1f4ff'] : ['#ffc83d', '#f1f4ff', '#ff8a3d']),
    [tintTeam],
  );
  useEffect(() => {
    if (!over || counted.current) return;
    counted.current = true;
    if (mp) {
      // a match turn: no streak or best; the score goes to the host once the drive's last beat has played
      const score = countSolvedBeforeLoss(guesses, puzzle) * 10 + Math.max(0, 4 - mistakes);
      window.setTimeout(() => resultRef.current?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }), won && !still() ? 1900 : 120);
      window.setTimeout(() => {
        setSealed(true);
        mp.end(score);
      }, won && !still() ? 2100 : 400);
      return;
    }
    const streak = won ? loadGameStat(STREAK_KEY) + 1 : 0;
    saveGameStat(STREAK_KEY, streak);
    if (streak > loadGameStat(BEST_KEY, -1)) saveGameStat(BEST_KEY, streak);
    if (won && daily) awardPack('standard', `Four Downs, drive #${driveNumber()}`, { once: puzzle });
    window.setTimeout(() => resultRef.current?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }), won && !counted0.current && !still() ? 1900 : 120);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over, won, daily, puzzle]);

  const toggle = (t: number) => {
    if (busy || over || lost) return;
    setSel((s) => (s.includes(t) ? s.filter((x) => x !== t) : s.length < 4 ? [...s, t] : s));
  };

  const shuffle = () => {
    if (busy) return;
    const els = left.map((t) => tileEls.current.get(t));
    Promise.all(els.map((el, i) => play(el, [{ transform: 'scale(1)', opacity: 1 }, { transform: `translateY(${i % 2 ? -6 : 6}px) scale(0.9)`, opacity: 0.4 }], { duration: 140, easing: 'ease-in' }))).then(() => {
      setOrder((o) => {
        const a = o.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      });
      requestAnimationFrame(() => left.forEach((t, i) => play(tileEls.current.get(t), [{ transform: 'scale(0.9)', opacity: 0.4 }, { transform: 'scale(1)', opacity: 1 }], { duration: 220, delay: i * 12, easing: 'cubic-bezier(.2,.9,.3,1.2)' })));
    });
  };

  /** A solved group leaves the field: each tile hops, then flies up into the huddle row and folds away. */
  const flyOut = (tiles: number[], base?: Map<number, Offset>) => {
    const target = huddlesRef.current?.getBoundingClientRect();
    return Promise.all(
      tiles.map((t, i) => {
        const el = tileEls.current.get(t);
        if (!el) return Promise.resolve();
        const r = el.getBoundingClientRect();
        const o = base?.get(t) ?? { dx: 0, dy: 0, s: 1 };
        const dx = o.dx + (target ? Math.round(target.left + target.width / 2 - (r.left + r.width / 2)) : 0);
        const dy = o.dy + (target ? Math.round(target.bottom - r.top - r.height / 2) : -120);
        settle(el);
        return play(
          el,
          [
            { transform: `translate(${o.dx}px, ${o.dy}px) scale(${o.s})`, opacity: 1 },
            { transform: `translate(${o.dx}px, ${o.dy - 14}px) scale(1.1)`, opacity: 1, offset: 0.28 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0 },
          ],
          { duration: 560, delay: i * 55, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' },
        );
      }),
    );
  };

  /** The snap: the four picked step up to one line of scrimmage and the ball is snapped to them. */
  const lineUp = (tiles: number[]) => {
    const offsets = new Map<number, Offset>();
    const field = fieldRef.current?.getBoundingClientRect();
    const grid = gridRef.current?.getBoundingClientRect();
    const els = tiles.map((t) => [t, tileEls.current.get(t)] as const).filter((x): x is readonly [number, HTMLElement] => !!x[1]);
    if (!field || !grid || els.length !== 4) return { offsets, line: 0, h: 0 };
    const rects = els.map(([t, el]) => ({ t, el, r: el.getBoundingClientRect() }));
    const w = rects[0].r.width;
    const h = rects[0].r.height;
    const gap = (grid.width - 4 * w) / 3;
    // the line: where the four stand on average, kept on screen (under the site header, over the action bar)
    const avg = rects.reduce((a, x) => a + x.r.top + x.r.height / 2, 0) / 4;
    const lo = Math.max(field.top + h / 2 + 4, 120 + h / 2);
    const hi = Math.min(field.bottom - h / 2 - 4, window.innerHeight - 150 - h / 2);
    const line = Math.round(Math.min(Math.max(avg, lo), Math.max(lo, hi)));
    rects
      .sort((a, b) => a.r.left - b.r.left || a.r.top - b.r.top)
      .forEach(({ t, el, r }, i) => {
        const o = { dx: Math.round(grid.left + i * (w + gap) - r.left), dy: Math.round(line - (r.top + r.height / 2)), s: 1.04 };
        offsets.set(t, o);
        settle(el);
        void play(el, [{ transform: 'translate(0px, 0px) scale(1)' }, { transform: `translate(${o.dx}px, ${o.dy}px) scale(${o.s})` }], { duration: 300, delay: i * 30, easing: 'cubic-bezier(.3,1.3,.5,1)', fill: 'forwards' });
      });
    // the beat layer sits on the line
    const top = line - field.top;
    if (beatRef.current) beatRef.current.style.top = `${top}px`;
    if (chainsRef.current) chainsRef.current.style.top = `${Math.round(h / 2 + 6)}px`;
    // the snap: from under centre, a spiral up to the line
    const fromY = Math.min(field.bottom, window.innerHeight - 110) - field.top;
    const x = field.width / 2 - 12;
    void play(ballRef.current, [
      { transform: `translate(${x}px, ${Math.round(fromY)}px) rotate(0deg) scale(1.3)`, opacity: 1 },
      { transform: `translate(${x + 18}px, ${Math.round((fromY + top) / 2 - 60)}px) rotate(330deg) scale(1.1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${x}px, ${Math.round(top - 8)}px) rotate(700deg) scale(0.8)`, opacity: 1, offset: 0.92 },
      { transform: `translate(${x}px, ${Math.round(top - 8)}px) rotate(720deg) scale(0.6)`, opacity: 0 },
    ], { duration: 460, delay: 150, easing: 'cubic-bezier(.3,.1,.4,1)' });
    return { offsets, line: top, h };
  };

  /** Tiles back to their spots after a miss. */
  const stepBack = (tiles: number[], offsets: Map<number, Offset>) =>
    Promise.all(
      tiles.map((t) => {
        const el = tileEls.current.get(t);
        const o = offsets.get(t);
        if (!el || !o) return Promise.resolve();
        settle(el);
        return play(el, [{ transform: `translate(${o.dx}px, ${o.dy}px) scale(${o.s})` }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: 240, easing: 'cubic-bezier(.4,0,.2,1)' });
      }),
    );

  /** The crowd on its feet: the stands bounce and flash in the club's colour. */
  const roar = (long = false) => {
    const n = long ? 6 : 3;
    const lift: Keyframe[] = [];
    for (let i = 0; i < n; i++) lift.push({ transform: 'translateY(0px)' }, { transform: `translateY(${i % 2 ? -3 : -5}px)` });
    lift.push({ transform: 'translateY(0px)' });
    void play(crowdRef.current, lift, { duration: long ? 1400 : 700, easing: 'steps(1, end)' });
    const flash: Keyframe[] = [];
    for (let i = 0; i < n; i++) flash.push({ opacity: 0 }, { opacity: i % 2 ? 0.35 : 0.6 });
    flash.push({ opacity: 0 });
    void play(flashRef.current, flash, { duration: long ? 1400 : 700, easing: 'linear' });
  };

  /** The referee's signal, with his call on a plate. */
  const signal = (kind: 'first' | 'incomplete' | 'touchdown' | 'short', call: string) => {
    if (callRef.current) callRef.current.textContent = call;
    const el = refRef.current;
    const long = kind === 'touchdown';
    // he stands on the sideline all game: a hop into the signal, his call on a plate beside him
    void play(el, [
      { transform: 'translateY(0px)' },
      { transform: 'translateY(-6px)', offset: 0.12 },
      { transform: 'translateY(0px)', offset: 0.24 },
      { transform: 'translateY(0px)' },
    ], { duration: long ? 1700 : 1150, easing: 'ease-out' });
    void play(callRef.current, [
      { transform: 'translateX(10px)', opacity: 0 },
      { transform: 'translateX(0px)', opacity: 1, offset: 0.14 },
      { transform: 'translateX(0px)', opacity: 1, offset: 0.86 },
      { transform: 'translateX(0px)', opacity: 0 },
    ], { duration: long ? 1900 : 1400, easing: 'ease-out' });
    const l = el?.querySelector('.fd-ref-arm.l');
    const r = el?.querySelector('.fd-ref-arm.r');
    const arms = REF_SIGNALS[kind];
    void play(l, arms[0].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: kind === 'touchdown' ? 1700 : 1150, easing: 'ease-in-out' });
    void play(r, arms[1].map((d) => ({ transform: `rotate(${d}deg)` })), { duration: kind === 'touchdown' ? 1700 : 1150, easing: 'ease-in-out' });
  };

  /** Chains out: the measurement for a first down. */
  const measure = () => {
    void play(chainsRef.current, [
      { transform: 'scaleX(0.1)', opacity: 0 },
      { transform: 'scaleX(1.04)', opacity: 1, offset: 0.2 },
      { transform: 'scaleX(1)', opacity: 1, offset: 0.3 },
      { transform: 'scaleX(1)', opacity: 1, offset: 0.85 },
      { transform: 'scaleX(1)', opacity: 0 },
    ], { duration: 1100, easing: 'ease-out' });
    void play(chainsRef.current?.querySelector('.fd-chains-call'), [
      { transform: 'scale(0.4) rotate(-8deg)', opacity: 0 },
      { transform: 'scale(0.4) rotate(-8deg)', opacity: 0, offset: 0.18 },
      { transform: 'scale(1.15) rotate(-3deg)', opacity: 1, offset: 0.3 },
      { transform: 'scale(1) rotate(-3deg)', opacity: 1, offset: 0.4 },
      { transform: 'scale(1) rotate(-3deg)', opacity: 1 },
    ], { duration: 1100, easing: 'ease-out' });
  };

  /** A stamp across the line (Inches short, Turnover). */
  const stamp = (text: string, tone: 'warn' | 'bad') => {
    const el = stampRef.current;
    if (!el) return;
    el.textContent = text;
    el.dataset.tone = tone;
    void play(el, [
      { transform: 'translate(-50%, -50%) scale(2.2) rotate(-12deg)', opacity: 0 },
      { transform: 'translate(-50%, -50%) scale(0.95) rotate(-8deg)', opacity: 1, offset: 0.16 },
      { transform: 'translate(-50%, -50%) scale(1) rotate(-8deg)', opacity: 1, offset: 0.8 },
      { transform: 'translate(-50%, -50%) scale(1) rotate(-8deg)', opacity: 0 },
    ], { duration: 1000, easing: 'cubic-bezier(.2,.8,.3,1)' });
  };

  /** The penalty flag: thrown high, it drops with weight, bounces once and lies there. */
  const throwFlag = () => {
    void play(flagRef.current, [
      { transform: 'translate(-150px, -230px) rotate(-320deg) scale(0.7)', opacity: 0 },
      { transform: 'translate(-90px, -170px) rotate(-200deg) scale(0.85)', opacity: 1, offset: 0.16 },
      { transform: 'translate(-30px, -60px) rotate(-60deg) scale(1)', opacity: 1, offset: 0.34 },
      { transform: 'translate(0px, 0px) rotate(14deg) scale(1.05)', opacity: 1, offset: 0.44 },
      { transform: 'translate(4px, -16px) rotate(22deg) scale(1)', opacity: 1, offset: 0.52 },
      { transform: 'translate(6px, 0px) rotate(16deg) scale(1)', opacity: 1, offset: 0.6 },
      { transform: 'translate(6px, 0px) rotate(16deg) scale(1)', opacity: 1, offset: 0.9 },
      { transform: 'translate(6px, 4px) rotate(16deg) scale(1)', opacity: 0 },
    ], { duration: 1500, easing: 'cubic-bezier(.45,.05,.55,.95)' });
    // the landing thud
    window.setTimeout(() => void play(stageRef.current, [{ transform: 'translateY(0px)' }, { transform: 'translateY(3px)' }, { transform: 'translateY(-1px)' }, { transform: 'translateY(0px)' }], { duration: 220, easing: 'ease-out' }), 660);
  };

  /** Short of the goal line: the line glows, the ball on the yard strip creeps up and is pushed back. */
  const goalLine = () => {
    void play(goalRef.current, [{ transform: 'scaleX(0.2)', opacity: 0 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.2 }, { transform: 'scaleX(1)', opacity: 1, offset: 0.8 }, { transform: 'scaleX(1)', opacity: 0 }], { duration: 1300, easing: 'ease-out' });
    void play(yardBallRef.current, [{ transform: 'translateX(0px)' }, { transform: 'translateX(16px)', offset: 0.45 }, { transform: 'translateX(12px)', offset: 0.6 }, { transform: 'translateX(0px)' }], { duration: 1100, easing: 'ease-in-out' });
  };

  /** Touchdown: the end zone lights, a club banner sweeps the field, the crowd roars. */
  const touchdown = () => {
    void play(tdRef.current, [
      { transform: 'translateX(-105%) skewX(-12deg)', opacity: 1 },
      { transform: 'translateX(3%) skewX(-12deg)', opacity: 1, offset: 0.14 },
      { transform: 'translateX(0%) skewX(-12deg)', opacity: 1, offset: 0.2 },
      { transform: 'translateX(0%) skewX(-12deg)', opacity: 1, offset: 0.82 },
      { transform: 'translateX(105%) skewX(-12deg)', opacity: 1 },
    ], { duration: 1500, easing: 'cubic-bezier(.3,.8,.3,1)' });
    void play(tdRef.current?.querySelector('.fd-td-word'), [{ transform: 'scale(0.6)', opacity: 0 }, { transform: 'scale(0.6)', opacity: 0, offset: 0.1 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.2 }, { transform: 'scale(1)', opacity: 1, offset: 0.28 }, { transform: 'scale(1)', opacity: 1 }], { duration: 1500, easing: 'ease-out' });
    const ez: Keyframe[] = [];
    for (let i = 0; i < 5; i++) ez.push({ opacity: 1 }, { opacity: 0.35 });
    ez.push({ opacity: 1 });
    void play(endZoneRef.current, ez, { duration: 1500, easing: 'steps(1, end)' });
    roar(true);
    signal('touchdown', 'Touchdown');
  };

  /** Turnover: the crowd sits down and the lights dim; the scoreboard turns over. */
  const turnover = () => {
    void play(crowdRef.current, [{ opacity: 1 }, { opacity: 0.32 }], { duration: 900, easing: 'ease-in', fill: 'forwards' });
    void play(boardRef.current, [{ transform: 'perspective(600px) rotateX(0deg)' }, { transform: 'perspective(600px) rotateX(-90deg)', offset: 0.45 }, { transform: 'perspective(600px) rotateX(-90deg)', offset: 0.55 }, { transform: 'perspective(600px) rotateX(0deg)' }], { duration: 700, easing: 'ease-in-out' });
    stamp('Turnover', 'bad');
  };

  const snap = () => {
    if (sel.length !== 4 || busy || over) return;
    const key = sel.slice().sort((a, b) => a - b).join(',');
    if (guesses.some((g) => g.slice().sort((a, b) => a - b).join(',') === key)) {
      setNote({ text: 'Already ran that play', tone: 'warn' });
      return;
    }
    const gi = puzzle.groups.findIndex((g) => sel.every((t) => g.members.includes(t)));
    const guess = sel.slice();
    setBusy(true);
    // motion first, the render after it: line up, snap, then the call
    const { offsets } = lineUp(guess);
    const call = still() ? 0 : 640;
    if (gi >= 0) {
      const done = solved.length + 1 === 4;
      window.setTimeout(() => {
        void punch(stageRef.current);
        measure();
        roar();
        signal('first', done ? 'Into the end zone' : 'First down');
        window.setTimeout(() => {
          flyOut(guess, offsets).then(() => {
            if (done) touchdown();
            startTransition(() => {
              setGuesses((g) => [...g, guess]);
              setSolved((s) => [...s, gi]);
              setFresh(gi);
              setSel([]);
              setBusy(false);
              setNote({ text: done ? 'Touchdown!' : `First down: ${puzzle.groups[gi].cat.label}`, tone: 'good' });
            });
          });
        }, still() ? 0 : 420);
      }, call);
      return;
    }
    // a miss: a flag, the ref's call, the tiles walk back and shake, the down marker turns
    const near = puzzle.groups.some((g, i) => !solved.includes(i) && guess.filter((t) => g.members.includes(t)).length === 3);
    const next = mistakes + 1;
    window.setTimeout(() => {
      throwFlag();
      if (next >= 4) signal('incomplete', 'Turnover on downs');
      else if (near) {
        goalLine();
        stamp('Inches short', 'warn');
        signal('short', 'Short of the line');
      } else signal('incomplete', 'Incomplete');
      stepBack(guess, offsets).then(() =>
        guess.forEach((t) => {
          const el = tileEls.current.get(t);
          void play(el, [0, -8, 8, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' });
          void play(el?.querySelector('.fd-tile-miss'), [{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
        }),
      );
      void play(downRef.current, [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: 420, easing: 'ease-in-out' });
      if (next >= 4) window.setTimeout(turnover, 300);
      window.setTimeout(() => {
        startTransition(() => {
          setGuesses((g) => [...g, guess]);
          setMistakes(next);
          setBusy(false);
          if (next >= 4) {
            setSel([]);
            setNote({ text: 'Turnover on downs', tone: 'bad' });
          } else setNote({ text: near ? `Inches short. ${DOWNS[next]} down.` : `Flag on the play. ${DOWNS[next]} down.`, tone: near ? 'warn' : 'bad' });
        });
      }, still() ? 0 : 640);
    }, call);
  };

  // The LED ticker rolls over to each new line
  useEffect(() => {
    void play(tickerRef.current, [{ transform: 'translateY(9px)', opacity: 0 }, { transform: 'translateY(0px)', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }, [note.text]);

  // Turnover: the groups still on the field are shown one at a time
  useEffect(() => {
    if (!lost || solved.length === 4 || mp) return;
    setRevealing(true);
    const rest = puzzle.groups.map((_, i) => i).filter((i) => !solved.includes(i));
    const gi = rest[0];
    const id = window.setTimeout(() => {
      flyOut(puzzle.groups[gi].members).then(() =>
        startTransition(() => {
          setFresh(gi);
          setSolved((s) => [...s, gi]);
          if (rest.length === 1) setRevealing(false);
        }),
      );
    }, 500);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost, solved]);

  const found = countSolvedBeforeLoss(guesses, puzzle);
  const down = Math.min(mistakes, 3);
  const toGo = 4 - solved.length;
  const share = () => {
    const rows = guesses.map((g) => g.map((t) => TIER_SQUARE[puzzle.groups[groupOf.get(t)!].tier]).join('')).join('\n');
    const head = daily ? `Four Downs · Drive #${driveNumber()}` : `Four Downs · ${LEVELS[puzzle.level].name}`;
    const tail = won ? `Touchdown in ${guesses.length} snaps` : 'Turnover on downs';
    const text = `${head}\n${rows}\n${tail}`;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) nav.share({ text }).catch(() => undefined);
    else
      navigator.clipboard?.writeText(text).then(
        () => setNote({ text: 'Copied. Paste it anywhere.', tone: 'good' }),
        () => undefined,
      );
  };

  return (
    <div className={cn('fd-drive', over && won && 'is-won', lost && 'is-lost')}>
      <ClubConfetti fire={won && !counted0.current} colors={confettiColors} />
      <div className="fd-stage nsx-stage" ref={stageRef} style={{ ['--nsx-tint' as string]: tint }}>
        <div ref={crowdRef} className={cn('nsx-stage__crowd', art.crowd && 'nsx-stage__crowd--art')} style={art.crowd ? { backgroundImage: `url(${art.crowd})` } : undefined} aria-hidden="true" />
        <span ref={flashRef} className="fd-crowd-flash" aria-hidden="true" />
        {art.stands && <div className="nsx-stage__stands" style={{ backgroundImage: `url(${art.stands})` }} aria-hidden="true" />}
        <span className="nsx-stage__beam nsx-stage__beam--l" aria-hidden="true" />
        <span className="nsx-stage__beam nsx-stage__beam--r" aria-hidden="true" />

        {/* the scoreboard: drive, the board's name and its ticker, down and distance */}
        <div className="fd-board" ref={boardRef} role="group" aria-label="Scoreboard">
          <div className="fd-board-cell">
            <i>{daily ? 'Drive' : 'Level'}</i>
            <b>{daily ? `#${driveNumber()}` : LEVELS[puzzle.level].name}</b>
          </div>
          <div className="fd-board-mid">
            <span className="fd-led" aria-hidden="true">
              Four Downs
            </span>
            <span ref={tickerRef} className={cn('fd-ticker', note.tone)} role="status" aria-live="polite">
              {note.text}
            </span>
          </div>
          <div className="fd-board-cell fd-down-cell">
            <i>Down</i>
            <b ref={downRef} className="fd-down">
              {over ? (
                won ? 'TD' : 'TO'
              ) : (
                <>
                  {DOWNS[down]}
                  <em>&amp;</em>
                  {toGo}
                </>
              )}
            </b>
          </div>
        </div>
        <div className="fd-chain" aria-label={`${4 - mistakes} downs left, ${solved.length} of 4 groups found`}>
          <span className="fd-chain-k">Downs</span>
          {DOWNS.map((d, i) => (
            <span key={d} className={cn('fd-down-lamp', i < mistakes && 'used', i === mistakes && !over && 'now')} aria-hidden="true" />
          ))}
          <span className="fd-chain-sp" />
          <span className="fd-chain-k">Huddles</span>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cn('fd-hud-pip', i < solved.length && 'on')} style={i < solved.length ? ({ '--tc': TIER_COLOR[puzzle.groups[solved[i]].tier] } as CSSProperties) : undefined} aria-hidden="true" />
          ))}
        </div>

        {/* the drive on a strip of field: the ball moves 25 yards a first down, the end zone in the stadium's colours */}
        <div className="fd-yards" aria-hidden="true">
          <span className="fd-yards-ez own" />
          <span className="fd-yards-field">
            {[10, 20, 30, 40, 50, 40, 30, 20, 10].map((y, i) => (
              <i key={i} style={{ left: `${(i + 1) * 10}%` }}>
                {y}
              </i>
            ))}
            <span className="fd-yards-pos" style={{ transform: `translateX(${SPOT[Math.min(solved.length, 4)]}%)` }}>
              <span className="fd-yards-ball" ref={yardBallRef}>
                <BallIcon />
              </span>
            </span>
            <span className="fd-yards-goal" />
          </span>
          <span className="fd-yards-ez" ref={endZoneRef} style={{ background: tint }}>
            {tintTeam?.abbreviation ?? 'TD'}
          </span>
        </div>

        {/* the sideline: the referee stands here, never over a player, and signals each call */}
        <div className="fd-sideline" aria-hidden="true">
          <span className="fd-ref-call" ref={callRef} />
          <div className="fd-ref" ref={refRef}>
            <RefIcon />
          </div>
        </div>

        <div ref={fieldRef} className={cn('fd-field', art.turf && 'has-art')} style={art.turf ? { backgroundImage: `url(${art.turf})` } : undefined}>
          {/* the beat layer: everything a snap draws on the line of scrimmage (moved there before each play) */}
          <div className="fd-beat" ref={beatRef} aria-hidden="true">
            <span className="fd-goalline" ref={goalRef}>
              <i>Goal line</i>
            </span>
            <div className="fd-chains" ref={chainsRef}>
              <span className="fd-chains-pole" />
              <span className="fd-chains-link" />
              <span className="fd-chains-pole" />
              <b className="fd-chains-call">1st down</b>
            </div>
            <span className="fd-flag" ref={flagRef}>
              <FlagIcon />
            </span>
            <span className="fd-stamp" ref={stampRef} />
            <div className="fd-td" ref={tdRef} style={tintTeam ? ({ '--c1': `hsl(${tintTeam.primaryColor})`, '--c2': `hsl(${tintTeam.secondaryColor})` } as CSSProperties) : undefined}>
              {tintTeam && <img src={tintTeam.logoUrl} alt="" className="fd-td-logo" />}
              <b className="fd-td-word">Touchdown</b>
            </div>
          </div>
          <span className="fd-ball" ref={ballRef} aria-hidden="true">
            <BallIcon />
          </span>
          {sealed && <p className="fd-sealed">Board sealed for the next player</p>}
          <ol className="fd-huddles" ref={huddlesRef} aria-label="Groups found" hidden={sealed}>
            {solved.map((gi, n) => (
              <HuddleRow key={gi} group={puzzle.groups[gi]} playerOf={playerOf} fresh={fresh === gi} missed={lost && n >= found} />
            ))}
          </ol>
          {left.length > 0 && !sealed && (
            <div className="fd-grid" ref={gridRef} role="group" aria-label="Players">
              {left.map((t) => {
                const p = playerOf(t);
                if (!p) return null;
                const look = teamLook(p);
                const { first, last } = firstAndLast(displayName(p.name));
                const on = sel.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    ref={(el) => {
                      if (el) tileEls.current.set(t, el);
                      else tileEls.current.delete(t);
                    }}
                    className={cn('fd-tile', on && 'on', last.length > 10 && 'long')}
                    style={look.vars}
                    aria-pressed={on}
                    aria-label={`${displayName(p.name)}, ${p.position}`}
                    data-player-key={playerKey(p)}
                    onClick={() => toggle(t)}
                    disabled={lost || over}
                  >
                    <span className="fd-tile-band" aria-hidden="true" />
                    {wide && look.team && (
                      <span className="fd-tile-crest" aria-hidden="true">
                        <TeamLogo team={look.team} size={150} decorative />
                      </span>
                    )}
                    <span className="fd-tile-no" aria-hidden="true">
                      {numberFor(p)}
                    </span>
                    <span className="fd-tile-fig" aria-hidden="true">
                      <CardFace player={p} wide={wide} />
                    </span>
                    <span className="fd-tile-top" aria-hidden="true">
                      <span className="fd-tile-pos">{p.position}</span>
                      {look.team && !wide && (
                        <span className="fd-tile-logo">
                          <TeamLogo team={look.team} size={wide ? 30 : 17} decorative />
                        </span>
                      )}
                    </span>
                    <span className="fd-tile-plate">
                      <small>{first}</small>
                      <span>{last}</span>
                    </span>
                    <span className="fd-tile-miss" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {!over && !lost && (
        <div className="fd-action">
          <ArcadeButton tone="ghost" onClick={shuffle} disabled={busy} aria-label="Shuffle the players">
            <ShuffleIcon /> <span className="fd-act-t">Shuffle</span>
          </ArcadeButton>
          <ArcadeButton tone="ghost" onClick={() => setSel([])} disabled={busy || sel.length === 0}>
            Clear
          </ArcadeButton>
          <button type="button" className={cn('fd-snap', sel.length === 4 && 'ready')} onClick={snap} disabled={sel.length !== 4 || busy}>
            <span>Snap</span>
            <i aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <em key={i} className={i < sel.length ? 'on' : undefined} />
              ))}
            </i>
          </button>
        </div>
      )}

      {over && (
        <div ref={resultRef} className={cn('fd-result', won ? 'won' : 'lost')} role="status">
          <span className="fd-result-rays" aria-hidden="true" />
          <div className="fd-result-head">
            <span className="fd-result-k">{mp ? `${mp.player.name} · ${LEVELS[puzzle.level].name}` : daily ? `Drive #${driveNumber()}` : `${LEVELS[puzzle.level].name} practice`}</span>
            <b className="fd-result-big">{won ? 'Touchdown!' : 'Turnover on downs'}</b>
            <span className="fd-result-sub">
              {mp
                ? `${found} ${found === 1 ? 'group' : 'groups'} · ${Math.max(0, 4 - mistakes)} ${4 - mistakes === 1 ? 'down' : 'downs'} left · ${found * 10 + Math.max(0, 4 - mistakes)} pts`
                : won
                  ? mistakes === 0
                    ? 'Clean drive: no flags'
                    : `${guesses.length} snaps · ${mistakes} ${mistakes === 1 ? 'flag' : 'flags'}`
                  : `${found} of 4 groups found`}
            </span>
          </div>
          <ol className="fd-chart" aria-label="Your snaps">
            {guesses.map((g, i) => {
              const hit = new Set(g.map((t) => groupOf.get(t))).size === 1;
              return (
                <li key={i} className={hit ? 'hit' : 'miss'}>
                  <span className="fd-chart-n">{i + 1}</span>
                  {g.map((t, j) => (
                    <i key={j} style={{ background: TIER_COLOR[puzzle.groups[groupOf.get(t)!].tier] }} />
                  ))}
                  <span className="fd-chart-r">{hit ? 'Huddle' : 'Flag'}</span>
                </li>
              );
            })}
          </ol>
          {puzzle.herrings.length > 0 && !mp && (
            <p className="fd-herring">
              <span>Red herring</span>
              {puzzle.herrings[0].cat.label}: {puzzle.herrings[0].members.slice(0, 4).map((t) => displayName(prepared.players[t].split(':')[1])).join(', ')}
            </p>
          )}
          {!mp && (
          <div className="fd-result-actions">
            <ArcadeButton tone="sky" onClick={share}>
              Share
            </ArcadeButton>
            <ArcadeButton tone="go" onClick={onNext} autoFocus>
              {daily ? 'Practice drive' : 'Next drive'} <span aria-hidden="true">▸</span>
            </ArcadeButton>
          </div>
          )}
        </div>
      )}
    </div>
  );
};

/** How many groups were found by play (the rest of a lost board was revealed). */
const countSolvedBeforeLoss = (guesses: number[][], puzzle: Puzzle) =>
  guesses.filter((g) => puzzle.groups.some((gr) => g.every((t) => gr.members.includes(t)))).length;

// ---------------------------------------------------------------- a found group: the huddle

const HuddleRow = ({ group, playerOf, fresh, missed }: { group: Group; playerOf: (i: number) => GamePlayer | undefined; fresh: boolean; missed: boolean }) => {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!fresh) return;
    void play(ref.current, [
      { transform: 'perspective(700px) rotateX(-84deg) translateY(-8px)', opacity: 0 },
      { transform: 'perspective(700px) rotateX(10deg)', opacity: 1, offset: 0.7 },
      { transform: 'perspective(700px) rotateX(0deg)', opacity: 1 },
    ], { duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' });
    const kids = ref.current?.querySelectorAll('.fd-mate');
    kids?.forEach((k, i) => play(k, [{ transform: 'translateY(10px) scale(0.85)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, delay: 260 + i * 70, easing: 'cubic-bezier(.2,.9,.3,1.3)', fill: 'backwards' }));
  }, [fresh]);
  const peek = (key: string) => (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    openPlayerPeek(key, e.clientX || r.left + r.width / 2, e.clientY || r.top + r.height / 2, { keyboard: e.detail === 0 });
  };
  return (
    <li ref={ref} className={cn('fd-huddle', missed && 'missed')} style={{ '--tc': TIER_COLOR[group.tier] } as CSSProperties}>
      <div className="fd-huddle-head">
        <span className="fd-huddle-tier">{TIER_NAME[group.tier]}</span>
        <b className="fd-huddle-label">{group.cat.label}</b>
      </div>
      <ul className="fd-huddle-mates">
        {group.members.map((t) => {
          const p = playerOf(t);
          if (!p) return null;
          const look = teamLook(p);
          const key = playerKey(p);
          return (
            <li key={t} className="fd-mate" style={look.vars}>
              <button type="button" onClick={peek(key)} aria-label={`${displayName(p.name)}, quick look`} data-player-key={key}>
                <span className="fd-mate-fig" aria-hidden="true">
                  <GameSprite player={p} kind="bust" size="s" hoverName={false} action={fresh ? 'celebrate' : 'idle'} />
                </span>
                <span className="fd-mate-name">{firstAndLast(displayName(p.name)).last}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </li>
  );
};

// ---------------------------------------------------------------- a card's portrait

/**
 * His head and shoulders (GameSprite's bust) when he has a sprite of his own. A player drawn as the silhouette (no face
 * art; never an invented face) wears the game's helmet in his club's shell and stripes instead, facemask on, at a
 * whole-pixel scale: at card size the blacked-out head read as a blob.
 */
const CardFace = ({ player, wide }: { player: GamePlayer; wide: boolean }) => {
  const sprites = useGameSprites();
  if (sprites?.regular && drawnAsSilhouette(sprites.nfl, `${player.position ?? ''}:${player.name}`))
    // no face art: his jersey (number and all) with the club helmet on, never an invented face
    return (
      <span className="fd-tile-suited">
        <GameSprite player={player} kind="bust" size={wide ? 'l' : 'm'} hoverName={false} />
        <GameSprite player={player} kind="helmet" size="s" hoverName={false} className="fd-tile-helmet" />
      </span>
    );
  return <GameSprite player={player} kind="bust" size={wide ? 'l' : 'm'} hoverName={false} />;
};

// ---------------------------------------------------------------- touchdown confetti, in the stadium's colours

const ClubConfetti = ({ fire, colors }: { fire: boolean; colors: string[] }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!fire || !c || still()) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    c.width = window.innerWidth;
    c.height = window.innerHeight;
    c.hidden = false;
    const bits = Array.from({ length: 160 }, () => ({
      x: Math.random() * c.width,
      y: -20 - Math.random() * c.height * 0.5,
      v: 2.5 + Math.random() * 4,
      s: 4 + Math.floor(Math.random() * 5),
      c: colors[Math.floor(Math.random() * colors.length)],
      d: Math.random() * 2 - 1,
    }));
    let frame = 0;
    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, c.width, c.height);
      bits.forEach((b) => {
        b.y += b.v;
        b.x += b.d;
        ctx.fillStyle = b.c;
        ctx.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);
      });
      if (++frame < 220) raf = requestAnimationFrame(draw);
      else c.hidden = true;
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      c.hidden = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fire]);
  return <canvas ref={ref} hidden style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 60 }} aria-hidden="true" />;
};

// ---------------------------------------------------------------- pixel icons

const FlagIcon = () => (
  <svg width="44" height="44" viewBox="0 0 22 22" shapeRendering="crispEdges">
    <path fill="#000" d="M5 2h12v1h1v10h-1v1H7v6H5z" opacity=".35" transform="translate(1 1)" />
    <path fill="#ffd400" d="M5 2h12v10H7v8H5z" />
    <path fill="#c9a400" d="M7 10h10v2H7z" />
    <path fill="#fff6b0" d="M7 3h2v1H7z" />
  </svg>
);

const BallIcon = () => (
  <svg width="24" height="16" viewBox="0 0 12 8" shapeRendering="crispEdges" aria-hidden="true">
    <path fill="#3a1d08" d="M3 0h6v1h2v2h1v2h-1v2H9v1H3V7H1V5H0V3h1V1h2z" />
    <path fill="#8a4a1c" d="M3 1h6v1h1v1h1v2h-1v1H9v1H3V6H2V5H1V3h1V2h1z" />
    <path fill="#f1f4ff" d="M4 3h4v1H4zM5 2h1v3H5zM7 2h1v3H7z" opacity=".9" />
  </svg>
);

/** The referee: white cap, striped shirt; his arms are their own groups so a signal can swing them. */
const RefIcon = () => (
  <svg className="fd-ref-svg" width="48" height="72" viewBox="0 0 16 24" shapeRendering="crispEdges" aria-hidden="true">
    <path fill="#000" opacity=".35" d="M4 23h8v1H4z" />
    <path fill="#f1f4ff" d="M5 1h6v2H5zM4 3h8v1H4z" />
    <path fill="#c68642" d="M5 4h6v4H5z" />
    <path fill="#1a1a1a" d="M6 5h1v1H6zM9 5h1v1H9z" />
    <path fill="#f1f4ff" d="M4 9h8v7H4z" />
    <path fill="#111" d="M5 9h1v7H5zM7 9h1v7H7zM9 9h1v7H9zM11 9h1v7h-1z" />
    <path fill="#e8e8e8" d="M4 16h8v3H4z" />
    <path fill="#111" d="M4 19h3v3H4zM9 19h3v3H9z" />
    <g className="fd-ref-arm l">
      <path fill="#f1f4ff" d="M2 9h2v4H2z" />
      <path fill="#111" d="M2 10h2v1H2zM2 12h2v1H2z" />
      <path fill="#c68642" d="M2 13h2v2H2z" />
    </g>
    <g className="fd-ref-arm r">
      <path fill="#f1f4ff" d="M12 9h2v4h-2z" />
      <path fill="#111" d="M12 10h2v1h-2zM12 12h2v1h-2z" />
      <path fill="#c68642" d="M12 13h2v2h-2z" />
    </g>
  </svg>
);

const ShuffleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="currentColor" d="M1 3h3v1h1v1h1v1H5V5H4V4H1zM11 2h1v1h1v1h1v1h-1v1h-1v1h-1V5H9v1H8v1H7V5h1V4h1V3h2zM1 12h3v-1h1v-1h1V9h1v1h1v1H7v1H6v1H5v1H1zM11 9h1v1h1v1h1v1h-1v1h-1v1h-1v-2H9v-1h2z" />
  </svg>
);

export default FourDowns;
