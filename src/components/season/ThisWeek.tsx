import { CalendarDays } from 'lucide-react';
import { useMemo, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import { ClubStrip, clubPlate, SpriteStage, type StagePlayer } from '@/components/arcade';
import { useLeague } from '@/context/LeagueContext';
import { isInLeague } from '@/components/InLeague';
import type { Player } from '@/types/player';
import { Reveal, stag, listIn } from '@/components/motion/Reveal';
import { StarSprite } from './NflSeasonExtras';
import { SectionTitle } from './SeasonGames';
import { useClubStars } from './PlayoffRace';
import { leadQb, playedFor, useSeasonRoster } from '@/utils/clubFaces';
import { findNFLTeam } from '@/utils/nflTeams';
import { openGame, regularGameId, useGameIds } from '@/utils/nflGames';
import { kickoffText } from '@/utils/seasonLive';
import type { PickGame, PlayoffOdds } from '@/utils/playoffOdds';
import './odds.css';
import { useNextGames, scoreOf, phaseText, type NextGame } from './NextUp';
import { DAY_LONG, TZ_LABEL, fmtYmd, kickPT } from '@/utils/tz';

/**
 * Season page, "This week": the coming week as a schedule, by day and kickoff, each game a slim banner in both clubs'
 * colours with its win chances (the same model as the playoff odds: the posted line when there is one), the Game of the
 * Week flagged, and the favourites' scorecard on one line. Banners open the game page. Rules over public/data/nfl/playoff_odds.json.
 */
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const pc = (p: number) => `${Math.round(p * 100)}%`;
const recText = (r: { w: number; l: number; t: number }) => `${r.w}–${r.l}${r.t ? `–${r.t}` : ''}`;

// the stored kickoffs are Eastern; the days and slots shown are Pacific (src/utils/tz.ts)
const clock = (t: string) => t;
const dateText = (d: string) => fmtYmd(d, { month: 'short', day: 'numeric' });
const groupBy = <T,>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  xs.forEach((x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]));
  return [...m.entries()];
};

/** One game as a slim banner: each club's half in its own colours with its star's bust, logo, record and win chance. */
const Banner = ({ g, n, stars, starters, id, i }: { g: PickGame; n?: NextGame; stars: ReturnType<typeof useClubStars>; starters: Map<string, Player[]>; id?: string; i: number }) => {
  const sc = n ? scoreOf(n) : undefined;
  const phase = n?.phase ?? 'pre';
  const won = sc && phase === 'final' ? (sc.a > sc.h ? 'a' : sc.h > sc.a ? 'h' : null) : null;
  const away = nickOf(g.away);
  const home = nickOf(g.home);
  const pa = 1 - g.pHome;
  const toss = Math.abs(g.pHome - 0.5) < 0.03;
  const favHome = g.pHome >= 0.5;
  const fav = favHome ? home : away;
  const edge = Math.abs(g.line ?? 0);
  const half = (abbr: string, nick: string, rec: string, p: number, isFav0: boolean, isHome: boolean) => {
    // once a game has started the bright side is the one ahead (or the winner), and the number is the score
    const mine = sc ? (isHome ? sc.h : sc.a) : null;
    const theirs = sc ? (isHome ? sc.a : sc.h) : null;
    const isFav = sc ? mine! > theirs! : isFav0;
    const star = stars.get(nick);
    // up to three of the club's best players; the bar shows as many as its width holds (owner: "more sprites for the longer ones")
    const figs = starters.get(nick)?.length ? starters.get(nick)! : star ? [star] : [];
    const pl = clubPlate(nick);
    return (
      <span className={cn('twb-half', isHome && 'is-home', isFav && !toss && 'is-fav')} style={{ '--twb-fill': pl.fill, color: pl.ink, '--twb-edge': pl.edge } as CSSProperties}>
        <TeamLogo team={nick} decorative className="twb-wm" />
        <span className="twb-fig" aria-hidden>
          {(isHome ? figs : [...figs].reverse()).map((f) => (
            <span key={f.name} className={`twb-f twb-f--${figs.indexOf(f) + 1}`}>
              <StarSprite name={f.name} pos={f.position} team={nick} size="m" kind="bust" />
            </span>
          ))}
        </span>
        <TeamLogo team={nick} decorative className="twb-logo" />
        <span className="twb-id">
          <b>{abbr}</b>
          <small>{rec}</small>
        </span>
        <b className="twb-p">{mine != null ? mine : pc(p)}</b>
      </span>
    );
  };
  const label = sc ? `${away} ${sc.a}, ${home} ${sc.h}, ${phase === 'live' ? 'live' : 'final'}` : `${away} at ${home}, ${kickoffText(g)}: ${toss ? 'toss-up' : `${fav} ${pc(Math.max(g.pHome, pa))}`}`;
  const body = (
    <>
      {g.gotw && <span className="twb-flag">Game of the week</span>}
      <span className="twb-bar">
        {half(g.away, away, g.awayRec, pa, !favHome, false)}
        <em>at</em>
        {half(g.home, home, g.homeRec, g.pHome, favHome, true)}
      </span>
      {phase === 'pre' ? (
        <span className="twb-meta">
          <span className="twb-fav">{toss ? 'Toss-up' : <>{fav}{g.line != null && edge > 0 ? ` −${edge}` : ''}</>}</span>
          <span>{g.basis === 'line' ? 'posted line' : 'club ratings'}</span>
        </span>
      ) : phase === 'live' ? (
        <span className="twb-meta">
          <span className="twb-live"><i aria-hidden />LIVE</span>
          <span>{phaseText(n?.live) || 'In progress'}</span>
        </span>
      ) : (
        <span className="twb-meta">
          <span className="twb-final">Final{n?.live && n.live.period > 4 ? ' · OT' : ''}</span>
          <span>{won ? `${won === 'a' ? away : home} win` : sc ? 'Tie' : ''}</span>
        </span>
      )}
    </>
  );
  return (
    <li className={cn('twb mo-rise', g.gotw && 'is-gotw', phase === 'live' && 'is-live', phase === 'final' && 'is-final')} style={stag(i, 30)}>
      {id ? (
        <button type="button" className="twb-card" data-preload={`game:${id}`} aria-label={`${label}. Open the game`} onClick={() => openGame(id)}>{body}</button>
      ) : (
        <div className="twb-card" aria-label={label}>{body}</div>
      )}
    </li>
  );
};

/** Each club's three best active players (career legacy): the quarterback first, then the next two. */
const useStarters = (clubs: string[], season: number) => {
  const { getAllPlayers, dataVersion } = useLeague();
  const roster = useSeasonRoster(season);
  const key = clubs.join('|');
  return useMemo(() => {
    const m = new Map<string, Player[]>();
    getAllPlayers().forEach((p) => {
      if (p.isRealLegend || !isInLeague(p)) return;
      const club = findNFLTeam(p.team)?.name;
      if (!club || !clubs.includes(club) || !playedFor(roster, club, p)) return;
      m.set(club, [...(m.get(club) ?? []), p]);
    });
    const out = new Map<string, Player[]>();
    m.forEach((ps, club) => {
      const by = [...ps].sort((a, b) => (b.careerLegacy ?? 0) - (a.careerLegacy ?? 0));
      const qb = leadQb(roster, club, by);
      out.set(club, [...(qb ? [qb] : []), ...by.filter((p) => p !== qb)].slice(0, 3));
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion, key, roster]);
};

/**
 * The Game of the Week on the Season hero's field (owner: "I like the field on the main season banner use that with the
 * home team colors and the players versus"): the home club's stadium, each side's three best players facing off with
 * the quarterbacks in the middle, and a scoreboard plate with the kickoff, records, win chances and the line.
 */
const GotwStadium = ({ g, n, id, season }: { g: PickGame; n?: NextGame; id?: string; season: number }) => {
  const sc = n ? scoreOf(n) : undefined;
  const phase = n?.phase ?? 'pre';
  const away = nickOf(g.away);
  const home = nickOf(g.home);
  const starters = useStarters([away, home], season);
  // phones take the 1x sprites so two players a side fit on the field
  const phone = useMemo(() => window.matchMedia('(max-width: 639px)').matches, []);
  const players = useMemo<StagePlayer[]>(() => {
    const a = starters.get(away) ?? [];
    const h = starters.get(home) ?? [];
    return [...[...a].reverse().map((player) => ({ player, club: away })), ...h.map((player) => ({ player, club: home }))];
  }, [starters, away, home]);
  const pa = 1 - g.pHome;
  const favHome = g.pHome >= 0.5;
  const toss = Math.abs(g.pHome - 0.5) < 0.03;
  const edge = Math.abs(g.line ?? 0);
  const side = (abbr: string, nick: string, rec: string, p: number, isFav: boolean, role: string) => (
    <span className={cn('twg-club', isFav && !toss && 'is-fav')} style={{ color: clubPlate(nick).ink }}>
      <TeamLogo team={nick} decorative className="twg-logo" />
      <b>{nick}</b>
      <small>{rec} · {role}</small>
      <span className="twg-p">{sc ? (role === 'home' ? sc.h : sc.a) : pc(p)}</span>
    </span>
  );
  const pA = clubPlate(away);
  const pH = clubPlate(home);
  const boardVars = { '--twg-a': pA.fill, '--twg-ae': pA.edge, '--twg-h': pH.fill, '--twg-he': pH.edge } as CSSProperties;
  const plate = (
    <span className="twg-board" style={boardVars}>
      {/* each half in its club's plate colours with a logo watermark, like the Next up tickets (owner: "theme the game
          of the week banner its currently just black background") */}
      <span className="twg-wm" aria-hidden>
        <TeamLogo team={away} decorative className="twg-wm__a" />
        <TeamLogo team={home} decorative className="twg-wm__h" />
      </span>
      <span className="twg-flag">Game of the week</span>
      {side(g.away, away, g.awayRec, pa, !favHome, 'away')}
      <span className="twg-mid">
        <span className="twg-kick">{phase === 'live' ? `LIVE · ${phaseText(n?.live) || 'in progress'}` : phase === 'final' ? `Final${n?.live && n.live.period > 4 ? ' · OT' : ''}` : kickoffText(g).replace(/^(\w+) \w+ \d+ · /, '$1 ')}</span>
        <small>{sc ? (sc.a === sc.h ? (phase === 'final' ? 'Tie' : 'Level') : `${sc.a > sc.h ? away : home} ${phase === 'final' ? 'win' : 'lead'}`) : toss ? 'Toss-up' : g.line != null && edge > 0 ? <>Line <b>{favHome ? g.home : g.away} −{edge}</b></> : `${favHome ? home : away} favoured`}</small>
      </span>
      {side(g.home, home, g.homeRec, g.pHome, favHome, 'home')}
    </span>
  );
  return (
    <div className="twg">
      <SpriteStage arrive club={home} players={players} size={phone ? 's' : 'm'} maxMobile={4} height={phone ? 230 : 250} className={cn('twg-stage', players.length === 6 && 'twg-stage--vs')}>
        {id ? (
          <button type="button" className="twg-hit" data-preload={`game:${id}`} aria-label={`${away} at ${home}, ${kickoffText(g)}. Open the game`} onClick={() => openGame(id)}>{plate}</button>
        ) : (
          plate
        )}
        {players.length > 1 && <span className="twg-vs" aria-hidden>VS</span>}
      </SpriteStage>
    </div>
  );
};

const ThisWeek = ({ odds }: { odds: PlayoffOdds }) => {
  const stars = useClubStars(odds.season);
  const starters = useStarters(useMemo(() => [...odds.picks.games, ...(odds.picks.played ?? [])].flatMap((g) => [nickOf(g.away), nickOf(g.home)]), [odds.picks.games, odds.picks.played]), odds.season);
  const ids = useGameIds(true);
  const { week, scorecard: sc } = odds.picks;
  // the whole week, played games included, each with its state now: live from ESPN, finals with their scores
  // (owner: "keep the games in order don't remove them just progress through the week")
  const { games: states } = useNextGames(odds, true, 30_000);
  const games = useMemo(() => states.map((s) => s.g), [states]);
  const stateOf = useMemo(() => new Map(states.map((s) => [s.g.id, s])), [states]);
  const days = useMemo(() => {
    const pt = (g: PickGame) => kickPT(g.date, g.time);
    const sorted = [...games].sort((a, b) => pt(a).ms - pt(b).ms || Number(b.gotw) - Number(a.gotw));
    return groupBy(sorted, (g) => pt(g).ymd).map(([date, gs]) => ({ date, day: DAY_LONG[pt(gs[0]).dow], slots: groupBy(gs, (g) => pt(g).time) }));
  }, [games]);
  if (!games.length) return null;
  const up = sc.lastWeek?.upset;
  const gotw = games.find((g) => g.gotw);
  let n = 0;
  return (
    <div className="sx-block tw" id="this-week">
      <SectionTitle kicker={`Week ${week} · ${games.length} games`} glyph={CalendarDays}>This week</SectionTitle>
      {gotw && <GotwStadium g={gotw} n={stateOf.get(gotw.id)} season={odds.season} id={regularGameId(ids, odds.season, gotw.week, gotw.away, gotw.home) ?? gotw.id} />}
      <Reveal className="tw-line">
        <span>
          Last week's favourites <b>{sc.lastWeek ? recText(sc.lastWeek) : '–'}</b>
        </span>
        {up && (
          <span>
            Upset: <ClubStrip club={nickOf(up.winner)} size="sm">{nickOf(up.winner)}</ClubStrip> over the {nickOf(up.loser)}, a {pc(up.chance)} shot
          </span>
        )}
        <span>
          Season <b>{recText(sc.season)}</b>
          {sc.season.pct != null ? ` · ${Math.round(sc.season.pct * 100)}%` : ''}
        </span>
      </Reveal>
      {days.map((d) => (
        <section key={d.date} className="tw-day" aria-label={`${d.day}, ${dateText(d.date)}`}>
          <h4 className="tw-dh">
            <b>{d.day}</b> {dateText(d.date)}
            <span>
              {d.slots.reduce((a, [, gs]) => a + gs.length, 0)} game{d.slots.reduce((a, [, gs]) => a + gs.length, 0) > 1 ? 's' : ''}
            </span>
          </h4>
          {d.slots.map(([t, gs]) => (
            <div key={t} className="tw-slot">
              <span className="tw-tm">
                {clock(t)}
                <small>{TZ_LABEL}</small>
              </span>
              <ul ref={listIn} className="tw-games">
                {gs.map((g) => (
                  <Banner key={g.id} g={g} n={stateOf.get(g.id)} stars={stars} starters={starters} id={regularGameId(ids, odds.season, g.week, g.away, g.home) ?? g.id} i={n++} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
      <p className="sx-note">Win chances from the betting lines.</p>
    </div>
  );
};

export default ThisWeek;
