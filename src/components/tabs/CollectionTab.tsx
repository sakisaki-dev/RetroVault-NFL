import { IS_NFL } from '@/config/edition';
import { Suspense, lazy, memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNewSlot, useSlot, type Slot } from '@/utils/slot';
import { toast } from 'sonner';
import { Coins, Hammer, Info, LayoutGrid, Settings2 } from 'lucide-react';
import type { Player } from '@/types/player';
import { cn } from '@/lib/utils';
import { reducedMotion, useStagger } from '@/utils/motion';
import PlayerDetailCard from '@/components/PlayerDetailCard';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StorageTag } from '@/components/homescreen/AddToHomeScreen';
import { setRevealDemo, setSlashDemo } from '@/components/collection/packRewards';
import BackupButton from '@/components/collection/BackupButton';
import CollectibleCard from '@/components/collection/CollectibleCard';
import CardDetail, { type CardDetailTarget } from '@/components/collection/CardDetail';
import CardBrowser from '@/components/collection/CardBrowser';
import { designRows, samplePack } from '@/components/collection/designSamples';
import PackOpening, { PackArt, usePackSkinClass } from '@/components/collection/PackOpening';
import { useNearViewport } from '@/components/SpritePlaceholder';
import MarketView from '@/components/collection/market/MarketView';
import { byTierDesc, useCardPool, type CardInfo } from '@/components/collection/useCardPool';
import { FACE_LEGEND } from '@/components/collection/cardStats';
import Binder from '@/components/collection/binder/Binder';
import { BINDER_DEFAULTS, matchesQuery, readMinePref, type BinderFilterState } from '@/components/collection/binder/filters';
import { KIT_SOURCE, displayWithKit } from '@/components/collection/kits';
import ShardWorkshop from '@/components/collection/ShardWorkshop';
import DailyDraw from '@/components/collection/DailyDraw';
import { prewarmPackTunnels } from '@/components/collection/tunnel/PackTunnel';
import { useCurrentClub } from '@/utils/club';
import { idleSlot, whenQuiet } from '@/utils/quiet';
import Exchange from '@/components/collection/economy/Exchange';
import OpenAll from '@/components/collection/OpenAll';
import SellDuplicates from '@/components/collection/economy/SellDuplicates';
import { activeCosmetic, activeSleeve, setUnlockAllDemo, setWalkoutsDemo, slabKey } from '@/utils/economy';
import LaunchLineup from '@/components/collection/economy/LaunchLineup';
import TrophyCase from '@/components/collection/economy/TrophyCase';
import { completedClubs, jerseyOf, useSets, useTopCards } from '@/components/collection/economy/useRewards';
import { autographOddsLine } from '@/components/collection/autograph/AutographDetails';
import { PARALLELS } from '@/config/autographs';
import { useAutographFreezer } from '@/components/collection/autograph/freeze';
import { ALT_VALUE_BONUS, ERA_VALUE_BONUS, PARALLEL_MULTIPLIER, SERIAL_ONE_BONUS, VARIANT_MULTIPLIER } from '@/utils/cardMarket';
import { matchPlayerByName, useLeagueContent } from '@/utils/leagueContent';
import { editionAccent } from '@/utils/edition';
import { isHallOfFamer } from '@/config/stats';
import { peekProps } from '@/components/peek/peekProps';
import {
  CLAIM_COST,
  CRAFT_COST,
  CRAFT_TIER_MULTIPLIER,
  CRAFT_VARIANT_MULTIPLIER,
  isCraftable,
  DUPLICATE_SHARDS,
  DUPLICATE_TIER_MULTIPLIER,
  PACK_SHARDS,
  EARNING_RULES,
  FINISHES,
  KIT_ODDS,
  PRIZM_ODDS,
  PRIZM_PARALLELS,
  prizmAnyChance,
  giftSummary,
  PACKS,
  PACK_ORDER,
  SHELF_ORDER,
  TIERS,
  VARIANTS,
  cardKey,
  expectedShardsPerPack,
  finishRank,
  openPack,
  packCount,
  packOdds,
  redeemGift,
  tierRank,
  useCollection,
  variantsOwned,
  type EarnablePack,
  type PackType,
  aPack,
  grantDemoPacks,
  resetCollection,
} from '@/utils/collection';
import PixelLoader from '@/components/ui/PixelLoader';
import { displayName, surnameOf } from '@/utils/displayName';
import CountUp from '@/components/brand/CountUp';

// The Card designs gallery and the Art lab are their own chunks, loaded the first time they open
/** The market view draws the whole price history (market.json, ~3 MB): it mounts, and asks for the file, only once it is near the screen. */
const MarketGate = ({ children }: { children: ReactNode }) => {
  const [ref, near] = useNearViewport();
  // off screen it is just an empty box of the loader's height (no loader running for a section nobody is looking at)
  return <div ref={ref}>{near ? children : <div style={{ minHeight: 360 }} aria-hidden="true" />}</div>;
};

const CardDesigns = lazy(() => import('@/components/collection/CardDesigns'));
const ArtLab = lazy(() => import('@/components/collection/art/ArtLab'));
const DialogFallback = () => <PixelLoader variant="overlay" label="Loading" />;


const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const PACK_SHORT: Record<EarnablePack, string> = { standard: 'Std', premium: 'Prem', elite: 'Elite', perfect: 'Dynasty', holo: 'Holo' };
const fmtOdds = (x: number) => {
  const v = x * 100;
  if (v === 0) return '–';
  if (v >= 10) return `${Math.round(v)}%`;
  if (v >= 1) return `${v.toFixed(1)}%`;
  return `${v.toFixed(2)}%`;
};
const oneIn = (p: number) => (p > 0 ? Math.round(1 / p).toLocaleString('en-US') : '–');
const ODDS = Object.fromEntries(PACK_ORDER.map((t) => [t, packOdds(t)])) as Record<EarnablePack, ReturnType<typeof packOdds>>;

const DESIGNS_HASH = /[?&]view=designs\b/;
const MARKET_HASH = /[?&]view=market\b/;
const ART_HASH = /[?&]view=art\b/;
const GIFT_HASH = /[?&]gift=([\w-]+)/;
const SLASH_HASH = /[?&]slash=([\w-]+)/;
const WALKOUTS_HASH = /[?&]walkout=([\w-]+)/;
const REVEAL_HASH = /[?&]reveal=([\w-]+)/;
/** "Demo: add packs" is for the owner's previews, not visitors (README 1.4): the dev server, or open the site once with ?demo (remembered on the device). */
const demoTools = (): boolean => {
  if (import.meta.env.DEV) return true;
  try {
    if (new URLSearchParams(window.location.search).has('demo')) localStorage.setItem('retroVault:demoTools', '1');
    return localStorage.getItem('retroVault:demoTools') === '1';
  } catch {
    return false;
  }
};

// (the demo-only switches stay in the link, so a reload keeps them: unlockall, slash, reveal, walkout)
const cleanHash = () => {
  const keep = window.location.hash.replace(/^#collection\??/, '').split('&').filter((q) => /^(unlockall|slash=|reveal=|walkout=)/.test(q));
  window.history.replaceState(window.history.state, '', keep.length ? `#collection?${keep.join('&')}` : '#collection');
};

/** Odds, earning and crafting rules, behind the ⓘ. */
const RulesPopover = () => (
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        className="grid h-8 w-8 place-items-center rounded-full border border-line text-muted-foreground hover:border-gold/60 hover:text-gold"
        aria-label="Pack odds and rules"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" className="max-h-[calc(var(--dvh)*0.7)] w-[min(92vw,460px)] overflow-y-auto border-line bg-night p-3 text-xs">
      <table className="w-full table-fixed font-mono tabular-nums">
        <caption className="mb-1 text-left font-sans text-[11px] font-semibold">Chance per card</caption>
        <thead>
          <tr className="text-right text-muted-foreground">
            <th scope="col" className="w-[26%] text-left font-sans font-normal" />
            {PACK_ORDER.map((t) => (
              <th key={t} scope="col" className="font-sans font-semibold">
                {PACK_SHORT[t]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TIERS.map((t) => (
            <tr key={t.key} className="border-t border-line/40 text-right">
              <th scope="row" className="py-0.5 text-left font-sans font-semibold">
                {t.label}
              </th>
              {PACK_ORDER.map((p) => (
                <td key={p}>{fmtOdds(ODDS[p].tiers[t.key])}</td>
              ))}
            </tr>
          ))}
          {FINISHES.map((f) => (
            <tr key={f.key} className="border-t border-line/40 text-right">
              <th scope="row" className="py-0.5 text-left font-sans font-semibold">
                {f.label}
              </th>
              {PACK_ORDER.map((p) => (
                <td key={p}>{fmtOdds(ODDS[p].finishes[f.key])}</td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-line text-left">
            <th scope="rowgroup" colSpan={PACK_ORDER.length + 1} className="pt-2 font-sans text-[11px] font-semibold">
              Art variant
            </th>
          </tr>
          {VARIANTS.map((v) => (
            <tr key={v.key} className="border-t border-line/40 text-right">
              <th scope="row" className="py-0.5 text-left font-sans font-semibold">
                {v.short}
              </th>
              {PACK_ORDER.map((p) => (
                <td key={p}>{fmtOdds(ODDS[p].variants[v.key])}</td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-line text-left">
            <th scope="rowgroup" colSpan={PACK_ORDER.length + 1} className="pt-2 font-sans text-[11px] font-semibold">
              Kit
            </th>
          </tr>
          {(
            [
              ['alt', 'Alt kit'],
              ['era', 'Throwback'],
            ] as const
          ).map(([k, label]) => (
            <tr key={k} className="border-t border-line/40 text-right">
              <th scope="row" className="py-0.5 text-left font-sans font-semibold">
                {label}
              </th>
              {PACK_ORDER.map((p) => (
                <td key={p}>{fmtOdds(ODDS[p].kits[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-3 space-y-1 text-muted-foreground">
        {PACK_ORDER.map((t) => (
          <li key={t}>
            <span className="font-semibold text-foreground">{PACKS[t].label}:</span> {PACKS[t].guarantee}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-muted-foreground">
        Every card rolls tier, then player, then finish, then art variant ({VARIANTS.map((v) => v.label).join(', ')}; the Autograph is rarest). From
        Standard packs a Holo is about 1 card in {oneIn(ODDS.standard.finishes.holo)}, a Gold 1 in {oneIn(ODDS.standard.finishes.gold)} and a
        Legendary player 1 in {oneIn(ODDS.standard.tiers.legendary)}. The rarities stack: the rarer arts get rarer still on better players and
        finishes. An Autograph Holo is about 1 card in {oneIn(ODDS.holo.rarestHolo)} from Holo Showcase packs, and an Autograph Holo Legendary
        about 1 in {oneIn(Math.max(...PACK_ORDER.map((t) => ODDS[t].rarestLegendaryHolo)))} even from the best pack. A player can own every
        variant and they stack in the binder. Market value × variant:{' '}
        {VARIANTS.filter((v) => v.key !== 'auto').map((v) => `${v.short} ×${VARIANT_MULTIPLIER[v.key]}`).join(', ')}; an Autograph by its own roll.
      </p>
      <p className="mt-3 font-semibold">Kits</p>
      <p className="mt-0.5 text-muted-foreground">
        Every card but the Autograph also rolls its kit: the home uniform, one of his club&apos;s modern alternates ({PACK_ORDER.map((t) => `${PACK_SHORT[t]} ${fmtOdds(KIT_ODDS[t].alt)}`).join(', ')}
        ) or its famous era kit, a throwback ({PACK_ORDER.map((t) => `${PACK_SHORT[t]} ${fmtOdds(KIT_ODDS[t].era)}`).join(', ')}; Legends Exchange{' '}
        {fmtOdds(KIT_ODDS.exchange.alt)} and {fmtOdds(KIT_ODDS.exchange.era)}). A club without an era kit or alternates wears home instead. The table counts
        clubs with both. A throwback on a Holo or a Legendary is about 1 card in {oneIn(ODDS.holo.kits.eraHoloOrLegendary)} from Holo Showcase packs. A kit you don&apos;t own yet in that art and finish is a New kit, not a duplicate; the same kit again is a duplicate. Market value
        × kit: alternate ×{ALT_VALUE_BONUS}, throwback ×{ERA_VALUE_BONUS}. Open a card to pick which kit it shows.
      </p>
      <p className="mt-3 font-semibold">Prizm parallels</p>
      <p className="mt-0.5 text-muted-foreground">
        Every Prizm card also rolls a colour parallel, numbered out of its run: about 1 Prizm in {oneIn(prizmAnyChance('standard'))} from Standard packs, 1 in{' '}
        {oneIn(prizmAnyChance('holo'))} from Holo Showcase. Per Prizm card, Standard to Holo Showcase:{' '}
        {PRIZM_PARALLELS.map((p) => `${p.label} ${p.run === 1 ? '1/1' : `/${p.run}`} ${fmtOdds(PRIZM_ODDS.standard[p.key])} to ${fmtOdds(PRIZM_ODDS.holo[p.key])}`).join(', ')}. A colour you
        don&apos;t own yet in that finish is a New parallel, not a duplicate. Market value × parallel:{' '}
        {PRIZM_PARALLELS.map((p) => `${p.label} ×${PARALLEL_MULTIPLIER[p.key]}`).join(', ')}; serial 1 of a numbered run ×{SERIAL_ONE_BONUS} more.
      </p>
      <p className="mt-3 font-semibold">Autographs</p>
      <p className="mt-0.5 text-muted-foreground">
        The Autograph art is a signed card: {autographOddsLine()} cards. Each one also rolls its parallel ({PARALLELS.map((p) => `${p.label.replace(/ auto( 1\/1)?$/, '')} ${p.serial === 1 ? '1/1' : `/${p.serial}`} ${p.w}%`).join(', ')};
        the Cut only for Hall of Famers), pen and ink, inscription, serial and a rare throwback design, which set its value: the card&apos;s price × its
        finish × 2.7 (a black ballpoint sticker) up to × 91 (a Hall of Famer&apos;s inscribed throwback 1/1 cut). Each autograph is its own numbered
        card, under the A on the player's card in the binder; they are pulled only, never claimed or upgraded with shards.
      </p>
      <p className="mt-3 font-semibold">Earn packs</p>
      <ul className="mt-1 space-y-0.5 text-muted-foreground">
        {EARNING_RULES.map((r) => (
          <li key={r.game}>
            <span className="text-foreground">{r.game}</span> · {r.rules}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-muted-foreground">
        Shards: every pack opened gives {PACK_ORDER.map((t) => `${PACK_SHORT[t]} ${PACK_SHARDS[t]}`).join(', ')}; duplicates (same player, variant,
        finish and kit) give {FINISHES.map((f) => `${f.label} ${DUPLICATE_SHARDS[f.key]}`).join(', ')}, × {TIERS.slice(1).map((t) => `${t.label} ${DUPLICATE_TIER_MULTIPLIER[t.key]}`).join(', ')}.
        Claim a chosen player&apos;s Base card for {TIERS.map((t) => `${t.label} ${CLAIM_COST[t.key].toLocaleString()}`).join(', ')} shards (a Legend claim
        for a Legendary). Upgrading one finish costs {CRAFT_COST.silver}/{CRAFT_COST.gold}/{CRAFT_COST.holo.toLocaleString()} (Silver/Gold/Holo), ×{' '}
        {TIERS.slice(1).map((t) => `${t.label} ${CRAFT_TIER_MULTIPLIER[t.key]}`).join(', ')} and × art ({VARIANTS.filter((v) => isCraftable(v.key) && CRAFT_VARIANT_MULTIPLIER[v.key] !== 1).map((v) => `${v.short} ${CRAFT_VARIANT_MULTIPLIER[v.key]}`).join(', ')}). Open any card to claim or upgrade it (any art but the Autograph).
      </p>
      <p className="mt-3 font-semibold">Card stats</p>
      <p className="mt-0.5 text-muted-foreground">
        {FACE_LEGEND.map((s) => `${s.code} ${displayName(s.name)}`).join(' · ')}. Each is 0–99 from his percentile at the position.
      </p>
    </PopoverContent>
  </Popover>
);

/*
 * The open card and the open player card live in slots (utils/slot.ts), so opening or closing them re-renders only
 * CollectionOverlays (the dialogs), never the binder behind them (about 75 ms of a slow phone's tap went to that).
 */
interface OverlaysProps {
  detailSlot: Slot<CardDetailTarget | null>;
  playerSlot: Slot<Player | null>;
  owned: ReturnType<typeof useCollection>['cards'];
  state: ReturnType<typeof useCollection>['state'];
  shardsPerPack: number;
  total: number;
  browsing: boolean;
  onBrowseClose: () => void;
  browseList: CardInfo[];
}

/** The card detail, the swipe browser and the player card: everything that opens over the Collection. */
const PlayerDetailCardM = memo(PlayerDetailCard);
const TrophyCaseM = memo(TrophyCase);
const ShardWorkshopM = memo(ShardWorkshop);
const ExchangeM = memo(Exchange);
const OpenAllM = memo(OpenAll);

const CollectionOverlays = ({ detailSlot, playerSlot, owned, state, shardsPerPack, total, browsing, onBrowseClose, browseList }: OverlaysProps) => {
  const detail = useSlot(detailSlot);
  const player = useSlot(playerSlot);
  const closePlayer = useCallback(() => playerSlot.set(null), [playerSlot]);
  // the player card mounts the first time one is opened (it rates every career on mount), then stays for its exit
  // (a ref, not state set during render: a render-phase update here makes React skip refreshing useSlot's snapshot, so
  // the slot's next change, closing the card, never re-rendered it)
  const usedRef = useRef(false);
  if (player) usedRef.current = true;
  const playerUsed = usedRef.current;
  // browseFocus follows CardDetail when it steps to another card on top of the browser; a fresh browse starts unfocused
  const [browseFocus, setBrowseFocus] = useState<string | null>(null);
  const [wasBrowsing, setWasBrowsing] = useState(browsing);
  if (browsing !== wasBrowsing) {
    setWasBrowsing(browsing);
    if (browsing && browseFocus !== null) setBrowseFocus(null);
  }
  return (
    <>
      <CardDetail
        target={detail}
        entry={detail && !detail.preview ? owned[detail.info.key] : undefined}
        shards={state.shards}
        shardsPerPack={shardsPerPack}
        display={detail ? state.display?.[detail.info.key] : undefined}
        total={total}
        onClose={() => detailSlot.set(null)}
        onNavigate={(info) => {
          detailSlot.set((d) => (d ? { info, list: d.list } : d));
          if (browsing) setBrowseFocus(info.key);
        }}
        onPlayer={(info) => {
          detailSlot.set(null);
          // QA pass 4, COLLECTION-5: opened in the same commit, the player card took its history entry before the detail
          // had let go of its own, which was then left behind (one dead Back press after Close). A task later the detail's
          // release is registered and the player card takes its entry over.
          window.setTimeout(() => playerSlot.set(info.player), 0);
        }}
      />
      <CardBrowser
        open={browsing}
        list={browseList}
        owned={owned}
        display={state.display}
        total={total}
        covered={!!detail || !!player}
        focusKey={browseFocus}
        onClose={onBrowseClose}
        onDetails={(info, variant, finish, from) => detailSlot.set({ info, list: browseList, variant, finish, from })}
      />
      {playerUsed && <PlayerDetailCardM player={player} onClose={closePlayer} />}
    </>
  );
};

/*
 * Perf (owner: "collections gets slow the more cards u have"): the binder's search and filters live in this component,
 * so a keystroke re-rendered every section. The heavy ones (the *M memos above CollectionOverlays) get stable callbacks, so typing in
 * the binder re-renders the binder only.
 */

const CollectionTab = () => {
  // demo only: `&unlockall` counts every reward as unlocked (memory only); set before the first render so the switches are live
  if (/[?&]unlockall\b/.test(window.location.hash)) setUnlockAllDemo(true);
  const { cards, byKey, tierPool, loaded, describe: describePlayer } = useCardPool();
  const { state, cards: owned, fresh } = useCollection();
  const skinCls = usePackSkinClass();
  const { content } = useLeagueContent();
  // Autographs freeze the pulled player's career details as of the pull
  const { freeze } = useAutographFreezer(byKey);

  // The binder's view, search, filters and sort (collection/binder/Binder.tsx); "My cards" is remembered per device
  const [bf, setBf] = useState<BinderFilterState>(() => ({ ...BINDER_DEFAULTS, mine: readMinePref() }));
  const { tier, finish, pos, team, sort } = bf;
  const missing = !bf.mine;
  const detailSlot = useNewSlot<CardDetailTarget | null>(null);
  const playerSlot = useNewSlot<Player | null>(null);
  const setDetail = detailSlot.set;
  const [opening, setOpening] = useState<PackType | null>(null);
  const [manage, setManage] = useState(false);
  const [designs, setDesigns] = useState(false);
  const [preview, setPreview] = useState(false);
  const [artLab, setArtLab] = useState(false);
  // Swipe browser over the binder's filter (its focus lives in CollectionOverlays)
  const [browsing, setBrowsing] = useState(false);
  const [sellingDupes, setSellingDupes] = useState(false);
  // Once opened, the lazy dialogs stay mounted so they close with their animation and reopen instantly
  const [designsSeen, setDesignsSeen] = useState(false);
  const [artLabSeen, setArtLabSeen] = useState(false);
  useEffect(() => void (designs && setDesignsSeen(true)), [designs]);
  useEffect(() => void (artLab && setArtLabSeen(true)), [artLab]);

  const marketPending = useRef(false);
  const scrollToMarket = () => {
    const el = document.getElementById('col-market');
    if (!el) return; // not rendered yet; the effect below retries once the pool has loaded
    marketPending.current = false;
    window.setTimeout(() => el.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }), 50);
  };
  useEffect(() => {
    if (loaded && cards.length > 0 && marketPending.current) scrollToMarket();
    // scrollToMarket only reads refs and the DOM
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, cards.length]);

  // #collection?gift=<id> redeems a one-time gift; #collection?view=designs opens the Card designs gallery, ?view=art the Art lab
  useEffect(() => {
    const check = () => {
      const hash = window.location.hash;
      if (!hash.startsWith('#collection')) return;
      // demo only: try a slasher / reveal style without unlocking it (kept in memory, never saved)
      const slashV = hash.match(SLASH_HASH)?.[1];
      const revealV = hash.match(REVEAL_HASH)?.[1];
      if (slashV) setSlashDemo(slashV);
      if (revealV) setRevealDemo(revealV);
      const wk = hash.match(WALKOUTS_HASH)?.[1];
      if (wk) setWalkoutsDemo(wk === 'off' ? false : undefined);
      if (/[?&]unlockall\b/.test(hash)) setUnlockAllDemo(true);
      const gift = hash.match(GIFT_HASH)?.[1];
      if (gift) {
        const r = redeemGift(gift);
        if (r === 'granted') toast.success(`New packs added: ${giftSummary(gift)}`, { description: 'Tap a pack below to open it.' });
        else if (r === 'already') toast('That gift was already redeemed on this browser.');
        cleanHash();
      }
      // QA pass 4, COLLECTION-3: the link is spent once the sheet opens. Left in the hash, closing the sheet (Esc / X pop
      // its history entry back onto the same ?view=) fired hashchange and opened it again.
      if (DESIGNS_HASH.test(hash)) {
        setDesigns(true);
        cleanHash();
      }
      if (MARKET_HASH.test(hash)) {
        // QA pass 4, COLLECTION-4: the market only renders once the card pool has loaded, so a cold link finds nothing
        // now; the effect below scrolls when it appears
        marketPending.current = true;
        scrollToMarket();
      }
      if (ART_HASH.test(hash)) {
        setArtLab(true);
        cleanHash();
      }
    };
    check();
    window.addEventListener('hashchange', check);
    return () => window.removeEventListener('hashchange', check);
  }, []);

  const closeDesigns = () => {
    setDesigns(false);
    if (DESIGNS_HASH.test(window.location.hash)) cleanHash();
  };
  const closeArtLab = () => {
    setArtLab(false);
    if (ART_HASH.test(window.location.hash)) cleanHash();
  };

  const ownedCount = useMemo(() => cards.filter((c) => !!owned[c.key]).length, [cards, owned]);
  // "Sell duplicates" only shows once some variant x finish is held twice (a spare copy the sale could take)
  const hasSpares = useMemo(
    () => Object.values(owned).some((c) => Object.values(c.variants).some((v) => v && Object.values(v.counts).some((n) => (n ?? 0) > 1))),
    [owned],
  );
  const variantCount = useMemo(() => variantsOwned(owned, cards.map((c) => c.key)), [cards, owned]);
  const tierStats = useMemo(
    () =>
      TIERS.map((t) => {
        const list = cards.filter((c) => c.tier === t.key);
        return { ...t, total: list.length, have: list.filter((c) => !!owned[c.key]).length };
      }),
    [cards, owned],
  );

  const showcase = useMemo(
    () =>
      cards
        .filter((c) => owned[c.key])
        .sort(
          (a, b) =>
            tierRank(b.tier) - tierRank(a.tier) ||
            finishRank(owned[b.key].best) - finishRank(owned[a.key].best) ||
            Object.keys(owned[b.key].variants).length - Object.keys(owned[a.key].variants).length ||
            (b.ovr ?? 0) - (a.ovr ?? 0),
        )
        .slice(0, 10),
    [cards, owned],
  );

  const sets = useMemo(() => {
    const players = cards.map((c) => c.player);
    const eras = (content?.eras ?? [])
      .map((era) => {
        const members = [
          ...new Map(
            era.keyPlayers
              .map((n) => matchPlayerByName(n, players))
              .filter((p): p is CardInfo['player'] => !!p)
              .map((p) => [`${p.position}:${displayName(p.name)}`, p] as const),
          ).values(),
        ];
        return { id: era.id, title: era.name, members };
      })
      .filter((a) => a.members.length > 0);
    const extra = [
      { id: 'legacy-elite', title: 'Legacy elite', members: cards.filter((c) => c.tier === 'legendary').map((c) => c.player) },
      { id: 'hof-wing', title: 'Hall of Fame', members: cards.filter((c) => !c.player.isRealLegend && isHallOfFamer(c.player)).map((c) => c.player) },
    ].filter((a) => a.members.length > 0);
    // Set progress counts every player × variant
    return [...extra, ...eras].map((a) => ({ ...a, have: variantsOwned(owned, a.members.map((p) => `${p.position}:${displayName(p.name)}`)), total: a.members.length * VARIANTS.length }));
  }, [cards, content, owned]);

  const teamOptions = useMemo(() => [...new Set(cards.map((c) => c.franchise))].sort(), [cards]);
  useEffect(() => {
    if (team !== 'all' && cards.length && !teamOptions.includes(team)) setBf((f) => ({ ...f, team: 'all' }));
  }, [team, cards.length, teamOptions]);

  // The filter and the sort are separate memos: a sort tap re-sorts the list, it never re-filters 7,500 cards, and the
  // comparators read keys worked out once per card (the surname was re-derived on every comparison: ~200k name parses)
  const kept = useMemo(
    () =>
      cards.filter(
        (c) =>
          (tier === 'all' || c.tier === tier) &&
          (finish === 'all' || (!!owned[c.key] && Object.values(owned[c.key].variants).some((v) => v?.best === finish))) &&
          (pos === 'all' || c.player.position === pos) &&
          (team === 'all' || c.franchise === team) &&
          (missing || !!owned[c.key]) &&
          matchesQuery(c, bf.q, owned[c.key]),
      ),
    [cards, tier, finish, pos, team, missing, owned, bf.q],
  );
  // surnames are worked out the first time the Name sort needs them (not for ~7,500 cards on every open)
  const nameKeys = useMemo(() => (sort === 'name' ? (() => {
    const m = new Map<string, { sur: string; full: string }>();
    for (const c of cards) m.set(c.key, { sur: surnameOf(c.player.name), full: c.player.name });
    return m;
  })() : null), [cards, sort]);
  const filtered = useMemo(() => {
    const list = kept;
    const fr = (c: CardInfo) => (owned[c.key] ? finishRank(owned[c.key].best) : -1);
    const POS_ORDER = ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'];
    const coll = new Intl.Collator();
    let out = list;
    if (sort === 'ovr') out = [...list].sort((a, b) => (b.ovr ?? 0) - (a.ovr ?? 0) || a.setNo - b.setNo);
    else if (sort === 'tier') out = [...list].sort(byTierDesc);
    else if (sort === 'finish') {
      const rank = new Map<string, number>();
      for (const c of list) rank.set(c.key, fr(c));
      out = [...list].sort((a, b) => rank.get(b.key)! - rank.get(a.key)! || byTierDesc(a, b));
    } else if (sort === 'recent') out = [...list].sort((a, b) => (owned[b.key]?.last ?? 0) - (owned[a.key]?.last ?? 0) || a.setNo - b.setNo);
    else if (sort === 'name')
      out = [...list].sort((a, b) => {
        const x = nameKeys!.get(a.key)!;
        const y = nameKeys!.get(b.key)!;
        return coll.compare(x.sur, y.sur) || coll.compare(x.full, y.full);
      });
    else if (sort === 'pos') {
      const pi = new Map(POS_ORDER.map((p, i) => [p, i]));
      out = [...list].sort((a, b) => (pi.get(a.player.position) ?? -1) - (pi.get(b.player.position) ?? -1) || (b.ovr ?? 0) - (a.ovr ?? 0) || a.setNo - b.setNo);
    } else if (sort === 'club') out = [...list].sort((a, b) => coll.compare(a.cardTeam, b.cardTeam) || (b.ovr ?? 0) - (a.ovr ?? 0) || a.setNo - b.setNo);
    return bf.rev ? [...out].reverse() : out;
  }, [kept, sort, owned, bf.rev, nameKeys]);
  // First appearance staggers in; later filter changes and "Show more" only fade (utils/motion useStagger)
  const gridMotion = useStagger(loaded && cards.length > 0);
  // The swipe browser shows every owned card of the filter (not just the loaded page of the grid)
  const browseList = useMemo(() => filtered.filter((c) => !!owned[c.key]), [filtered, owned]);

  const shelf = useMemo(() => SHELF_ORDER.filter((t) => packCount(state, t) > 0), [state]);
  // The tunnels for the packs on the shelf (and the daily draw's Standard) are worked out in idle slots before a tap opens one
  const tunnelClub = useCurrentClub();
  const shelfKey = shelf.join(',');
  useEffect(() => {
    let cancel = () => {};
    const stop = whenQuiet(() => {
      cancel = prewarmPackTunnels([...new Set<PackType>(['standard', ...shelf])], tunnelClub, idleSlot);
    });
    return () => {
      stop();
      cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shelfKey, tunnelClub]);
  // the preview pack is picked when it is torn, not for every open of the Collection
  const previewRef = useRef<{ cards: CardInfo[]; pack: ReturnType<typeof samplePack> } | null>(null);
  const previewCards = useCallback(() => {
    if (previewRef.current?.cards !== cards) previewRef.current = { cards, pack: samplePack(designRows(cards), cards) };
    return previewRef.current.pack;
  }, [cards]);
  const openCard = (c: CardInfo, list: CardInfo[], from?: DOMRect) => setDetail({ info: c, list, from });
  const openOne = useCallback((c: CardInfo) => setDetail({ info: c, list: [c] }), [setDetail]);
  // Binder keys use the raw name (cardKey); a display-name key or a player missing from the binder still gets a card
  const describe = (pc: { player: Player }) =>
    byKey.get(cardKey(pc.player)) ?? byKey.get(`${pc.player.position}:${displayName(pc.player.name)}`) ?? describePlayer(pc.player);
  // What a card shows by default: the display choice when still owned, else auto (with the best kit owned there)
  const shown_ = (c: CardInfo) => {
    const d = displayWithKit(owned[c.key], state.display?.[c.key], c.player);
    return { variant: d.variant, finish: d.finish, pinned: d.pinned, kit: d.kit, prizm: d.prizm };
  };
  // Shard estimate for "about N packs to go": a Standard pack against this binder
  const poolKeys = useMemo(
    () => ({ common: tierPool.common.map(cardKey), rare: tierPool.rare.map(cardKey), epic: tierPool.epic.map(cardKey), legendary: tierPool.legendary.map(cardKey) }),
    [tierPool],
  );
  const shardsPerPack = useMemo(() => expectedShardsPerPack('standard', owned, poolKeys), [owned, poolKeys]);

  // Per-edition accent on the hero and pack shelf (utils/edition.ts): changes after an update, same for everyone
  const accent = editionAccent(content?.edition);
  // Binder skin unlocked by a portfolio milestone (utils/economy.ts), when switched on
  const binderSkin = activeCosmetic(state, 'binder');
  // Rewards: the top three cards (Locker room jerseys, Trophy case), club pennants, the graded slab
  const topFive = useTopCards(byKey, state, 5);
  const topCards = useMemo(() => topFive.slice(0, 3), [topFive]);
  const jerseys = useMemo(() => topCards.map(jerseyOf), [topCards]);
  const rewardSets = useSets(cards, content);
  const pennants = useMemo(() => completedClubs(rewardSets, state.cards), [rewardSets, state.cards]);
  const slab = slabKey(state);

  // the league file is still on its way: the football holds the page's height instead of a 0 / 0 binder that fills in later
  if (!loaded) return <PixelLoader label="Collection" what="the collection" minHeight="70dvh" className="container justify-start pt-[18dvh]" />;

  return (
    <div className="rv-load-in container space-y-6 px-4 py-5 sm:px-6 sm:py-8">
      {/* Hero */}
      <section aria-labelledby="col-title" className="col-hero p-4 sm:p-6" style={{ ['--ed' as string]: accent.hsl }}>
        <div className="col-hero__row flex flex-wrap items-center gap-x-6 gap-y-4">
          <div
            className="col-ring"
            style={{ ['--p' as string]: pct(ownedCount, cards.length) }}
            role="img"
            aria-label={`${ownedCount} of ${cards.length} players collected`}
          >
            <span className="text-center leading-none">
              <span className="block font-display text-4xl font-extrabold tabular-nums"><CountUp value={ownedCount} /></span>
              <span className="font-mono text-xs text-muted-foreground">/ {cards.length}</span>
            </span>
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <div className="col-hero__head flex flex-wrap items-center gap-2">
              <h1 id="col-title" className="font-display text-4xl uppercase italic sm:text-5xl">
                Collection
              </h1>
              <RulesPopover />
              {content?.edition?.label && (
                <span className="col-edition" title={`${displayName(accent.name)} edition: the shelf colour changes with every update`}>
                  {content.edition.label}
                </span>
              )}
            </div>
            <ul className="col-hero__tiers flex flex-wrap gap-2" aria-label="Collected by tier">
              {tierStats.map((t) => (
                <li key={t.key} className={cn('col-gem', `col-gem--${t.key}`)}>
                  <i aria-hidden="true" />
                  <span className="font-semibold">{t.label}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    <CountUp value={t.have} />/{t.total}
                  </span>
                </li>
              ))}
            </ul>
            <div className="col-hero__stats flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="col-hero__variants">
                <span className="font-mono text-foreground"><CountUp value={variantCount} /></span> / {cards.length * VARIANTS.length} variants
              </span>
              <span className="inline-flex items-center gap-1">
                <Hammer className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />
                <span className="font-mono text-foreground"><CountUp value={state.shards} /></span> shards
              </span>
              <button
                type="button"
                onClick={() => document.getElementById('col-exchange')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })}
                className="inline-flex items-center gap-1 hover:text-foreground"
                aria-label={`${state.coins.toLocaleString()} coins: open the Exchange`}
              >
                <Coins className="h-3.5 w-3.5 text-gold" aria-hidden="true" />
                <span className="font-mono text-foreground"><CountUp value={state.coins} /></span> coins
              </button>
              <button type="button" onClick={() => setManage((m) => !m)} aria-expanded={manage} aria-controls="col-manage" className="link-chip text-gold">
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" /> Manage
              </button>
            </div>
            {manage && (
              <div id="col-manage" className="col-manage flex flex-wrap items-center gap-2 text-xs">
                {/* Whether the browser keeps the collection (Home Screen app / persistent storage), utils/homeScreen.ts */}
                <StorageTag />
                <BackupButton />
                <button type="button" onClick={() => setDesigns(true)} className="link-chip text-gold">
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" /> Card designs
                </button>
                {IS_NFL && (
                  <>
                    {demoTools() && (
                      <button
                        type="button"
                        onClick={() => {
                          grantDemoPacks(tierPool);
                          toast.success('Demo: 25 of every pack and 1,000,000 coins added');
                        }}
                        className="link-chip text-gold"
                      >
                        Demo: add packs
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Reset the NFL binder? Every card, pack and coin in this demo is erased.')) resetCollection();
                      }}
                      className="link-chip text-destructive"
                    >
                      Reset NFL binder
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="col-hero__top mt-4 space-y-3">
          <DailyDraw state={state} disabled={!loaded || !cards.length} onDrawn={(t) => setOpening(t)} />
          {shelf.length ? (
            <ul className="col-shelf" aria-label="Unopened packs">
              {shelf.map((t) => {
                const n = packCount(state, t);
                return (
                  <li key={t}>
                    <button
                      type="button"
                      className="col-pack"
                      onClick={() => setOpening(t)}
                      disabled={!loaded || !cards.length}
                      aria-label={`Open ${aPack(t)}, ${n} unopened`}
                    >
                      {n > 1 && <span className="col-pack__stack" aria-hidden="true" />}
                      <span className={cn('pk-pack', `pk-pack--${t}`, skinCls)}>
                        <PackArt type={t} small />
                      </span>
                      {/* Keyed by the count, so it pops each time a pack is opened (or earned) */}
                      <span key={n} className="col-pack__count" aria-hidden="true">
                        {n}
                      </span>
                      <span className="text-xs font-semibold">{PACKS[t].label.replace(/ Pack$/, '')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <OpenAllM
            state={state}
            types={shelf}
            disabled={!loaded || !cards.length}
            tierPool={tierPool}
            freeze={freeze}
            byKey={byKey}
            onCard={openOne}
          />
        </div>
      </section>

      <LaunchLineup state={state} top={topFive} />

      {/* Trophy case (8M reward): the three most valuable cards and a cup per milestone, at the top of the Collection */}
      <TrophyCaseM state={state} top={topCards} total={cards.length} onOpen={openOne} />

      {/* Binder: right under the packs, so the cards are the first thing after the shelf */}
      <Binder
        loaded={loaded}
        cards={cards}
        filtered={filtered}
        owned={owned}
        display={state.display}
        fresh={fresh}
        filters={bf}
        setFilters={setBf}
        teamOptions={teamOptions}
        ownedCount={ownedCount}
        skin={binderSkin}
        sleeve={activeSleeve(state)}
        jerseys={jerseys}
        slab={slab}
        pennants={pennants}
        onOpen={(c, from) => openCard(c, browseList, from)}
        onSwipe={() => setBrowsing(true)}
        swipeCount={browseList.length}
        onSellDupes={() => setSellingDupes(true)}
        canSellDupes={hasSpares}
      />

      {/* Exchange (pack shop, bounties, sets, trade-up, milestones) above the card workshop (owner, 2026-12-21) */}
      {loaded && cards.length > 0 && (
        <ExchangeM
          cards={cards}
          byKey={byKey}
          tierPool={tierPool}
          state={state}
          content={content}
          freeze={freeze}
          onOpenPack={setOpening}
          onOpenCard={openOne}
        />
      )}

      {loaded && cards.length > 0 && <ShardWorkshopM cards={cards} owned={owned} shards={state.shards} perPack={shardsPerPack} onOpen={openOne} />}

      {/* Showcase */}
      {showcase.length > 0 && (
        <section aria-labelledby="col-best">
          <h2 id="col-best" className="section-title">
            Best pulls
          </h2>
          <ul className={cn('col-showcase', gridMotion)}>
            {showcase.map((c) => (
              <li key={c.key} {...peekProps(c.player)}>
                <CollectibleCard
                  owned
                  live={owned[c.key].best === 'holo' || c.tier === 'legendary'}
                  player={c.player}
                  tier={c.tier}
                  {...shown_(c)}
                  ovr={c.ovr}
                  number={c.number}
                  stats={c.stats}
                  setNo={c.setNo}
                  setTotal={cards.length}
                  marks={owned[c.key].marks}
                  onOpen={(from) => openCard(c, showcase, from)}
                />
              </li>
            ))}
          </ul>
        </section>
      )}


      {/* Market */}
      {loaded && cards.length > 0 && (
        <section aria-labelledby="col-market" className="scroll-mt-20">
          <h2 id="col-market" className="section-title">
            Market
          </h2>
          <MarketGate>
            <MarketView byKey={byKey} owned={owned} autos={state.autos} onOpen={(info, list) => setDetail({ info, list })} />
          </MarketGate>
        </section>
      )}


      {/* Sets */}
      {sets.length > 0 && ownedCount > 0 && (
        <section aria-labelledby="col-sets">
          <h2 id="col-sets" className="sr-only">
            Sets
          </h2>
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0">
            {sets.map((s) => {
              const done = s.have === s.total;
              return (
                <li
                  key={s.id}
                  className={cn('w-40 shrink-0 rounded-lg border px-2.5 py-2', done ? 'border-gold bg-gold/10' : 'border-line bg-panel/60')}
                  title={`${s.members.map((p) => p.name).join(', ')} (${s.have} of ${s.total} player variants)`}
                >
                  <p className="truncate text-xs font-semibold">{s.title}</p>
                  <p className="flex items-center gap-2">
                    <span className="block h-1 flex-1 overflow-hidden rounded-full bg-black/40" aria-hidden="true">
                      <span className="block h-full rounded-full bg-gold mo-grow" style={{ width: `${pct(s.have, s.total)}%` }} />
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      {s.have}/{s.total}
                    </span>
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <PackOpening
        type={opening}
        onClose={() => setOpening(null)}
        onTear={(t) => openPack(t, tierPool, freeze, KIT_SOURCE)}
        describe={describe}
        total={cards.length}
        remaining={opening ? packCount(state, opening) : 0}
        provenance={state.perfect[0]?.label}
      />
      <SellDuplicates open={sellingDupes} onClose={() => setSellingDupes(false)} byKey={byKey} state={state} />
      <PackOpening
        preview
        type={preview ? 'elite' : null}
        onClose={() => setPreview(false)}
        onTear={() => { const pk = previewCards(); return pk.length ? pk : null; }}
        describe={describe}
        total={cards.length}
        remaining={0}
      />
      <Suspense fallback={<DialogFallback />}>
        {(designs || designsSeen) && (
          <CardDesigns
            open={designs}
            onClose={closeDesigns}
            cards={cards}
            total={cards.length}
            onOpenCard={(info, t, f, v, from) => setDetail({ info, tier: t, finish: f, variant: v, preview: true, from })}
            onPreviewPack={() => setPreview(true)}
            onArtLab={() => setArtLab(true)}
          />
        )}
        {(artLab || artLabSeen) && <ArtLab open={artLab} onClose={closeArtLab} cards={cards} total={cards.length} />}
      </Suspense>
      <CollectionOverlays
        detailSlot={detailSlot}
        playerSlot={playerSlot}
        owned={owned}
        state={state}
        shardsPerPack={shardsPerPack}
        total={cards.length}
        browsing={browsing}
        onBrowseClose={() => setBrowsing(false)}
        browseList={browseList}
      />
    </div>
  );
};

export default CollectionTab;
