import type { Player } from '@/types/player';
import { foldText, searchPlayersScored, type SearchIndex } from '@/utils/playerSearch';
import { searchTeams } from '@/utils/teamSearch';
import { bannerTeamOf } from '@/utils/playerExtras';
import { firstAndLast } from '@/utils/displayName';
import type { NFLTeam } from '@/utils/nflTeams';

/**
 * "Search that answers": a typed phrase that names a question ("mahomes vs allen", "chiefs schedule", "afc east
 * standings") becomes one "Jump to" row that goes straight to the answer. Fixed rules over the words typed, no AI: the
 * players and clubs come from the same matching as the rest of the search. Pure (no React, no navigation): the row's
 * `target` says where it goes and searchIntentRun.ts goes there.
 */

export type IntentKind =
  | 'h2h'
  | 'gamelog'
  | 'news'
  | 'fantasy'
  | 'schedule'
  | 'roster'
  | 'stats'
  | 'injuries'
  | 'clubnews'
  | 'standings'
  | 'division'
  | 'playoffs'
  | 'leaders'
  | 'scores';

export type SeasonPane = 'scores' | 'standings' | 'leaders' | 'playoffs' | 'power';
export type LeaderGroup = 'pass' | 'rush' | 'rec' | 'def' | 'kick';

export type IntentTarget =
  | { t: 'h2h'; a: Player; b: Player; season: boolean }
  | { t: 'dd'; p: Player; section: 'dd-gamelog' | 'dd-news' | 'dd-fantasy'; view?: 'log' }
  | { t: 'club'; club: string; section: 'schedule' | 'roster' | 'stats' }
  | { t: 'news'; club: string; injuries: boolean }
  | { t: 'season'; pane: SeasonPane; div?: string; group?: LeaderGroup };

export interface Intent {
  id: string;
  kind: IntentKind;
  /** The bold line ("Mahomes vs Allen") */
  label: string;
  /** The muted line ("Head to head · 2026 season") */
  sub: string;
  /** Clubs whose colours the row wears: two split the accent (vs), none is gold */
  clubs: string[];
  target: IntentTarget;
}

/** What the rules need from the app: who and which club a few typed words name (undefined = nobody clearly). */
export interface IntentCtx {
  player: (text: string) => Player | undefined;
  club: (text: string) => NFLTeam | undefined;
  /** "2026" for the sub-lines; omit to leave it out */
  season?: string;
}

/** A player is "named" only by a surname or a name start: a looser hit (a club word, a typo) is no question */
const NAMED = 400;

export const makeIntentCtx = (index: SearchIndex, season?: string): IntentCtx => ({
  season,
  player: (text) => {
    const q = foldText(text).trim();
    if (q.length < 3) return undefined;
    const hits = searchPlayersScored(index, q, 8);
    if (!hits.length || hits[0].s < NAMED) return undefined;
    // Several players share the surname ("allen"): the one playing now beats a legend, then the usual ranking
    const tied = hits.filter((h) => h.s === hits[0].s).map((h) => h.e.p).sort((a, b) => (b.careerLegacy || 0) - (a.careerLegacy || 0));
    return tied.find((p) => p.status === 'Active' && !p.isRealLegend) ?? tied.find((p) => !p.isRealLegend) ?? tied[0];
  },
  club: (text) => {
    const q = foldText(text).trim();
    if (q.length < 2) return undefined;
    const hits = searchTeams(q, 3);
    // "new" names four clubs: not a club. A name, a city or an abbreviation that names exactly one is.
    if (hits.length === 1) return hits[0];
    return hits.find((t) => foldText(t.name) === q || t.abbreviation.toLowerCase() === q);
  },
});

const norm = (s: string) =>
  foldText(s)
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const short = (p: Player) => firstAndLast(p.name).last || p.name;
const isActive = (p: Player) => p.status === 'Active' && !p.isRealLegend;
const clubOf = (p: Player) => bannerTeamOf(p) ?? p.team ?? '';
const yr = (c: IntentCtx) => (c.season ? ` · ${c.season} season` : '');

/* ---- the league-wide questions ---- */

const DIVISION = /\b(afc|nfc)\s+(east|west|north|south)\b/;
const LEADER_GROUPS: [RegExp, LeaderGroup, string][] = [
  [/\b(passing|pass|passer|passers|qb|quarterback|quarterbacks|touchdown passes|td passes|completions|passing yards?|passing tds?)\b/, 'pass', 'Passing'],
  [/\b(rushing|rush|rusher|rushers|rb|running back|running backs|carries|rushing yards?|rushing tds?)\b/, 'rush', 'Rushing'],
  [/\b(receiving|receivers?|catches|receptions?|wr|te|receiving yards?|receiving tds?)\b/, 'rec', 'Receiving'],
  [/\b(defense|defensive|sacks?|tackles?|interceptions?|ints?|takeaways?)\b/, 'def', 'Defense'],
  [/\b(kicking|kicker|kickers|field goals?|fgs?|punt(ing|ers?)?)\b/, 'kick', 'Kicking'],
];

const leagueIntent = (q: string, c: IntentCtx): Intent | undefined => {
  const line = (kind: IntentKind, label: string, sub: string, target: IntentTarget): Intent => ({ id: `${kind}:${label}`, kind, label, sub, clubs: [], target });
  const d = q.match(DIVISION);
  if (d && /^(?:(?:the|current|nfl)\s+)?(?:afc|nfc)\s+(?:east|west|north|south)(?:\s+(?:division|standings?|table|race|picture))?$/.test(q) && /(standings?|table|race|division|picture)/.test(q)) {
    const div = `${d[1].toUpperCase()} ${d[2][0].toUpperCase()}${d[2].slice(1)}`;
    return line('division', `${div} standings`, `Season · Table${yr(c)}`, { t: 'season', pane: 'standings', div });
  }
  const conf = q.match(/^(?:(?:the|current)\s+)?(afc|nfc)\s+(?:standings?|table|race|picture)$/);
  if (conf) return line('division', `${conf[1].toUpperCase()} standings`, `Season · Table${yr(c)}`, { t: 'season', pane: 'standings', div: conf[1].toUpperCase() });
  if (/^(?:(?:the|current|nfl|league|season)\s+)*(?:standings?|table|league table|power rankings?)$/.test(q) && !/power/.test(q))
    return line('standings', 'Standings', `Season · Table${yr(c)}`, { t: 'season', pane: 'standings' });
  if (/^(?:(?:the|current|nfl|season)\s+)*(?:playoffs?|playoff (?:picture|race|bracket|seeds?|seeding)|seeds?|seeding|bracket|wild ?card race)$/.test(q))
    return line('playoffs', 'Playoff picture', `Season · Playoffs${yr(c)}`, { t: 'season', pane: 'playoffs' });
  if (/^(?:(?:the|current|nfl|season|todays?|this week'?s?|week)\s+)*(?:scores?|scoreboard|results)$/.test(q))
    return line('scores', 'Scores', `Season · Scores${yr(c)}`, { t: 'season', pane: 'scores' });
  const lead = q.match(/^(?:(?:the|current|nfl|season|league)\s+)*(.*?)\s*(?:stat\s+)?(?:leaders?|leaderboards?|leading)$/);
  if (lead && /(leaders?|leaderboards?|leading)$/.test(q)) {
    const rest = lead[1].trim();
    if (!rest) return line('leaders', 'League leaders', `Season · Leaders${yr(c)}`, { t: 'season', pane: 'leaders' });
    for (const [re, group, name] of LEADER_GROUPS) {
      if (re.test(rest)) {
        const stat = rest.replace(/\b(the|nfl|league|season)\b/g, '').trim();
        const label = stat && stat !== name.toLowerCase() ? `${stat.replace(/\b\w/g, (m) => m.toUpperCase())} leaders` : `${name} leaders`;
        return line('leaders', label, `Season · Leaders · ${name}${yr(c)}`, { t: 'season', pane: 'leaders', group });
      }
    }
  }
  return undefined;
};

/* ---- one player or one club and a topic word ---- */

const PLAYER_TOPIC: [RegExp, 'gamelog' | 'news' | 'fantasy'][] = [
  [/\s+(?:game ?logs?|games|last (?:5|five|10|ten)(?: games)?|recent games|recent form)$/, 'gamelog'],
  [/\s+(?:news|headlines|injury report|injury)$/, 'news'],
  [/\s+(?:fantasy|fantasy points|ppr|fantasy stats)$/, 'fantasy'],
];
const CLUB_TOPIC: [RegExp, 'schedule' | 'roster' | 'stats' | 'injuries' | 'clubnews'][] = [
  [/\s+(?:schedule|schedules|fixtures|games|upcoming|next games?)$/, 'schedule'],
  [/\s+(?:roster|depth chart|lineup|players)$/, 'roster'],
  [/\s+(?:stats|statistics|leaders)$/, 'stats'],
  [/\s+(?:injuries|injury report|injury|injured)$/, 'injuries'],
  [/\s+news$/, 'clubnews'],
];

const CLUB_SUB: Record<'schedule' | 'roster' | 'stats', string> = { schedule: 'Schedule', roster: 'Roster', stats: 'Stat leaders' };

const topicIntent = (q: string, c: IntentCtx): Intent | undefined => {
  // clubs first for the words only clubs have; "games" and "news" belong to a player when the name is one
  for (const [re, kind] of CLUB_TOPIC) {
    const m = q.match(re);
    if (!m) continue;
    const rest = q.slice(0, m.index).trim();
    const t = rest ? c.club(rest) : undefined;
    if (!t) continue;
    if (kind === 'injuries' || kind === 'clubnews') {
      const inj = kind === 'injuries';
      return { id: `${kind}:${t.name}`, kind, label: `${t.name} ${inj ? 'injuries' : 'news'}`, sub: inj ? 'News · Injuries' : 'News', clubs: [t.name], target: { t: 'news', club: t.name, injuries: inj } };
    }
    return {
      id: `${kind}:${t.name}`,
      kind,
      label: `${t.name} ${kind}`,
      sub: `${CLUB_SUB[kind]} · ${c.season ?? 'this'} season`.replace(' · this season', ' · This season'),
      clubs: [t.name],
      target: { t: 'club', club: t.name, section: kind },
    };
  }
  for (const [re, kind] of PLAYER_TOPIC) {
    const m = q.match(re);
    if (!m) continue;
    const rest = q.slice(0, m.index).trim();
    const p = rest ? c.player(rest) : undefined;
    if (!p || p.isRealLegend) continue;
    const name = short(p);
    const base = { id: `${kind}:${p.name}`, clubs: [clubOf(p)].filter(Boolean) };
    if (kind === 'gamelog') return { ...base, kind, label: `${name} game log`, sub: `Deep Dive · Games · Game log`, target: { t: 'dd', p, section: 'dd-gamelog', view: 'log' } };
    if (kind === 'news') return { ...base, kind, label: `${name} news`, sub: 'Deep Dive · News', target: { t: 'dd', p, section: 'dd-news' } };
    return { ...base, kind, label: `${name} fantasy`, sub: 'Deep Dive · Fantasy points', target: { t: 'dd', p, section: 'dd-fantasy' } };
  }
  return undefined;
};

/* ---- "<player> vs <player>" ---- */

const VS = /^(?:compare\s+)?(.+?)\s+(?:vs|v|versus|against|and|with|or)\s+(.+?)(?:\s+(?:head to head|h2h|stats|comparison|compare))?$/;
const vsIntent = (q: string, c: IntentCtx): Intent | undefined => {
  const m = q.match(VS);
  if (!m) return undefined;
  const hasCompare = /^compare\s/.test(q);
  // "and", "with" and "or" only mean a comparison after the word "compare"; "vs" and friends always do
  const sep = q.slice(m[1].length + (hasCompare ? 8 : 0)).match(/^\s+(vs|v|versus|against|and|with|or)\s/)?.[1];
  if (!hasCompare && sep && !/^(vs|v|versus|against)$/.test(sep)) return undefined;
  const a = c.player(m[1]);
  const b = c.player(m[2]);
  if (!a || !b || a === b || a.name === b.name) return undefined;
  const season = isActive(a) && isActive(b);
  return {
    id: `h2h:${a.name}:${b.name}`,
    kind: 'h2h',
    label: `${short(a)} vs ${short(b)}`,
    sub: `Head to head · ${season ? `${c.season ? `${c.season} season` : 'This season'}` : 'Career'}`,
    clubs: [clubOf(a), clubOf(b)].filter(Boolean),
    target: { t: 'h2h', a, b, season },
  };
};

/** Cheap gate, compiled once: a query without one of these words asks nothing, so no player or club is looked up for it */
const KEYWORD = /\b(vs|v|versus|against|compare|and|with|or|game ?logs?|games|last|recent|news|headlines|injur\w*|fantasy|ppr|schedules?|fixtures|upcoming|next|roster|depth|lineup|players|stats|statistics|leaders?|leaderboards?|leading|standings?|table|playoffs?|seeds?|seeding|bracket|scores?|scoreboard|results|picture|race|division)\b/;
const MAX_LEN = 60;

/** The one-row answers a query asks for (none when it asks nothing). */
export const parseIntents = (query: string, c: IntentCtx): Intent[] => {
  if (query.length < 4 || query.length > MAX_LEN) return [];
  const q = norm(query);
  if (q.length < 4 || !KEYWORD.test(q)) return [];
  const hit = leagueIntent(q, c) ?? vsIntent(q, c) ?? topicIntent(q, c);
  return hit ? [hit] : [];
};

/**
 * "Also try" phrases under the results when the whole query is one player or one club: each is a query that
 * parseIntents answers (the chip fills the field with it).
 */
export const alsoTry = (query: string, c: IntentCtx): string[] => {
  if (query.length < 3 || query.length > 24) return [];
  const q = norm(query);
  if (q.length < 3 || q.split(' ').length > 2 || KEYWORD.test(q)) return [];
  const p = c.player(q);
  if (p && !p.isRealLegend) {
    const n = short(p).toLowerCase();
    return [`${n} game log`, `${n} news`, ...(isActive(p) ? [`${n} fantasy`] : [])].slice(0, 3);
  }
  const t = c.club(q);
  if (t) {
    const n = t.name.toLowerCase();
    return [`${n} schedule`, `${n} roster`, `${n} injuries`];
  }
  return [];
};
