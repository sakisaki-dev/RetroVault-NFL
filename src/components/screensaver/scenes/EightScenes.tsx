import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Player } from '@/types/player';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/brand/TeamLogo';
import { CollegeMark } from '@/components/player/DraftTiles';
import { cardVars, schoolColors } from '@/components/college/shared';
import { careerLine } from '@/components/hof/hofUtils';
import { lineOf, podiumOf, fmtDate, roofLabel, roundLabel } from '@/components/game/gameModel';
import { markInfo } from '@/utils/collegeData';
import { realNumberOf } from '@/utils/gameSprites';
import type { GameDetail, GamePlayer } from '@/utils/nflGames';
import { findNFLTeam } from '@/utils/nflTeams';
import { bannerTeamOf } from '@/utils/playerExtras';
import { getReadableTextOn, liftForDarkBg } from '@/utils/teamColors';
import { displayName, surnameOf } from '@/utils/displayName';
import { reducedMotion } from '@/utils/motion';
import { PixelBall } from '@/components/ui/PixelLoader';
import { usePerfMode } from '@/hooks/usePerfMode';
import { Stadium } from '../Screensaver';
import type { DraftNightData, HometownData, LongOneData, MilestoneData, OldNewData, TwoMinData, WxGameData } from './eightData';
import './eightScenes.css';

/*
 * Seven scenes made from real files only (see eightData.ts): Draft night, Two-minute drill, The long one, Milestone
 * watch, Old vs new, Weather game, Hometown. The art carries each one (a draft stage, a drive on the turf, a kick in
 * perspective, a painted progress line, two eras split, a blizzard, a campus); text stays to a lower third or an LED.
 * Motion is CSS transforms; the few timers and the snow canvas stop or hold a still frame with reduced motion.
 */
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const clubVars = (club: string): CSSProperties => {
  const t = findNFLTeam(club);
  return t ? ({ '--k1': liftForDarkBg(t.primaryColor, 45), '--k2': `hsl(${t.secondaryColor})`, '--k1d': `hsl(${t.primaryColor})`, '--k-ink': getReadableTextOn(t.primaryColor) } as CSSProperties) : {};
};
const clubOfP = (p: Player) => findNFLTeam(bannerTeamOf(p))?.name ?? 'Eagles';
const abbrName = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;

/** n counts up to `to` from the scene's start; reduced motion shows the final value */
const useCount = (to: number, delay = 0, ms = 2200): number => {
  const [v, setV] = useState(reducedMotion() ? to : 0);
  useEffect(() => {
    if (reducedMotion()) return;
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / ms));
      setV(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay, ms]);
  return v;
};

/** true after `ms` (immediately with reduced motion) */
const useAfter = (ms: number): boolean => {
  const [on, setOn] = useState(reducedMotion());
  useEffect(() => {
    if (reducedMotion()) return;
    const t = window.setTimeout(() => setOn(true), ms);
    return () => window.clearTimeout(t);
  }, [ms]);
  return on;
};

/** A player standing in his club's kit (era kit when `season` is given), or the club's mark where there are no sprites */
const Stand = ({ p, sprites, action = 'idle', scale = 1, season, team, flip }: { p: Player; sprites: boolean; action?: 'idle' | 'celebrate' | 'run'; scale?: number; season?: number | null; team?: string; flip?: boolean }) => {
  const club = team ?? clubOfP(p);
  return (
    <span className={flip ? 'sv-fig sv-fig--mirror' : 'sv-fig'} style={{ '--sv-scale': scale } as CSSProperties}>
      <span className="sv-fig__shadow" />
      {sprites ? (
        <GameSprite player={p} team={club} season={season ?? undefined} kind="figure" size="l" action={action} flip={flip} className="sv-fig__sprite" />
      ) : (
        <span className="sv-fig__logo">
          <TeamLogo team={club} size={120} decorative />
        </span>
      )}
    </span>
  );
};

/** The broadcast lower third every scene ends on: one kicker, one headline, a line, a few small numbers */
const Lower = ({ kick, head, sub, nums, club, pos = 'bl' }: { kick: string; head: string; sub?: string; nums?: { k: string; v: string }[]; club: string; pos?: 'bl' | 'tl' }) => (
  <div className={`e8-lt e8-lt--${pos}`} style={clubVars(club)}>
    <p className="sv-kick">{kick}</p>
    <h2 className="e8-lt__head">{head}</h2>
    {sub && <p className="e8-lt__sub">{sub}</p>}
    {nums && nums.length > 0 && (
      <p className="e8-lt__nums">
        {nums.map((n) => (
          <span key={n.k}>
            <b>{n.v}</b> {n.k}
          </span>
        ))}
      </p>
    )}
  </div>
);

/** Camera flashes: `n` small blinks in the stands, x and y in percent of the screen (`xs` the x ranges to scatter in) */
const Flashes = ({ n, xs, y = [36, 66] }: { n: number; xs: [number, number][]; y?: [number, number] }) => (
  <span className="e8-flashes" aria-hidden="true">
    {Array.from({ length: n }, (_, i) => {
      const [a, b] = xs[i % xs.length];
      return <i key={i} style={{ '--x': a + ((i * 37) % 100) * (b - a) / 100, '--y': y[0] + ((i * 53) % 100) * (y[1] - y[0]) / 100, '--d': `${((i * 7) % 11) * 0.37}s` } as CSSProperties} />;
    })}
  </span>
);

/** Lit LED letters: a dot-matrix mask over pixel type */
const Led = ({ children, className = '' }: { children: ReactNode; className?: string }) => <span className={`e8-led ${className}`}>{children}</span>;

/* ================================ 1. Draft night: the board ================================ */
/** A 3x5 pixel font for the jersey's name and number */
const PIX: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010', Z: '111001010100111',
  '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110', '4': '101101111001001', '5': '111100110001110', '6': '011100110101010', '7': '111001010010010', '8': '010101010101010', '9': '010101011001110',
};
/** "216 100% 32%" (the club table's HSL) to [r, g, b] */
const hslRgb = (hsl: string): [number, number, number] => {
  const [h, s, l] = hsl.split(/\s+/).map((v) => parseFloat(v));
  const S = s / 100, L = l / 100, k = (n: number) => (n + h / 30) % 12, A = S * Math.min(L, 1 - L);
  const f = (n: number) => Math.round(255 * (L - A * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return [f(0), f(8), f(4)];
};
const rgbStr = ([r, g, b]: [number, number, number], m = 1) => `rgb(${Math.min(255, Math.round(r * m))} ${Math.min(255, Math.round(g * m))} ${Math.min(255, Math.round(b * m))})`;

/** The jersey on a 52px grid: club colour body, striped sleeves, the surname across the shoulders, a two-digit number */
const PixJersey = ({ club, name, num }: { club: string; name: string; num: string }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, x = c?.getContext('2d');
    const t = findNFLTeam(club);
    if (!c || !x || !t) return;
    const N = 52;
    x.clearRect(0, 0, N, N);
    const c1 = hslRgb(t.primaryColor), c2 = rgbStr(hslRgb(t.secondaryColor)), body = rgbStr(c1);
    const P = (a: number, b: number, w: number, h: number, col: string) => { x.fillStyle = col; x.fillRect(a, b, w, h); };
    for (let y = 6; y < 22; y++) { const o = Math.floor((y - 6) / 2); P(3 + o, y, 10 - o, 1, body); P(39, y, 10 - o, 1, body); }
    P(12, 5, 28, 44, body);
    for (let y = 15; y < 19; y++) { const o = Math.floor((y - 6) / 2); if (y !== 17) { P(3 + o, y, 10 - o, 1, c2); P(39, y, 10 - o, 1, c2); } }
    P(19, 5, 14, 2, c2); P(20, 7, 12, 1, rgbStr(c1, 0.7));
    P(12, 5, 3, 44, rgbStr(c1, 0.78)); P(37, 5, 3, 44, rgbStr(c1, 0.85));
    for (let y = 28; y < 48; y += 5) P(15 + (y % 3), y, 1, 3, rgbStr(c1, 0.85));
    P(12, 46, 28, 3, rgbStr(c1, 0.7)); P(12, 43, 28, 1, c2);
    // the surname runs across the shoulders and onto the sleeves: 10 letters fit the 52 px jersey, a longer one is cut
    const nm = name.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 10);
    let sx = 26 - Math.floor((nm.length * 4 - 1) / 2);
    for (const ch of nm) { const g = PIX[ch]; for (let i = 0; i < 15; i++) if (g[i] === '1') P(sx + (i % 3), 10 + Math.floor(i / 3), 1, 1, '#fff'); sx += 4; }
    const s3 = 3, nw = num.length * (3 * s3 + 4) - 4;
    for (const [col, grow] of [[c2, 1], ['#fff', 0]] as const) {
      let nx = 26 - Math.floor(nw / 2);
      for (const ch of num) { const g = PIX[ch]; for (let i = 0; i < 15; i++) if (g[i] === '1') P(nx + (i % 3) * s3 - grow, 19 + Math.floor(i / 3) * s3 - grow, s3 + grow * 2, s3 + grow * 2, col); nx += 3 * s3 + 4; }
    }
    const d = x.getImageData(0, 0, N, N).data, at = (i: number, j: number) => i >= 0 && j >= 0 && i < N && j < N && d[(j * N + i) * 4 + 3] > 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (!at(i, j) && (at(i - 1, j) || at(i + 1, j) || at(i, j - 1) || at(i, j + 1))) P(i, j, 1, 1, '#0a0c10');
  }, [club, name, num]);
  return <canvas ref={ref} width={52} height={52} className="e8-db__jcv" aria-hidden="true" />;
};

/** The pixel football that flies from the school to the club */
const PixBall = () => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const x = ref.current?.getContext('2d');
    if (!x) return;
    const A = 8, B = 5;
    for (let j = -B; j <= B; j++) for (let i = -A; i <= A; i++) {
      const e = (i * i) / (A * A) + (j * j) / (B * B);
      if (e > 1) continue;
      let col = e > 0.75 ? '#2a1408' : (-i - j * 1.6) / (A + B) > 0.3 ? '#b8693a' : '#8a4a26';
      if ((Math.abs(Math.abs(i) - 5) < 1 && e < 0.6) || (j === 0 && Math.abs(i) <= 2)) col = '#f2ead8';
      x.fillStyle = col;
      x.fillRect(i + 8, j + 5, 1, 1);
    }
  }, []);
  return <canvas ref={ref} width={17} height={11} className="e8-db__ball" aria-hidden="true" />;
};

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export const DraftNightScene = ({ data, sprites }: { data: DraftNightData; sprites: boolean }) => {
  const { pick, school, player, year, board, before, rank, tied } = data;
  const [round, no, club, name, pos, , key, ovr, pb, , , games] = pick;
  const full = findNFLTeam(club)?.name ?? club;
  const mark = markInfo(school);
  const tall = window.innerHeight > window.innerWidth * 1.25;
  const big = Math.round(tall ? Math.min(window.innerWidth * 0.2, 90) : Math.min(window.innerWidth * 0.075, window.innerHeight * 0.13, 120));
  const small = Math.round(tall ? Math.min(window.innerWidth * 0.075, 34) : Math.min(window.innerWidth * 0.034, window.innerHeight * 0.06, 54));
  // the jersey carries his real number (the one his sprite wears); without one, the draft year
  const real = key ? realNumberOf(key) : undefined;
  const num = real != null ? String(real) : String(year).slice(-2);
  const rankNote = rank == null ? null : rank === 1 ? `${tied ? 'tied best' : 'best'} in round ${round}` : rank <= 5 ? `${ordinal(rank)} in round ${round}` : null;
  const tiles = [
    before === 0 ? { v: '1st', k: 'overall pick' } : { v: fmt(before), k: 'taken before him' },
    ovr != null ? { v: fmt(ovr), k: rankNote ? `career OVR · ${rankNote}` : 'career OVR' } : null,
    pb > 0 ? { v: fmt(pb), k: pb === 1 ? 'Pro Bowl' : 'Pro Bowls' } : games != null ? { v: fmt(games), k: 'games' } : null,
  ].filter((t): t is { v: string; k: string } => !!t);
  const letters = displayName(name).toUpperCase().split('');
  return (
    <Stadium club={full} roll={0.9}>
      <div className="e8-dr e8-db" style={{ ...cardVars(full), ...clubVars(full) }} role="img" aria-label={`${displayName(name)}, ${pos}${school ? `, ${school.name}` : ''}: pick ${no} of the ${year} draft, ${full}`}>
        <span className="e8-db__dim" aria-hidden="true" />
        <div className="e8-db__board">
          <p className="e8-db__head">
            <b>{year} NFL Draft</b>
            <span>Round {round}</span>
          </p>
          {board.map((b, i) => {
            const [, n, c, nm, ps] = b.row;
            const cm = markInfo(b.school);
            return (
              <div key={n} className={b.me ? 'e8-db__row is-me' : 'e8-db__row'} style={{ '--d': `${0.2 + i * 0.22}s` } as CSSProperties}>
                <span className="e8-db__no">{n}</span>
                <span className="e8-db__club">{findNFLTeam(c) ? <TeamLogo team={findNFLTeam(c)!.name} size={small} decorative /> : null}</span>
                {b.me ? (
                  <>
                    <span className="e8-db__clock">On the clock</span>
                    <span className="e8-db__nm e8-db__flap" aria-label={displayName(nm)}>
                      {letters.map((ch, k) => (
                        <span key={k} style={{ '--i': k } as CSSProperties} aria-hidden="true">
                          {ch === ' ' ? ' ' : ch}
                        </span>
                      ))}
                    </span>
                  </>
                ) : (
                  <span className="e8-db__nm">{displayName(nm)}</span>
                )}
                <span className="e8-db__ps">{ps}</span>
                <span className="e8-db__sch">{cm ? <CollegeMark info={cm} size={small} /> : null}</span>
              </div>
            );
          })}
        </div>
        <div className="e8-db__side">
          <div className={mark ? 'e8-db__pipe' : 'e8-db__pipe is-solo'}>
            {mark && <span className="e8-db__end">{<CollegeMark info={mark} size={big} />}</span>}
            {mark && <span className="e8-db__path" aria-hidden="true" />}
            {mark && <PixBall />}
            <span className="e8-db__end">
              <TeamLogo team={full} size={big} decorative />
            </span>
          </div>
          <p className="e8-db__cap">
            {school && <b>{school.name}</b>}
            <b>{findNFLTeam(club)?.fullName ?? full}</b>
          </p>
          <span className="e8-db__plinth" aria-hidden="true" />
          <span className="e8-db__guy">{player ? <Stand p={player} sprites={sprites} action="idle" scale={tall ? 1 : 1.5} team={full} /> : <TeamLogo team={full} size={150} decorative />}</span>
          <span className="e8-db__jersey">
            <PixJersey club={club} name={surnameOf(name)} num={num} />
          </span>
          <div className="e8-db__tiles">
            {tiles.map((t) => (
              <p key={t.k}>
                <b>{t.v}</b>
                <span>{t.k}</span>
              </p>
            ))}
          </div>
        </div>
      </div>
    </Stadium>
  );
};

/* ================================ 2. Two-minute drill ================================ */
/** The clock runs 2:00 to 0:00 in the scene's first 9 s, the final lights at zero */
const useClock = (): number => {
  const [s, setS] = useState(reducedMotion() ? 0 : 120);
  useEffect(() => {
    if (reducedMotion()) return;
    const t0 = performance.now() + 800;
    const iv = window.setInterval(() => {
      const k = Math.min(1, Math.max(0, (performance.now() - t0) / 9000));
      setS(Math.round(120 * (1 - k)));
      if (k >= 1) window.clearInterval(iv);
    }, 250);
    return () => window.clearInterval(iv);
  }, []);
  return s;
};
const qbOf = (g: GameDetail, side: 0 | 1): GamePlayer | undefined => {
  const name = side === 0 ? g.awayQb : g.homeQb;
  return g.players.find((p) => p.side === side && p.name === name) ?? g.players.filter((p) => p.side === side && p.pos === 'QB').sort((a, b) => (b.s.attempts ?? 0) - (a.s.attempts ?? 0))[0];
};
export const TwoMinuteScene = ({ data, lookup, sprites }: { data: TwoMinData; lookup: (gp: GamePlayer) => Player | undefined; sprites: boolean }) => {
  const g = data.game;
  const clock = useClock();
  const done = clock === 0;
  const a = g.awayScore ?? 0;
  const h = g.homeScore ?? 0;
  const margin = Math.abs(a - h);
  const winSide: 0 | 1 = a > h ? 0 : 1;
  const names = [abbrName(g.away), abbrName(g.home)];
  // the winner drives toward the other end zone: the away club's own end zone is on the left
  const right = winSide === 0;
  const x0 = right ? 22 : 78;
  return (
    <Stadium club={names[1]} roll={data.roll}>
      <div className="e8-tm" style={{ ...clubVars(names[winSide]), '--x0': `${x0}%`, '--dx': `${right ? 62 : -62}%`, '--fd': `${x0 + (right ? 9 : -9)}%`, '--tl': `${right ? x0 : x0 - 62}%`, '--org': right ? '0 50%' : '100% 50%' } as CSSProperties}>
        <Flashes n={18} xs={[[3, 30], [70, 97]]} y={[40, 64]} />
        <div className="e8-tm__jumbo" aria-hidden={false}>
          <span className="e8-tm__cable" />
          <span className="e8-tm__cable" />
          <div className="e8-tm__face">
            <span className={`e8-tm__side${done && winSide === 0 ? ' is-win' : ''}`}>
              <TeamLogo team={names[0]} size={50} decorative />
              <Led>{a}</Led>
            </span>
            <span className="e8-tm__clock">
              <i>{g.ot ? 'OT' : '4th'}</i>
              <Led className="e8-led--red">{`${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, '0')}`}</Led>
            </span>
            <span className={`e8-tm__side e8-tm__side--r${done && winSide === 1 ? ' is-win' : ''}`}>
              <Led>{h}</Led>
              <TeamLogo team={names[1]} size={50} decorative />
            </span>
          </div>
        </div>
        <div className="e8-tm__field" aria-hidden="true">
          <div className="e8-tm__plane">
            {[0, 1].map((i) => (
              <span key={i} className={`e8-tm__ez e8-tm__ez--${i}`} style={clubVars(names[i])}>
                <TeamLogo team={names[i]} size={84} decorative />
              </span>
            ))}
            <span className="e8-tm__yards" />
            <span className="e8-tm__drive">
              <span className="e8-tm__trail" />
              <span className="e8-tm__fd" />
              <span className="e8-tm__los" />
              <span className="e8-tm__ball">
                <PixelBall />
              </span>
            </span>
          </div>
        </div>
        {([0, 1] as const).map((i) => {
          const gp = qbOf(g, i);
          const card = gp ? lookup(gp) : undefined;
          return (
            <div key={i} className={`e8-tm__qb e8-tm__qb--${i}${done && winSide === i ? ' is-win' : ''}`} style={clubVars(names[i])}>
              {card ? <Stand p={card} sprites={sprites} action={done && winSide === i ? 'celebrate' : 'idle'} scale={1.45} team={names[i]} flip={i === 1} /> : <TeamLogo team={names[i]} size={110} decorative />}
              {gp && <span className="e8-tm__plate">{surnameOf(gp.name)}</span>}
            </div>
          );
        })}
        <Lower kick={`Two-minute drill · ${roundLabel(g)}${g.ot ? ' · overtime' : ''}`} head={`${names[winSide]} by ${margin}`} sub={`${names[0]} at ${names[1]} · ${fmtDate(g.date)}`} club={names[winSide]} pos="tl" />
      </div>
    </Stadium>
  );
};

/** A pixel goalpost on a 40 x 64 grid: padded base, gooseneck stem, crossbar, uprights shaded on one side, a ribbon on each */
const GP_GOLD = '#ffc63e', GP_SHADE = '#c98a14', GP_LIGHT = '#fff0b8';
const PixelPosts = () => {
  const r: [number, number, number, number, string][] = [
    [17, 56, 6, 8, '#1d2a52'], [17, 56, 6, 1, '#34488a'], // the padded base
    [19, 40, 2, 16, GP_GOLD], [21, 40, 1, 16, GP_SHADE], // the stem
    [19, 37, 3, 3, GP_GOLD], [20, 34, 2, 3, GP_GOLD], [21, 34, 1, 6, GP_SHADE], // the gooseneck, leaning back to the bar
    [2, 32, 36, 2, GP_GOLD], [2, 33, 36, 1, GP_SHADE], [2, 32, 36, 1, GP_LIGHT], // the crossbar
    [2, 2, 2, 32, GP_GOLD], [3, 2, 1, 32, GP_SHADE], [2, 2, 1, 32, GP_LIGHT], // left upright
    [36, 2, 2, 32, GP_GOLD], [37, 2, 1, 32, GP_SHADE], [36, 2, 1, 32, GP_LIGHT], // right upright
  ];
  return (
    <svg className="e8-lg__gp" viewBox="0 0 40 64" shapeRendering="crispEdges" aria-hidden="true">
      {r.map(([x, y, w, h, c], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} fill={c} />
      ))}
      <g className="e8-lg__ribbon">
        <rect x={0} y={0} width={1} height={4} fill="#ff5a3c" />
        <rect x={-1} y={1} width={1} height={3} fill="#e23a1e" />
      </g>
      <g className="e8-lg__ribbon e8-lg__ribbon--r">
        <rect x={39} y={0} width={1} height={4} fill="#ff5a3c" />
        <rect x={40} y={1} width={1} height={3} fill="#e23a1e" />
      </g>
    </svg>
  );
};

/* ================================ 3. The long one ================================ */
export const LongOneScene = ({ data, sprites }: { data: LongOneData; sprites: boolean }) => {
  const { game: g, name, yards, kicker } = data;
  const gp = g.players.find((p) => p.name === name && (p.s.fg_long ?? 0) === yards) ?? g.players.find((p) => p.name === name);
  const clubAbbr = gp ? (gp.side === 0 ? g.away : g.home) : g.home;
  const club = abbrName(clubAbbr);
  const dist = useCount(yards, 3200, 1500);
  const good = useAfter(5000);
  return (
    <Stadium club={club} roll={0.9}>
      <div className="e8-lg" style={clubVars(club)}>
        <div className={`e8-lg__posts${good ? ' is-good' : ''}`} aria-hidden="true">
          <PixelPosts />
        </div>
        <div className="e8-lg__flight" aria-hidden="true">
          {[3, 2, 1, 0].map((gh) => (
            <span key={gh} className="e8-lg__ball" style={{ '--g': gh } as CSSProperties}>
              <PixelBall />
            </span>
          ))}
        </div>
        <div className="e8-lg__kicker">
          {kicker ? <Stand p={kicker} sprites={sprites} action={good ? 'celebrate' : 'idle'} scale={1.7} team={club} /> : <TeamLogo team={club} size={130} decorative />}
        </div>
        <div className="e8-lg__led" aria-hidden="true">
          <Led>
            {dist}
            <small> yds</small>
          </Led>
          <Led className={`e8-led--green e8-lg__good${good ? ' is-on' : ''}`}>It&apos;s good</Led>
        </div>
        <Lower kick={`Longest field goal · ${g.season}`} head={displayName(name)} sub={`${club}${clubAbbr === g.away ? ` at ${abbrName(g.home)}` : ` vs ${abbrName(g.away)}`} · ${fmtDate(g.date)}`} club={club} />
      </div>
    </Stadium>
  );
};

/* ================================ 5. Milestone watch ================================ */
export const MilestoneScene = ({ data, sprites }: { data: MilestoneData; sprites: boolean }) => {
  const p = data.player;
  const club = clubOfP(p);
  const pct = Math.min(0.985, data.have / data.mark);
  const have = useCount(data.have, 700, 3000);
  return (
    <Stadium club={club} roll={data.roll}>
      <div className="e8-ms" style={{ ...clubVars(club), '--p': pct } as CSSProperties}>
        <div className="e8-ms__board">
          <span className="e8-ms__cable" aria-hidden="true" />
          <span className="e8-ms__cable" aria-hidden="true" />
          <div className="e8-ms__face">
            <p className="sv-kick">{data.label}</p>
            <Led className="e8-ms__digits">{fmt(have)}</Led>
            <p className="e8-ms__of">of {fmt(data.mark)}</p>
          </div>
        </div>
        <div className="e8-ms__line" aria-hidden="true">
          <span className="e8-ms__track" />
          <span className="e8-ms__fill" />
          <span className="e8-ms__ticks">
            {Array.from({ length: 11 }, (_, i) => (
              <i key={i} />
            ))}
          </span>
          <span className="e8-ms__goal">
            <b>{fmt(data.mark)}</b>
          </span>
        </div>
        <div className="e8-ms__runner">
          <Stand p={p} sprites={sprites} action="run" scale={1.7} team={club} />
        </div>
        <Lower
          pos="tl"
          kick="Milestone watch"
          head={displayName(p.name)}
          sub={`${fmt(data.mark - data.have)} to go · about ${data.games} ${data.games === 1 ? 'game' : 'games'} at his pace`}
          nums={[{ k: `${data.unit} a game`, v: data.perGame >= 10 ? String(Math.round(data.perGame)) : data.perGame.toFixed(1) }]}
          club={club}
        />
      </div>
    </Stadium>
  );
};

/* ================================ 6. Old vs new ================================ */
export const OldVsNewScene = ({ data, sprites }: { data: OldNewData; sprites: boolean }) => {
  const rows = useMemo(() => {
    const a = careerLine(data.old);
    const b = careerLine(data.neu);
    return a.map((r) => ({ label: r.label, o: r.value, n: b.find((x) => x.label === r.label)?.value })).filter((r): r is { label: string; o: number; n: number } => Number.isFinite(r.o) && r.n !== undefined && Number.isFinite(r.n)).slice(0, 3);
  }, [data]);
  const oldClub = clubOfP(data.old);
  const newClub = clubOfP(data.neu);
  return (
    <Stadium club={newClub} roll={0.85}>
      <div className="e8-on">
        <div className="e8-on__then" aria-hidden="true">
          <Stadium club={oldClub} roll={0.1} look="day" />
          <span className="e8-on__grain" />
          <span className="e8-on__vig" />
        </div>
        <span className="e8-on__split" aria-hidden="true" />
        <p className="e8-on__tag e8-on__tag--l">
          Then<small>{data.oldSpan}</small>
        </p>
        <p className="e8-on__tag e8-on__tag--r">
          Now<small>{data.neuSpan}</small>
        </p>
        <div className="e8-on__who e8-on__who--l" style={clubVars(oldClub)}>
          <Stand p={data.old} sprites={sprites} action="idle" scale={2.3} season={data.oldYear} team={oldClub} />
          <span className="e8-on__name">{surnameOf(data.old.name)}</span>
        </div>
        <div className="e8-on__who e8-on__who--r" style={clubVars(newClub)}>
          <Stand p={data.neu} sprites={sprites} action="idle" scale={2.3} season={data.neuYear} team={newClub} flip />
          <span className="e8-on__name">{surnameOf(data.neu.name)}</span>
        </div>
        <div className="e8-on__bars">
          <p className="sv-kick">{data.pos} · career</p>
          {rows.map((r, i) => {
            const tot = Math.max(1, Math.abs(r.o) + Math.abs(r.n));
            return (
              <div key={r.label} className="e8-on__row" style={{ '--i': i } as CSSProperties}>
                <b className={r.o >= r.n ? 'is-lead' : ''}>{fmt(r.o)}</b>
                <span className="e8-on__bar">
                  <i style={{ width: `${(Math.abs(r.o) / tot) * 100}%` }} />
                  <i style={{ width: `${(Math.abs(r.n) / tot) * 100}%` }} />
                  <em>{r.label}</em>
                </span>
                <b className={r.n >= r.o ? 'is-lead' : ''}>{fmt(r.n)}</b>
              </div>
            );
          })}
        </div>
      </div>
    </Stadium>
  );
};

/* ================================ 7. Weather game ================================ */
/** Snow (or rain) falling in three depths, leaning with the game's wind, snow settling in drifts along the bottom edge. Still frame under reduced motion. */
const Blizzard = ({ snow, wind, lite }: { snow: boolean; wind: number; lite: boolean }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const k = lite ? 0.5 : Math.min(0.75, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(cv.clientWidth * k));
    const H = Math.max(1, Math.round(cv.clientHeight * k));
    cv.width = W;
    cv.height = H;
    const still = reducedMotion();
    const N = Math.round((snow ? 520 : 420) * (lite ? 0.45 : 1));
    const lean = (snow ? 40 : 160) * wind * k;
    const fl = Array.from({ length: N }, () => {
      const z = 0.35 + Math.random() * 0.65;
      return { x: Math.random() * W, y: Math.random() * H, z, ph: Math.random() * 6.28 };
    });
    const BIN = 6 * k;
    const drift = new Float32Array(Math.ceil(W / BIN) + 2);
    const maxH = H * 0.07;
    let raf = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, W, H);
      for (const f of fl) {
        if (!still) {
          if (snow) {
            f.y += (60 + 120 * f.z) * k * dt;
            f.x += (lean * f.z + Math.sin(now / 900 + f.ph) * 14 * k) * dt;
          } else {
            f.y += (900 * f.z + 300) * k * dt;
            f.x += lean * f.z * dt * 3;
          }
          if (f.y > H) {
            if (snow) {
              const b = Math.min(drift.length - 1, Math.max(0, Math.floor(f.x / BIN)));
              drift[b] = Math.min(maxH, drift[b] + 0.35 * k * f.z);
            }
            f.y = -4;
            f.x = Math.random() * W * 1.2 - W * 0.1;
          }
          if (f.x > W + 10) f.x = -10;
          if (f.x < -10) f.x = W + 10;
        }
        if (snow) {
          const s = Math.max(1, Math.round((2 + 4 * f.z) * k));
          ctx.fillStyle = `rgba(255,255,255,${0.45 + 0.5 * f.z})`;
          ctx.fillRect(Math.round(f.x), Math.round(f.y), s, s);
        } else {
          ctx.strokeStyle = `rgba(190,215,255,${0.25 + 0.4 * f.z})`;
          ctx.lineWidth = Math.max(1, 1.6 * f.z * k);
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x + lean * f.z * 0.05, f.y + 20 * f.z * k);
          ctx.stroke();
        }
      }
      if (snow) {
        for (let i = 1; i < drift.length - 1; i++) drift[i] = drift[i] * 0.9 + (drift[i - 1] + drift[i + 1]) * 0.05;
        ctx.fillStyle = '#eef4fc';
        ctx.beginPath();
        ctx.moveTo(0, H);
        for (let i = 0; i < drift.length; i++) ctx.lineTo(i * BIN, H - drift[i] * (0.6 + 0.4 * Math.sin(i * 0.7)));
        ctx.lineTo(W, H);
        ctx.closePath();
        ctx.fill();
      }
      if (!still) raf = requestAnimationFrame(draw);
    };
    // a still frame starts with drifts already banked
    if (still && snow) for (let i = 0; i < drift.length; i++) drift[i] = maxH * (0.35 + 0.5 * Math.abs(Math.sin(i * 0.31)));
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [snow, wind, lite]);
  return <canvas ref={ref} className="e8-wx__canvas" aria-hidden="true" />;
};

const Who = ({ gp, lookup, sprites, club, flip }: { gp: GamePlayer; lookup: (gp: GamePlayer) => Player | undefined; sprites: boolean; club: string; flip: boolean }) => {
  const card = lookup(gp);
  return (
    <div className={`e8-wx__who e8-wx__who--${flip ? 'r' : 'l'}`} style={clubVars(club)}>
      {card ? <Stand p={card} sprites={sprites} scale={1.5} team={club} flip={flip} /> : <TeamLogo team={club} size={120} decorative />}
      <span className="e8-wx__breath" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="e8-wx__nm">{surnameOf(gp.name)}</span>
    </div>
  );
};

const TICK: [string, string][] = [
  ['passing_yards', 'pass yds'],
  ['rushing_yards', 'rush yds'],
  ['def_sacks', 'sacks'],
  ['fg_made', 'FG'],
];
export const WeatherGameScene = ({ data, lookup, sprites }: { data: WxGameData; lookup: (gp: GamePlayer) => Player | undefined; sprites: boolean }) => {
  const g = data.game;
  const home = abbrName(g.home);
  const away = abbrName(g.away);
  const t = Math.round(g.temp ?? 0);
  const snow = data.fx === 'snow';
  const { lite } = usePerfMode();
  const fill = Math.min(1, Math.max(0.04, (t + 10) / 80));
  const items = useMemo(() => {
    const out: { k: string; t: string }[] = [];
    if (g.team) {
      TICK.forEach(([col, label]) => {
        const a = g.team![0][col];
        const h = g.team![1][col];
        if (a !== undefined && h !== undefined) out.push({ k: label.toUpperCase(), t: `${g.away} ${Math.round(a)} · ${g.home} ${Math.round(h)}` });
      });
    }
    return out;
  }, [g]);
  const stars = useMemo(() => {
    const pod = podiumOf(g);
    const l = pod.find((p) => p.side === 0);
    const r = pod.find((p) => p.side === 1);
    return { l, r };
  }, [g]);
  const set = (
    <span className="sv-sb__set">
      {items.map((it, i) => (
        <span key={i} className="sv-sb__item">
          <em>{it.k}</em>
          {it.t}
        </span>
      ))}
    </span>
  );
  return (
    <Stadium club={home} roll={data.roll} look={snow ? 'snow' : 'night'}>
      <div className={`e8-wx${snow ? ' e8-wx--snow' : ' e8-wx--rain'}`} style={{ ...clubVars(home), '--wind': data.wind, '--fill': fill } as CSSProperties}>
        <span className="e8-wx__frost" aria-hidden="true" />
        <div className="e8-wx__board" aria-hidden="false">
          <span className="e8-wx__ice">
            {Array.from({ length: 14 }, (_, i) => (
              <i key={i} style={{ '--h': `${10 + ((i * 7) % 5) * 7}px` } as CSSProperties} />
            ))}
          </span>
          <TeamLogo team={away} size={46} decorative />
          <Led>{g.awayScore}</Led>
          <Led className="e8-led--dim">–</Led>
          <Led>{g.homeScore}</Led>
          <TeamLogo team={home} size={46} decorative />
        </div>
        <div className="e8-wx__thermo">
          <span className="e8-wx__tube">
            <i className="e8-wx__mercury" />
            <i className="e8-wx__freeze">32</i>
          </span>
          <span className="e8-wx__bulb" />
          <Led className="e8-wx__deg">
            {t}
            <small>°F</small>
          </Led>
        </div>
        {stars.l && <Who gp={stars.l} lookup={lookup} sprites={sprites} club={away} flip={false} />}
        {stars.r && <Who gp={stars.r} lookup={lookup} sprites={sprites} club={home} flip />}
        <Blizzard snow={snow} wind={data.wind} lite={lite} />
        {items.length > 0 && (
          <div className="sv-sb__ticker e8-wx__ticker">
            <span className="sv-sb__tag">Box score</span>
            <span className="sv-sb__crawl">
              <span className="sv-sb__track">
                {set}
                {set}
              </span>
            </span>
          </div>
        )}
        <Lower
          kick={`Weather game · ${roundLabel(g)}`}
          head={`${g.stadium ?? home}`}
          sub={`${roofLabel(g.roof)}${g.wind ? ` · wind ${Math.round(g.wind)} mph` : ''} · ${fmtDate(g.date)}`}
          club={home}
        />
      </div>
    </Stadium>
  );
};

/* ================================ 8. Hometown ================================ */
export const HometownScene = ({ data, sprites }: { data: HometownData; sprites: boolean }) => {
  const s = data.school;
  const info = markInfo(s);
  // the best in the middle, the rest fanning out (the line-up's order)
  const order: Player[] = [];
  data.players.forEach((p, i) => (i % 2 ? order.push(p) : order.unshift(p)));
  const best = data.players[0];
  return (
    <div className="e8-ht" style={schoolColors(s)}>
      <span className="e8-ht__sky" aria-hidden="true" />
      <span className="e8-ht__stands" aria-hidden="true" />
      <span className="e8-ht__crowd" aria-hidden="true" />
      <span className="e8-ht__pennants" aria-hidden="true">
        {Array.from({ length: 13 }, (_, i) => (
          <i key={i} style={{ '--i': i } as CSSProperties} />
        ))}
      </span>
      {[0, 1].map((i) => (
        <span key={i} className={`e8-ht__tower e8-ht__tower--${i}`} aria-hidden="true">
          {Array.from({ length: 12 }, (_, j) => (
            <i key={j} />
          ))}
        </span>
      ))}
      <div className="e8-ht__mural" aria-hidden="true">
        {info && <CollegeMark info={info} size={250} />}
        <b>{s.name}</b>
      </div>
      <span className="e8-ht__turf" aria-hidden="true" />
      <span className="e8-ht__paint" aria-hidden="true" style={{ fontSize: `${Math.min(8, 112 / Math.max(8, s.name.length))}vw` }}>
        {s.name}
      </span>
      <ul className="e8-ht__row">
        {order.map((p, i) => {
          const club = clubOfP(p);
          const lead = p === best;
          return (
            <li key={p.name + i} className={`e8-ht__man${lead ? ' is-best' : ''}`} style={{ ...clubVars(club), '--i': i } as CSSProperties}>
              <Stand p={p} sprites={sprites} action={lead ? 'celebrate' : 'idle'} scale={lead ? 1.55 : 1.3} team={club} />
              <span className="e8-ht__plate">
                <TeamLogo team={club} size={20} decorative />
                <b>{surnameOf(p.name)}</b>
              </span>
            </li>
          );
        })}
      </ul>
      <div className="e8-lt e8-lt--bl" style={{ '--k1': 'var(--cl-sl)', '--k1d': 'var(--cl-sc)' } as CSSProperties}>
        <p className="sv-kick">Hometown · best in the league</p>
        <h2 className="e8-lt__head">{s.name}</h2>
        <p className="e8-lt__sub">
          {displayName(best.name)} leads · {fmt(best.careerLegacy)} Career Legacy
        </p>
      </div>
    </div>
  );
};
