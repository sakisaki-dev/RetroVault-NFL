import { createPortal } from 'react-dom';
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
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
import { ArcadeButton, ChipGroup, Confetti } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { teamLook } from '../rosterKit';
import { loadGameStat, saveGameStat, type GamePlayer } from '../gameUtils';
import { ROUNDS, dealBoard, offerPlayer, offerTarget, type Bank, type Locker, type Mode } from './bank';
import { useCaseBank } from './useCaseBank';
import './warroom.css';

/**
 * War Room: twelve sealed lockers, each hiding a league player behind a few scouting facts. Claim one as your
 * franchise pick, open the rest in rounds, and after each round the front office calls with a trade: a real league
 * player whose value tracks what is still sealed. Take the trade or keep going; with two lockers left, keep yours or
 * swap. Values are the arcade's own rating (the official OVR, or SZN). Facts come from bank.ts (rules over the data).
 */

type Phase = 'pick' | 'open' | 'call' | 'final' | 'done';

interface Offer {
  key: string;
  player: GamePlayer;
  value: number;
  round: number;
}

interface Game {
  id: number;
  mode: Mode;
  board: Locker[];
  mine: number | null;
  opened: number[];
  round: number;
  phase: Phase;
  offers: Offer[];
  deal: Offer | null;
  swapped: boolean;
}

const BEST_KEY = 'warroom:best';
const MODE_KEY = 'warroom:blind';
const DOOR_OPEN = 'perspective(700px) rotateY(-82deg)';
const DOOR_SHUT = 'perspective(700px) rotateY(0deg)';

const cumulative = (round: number) => ROUNDS.slice(0, round + 1).reduce((a, b) => a + b, 0);
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Swings a locker door open (Web Animations, transform only); returns the animation or null with reduced motion. */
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

// ---------- one locker ----------

const LockerCell = ({
  l,
  open,
  mine,
  actionable,
  revealDelay,
  onTap,
  idx,
}: {
  l: Locker;
  open: boolean;
  mine: boolean;
  actionable: boolean;
  revealDelay: number;
  onTap: (l: Locker, door: HTMLElement | null) => void;
  idx: number;
}) => {
  const doorRef = useRef<HTMLSpanElement>(null);
  const wasOpen = useRef(open);
  // opened without a tap (the end of the game): swing the door here, staggered
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      const door = doorRef.current;
      if (door && !door.getAnimations().length) swingDoor(door, revealDelay);
    }
    wasOpen.current = open;
  }, [open, revealDelay]);

  const look = teamLook(l.player);
  const style = {
    ...(open ? look.vars : null),
    animationDelay: `${idx * 45}ms`,
  } as CSSProperties;
  const cubby = (
    <span className="wr-cubby">
      <span className="wr-back" aria-hidden="true">
        {open && look.team && <img className="wr-back-logo" src={look.team.logoUrl} alt="" loading="lazy" />}
      </span>
      {open ? (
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
      ) : null}
      <span ref={doorRef} className="wr-door" aria-hidden="true">
        <span className="wr-window">
          <span className="wr-fig wr-shadow">
            <GameSprite player={l.player} kind="figure" size="m" hoverName={false} />
          </span>
        </span>
        <span className="wr-vents" />
        <span className="wr-plate">{pad2(l.no)}</span>
        <span className="wr-handle" />
        {mine && <span className="wr-yours">Yours</span>}
      </span>
    </span>
  );
  const tags = (
    <ul className="wr-tags">
      {l.bullets.map((b) => (
        <li key={b.id} className={`t${b.tier}`}>
          {b.text}
        </li>
      ))}
    </ul>
  );
  return (
    <li className={cn('wr-locker', open && 'is-open', mine && 'is-mine', actionable && 'can')} style={style}>
      {open ? (
        <div className="wr-locker-in">
          {cubby}
          <NamePlate p={l.player} small />
          {tags}
        </div>
      ) : (
        <button
          type="button"
          className="wr-locker-in"
          disabled={!actionable}
          onClick={(e: MouseEvent<HTMLButtonElement>) => onTap(l, e.currentTarget.querySelector('.wr-door'))}
          aria-label={`Locker ${l.no}${mine ? ', yours' : ''}: ${l.bullets.map((b) => b.text).join('; ')}`}
        >
          {cubby}
          {tags}
        </button>
      )}
    </li>
  );
};

// ---------- the big board (the values still in play) ----------

const BigBoard = ({ board, opened }: { board: Locker[]; opened: Set<number> }) => {
  const sorted = [...board].sort((a, b) => a.value - b.value);
  const half = Math.ceil(sorted.length / 2);
  const col = (ls: Locker[], hi: boolean) => (
    <ol className={cn('wr-col', hi && 'hi')}>
      {ls.map((l) => (
        <li key={l.no} className={cn(opened.has(l.no) && 'gone')}>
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
      aria-label={`Values still sealed: ${sorted
        .filter((l) => !opened.has(l.no))
        .map((l) => l.value)
        .join(', ')}`}
    >
      {col(sorted.slice(0, half), false)}
      {col(sorted.slice(half), true)}
    </div>
  );
};

// ---------- the game ----------

const WarRoom = ({ players, ovrMap }: { players: GamePlayer[]; ovrMap: Map<string, number> }) => {
  const bank = useCaseBank(players, ovrMap);
  const club = useCurrentClub() ?? 'Eagles';
  const [mode, setMode] = useState<Mode>(() => (loadGameStat(MODE_KEY, 0) ? 'blind' : 'scout'));
  const [game, setGame] = useState<Game | null>(null);
  const [best, setBest] = useState(() => loadGameStat(BEST_KEY, -1));
  const [confetti, setConfetti] = useState<number | false>(false);
  const [ring, setRing] = useState(false);
  const timer = useRef(0);
  const sheetRef = useRef<HTMLDivElement>(null);

  const deal = useCallback((b: Bank, m: Mode, id = Date.now()) => {
    const board = dealBoard(b, m);
    setGame({
      id,
      mode: m,
      board,
      mine: null,
      opened: [],
      round: 0,
      phase: 'pick',
      offers: [],
      deal: null,
      swapped: false,
    });
  }, []);

  useEffect(() => {
    if (bank && !game) deal(bank, mode);
  }, [bank, game, deal, mode]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const opened = useMemo(() => new Set(game?.opened ?? []), [game?.opened]);

  const finish = useCallback((g: Game): Game => {
    const all = g.board.map((l) => l.no);
    const done: Game = {
      ...g,
      phase: 'done',
      opened: [...g.opened, ...all.filter((n) => !g.opened.includes(n))],
    };
    const mineL = g.board.find((l) => l.no === g.mine)!;
    const score = g.deal ? g.deal.value : mineL.value;
    const prev = loadGameStat(BEST_KEY, -1);
    if (score > prev) {
      saveGameStat(BEST_KEY, score);
      setBest(score);
    }
    const won = g.deal ? g.deal.value >= mineL.value : mineL.value >= Math.max(0, ...g.offers.map((o) => o.value));
    if (won) setConfetti(Date.now());
    return done;
  }, []);

  const call = useCallback(
    (g: Game): Game => {
      if (!bank) return g;
      const sealed = g.board.filter((l) => !g.opened.includes(l.no)).map((l) => l.value);
      const exclude = new Set([...g.board.map((l) => l.key), ...g.offers.map((o) => o.key)]);
      const o = offerPlayer(bank, offerTarget(sealed, g.round, bank.floor), exclude);
      if (!o)
        return {
          ...g,
          phase: g.round + 1 >= ROUNDS.length ? 'final' : 'open',
          round: g.round + 1,
        };
      return {
        ...g,
        phase: 'call',
        offers: [...g.offers, { ...o, round: g.round }],
      };
    },
    [bank],
  );

  const tap = (l: Locker, door: HTMLElement | null) => {
    if (!game) return;
    if (game.phase === 'pick') {
      // claim: a small lift on the door, then the state
      if (door && !reducedMotion())
        door.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-4px) scale(1.04)' }, { transform: 'translateY(0) scale(1)' }], {
          duration: 320,
          easing: 'ease-out',
        });
      startTransition(() => setGame({ ...game, mine: l.no, phase: 'open' }));
      return;
    }
    if (game.phase !== 'open' || l.no === game.mine || opened.has(l.no)) return;
    // the door starts swinging in this frame; React's render follows a frame later
    swingDoor(door);
    const next: Game = { ...game, opened: [...game.opened, l.no] };
    const roundDone = next.opened.length >= cumulative(game.round);
    requestAnimationFrame(() =>
      startTransition(() => {
        setGame(roundDone ? { ...next, phase: 'call' } : next);
      }),
    );
    if (roundDone) {
      window.clearTimeout(timer.current);
      // let the reveal land, then the phone rings
      setRing(false);
      timer.current = window.setTimeout(
        () => {
          setGame((g) => (g && g.id === next.id ? call({ ...next }) : g));
          setRing(true);
        },
        reducedMotion() ? 0 : 1100,
      );
    }
  };

  const takeDeal = () => {
    if (!game) return;
    const offer = game.offers[game.offers.length - 1];
    setGame(finish({ ...game, deal: offer }));
  };

  const noDeal = () => {
    if (!game) return;
    const round = game.round + 1;
    const sheet = sheetRef.current;
    const go = () => setGame((g) => (g ? { ...g, round, phase: round >= ROUNDS.length ? 'final' : 'open' } : g));
    if (sheet && !reducedMotion()) {
      const a = sheet.animate(
        [
          { transform: 'translateY(0)', opacity: 1 },
          { transform: 'translateY(110%)', opacity: 0 },
        ],
        { duration: 260, easing: 'ease-in', fill: 'forwards' },
      );
      a.onfinish = () => startTransition(go);
    } else go();
  };

  const settle = (swap: boolean) => {
    if (!game) return;
    const other = game.board.find((l) => l.no !== game.mine && !opened.has(l.no));
    setGame(
      finish({
        ...game,
        mine: swap && other ? other.no : game.mine,
        swapped: swap,
      }),
    );
  };

  const newDraft = (m = mode) => {
    window.clearTimeout(timer.current);
    if (bank) deal(bank, m);
  };

  const pickMode = (m: Mode) => {
    setMode(m);
    saveGameStat(MODE_KEY, m === 'blind' ? 1 : 0);
    if (game && (game.phase === 'pick' || game.phase === 'done')) newDraft(m);
  };

  if (!bank || !game)
    return (
      <div className="wr wr-loading">
        <PixelLoader label="Opening the war room" />
      </div>
    );

  const mineL = game.board.find((l) => l.no === game.mine) ?? null;
  const lastOffer = game.offers[game.offers.length - 1] ?? null;
  // this round's offer; null while the line rings
  const liveOffer = game.phase === 'call' && lastOffer?.round === game.round ? lastOffer : null;
  const left = game.phase === 'open' ? cumulative(game.round) - game.opened.length : 0;
  const sealed = game.board.filter((l) => !opened.has(l.no));
  const sealedAvg = sealed.length ? Math.round(sealed.reduce((a, l) => a + l.value, 0) / sealed.length) : 0;
  const other = game.board.find((l) => l.no !== game.mine && !opened.has(l.no)) ?? null;
  const passed = game.offers.filter((o) => o !== game.deal);
  const bestPassed = passed.reduce<Offer | null>((a, o) => (!a || o.value > a.value ? o : a), null);
  const done = game.phase === 'done';
  const result =
    done && mineL
      ? game.deal
        ? game.deal
        : {
            key: mineL.key,
            player: mineL.player,
            value: mineL.value,
            round: -1,
          }
      : null;
  const won = done && mineL ? (game.deal ? game.deal.value >= mineL.value : mineL.value >= (bestPassed?.value ?? 0)) : false;
  const verdict = !done || !mineL ? null : game.deal ? (won ? 'Sold high' : 'Sold low') : won ? 'Bet on yourself' : 'Should have dealt';
  const verdictLine =
    !done || !mineL
      ? null
      : game.deal
        ? `Your locker held ${displayName(mineL.player.name)}, ${mineL.value}.`
        : `${game.swapped ? 'Swapped at the end' : 'Held to the end'}${bestPassed ? ` · best offer passed ${bestPassed.value}` : ''}.`;
  const prompt =
    game.phase === 'pick'
      ? 'Claim your locker'
      : game.phase === 'open'
        ? `Open ${left} locker${left === 1 ? '' : 's'}`
        : game.phase === 'call'
          ? liveOffer
            ? 'The front office is calling'
            : 'Line ringing…'
          : game.phase === 'final'
            ? 'Two left. Keep or swap?'
            : verdict;

  const factCount = bank.facts.length;

  return (
    <div className={cn('wr', `ph-${game.phase}`)}>
      <Confetti fire={confetti} />
      <HowToStrip
        id="warroom"
        steps={[
          <>Twelve lockers, each hiding a league player behind scouting facts. Claim one as yours.</>,
          <>Open the rest in rounds. After each, the front office offers a real player worth about what's still sealed.</>,
          <>Take the trade or keep going. Two left: keep yours or swap.</>,
          <span className="wr-bankline">
            {factCount.toLocaleString('en-US')} facts · {bank.templates} rules · {bank.pool.size.toLocaleString('en-US')} players
          </span>,
        ]}
      />

      <PodiumStage team={club} className="wr-stage">
        <div className="wr-head">
          <span className="wr-title">
            <i>Draft night</i>
            <b>War Room</b>
          </span>
          <ChipGroup
            value={mode}
            onChange={(v) => pickMode(v as Mode)}
            options={[
              {
                value: 'scout',
                label: 'Scout',
                title: 'Three facts per locker',
              },
              {
                value: 'blind',
                label: 'Blind',
                title: 'Two harder facts per locker',
              },
            ]}
            label="Difficulty"
          />
        </div>
        <BigBoard board={game.board} opened={opened} />
        <div className="wr-floor">
          <div className="wr-mine">
            {mineL && done ? (
              <>
                <SpriteHit k={mineL.key} name={mineL.player.name}>
                  <GameSprite player={mineL.player} kind="figure" size="m" hoverName={false} action={won && !game.deal ? 'celebrate' : 'idle'} />
                </SpriteHit>
                <NamePlate p={mineL.player} small />
              </>
            ) : (
              <span className={cn('wr-minicase', !mineL && 'empty')}>
                {mineL ? (
                  <>
                    <span className="wr-shadow">
                      <GameSprite player={mineL.player} kind="figure" size="s" hoverName={false} />
                    </span>
                    <b>{pad2(mineL.no)}</b>
                  </>
                ) : (
                  <b>?</b>
                )}
              </span>
            )}
            <span className="wr-floor-k">{game.swapped ? 'Swapped in' : 'Your locker'}</span>
          </div>
          <div className="wr-prompt" aria-live="polite">
            <b className={cn(done && (won ? 'won' : 'lost'))}>{prompt}</b>
            {game.phase !== 'pick' && !done && <span className="num">Sealed avg {sealedAvg}</span>}
            {done && verdictLine && <span>{verdictLine}</span>}
            <span className="wr-pips" aria-label={`Round ${Math.min(game.round + 1, ROUNDS.length)} of ${ROUNDS.length}`}>
              {ROUNDS.map((_, i) => (
                <i key={i} className={cn(i < game.round && 'done', i === game.round && !done && 'now')} />
              ))}
            </span>
          </div>
          <div className="wr-phone">
            {lastOffer && !(game.phase === 'call' && !done) ? (
              <>
                <SpriteHit k={(game.deal ?? lastOffer).key} name={(game.deal ?? lastOffer).player.name}>
                  <GameSprite
                    player={(game.deal ?? lastOffer).player}
                    kind="figure"
                    size="m"
                    hoverName={false}
                    flip
                    action={game.deal && won ? 'celebrate' : 'idle'}
                  />
                </SpriteHit>
                <NamePlate p={(game.deal ?? lastOffer).player} small />
                <span className="wr-floor-k">{game.deal ? 'Traded for' : `Passed · ${lastOffer.value}`}</span>
              </>
            ) : (
              <>
                <PhoneIcon ringing={game.phase === 'call'} />
                <span className="wr-floor-k">Front office</span>
              </>
            )}
          </div>
        </div>
      </PodiumStage>

      {done && result && (
        <div className="wr-end">
          <ArcadeButton tone="go" onClick={() => newDraft()}>
            New draft
          </ArcadeButton>
          <ShareImageButton
            shareKey={`warroom-${game.id}`}
            fileName={`war-room-${result.value}.png`}
            title="War Room"
            label="Share"
            eager={false}
            poster={() => (
              <SharePosterFrame width={360}>
                <div className="wr-poster">
                  <span className="wr-title">
                    <i>Draft night</i>
                    <b>War Room</b>
                  </span>
                  <span className="wr-poster-verdict">{verdict}</span>
                  <span className="wr-poster-fig">
                    <GameSprite player={result.player} kind="figure" size="l" hoverName={false} />
                  </span>
                  <NamePlate p={result.player} />
                  <b className="wr-poster-val num">{result.value}</b>
                  <span className="wr-poster-line">
                    {game.deal ? `Traded in round ${game.deal.round + 1}` : game.swapped ? 'Swapped at the end' : 'Kept to the end'}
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

      {passed.length > 0 && (
        <ol className="wr-ledger" aria-label="Offers">
          {game.offers.map((o) => (
            <li key={o.key} className={cn(o === game.deal && 'took')} style={teamLook(o.player).vars}>
              <i>R{o.round + 1}</i>
              <span>{displayName(o.player.name)}</span>
              <b className="num">{o.value}</b>
            </li>
          ))}
        </ol>
      )}

      <ol className="wr-wall" aria-label="Lockers">
        {game.board.map((l, i) => {
          const isOpen = opened.has(l.no);
          const actionable = game.phase === 'pick' || (game.phase === 'open' && l.no !== game.mine && !isOpen);
          // the final reveal: the other lockers first, yours last
          const order = done ? (l.no === game.mine ? game.board.length : i) : 0;
          return (
            <LockerCell
              key={`${game.id}-${l.no}`}
              l={l}
              idx={i}
              open={isOpen}
              mine={l.no === game.mine}
              actionable={actionable}
              revealDelay={done ? 120 + order * 90 : 0}
              onTap={tap}
            />
          );
        })}
      </ol>

      {liveOffer && (
        <Portal>
          <div className="wr-sheet-wrap" role="dialog" aria-modal="false" aria-label="Trade offer">
            <div ref={sheetRef} className={cn('wr-sheet', ring && 'ring')} style={teamLook(liveOffer.player).vars}>
              <header className="wr-sheet-head">
                <PhoneIcon ringing />
                <span>
                  Front office · Call {liveOffer.round + 1} of {ROUNDS.length}
                </span>
              </header>
              <div className="wr-offer">
                <span className="wr-offer-stage">
                  <span className="wr-offer-beam" aria-hidden="true" />
                  <SpriteHit k={liveOffer.key} name={liveOffer.player.name}>
                    <GameSprite player={liveOffer.player} kind="figure" size="m" hoverName={false} />
                  </SpriteHit>
                </span>
                <span className="wr-offer-txt">
                  <i>Trade offer</i>
                  <NamePlate p={liveOffer.player} />
                  <span className="wr-offer-val">
                    <b className="num">{liveOffer.value}</b>
                    <small>vs sealed avg {sealedAvg}</small>
                  </span>
                </span>
              </div>
              <div className="wr-sheet-act">
                <ArcadeButton tone="go" onClick={takeDeal}>
                  Take the trade
                </ArcadeButton>
                <ArcadeButton tone="red" onClick={noDeal} autoFocus>
                  Keep drafting
                </ArcadeButton>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {game.phase === 'final' && mineL && other && (
        <Portal>
          <div className="wr-sheet-wrap" role="dialog" aria-modal="false" aria-label="Keep or swap">
            <div className="wr-sheet final">
              <header className="wr-sheet-head">
                <span>Last call · two sealed</span>
              </header>
              <div className="wr-final">
                <span className="wr-minicase big">
                  <span className="wr-shadow">
                    <GameSprite player={mineL.player} kind="figure" size="s" hoverName={false} />
                  </span>
                  <b>{pad2(mineL.no)}</b>
                  <i>Yours</i>
                </span>
                <span className="wr-vs">or</span>
                <span className="wr-minicase big">
                  <span className="wr-shadow">
                    <GameSprite player={other.player} kind="figure" size="s" hoverName={false} flip />
                  </span>
                  <b>{pad2(other.no)}</b>
                  <i>Last one</i>
                </span>
              </div>
              <div className="wr-sheet-act">
                <ArcadeButton tone="go" onClick={() => settle(false)}>
                  Keep {pad2(mineL.no)}
                </ArcadeButton>
                <ArcadeButton tone="sky" onClick={() => settle(true)}>
                  Swap to {pad2(other.no)}
                </ArcadeButton>
              </div>
            </div>
          </div>
        </Portal>
      )}

    </div>
  );
};

/** The call sheets sit on the page body: the arcade section is transformed, which would pin a fixed sheet to it. */
const Portal = ({ children }: { children: ReactNode }) => createPortal(<div className="arcade wr-portal">{children}</div>, document.body);

const PhoneIcon = ({ ringing }: { ringing?: boolean }) => (
  <svg className={cn('wr-phone-ico', ringing && 'ringing')} width="28" height="28" viewBox="0 0 14 14" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="currentColor" d="M2 2h3v1h1v2H5v1h1v1h1v1h1V7h2v1h1v3h-1v1H8v-1H6v-1H5V9H4V8H3V6H2V4H1V3h1z" />
  </svg>
);

export default WarRoom;
