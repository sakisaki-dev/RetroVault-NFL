import { useEffect, useMemo, useState } from 'react';
import { dataResponse } from '@/utils/dataStore';
import { findNFLTeam } from '@/utils/nflTeams';
import { loadScheduleSeason, type ScheduleSeason, type TableRow } from '@/utils/schedule';
import { openClub } from '@/utils/openClub';
import { loadStaticGameSeason, type GameDetail } from '@/utils/nflGames';
import { useLiveLayer, useLiveSettled } from '@/utils/liveLayer';
import { overlayGame, overlayRoster, overlayStandings } from '@/utils/liveOverlay';

/**
 * NFL edition: the club season page's data (scripts/nfl/club_season.py, scripts/nfl/cap.py) and the rules over it.
 * Everything loads per season and on demand; nothing is in a startup file.
 */

export { OPEN_CLUB_SEASON_EVENT } from '@/utils/openClub';
/** Opens a club's season (the This season tab). `season` defaults to the latest. */
export const openClubSeason = (club: string, season?: number) => openClub(club, { tab: 'season', season });
export const prefetchClubSeason = () => void import('@/components/clubseason/ClubSeasonSheet');

/** One player's season with one club */
export interface RosterRow {
  k: string;
  g: number;
  szn?: number;
  no?: number;
  aw?: string[];
  pyds?: number; ptd?: number; pint?: number; att?: number; cmp?: number;
  ryds?: number; rtd?: number; car?: number;
  rec?: number; recyds?: number; rectd?: number;
  tkl?: number; sck?: number; dint?: number; ff?: number; pd?: number;
  fgm?: number; fga?: number; xpm?: number; xpa?: number;
  pr?: number; pry?: number; kr?: number; kry?: number;
}
/** A club-season's special teams (scripts/nfl/club_season.py special_teams): the unit's field goals, extra points and its leading returner */
export interface ClubSpecial {
  fg?: [made: number, att: number];
  /** field goals by distance: 0-39, 40-49, 50+ as [made, attempts] */
  b?: [number, number][];
  long?: number;
  xp?: [made: number, att: number];
  /** the unit's field goal percentage rank among the clubs with an attempt (1 = best), and how many ranked */
  rk?: number;
  of?: number;
  /** the kicker with the most attempts, by his key */
  k?: string;
  ret?: { k: string; kr: number; kry: number; pr: number; pry: number };
}
/** A club-season's starters, picked when the data is built: the player keys in spot order (QB RB WR WR TE, DL DL LB LB DB DB) and how */
export interface ClubLineup { m: 'snaps' | 'weeks' | 'depth' | 'busiest'; k: string[] }
export interface ClubRosterFile { season: number; clubs: Record<string, RosterRow[]>; lineups?: Record<string, ClubLineup>; st?: Record<string, ClubSpecial> }

export interface CapFile {
  season: number;
  /** Derived league cap in $M (median of apy / cap share over deals signed that year); null when too few deals */
  cap: number | null;
  lastSigned: number;
  clubs: Record<string, { n: number; total: number; top: [name: string, pos: string, apy: number, signed: number, years: number][]; groups: Record<string, number> }>;
}

const memo = <T,>(path: string) => {
  const cache = new Map<number, Promise<T | null>>();
  return (year: number): Promise<T | null> => {
    let p = cache.get(year);
    if (!p) {
      p = dataResponse(`${path}/${year}.json`).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null);
      cache.set(year, p);
    }
    return p;
  };
};
export const loadClubRoster = memo<ClubRosterFile>('data/nfl/clubseason');
export const loadCap = memo<CapFile>('data/nfl/cap');

export interface ClubSeasonData {
  year: number;
  roster: RosterRow[] | null;
  lineup: ClubLineup | null;
  special: ClubSpecial | null;
  cap: CapFile | null;
  cell: TableRow | null;
  schedule: ScheduleSeason | null;
  games: GameDetail[] | null;
  /** Every club's games that season (the schedule analysis ranks all of them) */
  league: GameDetail[] | null;
}

/** undefined while loading; every piece may be null (a season with no file) */
export const useClubSeason = (abbr: string | undefined, year: number): ClubSeasonData | undefined => {
  const base = useStaticClubSeason(abbr, year);
  const layer = useLiveLayer();
  const settled = useLiveSettled();
  // ESPN's games over the static season (roster lines, the club's row in the table, the game list): liveOverlay.ts
  return useMemo(() => {
    // a season with games that should be over but have no score yet waits for ESPN's first answer, so the record is drawn once, not 5-5 then 7-6 (UX audit SEASON-12)
    if (base && !settled && base.games?.some((g) => !played(g) && Date.parse(g.date) < Date.now() + 864e5)) return undefined;
    if (!base || !abbr || !layer.games.length) return base;
    return {
      ...base,
      roster: overlayRoster(base.roster, abbr, year, layer),
      schedule: base.schedule ? overlayStandings(base.schedule, layer) : base.schedule,
      cell: base.schedule ? overlayStandings(base.schedule, layer).table.find((t) => t.abbr === abbr) ?? base.cell : base.cell,
      games: base.games ? base.games.map((g) => overlayGame(g, layer)) : base.games,
      league: base.league ? base.league.map((g) => overlayGame(g, layer)) : base.league,
    };
  }, [base, abbr, year, layer, settled]);
};
const useStaticClubSeason = (abbr: string | undefined, year: number): ClubSeasonData | undefined => {
  const [v, setV] = useState<ClubSeasonData | undefined>();
  useEffect(() => {
    if (!abbr) return;
    let live = true;
    setV((cur) => (cur && cur.year === year ? cur : undefined));
    void Promise.all([loadClubRoster(year), loadCap(year), loadScheduleSeason(String(year)), loadStaticGameSeason(year)]).then(([r, cap, schedule, gm]) => {
      if (!live) return;
      const all = gm ? [...gm.values()] : null;
      setV({
        year,
        roster: r?.clubs[abbr] ?? null,
        lineup: r?.lineups?.[abbr] ?? null,
        special: r?.st?.[abbr] ?? null,
        cap,
        schedule,
        cell: schedule?.table.find((t) => t.abbr === abbr) ?? null,
        games: all ? all.filter((g) => g.away === abbr || g.home === abbr).sort(gameOrder) : null,
        league: all ? [...all].sort(gameOrder) : null,
      });
    });
    return () => {
      live = false;
    };
  }, [abbr, year]);
  return v && v.year === year ? v : undefined;
};

const ROUND_ORDER: Record<string, number> = { REG: 0, WC: 1, DIV: 2, CON: 3, SB: 4 };
export const gameOrder = (a: GameDetail, b: GameDetail) => (ROUND_ORDER[a.type] ?? 9) - (ROUND_ORDER[b.type] ?? 9) || a.week - b.week || a.date.localeCompare(b.date);
const played = (g: GameDetail) => g.homeScore != null && g.awayScore != null;

export interface Ticket {
  game?: GameDetail;
  week: number;
  bye?: boolean;
  type: string;
  opp?: string;
  home?: boolean;
  pf?: number;
  pa?: number;
  r?: 'W' | 'L' | 'T';
  ot?: boolean;
  /** Closing line: points the club was favoured by (negative = underdog) */
  fav?: number;
  upset?: 'win' | 'loss';
}

/** Upset threshold: the loser was favoured by at least this many points on the closing line */
export const UPSET_POINTS = 3;

/** Every regular-season and playoff game as a ticket, with the bye week; upsets judged by the closing line. */
export const ticketsOf = (games: GameDetail[], abbr: string): Ticket[] => {
  const out: Ticket[] = [];
  const reg = games.filter((g) => g.type === 'REG');
  const weeks = new Set(reg.map((g) => g.week));
  const last = Math.max(0, ...[...weeks]);
  const seasonWeeks = reg.length ? last : 0;
  for (let w = 1; w <= seasonWeeks; w += 1) {
    if (!weeks.has(w)) out.push({ week: w, bye: true, type: 'REG' });
    else {
      const g = reg.find((x) => x.week === w);
      if (g) out.push(ticketOf(g, abbr));
    }
  }
  games.filter((g) => g.type !== 'REG').forEach((g) => out.push(ticketOf(g, abbr)));
  return out;
};
const ticketOf = (g: GameDetail, abbr: string): Ticket => {
  const home = g.home === abbr;
  const done = played(g);
  const pf = done ? (home ? g.homeScore : g.awayScore) : undefined;
  const pa = done ? (home ? g.awayScore : g.homeScore) : undefined;
  const r = pf == null || pa == null ? undefined : pf > pa ? 'W' : pf < pa ? 'L' : 'T';
  // spread_line is the home club's closing margin: positive = the home club was favoured
  const fav = g.spread == null ? undefined : home ? g.spread : -g.spread;
  const upset = r === 'W' && fav != null && fav <= -UPSET_POINTS ? 'win' : r === 'L' && fav != null && fav >= UPSET_POINTS ? 'loss' : undefined;
  return { game: g, week: g.week, type: g.type, opp: home ? g.away : g.home, home, pf, pa, r, ot: g.ot, fav, upset };
};

const ROUND_NAME: Record<string, string> = { WC: 'Wild Card', DIV: 'Divisional', CON: 'Conference championship', SB: 'Super Bowl' };
export interface SeasonResult {
  /** "Won Super Bowl XLII", "Lost in the Divisional round", "Missed the playoffs", "Season in progress" */
  text: string;
  champion: boolean;
  playoffs: boolean;
  live: boolean;
}
export const resultOf = (games: GameDetail[] | null, abbr: string, sched: ScheduleSeason | null): SeasonResult => {
  if (!games?.length) return { text: '', champion: false, playoffs: false, live: false };
  const post = games.filter((g) => g.type !== 'REG');
  const live = games.some((g) => !played(g)) || (sched?.regularSeasonGames ? games.filter((g) => g.type === 'REG' && played(g)).length < Math.min(17, sched.regularSeasonGames) && !post.length : false);
  const lastPost = [...post].sort(gameOrder).filter(played).pop();
  if (!lastPost) return { text: live ? 'Season in progress' : 'Missed the playoffs', champion: false, playoffs: false, live };
  const t = ticketOf(lastPost, abbr);
  if (lastPost.type === 'SB') {
    const roman = sched?.superBowl?.roman;
    return t.r === 'W'
      ? { text: roman ? `Won Super Bowl ${roman}` : 'Won the Super Bowl', champion: true, playoffs: true, live: false }
      : { text: roman ? `Lost Super Bowl ${roman}` : 'Lost the Super Bowl', champion: false, playoffs: true, live: false };
  }
  return { text: `Lost in the ${ROUND_NAME[lastPost.type] ?? 'playoffs'}${lastPost.type === 'CON' ? '' : ' round'}`, champion: false, playoffs: true, live: false };
};

export const clubName = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
