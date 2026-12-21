import { CalendarDays } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import { ClubStrip, clubPlate, clubVars, SpriteStage, type StagePlayer } from '@/components/arcade';
import { useLeague } from '@/context/LeagueContext';
import { isInLeague } from '@/components/InLeague';
import type { Player } from '@/types/player';
import { Reveal, stag, listIn } from '@/components/motion/Reveal';
import { StarSprite } from './NflSeasonExtras';
import { SectionTitle } from './SeasonGames';
import { useClubStars } from './PlayoffRace';
import { leadQb, playedFor, useSeasonRoster } from '@/utils/clubFaces';
import { findNFLTeam } from '@/utils/nflTeams';
import { ROUND_NAME, openGame, regularGameId, useGameIds, useSeasonGames, type GameDetail } from '@/utils/nflGames';
import { kickoffText } from '@/utils/seasonLive';
import { situationOf } from '@/components/game/live/liveField';
import { fgGeometry, useFgRanges } from '@/components/game/live/fgRange';
import type { PickGame, PlayedGame, PlayoffOdds } from '@/utils/playoffOdds';
import { elasticBack, reducedMotion, rubberBand } from '@/utils/motion';
import './odds.css';
import { scoreOf, phaseText, tagOf, useNow, usePhased, type NextGame } from './NextUp';
import { DAY_LONG, DAY_SHORT, TZ_LABEL, fmtYmd, kickPT } from '@/utils/tz';

/**
 * Season page, "This week": the coming week as a schedule, by day and kickoff, each game a slim banner in both clubs'
 * colours with its win chances (the same model as the playoff odds: the posted line when there is one), the Game of the
 * Week flagged, and the favourites' scorecard on one line. Banners open the game page. Rules over public/data/nfl/playoff_odds.json.
 */
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const pc = (p: number) => `${Math.round(p * 100)}%`;
export const recText = (r: { w: number; l: number; t: number }) => `${r.w}–${r.l}${r.t ? `–${r.t}` : ''}`;

// the stored kickoffs are Eastern; the days and slots shown are Pacific (src/utils/tz.ts)
export const clock = (t: string) => t;
export const dateText = (d: string) => fmtYmd(d, { month: 'short', day: 'numeric' });
export const groupBy = <T,>(xs: T[], key: (x: T) => string) => {
  const m = new Map<string, T[]>();
  xs.forEach((x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]));
  return [...m.entries()];
};

/** One game as a slim banner: each club's half in its own colours with its star's bust, logo, record and win chance. */
export const Banner = ({ g, n, stars, starters, id, i, bare }: { g: PickGame; n?: NextGame; stars: ReturnType<typeof useClubStars>; starters: Map<string, Player[]>; id?: string; i: number; bare?: boolean }) => {
  const sc = n ? scoreOf(n) : undefined;
  const phase = n?.phase ?? 'pre';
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
  const label = sc ? `${away} ${sc.a}, ${home} ${sc.h}, ${phase === 'live' ? 'live' : 'final'}` : `${away} at ${home}, ${kickoffText(g)}: ${toss ? 'toss-up' : `${fav} ${pc(Math.max(g.pHome, pa))}`}${bare ? ' projected' : ''}`;
  const body = (
    <>
      {g.gotw && <span className="twb-flag">Game of the week</span>}
      <span className="twb-bar">
        {half(g.away, away, g.awayRec, pa, !favHome, false)}
        {/* the game's state sits in the banner's middle (owner: "put the live indicator in the banner not below the banner") */}
        {phase === 'live' ? (
          <em className="twb-mid is-live"><span className="twb-live"><i aria-hidden />LIVE</span><small>{phaseText(n?.live) || 'On'}</small></em>
        ) : phase === 'final' ? (
          <em className="twb-mid is-final"><span className="twb-final">Final</span>{n?.live && n.live.period > 4 && <small>OT</small>}</em>
        ) : (
          <em>at</em>
        )}
        {half(g.home, home, g.homeRec, g.pHome, favHome, true)}
      </span>
      {phase === 'pre' && (
        <span className="twb-meta">
          <span className="twb-fav">{toss ? 'Toss-up' : <>{fav}{g.line != null && edge > 0 ? ` −${edge}` : ''}</>}</span>
          <span>{bare ? 'proj' : g.basis === 'line' ? 'posted line' : 'club ratings'}</span>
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
export const useStarters = (clubs: string[], season: number) => {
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

/** The game to watch: the Vikings if they are on, else the closest score. */
const toWatch = (live: NextGame[]): NextGame | undefined => {
  const gap = (n: NextGame) => Math.abs((n.live?.away.score ?? 0) - (n.live?.home.score ?? 0));
  return live.find((n) => n.g.away === 'MIN' || n.g.home === 'MIN') ?? [...live].sort((a, b) => gap(a) - gap(b))[0];
};

/**
 * While games are on, the Game of the Week's slot becomes a live field (owner: "changing the game of the week banner to be
 * the field with the other games below"): the score, clock and quarter in both clubs' colours over a pixel field with the
 * line of scrimmage, the first-down line and the ball when ESPN's situation has them, plus chips to switch games.
 */
const LiveField = ({ n, live, on, pick, id }: { n: NextGame; live: NextGame[]; on: string; pick: (id: string) => void; id?: string }) => {
  const { g } = n;
  const l = n.live;
  const away = nickOf(g.away);
  const home = nickOf(g.home);
  const pA = clubPlate(away);
  const pH = clubPlate(home);
  const sit = l ? situationOf(l) : null;
  const fgOf = useFgRanges();
  const fgr = sit ? fgOf(sit.poss) : null;
  const fg = sit && fgr ? fgGeometry(fgr, sit.dir, sit.ball) : null;
  const dd = l?.sit?.dd ? `${l.sit.dd}${l.sit.spot ? ` · ${l.sit.spot.yd === 50 ? '50' : `${l.sit.spot.side} ${l.sit.spot.yd}`}` : ''}` : l?.desc && /half|end/i.test(l.desc) ? l.desc : '';
  const pa = 1 - g.pHome;
  const fav = g.pHome >= 0.5 ? g.home : g.away;
  const poss = (abbr: string) => !!l?.sit?.poss && nickOf(l.sit.poss) === nickOf(abbr);
  const club = (abbr: string, nick: string, rec: string) => (
    <span className="lf-c">
      <TeamLogo team={nick} decorative className="lf-logo" />
      <b>{nick}{poss(abbr) && <i className="lf-poss" title="Has the ball" aria-label="has the ball" />}</b>
      <small>{rec}</small>
    </span>
  );
  const phone = useMemo(() => window.matchMedia('(max-width: 639px)').matches, []);
  const vars = { '--lf-a': pA.fill, '--lf-ae': pA.edge, '--lf-h': pH.fill, '--lf-he': pH.edge } as CSSProperties;
  return (
    <div className="lf-wrap">
      <SpriteStage club={home} height={phone ? 270 : 300} className="lf-stage" kind="bust">
        <div className="lf" style={vars}>
          <button type="button" className="lf-top" data-preload={id ? `game:${id}` : undefined} aria-label={`${away} ${l?.away.score ?? 0}, ${home} ${l?.home.score ?? 0}, live. Open the game`} onClick={() => id && openGame(id)}>
            <span className="lf-wm" aria-hidden>
              <TeamLogo team={away} decorative className="lf-wm__a" />
              <TeamLogo team={home} decorative className="lf-wm__h" />
            </span>
            <span className="lf-meta">
              <span className="lf-lv"><i aria-hidden />LIVE · {phaseText(l) || 'On'}</span>
              <span>★ Game to watch</span>
            </span>
            <span className="lf-sc">
              {club(g.away, away, g.awayRec)}
              <span className="lf-n">{l?.away.score ?? 0}<u>–</u>{l?.home.score ?? 0}</span>
              {club(g.home, home, g.homeRec)}
            </span>
            <span className="lf-dd">{dd || '\u00a0'}</span>
          </button>
          <div className="lf-field" aria-hidden>
            <span className="lf-ez lf-ez--a" style={{ background: pA.fill, color: pA.ink, boxShadow: `inset -3px 0 0 ${pA.edge}` }}>{g.away}</span>
            <span className="lf-ez lf-ez--h" style={{ background: pH.fill, color: pH.ink, boxShadow: `inset 3px 0 0 ${pH.edge}` }}>{g.home}</span>
            <span className="lf-turf">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => (
                <b key={k} className="lf-yd" style={{ left: `${k * 10}%` }}>{Math.min(k, 10 - k) * 10}</b>
              ))}
              {fg && fgr && (
                <>
                  <i className={cn('lf-fgz', fg.inRange && 'is-in', fg.to === 0 && 'is-l')} style={{ left: `${Math.min(fg.from, fg.to)}%`, width: `${Math.abs(fg.to - fg.from)}%` }}>{fg.inRange && <u>FG</u>}</i>
                  <i className="lf-fgmax" style={{ left: `${fg.maxAt}%` }}><u>{fgr.max}</u></i>
                </>
              )}
              {sit && sit.first != null && <i className="lf-fd" style={{ left: `${sit.first}%` }} />}
              {sit && <i className="lf-los" style={{ left: `${sit.ball}%` }} />}
              {sit && <i className={cn('lf-ball', sit.dir === -1 && 'is-l')} style={{ left: `${sit.ball}%` }} />}
            </span>
          </div>
        </div>
      </SpriteStage>
      {live.length > 1 && (
        <ul className="lf-rows" aria-label="Other live games">
          {live.filter((x) => x.g.id !== on).map((x) => (
            <li key={x.g.id}>
              <button type="button" className="lf-row" aria-label={`Watch ${x.g.away} at ${x.g.home}`} onClick={() => pick(x.g.id)}>
                <span aria-hidden />
                <span className="lf-mid">
                  <span><TeamLogo team={nickOf(x.g.away)} decorative className="lf-rl" /><b>{x.g.away}</b></span>
                  <em>{x.live?.away.score ?? 0}</em>
                  <u>–</u>
                  <em>{x.live?.home.score ?? 0}</em>
                  <span><b>{x.g.home}</b><TeamLogo team={nickOf(x.g.home)} decorative className="lf-rl" /></span>
                </span>
                <small><i aria-hidden />{phaseText(x.live) || 'On'}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/* ---------------- the schedule window ---------------- */

// standard normal CDF (Abramowitz-Stegun 7.1.26 erf): a game with no line yet gets the site's rating model (playoff_odds.json method)
const phi = (x: number) => {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
};
const SOON = 15 * 60_000;
const etDay = (date: string) => DAY_SHORT[new Date(`${date}T12:00:00Z`).getUTCDay()];

/**
 * The whole season in kickoff order (the season's game file with ESPN's finals folded in), each game with both clubs' records
 * going into it: the posted line where the odds file has one, else the rating model; finals carry their score.
 */
const useSlate = (odds: PlayoffOdds | null, games: GameDetail[] | null | undefined) =>
  useMemo(() => {
    const priced = new Set<string>();
    const typeOf = new Map<string, string>();
    if (!games || !odds) return { base: [] as Omit<NextGame, 'phase' | 'live'>[], priced, typeOf };
    const oddsKey = new Map(Object.keys(odds.clubs).map((k) => [nickOf(k), k]));
    const club = (a: string) => odds.clubs[oddsKey.get(nickOf(a)) ?? a];
    const picks = new Map(odds.picks.games.map((p) => [`${p.week}-${nickOf(p.away)}-${nickOf(p.home)}`, p]));
    const rec = new Map<string, { w: number; l: number; t: number }>();
    const recOf = (a: string) => rec.get(nickOf(a)) ?? (rec.set(nickOf(a), { w: 0, l: 0, t: 0 }), rec.get(nickOf(a))!);
    const rows = games
      .filter((d) => d.season === odds.season)
      .map((d) => ({ d, kick: kickPT(d.date, d.time).ms }))
      .sort((a, b) => a.kick - b.kick || a.d.id.localeCompare(b.d.id));
    const base = rows.map(({ d, kick }) => {
      const ra = recOf(d.away);
      const rh = recOf(d.home);
      const done = d.awayScore !== undefined && d.homeScore !== undefined;
      const pick = !done && d.type === 'REG' ? picks.get(`${d.week}-${nickOf(d.away)}-${nickOf(d.home)}`) : undefined;
      const a = club(d.away);
      const h = club(d.home);
      const recs = { awayRec: recText(ra), homeRec: recText(rh) };
      const g: PickGame = pick
        ? { ...pick, id: d.id, ...recs }
        : {
            id: d.id, week: d.week, away: d.away, home: d.home, day: etDay(d.date), date: d.date, time: d.time ?? '', line: null,
            pHome: !done && a && h ? phi((h.rating - a.rating + odds.method.hfa) / odds.method.sigma) : 0.5, basis: 'rating', ...recs,
            // a final carries no win chance (Pick'em hides it when both ratings are 0)
            ratings: done ? [0, 0] : [a?.rating ?? 0, h?.rating ?? 0], gotw: false,
          };
      if (pick) priced.add(d.id);
      typeOf.set(d.id, d.type);
      if (done) {
        const [ar, hr] = d.awayScore! > d.homeScore! ? ['w', 'l'] as const : d.awayScore! < d.homeScore! ? ['l', 'w'] as const : ['t', 't'] as const;
        ra[ar]++;
        rh[hr]++;
      }
      return { g, kick, tag: tagOf(g), fin: done ? { a: d.awayScore!, h: d.homeScore! } : undefined };
    });
    return { base, priced, typeOf };
  }, [odds, games]);

type Slot = { t: string; games: NextGame[] };
type Day = { ymd: string; day: string; slots: Slot[]; n: number };
type Wk = { key: string; label: string; days: Day[]; n: number };
const weekLabel = (type: string, week: number) => (type === 'REG' ? `Week ${week}` : ROUND_NAME[type] ?? type);

/** Where the reader left the window, for Back from a game (owner: "should survive going back"); kept while the next game is the same. */
let kept: { anchor: string; lo: number; hi: number; top: number } | null = null;

/**
 * The season's schedule in a fixed scrolling window (owner: "the next game is at the top and we can scroll up to see the previous
 * ones and scroll down to see the ones past the week"). It holds this week and the next; "Load previous" above and "Load more"
 * below add a week at a time (owner: "give me the option to load previous ... so that we don't have to load everything"), and a
 * week added above never moves the one in view ("the big week stays stationary"). Pulled past its top it stretches and springs
 * back ("on scroll up rubber band").
 */
const ScheduleWindow = ({ weeks, anchorId, priced, stars, starters }: { weeks: Wk[]; anchorId: string; priced: Set<string>; stars: ReturnType<typeof useClubStars>; starters: Map<string, Player[]> }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const [keep] = useState(() => (kept && kept.anchor === anchorId ? kept : null));
  const anchorWk = Math.max(0, weeks.findIndex((w) => w.days.some((d) => d.slots.some((s) => s.games.some((n) => n.g.id === anchorId)))));
  const [lo, setLo] = useState(() => keep?.lo ?? anchorWk);
  const [hi, setHi] = useState(() => keep?.hi ?? Math.min(weeks.length - 1, anchorWk + 1));
  /** The next game's day exactly at the window's top (owner: "snap to monday cleanly rather than being slightly down and showing
   *  the line above and the bottom of the sunday text"). Measured on screen: offsetTop missed the Load previous button's margin,
   *  which collapses through the list's wrapper, and landed 13 px short. */
  const snap = () => {
    const el = box.current;
    const at = el?.querySelector<HTMLElement>('[data-anchor]');
    if (!el || !at) return;
    const head = at.dataset.anchor === 'slot' ? at.closest('.tw-day')?.querySelector<HTMLElement>('.tw-dh')?.offsetHeight ?? 0 : 0;
    const d = at.getBoundingClientRect().top - (el.getBoundingClientRect().top + el.clientTop) - head;
    // rounded up: a fraction short leaves a sliver of the day before showing
    if (Math.abs(d) >= 0.5) el.scrollTop = Math.max(0, Math.ceil(el.scrollTop + d));
  };
  // the height above the view before "Load previous", so the weeks in view stay put once it lands
  const grew = useRef<number | null>(null);
  const first = useRef(true);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (first.current) {
      // first paint: where the reader left it, else the next game at the top (its day header too when it opens the day)
      first.current = false;
      if (keep) return void (el.scrollTop = keep.top);
      snap();
      return;
    }
    if (grew.current !== null) {
      el.scrollTop += el.scrollHeight - grew.current;
      grew.current = null;
    }
  }, [lo, hi, keep]);

  // the page may still settle after the first paint (web fonts, late layout): the snap holds for 2 s, until the reader
  // touches, scrolls with a wheel or presses a key in the window
  useEffect(() => {
    const el = box.current;
    if (!el || keep || typeof ResizeObserver === 'undefined') return;
    let on = true;
    const stop = () => {
      on = false;
      ro.disconnect();
      ['touchstart', 'wheel', 'pointerdown', 'keydown'].forEach((t) => el.removeEventListener(t, stop));
    };
    const ro = new ResizeObserver(() => on && snap());
    if (body.current) ro.observe(body.current);
    void document.fonts?.ready.then(() => on && snap());
    ['touchstart', 'wheel', 'pointerdown', 'keydown'].forEach((t) => el.addEventListener(t, stop, { passive: true }));
    const t = window.setTimeout(stop, 2000);
    return () => {
      window.clearTimeout(t);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // saved on every scroll, never on unmount: by then the window has left the page and reads 0
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const save = () => el.isConnected && (kept = { anchor: anchorId, lo, hi, top: el.scrollTop });
    save();
    el.addEventListener('scroll', save, { passive: true });
    return () => el.removeEventListener('scroll', save);
  }, [anchorId, lo, hi]);

  // the rubber band: a finger pulling down at the top stretches the list (motion.ts rubberBand) and lets it spring back
  useEffect(() => {
    const el = box.current;
    const inner = body.current;
    if (!el || !inner || reducedMotion()) return;
    let y0: number | null = null;
    let pull = 0;
    const start = (e: TouchEvent) => {
      y0 = el.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      pull = 0;
    };
    const move = (e: TouchEvent) => {
      if (y0 === null) return;
      const dy = e.touches[0].clientY - y0;
      if (dy <= 0 || el.scrollTop > 0) {
        if (pull) inner.style.transform = '';
        pull = 0;
        if (dy < 0) y0 = null;
        return;
      }
      e.preventDefault();
      pull = rubberBand(dy, 110);
      inner.style.transition = 'none';
      inner.style.transform = `translateY(${pull}px)`;
    };
    const end = () => {
      if (y0 === null) return;
      y0 = null;
      if (!pull) return;
      const { ms, curve } = elasticBack();
      inner.style.transition = `transform ${ms}ms ${curve}`;
      inner.style.transform = '';
      pull = 0;
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  const loadPrev = () => {
    if (box.current) grew.current = box.current.scrollHeight;
    setLo((x) => Math.max(0, x - 1));
  };
  return (
    <div ref={box} className="tw-win" tabIndex={0} aria-label="Season schedule">
      <div ref={body} className="tw-win__body">
        {lo > 0 && (
          <button type="button" className="tw-load" onClick={loadPrev}>
            Load previous<small>{weeks[lo - 1].label}</small>
          </button>
        )}
        {weeks.slice(lo, hi + 1).map((w) => {
          let n = 0;
          return (
            <section key={w.key} className="tw-wk" aria-label={w.label}>
              {w.days.map((d) => {
                const firstSlot = d.slots.findIndex((s) => s.games.some((x) => x.g.id === anchorId));
                return (
                  <section key={d.ymd} className="tw-day" data-anchor={firstSlot === 0 ? 'day' : undefined} aria-label={`${d.day}, ${dateText(d.ymd)}`}>
                    <h4 className="tw-dh">
                      <b>{d.day}</b> {dateText(d.ymd)}
                      <span>{w.label} · {d.n} game{d.n > 1 ? 's' : ''}</span>
                    </h4>
                    {d.slots.map((s, k) => (
                      <div key={s.t} className="tw-slot" data-anchor={k > 0 && k === firstSlot ? 'slot' : undefined}>
                        <span className="tw-tm">
                          {clock(s.t)}
                          <small>{TZ_LABEL}</small>
                        </span>
                        <ul ref={listIn} className="tw-games">
                          {s.games.map((x) => (
                            <Banner key={x.g.id} g={x.g} n={x} bare={!priced.has(x.g.id)} stars={stars} starters={starters} id={x.g.id} i={n++} />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </section>
                );
              })}
            </section>
          );
        })}
        {hi < weeks.length - 1 && (
          <button type="button" className="tw-load" onClick={() => setHi((x) => Math.min(weeks.length - 1, x + 1))}>
            Load more<small>{weeks[hi + 1].label}</small>
          </button>
        )}
      </div>
    </div>
  );
};

/**
 * This week's finals as a swipeable row above the schedule (the window opens past them, so Thursday's and Sunday's results
 * would sit out of sight): newest first, each a compact card, both clubs' logos and scores with the winner bright, that opens
 * the game page like its banner below. Hidden when the week has no finals.
 */
const FinalsRow = ({ finals }: { finals: NextGame[] }) => {
  if (!finals.length) return null;
  return (
    <div className="tf" role="region" aria-label="This week's finals">
      <ul className="tf-row">
        {finals.map((n) => {
          const sc = scoreOf(n);
          if (!sc) return null;
          const k = kickPT(n.g.date, n.g.time);
          const ot = !!n.live && n.live.period > 4;
          const sides = [
            { abbr: n.g.away, nick: nickOf(n.g.away), pts: sc.a, win: sc.a > sc.h },
            { abbr: n.g.home, nick: nickOf(n.g.home), pts: sc.h, win: sc.h > sc.a },
          ];
          const tie = sc.a === sc.h;
          const win = sides.find((x) => x.win);
          return (
            <li key={n.g.id}>
              <button
                type="button"
                className="tf-card"
                style={clubVars(win?.nick) as CSSProperties}
                data-preload={`game:${n.g.id}`}
                aria-label={`${sides[0].nick} ${sc.a}, ${sides[1].nick} ${sc.h}, final. Open the game`}
                onClick={() => openGame(n.g.id)}
              >
                <small>{DAY_SHORT[k.dow]} · Final{ot ? ' · OT' : ''}</small>
                {sides.map((x) => (
                  <span key={x.abbr} className={cn('tf-side', (x.win || tie) && 'is-win')}>
                    <TeamLogo team={x.nick} decorative className="tf-logo" />
                    <b>{x.abbr}</b>
                    <i>{x.pts}</i>
                  </span>
                ))}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/**
 * The season's games with their phase now, and the current week: the week of the next game without a result (the last
 * game once the season is over). This week's window and Pick'em both read it, so they name the same week.
 */
export const useSeasonSlate = (odds: PlayoffOdds) => {
  const seasonGames = useSeasonGames(odds.season);
  const { base, priced, typeOf } = useSlate(odds, seasonGames);
  const now = useNow(30_000);
  // ESPN is asked only while a game without a result is near its kickoff or past it
  const { games: states } = usePhased(base, now, base.some((b) => !b.fin && b.kick - now < SOON));
  const anchor = states.find((x) => x.phase !== 'final') ?? states[states.length - 1];
  const current = useMemo(
    () => (anchor ? states.filter((x) => x.g.week === anchor.g.week && typeOf.get(x.g.id) === typeOf.get(anchor.g.id)) : []),
    [states, anchor, typeOf],
  );
  return { seasonGames, states, priced, typeOf, anchor, current };
};

/**
 * The odds file is a snapshot (its picks can name a week long past). The coming week is read from the season's games with
 * ESPN's finals folded in, the same week This week and Pick'em name: its unplayed games are the picks, its finished ones
 * the played games. Win chances come from the club ratings (no posted line past the snapshot); clinch scenarios and the
 * Game of the Week belong to the snapshot's own week and drop out.
 */
export const useCurrentOdds = (odds: PlayoffOdds | null): PlayoffOdds | null => {
  const games = useSeasonGames(odds?.season);
  const { base, typeOf } = useSlate(odds, games);
  return useMemo(() => {
    if (!odds || odds.status !== 'live') return odds;
    const open = base.find((b) => !b.fin && typeOf.get(b.g.id) === 'REG');
    if (!open || open.g.week <= odds.picks.week) return odds;
    const rows = base.filter((b) => b.g.week === open.g.week && typeOf.get(b.g.id) === 'REG');
    const played: PlayedGame[] = rows
      .filter((b) => b.fin)
      .map((b) => ({ id: b.g.id, week: b.g.week, away: b.g.away, home: b.g.home, day: b.g.day, date: b.g.date, time: b.g.time, as: b.fin!.a, hs: b.fin!.h, awayRec: b.g.awayRec, homeRec: b.g.homeRec }));
    return {
      ...odds,
      scenarios: [],
      picks: { ...odds.picks, week: open.g.week, games: rows.filter((b) => !b.fin).map((b) => b.g), played, gameOfTheWeek: null },
    };
  }, [odds, base, typeOf]);
};

const ThisWeek = ({ odds }: { odds: PlayoffOdds }) => {
  const stars = useClubStars(odds.season);
  const ids = useGameIds(true);
  const { seasonGames, states, priced, typeOf, anchor } = useSeasonSlate(odds);
  const clubKey = useMemo(() => [...new Set(states.flatMap((b) => [nickOf(b.g.away), nickOf(b.g.home)]))].sort().join('|'), [states]);
  const clubs = useMemo(() => (clubKey ? clubKey.split('|') : []), [clubKey]);
  const starters = useStarters(clubs, odds.season);
  const weeks = useMemo(() => {
    const out: Wk[] = [];
    states.forEach((x) => {
      const type = typeOf.get(x.g.id) ?? 'REG';
      const key = `${type}-${x.g.week}`;
      let w = out[out.length - 1];
      if (!w || w.key !== key) out.push((w = { key, label: weekLabel(type, x.g.week), days: [], n: 0 }));
      const k = kickPT(x.g.date, x.g.time);
      let d = w.days[w.days.length - 1];
      if (!d || d.ymd !== k.ymd) w.days.push((d = { ymd: k.ymd, day: DAY_LONG[k.dow], slots: [], n: 0 }));
      let s = d.slots[d.slots.length - 1];
      if (!s || s.t !== k.time) d.slots.push((s = { t: k.time, games: [] }));
      s.games.push(x);
      d.n++;
      w.n++;
    });
    return out;
  }, [states, typeOf]);
  const [chosen, setChosen] = useState<string | null>(null);
  const liveNow = useMemo(() => states.filter((x) => x.phase === 'live' && x.live), [states]);
  const feat = liveNow.find((x) => x.g.id === chosen) ?? toWatch(liveNow);
  const finalsNow = useMemo(
    () => (anchor ? states.filter((x) => x.phase === 'final' && scoreOf(x) && x.g.week === anchor.g.week && typeOf.get(x.g.id) === typeOf.get(anchor.g.id)).sort((a, b) => b.kick - a.kick) : []),
    [states, anchor, typeOf],
  );
  if (seasonGames === null) return null;
  const anchorWeek = anchor ? weeks.find((w) => w.key === `${typeOf.get(anchor.g.id) ?? 'REG'}-${anchor.g.week}`) : undefined;
  // the Game of the Week, while its week is the one on now
  const gotw = odds.picks.games.find((g) => g.gotw);
  const gotwOn = gotw && anchor && gotw.week === anchor.g.week ? gotw : undefined;
  const stateOf = (g: PickGame) => states.find((x) => x.g.week === g.week && nickOf(x.g.away) === nickOf(g.away) && nickOf(x.g.home) === nickOf(g.home));
  return (
    <div className="sx-block tw" id="this-week">
      <SectionTitle kicker={anchorWeek ? `${anchorWeek.label} · ${anchorWeek.n} games` : 'Schedule'} glyph={CalendarDays}>This week</SectionTitle>
      {feat && <LiveField n={feat} live={liveNow} on={feat.g.id} pick={setChosen} id={feat.g.id} />}
      {!feat && gotwOn && <GotwStadium g={gotwOn} n={stateOf(gotwOn)} season={odds.season} id={stateOf(gotwOn)?.g.id ?? regularGameId(ids, odds.season, gotwOn.week, gotwOn.away, gotwOn.home) ?? gotwOn.id} />}
      <FinalsRow finals={finalsNow} />
      {anchor ? (
        <ScheduleWindow key={anchor.g.id} weeks={weeks} anchorId={anchor.g.id} priced={priced} stars={stars} starters={starters} />
      ) : (
        <div className="tw-win" aria-busy="true" />
      )}
      <p className="sx-note">Win chances from the betting lines, else club ratings.</p>
    </div>
  );
};

export default ThisWeek;
