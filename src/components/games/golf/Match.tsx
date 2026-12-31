import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { clubVars } from '@/components/arcade';
import TeamLogo from '@/components/brand/TeamLogo';
import { PodiumStage } from '@/components/season/NflSeasonExtras';
import { reducedMotion } from '@/utils/motion';
import { ArcadeButton } from '../ArcadeUI';
import { setPassPlayOn } from '../gameUtils';
import { Handoff, Podium, ScoreStrip, SeatFigure, SetupSheet } from '../passPlay/parts';
import type { MpFormat, MpPlayer } from '../passPlay/types';
import '../passPlay/passPlay.css';
import { PICKS, toParLabel, roundFor, type Course, type HoleScore } from './course';
import { GolfCard, tonesFor, type Golfer } from './golfUi';
import PickTurn from './PickTurn';
import Reveal from './Reveal';

/**
 * Gridiron Links pass-and-play (owner: "i shouldn't know how much a selection has until the very end (this is mainly a
 * PVP game)"). 2-4 golfers, one phone. Every hole is a draft (owner: "do in turns ... select first then the next player
 * then in order until everyone finishes, if someone selects i shouldn't be able to select that person"): one pick each,
 * in seat order, round after round until everyone has five, a taken player off the board; then everyone gathers round
 * for the reveal, then the standings beat. Golf
 * scoring across 3 or 9 holes; the kit's podium ends it. Holes come from the match seed, so a rematch is a new course.
 *
 * Built on the pass-and-play kit's parts (setup sheet, handoff, scoreboard, podium) rather than its host: the host
 * scores each turn as it ends, and golf has to hold every score back until the whole hole is in.
 */
export const GOLF_FORMAT: MpFormat = {
  rounds: [3, 9],
  turn: 'Same holes for everyone. Take turns picking one player at a time in snake order (1-2-3, 3-2-1) until everyone has five; once a player is taken, nobody else can pick him. Nobody sees a number until the reveal. Fewest strokes wins.',
  unit: 'to par',
  lowerWins: true,
  noun: 'Hole',
  format: toParLabel,
};

type Phase = 'setup' | 'hand' | 'pick' | 'gather' | 'reveal' | 'podium';
interface MatchState {
  lineup: MpPlayer[];
  holes: number;
  seed: string;
  h: number;
  /** turn within the hole's draft: 0 .. lineup.length * PICKS - 1 (snake order, one pick a turn) */
  t: number;
  /** picks[h][seat] */
  picks: (string[] | null)[][];
  /** toPar[seat][h] */
  toPar: (number | null)[][];
}

const newSeed = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
/** snake order (1-2-3, 3-2-1, …); each hole starts one seat later, so nobody always picks first */
const seatAt = (m: MatchState, t: number) => {
  const n = m.lineup.length;
  const i = t % n;
  return (m.h + (Math.floor(t / n) % 2 ? n - 1 - i : i)) % n;
};
const draftLen = (m: MatchState) => m.lineup.length * PICKS;

const Match = ({ course, onExit, onLive }: { course: Course; onExit: () => void; onLive?: (live: boolean) => void }) => {
  const [phase, setPhase] = useState<Phase>('setup');
  const [m, setM] = useState<MatchState | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPassPlayOn(true);
    return () => setPassPlayOn(false);
  }, []);
  useEffect(() => {
    onLive?.(phase !== 'setup' && phase !== 'podium');
  }, [phase, onLive]);
  useEffect(() => () => onLive?.(false), [onLive]);

  // every screen lands at the top of the game, under the sticky header
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = root.current;
    if (!el) return;
    const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-h')) || 0;
    const top = el.getBoundingClientRect().top + window.scrollY - headerH - 8;
    if (Math.abs(window.scrollY - top) > 4) window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  }, [phase, m?.h, m?.t]);

  const holes = useMemo(() => (m ? roundFor(course, `${m.seed}:links`).slice(0, m.holes) : []), [course, m?.seed, m?.holes]); // eslint-disable-line react-hooks/exhaustive-deps
  const golfers: Golfer[] = useMemo(() => (m ? m.lineup.map((p, seat) => ({ name: p.name, club: p.club, seat })) : []), [m?.lineup]); // eslint-disable-line react-hooks/exhaustive-deps
  const tones = useMemo(() => tonesFor(golfers), [golfers]);

  const start = (lineup: MpPlayer[], n: number) => {
    setM({ lineup, holes: n, seed: newSeed(), h: 0, t: 0, picks: Array.from({ length: n }, () => lineup.map(() => null)), toPar: lineup.map(() => Array<number | null>(n).fill(null)) });
    setPhase('hand');
  };

  const lock = (picks: string[]) => {
    if (!m) return;
    const seat = seatAt(m, m.t);
    const all = m.picks.map((row, h) => (h === m.h ? row.map((p, s) => (s === seat ? picks : p)) : row));
    const last = m.t + 1 >= draftLen(m);
    setM({ ...m, picks: all, t: last ? m.t : m.t + 1 });
    // the draft runs straight from one golfer to the next (picks are on the table for all to see; only numbers stay hidden)
    setPhase(last ? 'gather' : 'pick');
  };

  const scored = useCallback(
    (scores: HoleScore[]) =>
      setM((cur) => (cur ? { ...cur, toPar: cur.toPar.map((row, s) => row.map((v, h) => (h === cur.h ? scores[s].toPar : v))) } : cur)),
    [],
  );

  const nextHole = () => {
    if (!m) return;
    if (m.h + 1 >= m.holes) return setPhase('podium');
    setM({ ...m, h: m.h + 1, t: 0 });
    setPhase('hand');
  };

  if (phase === 'setup' || !m) {
    return (
      <div ref={root} className="pp gx-mp">
        <SetupSheet format={GOLF_FORMAT} title="Gridiron Links" onStart={start} onExit={onExit} />
      </div>
    );
  }

  const hole = holes[m.h];
  if (!hole) return null;
  const totals = m.toPar.map((row) => row.reduce<number>((s, v) => s + (v ?? 0), 0));

  if (phase === 'podium') {
    return (
      <div ref={root} className="pp gx-mp">
        <Podium
          lineup={m.lineup}
          scores={totals.map((t) => [t])}
          format={GOLF_FORMAT}
          rounds={1}
          title="Gridiron Links"
          onRematch={() => start(m.lineup, m.holes)}
          onNewLineup={() => {
            setM(null);
            setPhase('setup');
          }}
          onExit={onExit}
        />
        <GolfCard golfers={golfers} scores={m.toPar} holes={m.holes} tones={tones} />
      </div>
    );
  }

  const seat = seatAt(m, m.t);
  const golfer = golfers[seat];
  const row = m.picks[m.h];
  const taken = new Map<string, string>();
  row.forEach((ks, s) => s !== seat && ks?.forEach((k) => taken.set(k, m.lineup[s].name)));
  const mine = row[seat] ?? [];
  const nextSeat = seatAt(m, m.t + 1);
  const strip = <ScoreStrip lineup={m.lineup} scores={m.toPar} format={GOLF_FORMAT} seat={phase === 'hand' || phase === 'pick' ? seat : null} round={m.h} rounds={m.holes} onEnd={() => setPhase('podium')} />;

  return (
    <div ref={root} className="pp gx-mp">
      {phase === 'hand' && (
        <>
          {strip}
          <Handoff
            key={`h-${m.h}-${m.t}`}
            player={m.lineup[seat]}
            seat={seat}
            round={m.h}
            rounds={m.holes}
            first={m.h === 0 && m.t === 0}
            noun="Hole"
            note="Take turns: one pick each, in order, until everyone has five. A taken player is off the board."
            onReveal={() => setPhase('pick')}
          />
        </>
      )}
      {phase === 'pick' && (
        <PickTurn
          key={`p-${m.h}-${m.t}`}
          course={course}
          hole={hole}
          holeNo={m.h + 1}
          holes={m.holes}
          golfer={golfer}
          figure={<SeatFigure player={m.lineup[seat]} seat={seat} size="s" />}
          lockLabel={m.t + 1 >= draftLen(m) ? 'Lock in · reveal' : `Pick ${mine.length + 1} of ${PICKS} · ${nextSeat === seat ? 'pick again' : `pass to ${m.lineup[nextSeat].name}`}`}
          locked={mine}
          taken={taken}
          need={mine.length + 1}
          onLock={lock}
        />
      )}
      {phase === 'gather' && (
        <>
          {strip}
          <Gather lineup={m.lineup} holeNo={m.h + 1} club={hole.club} onGo={() => setPhase('reveal')} />
        </>
      )}
      {phase === 'reveal' && (
        <Reveal
          key={`r-${m.h}`}
          course={course}
          hole={hole}
          holeNo={m.h + 1}
          holes={m.holes}
          golfers={golfers}
          picks={golfers.map((g) => m.picks[m.h][g.seat] ?? [])}
          tones={tones}
          onDone={scored}
          after={
            <>
              <GolfCard golfers={golfers} scores={m.toPar} holes={m.holes} cur={m.h} tones={tones} />
              <ArcadeButton tone="go" wide className="gx-next" onClick={nextHole}>
                {m.h + 1 >= m.holes ? 'Final standings' : `Hole ${m.h + 2}`} <span aria-hidden="true">▸</span>
              </ArcadeButton>
            </>
          }
        />
      )}
    </div>
  );
};

/** Everyone's locked in: the line-up on the night stage, then the reveal */
const Gather = ({ lineup, holeNo, club, onGo }: { lineup: MpPlayer[]; holeNo: number; club: string; onGo: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => btn.current?.focus({ preventScroll: true }), []);
  const go = () => {
    const el = ref.current;
    if (!el || reducedMotion()) return onGo();
    el.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.04)', opacity: 0 }], { duration: 220, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }).finished.then(onGo, onGo);
  };
  return (
    <div ref={ref} className="pp-hand gx-gather">
      <PodiumStage team={club} className="pp-hand-stage">
        <div className="pp-hand-in" style={clubVars(club)}>
          <span className="pp-hand-k">Hole {holeNo} · Everyone&apos;s locked in</span>
          <ol className={`gx-gather-row${lineup.length === 4 ? ' is-four' : ''}`} style={{ '--n': lineup.length } as CSSProperties}>
            {lineup.map((p, i) => (
              <li key={i} style={{ ...clubVars(p.club), animationDelay: `${i * 120}ms` }}>
                <SeatFigure player={p} seat={i} size="m" />
                <span className="gx-gather-nm">
                  <TeamLogo team={p.club} size={18} decorative backed />
                  <span>{p.name}</span>
                </span>
              </li>
            ))}
          </ol>
          <button ref={btn} type="button" className="btn go wide pp-hand-go" onClick={go}>
            Gather round · Tee off ▸
          </button>
          <span className="pp-hand-note">Shots go up one at a time. Closest to the pin wins the hole.</span>
        </div>
      </PodiumStage>
    </div>
  );
};

export default Match;
