import { useClubOffDef, type Metric } from '@/utils/clubOffDef';
import { CountText } from '@/components/brand/CountUp';
import { stag } from '@/components/motion/Reveal';

const one = (n: number) => n.toFixed(1);
const whole = (n: number) => Math.round(n).toString();

/**
 * The bottom of the club poster: one row of two equal halves on the poster's own background, like the corner stats, offense left and defense right. The big figure is the
 * league rank by points per game (scored / allowed), then three numbers each with its own league rank (a gold rank is a
 * top five). Figures come from the season's box scores (utils/clubOffDef).
 */
const ClubOffDefBand = ({ club, year, tiles = false }: { club: string; year: number | undefined; tiles?: boolean }) => {
  const d = useClubOffDef(club, year);
  if (!d) return null;
  const rows: { id: string; label: string; big: Metric; stats: { k: string; m: Metric; f: (n: number) => string }[] }[] = [
    { id: 'off', label: 'Offense', big: d.off.pts, stats: [{ k: 'Pts/g', m: d.off.pts, f: one }, { k: 'Yds/g', m: d.off.yds, f: whole }, { k: 'Giveaways/g', m: d.off.give, f: (n) => n.toFixed(2) }] },
    { id: 'def', label: 'Defense', big: d.def.pts, stats: [{ k: 'Pts/g', m: d.def.pts, f: one }, { k: 'Yds/g', m: d.def.yds, f: whole }, { k: 'Takeaways/g', m: d.def.take, f: (n) => n.toFixed(2) }] },
  ];
  if (tiles) {
    // the This season tab (owner's pick, concept A): offense and defense as two raised tiles under the poster, figures rolling in
    return (
      <div className="cs-od" role="group" aria-label="Offense and defense, ranked against the league">
        {rows.map((r, i) => (
          <div key={r.id} className="cs-od__t mo-rise" style={stag(i, 70)}>
            <small>{r.label}</small>
            <b className={r.big.rank <= 5 ? 'cs-od__rk is-top num' : 'cs-od__rk num'}><CountText text={`#${r.big.rank}`} /></b>
            <p className="cs-od__m">
              {r.stats.map((s) => (
                <span key={s.k} data-top={s.m.rank <= 5}>
                  <b className="num"><CountText text={s.f(s.m.val)} /></b>
                  <small>{s.k.replace('aways/g', '/g')}</small>
                  <i>#{s.m.rank}</i>
                </span>
              ))}
            </p>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="fp__ops" role="group" aria-label="Offense and defense, ranked against the league">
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

export default ClubOffDefBand;
