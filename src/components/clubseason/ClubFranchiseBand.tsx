import { useMemo } from 'react';
import { useAllTimeRecords, pctText, winPct, type AllTimeRecord } from '@/components/teams/nfl/allTime';

interface Metric { val: number; rank: number }
const rankOf = (all: AllTimeRecord[], me: AllTimeRecord, f: (r: AllTimeRecord) => number, high = true): Metric => {
  const v = f(me);
  return { val: v, rank: all.filter((o) => (high ? f(o) > v + 1e-9 : f(o) < v - 1e-9)).length + 1 };
};
const perGame = (n: number, r: AllTimeRecord) => n / Math.max(1, r.gp);
const one = (n: number) => n.toFixed(1);
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;

/**
 * The Franchise poster's foot (owner: "the franchise tab still has the season defense and offense metrics there should
 * be others for that tab"): the same two halves as the season poster's offense / defense band, over every completed
 * season instead, each figure ranked against the league's franchises. Winning: win %, seasons above .500, division
 * titles; scoring: points scored and allowed per game and the margin. From the season files (allTime.ts).
 */
const ClubFranchiseBand = ({ club }: { club: string }) => {
  const at = useAllTimeRecords();
  const rows = useMemo(() => {
    const me = at?.byClub.get(club);
    if (!at || !me || !me.gp) return null;
    const all = [...at.byClub.values()].filter((r) => r.gp > 0);
    const win = rankOf(all, me, winPct);
    const diff = rankOf(all, me, (r) => perGame(r.pf - r.pa, r));
    return [
      { id: 'win', label: 'Winning', big: win, stats: [
        { k: 'Win %', m: win, f: pctText },
        { k: 'Winning yrs', m: rankOf(all, me, (r) => r.winning), f: String },
        { k: 'Div titles', m: rankOf(all, me, (r) => r.divTitles), f: String },
      ] },
      { id: 'pts', label: 'Scoring', big: diff, stats: [
        { k: 'Pts/g', m: rankOf(all, me, (r) => perGame(r.pf, r)), f: one },
        { k: 'Allowed/g', m: rankOf(all, me, (r) => perGame(r.pa, r), false), f: one },
        { k: 'Margin/g', m: diff, f: signed },
      ] },
    ];
  }, [at, club]);
  if (!rows || !at) return null;
  return (
    <div className="fp__ops" role="group" aria-label={`All-time winning and scoring, ${at.from} to ${at.to}, ranked against the league`}>
      {rows.map((r) => (
        <div key={r.id} className="fp__op">
          <p className="fp__op-h">
            <b className="num">#{r.big.rank}</b>
            <small>{r.label}</small>
          </p>
          <p className="fp__op-m">
            {r.stats.map((s) => (
              <span key={s.k} data-top={s.m.rank <= 5}>
                <b className="num">{s.f(s.m.val)}</b>
                <small>{s.k}</small>
                <i>#{s.m.rank}</i>
              </span>
            ))}
          </p>
        </div>
      ))}
    </div>
  );
};

export default ClubFranchiseBand;
