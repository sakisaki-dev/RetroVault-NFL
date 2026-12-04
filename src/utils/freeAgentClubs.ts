import { displayName } from './displayName';

interface FaSubject {
  position: string;
  name: string;
  team?: string;
  status?: string;
  bannerTeam?: string;
}

/**
 * NFL edition: the clubs free agents are drawn in (gameSprites.ts registerFreeAgents), as `POS:Name` -> club. A free agent
 * is keyed by his name as stored (the sprite index's key) and by the name as shown, each only when no other player can be
 * meant by it: two players of one position and name carry a "(POS, Club)" tag on one of them, and a game line or a search
 * row names them without it. The Bills' Connor McGovern (OL) was drawn in the Jets kit of the free agent "Connor McGovern
 * (OL, FA)"; the Dolphins' "Jordan Phillips (DL, Dolphins)" would have worn the free agent Jordan Phillips's Bills kit.
 * An ambiguous key is left out: the caller's own club (or the player's banner club) is drawn instead.
 */
export const freeAgentEntries = (players: FaSubject[]): Array<[string, string]> => {
  const keysOf = (p: FaSubject) => [...new Set([`${p.position}:${p.name}`, `${p.position}:${displayName(p.name)}`])];
  const uses = new Map<string, number>();
  players.forEach((p) => keysOf(p).forEach((k) => uses.set(k, (uses.get(k) ?? 0) + 1)));
  const out: Array<[string, string]> = [];
  players.forEach((p) => {
    if ((p.team && p.team !== 'FA') || p.status === 'Retired' || !p.bannerTeam) return;
    keysOf(p).forEach((k) => uses.get(k) === 1 && out.push([k, p.bannerTeam!]));
  });
  return out;
};
