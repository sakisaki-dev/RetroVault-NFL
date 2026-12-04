// Run: npm run test:fakits. Free agents are drawn in their last club's kit (freeAgentClubs.ts); a signed player must never
// take a free agent's club because the two share a name at one position (the Bills' Connor McGovern drawn as a Jet,
// 2026-12-04). Reads the league as the site loads it (initial-data.csv + player-extras.json).
import { readFileSync } from 'node:fs';
import { parseCSV } from '../src/utils/csvParser';
import { signatureTeamOf, toIndexed } from '../src/utils/playerExtras';
import { freeAgentEntries } from '../src/utils/freeAgentClubs';
import { displayName } from '../src/utils/displayName';
import type { Player } from '../src/types/player';

const data = parseCSV(readFileSync('public/data/initial-data.csv', 'utf8')) as unknown as Record<string, Player[]>;
const extras = toIndexed(JSON.parse(readFileSync('public/data/player-extras.json', 'utf8')));
const players = Object.entries(data)
  .filter(([k, v]) => k !== 'metadata' && Array.isArray(v))
  .flatMap(([, v]) => v)
  .map((p) => ({ ...p, bannerTeam: signatureTeamOf(extras, p) ?? undefined }));
const fa = new Map(freeAgentEntries(players));
let bad = 0;
for (const p of players) {
  if (!p.team || p.team === 'FA' || p.status === 'Retired') continue;
  for (const k of [`${p.position}:${p.name}`, `${p.position}:${displayName(p.name)}`]) {
    const c = fa.get(k);
    if (c) {
      bad++;
      console.log(`FAIL ${k} plays for ${p.team} but would be drawn in the free agent's ${c} kit`);
    }
  }
}
const shared = players.filter((p) => p.name !== displayName(p.name) && (!p.team || p.team === 'FA') && p.status !== 'Retired').length;
console.log(`${bad ? 'FAIL' : 'ok  '} ${players.length} players, ${fa.size} free-agent kit keys, ${shared} tagged free agents, ${bad} signed players taking a free agent's kit`);
process.exit(bad ? 1 : 0);
