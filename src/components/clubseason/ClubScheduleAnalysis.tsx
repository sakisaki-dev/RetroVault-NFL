import { useMemo, type ReactElement } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import CountUp, { CountText } from '@/components/brand/CountUp';
import { Reveal } from '@/components/motion/Reveal';
import { ordinal } from './ClubSeasonHero';
import type { BoardKey, LeagueBoard, ScheduleAnalysis } from '@/utils/scheduleAnalysis';
import ClubRankPeek from './ClubRankPeek';

const one = (n: number) => n.toFixed(1);
const pct3 = (n: number) => n.toFixed(3).replace(/^0/, '');
const rec = (w: number, l: number, t = 0) => `${w}-${l}${t ? `-${t}` : ''}`;

/** The chart's frame: 18 weeks across, margins up to ±32 points either side of the line */
const W = 360;
const H = 150;
const PAD = 16;
const MID = 70;
const CAP = 32;

/**
 * The schedule against its closing lines, as a scoreboard (owner's pick, concept B): wins against the wins the moneylines
 * expected, strength of schedule and the record against winning clubs on top; points for and against the implied
 * totals, against the spread and over / under below; then every week's margin as a bar with the closing spread as a
 * line over it. Figures roll in like an odometer, the bars grow out of the zero line and the spread line draws across.
 */
interface Props {
  a: ScheduleAnalysis;
  /** This club's code, and every club's board for a figure (null: no league data, the figures stay plain) */
  abbr?: string;
  boards?: Partial<Record<BoardKey, LeagueBoard>> | null;
  onOpenClub?: (abbr: string) => void;
}

/** This club's place on a board (ties share it), null when unranked */
const placeOf = (b: LeagueBoard | undefined, abbr: string | undefined): number | null => {
  if (!b || !abbr) return null;
  const i = b.rows.findIndex((r) => r.abbr === abbr);
  if (i < 0 || b.rows[i].v == null) return null;
  const first = b.rows.findIndex((r) => r.display === b.rows[i].display && r.v != null);
  return first + 1;
};

const ClubScheduleAnalysis = ({ a, abbr, boards, onOpenClub }: Props) => {
  const step = a.weeks.length > 1 ? (W - PAD * 2) / (a.weeks.length - 1) : 0;
  const x = (i: number) => PAD + i * step;
  const y = (v: number) => MID - (Math.max(-CAP, Math.min(CAP, v)) / CAP) * (MID - 10);
  const line = useMemo(() => {
    const pts = a.weeks.map((w, i) => (w.fav == null ? null : `${x(i).toFixed(1)},${y(w.fav).toFixed(1)}`)).filter(Boolean);
    return pts.length > 1 ? `M${pts.join(' L')}` : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.weeks]);
  const barW = Math.max(4, Math.min(12, step * 0.6));
  type Cell = { id: BoardKey; k: string; v: string; sub: string; gold?: boolean };
  const top: Cell[] = [];
  top.push({ id: 'wins', k: 'Wins', v: String(a.wins), sub: a.xw != null ? `vs ${one(a.xw)} expected` : `${a.played} games`, gold: true });
  if (a.sos != null) top.push({ id: 'sos', k: 'SOS', v: pct3(a.sos), sub: a.sosRank ? `${ordinal(a.sosRank)} hardest of ${a.clubs}` : 'opponents’ win %' });
  if (a.vsWinning.n) top.push({ id: 'vs500', k: 'vs .500+', v: rec(a.vsWinning.w, a.vsWinning.l, a.vsWinning.t), sub: `${a.vsWinning.n} game${a.vsWinning.n === 1 ? '' : 's'}` });
  const row: Cell[] = [
    { id: 'pf', k: 'Pts for', v: one(a.pf), sub: a.ipf != null ? `${one(a.ipf)} implied` : 'a game' },
    { id: 'pa', k: 'Pts agn', v: one(a.pa), sub: a.ipa != null ? `${one(a.ipa)} implied` : 'a game' },
  ];
  if (a.ats) row.push({ id: 'ats', k: 'ATS', v: rec(a.ats[0], a.ats[1], a.ats[2]), sub: 'covers' });
  if (a.ou) row.push({ id: 'ou', k: 'O/U', v: rec(a.ou[0], a.ou[1], a.ou[2]), sub: 'over-under' });
  const diff = a.xw != null ? a.xwWins - a.xw : null;
  const peek = (id: BoardKey, label: string, el: ReactElement) => {
    const b = boards?.[id];
    if (!b || !abbr || !onOpenClub) return el;
    return <ClubRankPeek key={id} me={abbr} getBoard={() => b} onOpenClub={onOpenClub}>{el}</ClubRankPeek>;
  };
  const rk = (id: BoardKey) => {
    const p = placeOf(boards?.[id], abbr);
    return p ? <span className={p <= 5 ? 'sa__rk is-top' : 'sa__rk'}>{ordinal(p)}</span> : null;
  };
  const cell = (c: Cell, big: boolean) =>
    peek(
      c.id,
      c.k,
      <button key={c.k} type="button" className="sa__cell" aria-label={`${c.k} ${c.v}, ${c.sub}. Show every club`}>
        <span className="sa__k">{c.k}{c.id !== 'sos' && rk(c.id)}</span>
        <b className={big ? (c.gold ? 'sa__big is-gold num' : 'sa__big num') : 'num'}><CountText text={c.v} /></b>
        <span className="sa__sub">{c.sub}</span>
      </button>,
    );
  return (
    <div className="sa">
      <div className="sa__top" style={{ gridTemplateColumns: `repeat(${top.length}, minmax(0, 1fr))` }}>
        {top.map((c) => cell(c, true))}
      </div>
      {a.xw != null && (
        <Reveal className="sa__xw" aria-label={`${a.xwWins} wins against ${one(a.xw)} expected by the closing moneylines`}>
          <span className="sa__track"><i className="mo-grow" style={{ width: `${Math.min(100, (a.xwWins / a.xwGames) * 100)}%` }} /><b style={{ left: `${(a.xw / a.xwGames) * 100}%` }} /></span>
          {diff != null &&
            peek(
              'xw',
              'Wins over expected',
              <button type="button" className="sa__xwb" aria-label={`Wins over expected ${diff >= 0 ? '+' : '−'}${one(Math.abs(diff))}. Show every club`}>
                <em className={diff >= 0 ? 'is-up num' : 'is-dn num'}>{diff >= 0 ? '+' : '−'}<CountUp value={Math.abs(diff)} decimals={1} /></em>
                {rk('xw')}
              </button>,
            )}
        </Reveal>
      )}
      <div className="sa__row" style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}>
        {row.map((c) => cell(c, false))}
      </div>
      <Reveal className="sa__chart">
        <span className="sa__k">
          Margin vs the line · weeks {a.weeks[0]?.week}–{a.weeks[a.weeks.length - 1]?.week}
          <InfoTip>Bars: each game's final margin. Gold line: the closing spread (how many points the club was favoured by). Expected wins add up each game's moneyline chance with the bookmaker's cut taken out; implied points are (total ± spread) / 2. SOS: the average final win % of the clubs faced. Regular season.</InfoTip>
        </span>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Each week's final margin against the closing spread">
          <line x1={PAD - 8} x2={W - PAD + 8} y1={MID} y2={MID} className="sa__zero" />
          {a.weeks.map((w, i) => {
            const h = Math.abs(y(w.margin) - MID);
            return (
              <rect
                key={w.week}
                x={x(i) - barW / 2}
                y={w.margin >= 0 ? MID - h : MID}
                width={barW}
                height={Math.max(1, h)}
                rx={2}
                className={`sa__bar ${w.margin >= 0 ? 'is-up' : 'is-dn'}`}
                style={{ ['--i' as string]: i }}
              >
                <title>{`Week ${w.week} ${w.opp}: ${w.margin > 0 ? '+' : ''}${w.margin}${w.fav != null ? `, line ${w.fav > 0 ? '−' : '+'}${Math.abs(w.fav)}` : ''}`}</title>
              </rect>
            );
          })}
          {line && <path d={line} pathLength={1} className="sa__line mo-draw" />}
          {a.weeks.map((w, i) => w.fav != null && <circle key={w.week} cx={x(i)} cy={y(w.fav)} r={2.6} className="sa__dot mo-dot" style={{ ['--i' as string]: i }} />)}
          {a.weeks.map((w, i) => (
            <text key={w.week} x={x(i)} y={H - 2} className="sa__wk">{w.week}</text>
          ))}
        </svg>
        <p className="sa__leg"><span><i className="is-bar" />Actual margin</span><span><i className="is-line" />Closing spread</span></p>
        {a.stretch && (
          <p className="sa__sub">Toughest stretch: weeks {a.stretch.from}–{a.stretch.to} ({a.stretch.opps.join(', ')}), {pct3(a.stretch.pct)}</p>
        )}
      </Reveal>
    </div>
  );
};

export default ClubScheduleAnalysis;
