import { useEffect, useMemo, type CSSProperties } from 'react';
import { Target } from 'lucide-react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import { clubPlate } from '@/components/arcade';
import { findNFLTeam } from '@/utils/nflTeams';
import type { PlayoffOdds } from '@/utils/playoffOdds';
import { fmtPT, fmtTimePT } from '@/utils/tz';
import { gradePicks, setPick, saveResults, tally, usePickemStore, weekKey, type Result, type Side } from '@/utils/pickem';
import { SectionTitle } from './SeasonGames';
import { recText, useSeasonSlate } from './ThisWeek';
import { phaseText, scoreOf, type NextGame } from './NextUp';
import './pickem.css';

/**
 * Season page, "Your picks" (below This week's schedule): call each game of the week, tap a side; a pick locks when the
 * game kicks off. Games come from the same data and ESPN poll as This week; the favourites' record is the scorecard
 * This week already prints. Your record counts only games you picked that are final.
 */
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const pc = (p: number) => `${Math.round(p * 100)}%`;
const tl = (t: { w: number; l: number; t: number }) => (t.w + t.l + t.t ? `${t.w}–${t.l}${t.t ? `–${t.t}` : ''}` : '–');

const Pickem = ({ odds }: { odds: PlayoffOdds }) => {
  const { season } = odds;
  const store = usePickemStore();
  // the current week, as This week's window has it (owner: "fix the pick'em to show the current week"): it read the odds
  // file's week, which had stopped at week 12
  const { seasonGames, current: games, anchor } = useSeasonSlate(odds);
  const week = anchor?.g.week ?? odds.picks.week;
  // the favourites' season record from every final with a line (home favoured when the spread is positive)
  const sc = useMemo(() => {
    const r = { w: 0, l: 0, t: 0 };
    (seasonGames ?? []).forEach((g) => {
      if (g.season !== season || g.type !== 'REG' || g.awayScore === undefined || g.homeScore === undefined || !g.spread) return;
      const fav = g.spread > 0 ? g.homeScore - g.awayScore : g.awayScore - g.homeScore;
      if (fav > 0) r.w++;
      else if (fav < 0) r.l++;
      else r.t++;
    });
    return { season: r };
  }, [seasonGames, season]);
  const mine = store.p[weekKey(season, week)] ?? {};
  const made = games.filter((n) => mine[n.g.id]).length;

  // grade the finals you picked
  const graded = useMemo(() => {
    const out: Record<string, Result> = {};
    games.forEach((n) => {
      const pick = mine[n.g.id];
      const s = n.phase === 'final' ? scoreOf(n) : undefined;
      if (!pick || !s) return;
      out[n.g.id] = s.a === s.h ? 't' : (s.a > s.h) === (pick === 'a') ? 'w' : 'l';
    });
    return out;
  }, [games, mine]);
  useEffect(() => {
    if (Object.keys(graded).length) saveResults(season, graded);
  }, [graded, season]);
  // any stored pick (this week or back) whose game has a final anywhere in the loaded data
  useEffect(() => {
    void gradePicks(odds);
  }, [odds, store.p]);
  const seasonRes = { ...(store.r[String(season)] ?? {}), ...graded };

  if (!games.length) return null;
  const side = (n: NextGame, s: Side) => {
    const { g } = n;
    const abbr = s === 'a' ? g.away : g.home;
    const nick = nickOf(abbr);
    const p = s === 'a' ? 1 - g.pHome : g.pHome;
    const known = !(g.basis === 'rating' && g.ratings[0] === 0 && g.ratings[1] === 0);
    const on = mine[g.id] === s;
    const pl = clubPlate(nick);
    const open = n.phase === 'pre';
    return (
      <button
        type="button"
        className={cn('pe-side', s === 'h' && 'is-r', on && 'is-on')}
        style={{ '--pe-fill': pl.fill, '--pe-ink': pl.ink } as CSSProperties}
        aria-pressed={on}
        disabled={!open}
        aria-label={`${nick}${known ? `, ${pc(p)}` : ''}${open ? '' : ', locked'}`}
        onClick={() => setPick(season, week, g.id, on ? null : s)}
      >
        <TeamLogo team={nick} decorative className="pe-logo" />
        <span className="pe-ab">{abbr}</span>
        {known && <span className="pe-pct">{pc(p)}</span>}
      </button>
    );
  };
  const mid = (n: NextGame) => {
    const s = scoreOf(n);
    if (n.phase === 'final') {
      const r = graded[n.g.id];
      return <span>Final<b>{r === 'w' ? '✓ ' : r === 'l' ? '✗ ' : ''}{s ? `${s.a}–${s.h}` : ''}</b></span>;
    }
    if (n.phase === 'live') return <span>{phaseText(n.live) || 'Live'}<b>{s ? `${s.a}–${s.h}` : 'Live'}</b></span>;
    return <span>{fmtPT(n.kick, { weekday: 'short' })}<b>{fmtTimePT(n.kick).replace(/\s?[AP]M$/i, '')}</b></span>;
  };
  return (
    <div className="sx-block" id="pickem">
      <SectionTitle kicker={`Week ${week} · locks at kickoff`} glyph={Target} right={<span className="pe-count">{made} of {games.length} made</span>}>Your picks</SectionTitle>
      <div className="pe-tiles">
        <div className="pe-tile is-me"><b>{tl(tally(Object.values(seasonRes)))}</b><span>You, season</span></div>
        <div className="pe-tile"><b>{recText(sc.season)}</b><span>Favourites</span></div>
        <div className="pe-tile"><b>{tl(tally(Object.values(graded)))}</b><span>This week</span></div>
      </div>
      <ul className="pe-grid">
        {games.map((n) => (
          <li key={n.g.id} className={cn('pe-row', n.phase === 'live' && 'is-live', graded[n.g.id] === 'w' && 'is-win', graded[n.g.id] === 'l' && 'is-miss')}>
            {side(n, 'a')}
            <span className="pe-mid">{mid(n)}</span>
            {side(n, 'h')}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default Pickem;
