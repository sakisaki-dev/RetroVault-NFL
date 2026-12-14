import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { reducedMotion } from '@/utils/motion';
import { setPassPlayOn } from '../gameUtils';
import { Handoff, PassBar, Podium, ScoreStrip, SetupSheet } from './parts';
import type { MpFormat, MpPlayer, MpTurn } from './types';
import './passPlay.css';

type Phase = 'setup' | 'hand' | 'play' | 'podium';

interface Match {
  lineup: MpPlayer[];
  rounds: number;
  seed: string;
  /** 0 .. lineup.length * rounds - 1 */
  turn: number;
  /** scores[seat][round] */
  scores: (number | null)[][];
}

const newSeed = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;

/** Turn → round and seat. Each round starts one seat later, so nobody always goes first. */
const seatOf = (m: Match, turn: number) => {
  const n = m.lineup.length;
  const round = Math.floor(turn / n);
  return { round, seat: (round + (turn % n)) % n };
};

const freshMatch = (lineup: MpPlayer[], rounds: number): Match => ({
  lineup,
  rounds,
  seed: newSeed(),
  turn: 0,
  scores: lineup.map(() => Array<number | null>(rounds).fill(null)),
});

/**
 * Pass-and-play host: setup sheet → handoff → a turn of the game → pass bar → handoff … → podium. Turn state lives here
 * in React; the game is mounted fresh for each turn (keyed), with the round's seed so everyone gets the same board.
 */
const PassPlayHost = ({
  format,
  title,
  renderTurn,
  onExit,
  onLive,
}: {
  format: MpFormat;
  title: string;
  renderTurn: (turn: MpTurn) => ReactNode;
  onExit: () => void;
  /** A match is running (the Arcade hides the pool settings so the board can't change mid-match) */
  onLive?: (live: boolean) => void;
}) => {
  const [phase, setPhase] = useState<Phase>('setup');
  const [match, setMatch] = useState<Match | null>(null);
  const [ended, setEnded] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<HTMLDivElement>(null);

  // Records and packs stay untouched while the host is up
  useEffect(() => {
    setPassPlayOn(true);
    return () => setPassPlayOn(false);
  }, []);
  useEffect(() => {
    onLive?.(phase === 'hand' || phase === 'play');
  }, [phase, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);

  // Every screen change lands at the top of the host, just under the sticky site header
  const firstPhase = useRef(true);
  useLayoutEffect(() => {
    if (firstPhase.current) {
      firstPhase.current = false;
      return;
    }
    const el = rootRef.current;
    if (!el) return;
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-h')) || 0;
    const top = el.getBoundingClientRect().top + window.scrollY - headerH - 8;
    if (Math.abs(window.scrollY - top) > 4) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  }, [phase, match?.turn]);

  // The turn's board rises in once revealed (CSS can't key off a tap that already happened)
  useLayoutEffect(() => {
    if (phase !== 'play' || reducedMotion()) return;
    turnRef.current?.animate?.(
      [
        { transform: 'translateY(14px)', opacity: 0 },
        { transform: 'translateY(0)', opacity: 1 },
      ],
      { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }, [phase, match?.turn]);

  const start = (lineup: MpPlayer[], rounds: number) => {
    setMatch(freshMatch(lineup, rounds));
    setEnded(null);
    setPhase('hand');
  };

  const cur = match ? seatOf(match, match.turn) : null;
  const total = match ? match.lineup.length * match.rounds : 0;

  const end = useCallback(
    (turn: number, score: number) => {
      setMatch((m) => {
        if (!m || m.turn !== turn) return m;
        const { round, seat } = seatOf(m, turn);
        if (m.scores[seat][round] != null) return m;
        const scores = m.scores.map((row) => [...row]);
        scores[seat][round] = Number.isFinite(score) ? score : 0;
        return { ...m, scores };
      });
      setEnded(turn);
    },
    [],
  );

  const pass = () => {
    if (!match) return;
    const next = match.turn + 1;
    setEnded(null);
    if (next >= total) {
      setPhase('podium');
      return;
    }
    setMatch({ ...match, turn: next });
    setPhase('hand');
  };

  if (phase === 'setup' || !match || !cur) {
    return (
      <div ref={rootRef} className="pp">
        <SetupSheet format={format} title={title} onStart={start} onExit={onExit} />
      </div>
    );
  }

  if (phase === 'podium') {
    return (
      <div ref={rootRef} className="pp">
        <Podium
          lineup={match.lineup}
          scores={match.scores}
          format={format}
          rounds={match.rounds}
          title={title}
          onRematch={() => start(match.lineup, match.rounds)}
          onNewLineup={() => {
            setMatch(null);
            setPhase('setup');
          }}
          onExit={onExit}
        />
      </div>
    );
  }

  const player = match.lineup[cur.seat];
  const turnOver = ended === match.turn;
  const nextSeat = match.turn + 1 < total ? match.lineup[seatOf(match, match.turn + 1).seat] : null;
  const turnNo = match.turn;
  const mp: MpTurn = {
    seed: `${match.seed}:r${cur.round}`,
    player,
    round: cur.round,
    rounds: match.rounds,
    end: (score: number) => end(turnNo, score),
  };

  return (
    <div ref={rootRef} className={`pp${turnOver ? ' pp--passing' : ''}`}>
      <ScoreStrip
        lineup={match.lineup}
        scores={match.scores}
        format={format}
        seat={cur.seat}
        round={cur.round}
        rounds={match.rounds}
        onEnd={() => setPhase('podium')}
      />
      {phase === 'hand' ? (
        <Handoff key={`h-${match.turn}`} player={player} seat={cur.seat} round={cur.round} rounds={match.rounds} first={match.turn === 0} onReveal={() => setPhase('play')} />
      ) : (
        <div ref={turnRef} key={`t-${match.seed}-${match.turn}`} className="pp-turn">
          {renderTurn(mp)}
        </div>
      )}
      {phase === 'play' && turnOver && (
        <PassBar key={`p-${match.turn}`} player={player} score={match.scores[cur.seat][cur.round] ?? 0} format={format} next={nextSeat} onPass={pass} />
      )}
    </div>
  );
};

export default PassPlayHost;
