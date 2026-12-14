import type { Position } from '@/types/player';
import { NFL_TEAMS, findNFLTeam } from '@/utils/nflTeams';
import type { DraftFile } from '@/utils/draftInfo';
import type { BioFile } from '@/utils/bioInfo';
import type { ClubRosterFile, RosterRow } from '@/utils/clubSeason';
import type { Honours, InkFile, StreakFile } from '@/utils/seasonBoards';
import { displayName } from '@/utils/displayName';
import { isLegend, playerKey, type GamePlayer } from '../gameUtils';

/**
 * War Room's fact bank: every fact is a rule over the NFL data (draft.json, bio.json, honours.json, ink.json,
 * streaks.json, clubseason/<year>.json and the career totals), never written by hand. A template is one rule
 * ("Drafted by the {club}"); a fact is one instance of it ("Drafted by the Bears") with the set of eligible players
 * it is true for. Facts held by one player only, or by most of the pool, are dropped: one gives a player away,
 * the other says nothing.
 *
 * Eligible: league players (never real NFL legends) whose career the club-season files cover from the start (drafted
 * 1999 or later, or first seen after 1999), so "played for 2 clubs" is always the whole truth. No family data exists
 * in the NFL files, so there are no family facts.
 */

export interface CaseFiles {
  draft: DraftFile | null;
  bio: BioFile | null;
  honours: Honours | null;
  ink: InkFile | null;
  streaks: StreakFile | null;
  rosters: ClubRosterFile[];
}

export type Tier = 1 | 2 | 3;

export interface Fact {
  id: string;
  template: string;
  family: string;
  text: string;
  holders: Set<string>;
  /** -log2 share of the pool, eased by how famous the holders are */
  obscurity: number;
  tier: Tier;
}

export interface Bank {
  facts: Fact[];
  byPlayer: Map<string, Fact[]>;
  /** eligible players by key */
  pool: Map<string, GamePlayer>;
  /** recognisability 0..1 (rating, legacy, honours, games), for ALL */
  recog: Map<string, number>;
  templates: number;
  /** the lowest value in the pool */
  floor: number;
  value: (key: string) => number;
}

interface Season {
  year: number;
  club: string;
  row: RosterRow;
}

interface Profile {
  seasons: Season[];
  first: number;
  last: number;
}

const POS_NAME: Record<Position, string> = {
  QB: 'Quarterback',
  RB: 'Running back',
  WR: 'Wide receiver',
  TE: 'Tight end',
  OL: 'Offensive lineman',
  LB: 'Linebacker',
  DB: 'Defensive back',
  DL: 'Defensive lineman',
  K: 'Kicker',
};

const AWARD_NAME: Record<string, string> = {
  mvp: 'MVP',
  opoy: 'Offensive Player of the Year',
  dpoy: 'Defensive Player of the Year',
  oroy: 'Offensive Rookie of the Year',
  droy: 'Defensive Rookie of the Year',
  cpoy: 'Comeback Player of the Year',
  sbmvp: 'Super Bowl MVP',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const num = (n: number) => n.toLocaleString('en-US');
const ft = (inches: number) => `${Math.floor(inches / 12)}'${inches % 12}"`;
const decade = (y: number) => `${Math.floor(y / 10) * 10}s`;
const clubName = (abbr: string) => NFL_TEAMS.find((t) => t.abbreviation === abbr)?.name ?? abbr;
const clubAbbr = (name: string | null | undefined) => (name ? (findNFLTeam(name)?.abbreviation ?? null) : null);
const juco = (school: string) => /\b(CC|JC|C\.C\.|Community College|Junior College|J\.C\.)\b/i.test(school);
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** Career marks per position: [label, field on the player, thresholds] */
const CAREER_MARKS: Partial<Record<Position, [string, string, number[]][]>> = {
  QB: [
    ['career passing yards', 'passYds', [10000, 20000, 30000, 40000, 50000]],
    ['career passing TDs', 'passTD', [50, 100, 200, 300, 400]],
    ['career rushing yards', 'rushYds', [1000, 2500, 4000]],
  ],
  RB: [
    ['career rushing yards', 'rushYds', [2500, 5000, 7500, 10000, 12500]],
    ['career rushing TDs', 'rushTD', [25, 50, 75, 100]],
    ['career catches', 'receptions', [200, 400]],
  ],
  WR: [
    ['career catches', 'receptions', [250, 500, 750, 1000]],
    ['career receiving yards', 'recYds', [2500, 5000, 7500, 10000, 12500]],
    ['career receiving TDs', 'recTD', [25, 50, 75, 100]],
  ],
  TE: [
    ['career catches', 'receptions', [150, 300, 500, 750]],
    ['career receiving yards', 'recYds', [2000, 4000, 6000, 8000]],
    ['career receiving TDs', 'recTD', [20, 40, 60]],
  ],
  LB: [
    ['career tackles', 'tackles', [300, 600, 900, 1200]],
    ['career sacks', 'sacks', [20, 40, 60, 80]],
    ['career interceptions', 'interceptions', [5, 10, 20]],
  ],
  DB: [
    ['career tackles', 'tackles', [300, 500, 700, 900]],
    ['career interceptions', 'interceptions', [10, 20, 30, 40]],
    ['career sacks', 'sacks', [5, 10, 20]],
  ],
  DL: [
    ['career sacks', 'sacks', [20, 40, 60, 80, 100, 120]],
    ['career tackles', 'tackles', [200, 400, 600]],
    ['career forced fumbles', 'forcedFumbles', [10, 20, 30]],
  ],
  K: [
    ['career field goals', 'fgMade', [100, 200, 300, 400]],
    ['career 50+ yard field goals', 'fgMade50', [10, 25, 40]],
  ],
};

/** One-season peaks from the club-season rows (a season's rows summed over clubs): [label, row field, thresholds] */
const SEASON_PEAKS: [(m: string) => string, keyof RosterRow, number[], Position[]][] = [
  [(m) => `A ${m}-yard passing season`, 'pyds', [3000, 4000, 4500, 5000], ['QB']],
  [(m) => `A ${m}-TD passing season`, 'ptd', [25, 30, 35, 40, 45], ['QB']],
  [(m) => `A ${m}-yard rushing season`, 'ryds', [1000, 1250, 1500, 1750, 2000], ['RB', 'QB', 'WR']],
  [(m) => `A ${m}-rushing-TD season`, 'rtd', [10, 15, 20], ['RB', 'QB']],
  [(m) => `A ${m}-catch season`, 'rec', [80, 100, 120], ['WR', 'TE', 'RB']],
  [(m) => `A ${m}-yard receiving season`, 'recyds', [1000, 1250, 1500, 1750], ['WR', 'TE', 'RB']],
  [(m) => `A ${m}-TD receiving season`, 'rectd', [10, 12, 15], ['WR', 'TE', 'RB']],
  [(m) => `A ${m}-sack season`, 'sck', [10, 12.5, 15, 18], ['DL', 'LB', 'DB']],
  [(m) => `A ${m}-tackle season`, 'tkl', [100, 125, 150], ['LB', 'DB', 'DL']],
  [(m) => `A ${m}-interception season`, 'dint', [5, 7, 9], ['DB', 'LB']],
  [(m) => `A ${m}-field-goal season`, 'fgm', [30, 35, 40], ['K']],
  [(m) => `${m}+ kick returns in a season`, 'kr', [40, 60], ['WR', 'RB', 'DB']],
];

const STREAK_BANDS = [2, 3, 5, 7];

export const buildBank = (players: GamePlayer[], values: Map<string, number>, files: CaseFiles): Bank => {
  // ---------- profiles from the club-season files ----------
  const profiles = new Map<string, Profile>();
  for (const f of files.rosters) {
    for (const [club, rows] of Object.entries(f.clubs)) {
      for (const row of rows) {
        let p = profiles.get(row.k);
        if (!p) profiles.set(row.k, (p = { seasons: [], first: f.season, last: f.season }));
        p.seasons.push({ year: f.season, club, row });
        p.first = Math.min(p.first, f.season);
        p.last = Math.max(p.last, f.season);
      }
    }
  }
  const firstFile = Math.min(...files.rosters.map((f) => f.season));
  const lastFile = Math.max(...files.rosters.map((f) => f.season));

  const pool = new Map<string, GamePlayer>();
  for (const p of players) {
    if (isLegend(p)) continue;
    const key = playerKey(p);
    const prof = profiles.get(key);
    if (!prof || !values.has(key)) continue;
    const d = files.draft?.p[key];
    const draftYear = d && d.length > 1 ? d[1] : undefined;
    // the club files must cover his whole career: drafted in or after the first file's year, or first seen after it
    if (draftYear != null ? draftYear < firstFile : prof.first <= firstFile) continue;
    pool.set(key, p);
  }
  const keys = [...pool.keys()];
  const N = keys.length;

  // fame: each player's value as a percentile of the pool
  const sortedVals = keys.map((k) => values.get(k) ?? 0).sort((a, b) => a - b);
  const pct = (v: number) => {
    let lo = 0;
    let hi = sortedVals.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sortedVals[m] < v) lo = m + 1;
      else hi = m;
    }
    return N ? lo / N : 0;
  };
  const fame = new Map(keys.map((k) => [k, pct(values.get(k) ?? 0)]));
  // recognisability for ALL: honours (AP awards, rings, black ink), legacy, rating and games, as pool percentiles
  const honoursOf = new Map<string, number>();
  const gamesOf = new Map<string, number>();
  const draftFame = new Map<string, number>();
  const clubsOf = new Map<string, number>();
  const headline = new Map<string, number>();

  // ---------- collect facts ----------
  const raw = new Map<string, { template: string; family: string; text: string; holders: Set<string> }>();
  const templates = new Set<string>();
  const add = (key: string, family: string, template: string, inst: string, text: string) => {
    templates.add(template);
    const id = `${template}:${inst}`;
    let f = raw.get(id);
    if (!f) raw.set(id, (f = { template, family, text, holders: new Set() }));
    f.holders.add(key);
    if (template === 'season-peak' || template === 'streak' || template === 'ink-stat') headline.set(key, (headline.get(key) ?? 0) + 1);
  };

  // stars for "teammate of" and "same school as": the top 150 of the pool by value
  const stars = [...keys].sort((a, b) => (values.get(b) ?? 0) - (values.get(a) ?? 0)).slice(0, 150);
  const starSet = new Set(stars);
  const starTeams = new Map<string, Set<string>>(); // "year:club" -> star keys
  for (const s of stars) {
    for (const ss of profiles.get(s)!.seasons) {
      const id = `${ss.year}:${ss.club}`;
      let set = starTeams.get(id);
      if (!set) starTeams.set(id, (set = new Set()));
      set.add(s);
    }
  }
  const schoolOf = (k: string) => files.draft?.p[k]?.[0] ?? null;
  const starSchools = new Map<string, string[]>();
  for (const s of stars) {
    const sc = schoolOf(s);
    if (sc) starSchools.set(sc, [...(starSchools.get(sc) ?? []), s]);
  }
  const schoolCount = new Map<string, number>();
  for (const k of keys) {
    const sc = schoolOf(k);
    if (sc) schoolCount.set(sc, (schoolCount.get(sc) ?? 0) + 1);
  }

  // awards by player key from honours.json
  const awards = new Map<string, Map<string, number[]>>();
  for (const [year, byKind] of Object.entries(files.honours?.awards ?? {})) {
    for (const [kind, wins] of Object.entries(byKind)) {
      for (const w of wins) {
        if (!w.k || !pool.has(w.k)) continue;
        let m = awards.get(w.k);
        if (!m) awards.set(w.k, (m = new Map()));
        m.set(kind, [...(m.get(kind) ?? []), +year]);
      }
    }
  }
  const streakBest = new Map<string, Map<string, number>>();
  const markLabel = new Map((files.streaks?.thresholds ?? []).map((t) => [t.id, t.label]));
  for (const [mark, key, from, to] of files.streaks?.runs ?? []) {
    if (!pool.has(key)) continue;
    let m = streakBest.get(key);
    if (!m) streakBest.set(key, (m = new Map()));
    m.set(mark, Math.max(m.get(mark) ?? 0, to - from + 1));
  }

  for (const key of keys) {
    const p = pool.get(key)!;
    const pos = p.position;
    const prof = profiles.get(key)!;
    const rec = p as unknown as Record<string, unknown>;

    // position
    add(key, 'position', 'position', pos, POS_NAME[pos]);

    // draft
    const d = files.draft?.p[key];
    const drafted = !!d && d.length > 1 && d[2] != null;
    let draftAbbr: string | null = null;
    if (drafted && d) {
      const [, year, round, pick, club] = d as [string | null, number, number, number, string | null];
      draftFame.set(key, pick === 1 ? 1 : pick <= 5 ? 0.92 : pick <= 10 ? 0.85 : round === 1 ? 0.6 : round === 2 ? 0.3 : 0.1);
      add(key, 'draft', 'draft-round', String(round), round === 1 ? '1st-round pick' : `${nth(round)}-round pick`);
      if (pick === 1) add(key, 'draft', 'draft-slot', 'no1', 'No. 1 overall pick');
      if (pick <= 5) add(key, 'draft', 'draft-slot', 'top5', 'Top-5 pick');
      if (pick <= 10) add(key, 'draft', 'draft-slot', 'top10', 'Top-10 pick');
      if (pick >= 200) add(key, 'draft', 'draft-slot', '200', 'Picked 200th or later');
      if (round <= 3 && round >= 2) add(key, 'draft', 'draft-slot', 'day2', 'Day 2 pick (rounds 2–3)');
      if (round >= 4) add(key, 'draft', 'draft-slot', 'day3', 'Day 3 pick (rounds 4–7)');
      add(key, 'draft', 'draft-decade', decade(year), `Drafted in the ${decade(year)}`);
      add(key, 'draft', 'draft-year', String(year), `${year} draft class`);
      draftAbbr = clubAbbr(club);
      const rd = round === 1 ? '1st-rounder' : `${nth(round)}-rounder`;
      if (draftAbbr) {
        add(key, 'draft', 'draft-club', draftAbbr, `Drafted by the ${clubName(draftAbbr)}`);
        add(key, 'draft', 'draft-club-round', `${draftAbbr}:${round}`, `A ${rd} of the ${clubName(draftAbbr)}`);
      }
      add(key, 'draft', 'draft-year-round', `${year}:${round}`, `A ${rd} in the ${year} draft`);
      const born = files.bio?.p[key]?.[2];
      if (born) {
        const [by, bm, bd] = born.split('-').map(Number);
        const age = year - by - (bm > 4 || (bm === 4 && bd > 25) ? 1 : 0);
        if (age <= 21) add(key, 'draft', 'draft-age', 'young', 'Drafted at 21 or younger');
        if (age >= 24) add(key, 'draft', 'draft-age', 'old', 'Drafted at 24 or older');
      }
    } else if (d) {
      add(key, 'draft', 'undrafted', 'yes', 'Went undrafted');
    }

    // college
    const school = d?.[0] ?? null;
    const also = files.draft?.x?.[key] ?? [];
    if (school) {
      add(key, 'college', 'college', school, `Played college ball at ${school}`);
      if ((schoolCount.get(school) ?? 0) <= 4) add(key, 'college', 'college-small', 'yes', 'From a school with 4 or fewer league players');
      for (const s of starSchools.get(school) ?? []) {
        if (s !== key) add(key, 'college', 'college-mate', s, `Same college as ${displayName(pool.get(s)!.name)}`);
      }
    }
    if (also.length) add(key, 'college', 'college-transfer', 'yes', 'Played at 2+ colleges');
    if (also.some(juco)) add(key, 'college', 'college-juco', 'yes', 'Took the junior college route');

    // honours
    for (const [kind, years] of awards.get(key) ?? []) {
      add(key, 'honours', 'award', kind, kind === 'mvp' ? 'Has an MVP' : `Won ${AWARD_NAME[kind] ?? kind.toUpperCase()}`);
      if (years.length >= 2) add(key, 'honours', 'award-multi', kind, `${years.length >= 3 ? '3' : '2'}+ ${AWARD_NAME[kind] ?? kind} awards`);
    }
    const rings = typeof p.rings === 'number' ? p.rings : 0;
    if (rings >= 1) add(key, 'honours', 'rings', '1', 'Won a Super Bowl');
    if (rings >= 2) add(key, 'honours', 'rings', '2', '2+ Super Bowl rings');
    honoursOf.set(key, [...(awards.get(key)?.values() ?? [])].reduce((a, ys) => a + ys.length, 0) + rings);
    if (!awards.has(key) && !rings && prof.last - prof.first >= 7) add(key, 'honours', 'no-hardware', 'yes', '8+ seasons, no ring or AP award');

    // black ink
    const ink = files.ink?.players[key];
    if (ink) {
      let led = 0;
      for (const [stat, years] of Object.entries(ink)) {
        led += years.length;
        honoursOf.set(key, (honoursOf.get(key) ?? 0) + years.length * 0.5);
        add(key, 'ink', 'ink-stat', stat, `Led the league in ${(files.ink?.stats[stat] ?? stat).toLowerCase()}`);
      }
      if (led >= 3) add(key, 'ink', 'ink-count', '3', 'Led the league 3+ times');
    }

    // streaks
    for (const [mark, len] of streakBest.get(key) ?? []) {
      for (const b of STREAK_BANDS) if (len >= b) add(key, 'streak', 'streak', `${mark}:${b}`, `${b} straight seasons of ${markLabel.get(mark) ?? mark}`);
    }

    // clubs
    const clubs = new Map<string, Set<number>>();
    const numbers = new Set<number>();
    const clubNumbers = new Set<string>();
    for (const s of prof.seasons) {
      let set = clubs.get(s.club);
      if (!set) clubs.set(s.club, (set = new Set()));
      set.add(s.year);
      if (s.row.no != null) {
        numbers.add(s.row.no);
        clubNumbers.add(`${s.row.no}:${s.club}`);
      }
    }
    const nClubs = clubs.size;
    clubsOf.set(key, nClubs);
    add(
      key,
      'clubs',
      'club-count',
      String(Math.min(nClubs, 5)),
      nClubs === 1 ? 'One club, whole career' : nClubs >= 5 ? 'Played for 5+ clubs' : `Played for ${nClubs} clubs`,
    );
    const divs = new Set<string>();
    const confs = new Set<string>();
    for (const [club, years] of clubs) {
      add(key, 'clubs', 'club', club, `Played for the ${clubName(club)}`);
      if (years.size >= 8) add(key, 'clubs', 'club-long', 'yes', '8+ seasons with one club');
      const t = NFL_TEAMS.find((x) => x.abbreviation === club);
      if (t) {
        divs.add(`${t.conference} ${t.division}`);
        confs.add(t.conference);
      }
    }
    for (const dv of divs) add(key, 'clubs', 'division', dv, `Played in the ${dv}`);
    const clubList = [...clubs.keys()].sort();
    if (clubList.length <= 6)
      for (let i = 0; i < clubList.length; i++)
        for (let j = i + 1; j < clubList.length; j++)
          add(key, 'clubs', 'club-pair', `${clubList[i]}:${clubList[j]}`, `Played for both the ${clubName(clubList[i])} and ${clubName(clubList[j])}`);
    if (confs.size === 2) add(key, 'clubs', 'both-conf', 'yes', 'Played in both the AFC and NFC');
    if (draftAbbr && nClubs === 1 && clubs.has(draftAbbr) && prof.last - prof.first >= 3)
      add(key, 'clubs', 'draft-loyal', 'yes', 'Never left the club that drafted him');
    if (draftAbbr && !clubs.has(draftAbbr)) add(key, 'clubs', 'draft-gone', 'yes', 'Never played for the club that drafted him');

    // era and longevity
    add(key, 'era', 'debut-decade', decade(prof.first), `Rookie season in the ${decade(prof.first)}`);
    add(key, 'era', 'debut-year', String(prof.first), `First season: ${prof.first}`);
    if (prof.last === lastFile) add(key, 'era', 'active', 'yes', `On a ${lastFile} roster`);
    const span = prof.last - prof.first + 1;
    for (const b of [5, 10, 15]) if (span >= b) add(key, 'era', 'span', String(b), `${b}+ seasons in the league`);
    const games = prof.seasons.reduce((a, s) => a + (s.row.g ?? 0), 0);
    gamesOf.set(key, games);
    for (const b of [100, 150, 200]) if (games >= b) add(key, 'era', 'games', String(b), `${b}+ games played`);

    // jersey
    for (const n of numbers) add(key, 'jersey', 'jersey', String(n), `Wore No. ${n}`);
    if (numbers.size >= 3) add(key, 'jersey', 'jersey-multi', 'yes', 'Wore 3+ numbers');
    for (const cn of clubNumbers) {
      const [n, c] = cn.split(':');
      add(key, 'jersey', 'jersey-club', cn, `Wore No. ${n} for the ${clubName(c)}`);
    }

    // teammates of a star
    for (const s of prof.seasons) {
      for (const star of starTeams.get(`${s.year}:${s.club}`) ?? []) {
        if (star !== key) add(key, 'teammates', 'teammate', star, `Teammate of ${displayName(pool.get(star)!.name)}`);
      }
    }

    // body and birth
    const bio = files.bio?.p[key];
    if (bio) {
      const [h, w, born] = bio;
      if (h) {
        add(key, 'body', 'height', String(h), `Listed at ${ft(h)}`);
        if (h >= 77) add(key, 'body', 'height-band', 'tall', `6'5" or taller`);
        if (h <= 69) add(key, 'body', 'height-band', 'short', `5'9" or shorter`);
      }
      if (w) {
        if (w >= 300) add(key, 'body', 'weight', '300', '300+ lb');
        if (w >= 330) add(key, 'body', 'weight', '330', '330+ lb');
        if (w < 190) add(key, 'body', 'weight', 'light', 'Under 190 lb');
        const band = Math.floor(w / 10) * 10;
        add(key, 'body', 'weight-band', String(band), `Weighs ${band}–${band + 9} lb`);
      }
      if (born) {
        const [by, bm] = born.split('-').map(Number);
        add(key, 'birth', 'born-decade', decade(by), `Born in the ${decade(by)}`);
        add(key, 'birth', 'born-month', String(bm), `Born in ${MONTHS[bm - 1]}`);
        add(key, 'birth', 'born-year', String(by), `Born in ${by}`);
      }
    }

    // career marks
    for (const [label, field, marks] of CAREER_MARKS[pos] ?? []) {
      const v = rec[field];
      if (typeof v !== 'number') continue;
      for (const m of marks) if (v >= m) add(key, 'stats', 'career-mark', `${field}:${m}`, `${num(m)}+ ${label}`);
    }

    // one-season peaks
    const byYear = new Map<number, Partial<Record<keyof RosterRow, number>>>();
    for (const s of prof.seasons) {
      const y = byYear.get(s.year) ?? {};
      for (const [, f] of SEASON_PEAKS) {
        const v = s.row[f];
        if (typeof v === 'number') y[f] = (y[f] ?? 0) + v;
      }
      byYear.set(s.year, y);
    }
    for (const [text, f, marks, poss] of SEASON_PEAKS) {
      if (!poss.includes(pos)) continue;
      let best = 0;
      for (const y of byYear.values()) best = Math.max(best, y[f] ?? 0);
      for (const m of marks) if (best >= m) add(key, 'peak', 'season-peak', `${String(f)}:${m}`, text(num(m)));
    }
  }

  // ---------- score obscurity, drop facts that give a player away or say nothing ----------
  const facts: Fact[] = [];
  const byPlayer = new Map<string, Fact[]>();
  for (const [id, f] of raw) {
    const n = f.holders.size;
    if (n < 2 || n > N * 0.6) continue;
    let fsum = 0;
    for (const k of f.holders) fsum += fame.get(k) ?? 0;
    const avgFame = fsum / n;
    const rarity = -Math.log2(n / N);
    // facts about famous players are better known: ease them; star-referencing facts read easier too
    const obscurity = rarity * (1.15 - avgFame * 0.45) - (starSet.size && /^(teammate|college-mate):/.test(id) ? 0.5 : 0);
    const tier: Tier = obscurity < 3.2 ? 1 : obscurity < 6 ? 2 : 3;
    const fact: Fact = { id, template: f.template, family: f.family, text: f.text, holders: f.holders, obscurity, tier };
    facts.push(fact);
    for (const k of f.holders) {
      let arr = byPlayer.get(k);
      if (!arr) byPlayer.set(k, (arr = []));
      arr.push(fact);
    }
  }

  const pctOf = (m: Map<string, number>) => {
    const sorted = keys.map((k) => m.get(k) ?? 0).sort((a, b) => a - b);
    return (v: number) => {
      let lo = 0;
      let hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] < v) lo = mid + 1;
        else hi = mid;
      }
      return N ? lo / N : 0;
    };
  };
  const legacy = new Map(keys.map((k) => [k, Number(pool.get(k)!.careerLegacy) || 0]));
  const legacyPct = pctOf(legacy);
  const gamesPct = pctOf(gamesOf);
  // Recognisable is not the same as good: a high draft slot, hardware, headline seasons or a long legacy each make a
  // name known on their own (a top-10 bust counts), so half the score is the strongest single signal and half a blend.
  const recog = new Map(
    keys.map((k) => {
      const draft = draftFame.get(k) ?? 0;
      const hon = Math.min(1, (honoursOf.get(k) ?? 0) / 4);
      const head = Math.min(1, (headline.get(k) ?? 0) / 8);
      const leg = legacyPct(legacy.get(k) ?? 0);
      const val = fame.get(k) ?? 0;
      const gms = gamesPct(gamesOf.get(k) ?? 0);
      const clubs = Math.min(1, ((clubsOf.get(k) ?? 1) - 1) / 5);
      const blend = 0.22 * draft + 0.16 * hon + 0.16 * head + 0.14 * leg + 0.12 * val + 0.12 * gms + 0.08 * clubs;
      return [k, 0.5 * Math.max(draft, hon, head, leg) + 0.5 * blend];
    }),
  );

  return { facts, byPlayer, pool, recog, templates: templates.size, floor: sortedVals[0] ?? 0, value: (k) => values.get(k) ?? 0 };
};

// ---------- building a board ----------

export type Mode = 'scout' | 'blind';

export interface Locker {
  no: number;
  key: string;
  player: GamePlayer;
  value: number;
  bullets: Fact[];
  /** how many pool players fit every bullet (1 = only him) */
  matches: number;
}

const rand = (n: number) => Math.floor(Math.random() * n);
const pickOne = <T>(a: T[]): T | undefined => a[rand(a.length)];
const shuffleArr = <T>(a: T[]) => {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
};

/** How many players fit every bullet (only players at `pos` when a position board is being dealt). */
const countMatches = (bank: Bank, bullets: Fact[], pos?: Position) => {
  const [first, ...rest] = [...bullets].sort((a, b) => a.holders.size - b.holders.size);
  let n = 0;
  for (const k of first.holders) if ((!pos || bank.pool.get(k)?.position === pos) && rest.every((f) => f.holders.has(k))) n++;
  return n;
};

/**
 * A locker's bullets: one per tier for Scout (easy, medium, hard), a medium and a hard one for Blind, all from
 * different families. Every set must fit 2+ pool players; a star (top 10% by value) needs 4+ on Scout so the
 * easy bullet can't name him outright. The best of a few tries is the set whose match count is nearest the target.
 */
export const bulletsFor = (bank: Bank, key: string, mode: Mode, star: boolean, pos?: Position): { bullets: Fact[]; matches: number } | null => {
  // a position board: every case is that position, so "plays X" says nothing and matches count within the position
  const facts = (bank.byPlayer.get(key) ?? []).filter((f) => f.template !== 'debut-year' && !(pos && f.template === 'position'));
  const tiers: Tier[][] =
    mode === 'scout'
      ? [[1], [2], [3, 2]]
      : [
          [2, 1],
          [3, 2],
        ];
  const need = mode === 'scout' && star ? 4 : 2;
  const target = mode === 'scout' ? 6 : 3;
  let best: { bullets: Fact[]; matches: number; score: number } | null = null;
  for (let tries = 0; tries < 60; tries++) {
    const used = new Set<string>();
    const bullets: Fact[] = [];
    for (const want of tiers) {
      const options = facts.filter((f) => want.includes(f.tier) && !used.has(f.family));
      const f = pickOne(options.filter((o) => o.tier === want[0])) ?? pickOne(options);
      if (!f) break;
      used.add(f.family);
      bullets.push(f);
    }
    if (bullets.length !== tiers.length) continue;
    const matches = countMatches(bank, bullets, pos);
    if (matches < need) continue;
    const score = Math.abs(Math.log((matches + 1) / (target + 1)));
    if (!best || score < best.score) best = { bullets, matches, score };
    if (score < 0.2) break;
  }
  return best ? { bullets: best.bullets.sort((a, b) => a.tier - b.tier), matches: best.matches } : null;
};

export const LOCKERS = 12;
/** value bands of the board, from the top of the pool down: [share of the pool from, to, how many] (a few big values, many small) */
const BANDS: [number, number, number][] = [
  [0, 0.02, 2],
  [0.02, 0.1, 2],
  [0.1, 0.3, 3],
  [0.3, 0.8, 5],
];

export type Board = 'ALL' | Position;
export const BOARDS: Board[] = ['ALL', 'QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'LB', 'DB', 'K'];

/** The boards this pool can deal: ALL plus every position with enough eligible players (the arcade pool may have no kickers). */
export const boardsFor = (bank: Bank): Board[] =>
  BOARDS.filter((b) => b === 'ALL' || [...bank.pool.keys()].filter((k) => bank.pool.get(k)!.position === b && (bank.byPlayer.get(k)?.length ?? 0) >= 5).length >= 30);

/** ALL: [share of the pool by recognisability from, to, how many]: mostly names you know (stars, busts, journeymen), a few deep cuts */
const ALL_BANDS: [number, number, number][] = [
  [0, 0.03, 4],
  [0.03, 0.1, 5],
  [0.25, 1, 3],
];

/**
 * Twelve cases. A position board takes that position only, spread over rating bands (a few stars, many depth
 * players); ALL leans on recognisable names (nine from the top 10% by recognisability) with three deep cuts.
 */
export const dealBoard = (bank: Bank, mode: Mode, board: Board = 'ALL'): Locker[] => {
  const pos = board === 'ALL' ? undefined : board;
  const eligible = [...bank.pool.keys()].filter((k) => (bank.byPlayer.get(k)?.length ?? 0) >= 5 && (!pos || bank.pool.get(k)!.position === pos));
  const byValue = [...eligible].sort((a, b) => bank.value(b) - bank.value(a));
  const ranked = pos ? byValue : [...eligible].sort((a, b) => (bank.recog.get(b) ?? 0) - (bank.recog.get(a) ?? 0));
  const starCut = bank.value(byValue[Math.floor(byValue.length * 0.1)] ?? '') || Infinity;
  const picked: Locker[] = [];
  const usedPos = new Map<string, number>();
  const usedVals = new Set<number>();
  for (const [from, to, count] of pos ? BANDS : ALL_BANDS) {
    const a = Math.floor(ranked.length * from);
    const slice = shuffleArr(ranked.slice(a, Math.max(Math.floor(ranked.length * to), a + count)));
    let got = 0;
    // first pass: a new value and (ALL) at most three per position; second pass fills what's missing without those limits
    for (const strict of [true, false]) {
      for (const k of slice) {
        if (got >= count) break;
        const p = bank.pool.get(k)!;
        if (picked.some((x) => x.key === k)) continue;
        if (strict && ((!pos && (usedPos.get(p.position) ?? 0) >= 3) || usedVals.has(bank.value(k)))) continue;
        const b = bulletsFor(bank, k, mode, bank.value(k) >= starCut, pos);
        if (!b) continue;
        usedPos.set(p.position, (usedPos.get(p.position) ?? 0) + 1);
        usedVals.add(bank.value(k));
        picked.push({ no: 0, key: k, player: p, value: bank.value(k), bullets: b.bullets, matches: b.matches });
        got++;
      }
    }
  }
  return shuffleArr(picked).map((l, i) => ({ ...l, no: i + 1 }));
};

/** Steals: chances to look at another case and swap or keep */
export const CHANCES = 3;
