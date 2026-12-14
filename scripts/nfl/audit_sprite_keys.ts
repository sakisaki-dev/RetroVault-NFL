/**
 * NFL edition: how many player figures the site draws as the runtime silhouette although the sprite index has the same
 * player under another position spelling / suffix / "(POS, Club)" tag.
 *
 *   esbuild scripts/nfl/audit_sprite_keys.ts --bundle --platform=node --alias:@=./src --outfile=/tmp/audit.cjs && node /tmp/audit.cjs [Rams]
 *
 * It walks the names and positions the pages build keys from (game rosters through the game page's own sitePos, the cap lists
 * the club season page uses, award lists, depth charts), looks each key up in public/private-sprites/nfl/index.json the way
 * the page did BEFORE (suffix rule only) and AFTER (spriteKey.ts: position group, suffix, tag), and counts the misses.
 * A miss is "false" when the index holds that player's name under some other key. Players the index lacks stay misses.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolveSuffixKey, stripKeySuffix } from '../../src/utils/nameSuffix';
import { resolveSpriteKey, siblingKeys } from '../../src/utils/spriteKey';
import { sitePos as gameSitePos } from '../../src/components/game/gameModel';
import { displayName } from '../../src/utils/displayName';

const root = 'public';
const index = (JSON.parse(readFileSync('public/private-sprites/nfl/index.json', 'utf8')) as { players: Record<string, unknown> }).players;
const json = (f: string) => JSON.parse(readFileSync(`${root}/data/nfl/${f}`, 'utf8'));
const club = process.argv[2]; // club name filter (Rams) or all
const ABBR: Record<string, string[]> = { Rams: ['LA', 'LAR', 'STL'] };
const wanted = (abbr: string) => !club || (ABBR[club] ?? [club]).includes(abbr);

// old season-page sitePos (components/season/NflSeasonExtras.tsx before the fix)
const OLD_SEASON: Record<string, string> = { DT: 'DL', DE: 'DL', NT: 'DL', EDGE: 'DL', OLB: 'LB', ILB: 'LB', MLB: 'LB', CB: 'DB', S: 'DB', FS: 'DB', SS: 'DB', FB: 'RB', T: 'OL', G: 'OL', C: 'OL' };
const oldSeason = (p: string) => OLD_SEASON[p] ?? p;

const nameIndex = new Map<string, string[]>();
for (const k of Object.keys(index)) {
  const n = stripKeySuffix(k.slice(k.indexOf(':') + 1)).replace(/\s*\([^)]*\)$/, '');
  nameIndex.set(n, [...(nameIndex.get(n) ?? []), k]);
}
const elsewhere = (key: string) => nameIndex.has(stripKeySuffix(displayName(key.slice(key.indexOf(':') + 1))));

type Row = { src: string; key: string; before: string; after: string };
const rows: Row[] = [];
const add = (src: string, beforeKey: string, afterKey = beforeKey) => rows.push({ src, key: afterKey, before: beforeKey, after: afterKey });

// 1. game rosters, through the game page's own mapping (gameModel.sitePos: P and unknown -> WR)
for (const f of readdirSync(`${root}/data/nfl/game`)) {
  const d = json(`game/${f}`);
  for (const g of (d.g ?? []) as { a: string; h: string; r?: [number, number, string][] }[]) {
    for (const [pi, side, pos] of g.r ?? []) {
      if (!pos || !wanted(side === 0 ? g.a : g.h)) continue;
      const k = `${gameSitePos(pos)}:${displayName(d.p[pi][0])}`;
      add('game rosters', k);
    }
  }
}
// 2. cap lists (club season page): [name, OTC position, ...] with the page's sitePos before / the raw position after
for (const f of readdirSync(`${root}/data/nfl/cap`)) {
  const d = json(`cap/${f}`);
  for (const [abbr, c] of Object.entries(d.clubs) as [string, { top: [string, string][] }][]) {
    if (!wanted(abbr)) continue;
    for (const [name, pos] of c.top) add('cap top contracts', `${oldSeason(pos)}:${name}`, `${pos}:${name}`);
  }
}
// 3. award lists: the page draws (position, name) from the award's own pos (nflverse DT / DE / ...)
for (const f of readdirSync(`${root}/data/nfl/seasons`)) {
  const d = json(`seasons/${f}`);
  for (const list of Object.values(d.awards ?? {}) as { n: string; pos: string; team: string }[][]) {
    for (const a of list) if (!club || a.team === club) add('award winners', `${oldSeason(a.pos)}:${a.n}`, `${a.pos}:${a.n}`);
  }
}
// 4. depth charts (already index groups)
const dc = json('depth_charts.json');
for (const [abbr, c] of Object.entries(dc.clubs) as [string, { o: Record<string, string[]>; d: Record<string, string[]> }][]) {
  if (!wanted(abbr) && !(club && abbr === 'LAR')) continue;
  for (const side of [c.o, c.d]) for (const ks of Object.values(side)) for (const k of ks) add('depth charts', k);
}

const hit = (k: string, sprite: boolean) => k in index;
const bySrc = new Map<string, { total: Set<string>; before: Set<string>; after: Set<string>; beforeFalse: Set<string>; afterFalse: Set<string> }>();
for (const r of rows) {
  const e = bySrc.get(r.src) ?? { total: new Set(), before: new Set(), after: new Set(), beforeFalse: new Set(), afterFalse: new Set() };
  bySrc.set(r.src, e);
  e.total.add(r.key);
  const b = resolveSuffixKey(index, r.before);
  let a = resolveSpriteKey(index, r.after);
  if (!hit(a, true)) {
    // the runtime's sibling-group rule (gameSprites.nflSpriteFor): one sibling group holds his name
    const f = siblingKeys(a).map((k) => resolveSpriteKey(index, k)).filter((k) => k in index);
    if (f.length === 1) a = f[0];
  }
  if (!hit(b, true)) { e.before.add(r.before); if (elsewhere(r.before)) e.beforeFalse.add(r.before); }
  if (!hit(a, true)) { e.after.add(r.after); if (elsewhere(r.after)) e.afterFalse.add(r.after); }
}
console.log(`audit: ${club ?? 'all clubs'}; index ${Object.keys(index).length} players`);
let T = [0, 0, 0, 0, 0];
for (const [src, e] of bySrc) {
  console.log(`${src.padEnd(20)} distinct keys ${String(e.total.size).padStart(6)}  silhouette before ${String(e.before.size).padStart(5)} (index has the name elsewhere: ${String(e.beforeFalse.size).padStart(4)})  after ${String(e.after.size).padStart(5)} (${String(e.afterFalse.size).padStart(4)})`);
  T = [T[0] + e.total.size, T[1] + e.before.size, T[2] + e.beforeFalse.size, T[3] + e.after.size, T[4] + e.afterFalse.size];
}
console.log(`TOTAL                distinct keys ${String(T[0]).padStart(6)}  silhouette before ${String(T[1]).padStart(5)} (index has the name elsewhere: ${String(T[2]).padStart(4)})  after ${String(T[3]).padStart(5)} (${String(T[4]).padStart(4)})`);
if (process.env.LIST) for (const [src, e] of bySrc) console.log(src, 'still false after:', [...e.afterFalse].slice(0, 30));
void existsSync;
