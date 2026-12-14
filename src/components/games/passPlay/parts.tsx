import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { ArcadeToggle, PixelSelect, clubVars } from '@/components/arcade';
import TeamLogo from '@/components/brand/TeamLogo';
import GameSprite from '@/components/GameSprite';
import { useGameSprites } from '@/utils/gameSprites';
import { NFL_TEAMS, findNFLTeam } from '@/utils/nflTeams';
import { reducedMotion } from '@/utils/motion';
import { PodiumStage } from '@/components/season/NflSeasonExtras';
import { ArcadeButton, Confetti, CountUp } from '../ArcadeUI';
import { formatScore } from './formats';
import type { MpFormat, MpPlayer } from './types';

/* ------------------------------------------------------------------ line-up */

const LINEUP_KEY = 'rv:passplay:lineup';
const DEFAULT_CLUBS = ['Philadelphia Eagles', 'Kansas City Chiefs', 'Green Bay Packers', 'Miami Dolphins'];
export const seatName = (p: MpPlayer, i: number) => p.name.trim() || `P${i + 1}`;

export const readLineup = (): { count: number; seats: MpPlayer[] } => {
  const seats = DEFAULT_CLUBS.map((club, i) => ({ name: `P${i + 1}`, club }));
  try {
    const raw = JSON.parse(localStorage.getItem(LINEUP_KEY) ?? 'null') as { count?: number; seats?: MpPlayer[] } | null;
    if (raw?.seats)
      raw.seats.slice(0, 4).forEach((s, i) => {
        if (s && typeof s.name === 'string') seats[i].name = s.name.slice(0, 12);
        if (s && findNFLTeam(s.club)) seats[i].club = findNFLTeam(s.club)!.fullName;
      });
    const count = raw?.count && raw.count >= 2 && raw.count <= 4 ? raw.count : 2;
    return { count, seats };
  } catch {
    return { count: 2, seats };
  }
};
const writeLineup = (count: number, seats: MpPlayer[]) => {
  try {
    localStorage.setItem(LINEUP_KEY, JSON.stringify({ count, seats }));
  } catch {
    /* storage unavailable: the line-up lasts this visit */
  }
};

const TEAM_OPTIONS = [...NFL_TEAMS]
  .sort((a, b) => a.fullName.localeCompare(b.fullName))
  .map((t) => ({ value: t.fullName, text: t.fullName, label: <span className="pp-opt"><TeamLogo team={t} size={18} decorative backed />{t.fullName}</span> }));

/** A seat's figure: a game sprite in his club's kit when this build has sprites, else the club logo, big. */
export const SeatFigure = ({ player, seat, size = 'm', celebrate = false, className }: { player: MpPlayer; seat: number; size?: 's' | 'm' | 'l'; celebrate?: boolean; className?: string }) => {
  const sprites = useGameSprites();
  const logoPx = size === 'l' ? 120 : size === 'm' ? 84 : 44;
  return sprites ? (
    <GameSprite
      player={{ name: `Pass and play ${seat + 1} ${player.club}`, position: 'QB' }}
      team={player.club}
      kind="figure"
      size={size}
      action={celebrate ? 'celebrate' : 'idle'}
      hoverName={false}
      eager
      className={className}
    />
  ) : (
    <TeamLogo team={player.club} size={logoPx} decorative className={cn('pp-fig-logo', className)} />
  );
};

/* ------------------------------------------------------------------ setup sheet */

export const SetupSheet = ({ format, title, onStart, onExit }: { format: MpFormat; title: string; onStart: (lineup: MpPlayer[], rounds: number) => void; onExit: () => void }) => {
  const saved = useMemo(readLineup, []);
  const [count, setCount] = useState(saved.count);
  const [seats, setSeats] = useState(saved.seats);
  const [rounds, setRounds] = useState(format.rounds[0]);
  const lineup = seats.slice(0, count);
  const edit = (i: number, patch: Partial<MpPlayer>) => setSeats((s) => s.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const start = () => {
    writeLineup(count, seats);
    onStart(
      lineup.map((p, i) => ({ name: seatName(p, i), club: p.club })),
      rounds,
    );
  };
  return (
    <section className="pp-setup" aria-labelledby="pp-setup-title">
      <header className="pp-setup-head">
        <span className="pp-kick">Pass &amp; play · {title}</span>
        <h3 id="pp-setup-title">Who&apos;s playing?</h3>
        <p>{format.turn}</p>
      </header>
      <div className="pp-setup-opts">
        <div className="pp-opt-row">
          <span className="pp-opt-k">Players</span>
          <ArcadeToggle<number> label="Number of players" size="md" value={count} onChange={setCount} options={[2, 3, 4].map((n) => ({ value: n, label: String(n) }))} />
        </div>
        {format.rounds.length > 1 && (
          <div className="pp-opt-row">
            <span className="pp-opt-k">{format.noun ?? 'Round'}s</span>
            <ArcadeToggle<number> label={`${format.noun ?? 'Round'}s`} size="md" value={rounds} onChange={setRounds} options={[...format.rounds].sort((a, b) => a - b).map((n) => ({ value: n, label: String(n) }))} />
          </div>
        )}
      </div>
      <ol className="pp-seats" style={{ '--n': count } as CSSProperties}>
        {lineup.map((p, i) => (
          <li key={i} className="pp-seat" style={clubVars(p.club)}>
            <span className="pp-seat-mark" aria-hidden="true">
              <TeamLogo team={p.club} size={96} decorative />
            </span>
            <span className="pp-seat-no" aria-hidden="true">
              P{i + 1}
            </span>
            <input
              className="pp-seat-name"
              value={p.name}
              maxLength={12}
              placeholder={`P${i + 1}`}
              aria-label={`Player ${i + 1} name`}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => edit(i, { name: e.target.value })}
              onFocus={(e) => e.currentTarget.select()}
            />
            <PixelSelect label={`Player ${i + 1} club`} className="pp-seat-club" value={p.club} options={TEAM_OPTIONS} onChange={(club) => edit(i, { club })} />
          </li>
        ))}
      </ol>
      <div className="pp-setup-go">
        <ArcadeButton tone="go" wide onClick={start}>
          Start match <span aria-hidden="true">▸</span>
        </ArcadeButton>
        <ArcadeButton tone="ghost" onClick={onExit}>
          1 player
        </ArcadeButton>
      </div>
    </section>
  );
};

/* ------------------------------------------------------------------ live scoreboard */

export const totalOf = (row: (number | null)[]) => row.reduce<number>((s, v) => s + (v ?? 0), 0);

export const ScoreStrip = ({
  lineup,
  scores,
  format,
  seat,
  round,
  rounds,
  onEnd,
}: {
  lineup: MpPlayer[];
  scores: (number | null)[][];
  format: MpFormat;
  seat: number | null;
  round: number;
  rounds: number;
  onEnd: () => void;
}) => {
  const [arm, setArm] = useState(false);
  useEffect(() => {
    if (!arm) return;
    const t = window.setTimeout(() => setArm(false), 2600);
    return () => window.clearTimeout(t);
  }, [arm]);
  const totals = lineup.map((_, i) => totalOf(scores[i]));
  const played = lineup.map((_, i) => scores[i].some((v) => v != null));
  const bestTotal = played.some(Boolean) && !format.blind ? (format.lowerWins ? Math.min(...totals.filter((_, i) => played[i])) : Math.max(...totals.filter((_, i) => played[i]))) : null;
  return (
    <div className="pp-strip" aria-label="Scoreboard">
      <div className="pp-strip-top">
        <span className="lamp">
          {format.noun ?? 'Round'} <b className="num">{Math.min(round + 1, rounds)}</b>/{rounds}
        </span>
        <span className="pp-strip-unit">{format.lowerWins ? `${format.unit} · fewest wins` : format.unit}</span>
        <button type="button" className={cn('pp-end', arm && 'armed')} onClick={() => (arm ? onEnd() : setArm(true))}>
          {arm ? 'Tap again to end' : 'End match'}
        </button>
      </div>
      <ol className="pp-board" style={{ '--n': lineup.length } as CSSProperties}>
        {lineup.map((p, i) => {
          const lead = bestTotal != null && played[i] && totals[i] === bestTotal;
          return (
            <li key={i} className={cn('pp-chip', seat === i && 'up', lead && 'lead')} style={clubVars(p.club)} aria-current={seat === i ? 'true' : undefined}>
              <TeamLogo team={p.club} size={22} decorative backed />
              <span className="pp-chip-nm">{p.name}</span>
              <b className="pp-chip-v num">{!played[i] ? '–' : format.blind ? <span aria-label="locked in">✓</span> : formatScore(format, totals[i])}</b>
              {seat === i && <span className="sr-only">, playing now</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
};

/* ------------------------------------------------------------------ handoff */

const animateOut = (el: HTMLElement | null, then: () => void, frames: Keyframe[], ms: number) => {
  if (!el || reducedMotion() || typeof el.animate !== 'function') return then();
  const a = el.animate(frames, { duration: ms, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
  a.finished.then(then, then);
};

/** "Pass to <name>": the board is gone; the next player's club fills the stage until they tap. */
export const Handoff = ({ player, seat, round, rounds, first, onReveal, noun = 'Round', note = 'The board stays hidden until you tap.' }: { player: MpPlayer; seat: number; round: number; rounds: number; first: boolean; onReveal: () => void; noun?: string; note?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  useEffect(() => {
    btn.current?.focus({ preventScroll: true });
  }, []);
  const go = () => {
    if (busy.current) return;
    busy.current = true;
    animateOut(ref.current, onReveal, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.94)', opacity: 0 }], 200);
  };
  const team = findNFLTeam(player.club);
  return (
    <div ref={ref} className="pp-hand">
      <PodiumStage team={player.club} className="pp-hand-stage">
        <div className="pp-hand-in" style={clubVars(player.club)}>
          <span className="pp-hand-k">
            {first ? 'First up' : 'Pass to'} · {noun} {round + 1} of {rounds}
          </span>
          <div className="pp-hand-fig">
            <SeatFigure player={player} seat={seat} size="l" />
          </div>
          <div className="pp-hand-plate">
            <TeamLogo team={team} size={40} decorative backed />
            <b>{player.name}</b>
          </div>
          <button ref={btn} type="button" className="btn go wide pp-hand-go" onClick={go}>
            I&apos;m {player.name} · Tap to play
          </button>
          <span className="pp-hand-note">{note}</span>
        </div>
      </PodiumStage>
    </div>
  );
};

/* ------------------------------------------------------------------ pass bar */

export const PassBar = ({ player, score, format, next, onPass }: { player: MpPlayer; score: number; format: MpFormat; next: MpPlayer | null; onPass: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    btn.current?.focus({ preventScroll: true });
  }, []);
  const go = () => {
    if (busy.current) return;
    busy.current = true;
    animateOut(ref.current, onPass, [{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: 'translate(-50%, 24px)', opacity: 0 }], 180);
  };
  // Portalled to <body>: a transformed ancestor (the page's tab transition) would pin a fixed bar to itself, not the screen
  return createPortal(
    <div className="arcade pp-pass-root">
    <div ref={ref} className="pp-pass" role="status">
      <span className="pp-pass-me" style={clubVars(player.club)}>
        <TeamLogo team={player.club} size={24} decorative backed />
        <span className="pp-pass-nm">{player.name}</span>
        {format.blind ? (
          <>
            <b aria-hidden="true">✓</b>
            <i>Locked in</i>
          </>
        ) : (
          <>
            <b className="num">{formatScore(format, score)}</b>
            <i>{format.unit}</i>
          </>
        )}
      </span>
      <button ref={btn} type="button" className={cn('pp-pass-go', !next && 'final')} style={next ? clubVars(next.club) : undefined} onClick={go}>
        {next ? (
          <>
            <TeamLogo team={next.club} size={22} decorative backed />
            <span>Pass to {next.name}</span>
          </>
        ) : (
          <span>Final scores</span>
        )}
        <span aria-hidden="true">▸</span>
      </button>
    </div>
    </div>,
    document.body,
  );
};

/* ------------------------------------------------------------------ podium */

interface Ranked {
  p: MpPlayer;
  seat: number;
  total: number;
  rank: number;
}

const STEP_H: Record<number, number> = { 1: 132, 2: 104, 3: 86 };

export const Podium = ({
  lineup,
  scores,
  format,
  rounds,
  title,
  onRematch,
  onNewLineup,
  onExit,
}: {
  lineup: MpPlayer[];
  scores: (number | null)[][];
  format: MpFormat;
  rounds: number;
  title: string;
  onRematch: () => void;
  onNewLineup: () => void;
  onExit: () => void;
}) => {
  const ranked = useMemo<Ranked[]>(() => {
    const rows = lineup.map((p, seat) => ({ p, seat, total: totalOf(scores[seat]), rank: 0 }));
    rows.sort((a, b) => (format.lowerWins ? a.total - b.total : b.total - a.total) || a.seat - b.seat);
    rows.forEach((r, i) => (r.rank = i > 0 && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1));
    return rows;
  }, [lineup, scores, format.lowerWins]);
  const [fire, setFire] = useState<number | false>(false);
  useEffect(() => setFire(Date.now()), []);
  const winners = ranked.filter((r) => r.rank === 1);
  const top = ranked.slice(0, 3);
  // 2nd on the left, 1st in the middle, 3rd on the right (two players: 2nd, 1st)
  const order = top.length === 3 ? [top[1], top[0], top[2]] : top.length === 2 ? [top[1], top[0]] : top;
  const rest = ranked.slice(3);
  const names = winners.map((w) => w.p.name);
  const headline = winners.length === lineup.length && lineup.length > 2 ? 'Dead heat' : winners.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]} tie` : `${names[0]} wins`;
  const goRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    goRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="pp-podium" aria-labelledby="pp-podium-title">
      <Confetti fire={fire} />
      <header className="pp-podium-head">
        <span className="pp-kick">Final · {title}</span>
        <h3 id="pp-podium-title">{headline}</h3>
      </header>
      <PodiumStage team={winners[0].p.club} className="pp-podium-stage">
        <ol className="pp-steps" style={{ '--n': order.length } as CSSProperties} aria-label="Podium">
          {order.map((r, i) => (
            <li key={r.seat} className="pp-step-col" style={{ animationDelay: `${r.rank === 1 ? 360 : r.rank === 2 ? 180 : 0}ms` }}>
              <div className={cn('pp-step-fig', r.rank === 1 && 'win')}>
                <SeatFigure player={r.p} seat={r.seat} size="m" celebrate={r.rank === 1} />
              </div>
              <div className={cn('sx-step pp-step', r.rank === 1 && 'sx-step--first')} style={{ minHeight: STEP_H[Math.min(3, r.rank)] ?? 86, ...clubVars(r.p.club) }} data-i={i}>
                <span className="sx-step__rank" aria-label={`Rank ${r.rank}`}>
                  {r.rank}
                </span>
                <span className="sx-step__name">
                  <TeamLogo team={r.p.club} size={20} decorative backed />
                  <span>{r.p.name}</span>
                </span>
                <span className="sx-step__val num">
                  {format.format ? formatScore(format, r.total) : <CountUp value={r.total} />}
                </span>
                <span className="sx-step__detail">{format.unit}</span>
              </div>
            </li>
          ))}
        </ol>
      </PodiumStage>
      {rest.length > 0 && (
        <ol className="pp-rest">
          {rest.map((r) => (
            <li key={r.seat} style={clubVars(r.p.club)}>
              <b>{r.rank}</b>
              <TeamLogo team={r.p.club} size={22} decorative backed />
              <span>{r.p.name}</span>
              <em className="num">
                {formatScore(format, r.total)} {format.unit}
              </em>
            </li>
          ))}
        </ol>
      )}
      {rounds > 1 && <ScoreCard lineup={lineup} scores={scores} format={format} rounds={rounds} />}
      <div className="pp-podium-go">
        <ArcadeButton ref={goRef} tone="go" onClick={onRematch}>
          Rematch <span aria-hidden="true">▸</span>
        </ArcadeButton>
        <ArcadeButton tone="ghost" onClick={onNewLineup}>
          New line-up
        </ArcadeButton>
        <ArcadeButton tone="ghost" onClick={onExit}>
          Exit
        </ArcadeButton>
      </div>
    </section>
  );
};

const ScoreCard = ({ lineup, scores, format, rounds }: { lineup: MpPlayer[]; scores: (number | null)[][]; format: MpFormat; rounds: number }): ReactNode => (
  <div className="pp-card" role="table" aria-label="Scores by round" style={{ '--r': rounds } as CSSProperties}>
    <div className="pp-card-row head" role="row">
      <span role="columnheader">Player</span>
      {Array.from({ length: rounds }, (_, r) => (
        <span key={r} role="columnheader">
          R{r + 1}
        </span>
      ))}
      <span role="columnheader">Total</span>
    </div>
    {lineup.map((p, i) => (
      <div key={i} className="pp-card-row" role="row" style={clubVars(p.club)}>
        <span role="cell" className="pp-card-nm">
          {p.name}
        </span>
        {scores[i].map((v, r) => (
          <span key={r} role="cell" className="num">
            {v == null ? '–' : formatScore(format, v)}
          </span>
        ))}
        <b role="cell" className="num">
          {formatScore(format, totalOf(scores[i]))}
        </b>
      </div>
    ))}
  </div>
);
