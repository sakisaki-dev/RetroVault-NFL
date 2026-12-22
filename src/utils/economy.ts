import { findNFLTeam } from '@/utils/nflTeams';
import { slotSeed, editionShuffle } from '@/utils/edition';
import { AUTOGRAPH_MEAN_MULT } from '@/config/autographs';
import { ALT_VALUE_BONUS, ERA_VALUE_BONUS, FINISH_MULTIPLIER, PARALLEL_MULTIPLIER, SERIAL_ONE_BONUS, VARIANT_MULTIPLIER } from '@/utils/cardMarket';
import {
  COIN_LOG_CAP,
  FINISHES,
  KIT_ODDS,
  LEGACY_KIT,
  PACKS,
  PRIZM_ODDS,
  PRIZM_PARALLELS,
  TIERS,
  VARIANTS,
  applyPull,
  commitCollection,
  expectedJoint,
  finishLabel,
  finishRank,
  pick,
  readCollection,
  rollKit,
  rollPrizm,
  summarise,
  tierLabel,
  tierRank,
  variantLabel,
  variantWeights,
  type AutographFreezer,
  type CoinEntry,
  type CollectionState,
  type CountedPack,
  type EarnablePack,
  type Finish,
  type KitSource,
  type OwnedAuto,
  type PackCard,
  type PrizmCopy,
  type PrizmParallel,
  type RolledCard,
  type Tier,
  type TierPool,
  type Variant,
  type VariantCard,
  aPack,
} from '@/utils/collection';
import { seasonLabel } from '@/config/edition';

/**
 * The Collection economy: coins become the trading currency (shards stay exactly as they were: claims and finish
 * upgrades). Pure rules plus the writes, every one through commitCollection (the collection's one save path, which
 * fires CHANGE_EVENT). Owner-approved, six parts:
 *
 * 1. SELL: one copy (a variant × finish × kit × Prizm parallel, or one autograph) sells to the market for SELL_RATE of
 *    its current market price (src/utils/cardMarket.ts cardPrice / autographPrice). "Sell duplicates" sells every
 *    copy beyond the best one per variant × finish.
 * 2. SHOP: packs for coins at SHOP_PRICES (Standard, Premium, Elite, Holo Showcase; Perfect Season and Legends
 *    Exchange stay earned). Calibrated with expectedPackPrice: a pack sells back for about a third of its price.
 * 3. SETS: each club's active roster, each of the coach's Super Bowl champions (the ring holders that season) and each
 *    Hall of Fame class, derived from the league data (collectionSets). Owning every member's card (any art, any
 *    finish) lets the set's one-time bonus be claimed (setReward: coins plus a pack, by size and value).
 * 4. TRADE-UP: TRADE_UP_COUNT copies of one tier in, one random card of the next tier out, rolled with TRADE_UP_PACK's
 *    finish, art, kit and parallel odds (Legendary is the top).
 * 5. BOUNTIES: 3 or 4 requests per edition, picked from the edition seed (never Math.random); turning a matching copy
 *    in pays its flat reward plus BOUNTY_PRICE_SHARE of the copy's price, once per bounty per edition.
 * 6. MILESTONES: portfolio value crossing MILESTONES unlocks rewards (binder covers, card backs, slab, pyro, trophy case) for good.
 */

// ---------- Constants ----------

/** A card sold to the market fetches this share of its current market price (rounded, at least 1 coin). */
export const SELL_RATE = 0.4;
export const sellPrice = (price: number) => Math.max(1, Math.round(price * SELL_RATE));

/** Packs for sale, in shelf order, and their prices in coins (calibrated with expectedPackPrice; see CLAUDE.md). */
export const SHOP_PACKS: CountedPack[] = ['standard', 'premium', 'elite', 'holo'];
export const SHOP_PRICES: Record<CountedPack, number> = { standard: 3500, premium: 7500, elite: 20000, holo: 35000 };

/** Trade-up: this many copies of one tier buy one card of the next tier, rolled at this pack's odds. */
export const TRADE_UP_COUNT = 8; // balance pass 2026-11-13: at 5 a trade-up then a sale paid 2 to 5 times selling the inputs
export const TRADE_UP_PACK: EarnablePack = 'premium';
export const nextTier = (t: Tier): Tier | null => TIERS[tierRank(t) + 1]?.key ?? null;

/** Bounties: a turned-in copy pays the bounty's flat reward plus this share of its market price (selling pays SELL_RATE). */
export const BOUNTY_PRICE_SHARE = 0.4; // balance pass: the same as selling, so the flat reward is the bounty's premium

/** Set bonuses: coins = this share of the members' base card values (at least SET_MIN_COINS), plus a pack by size. */
export const SET_COIN_SHARE = 0.15; // balance pass: at 0.5 the 99 sets paid 1.96M, about half a regular player's coins in a year
export const SET_MIN_COINS = 300;
/** Smallest champion team that counts as a set (fewer ring holders with cards: no set). */
export const SET_MIN_MEMBERS = 2;

// ---------- Coins ----------

const logged = (s: CollectionState, amount: number, text: string): Pick<CollectionState, 'coins' | 'coinLog'> => {
  const entry: CoinEntry = { at: Date.now(), amount: Math.round(amount), text };
  return { coins: Math.max(0, s.coins + Math.round(amount)), coinLog: [entry, ...(s.coinLog ?? [])].slice(0, COIN_LOG_CAP) };
};

// ---------- Copies: one owned card instance ----------

/** One copy to hand over: a card (variant × finish, the kit it wears and, for a Prizm, its parallel) or one autograph. */
export type CopyRef =
  | { kind: 'card'; key: string; variant: Exclude<Variant, 'auto'>; finish: Finish; kit: string; prizm?: PrizmCopy }
  | { kind: 'auto'; key: string; id: string };

/** "Prizm number Gold" / "Autograph". */
export const refLabel = (r: CopyRef, auto?: OwnedAuto) =>
  r.kind === 'auto' ? `Autograph ${finishLabel(auto?.finish ?? 'base')}` : `${variantLabel(r.variant)} ${finishLabel(r.finish)}`;

/**
 * The collection without one copy, or null when that copy isn't owned. A card copy takes one from its finish's count,
 * its kit (the stored id, else a legacy kit, which stands for the old fixed roll) and, for a Prizm parallel, that
 * colour and serial (a plain Prizm needs a plain copy). An emptied finish, variant or player is removed (a player with
 * nothing left leaves the binder, with his display choice). An autograph removes the item and one Autograph copy.
 */
export const removeCopy = (s: CollectionState, ref: CopyRef): CollectionState | null => {
  const card = s.cards[ref.key];
  if (!card) return null;
  const variant: Variant = ref.kind === 'auto' ? 'auto' : ref.variant;
  const v = card.variants[variant];
  if (!v) return null;
  let finish: Finish;
  let autos = s.autos;
  let entry: VariantCard;
  if (ref.kind === 'auto') {
    const a = s.autos.find((x) => x.id === ref.id && x.key === ref.key);
    if (!a) return null;
    autos = s.autos.filter((x) => x !== a);
    // The finish it was pulled at, else (older saves) any finish holding an Autograph copy
    finish = v.counts[a.finish] ? a.finish : (FINISHES.map((f) => f.key).find((f) => v.counts[f]) ?? a.finish);
    entry = { ...v, counts: { ...v.counts } };
  } else {
    finish = ref.finish;
    const have = v.counts[finish] ?? 0;
    if (!have) return null;
    const kits = { ...(v.kits?.[finish] ?? {}) };
    const kitId = kits[ref.kit] ? ref.kit : kits[LEGACY_KIT] ? LEGACY_KIT : Object.keys(kits).find((k) => kits[k] > 0);
    if (kitId) {
      kits[kitId] -= 1;
      if (kits[kitId] <= 0) delete kits[kitId];
    }
    let pars = [...(v.prizm?.[finish] ?? [])];
    if (ref.prizm) {
      const i = pars.findIndex((p) => p.c === ref.prizm!.c && p.n === ref.prizm!.n);
      const j = i >= 0 ? i : pars.findIndex((p) => p.c === ref.prizm!.c);
      if (j < 0) return null;
      pars.splice(j, 1);
    } else if (have - pars.length <= 0) {
      // No plain copy left to take: the copies are all parallels (shouldn't happen; keep the counts consistent)
      pars = pars.slice(0, have - 1);
    }
    entry = {
      ...v,
      counts: { ...v.counts },
      kits: { ...v.kits, [finish]: kits },
      ...(v.prizm || pars.length ? { prizm: { ...v.prizm, [finish]: pars } } : {}),
    };
  }
  const left = (entry.counts[finish] ?? 0) - 1;
  if (left > 0) entry.counts[finish] = left;
  else {
    delete entry.counts[finish];
    if (entry.kits) {
      const k = { ...entry.kits };
      delete k[finish];
      entry.kits = k;
    }
  }
  if (entry.prizm) {
    const p = { ...entry.prizm };
    if (!p[finish]?.length || left <= 0) delete p[finish];
    if (Object.keys(p).length) entry.prizm = p;
    else delete entry.prizm;
  }
  const remaining = FINISHES.map((f) => f.key).filter((f) => entry.counts[f]);
  const variants = { ...card.variants };
  if (!remaining.length) delete variants[variant];
  else variants[variant] = { ...entry, best: remaining.reduce((b, f) => (finishRank(f) > finishRank(b) ? f : b), remaining[0]) };
  const cards = { ...s.cards };
  let display = s.display;
  if (!Object.keys(variants).length) {
    delete cards[ref.key];
    if (display?.[ref.key]) {
      display = { ...display };
      delete display[ref.key];
    }
  } else cards[ref.key] = summarise(variants, card.marks);
  const next: CollectionState = { ...s, cards, autos };
  if (display && Object.keys(display).length) next.display = display;
  else delete next.display;
  return next;
};

/** A copy with what it is worth on the market now (cardPrice / autographPrice of the copy, in coins). */
export interface PricedRef {
  ref: CopyRef;
  price: number;
  /** For the coin log: "Ty Lock · Prizm number Gold" */
  label: string;
}

/**
 * Sells copies to the market: each for sellPrice(price). Every copy must still be owned (else nothing happens and
 * null comes back). Returns the coins received.
 */
export const sellCopies = (items: PricedRef[]): number | null => {
  if (!items.length) return null;
  let s: CollectionState | null = readCollection();
  let total = 0;
  for (const it of items) {
    s = removeCopy(s, it.ref);
    if (!s) return null;
    total += sellPrice(it.price);
  }
  const text = items.length === 1 ? `Sold ${items[0].label}` : `Sold ${items.length} cards`;
  commitCollection({ ...s, ...logged(s, total, text) });
  return total;
};

// ---------- Pack shop ----------

/** Buys one pack: coins down, the pack on the shelf (opened like any pack). False when the coins aren't there. */
export const buyPack = (type: CountedPack): boolean => {
  const s = readCollection();
  const price = SHOP_PRICES[type];
  if (s.coins < price) return false;
  const at = Date.now();
  commitCollection({
    ...s,
    ...logged(s, -price, `Bought ${aPack(type)}`),
    packs: { ...s.packs, [type]: s.packs[type] + 1 },
    earned: [{ type, reason: 'Pack shop', at }, ...s.earned].slice(0, 30),
  });
  return true;
};

/**
 * Expected market price of one pack's cards, from the mean base card value per tier (players are picked evenly
 * within a tier, so the mean is exact): per card, every tier × finish (expectedJoint) × art (variantWeights) × kit
 * (KIT_ODDS, a club with every kind) × Prizm parallel (PRIZM_ODDS, serial 1 included) × the market multipliers; an
 * Autograph at AUTOGRAPH_MEAN_MULT. Ignores the no-repeat rule within a pack. × SELL_RATE = what it sells back for.
 */
export const expectedPackPrice = (type: EarnablePack, meanValue: Record<Tier, number>): number => {
  const j = expectedJoint(type);
  const k = KIT_ODDS[type];
  const kitMult = 1 + k.alt * (ALT_VALUE_BONUS - 1) + k.era * (ERA_VALUE_BONUS - 1);
  const parMult =
    1 +
    PRIZM_PARALLELS.reduce(
      (a, p) => a + PRIZM_ODDS[type][p.key] * (PARALLEL_MULTIPLIER[p.key] * (p.run > 1 ? 1 + (SERIAL_ONE_BONUS - 1) / p.run : 1) - 1),
      0,
    );
  let perCard = 0;
  TIERS.forEach(({ key: t }) =>
    FINISHES.forEach(({ key: f }) => {
      if (!j[t][f]) return;
      const w = variantWeights(type, t, f);
      const tot = Object.values(w).reduce((a, b) => a + b, 0);
      const art = VARIANTS.reduce((a, { key: v }) => {
        const m = v === 'auto' ? AUTOGRAPH_MEAN_MULT : VARIANT_MULTIPLIER[v] * kitMult * (v === 'number' ? parMult : 1);
        return a + (w[v] / tot) * m;
      }, 0);
      perCard += j[t][f] * meanValue[t] * FINISH_MULTIPLIER[f] * art;
    }),
  );
  return perCard * PACKS[type].size;
};

// ---------- Sets ----------

export type SetKind = 'club' | 'champion' | 'hof';
export interface CollectionSet {
  id: string;
  kind: SetKind;
  title: string;
  /** One line under the title: "Active roster", "Super Bowl CL · Y91", "Hall of Fame" */
  sub: string;
  /** Club the set belongs to (club rosters and champions), for its colours and logo */
  team?: string;
  /** Card keys ("POS:Name") */
  members: string[];
}

/** What collectionSets needs about each card (CardInfo has all of it). */
export interface SetCard {
  key: string;
  /** Name as the stints are keyed (the site passes playerExtras normalizeName) */
  name: string;
  /** His current club, raw ("Eagles"), and whether he is active */
  currentTeam: string;
  active: boolean;
}

/**
 * Sets from the league data: every club's active roster (players with cards), every Super Bowl the coach won (the
 * club's ring holders that season, from the career stints in player-extras.json; at least SET_MIN_MEMBERS with cards),
 * and every Hall of Fame class (content.json hofClasses). Ids are stable across updates (club:<Club>, sb:<year>,
 * hof:<label>); membership follows the data.
 */
export const collectionSets = (input: {
  cards: SetCard[];
  superBowls: { year: number; roman: string; winner: string | null; yourResult: string }[];
  stints: Record<string, { stints: { team: string; rings?: number[] }[] }>;
  hofClasses: { label: string; keys: string[] }[];
}): CollectionSet[] => {
  const clubOf = (t: string | null | undefined) => findNFLTeam(t)?.name ?? null;
  const byName = new Map(input.cards.map((c) => [c.name, c]));
  const keys = new Set(input.cards.map((c) => c.key));
  const clubs = new Map<string, string[]>();
  input.cards.forEach((c) => {
    const club = c.active ? clubOf(c.currentTeam) : null;
    if (club) clubs.set(club, [...(clubs.get(club) ?? []), c.key]);
  });
  const clubSets: CollectionSet[] = [...clubs.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([club, members]) => ({ id: `club:${club}`, kind: 'club', title: findNFLTeam(club)?.fullName ?? club, sub: 'Active roster', team: club, members: [...members].sort() }));
  const champs: CollectionSet[] = input.superBowls
    .filter((sb) => sb.yourResult === 'won' && sb.winner)
    .map((sb) => {
      const club = clubOf(sb.winner);
      const members = Object.entries(input.stints)
        .filter(([, v]) => v.stints.some((st) => clubOf(st.team) === club && st.rings?.includes(sb.year)))
        .map(([name]) => byName.get(name)?.key)
        .filter((k): k is string => !!k);
      return { id: `sb:${sb.year}`, kind: 'champion' as const, title: `${seasonLabel(sb.year)} ${sb.winner}`, sub: `Super Bowl ${sb.roman} champions`, team: club ?? undefined, members: [...new Set(members)].sort() };
    })
    .filter((s) => s.members.length >= SET_MIN_MEMBERS)
    .reverse();
  const hof: CollectionSet[] = input.hofClasses
    .map((c) => ({
      id: `hof:${c.label}`,
      kind: 'hof' as const,
      title: /class/i.test(c.label) ? c.label : `Class of ${c.label}`,
      sub: 'Hall of Fame',
      members: c.keys.filter((k) => keys.has(k)),
    }))
    .filter((s) => s.members.length > 0)
    .reverse();
  return [...hof, ...champs, ...clubSets];
};

/** Members owned (any art, any finish). */
export const setProgress = (set: CollectionSet, cards: CollectionState['cards']) => {
  const have = set.members.filter((k) => !!cards[k]).length;
  return { have, total: set.members.length, done: have === set.members.length && set.members.length > 0 };
};

/** Pack a set bonus adds, by members (a Hall of Fame class one step better): ≤3 Standard, ≤6 Premium, ≤10 Elite, more Holo Showcase. */
const SET_PACK_STEPS: CountedPack[] = ['standard', 'premium', 'elite', 'holo'];
export const setReward = (set: CollectionSet, values: Record<string, number>): { coins: number; pack: CountedPack } => {
  const n = set.members.length;
  const step = (n <= 3 ? 0 : n <= 6 ? 1 : n <= 10 ? 2 : 3) + (set.kind === 'hof' ? 1 : 0);
  const sum = set.members.reduce((a, k) => a + (values[k] ?? 0), 0);
  return { coins: Math.max(SET_MIN_COINS, Math.round((sum * SET_COIN_SHARE) / 50) * 50), pack: SET_PACK_STEPS[Math.min(step, SET_PACK_STEPS.length - 1)] };
};

/** Claims a completed set's one-time bonus (the cards stay). False when it isn't complete or was claimed. */
export const claimSet = (set: CollectionSet, reward: { coins: number; pack: CountedPack }): boolean => {
  const s = readCollection();
  if (s.setsClaimed?.includes(set.id) || !setProgress(set, s.cards).done) return false;
  commitCollection({
    ...s,
    ...logged(s, reward.coins, `Set bonus: ${set.title}`),
    packs: { ...s.packs, [reward.pack]: s.packs[reward.pack] + 1 },
    setsClaimed: [...(s.setsClaimed ?? []), set.id],
    earned: [{ type: reward.pack, reason: `Set bonus: ${set.title}`, at: Date.now() }, ...s.earned].slice(0, 30),
  });
  return true;
};

// ---------- Trade-up ----------

/**
 * Trades TRADE_UP_COUNT copies of one tier for one random card of the next tier: the copies go, then a player of
 * the next tier is picked evenly and rolls his finish, art, kit and parallel at TRADE_UP_PACK odds, exactly like a
 * pack slot (an Autograph is signed through `freeze`; a duplicate is worth its shards). Null when a copy isn't owned
 * or isn't of `tier`, or the next tier is empty.
 */
export const tradeUp = (tier: Tier, refs: CopyRef[], pool: TierPool, freeze?: AutographFreezer, kits?: KitSource, rng: () => number = Math.random): PackCard | null => {
  const up = nextTier(tier);
  if (!up || refs.length !== TRADE_UP_COUNT || !pool[up].length) return null;
  const inTier = new Set(pool[tier].map((p) => `${p.position}:${p.name}`));
  if (!refs.every((r) => inTier.has(r.key))) return null;
  let s: CollectionState | null = readCollection();
  for (const r of refs) {
    s = removeCopy(s, r);
    if (!s) return null;
  }
  const type = TRADE_UP_PACK;
  const player = pool[up][Math.floor(rng() * pool[up].length)];
  const finish = pick(PACKS[type].finishes[up], rng) ?? 'base';
  const variant = pick(variantWeights(type, up, finish), rng) ?? 'jersey';
  const kit = kits ? rollKit(type, kits.of(player.team), variant, rng) : 'home';
  const prizm = rollPrizm(type, variant, rng);
  const rc: RolledCard = { player, tier: up, finish, variant, kit, ...(prizm ? { prizm } : {}), slot: 'chase' };
  const cards = { ...s.cards };
  const pc = applyPull(cards, rc, { type, now: Date.now(), index: 0, freeze, kits });
  commitCollection({
    ...s,
    cards,
    shards: s.shards + pc.shards,
    ...(pc.auto ? { autos: [...s.autos, pc.auto] } : {}),
  });
  return pc;
};

// ---------- Bounties ----------

/** What a bounty can test about one copy. */
export interface CopyFacts {
  key: string;
  position: string;
  tier: Tier;
  /** Club the card is listed under (CardInfo.franchise: his current club) */
  franchise: string;
  variant: Variant;
  finish: Finish;
  kitKind: 'home' | 'alt' | 'era';
  prizm?: PrizmCopy;
  /** Base value change since the previous market snapshot (null: no earlier price) */
  change: number | null;
}

export interface Bounty {
  id: string;
  title: string;
  /** Flat coins on top of BOUNTY_PRICE_SHARE of the copy's price */
  reward: number;
  test: (c: CopyFacts) => boolean;
}

/** mulberry32 over the edition seed: which bounties and their details, never Math.random. */
const seeded = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const choose = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];
const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'];
const POS_PLURAL: Record<string, string> = { QB: 'quarterback', RB: 'running back', WR: 'wide receiver', TE: 'tight end', OL: 'offensive lineman', LB: 'linebacker', DB: 'defensive back', DL: 'defensive lineman', K: 'kicker' };
const atLeast = (f: Finish, min: Finish) => finishRank(f) >= finishRank(min);
/** "A Rams card", "An Eagles card", "An Epic-or-better player" */
const article = (word: string) => `${/^[AEIOU]/i.test(word) ? 'An' : 'A'} ${word}`;

type Template = (r: () => number, ctx: { clubs: string[]; risers: number }) => Bounty | null;
/** Bounty templates; each edition shuffles them (edition seed) and takes 3 or 4 that apply. */
const TEMPLATES: Record<string, Template> = {
  club: (r, { clubs }) => {
    if (!clubs.length) return null;
    const club = choose(r, clubs);
    const min: Finish = r() < 0.7 ? 'silver' : 'gold';
    return { id: `club-${club}-${min}`, title: `${article(club)} card at ${finishLabel(min)} or better`, reward: min === 'gold' ? 900 : 300, test: (c) => c.franchise === club && atLeast(c.finish, min) };
  },
  riser: (_r, { risers }) =>
    risers ? { id: 'riser', title: 'Any player whose value rose 5% or more this update', reward: 250, test: (c) => c.change != null && c.change >= 0.05 } : null,
  parallel: (r) => {
    if (r() < 0.35) {
      const rare: PrizmParallel[] = ['blue', 'green', 'gold', 'black'];
      return { id: 'parallel-blue', title: 'A Blue /99 or rarer Prizm parallel', reward: 1200, test: (c) => !!c.prizm && rare.includes(c.prizm.c) };
    }
    return { id: 'parallel', title: 'A Prizm colour parallel (any colour)', reward: 500, test: (c) => !!c.prizm };
  },
  art: (r) => {
    const art = choose(r, ['topps', 'locker', 'jersey'] as const);
    const pos = choose(r, POSITIONS);
    return {
      id: `art-${art}-${pos}`,
      title: `${article(variantLabel(art))} card of ${article(POS_PLURAL[pos]).toLowerCase()}`,
      reward: art === 'locker' ? 600 : art === 'topps' ? 400 : 200,
      test: (c) => c.variant === art && c.position === pos,
    };
  },
  kit: () => ({ id: 'kit', title: 'Any card in an alternate or throwback kit', reward: 450, test: (c) => c.kitKind !== 'home' }),
  tier: (r) => {
    const tier = choose(r, ['rare', 'epic'] as const);
    const min: Finish = tier === 'rare' ? 'gold' : 'silver';
    return {
      id: `tier-${tier}-${min}`,
      title: `${article(tierLabel(tier))}-or-better player at ${finishLabel(min)} or better`,
      reward: tier === 'epic' ? 1500 : 1000,
      test: (c) => tierRank(c.tier) >= tierRank(tier) && atLeast(c.finish, min),
    };
  },
  position: (r) => {
    const pos = choose(r, POSITIONS);
    return { id: `pos-${pos}`, title: `An Epic or Legendary ${POS_PLURAL[pos]}`, reward: 700, test: (c) => c.position === pos && tierRank(c.tier) >= tierRank('epic') };
  },
};

/**
 * This edition's bounties: the templates shuffled by the edition seed, the first 3 or 4 (also from the seed) that
 * apply, each with its details drawn from its own seeded stream. Same seed, same bounties, on every device.
 */
export const editionBounties = (seed: number, ctx: { clubs: string[]; risers: number }): Bounty[] => {
  const want = 3 + (slotSeed(seed, 'bounty-count') % 2);
  const out: Bounty[] = [];
  for (const name of editionShuffle(Object.keys(TEMPLATES), seed, 'bounties')) {
    if (out.length >= want) break;
    const b = TEMPLATES[name](seeded(slotSeed(seed, `bounty:${name}`)), ctx);
    if (b) out.push(b);
  }
  return out;
};

/** Bounty ids already turned in this edition. */
export const bountiesDone = (s: CollectionState, seed: number) => (s.bounties?.seed === seed ? s.bounties.done : []);
export const bountyPayout = (b: Bounty, price: number) => b.reward + Math.round(price * BOUNTY_PRICE_SHARE);

/** Turns a copy in for a bounty (the copy goes): pays bountyPayout. Null when done already or the copy isn't owned. */
export const turnInBounty = (seed: number, bounty: Bounty, item: PricedRef): number | null => {
  const s0 = readCollection();
  const done = bountiesDone(s0, seed);
  if (done.includes(bounty.id)) return null;
  const s = removeCopy(s0, item.ref);
  if (!s) return null;
  const pay = bountyPayout(bounty, item.price);
  commitCollection({ ...s, ...logged(s, pay, `Bounty: ${bounty.title}`), bounties: { seed, done: [...done, bounty.id] } });
  return pay;
};

// ---------- Portfolio milestones and cosmetics ----------

/** Binder covers and card backs are "cosmetics" you switch on; the slab, pyro and trophy case are their own reward kinds. */
export type CosmeticKind = 'binder' | 'back' | 'wrapper' | 'tear' | 'sleeve' | 'icon' | 'reveal' | 'walkout';
/** 'tear' (pack tear effect), 'confetti' (pull confetti switch), 'sleeve' (binder card sleeves), 'launch' (line-up launch
 *  screen switch) and 'icon' (Home Screen icon colourway) are the 2026-12 phone rewards. A 'wrapper' skin is not its own
 *  milestone for field / led / wax / ice: it comes with the card back of the same key. Night aerial and Bulb marquee are
 *  wrapper-only milestones (kind 'wrapper'). */
export type RewardKind = 'binder' | 'back' | 'slab' | 'pyro' | 'case' | 'tear' | 'confetti' | 'sleeve' | 'launch' | 'icon' | 'wrapper' | 'reveal' | 'walkout';
export interface Milestone {
  /** Unlock id, stored in `unlocks`. The five original ids (m-250k, m-1m, m-3m, m-10m, m-30m) keep their threshold, so
   *  what was unlocked stays unlocked, now granting the replacement reward. */
  id: string;
  /** Portfolio value (coins) that unlocks it */
  at: number;
  kind: RewardKind;
  /** The cosmetic id for a binder / back (`ec-skin--<key>`, `pk-back--<key>`); the id itself otherwise */
  key: string;
  label: string;
  blurb: string;
}

/**
 * Calibrated against the expected portfolio value of packs opened (CLAUDE.md "Collection economy"). 50K to 25M, in
 * value order. Owner-approved concepts (2026-11-27 rewards mockup).
 */
export const MILESTONES: Milestone[] = [
  { id: 'm-250k', at: 50_000, kind: 'binder', key: 'turf', label: 'Turf', blurb: 'Mown stripes and chalk yard lines.' },
  { id: 'm-penny', at: 150_000, kind: 'sleeve', key: 'penny', label: 'Penny sleeve', blurb: 'Thin clear film with a glossy sheen.' },
  { id: 'm-night', at: 250_000, kind: 'binder', key: 'night', label: 'Night game', blurb: 'Floodlights over the stands and the field.' },
  { id: 'm-1m', at: 250_000, kind: 'back', key: 'field', label: 'Field holo', blurb: 'A top-down field with a holo sheen.' },
  { id: 'm-slab', at: 500_000, kind: 'slab', key: 'slab', label: 'Graded slab', blurb: 'One favourite card in a graded case.' },
  { id: 'm-chalk', at: 750_000, kind: 'tear', key: 'blade', label: 'Blade', blurb: 'Slash the pack open: a white-hot edge and steel sparks.' },
  { id: 'm-led', at: 1_000_000, kind: 'back', key: 'led', label: 'Jumbotron', blurb: 'An LED board spelling RV.' },
  { id: 'm-3m', at: 1_000_000, kind: 'binder', key: 'ball', label: 'Game ball', blurb: 'Pebbled leather, laces and stitching.' },
  { id: 'm-fire', at: 1_250_000, kind: 'tear', key: 'fire', label: 'Fire', blurb: 'A flame trail; the cut burns and smoulders.' },
  { id: 'm-confetti', at: 1_500_000, kind: 'confetti', key: 'confetti', label: 'Pull confetti', blurb: 'Confetti when a pack pulls a big card.' },
  // the first walkout, before the pack opening moved into the tunnel (owner: "i love the old walkout the one with the lights its so perfect add it as a milestone option for the walkout")
  { id: 'm-lights', at: 1_750_000, kind: 'walkout', key: 'lights', label: 'Light show', blurb: 'The original walkout: a dark tunnel, sweeping beams, fireworks.' },
  { id: 'm-pyro', at: 2_000_000, kind: 'pyro', key: 'pyro', label: 'Pyro walkout', blurb: 'Flame cannons for Legendary walkouts.' },
  { id: 'm-slash', at: 2_500_000, kind: 'reveal', key: 'slash', label: 'Slash reveal', blurb: 'Slash a walkout card open instead of holding it.' },
  { id: 'm-toploader', at: 3_000_000, kind: 'sleeve', key: 'toploader', label: 'Top-loader', blurb: 'Thick rigid clear case with a thumb notch.' },
  { id: 'm-wrap-night', at: 3_000_000, kind: 'wrapper', key: 'night', label: 'Night aerial', blurb: 'A stadium from above under the lights.' },
  { id: 'm-bolt', at: 3_500_000, kind: 'tear', key: 'bolt', label: 'Lightning', blurb: 'A forked bolt, a white flash, crackle.' },
  { id: 'm-10m', at: 4_000_000, kind: 'back', key: 'wax', label: 'Wax pack', blurb: 'A 70s cardboard back.' },
  { id: 'm-book', at: 4_000_000, kind: 'binder', key: 'playbook', label: 'Playbook', blurb: 'A play in chalk on a framed board.' },
  { id: 'm-scratch', at: 5_000_000, kind: 'reveal', key: 'scratch', label: 'Scratch reveal', blurb: 'Scratch a walkout card away with your blade.' },
  { id: 'm-launch', at: 6_000_000, kind: 'launch', key: 'launch', label: 'Launch line-up', blurb: 'The app opens on your top five cards.' },
  { id: 'm-wrap-marquee', at: 6_000_000, kind: 'wrapper', key: 'marquee', label: 'Bulb marquee', blurb: 'A theatre marquee ringed with chasing bulbs.' },
  { id: 'm-laser', at: 7_000_000, kind: 'tear', key: 'laser', label: 'Laser cut', blurb: 'A red beam and a molten edge that cools.' },
  { id: 'm-case', at: 8_000_000, kind: 'case', key: 'case', label: 'Trophy case', blurb: 'Your best cards and trophies, in glass.' },
  { id: 'm-piping', at: 8_000_000, kind: 'sleeve', key: 'piping', label: 'Club piping', blurb: 'Gold and club-colour edging on every card.' },
  { id: 'm-gold', at: 10_000_000, kind: 'tear', key: 'gold', label: 'Gold rush', blurb: 'A gold blade, coins and confetti on the cut.' },
  { id: 'm-30m', at: 12_000_000, kind: 'binder', key: 'locker', label: 'Locker room', blurb: 'Stalls hung with your top three jerseys.' },
  { id: 'm-ice', at: 12_000_000, kind: 'back', key: 'ice', label: 'Black ice', blurb: 'Dark glass with light in the cracks.' },
  { id: 'm-icon-gold', at: 16_000_000, kind: 'icon', key: 'gold', label: 'Gold icon', blurb: 'A gold Home Screen icon.' },
  { id: 'm-marble', at: 18_000_000, kind: 'binder', key: 'marble', label: 'Marble', blurb: 'Polished white stone, grey veins, a gold inlay.' },
  // the key stays 'ring' so a saved pick carries over (owner swapped the Championship ring for the Gold jacket)
  { id: 'm-ring', at: 25_000_000, kind: 'binder', key: 'ring', label: 'Gold jacket', blurb: 'The Hall of Fame blazer: gold wool, lapels, a crest.' },
  { id: 'm-icon-ice', at: 25_000_000, kind: 'icon', key: 'ice', label: 'Black ice icon', blurb: 'A black-ice Home Screen icon.' },
];

/** Records every milestone the portfolio value has reached (never removes one). Returns the ones new now. */
export const checkMilestones = (value: number): Milestone[] => {
  const s = readCollection();
  const have = new Set(s.unlocks ?? []);
  const fresh = MILESTONES.filter((m) => value >= m.at && !have.has(m.id));
  if (fresh.length) commitCollection({ ...s, unlocks: [...have, ...fresh.map((m) => m.id)] });
  return fresh;
};

type Cosmetics = NonNullable<CollectionState['cosmetics']>;
const writeCosmetics = (s: CollectionState, cosmetics: Cosmetics) => {
  const next: CollectionState = { ...s };
  const clean = Object.fromEntries(Object.entries(cosmetics).filter(([, v]) => v)) as Cosmetics;
  if (Object.keys(clean).length) next.cosmetics = clean;
  else delete next.cosmetics;
  commitCollection(next);
};

/** Demo only (`&unlockall` in the collection link): every reward counts as unlocked; in memory, never saved */
let unlockAllDemo = false;
export const setUnlockAllDemo = (v: boolean) => {
  unlockAllDemo = v;
};
export const unlockAllOn = () => unlockAllDemo;
export const rewardUnlocked = (s: CollectionState, kind: RewardKind | 'wrapper', key?: string): boolean =>
  unlockAllDemo ||
  (kind === 'wrapper' && rewardUnlocked(s, 'back', key)) || // each card back also unlocks its pack wrapper
  MILESTONES.some((m) => m.kind === kind && (key == null || m.key === key) && !!s.unlocks?.includes(m.id)); // Night aerial, Bulb marquee: wrapper milestones

/** Switches a binder cover or card back on (an unlocked one) or, with null, back to the classic look. */
export const setCosmetic = (kind: CosmeticKind, id: string | null): boolean => {
  const s = readCollection();
  if (id && !(kind === 'reveal' && id === 'off') && !rewardUnlocked(s, kind, id)) return false;
  writeCosmetics(s, { ...s.cosmetics, [kind]: id ?? undefined });
  return true;
};

// Typed getters for the phone rewards (pack work reads these; each returns undefined for the pack's own look)
export type WrapperSkin = 'playbook' | 'night' | 'fancam' | 'marquee' | 'wax' | 'ice';
/** Saved wrapper ids from before the Playbook / Fan cam skins: the old Field holo and Jumbotron wrappers are now these */
const LEGACY_WRAPPER: Record<string, WrapperSkin> = { field: 'playbook', led: 'fancam' };
export type SleeveKind = 'penny' | 'toploader' | 'piping';
export type IconColourway = 'gold' | 'ice';
/** Pack wrapper skin picked (a card back's own wrapper or a wrapper milestone): 'playbook' | 'night' | 'fancam' | 'marquee' | 'wax' | 'ice' */
export const activeWrapper = (s: CollectionState): WrapperSkin | undefined => {
  const k = activeCosmetic(s, 'wrapper');
  return k ? LEGACY_WRAPPER[k] ?? (k as WrapperSkin) : undefined;
};
export type TearEffect = 'blade' | 'fire' | 'bolt' | 'laser' | 'gold';
/** How the walkout's face-down card is revealed: hold (the default), slash it open, or scratch it away */
export type RevealStyle = 'off' | 'slash' | 'scratch';
/** Reveal (a setting while Walkouts is on): hold is the default (nothing stored); 'off' is free (the walkout plays and the card
 *  turns itself over, no blank card to work at); slash / scratch are milestone unlocks. */
export const activeReveal = (s: CollectionState): RevealStyle | undefined => (s.cosmetics?.reveal === 'off' ? 'off' : (activeCosmetic(s, 'reveal') as RevealStyle | undefined));
/** Walkouts on / off: a setting for everyone (not a reward), on by default. Off = walkout cards get no walkout at all
 *  (no hold / slash / scratch, no pyro, no extra wait): they flip in like every other card. */
let walkoutsDemo: boolean | undefined;
/** Demo only (`&walkouts=off` in the collection link): in memory, never saved */
export const setWalkoutsDemo = (v: boolean | undefined) => {
  walkoutsDemo = v;
};
export const walkoutsOn = (s: CollectionState): boolean => walkoutsDemo ?? s.cosmetics?.walkouts !== 'off';
export const setWalkouts = (on: boolean) => {
  const s = readCollection();
  writeCosmetics(s, { ...s.cosmetics, walkouts: on ? undefined : 'off' });
};
/** Walkout show picked: 'lights' (the original light-beam walkout) or undefined (the player runs out of the pack tunnel). */
export const activeWalkout = (s: CollectionState): 'lights' | undefined => (activeCosmetic(s, 'walkout') === 'lights' ? 'lights' : undefined);
/** Pack slasher picked: 'blade' | 'fire' | 'bolt' | 'laser' | 'gold' (see collection/slasher.ts). A saved 'chalk' reads as 'blade'. */
export const activeTear = (s: CollectionState): TearEffect | undefined => activeCosmetic(s, 'tear') as TearEffect | undefined;
/** Binder card sleeve picked: 'penny' | 'toploader' | 'piping' */
export const activeSleeve = (s: CollectionState): SleeveKind | undefined => activeCosmetic(s, 'sleeve') as SleeveKind | undefined;
/** Home Screen icon colourway picked: 'gold' | 'ice' (undefined = the standard night-game icon) */
export const activeIcon = (s: CollectionState): IconColourway | undefined => activeCosmetic(s, 'icon') as IconColourway | undefined;

/** The cover or back switched on for a kind, if it is still unlocked. */
export const activeCosmetic = (s: CollectionState, kind: CosmeticKind): string | undefined => {
  let id = s.cosmetics?.[kind];
  if (kind === 'tear' && (id === 'chalk' || id === 'neon' || id === 'turf')) id = 'blade'; // the earlier slasher ids
  return id && rewardUnlocked(s, kind, id) ? id : undefined;
};

/** The card shown in the graded slab (an owned card), once the slab is unlocked. */
export const slabKey = (s: CollectionState): string | undefined => {
  const k = s.cosmetics?.slab;
  return k && s.cards[k] && rewardUnlocked(s, 'slab') ? k : undefined;
};
export const setSlab = (key: string | null): boolean => {
  const s = readCollection();
  if (!rewardUnlocked(s, 'slab') || (key && !s.cards[key])) return false;
  writeCosmetics(s, { ...s.cosmetics, slab: key ?? undefined });
  return true;
};

/** Pyro is on once unlocked, unless switched off. */
export const pyroOn = (s: CollectionState): boolean => rewardUnlocked(s, 'pyro') && s.cosmetics?.pyro !== 'off';
export const setPyro = (on: boolean): boolean => {
  const s = readCollection();
  if (!rewardUnlocked(s, 'pyro')) return false;
  writeCosmetics(s, { ...s.cosmetics, pyro: on ? undefined : 'off' });
  return true;
};
/** Pull confetti is on once unlocked (m-confetti), unless switched off. */
export const confettiOn = (s: CollectionState): boolean => rewardUnlocked(s, 'confetti') && s.cosmetics?.confetti !== 'off';
export const setConfetti = (on: boolean): boolean => {
  const s = readCollection();
  if (!rewardUnlocked(s, 'confetti')) return false;
  writeCosmetics(s, { ...s.cosmetics, confetti: on ? undefined : 'off' });
  return true;
};
/** The launch line-up screen (m-launch) is off until picked. */
export const launchOn = (s: CollectionState): boolean => rewardUnlocked(s, 'launch') && s.cosmetics?.launch === 'on';
export const setLaunch = (on: boolean): boolean => {
  const s = readCollection();
  if (!rewardUnlocked(s, 'launch')) return false;
  writeCosmetics(s, { ...s.cosmetics, launch: on ? 'on' : undefined });
  return true;
};
export const caseUnlocked = (s: CollectionState): boolean => rewardUnlocked(s, 'case');