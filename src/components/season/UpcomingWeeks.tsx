import { useMemo, useState } from 'react';
import { listIn, stag } from '@/components/motion/Reveal';
import { regularGameId, useGameIds } from '@/utils/nflGames';
import { useUpcoming } from '@/utils/seasonLive';
import { DAY_LONG, TZ_LABEL, kickPT } from '@/utils/tz';
import type { PickGame, PlayoffOdds } from '@/utils/playoffOdds';
import { useClubStars } from './PlayoffRace';
import { Banner, clock, dateText, groupBy, useStarters } from './ThisWeek';
import { findNFLTeam } from '@/utils/nflTeams';
import './odds.css';

/** A game that has no line yet: the same banner row, without win chances or records. */
// standard normal CDF (Abramowitz-Stegun 7.1.26 erf)
const phi = (x: number) => {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
};
/** A game with no line yet: the site's rating model (playoff_odds.json method), club records as they stand now. */
const bareGame = (g: { week: number; away: string; home: string; day: string; date: string; time: string }, odds: PlayoffOdds): PickGame => {
  const a = odds.clubs[g.away];
  const h = odds.clubs[g.home];
  const rec = (c?: { w: number; l: number; t: number }) => (c ? `${c.w}-${c.l}${c.t ? `-${c.t}` : ''}` : '');
  return {
    id: `${odds.season}_${g.week}_${g.away}_${g.home}`, week: g.week, away: g.away, home: g.home, day: g.day, date: g.date, time: g.time,
    line: null, pHome: a && h ? phi((h.rating - a.rating + odds.method.hfa) / odds.method.sigma) : 0.5, basis: 'rating',
    awayRec: rec(a), homeRec: rec(h), ratings: [a?.rating ?? 0, h?.rating ?? 0], gotw: false,
  };
};

/** One coming week, built only when it is asked for: the day headers and banner rows of This Week. */
const WeekBlock = ({ week, games, season }: { week: number; games: PickGame[]; season: number }) => {
  const stars = useClubStars(season);
  const ids = useGameIds(true);
  const starters = useStarters(useMemo(() => games.flatMap((g) => [findNFLTeam(g.away)?.name ?? g.away, findNFLTeam(g.home)?.name ?? g.home]), [games]), season);
  const days = useMemo(() => {
    const pt = (g: PickGame) => kickPT(g.date, g.time);
    const sorted = [...games].sort((a, b) => pt(a).ms - pt(b).ms);
    return groupBy(sorted, (g) => pt(g).ymd).map(([date, gs]) => ({ date, day: DAY_LONG[pt(gs[0]).dow], slots: groupBy(gs, (g) => pt(g).time) }));
  }, [games]);
  let n = 0;
  return (
    <section className="tw-wk" aria-label={`Week ${week}`}>
      <h4 className="tw-wkh">Week {week}</h4>
      {days.map((d) => {
        const count = d.slots.reduce((a, [, gs]) => a + gs.length, 0);
        return (
          <section key={d.date} className="tw-day" aria-label={`${d.day}, ${dateText(d.date)}`}>
            <h4 className="tw-dh"><b>{d.day}</b> {dateText(d.date)}<span>{count} game{count > 1 ? 's' : ''}</span></h4>
            {d.slots.map(([t, gs]) => (
              <div key={t} className="tw-slot">
                <span className="tw-tm">{clock(t)}<small>{TZ_LABEL}</small></span>
                <ul ref={listIn} className="tw-games">
                  {gs.map((g) => (
                    <Banner key={g.id} bare g={g} stars={stars} starters={starters} id={regularGameId(ids, season, g.week, g.away, g.home)} i={n++} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        );
      })}
    </section>
  );
};

/** The weeks after This Week: one more per tap on "Load more", until the schedule runs out. */
const UpcomingWeeks = ({ odds }: { odds: PlayoffOdds }) => {
  const up = useUpcoming();
  const [shown, setShown] = useState(0);
  const weeks = useMemo(() => {
    if (!up || up.season !== odds.season) return [];
    const by = groupBy(up.games.filter((g) => g.week > odds.picks.week), (g) => String(g.week));
    return by.map(([w, gs]) => ({ week: Number(w), games: gs.map((g) => bareGame(g, odds)) })).sort((a, b) => a.week - b.week);
  }, [up, odds]);
  if (!weeks.length) return null;
  return (
    <div className="sx-block tw tw-more" id="coming-weeks">
      <h3 className="tw-mh">Coming weeks</h3>
      {weeks.slice(0, shown).map((w) => (
        <div key={w.week} className="mo-rise" style={stag(0, 30)}>
          <WeekBlock week={w.week} games={w.games} season={odds.season} />
        </div>
      ))}
      {shown < weeks.length && (
        <button type="button" className="tw-load" onClick={() => setShown((s) => s + 1)}>
          Load more<small>Week {weeks[shown].week}</small>
        </button>
      )}
    </div>
  );
};

export default UpcomingWeeks;
