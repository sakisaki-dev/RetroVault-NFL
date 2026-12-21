// Run: npm run test:intent (the "Jump to" rows and "Also try" chips of the quick search, src/utils/searchIntent.ts)
import { buildSearchIndex } from '../src/utils/playerSearch';
import { alsoTry, makeIntentCtx, parseIntents } from '../src/utils/searchIntent';
import type { Player } from '../src/types/player';

const mk = (name: string, position: string, team: string, status = 'Active', careerLegacy = 100): Player =>
  ({ name, position, team, status, careerLegacy, isRealLegend: false }) as unknown as Player;
const players = [
  mk('Patrick Mahomes', 'QB', 'Chiefs', 'Active', 900),
  mk('Josh Allen', 'QB', 'Bills', 'Active', 800),
  mk('Keenan Allen', 'WR', 'Bears', 'Active', 300),
  mk('Lamar Jackson', 'QB', 'Ravens', 'Active', 700),
  mk('Derrick Henry', 'RB', 'Ravens', 'Active', 600),
  mk('Tom Brady', 'QB', 'Buccaneers', 'Retired', 1000),
];
const ctx = makeIntentCtx(buildSearchIndex(players), '2026');

// query -> expected "kind: label" (or '' for no row)
const cases: [string, string][] = [
  ['mahomes vs allen', 'h2h: Mahomes vs Allen'],
  ['Mahomes v Jackson', 'h2h: Mahomes vs Jackson'],
  ['compare mahomes and lamar jackson', 'h2h: Mahomes vs Jackson'],
  ['patrick mahomes versus tom brady', 'h2h: Mahomes vs Brady'],
  ['mahomes game log', 'gamelog: Mahomes game log'],
  ['derrick henry last 5', 'gamelog: Henry game log'],
  ['lamar games', 'gamelog: Jackson game log'],
  ['mahomes news', 'news: Mahomes news'],
  ['mahomes fantasy', 'fantasy: Mahomes fantasy'],
  ['chiefs schedule', 'schedule: Chiefs schedule'],
  ['kansas city roster', 'roster: Chiefs roster'],
  ['ravens stats', 'stats: Ravens stats'],
  ['bills injuries', 'injuries: Bills injuries'],
  ['standings', 'standings: Standings'],
  ['afc east standings', 'division: AFC East standings'],
  ['nfc standings', 'division: NFC standings'],
  ['playoff picture', 'playoffs: Playoff picture'],
  ['seeds', 'playoffs: Playoff picture'],
  ['leaders', 'leaders: League leaders'],
  ['passing leaders', 'leaders: Passing leaders'],
  ['rushing yards leaders', 'leaders: Rushing Yards leaders'],
  ['scores', 'scores: Scores'],
  // no intent
  ['mahomes', ''],
  ['chiefs', ''],
  ['new schedule', ''],
  ['allen vs allen', ''],
  ['chiefs vs bills', ''],
  ['zzzz news', ''],
];
let bad = 0;
for (const [q, want] of cases) {
  const i = parseIntents(q, ctx)[0];
  const got = i ? `${i.kind}: ${i.label}` : '';
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${q.padEnd(36)} -> ${got || '(none)'}${i ? `  [${i.sub}] clubs=${i.clubs.join('/')}` : ''}${ok ? '' : `   want ${want || '(none)'}`}`);
}
for (const q of ['mahomes', 'chiefs', 'tom brady', 'standings']) console.log(`also ${q.padEnd(10)} -> ${JSON.stringify(alsoTry(q, ctx))}`);
// every chip must itself be answered
for (const q of ['mahomes', 'chiefs', 'josh allen']) for (const c of alsoTry(q, ctx)) if (!parseIntents(c, ctx).length) { bad++; console.error(`FAIL chip "${c}" has no answer`); }
if (bad) process.exit(1);
console.log(`search intent: ${cases.length} cases ok`);
