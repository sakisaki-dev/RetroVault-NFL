import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { cn } from '@/lib/utils';
import { dataJson } from '@/utils/dataStore';
import { displayName, firstAndLast } from '@/utils/displayName';
import { awardPack } from '@/utils/collection';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import GameSprite from '../../GameSprite';
import { ArcadeButton } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { loadGameStat, playerKey, saveGameStat, useGamePlayers, type GamePlayer } from '../gameUtils';
import { teamLook } from '../rosterKit';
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

const FourDowns = ({ players }: { players: GamePlayer[] }) => {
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

  const pool = mode === 'daily' ? everyone : players;
  const byKey = useMemo(() => new Map(pool.filter((p) => !p.isRealLegend).map((p) => [playerKey(p), p])), [pool]);
  const prepared = useMemo(() => (bank ? prepare(bank, (k) => byKey.has(k)) : null), [bank, byKey]);
  const day = useMemo(() => dayKey(), []);
  const puzzle = useMemo(() => {
    if (!prepared) return null;
    if (mode === 'daily') return dailyPuzzle(prepared, day);
    for (let k = 0; k < 6; k++) {
      const pz = makePuzzle(prepared, level, hashSeed(`practice:${deal}:${k}`));
      if (pz) return pz;
    }
    return null;
  }, [prepared, mode, level, deal, day]);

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
        daily={mode === 'daily'}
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

const Drive = ({ puzzle, prepared, byKey, daily, onNext }: { puzzle: Puzzle; prepared: Prepared; byKey: Map<string, GamePlayer>; daily: boolean; onNext: () => void }) => {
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
  const stageRef = useRef<HTMLDivElement>(null);
  const flagRef = useRef<HTMLSpanElement>(null);
  const downRef = useRef<HTMLElement>(null);
  const huddlesRef = useRef<HTMLOListElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const won = solved.length === 4 && mistakes < 4;
  const lost = mistakes >= 4;
  const over = won || (lost && !revealing && solved.length === 4);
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
    const streak = won ? loadGameStat(STREAK_KEY) + 1 : 0;
    saveGameStat(STREAK_KEY, streak);
    if (streak > loadGameStat(BEST_KEY, -1)) saveGameStat(BEST_KEY, streak);
    if (won && daily) awardPack('standard', `Four Downs, drive #${driveNumber()}`, { once: puzzle });
    window.setTimeout(() => resultRef.current?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' }), 120);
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
  const flyOut = (tiles: number[]) => {
    const target = huddlesRef.current?.getBoundingClientRect();
    return Promise.all(
      tiles.map((t, i) => {
        const el = tileEls.current.get(t);
        if (!el) return Promise.resolve();
        const r = el.getBoundingClientRect();
        const dx = target ? Math.round(target.left + target.width / 2 - (r.left + r.width / 2)) : 0;
        const dy = target ? Math.round(target.bottom - r.top - r.height / 2) : -120;
        return play(
          el,
          [
            { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
            { transform: 'translate(0px, -14px) scale(1.08)', opacity: 1, offset: 0.28 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0 },
          ],
          { duration: 560, delay: i * 55, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' },
        );
      }),
    );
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
    if (gi >= 0) {
      setBusy(true);
      // motion first, the render after it
      void punch(stageRef.current);
      flyOut(guess).then(() => {
        startTransition(() => {
          setGuesses((g) => [...g, guess]);
          setSolved((s) => [...s, gi]);
          setFresh(gi);
          setSel([]);
          setBusy(false);
          const done = solved.length + 1 === 4;
          setNote({ text: done ? 'Touchdown!' : `Huddle up: ${puzzle.groups[gi].cat.label}`, tone: 'good' });
        });
      });
      return;
    }
    // a miss: the tiles shake, a flag flies, the down marker turns
    const near = puzzle.groups.some((g, i) => !solved.includes(i) && guess.filter((t) => g.members.includes(t)).length === 3);
    const next = mistakes + 1;
    setBusy(true);
    guess.forEach((t) => play(tileEls.current.get(t), [0, -8, 8, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 380, easing: 'ease-out' }));
    void play(flagRef.current, [
      { transform: 'translate(-120px, -160px) rotate(-260deg) scale(0.6)', opacity: 0 },
      { transform: 'translate(0px, 0px) rotate(12deg) scale(1)', opacity: 1, offset: 0.45 },
      { transform: 'translate(0px, 0px) rotate(12deg) scale(1)', opacity: 1, offset: 0.85 },
      { transform: 'translate(0px, 6px) rotate(12deg) scale(1)', opacity: 0 },
    ], { duration: 1300, easing: 'cubic-bezier(.2,.7,.3,1)' });
    void play(downRef.current, [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: 420, easing: 'ease-in-out' });
    window.setTimeout(() => {
      startTransition(() => {
        setGuesses((g) => [...g, guess]);
        setMistakes(next);
        setBusy(false);
        if (next >= 4) {
          setSel([]);
          setNote({ text: 'Turnover on downs', tone: 'bad' });
        } else setNote({ text: near ? `One off. ${DOWNS[next]} down.` : `Flag on the play. ${DOWNS[next]} down.`, tone: near ? 'warn' : 'bad' });
      });
    }, 400);
  };

  // Turnover: the groups still on the field are shown one at a time
  useEffect(() => {
    if (!lost || solved.length === 4) return;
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
    <div className={cn('fd-drive', over && (won ? 'is-won' : 'is-lost'))}>
      <ClubConfetti fire={won && !counted0.current} colors={confettiColors} />
      <div className="fd-stage nsx-stage" ref={stageRef} style={{ ['--nsx-tint' as string]: tint }}>
        <div className={cn('nsx-stage__crowd', art.crowd && 'nsx-stage__crowd--art')} style={art.crowd ? { backgroundImage: `url(${art.crowd})` } : undefined} aria-hidden="true" />
        {art.stands && <div className="nsx-stage__stands" style={{ backgroundImage: `url(${art.stands})` }} aria-hidden="true" />}
        <span className="nsx-stage__beam nsx-stage__beam--l" aria-hidden="true" />
        <span className="nsx-stage__beam nsx-stage__beam--r" aria-hidden="true" />

        {/* the scoreboard: drive, the board's name and its ticker, down and distance */}
        <div className="fd-board" role="group" aria-label="Scoreboard">
          <div className="fd-board-cell">
            <i>{daily ? 'Drive' : 'Level'}</i>
            <b>{daily ? `#${driveNumber()}` : LEVELS[puzzle.level].name}</b>
          </div>
          <div className="fd-board-mid">
            <span className="fd-led" aria-hidden="true">
              Four Downs
            </span>
            <span className={cn('fd-ticker', note.tone)} role="status" aria-live="polite">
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

        <div className={cn('fd-field', art.turf && 'has-art')} style={art.turf ? { backgroundImage: `url(${art.turf})` } : undefined}>
          <span className="fd-flag" ref={flagRef} aria-hidden="true">
            <FlagIcon />
          </span>
          <ol className="fd-huddles" ref={huddlesRef} aria-label="Groups found">
            {solved.map((gi, n) => (
              <HuddleRow key={gi} group={puzzle.groups[gi]} playerOf={playerOf} fresh={fresh === gi} missed={lost && n >= found} />
            ))}
          </ol>
          {left.length > 0 && (
            <div className="fd-grid" role="group" aria-label="Players">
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
                    <span className="fd-tile-chalk" aria-hidden="true" />
                    <span className="fd-tile-fig" aria-hidden="true">
                      <GameSprite player={p} kind="figure" size="s" hoverName={false} />
                    </span>
                    <span className="fd-tile-plate">
                      <small>{first}</small>
                      <span>{last}</span>
                    </span>
                    <span className="fd-tile-pos" aria-hidden="true">
                      {p.position}
                    </span>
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
            <span className="fd-result-k">{daily ? `Drive #${driveNumber()}` : `${LEVELS[puzzle.level].name} practice`}</span>
            <b className="fd-result-big">{won ? 'Touchdown!' : 'Turnover on downs'}</b>
            <span className="fd-result-sub">{won ? (mistakes === 0 ? 'Clean drive: no flags' : `${guesses.length} snaps · ${mistakes} ${mistakes === 1 ? 'flag' : 'flags'}`) : `${found} of 4 groups found`}</span>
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
          {puzzle.herrings.length > 0 && (
            <p className="fd-herring">
              <span>Red herring</span>
              {puzzle.herrings[0].cat.label}: {puzzle.herrings[0].members.slice(0, 4).map((t) => displayName(prepared.players[t].split(':')[1])).join(', ')}
            </p>
          )}
          <div className="fd-result-actions">
            <ArcadeButton tone="sky" onClick={share}>
              Share
            </ArcadeButton>
            <ArcadeButton tone="go" onClick={onNext} autoFocus>
              {daily ? 'Practice drive' : 'Next drive'} <span aria-hidden="true">▸</span>
            </ArcadeButton>
          </div>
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

const ShuffleIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="currentColor" d="M1 3h3v1h1v1h1v1H5V5H4V4H1zM11 2h1v1h1v1h1v1h-1v1h-1v1h-1V5H9v1H8v1H7V5h1V4h1V3h2zM1 12h3v-1h1v-1h1V9h1v1h1v1H7v1H6v1H5v1H1zM11 9h1v1h1v1h1v1h-1v1h-1v1h-1v-2H9v-1h2z" />
  </svg>
);

export default FourDowns;
