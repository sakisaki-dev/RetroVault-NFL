import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import ClubWordmark from '@/components/brand/ClubWordmark';
import { ArcadeToggle } from '@/components/arcade';
import { teamVars } from '@/components/news/clubArt';
import { findNFLTeam } from '@/utils/nflTeams';
import { openTeamPage } from '@/utils/teamSearch';
import { useMedia } from '@/components/teamlab/useMedia';
import './playoffBracket.css';

/**
 * Playoffs tab, "Bracket" (owner picked A from the mockups): the seeds as they stand set as the bracket they make. AFC
 * left, NFC right, the Super Bowl in the middle under stadium lights; phones show one conference at a time, rounds
 * stacked. Wild-card games are the real matchups (2 v 7, 3 v 6, 4 v 5, seed 1 on the bye); later rounds are drawn
 * dashed and assume the higher seed wins, so the NFL's reseeding sends seed 1 to the lowest seed left (4). Rows open
 * the club. Rules only: the seed order comes from PlayoffRace's seedOrder.
 */
export type BracketTeam = { abbr: string; w: number; l: number; t: number };
type Conf = 'AFC' | 'NFC';
type Side = 'l' | 'r';

const rec = (r: BracketTeam) => `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const roman = (n: number) => {
  const m: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of m) while (n >= v) { out += s; n -= v; }
  return out;
};

// seed pairs per round (1-based seeds); projected rounds assume the higher seed wins
const WC: [number, number | null][] = [[1, null], [2, 7], [3, 6], [4, 5]];
const DIV: [number, number][] = [[1, 4], [2, 3]];
const CONF: [number, number][] = [[1, 2]];
// which games feed which (by index), for the wires
const FEED: Record<'div' | 'conf', number[][]> = { div: [[0, 3], [1, 2]], conf: [[0, 1]] };

const Team = ({ r, seed }: { r: BracketTeam; seed: number }) => {
  const nick = nickOf(r.abbr);
  return (
    <button
      type="button"
      className="pb-t"
      style={{ ...(teamVars(nick) as CSSProperties), '--pb-logo': `url(${findNFLTeam(r.abbr)?.logoUrl ?? ''})` } as CSSProperties}
      onClick={() => openTeamPage(nick)}
      aria-label={`Seed ${seed}: ${nick}, ${rec(r)}. Open the team`}
    >
      <span className="pb-s">{seed}</span>
      <TeamLogo team={nick} decorative className="pb-logo" />
      <ClubWordmark team={r.abbr} className="pb-wmk" fallback={<b className="pb-abbr">{r.abbr}</b>} />
      <em className="pb-rec">{rec(r)}</em>
    </button>
  );
};

const Match = ({ teams, seeds, proj, bye, final, k, d }: { teams: BracketTeam[]; seeds: number[]; proj?: boolean; bye?: boolean; final?: boolean; k: string; d: number }) => (
  <div className={cn('pb-m', proj && 'is-proj', bye && 'is-bye', final && 'is-final')} data-k={k} style={{ '--pb-d': `${d}s` } as CSSProperties}>
    {bye && <span className="pb-cap">First-round bye</span>}
    {teams.map((t, i) => <Team key={t.abbr} r={t} seed={seeds[i]} />)}
  </div>
);

const roundsOf = (order: BracketTeam[]) => {
  const at = (s: number) => order[s - 1];
  const ok = order.length >= 7;
  return {
    ok,
    wc: WC.map(([a, b]) => (b == null ? { teams: [at(a)], seeds: [a] } : { teams: [at(a), at(b)], seeds: [a, b] })),
    div: DIV.map(([a, b]) => ({ teams: [at(a), at(b)], seeds: [a, b] })),
    conf: CONF.map(([a, b]) => ({ teams: [at(a), at(b)], seeds: [a, b] })),
  };
};

const Column = ({ side, round, conf, games, base }: { side: Side; round: 'wc' | 'div' | 'conf'; conf: Conf; games: { teams: BracketTeam[]; seeds: number[] }[]; base: number }) => (
  <div className="pb-col" data-r={round}>
    <span className="pb-rh">{round === 'wc' ? 'Wild card' : round === 'div' ? 'Divisional' : `${conf} title`}</span>
    {games.map((g, i) => (
      <Match key={i} k={`${side}-${round}-${i}`} teams={g.teams} seeds={g.seeds} proj={round !== 'wc'} bye={round === 'wc' && g.teams.length === 1} d={base + i * 0.08} />
    ))}
  </div>
);

// The Super Bowl trophy as pixel art (16 × 26): a silver football on a tapering stem, on a gold-banded base.
const TROPHY_ROWS = [
  '................',
  '.....dssssd.....',
  '...dsSSSSSssd...',
  '..dsSSWSWSSssd..',
  '..dsSWWWWWSssd..',
  '..dsSSWSWSSssd..',
  '...dsssssssd....',
  '.....dssssd.....',
  '......dSsd......',
  '.....dsSssd.....',
  '......dSsd......',
  '......dSsd......',
  '......dSsd......',
  '......dSsd......',
  '.....dsSssd.....',
  '.....dsSssd.....',
  '.....dsSssd.....',
  '....dssSsssd....',
  '....dssSsssd....',
  '...dsssSssssd...',
  '...dddddddddd...',
  '..gGGGGGGGGGGg..',
  '..gGgggggggggg..',
  '..gggggggggggg..',
  '..bbbbbbbbbbbb..',
  '................',
];
const TROPHY_INK: Record<string, string> = { d: '#5d6678', s: '#aab3c4', S: '#eef2f8', W: '#ffffff', g: '#b8913f', G: '#f3d27e', b: '#7a5a22' };
const TROPHY_PX = TROPHY_ROWS.flatMap((row, y) => [...row].flatMap((c, x) => (TROPHY_INK[c] ? [{ x, y, f: TROPHY_INK[c] }] : [])));
const SPARKS = [[1, 3], [14, 6], [0, 13], [15, 16], [2, 20], [13, 1]];

const Trophy = () => (
  <span className="pb-trophy">
    <svg viewBox="0 0 16 26" shapeRendering="crispEdges" aria-hidden="true">
      {TROPHY_PX.map((p) => <rect key={`${p.x}-${p.y}`} x={p.x} y={p.y} width="1.02" height="1.02" fill={p.f} />)}
    </svg>
    {SPARKS.map(([x, y], i) => (
      <i key={i} className="pb-spark" style={{ left: `${(x / 16) * 100}%`, top: `${(y / 26) * 100}%`, animationDelay: `${i * 0.45}s` } as CSSProperties} />
    ))}
  </span>
);

/** Pixel confetti drifting down behind the Super Bowl (a few squares; off with reduced motion). */
const CONFETTI = ['#f6c343', '#ffffff', '#e8384f', '#3d7dd8', '#f6c343', '#ffffff', '#4cc38a', '#f6c343', '#e8384f', '#ffffff'];
const Confetti = () => (
  <span className="pb-confetti" aria-hidden>
    {CONFETTI.map((c, i) => (
      <i key={i} style={{ left: `${6 + ((i * 37) % 88)}%`, background: c, animationDelay: `${(i * 0.7) % 5}s`, animationDuration: `${5 + (i % 4)}s` } as CSSProperties} />
    ))}
  </span>
);

/** The lines between rounds, measured from the drawn boxes (and redrawn when the bracket resizes). */
const useWires = (on: boolean) => {
  const ref = useRef<HTMLDivElement>(null);
  const [paths, setPaths] = useState<{ d: string; len: number; delay: number; proj: boolean; run?: boolean }[]>([]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const draw = () => {
      const R = el.getBoundingClientRect();
      const box = (k: string) => {
        const n = el.querySelector(`[data-k="${k}"]`);
        if (!n) return null;
        const r = n.getBoundingClientRect();
        return { l: r.left - R.left, r: r.right - R.left, y: r.top - R.top + r.height / 2 };
      };
      const out: { d: string; len: number; delay: number; proj: boolean; run?: boolean }[] = [];
      const link = (f: ReturnType<typeof box>, t: ReturnType<typeof box>, side: Side, delay: number, proj: boolean, run = false) => {
        if (!f || !t) return;
        const x1 = side === 'l' ? f.r : f.l;
        const x2 = side === 'l' ? t.l : t.r;
        const mx = (x1 + x2) / 2;
        out.push({ d: `M${x1} ${f.y}H${mx}V${t.y}H${x2}`, len: Math.abs(x2 - x1) + Math.abs(t.y - f.y) + 4, delay, proj, run });
      };
      (['l', 'r'] as const).forEach((s) => {
        FEED.div.forEach((src, ti) => src.forEach((si) => link(box(`${s}-wc-${si}`), box(`${s}-div-${ti}`), s, 0.55, false)));
        FEED.conf.forEach((src, ti) => src.forEach((si) => link(box(`${s}-div-${si}`), box(`${s}-conf-${ti}`), s, 1.1, false)));
        link(box(`${s}-conf-0`), box('sb'), s, 1.6, true);
        // the top seed's projected road (bye → divisional → title → Super Bowl), a light that runs along it on a loop
        link(box(`${s}-wc-0`), box(`${s}-div-0`), s, 2.2, false, true);
        link(box(`${s}-div-0`), box(`${s}-conf-0`), s, 2.6, false, true);
        link(box(`${s}-conf-0`), box('sb'), s, 3.0, false, true);
      });
      setPaths(out);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [on]);
  return { ref, paths };
};

const PlayoffBracket = ({ order, season }: { order: Record<Conf, BracketTeam[]>; season: number }) => {
  const wide = useMedia('(min-width: 900px)');
  const [conf, setConf] = useState<Conf>('AFC');
  const A = roundsOf(order.AFC);
  const N = roundsOf(order.NFC);
  const { ref, paths } = useWires(wide && A.ok && N.ok);
  if (!A.ok || !N.ok) return null;
  const sb = { teams: [order.AFC[0], order.NFC[0]], seeds: [1, 1] };
  const sbName = `Super Bowl ${roman(season - 1965)}`;

  if (!wide) {
    const C = conf === 'AFC' ? A : N;
    return (
      <div className="pb pb--phone">
        <div className="pb-stage">
          <div className="pb-ph">
            <ArcadeToggle<Conf> label="Conference" size="sm" value={conf} onChange={setConf} options={[{ value: 'AFC', label: 'AFC' }, { value: 'NFC', label: 'NFC' }]} />
          </div>
          <div className="pb-rnd" key={conf}>
            <p className="pb-rh2">Wild card</p>
            {C.wc.map((g, i) => <Match key={i} k={`p-wc-${i}`} teams={g.teams} seeds={g.seeds} bye={g.teams.length === 1} d={0.05 + i * 0.08} />)}
            <p className="pb-rh2">Divisional · projected</p>
            <div className="pb-two">{C.div.map((g, i) => <Match key={i} k={`p-div-${i}`} teams={g.teams} seeds={g.seeds} proj d={0.5 + i * 0.08} />)}</div>
            <p className="pb-rh2">{conf} title · projected</p>
            <Match k="p-conf" teams={C.conf[0].teams} seeds={C.conf[0].seeds} proj d={0.8} />
            <p className="pb-rh2">{sbName}</p>
            <div className="pb-sbp">
              <Trophy />
              <Match k="p-sb" teams={sb.teams} seeds={sb.seeds} proj final d={1} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pb">
      <div className="pb-stage">
        <i className="pb-beam pb-beam--l" aria-hidden />
        <i className="pb-beam pb-beam--r" aria-hidden />
        <div className="pb-br" ref={ref}>
          <Column side="l" round="wc" conf="AFC" games={A.wc} base={0.05} />
          <Column side="l" round="div" conf="AFC" games={A.div} base={0.6} />
          <Column side="l" round="conf" conf="AFC" games={A.conf} base={1.15} />
          <div className="pb-col pb-sb">
            <Confetti />
            <span className="pb-sbk">{sbName}</span>
            <Trophy />
            <Match k="sb" teams={sb.teams} seeds={sb.seeds} proj final d={1.7} />
          </div>
          <Column side="r" round="conf" conf="NFC" games={N.conf} base={1.15} />
          <Column side="r" round="div" conf="NFC" games={N.div} base={0.6} />
          <Column side="r" round="wc" conf="NFC" games={N.wc} base={0.05} />
          <svg className="pb-wires" aria-hidden>
            {paths.map((p, i) => (
              <path key={i} d={p.d} className={cn(p.proj && 'is-proj', p.run && 'is-run')} style={{ '--pb-len': p.len, '--pb-d': `${p.delay}s` } as CSSProperties} />
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
};

export default PlayoffBracket;
