import { resolveSuffixKey, stripKeySuffix } from '@/utils/nameSuffix';

/**
 * The sprite index (public/private-sprites/nfl/index.json) groups players like the league sheet does: QB RB WR TE OL DL LB
 * DB K. Game lines, awards and depth charts speak nflverse / ESPN positions (DT, DE, NT, EDGE, OLB, ILB, CB, S, OT ...), so
 * a key built from one of those ("DT:Aaron Donald") misses the index and the figure falls to the grey silhouette.
 * Every sprite lookup goes through `resolveSpriteKey`, which maps the position to the index's group first.
 */
const GROUP: Record<string, string> = {
  FB: 'RB', HB: 'RB',
  T: 'OL', G: 'OL', C: 'OL', OT: 'OL', OG: 'OL', LS: 'OL', LT: 'OL', LG: 'OL', RT: 'OL', RG: 'OL', OC: 'OL',
  DE: 'DL', DT: 'DL', NT: 'DL', EDGE: 'DL', ED: 'DL', IDL: 'DL', DI: 'DL', LDE: 'DL', RDE: 'DL', LDT: 'DL', RDT: 'DL',
  ILB: 'LB', OLB: 'LB', MLB: 'LB', LOLB: 'LB', ROLB: 'LB', LILB: 'LB', RILB: 'LB', SAM: 'LB', MIKE: 'LB', WILL: 'LB',
  CB: 'DB', LCB: 'DB', RCB: 'DB', S: 'DB', FS: 'DB', SS: 'DB', SAF: 'DB', NB: 'DB', DS: 'DB',
  PK: 'K',
};

/** "DT" -> "DL"; a position the index already uses (or one it has no group for, like P) comes back as it is. */
export const spritePosGroup = (pos: string): string => GROUP[pos.trim().toUpperCase()] ?? pos.trim().toUpperCase();

/** "(POS, Club)" tags keep two same-named players apart in the sheet; the index keys carry them too, so only the group is touched. */
export const groupKey = (key: string): string => {
  const i = key.indexOf(':');
  return i < 0 ? key : `${spritePosGroup(key.slice(0, i))}:${key.slice(i + 1)}`;
};

const tagged = new WeakMap<object, Map<string, string[]>>();
/** "RB:Matt Jones" -> the keys the sheet tags apart ("RB:Matt Jones (RB, Colts)", ...), built once per index object */
const taggedOf = (known: Record<string, unknown>): Map<string, string[]> => {
  let m = tagged.get(known);
  if (!m) {
    m = new Map();
    for (const k of Object.keys(known)) {
      if (!k.endsWith(')')) continue;
      const bare = k.replace(/\s*\([^)]*\)$/, '');
      if (bare !== k) m.set(bare, [...(m.get(bare) ?? []), k]);
    }
    tagged.set(known, m);
  }
  return m;
};

/**
 * The index key for a "POS:Name" the page built: exact, else with the position mapped to its group, and either way
 * through the suffix rule (a game line's "James Cook" is the sheet's "James Cook III") and the "(POS, Club)" tag the sheet
 * puts on two players who share a name ("Matt Jones" -> "Matt Jones (RB, Colts)": the only one, or the one whose kits
 * include a club `clubMatch` accepts). The (position-mapped) key itself when nothing matches.
 */
export const resolveSpriteKey = (known: Record<string, unknown>, key: string, clubMatch?: (club: string) => boolean): string => {
  if (key in known) return key;
  const g = groupKey(key);
  const r = resolveSuffixKey(known, g);
  if (r in known) return r;
  const raw = g !== key ? resolveSuffixKey(known, key) : r;
  if (raw in known) return raw;
  const tags = taggedOf(known);
  for (const k of [g, stripKeySuffix(g)]) {
    const c = tags.get(k);
    if (!c) continue;
    if (c.length === 1) return c[0];
    const own = clubMatch ? c.filter((x) => Object.keys((known[x] as { kits?: Record<string, unknown> })?.kits ?? {}).some(clubMatch)) : [];
    if (own.length === 1) return own[0];
  }
  return r;
};

/**
 * nflverse and the sheet disagree about edge rushers, hybrids and slot players (a game line's LB is the sheet's DL, a WR the
 * sheet's RB). These are the groups a player may sit in instead; a lookup uses one only when exactly one of them holds his name.
 */
const SIBLINGS: Record<string, string[]> = { DL: ['LB', 'DB'], LB: ['DL', 'DB'], DB: ['LB', 'DL'], WR: ['RB', 'TE'], RB: ['WR', 'TE'], TE: ['WR', 'RB'] };
export const siblingKeys = (key: string): string[] => {
  const i = key.indexOf(':');
  return i < 0 ? [] : (SIBLINGS[key.slice(0, i)] ?? []).map((g) => `${g}:${key.slice(i + 1)}`);
};
