import { useCallback, useMemo } from 'react';
import type { Player } from '@/types/player';
import { findNFLTeam } from '@/utils/nflTeams';
import { useJerseyNumbers } from '@/utils/jerseys';
import { usePlayerExtras, withSignatureTeam } from '@/utils/playerExtras';
import { useGamePool } from '@/utils/useOfficialOvr';
import { IS_NFL } from '@/config/edition';
import { priceRating } from '@/utils/cardMarket';
import { playerKey, type GamePlayer } from '@/config/ovr';
import { faceStatsFor, type FaceStat } from './cardStats';
import { groupByTier, packOdds, tierFor, tierLabel, tierRank, type Tier, type TierPool } from '@/utils/collection';

export interface CardInfo {
  key: string;
  /**
   * The card's player, dressed in his signature team (where he was best known): `player.team` drives the card's
   * jersey, helmet, colours and logo. His current team is `currentTeam`; `franchise` (filters, set order) follows it.
   */
  player: GamePlayer;
  /** His current (or final) team, as in the league data */
  currentTeam: string;
  tier: Tier;
  ovr: number | null;
  number: number;
  retiredBy: string | null;
  /** Franchise label of his current team (NFL nickname, raw team string, or "Free agents"): filters and set order */
  franchise: string;
  /** Franchise label of the card's team (his signature team), shown on the card */
  cardTeam: string;
  setNo: number;
  hint: string;
  /** Six 0–99 face stats (FUT layout) */
  stats: FaceStat[];
}

const franchiseOf = (p: Player) => findNFLTeam(p.team)?.name ?? (p.team?.trim() || 'Free agents');

const STANDARD = packOdds('standard');
const fmtPct = (x: number) => `${x >= 0.1 ? Math.round(x * 100) : (x * 100).toFixed(1)}%`;
/** Locked-card hint: where it comes from and how rare its tier is. */
const hintFor = (tier: Tier) => `${tierLabel(tier)} · ${fmtPct(STANDARD.tiers[tier])} of Standard pulls`;

/**
 * Every collectible player: league players in the game pool (league minus game exclusions), in set order
 * (by franchise, then position and name). Real NFL legends are not collectible; they stay in the games only.
 */
const EMPTY: CardInfo[] = [];
let lastPool: { deps: unknown[]; cards: CardInfo[] } | null = null;
const byKeyCache = new WeakMap<CardInfo[], Map<string, CardInfo>>();
const faceCache = new WeakMap<object, ReturnType<typeof faceStatsFor>>();
const faceStatsOf = (league: Player[]) => {
  let f = faceCache.get(league);
  if (!f) faceCache.set(league, (f = faceStatsFor(league)));
  return f;
};

export const useCardPool = () => {
  const { league, careerOvrMap: ovrMap, seasonOvr, loaded } = useGamePool();
  const { numberFor, retiredInfo } = useJerseyNumbers();
  const extras = usePlayerExtras();

  const faceStats = useMemo(() => faceStatsOf(league), [league]);
  // Pack pulls hand back card players (already in their signature team): describe from the league row
  const leagueByKey = useMemo(() => new Map(league.map((p) => [playerKey(p), p])), [league]);
  const describe = useCallback(
    (pulled: Player, setNo = 0): CardInfo => {
      const p = leagueByKey.get(playerKey(pulled)) ?? pulled;
      const ovr = ovrMap.get(playerKey(p)) ?? null;
      // NFL: the tier follows the rating the price reads (0.8 CAR + 0.2 SZN for an active player)
      const szn = p.status === 'Active' ? seasonOvr?.ovr[playerKey(p)] : undefined;
      const tier = tierFor(p, IS_NFL && ovr != null ? priceRating(ovr, szn) : ovr);
      const dressed = withSignatureTeam(extras, p as GamePlayer);
      const info: CardInfo = {
        key: playerKey(p),
        player: dressed,
        currentTeam: p.team ?? '',
        tier,
        ovr,
        number: numberFor(p),
        retiredBy: retiredInfo(p)?.teamLabel ?? null,
        franchise: franchiseOf(p),
        cardTeam: franchiseOf(dressed),
        setNo,
        hint: hintFor(tier),
        // worked out the first time a card face reads it (the binder shows ~27 of ~7,500): the position baselines
        // behind the face stats were most of building the pool
        get stats(): FaceStat[] {
          const v = faceStats(p);
          Object.defineProperty(info, 'stats', { value: v, enumerable: true });
          return v;
        },
      };
      return info;
    },
    [leagueByKey, ovrMap, seasonOvr, numberFor, retiredInfo, faceStats, extras],
  );

  const cards = useMemo<CardInfo[]>(() => {
    // the same inputs as the last visit (the data is loaded once per session): reuse that pool, never rebuild ~7,500
    // card descriptions each time the Collection opens
    // nothing is built from a half-loaded league (the pool rebuilt two or three times as files landed)
    if (!loaded) return EMPTY;
    const deps = [league, ovrMap, seasonOvr, numberFor, retiredInfo, extras];
    if (lastPool && lastPool.deps.every((d, i) => d === deps[i])) return lastPool.cards;
    const built = buildCards();
    lastPool = { deps, cards: built };
    return built;
  }, [league, describe, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  function buildCards(): CardInfo[] {
    // One collator and one franchise label per player: String.localeCompare builds a collator on every call, and
    // ~7,400 players sorted that way took over a second on a phone
    const coll = new Intl.Collator();
    const fr = new Map<Player, string>();
    const byName = (a: Player, b: Player) => coll.compare(a.position, b.position) || coll.compare(a.name, b.name);
    const lg = league.filter((p) => !p.isRealLegend);
    lg.forEach((p) => fr.set(p, franchiseOf(p)));
    lg.sort((a, b) => coll.compare(fr.get(a)!, fr.get(b)!) || byName(a, b));
    return lg.map((p, i) => describe(p, i + 1));
  }

  const byKey = useMemo(() => {
    let m = byKeyCache.get(cards);
    if (!m) byKeyCache.set(cards, (m = new Map(cards.map((c) => [c.key, c]))));
    return m;
  }, [cards]);
  const tierPool = useMemo<TierPool>(() => {
    const g = groupByTier(cards, (c) => c.tier);
    return { common: g.common.map((c) => c.player), rare: g.rare.map((c) => c.player), epic: g.epic.map((c) => c.player), legendary: g.legendary.map((c) => c.player) };
  }, [cards]);

  return { cards, byKey, tierPool, describe, loaded };
};

export const byTierDesc = (a: CardInfo, b: CardInfo) => tierRank(b.tier) - tierRank(a.tier) || (b.ovr ?? 0) - (a.ovr ?? 0);
