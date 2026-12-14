import { createPortal } from 'react-dom';
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';
import GameSprite from '@/components/GameSprite';
import { SpriteHit } from '@/components/game/spriteHit';
import { PodiumStage } from '@/components/season/NflSeasonExtras';
import ShareImageButton from '@/components/share/ShareImageButton';
import SharePosterFrame from '@/components/share/SharePosterFrame';
import PixelLoader from '@/components/ui/PixelLoader';
import { useCurrentClub } from '@/utils/club';
import { displayName, firstAndLast } from '@/utils/displayName';
import { reducedMotion } from '@/utils/motion';
import { ArcadeButton, Confetti } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { teamLook } from '../rosterKit';
import { loadGameStat, saveGameStat, type GamePlayer } from '../gameUtils';
import { BOARDS, CHANCES, boardsFor, dealBoard, type Bank, type Board, type Locker } from './bank';
import { useCaseBank } from './useCaseBank';
import './warroom.css';

/**
 * War Room: twelve sealed cases, each hiding a league player. Claim one, then read its scouting report, then take three steals: tap another
 * case and, seeing only its number, swap (both stay sealed) or keep (the case you passed on opens: the one you
 * missed out on). After the third, your case opens. Values are the arcade's own rating (the official OVR, or SZN).
 * Each player's scouting facts (bank.ts, rules over the data) appear only once he is revealed, as his report.
 */

type Phase = 'pick' | 'steal' | 'decide' | 'done';

interface Move {
  /** the case looked at */
  no: number;
  /** your case at the time */
  from: number;
  action: 'swap' | 'keep';
}

interface Game {
  id: number;
  board: Locker[];
  mine: number | null;
  moves: Move[];
  opened: number[];
  /** cases you swapped away (sealed until the end) */
  passed: number[];
  looking: number | null;
  phase: Phase;
}

interface Reveal {
  no: number;
  kind: 'missed' | 'final';
}

const BEST_KEY = 'warroom:best';
const BOARD_KEY = 'warroom:board';
const DOOR_OPEN = 'perspective(700px) rotateY(-82deg)';
const DOOR_SHUT = 'perspective(700px) rotateY(0deg)';
const pad2 = (n: number) => String(n).padStart(2, '0');
const BOARD_LABEL: Record<Board, string> = { ALL: 'All', QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OL: 'OL', DL: 'DL', LB: 'LB', DB: 'DB', K: 'K' };

/** Swings a case door open (Web Animations, transform only); null with reduced motion. */
const swingDoor = (door: Element | null, delay = 0) => {
  if (!door || reducedMotion()) return null;
  return (door as HTMLElement).animate(
    [
      { transform: DOOR_SHUT, offset: 0 },
      { transform: 'perspective(700px) rotateY(6deg)', offset: 0.18 },
      { transform: DOOR_OPEN, offset: 1 },
    ],
    { duration: 560, delay, easing: 'cubic-bezier(.2,.8,.25,1)', fill: 'both' },
  );
};

/** A small rattle on a case door (it's being picked up) */
const rattle = (el: Element | null) => {
  if (!el || reducedMotion()) return;
  (el as HTMLElement).animate(
    [{ transform: 'translateY(0) rotate(0deg)' }, { transform: 'translateY(-5px) rotate(-2deg)' }, { transform: 'translateY(-3px) rotate(2deg)' }, { transform: 'translateY(0) rotate(0deg)' }],
    { duration: 340, easing: 'ease-out' },
  );
};

const NamePlate = ({ p, small }: { p: GamePlayer; small?: boolean }) => {
  const { first, last } = firstAndLast(p.name);
  const look = teamLook(p);
  return (
    <span className={cn('wr-strip', small && 'sm')} style={look.vars}>
      {look.team && <img src={look.team.logoUrl} alt="" aria-hidden="true" loading="lazy" />}
      <span>
        <small>{first}</small>
        <b>{last}</b>
      </span>
    </span>
  );
};

/** A sealed case door: vents over a dark interior (no silhouette: the player stays hidden until a reveal), the number plate, a handle */
const Door = ({ no, tag, doorRef }: { no: number; tag?: ReactNode; doorRef?: Ref<HTMLSpanElement> }) => (
  <span ref={doorRef} className="wr-door" aria-hidden="true">
    <span className="wr-window" />
    <span className="wr-vents" />
    <span className="wr-plate">{pad2(no)}</span>
    <span className="wr-handle" />
    {tag}
  </span>
);

// ---------- one case on the wall ----------

type Mark = 'mine' | 'passed' | 'missed' | 'swapped' | null;
const MARK_LABEL: Record<Exclude<Mark, null>, string> = { mine: 'Yours', passed: 'Passed', missed: 'Missed', swapped: 'Swapped away' };

const CaseCell = ({
  l,
  open,
  mark,
  actionable,
  revealDelay,
  onTap,
  idx,
}: {
  l: Locker;
  open: boolean;
  mark: Mark;
  actionable: boolean;
  revealDelay: number;
  onTap: (l: Locker, el: HTMLElement) => void;
  idx: number;
}) => {
  const doorRef = useRef<HTMLSpanElement>(null);
  const wasOpen = useRef(open);
  // opened by the game (after a reveal, or the end): swing the door here, staggered
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const door = doorRef.current;
      if (door && !door.getAnimations().length) swingDoor(door, revealDelay);
    }
    wasOpen.current = open;
  }, [open, revealDelay]);

  const look = teamLook(l.player);
  const style = { ...(open ? look.vars : null), animationDelay: `${idx * 40}ms` } as CSSProperties;
  const tag = mark ? <span className={cn('wr-tag', mark)}>{MARK_LABEL[mark]}</span> : undefined;
  const cubby = (
    <span className="wr-cubby">
      <span className="wr-back" aria-hidden="true">
        {open && look.team && <img className="wr-back-logo" src={look.team.logoUrl} alt="" loading="lazy" />}
      </span>
      {open && (
        <>
          <span className="wr-flash" aria-hidden="true" style={{ animationDelay: `${revealDelay + 220}ms` }} />
          <span className="wr-fig in" style={{ animationDelay: `${revealDelay + 200}ms` }}>
            <SpriteHit k={l.key} name={l.player.name}>
              <GameSprite player={l.player} kind="figure" size="m" hoverName={false} />
            </SpriteHit>
          </span>
          <span className="wr-val in" style={{ animationDelay: `${revealDelay + 380}ms` }}>
            {l.value}
          </span>
        </>
      )}
      <Door no={l.no} doorRef={doorRef} tag={open ? undefined : tag} />
      {open && tag}
    </span>
  );
  return (
    <li className={cn('wr-case', open && 'is-open', mark && `m-${mark}`, actionable && 'can')} style={style} data-no={l.no}>
      {open ? (
        <div className="wr-case-in">
          {cubby}
          <NamePlate p={l.player} small />
        </div>
      ) : (
        <button
          type="button"
          className="wr-case-in"
          disabled={!actionable}
          onClick={(e: MouseEvent<HTMLButtonElement>) => onTap(l, e.currentTarget)}
          aria-label={`Case ${l.no}${mark ? `, ${MARK_LABEL[mark]}` : ''}`}
        >
          {cubby}
        </button>
      )}
    </li>
  );
};

// ---------- the big board: the ratings in play, struck as they open ----------

const BigBoard = ({ board, opened, mine }: { board: Locker[]; opened: Set<number>; mine: number | null }) => {
  const sorted = [...board].sort((a, b) => a.value - b.value);
  const half = Math.ceil(sorted.length / 2);
  const col = (ls: Locker[], hi: boolean) => (
    <ol className={cn('wr-col', hi && 'hi')}>
      {ls.map((l) => (
        <li key={l.no} className={cn(opened.has(l.no) && (l.no === mine ? 'got' : 'gone'))}>
          <span className="num">{l.value}</span>
          <i>{opened.has(l.no) ? l.player.position : ''}</i>
        </li>
      ))}
    </ol>
  );
  return (
    <div
      className="wr-board"
      role="img"
      aria-label={`Ratings still sealed: ${sorted
        .filter((l) => !opened.has(l.no))
        .map((l) => l.value)
        .join(', ')}`}
    >
      {col(sorted.slice(0, half), false)}
      {col(sorted.slice(half), true)}
    </div>
  );
};

/** The three steal chips on the floor: gold while unused, stamped S or K once spent */
const Chances = ({ moves }: { moves: Move[] }) => (
  <span className="wr-chances" role="img" aria-label={`${CHANCES - moves.length} of ${CHANCES} steals left`}>
    {Array.from({ length: CHANCES }, (_, i) => {
      const m = moves[i];
      return (
        <i key={i} className={cn(m && `used ${m.action}`)}>
          {m ? (m.action === 'swap' ? 'S' : 'K') : i + 1}
        </i>
      );
    })}
  </span>
);

// ---------- the reveal: a walkout under the lights ----------

const RevealStage = ({ l, kind, verdict, line, won, onDone }: { l: Locker; kind: Reveal['kind']; verdict?: string; line?: string; won?: boolean; onDone: () => void }) => {
  const look = teamLook(l.player);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  // choreography (Web Animations, transform and opacity): dark, the case, its door, beams, the walkout, the number, the name
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) return;
    const q = (s: string) => el.querySelector<HTMLElement>(s);
    const ease = 'cubic-bezier(.2,.9,.3,1)';
    const slow = kind === 'final' ? 500 : 0;
    const anims = [
      q('.wr-rv-dim')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: 'both' }),
      q('.wr-rv-panel')?.animate([{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 320, easing: ease, fill: 'both' }),
      // the final rattles before it opens
      kind === 'final'
        ? q('.wr-rv-door')?.animate(
            [{ transform: 'translateX(0)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
            { duration: 420, delay: 320, iterations: 1 },
          )
        : null,
      q('.wr-rv-door')?.animate(
        [{ transform: DOOR_SHUT }, { transform: 'perspective(700px) rotateY(8deg)', offset: 0.6 }, { transform: 'perspective(700px) rotateY(-95deg)' }],
        { duration: 900, delay: 380 + slow, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'both' },
      ),
      ...[...el.querySelectorAll<HTMLElement>('.wr-rv-beam')].map((b, i) => b.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 1050 + slow + i * 80, fill: 'both' })),
      q('.wr-rv-flash')?.animate([{ opacity: 0 }, { opacity: 0.9, offset: 0.25 }, { opacity: 0 }], { duration: 650, delay: 1100 + slow, fill: 'both' }),
      q('.wr-rv-fig')?.animate([{ opacity: 0, transform: 'translateY(40px) scale(0.8)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], {
        duration: 620,
        delay: 1150 + slow,
        easing: 'cubic-bezier(.2,.9,.3,1.25)',
        fill: 'both',
      }),
      q('.wr-rv-val')?.animate([{ opacity: 0, transform: 'scale(2.4) rotate(-8deg)' }, { opacity: 1, transform: 'scale(1) rotate(-4deg)' }], {
        duration: 420,
        delay: 1650 + slow,
        easing: 'cubic-bezier(.2,.9,.3,1.4)',
        fill: 'both',
      }),
      q('.wr-rv-name')?.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 380, delay: 1800 + slow, easing: ease, fill: 'both' }),
      ...[...el.querySelectorAll<HTMLElement>('.wr-rv-tail > *')].map((t, i) =>
        t.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 340, delay: 2050 + slow + i * 120, easing: ease, fill: 'both' }),
      ),
    ];
    return () => anims.forEach((a) => a?.cancel());
  }, [kind]);
  useEffect(() => {
    const t = window.setTimeout(() => btn.current?.focus({ preventScroll: true }), reducedMotion() ? 0 : 2400);
    return () => window.clearTimeout(t);
  }, []);
  const close = () => {
    const el = root.current;
    if (!el || reducedMotion()) return onDone();
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
    a.onfinish = () => startTransition(onDone);
  };
  return createPortal(
    <div ref={root} className={cn('arcade wr-rv', kind, won && 'won')} role="dialog" aria-modal="true" aria-label={kind === 'missed' ? 'The one you missed' : 'Your pick'}>
      <span className="wr-rv-dim" aria-hidden="true" />
      <div className="wr-rv-panel" style={look.vars}>
        <span className="wr-rv-kicker">{kind === 'missed' ? `Case ${pad2(l.no)} · you missed out on` : `Case ${pad2(l.no)} · your pick`}</span>
        <div className="wr-rv-stage">
          <span className="wr-rv-back" aria-hidden="true">
            {look.team && <img src={look.team.logoUrl} alt="" />}
          </span>
          <span className="wr-rv-beam l" aria-hidden="true" />
          <span className="wr-rv-beam r" aria-hidden="true" />
          <span className="wr-rv-flash" aria-hidden="true" />
          <span className="wr-rv-fig">
            <SpriteHit k={l.key} name={l.player.name}>
              <GameSprite player={l.player} kind="figure" size="l" hoverName={false} action={kind === 'final' && won ? 'celebrate' : 'idle'} />
            </SpriteHit>
          </span>
          <b className="wr-rv-val num">{l.value}</b>
          <span className="wr-rv-door" aria-hidden="true">
            <span className="wr-vents" />
            <span className="wr-plate">{pad2(l.no)}</span>
            <span className="wr-handle" />
          </span>
        </div>
        <span className="wr-rv-name">
          <NamePlate p={l.player} />
        </span>
        <div className="wr-rv-tail">
          {verdict && <b className={cn('wr-rv-verdict', won ? 'won' : 'lost')}>{verdict}</b>}
          {line && <span className="wr-rv-line">{line}</span>}
          <ul className="wr-rv-report" aria-label="Scouting report">
            {l.bullets.map((b) => (
              <li key={b.id}>{b.text}</li>
            ))}
          </ul>
          <ArcadeButton ref={btn} tone="go" onClick={close}>
            {kind === 'missed' ? 'Back to the board' : 'See the board'}
          </ArcadeButton>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** A sealed case and its scouting report (the player stays hidden) */
const CaseFacts = ({ l, label, className, lit }: { l: Locker; label: string; className?: string; lit?: boolean }) => (
  <div className={cn('wr-side', className)}>
    <span className={cn('wr-minicase', lit && 'lit')}>
      <b>{pad2(l.no)}</b>
      <i>{label}</i>
    </span>
    <ul className="wr-facts" aria-label={`Case ${l.no} scouting report`}>
      {l.bullets.map((b) => (
        <li key={b.id}>{b.text}</li>
      ))}
    </ul>
  </div>
);

/** Your case's report: on claiming it, or a tap on it later; slides down on close */
const ReportSheet = ({ l, claimed, onClose }: { l: Locker; claimed: boolean; onClose: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const close = () => {
    const el = ref.current;
    if (!el || reducedMotion()) return onClose();
    const a = el.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(110%)', opacity: 0 }], { duration: 240, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = () => startTransition(onClose);
  };
  return (
    <div ref={ref} className="wr-sheet report">
      <header className="wr-sheet-head">
        <span>{claimed ? `Case ${pad2(l.no)} claimed · scouting report` : `Your case ${pad2(l.no)} · scouting report`}</span>
      </header>
      <div className="wr-solo">
        <CaseFacts l={l} label="Yours" />
      </div>
      <div className="wr-sheet-act one">
        <ArcadeButton tone="go" onClick={close} autoFocus>
          {claimed ? 'Start stealing' : 'Back to the board'}
        </ArcadeButton>
      </div>
    </div>
  );
};

/** The decision sheet sits on the page body (the arcade section is transformed, which would pin a fixed sheet to it). */
const Portal = ({ children }: { children: ReactNode }) => createPortal(<div className="arcade wr-portal">{children}</div>, document.body);

// ---------- the game ----------

const WarRoom = ({ players, ovrMap }: { players: GamePlayer[]; ovrMap: Map<string, number> }) => {
  const bank = useCaseBank(players, ovrMap);
  const club = useCurrentClub() ?? 'Eagles';
  const [boardKind, setBoardKind] = useState<Board>(() => BOARDS[loadGameStat(BOARD_KEY, 0)] ?? 'ALL');
  const [game, setGame] = useState<Game | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [best, setBest] = useState(() => loadGameStat(BEST_KEY, -1));
  const [confetti, setConfetti] = useState<number | false>(false);
  // your case's scouting report, open over the wall (on claiming it, or a tap on it later)
  const [view, setView] = useState<{ no: number; claimed: boolean } | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const deal = useCallback((b: Bank, kind: Board) => {
    setReveal(null);
    setView(null);
    setGame({ id: Date.now(), board: dealBoard(b, 'scout', kind), mine: null, moves: [], opened: [], passed: [], looking: null, phase: 'pick' });
  }, []);

  useEffect(() => {
    if (!bank || game) return;
    // a saved board this pool can't deal (no kickers in it, say) falls back to ALL
    const kind = boardsFor(bank).includes(boardKind) ? boardKind : 'ALL';
    if (kind !== boardKind) setBoardKind(kind);
    deal(bank, kind);
  }, [bank, game, deal, boardKind]);

  const opened = useMemo(() => new Set(game?.opened ?? []), [game?.opened]);
  const boards = useMemo(() => (bank ? boardsFor(bank) : BOARDS), [bank]);

  if (!bank || !game)
    return (
      <div className="wr wr-loading">
        <PixelLoader label="Opening the war room" />
      </div>
    );

  const byNo = (n: number | null) => game.board.find((l) => l.no === n) ?? null;
  const mineL = byNo(game.mine);
  const lookL = byNo(game.looking);
  const done = game.phase === 'done';
  // everything you passed on: the cases you kept away from (missed) and the ones you swapped away
  const touched = game.moves
    .map((m) => (m.action === 'keep' ? m.no : m.from))
    .map(byNo)
    .filter((l): l is Locker => !!l);
  const bestTouched = touched.reduce<Locker | null>((a, l) => (!a || l.value > a.value ? l : a), null);
  const missedOpen = game.moves.filter((m) => m.action === 'keep' && opened.has(m.no)).map((m) => byNo(m.no)!);
  const bestMissed = missedOpen.reduce<Locker | null>((a, l) => (!a || l.value > a.value ? l : a), null);
  const shownPassed = done ? bestTouched : bestMissed;
  const won = !!mineL && (!bestTouched || mineL.value >= bestTouched.value);
  const rank = mineL ? [...game.board].sort((a, b) => b.value - a.value).findIndex((l) => l.no === mineL.no) + 1 : 0;
  const verdict = !mineL ? '' : rank === 1 ? 'Best on the board' : won ? 'Steal of the draft' : 'Left one on the table';
  const verdictLine = !mineL
    ? ''
    : bestTouched && !won
      ? `${displayName(bestTouched.player.name)} (${bestTouched.value}) got away. Yours ranks ${rank} of ${game.board.length}.`
      : `Ranks ${rank} of ${game.board.length}${bestTouched ? `, above all ${touched.length} you passed on` : ''}.`;

  const finish = (g: Game) => {
    setGame({ ...g, phase: 'steal' });
    setReveal({ no: g.mine!, kind: 'final' });
  };

  const tap = (l: Locker, el: HTMLElement) => {
    if (game.phase === 'pick') {
      rattle(el.querySelector('.wr-door'));
      startTransition(() => {
        setGame({ ...game, mine: l.no, phase: 'steal' });
        setView({ no: l.no, claimed: true });
      });
      return;
    }
    if (game.phase === 'steal' && !reveal && l.no === game.mine) {
      rattle(el.querySelector('.wr-door'));
      startTransition(() => setView({ no: l.no, claimed: false }));
      return;
    }
    if (game.phase !== 'steal' || reveal || l.no === game.mine || opened.has(l.no) || game.passed.includes(l.no)) return;
    rattle(el.querySelector('.wr-door'));
    requestAnimationFrame(() => startTransition(() => setGame({ ...game, looking: l.no, phase: 'decide' })));
  };

  const decide = (action: 'swap' | 'keep') => {
    if (!game.looking || !game.mine) return;
    const move: Move = { no: game.looking, from: game.mine, action };
    const last = game.moves.length + 1 >= CHANCES;
    const sheet = sheetRef.current;
    const apply = () => {
      if (action === 'swap') {
        const next: Game = { ...game, mine: game.looking, passed: [...game.passed, game.mine!], moves: [...game.moves, move], looking: null, phase: 'steal' };
        if (last) finish(next);
        else setGame(next);
      } else {
        setGame({ ...game, moves: [...game.moves, move], looking: null, phase: 'steal' });
        setReveal({ no: move.no, kind: 'missed' });
      }
    };
    if (sheet && !reducedMotion()) {
      // swap: the two cases trade places before the sheet drops; keep: yours lifts, then the sheet drops
      const a = sheet.querySelector<HTMLElement>('.wr-pair .a');
      const b = sheet.querySelector<HTMLElement>('.wr-pair .b');
      const dx = a && b ? b.getBoundingClientRect().left - a.getBoundingClientRect().left : 0;
      if (action === 'swap' && a && b) {
        a.animate([{ transform: 'translateX(0)' }, { transform: `translate(${dx / 2}px, -18px)` }, { transform: `translateX(${dx}px)` }], { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
        b.animate([{ transform: 'translateX(0)' }, { transform: `translate(${-dx / 2}px, 18px)` }, { transform: `translateX(${-dx}px)` }], { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
      } else if (a) a.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-10px) scale(1.06)' }, { transform: 'translateY(0)' }], { duration: 360, easing: 'ease-out' });
      const drop = sheet.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(110%)', opacity: 0 }], { duration: 260, delay: 400, easing: 'ease-in', fill: 'forwards' });
      drop.onfinish = () => startTransition(apply);
    } else apply();
  };

  const closeReveal = () => {
    if (!reveal) return;
    setReveal(null);
    if (reveal.kind === 'missed') {
      const next = { ...game, opened: [...game.opened, reveal.no] };
      setGame(next);
      // the door on the wall swings, then (after the third steal) your case comes up
      if (next.moves.length >= CHANCES) window.setTimeout(() => finish(next), reducedMotion() ? 0 : 900);
      return;
    }
    // the final: your case, then everything else, opens on the wall
    const all = game.board.map((l) => l.no);
    setGame({ ...game, phase: 'done', opened: [...game.opened, ...all.filter((n) => !game.opened.includes(n))] });
    if (mineL) {
      if (mineL.value > loadGameStat(BEST_KEY, -1)) {
        saveGameStat(BEST_KEY, mineL.value);
        setBest(mineL.value);
      }
      if (won) setConfetti(Date.now());
    }
  };

  const pickBoard = (b: Board) => {
    setBoardKind(b);
    saveGameStat(BOARD_KEY, BOARDS.indexOf(b));
    deal(bank, b);
  };

  const left = CHANCES - game.moves.length;
  const prompt =
    game.phase === 'pick'
      ? 'Claim your case'
      : done
        ? verdict
        : game.phase === 'decide'
          ? `Case ${pad2(game.looking ?? 0)}: swap or keep?`
          : left > 0
            ? `${left} steal${left === 1 ? '' : 's'} left`
            : 'Opening your case';
  const markOf = (l: Locker): Mark => {
    if (l.no === game.mine) return 'mine';
    if (game.moves.some((x) => x.no === l.no && x.action === 'keep')) return 'missed';
    if (game.passed.includes(l.no)) return done ? 'swapped' : 'passed';
    return null;
  };
  const revealL = reveal ? byNo(reveal.no) : null;

  return (
    <div className={cn('wr', `ph-${game.phase}`)}>
      <Confetti fire={confetti} />
      <HowToStrip
        id="warroom"
        steps={[
          <>Twelve sealed cases, each hiding a league player. Claim one.</>,
          <>Tap a case for its scouting report. Three steals: tap another case, then swap (both stay sealed) or keep (it opens: the one you missed).</>,
          <>After the third, your case opens. Beat everything you passed on.</>,
          <span className="wr-bankline">
            {bank.facts.length.toLocaleString('en-US')} scouting facts · {bank.templates} rules · {bank.pool.size.toLocaleString('en-US')} players
          </span>,
        ]}
      />

      <PodiumStage team={club} className="wr-stage">
        <div className="wr-head">
          <span className="wr-title">
            <i>Draft night</i>
            <b>War Room</b>
          </span>
          <span className="wr-pool">{boardKind === 'ALL' ? 'Big names + deep cuts' : `${BOARD_LABEL[boardKind]} board`}</span>
        </div>
        <div className={cn('wr-boards', boards.length % 2 ? 'odd' : 'even')} role="group" aria-label="Board" style={{ ['--n' as string]: boards.length }}>
          {boards.map((b) => (
            <button key={b} type="button" className={cn('wr-bchip', b === 'ALL' && 'all')} aria-pressed={b === boardKind} onClick={() => pickBoard(b)}>
              {BOARD_LABEL[b]}
            </button>
          ))}
        </div>
        <BigBoard board={game.board} opened={opened} mine={done ? game.mine : null} />
        <div className="wr-floor">
          <div className="wr-mine">
            {mineL && done ? (
              <>
                <SpriteHit k={mineL.key} name={mineL.player.name}>
                  <GameSprite player={mineL.player} kind="figure" size="m" hoverName={false} action={won ? 'celebrate' : 'idle'} />
                </SpriteHit>
                <NamePlate p={mineL.player} small />
              </>
            ) : (
              <span className={cn('wr-minicase', !mineL && 'empty')}>
                <b>{mineL ? pad2(mineL.no) : '?'}</b>
              </span>
            )}
            <span className="wr-floor-k">Your case</span>
          </div>
          <div className="wr-prompt" aria-live="polite">
            <b className={cn(done && (won ? 'won' : 'lost'))}>{prompt}</b>
            {done ? <span>{verdictLine}</span> : <Chances moves={game.moves} />}
          </div>
          <div className="wr-phone">
            {shownPassed ? (
              <>
                <SpriteHit k={shownPassed.key} name={shownPassed.player.name}>
                  <GameSprite player={shownPassed.player} kind="figure" size="m" hoverName={false} flip />
                </SpriteHit>
                <NamePlate p={shownPassed.player} small />
                <span className="wr-floor-k">Best passed · {shownPassed.value}</span>
              </>
            ) : (
              <>
                <span className="wr-minicase empty">
                  <b>?</b>
                </span>
                <span className="wr-floor-k">Passed on</span>
              </>
            )}
          </div>
        </div>
      </PodiumStage>

      {done && mineL && (
        <div className="wr-end">
          <ArcadeButton tone="go" onClick={() => deal(bank, boardKind)}>
            New draft
          </ArcadeButton>
          <ShareImageButton
            shareKey={`warroom-${game.id}`}
            fileName={`war-room-${mineL.value}.png`}
            title="War Room"
            label="Share"
            eager={false}
            poster={() => (
              <SharePosterFrame width={360}>
                <div className="wr-poster">
                  <span className="wr-title">
                    <i>Draft night · {BOARD_LABEL[boardKind]}</i>
                    <b>War Room</b>
                  </span>
                  <span className="wr-poster-verdict">{verdict}</span>
                  <span className="wr-poster-fig">
                    <GameSprite player={mineL.player} kind="figure" size="l" hoverName={false} />
                  </span>
                  <NamePlate p={mineL.player} />
                  <b className="wr-poster-val num">{mineL.value}</b>
                  <span className="wr-poster-line">
                    {game.moves.map((m) => (m.action === 'swap' ? 'Swap' : 'Keep')).join(' · ')}
                    {bestTouched ? ` · best passed ${bestTouched.value}` : ''}
                  </span>
                </div>
              </SharePosterFrame>
            )}
          />
          {best >= 0 && (
            <span className="wr-best">
              Best pick <b className="num">{best}</b>
            </span>
          )}
        </div>
      )}

      {game.moves.length > 0 && (
        <ol className="wr-ledger" aria-label="Your steals">
          {game.moves.map((m, i) => {
            const away = byNo(m.action === 'keep' ? m.no : m.from)!;
            const shown = opened.has(away.no);
            return (
              <li key={i} className={cn(m.action, shown && 'shown')} style={shown ? teamLook(away.player).vars : undefined}>
                <i>{m.action === 'swap' ? `Swap ${pad2(m.from)}→${pad2(m.no)}` : `Keep · ${pad2(m.no)} opened`}</i>
                <span>{shown ? displayName(away.player.name) : `Case ${pad2(away.no)} sealed`}</span>
                <b className="num">{shown ? away.value : '??'}</b>
              </li>
            );
          })}
        </ol>
      )}

      <ol className="wr-wall" aria-label="Cases">
        {game.board.map((l, i) => {
          const isOpen = opened.has(l.no);
          const actionable = game.phase === 'pick' || (game.phase === 'steal' && !reveal && !view && !isOpen && !game.passed.includes(l.no));
          return (
            <CaseCell
              key={`${game.id}-${l.no}`}
              l={l}
              idx={i}
              open={isOpen}
              mark={markOf(l)}
              actionable={actionable}
              revealDelay={done ? (l.no === game.mine ? 0 : 200 + i * 80) : 0}
              onTap={tap}
            />
          );
        })}
      </ol>

      {game.phase === 'decide' && mineL && lookL && (
        <Portal>
          <div className="wr-sheet-wrap" role="dialog" aria-modal="false" aria-label="Swap or keep">
            <div ref={sheetRef} className="wr-sheet">
              <header className="wr-sheet-head">
                <span>
                  Steal {game.moves.length + 1} of {CHANCES} · scouting reports
                </span>
              </header>
              <div className="wr-pair">
                <CaseFacts l={mineL} label="Yours" className="a" />
                <span className="wr-vs">or</span>
                <CaseFacts l={lookL} label="Steal" className="b" lit />
              </div>
              <div className="wr-sheet-act">
                <ArcadeButton tone="sky" onClick={() => decide('swap')}>
                  Swap to {pad2(lookL.no)}
                </ArcadeButton>
                <ArcadeButton tone="go" onClick={() => decide('keep')}>
                  Keep {pad2(mineL.no)}
                </ArcadeButton>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {view && byNo(view.no) && game.phase !== 'decide' && (
        <Portal>
          <div className="wr-sheet-wrap" role="dialog" aria-modal="false" aria-label="Your case">
            <ReportSheet
              l={byNo(view.no)!}
              claimed={view.claimed}
              onClose={() => setView(null)}
            />
          </div>
        </Portal>
      )}

      {reveal && revealL && (
        <RevealStage
          key={`${game.id}-${reveal.no}-${reveal.kind}`}
          l={revealL}
          kind={reveal.kind}
          won={reveal.kind === 'final' ? won : undefined}
          verdict={reveal.kind === 'final' ? verdict : undefined}
          line={reveal.kind === 'final' ? verdictLine : `Your case ${pad2(game.mine ?? 0)} stays sealed.`}
          onDone={closeReveal}
        />
      )}
    </div>
  );
};

export default WarRoom;
