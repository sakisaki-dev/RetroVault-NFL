import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import HelmetOrBust from '../../HelmetOrBust';
import TeamLogo from '@/components/brand/TeamLogo';
import { ClubStrip, clubVars } from '@/components/arcade';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { displayName } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { reducedMotion } from '@/utils/motion';
import { cn } from '@/lib/utils';
import { BUST_AT, PAR, PICKS, scoreHole, scoreName, statById, toParLabel, valueOf, yardsOf, type Course, type Hole, type HoleScore } from './course';
import { Jumbotron, burst, clubColors, fmtN, lanesFor, markOf, useWide, type Golfer } from './golfUi';
import LinksScene, { type Man, type SceneHandle } from './LinksScene';

/**
 * The reveal, played like a broadcast: everyone's five were locked in blind, and now the shots go up one at a time,
 * golfer after golfer (shot 1 for everyone, then shot 2 …). While a ball is in the air the jumbotron counts his number
 * up; it lands, the man stands there, and the board updates how far each golfer has left. The last shots slow down,
 * the camera leans in on the pin and the crowd gets up; past the end zone is out of bounds (a shake and the stamp),
 * and a ball within 0.5% drops in the cup. Then the standings beat: everyone's five with their numbers, best first.
 */

interface Shot {
  g: number;
  k: number;
}
interface Stamp {
  id: number;
  text: string;
  sub: string;
  kind: 'ob' | 'holed' | 'good' | 'plain';
  tone: string;
}

const verdictOf = (s: HoleScore) => (s.finish === 'bust' ? 'Out of bounds' : scoreName(s.toPar));

const Reveal = ({
  course,
  hole,
  holeNo,
  holes,
  golfers,
  picks,
  tones,
  instant = false,
  showBook = false,
  onDone,
  after,
  top,
}: {
  course: Course;
  hole: Hole;
  holeNo: number;
  holes?: number;
  golfers: Golfer[];
  /** picks[g]: his five keys, in the order he picked them */
  picks: string[][];
  tones: string[];
  /** a finished hole coming back (a reload): straight to the standings */
  instant?: boolean;
  /** solo: the book's five under the standings */
  showBook?: boolean;
  onDone?: (scores: HoleScore[]) => void;
  /** under the standings: the next hole / final buttons */
  after?: ReactNode;
  top?: ReactNode;
}) => {
  const stat = statById(hole.stat);
  const wide = useWide();
  const T = hole.target;
  const lanes = lanesFor(golfers.length);
  const scene = useRef<SceneHandle>(null);
  const led = useRef<HTMLSpanElement>(null);
  const timers = useRef<number[]>([]);
  const raf = useRef(0);
  const token = useRef(0);

  // every golfer's numbers, running totals and where it ends
  const plan = useMemo(() => {
    const vals = picks.map((ks) => ks.map((k) => valueOf(course, hole.stat, k)));
    const cum = vals.map((v) => v.reduce<number[]>((a, n) => [...a, (a[a.length - 1] ?? 0) + n], []));
    const sums = vals.map((v) => v.reduce((s, n) => s + n, 0));
    const scores = sums.map((s) => scoreHole(s, T));
    // a golfer's last flight: the shot that carries him out of bounds, or his fifth
    const lastK = cum.map((c) => {
      const ob = c.findIndex((x) => x > T * BUST_AT);
      return ob >= 0 ? ob : PICKS - 1;
    });
    const order: Shot[] = [];
    for (let k = 0; k < PICKS; k++) golfers.forEach((_, g) => k <= lastK[g] && order.push({ g, k }));
    return { vals, cum, sums, scores, lastK, order };
  }, [course, hole, picks, golfers, T]);

  const [phase, setPhase] = useState<'intro' | 'shots' | 'stand'>(instant ? 'stand' : 'intro');
  const [step, setStep] = useState(0);
  // shots landed per golfer
  const [landed, setLanded] = useState<number[]>(() => golfers.map((_, g) => (instant ? plan.lastK[g] + 1 : 0)));
  const [stamp, setStamp] = useState<Stamp | null>(null);
  const [roar, setRoar] = useState(false);
  const doneSent = useRef(false);

  const later = (fn: () => void, ms: number) => {
    const t = token.current;
    timers.current.push(window.setTimeout(() => t === token.current && fn(), ms));
  };
  useEffect(
    () => () => {
      token.current++;
      timers.current.forEach(window.clearTimeout);
      cancelAnimationFrame(raf.current);
    },
    [],
  );

  // the standings beat: report the hole once
  useEffect(() => {
    if (phase !== 'stand' || doneSent.current) return;
    doneSent.current = true;
    onDone?.(plan.scores);
  }, [phase, plan.scores, onDone]);

  // place everything at rest for a finished hole (a reload, or a skip)
  const settle = () => {
    const s = scene.current;
    if (!s) return;
    golfers.forEach((_, g) => {
      const at = plan.cum[g][plan.lastK[g]] ?? 0;
      const holed = plan.scores[g].toPar <= -2 && plan.scores[g].finish !== 'bust';
      s.place(g, holed ? null : yardsOf(at, T), lanes[g]);
    });
  };
  useLayoutEffect(() => {
    if (instant) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the open: golfers line up on the board, then the first shot
  useEffect(() => {
    if (phase !== 'intro') return;
    later(() => setPhase('shots'), reducedMotion() ? 300 : 1500);
  }, [phase]);

  // one shot: started in a layout effect, so the flight begins in the frame the board shows who is up
  useLayoutEffect(() => {
    if (phase !== 'shots') return;
    const shot = plan.order[step];
    if (!shot) {
      setPhase('stand');
      return;
    }
    const { g, k } = shot;
    const before = k ? plan.cum[g][k - 1] : 0;
    const after = plan.cum[g][k];
    const n = plan.vals[g][k];
    const last = k === plan.lastK[g];
    const score = plan.scores[g];
    const ob = after > T * BUST_AT;
    const cup = last && !ob && score.toPar <= -2;
    const tense = last && !ob && before >= T * 0.6;
    const dur = reducedMotion() ? 0 : tense ? 2000 : k >= PICKS - 2 ? 1300 : 950;
    if (tense) {
      scene.current?.lean(true);
      setRoar(true);
    }
    // the LED counts his number up while the ball is in the air
    cancelAnimationFrame(raf.current);
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = 1 - Math.pow(1 - p, 3);
      if (led.current) led.current.textContent = `+${fmtN(Math.round(n * e))}`;
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    if (led.current) led.current.textContent = '+0';
    const tk = token.current;
    (scene.current?.fly(g, yardsOf(before, T), yardsOf(after, T), lanes[g], cup ? 0.5 : lanes[g], { tone: tones[g], dur, cup }) ?? Promise.resolve()).then(() => {
      if (tk !== token.current) return;
      if (led.current) led.current.textContent = `+${fmtN(n)}`;
      setLanded((l) => l.map((x, i) => (i === g ? k + 1 : x)));
      let pause = k >= PICKS - 2 ? 700 : 420;
      if (ob) {
        scene.current?.punch('bust');
        setStamp({ id: step, text: 'Out of bounds', sub: golfers[g].name, kind: 'ob', tone: tones[g] });
        pause = 1500;
      } else if (last) {
        scene.current?.punch('hit');
        setStamp({ id: step, text: verdictOf(score), sub: golfers[g].name, kind: cup ? 'holed' : score.toPar < 0 ? 'good' : 'plain', tone: tones[g] });
        if (cup) burst([...clubColors(golfers[g].club), tones[g], '#f1f4ff']);
        pause = cup ? 1700 : 1250;
      } else scene.current?.punch('hit');
      if (tense) {
        later(() => {
          scene.current?.lean(false);
          setRoar(false);
        }, pause - 200);
      }
      later(() => {
        setStamp(null);
        setStep((s) => s + 1);
      }, reducedMotion() ? Math.min(pause, 500) : pause);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, step]);

  const skip = () => {
    token.current++;
    timers.current.forEach(window.clearTimeout);
    cancelAnimationFrame(raf.current);
    scene.current?.lean(false);
    setRoar(false);
    setStamp(null);
    setLanded(golfers.map((_, g) => plan.lastK[g] + 1));
    settle();
    setPhase('stand');
  };

  const shot = phase === 'shots' ? plan.order[step] : undefined;
  const upG = shot?.g;
  const upPick = shot ? course.byKey.get(picks[shot.g][shot.k]) : undefined;

  // each golfer's latest man stands where his ball came down
  const men: Man[] = golfers.flatMap((gf, g) => {
    const n = landed[g];
    if (!n) return [];
    const p = course.byKey.get(picks[g][n - 1]);
    if (!p) return [];
    const at = plan.cum[g][n - 1];
    const finished = n - 1 === plan.lastK[g];
    const holed = finished && plan.scores[g].toPar <= -2 && plan.scores[g].finish !== 'bust';
    return [
      {
        id: `${g}`,
        player: p,
        yards: yardsOf(at, T) - (holed ? 2.5 : 0),
        lane: lanes[g],
        tag: gf.name,
        tone: tones[g],
        celebrate: finished && plan.scores[g].toPar < 0 && plan.scores[g].finish !== 'bust',
      },
    ];
  });

  const leftOf = (g: number) => {
    const n = landed[g];
    if (!n) return null;
    return T - plan.cum[g][n - 1];
  };

  const standings = useMemo(
    () =>
      golfers
        .map((gf, g) => ({ gf, g, score: plan.scores[g], sum: plan.sums[g] }))
        .sort((a, b) => a.score.strokes - b.score.strokes || a.score.off - b.score.off || a.g - b.g),
    [golfers, plan],
  );

  const peek = (k: string) => (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    openPlayerPeek(k, r.left + r.width / 2, r.top + r.height / 2);
  };
  const rankOf = (strokes: number) => `${standings.filter((x) => x.score.strokes === strokes).length > 1 ? 'T' : ''}${standings.findIndex((x) => x.score.strokes === strokes) + 1}`;

  /**
   * One golfer's five. At the standings beat: his rank, verdict and every number. On a wide screen the same card sits
   * in the dock through the shots, each pick turning over only once his ball has landed (nothing shows before that).
   */
  const block = (g: number, i: number, final: boolean) => {
    const gf = golfers[g];
    const score = plan.scores[g];
    const sum = plan.sums[g];
    return (
      <li key={g} className={cn('gx-stand', !final && 'is-live', !final && upG === g && 'is-up')} style={{ ...clubVars(gf.club), ['--tone' as string]: tones[g], animationDelay: instant || !final ? '0ms' : `${i * 160}ms` } as CSSProperties}>
        <div className="gx-stand-head">
          {golfers.length > 1 && <span className="gx-stand-rank">{final ? rankOf(score.strokes) : <i className="gx-dot" aria-hidden="true" />}</span>}
          <ClubStrip club={gf.club} size="sm" className="gx-stand-nm">
            {gf.name}
          </ClubStrip>
          {final ? (
            <span className={cn('gx-stand-v', `is-${score.finish}`, score.toPar < 0 && 'is-under')}>
              <em>{verdictOf(score)}</em>
              <b className={cn('gx-mark', markOf(score.toPar))}>{score.strokes}</b>
            </span>
          ) : (
            <span className="gx-stand-v">
              <em className="num">{landed[g] ? fmtN(plan.cum[g][landed[g] - 1]) : '—'}</em>
            </span>
          )}
        </div>
        <ul className="gx-stand-picks">
          {picks[g].map((k, j) => {
            const p = course.byKey.get(k);
            if (!p) return null;
            const shown = final || j < landed[g];
            const flying = !final && !shown && upG === g && shot?.k === j;
            if (!shown && !flying)
              return (
                <li key={k} className="is-hidden" aria-label={`Shot ${j + 1}, not yet`}>
                  <span className="gx-stand-ghost" aria-hidden="true">
                    {j + 1}
                  </span>
                </li>
              );
            const last = displayName(p.name).split(' ').slice(-1)[0];
            return (
              <li key={k} className={cn(final && j > plan.lastK[g] && 'is-after', flying && 'is-flying')}>
                <button type="button" className="gx-stand-fig" aria-label={`${displayName(p.name)}, quick look`} data-player-key={k} onClick={peek(k)}>
                  <HelmetOrBust player={p} team={bannerTeamOf(p)} size="m" hoverName={false} eager />
                </button>
                <span className={cn('gx-stand-pnm', last.length > 8 && 'is-long')}>{last}</span>
                <b className="num">{flying ? '···' : fmtN(plan.vals[g][j])}</b>
              </li>
            );
          })}
        </ul>
        {final && (
          <div className="gx-stand-sum">
            <span>
              <b className="num">{fmtN(sum)}</b> of {fmtN(T)}
            </span>
            <i>{score.finish === 'albatross' ? 'dead on the pin' : `${score.off < 0.01 ? fmtN(Math.abs(sum - T)) : `${(score.off * 100).toFixed(1)}%`} ${sum > T ? 'past' : 'short'}`}</i>
            <em>{toParLabel(score.toPar)}</em>
          </div>
        )}
      </li>
    );
  };

  const standingsEl = phase === 'stand' && (
    <div className="gx-standings">
      <ol className="gx-stand-list">{standings.map((r, i) => block(r.g, i, true))}</ol>
      {showBook && (
        <div className="gx-book">
          <span className="gx-k">
            The book · {fmtN(hole.bookSum)} {stat.unit}
          </span>
          <ul>
            {hole.book.map((k) => {
              const p = course.byKey.get(k);
              if (!p) return null;
              return (
                <li key={k}>
                  <button type="button" className="gx-book-fig" aria-label={`${displayName(p.name)}, quick look`} data-player-key={k} onClick={peek(k)}>
                    <HelmetOrBust player={p} team={bannerTeamOf(p)} size="m" hoverName={false} />
                  </button>
                  <span className="gx-book-name">{displayName(p.name)}</span>
                  <b className="num">{fmtN(valueOf(course, hole.stat, k))}</b>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {after}
    </div>
  );

  return (
    <div className={cn('gx-reveal', `is-${phase}`, wide && 'is-wide')}>
      <div className="gx-main">
        {top}
        <Jumbotron hole={hole} stat={stat} holeNo={holeNo} holes={holes} club={hole.club}>
          {phase === 'shots' && shot && upPick ? (
            <div className="gx-live" key={step} style={{ ...clubVars(golfers[shot.g].club), ['--tone' as string]: tones[shot.g] } as CSSProperties}>
              <span className="gx-live-who">
                <i className="gx-dot" aria-hidden="true" />
                {golfers[shot.g].name}
                <em>
                  Shot {shot.k + 1}/{PICKS}
                </em>
              </span>
              <span className="gx-live-fig" aria-hidden="true">
                <HelmetOrBust player={upPick} team={bannerTeamOf(upPick)} size="m" hoverName={false} eager />
              </span>
              <span className="gx-live-nm">{displayName(upPick.name)}</span>
              <span ref={led} className="ax-num gx-live-n" aria-live="off">
                +0
              </span>
            </div>
          ) : (
            <div className="gx-live gx-live--title">
              <span className="gx-live-kick">{phase === 'stand' ? 'Final on the hole' : 'The reveal'}</span>
            </div>
          )}
          <ol className={cn('gx-run', golfers.length === 4 && 'is-four')} style={{ '--n': golfers.length } as CSSProperties} aria-label="Left to the pin">
            {golfers.map((gf, g) => {
              const left = leftOf(g);
              const out = landed[g] > 0 && plan.cum[g][landed[g] - 1] > T * BUST_AT;
              return (
                <li key={g} className={cn('gx-run-chip', upG === g && 'is-up', out && 'is-out')} style={{ ...clubVars(gf.club), ['--tone' as string]: tones[g] } as CSSProperties}>
                  <span className="gx-run-top">
                    <TeamLogo team={gf.club} size={16} decorative />
                    <span className="gx-run-nm">{gf.name}</span>
                  </span>
                  <span className="gx-run-v">
                    <b className="num">{out ? 'OB' : left == null ? '—' : fmtN(Math.abs(left))}</b>
                    {!out && left != null && <i>{left >= 0 ? 'to go' : 'past'}</i>}
                  </span>
                </li>
              );
            })}
          </ol>
        </Jumbotron>
        <div className="gx-stage">
          <LinksScene ref={scene} club={hole.club} holeNo={holeNo} label={`Hole ${holeNo} reveal`} men={men} roar={roar} dim={phase === 'stand'}>
            {phase === 'intro' && (
              <div className="gx-open" aria-hidden="true">
                <span className="gx-open-k">Hole {holeNo} · The reveal</span>
                <div className="gx-open-row">
                  {golfers.map((gf, g) => (
                    <span key={g} className="gx-open-chip" style={{ ...clubVars(gf.club), animationDelay: `${120 + g * 140}ms` }}>
                      {gf.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {stamp && (
              <div key={stamp.id} className={cn('gx-stamp', `is-${stamp.kind}`)} style={{ ['--tone' as string]: stamp.tone } as CSSProperties} role="status">
                <span className="gx-stamp-sub">{stamp.sub}</span>
                <strong>{stamp.text}</strong>
              </div>
            )}
          </LinksScene>
          {phase !== 'stand' && (
            <button type="button" className="gx-skip" onClick={skip}>
              Skip ▸▸
            </button>
          )}
        </div>

        {!wide && standingsEl}
      </div>
      {/* wide screens: everyone's five in the dock, turning over shot by shot, then the standings */}
      {wide && (
        <aside className="gx-dock is-reveal" aria-label="The picks">
          {phase === 'stand' ? standingsEl : <ol className="gx-stand-list">{golfers.map((_, g) => block(g, g, false))}</ol>}
        </aside>
      )}
    </div>
  );
};

export default Reveal;
