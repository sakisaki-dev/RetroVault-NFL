import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, Lock, Settings } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { CollectionState } from '@/utils/collection';
import { fmtCoins } from '@/utils/cardMarket';
import { NFL_TEAMS } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { PixelSelect } from '@/components/arcade';
import { IS_NFL } from '@/config/edition';
import { MILESTONES, activeCosmetic, setWalkoutsDemo, activeReveal, activeTear, rewardUnlocked, setWalkouts, unlockAllOn, walkoutsOn, confettiOn, launchOn, pyroOn, setConfetti, setCosmetic, setLaunch, setPyro, setSlab, slabKey, type CosmeticKind, type Milestone } from '@/utils/economy';
import type { CollectionSet } from '@/utils/economy';
import { SLASH_INFO, SLASH_KINDS, type SlashKind } from '@/components/collection/slasher';
import { dropLinkDemo } from '@/components/collection/packRewards';
import CardBackArt from '../CardBackArt';
import CollectibleCard from '../CollectibleCard';
import { displayWithKit } from '../kits';
import type { CardInfo } from '../useCardPool';
import PixelCup from '@/components/frontoffice/PixelCup';
import CoverScene from './CoverScene';
import Pennant from './Pennant';
import SlabFrame from './SlabFrame';
import { PixelRows, PyroCannon } from './pixel';
import { jerseyOf, type TopCard } from './useRewards';
import './rewards.css';

interface MilestonesProps {
  state: CollectionState;
  /** Portfolio value now (coins), null while the market loads */
  value: number | null;
  byKey: Map<string, CardInfo>;
  top: TopCard[];
  sets: CollectionSet[];
}

/** A reward tile. A pack wrapper is not its own milestone (it comes with the card back of the same key), so it is shown
 *  as a second tile of that milestone: same id, same threshold, `kind: 'wrapper'`. */
type Tile = Omit<Milestone, 'kind'> & { kind: Milestone['kind'] | 'wrapper' };
interface Category {
  id: string;
  title: string;
  line: string;
  kinds: Tile['kind'][];
}
const CATEGORIES: Category[] = [
  { id: 'backs', title: 'Card backs', line: 'The back of every card.', kinds: ['back'] },
  { id: 'wrappers', title: 'Pack wrappers', line: 'How your packs look.', kinds: ['wrapper'] },
  { id: 'tear', title: 'Slashers', line: 'What slashes a pack open.', kinds: ['tear'] },
  { id: 'walkout', title: 'Walkout', line: 'How a walkout plays.', kinds: ['walkout'] },
  { id: 'reveal', title: 'Walkout reveal', line: 'How a walkout card opens.', kinds: ['reveal'] },
  { id: 'pulls', title: 'Pull effects', line: 'Shown when a big card comes out.', kinds: ['confetti', 'pyro'] },
  { id: 'sleeves', title: 'Card sleeves', line: 'What your binder cards wear.', kinds: ['sleeve'] },
  { id: 'binders', title: 'Binders', line: 'Covers for your binder.', kinds: ['binder'] },
  { id: 'display', title: 'Display', line: 'Show off your best cards.', kinds: ['slab', 'case'] },
  { id: 'icons', title: 'App icon', line: 'The Home Screen icon.', kinds: ['icon'] },
  { id: 'opening', title: 'Opening screen', line: 'What shows while the app opens.', kinds: ['launch'] },
];
/** The wrapper that comes with each card back (the field and led wrappers became Playbook and Fan cam) */
const BACK_WRAP: Record<string, string> = { field: 'Playbook', led: 'Fan cam', wax: 'Wax pack', ice: 'Black ice' };
const TILES: Tile[] = MILESTONES.flatMap((m): Tile[] => (m.kind === 'back' ? [m, { ...m, kind: 'wrapper', label: `${BACK_WRAP[m.key] ?? m.label} wrapper`, blurb: `Comes with the ${m.label} back.` }] : [m]));
const SHUT_KEY = 'retroVault:milestonesShut:v1';
const short = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}K`);
const ICON_ART = `${import.meta.env.BASE_URL}nfl-icons/`;
const CUP_BANDS = ['140 45% 32%', '215 70% 45%', '38 85% 52%', '0 70% 46%', '270 50% 48%', '190 70% 40%', '330 60% 50%', '45 90% 55%'];

// ---------- the value track ----------

const STEPS = [...new Set(MILESTONES.map((m) => m.at))];
/** 0..1 along the track: equal spacing between steps, log-scaled inside each step */
const along = (v: number): number => {
  if (v <= 0) return 0;
  if (v >= STEPS[STEPS.length - 1]) return 1;
  const i = STEPS.findIndex((s) => v < s);
  if (i === 0) return 0;
  const a = STEPS[i - 1];
  const b = STEPS[i];
  return (i - 1 + Math.log(v / a) / Math.log(b / a)) / (STEPS.length - 1);
};

const Track = ({ value }: { value: number | null }) => {
  const p = value == null ? 0 : along(value);
  return (
    <div className="rw-track" role="img" aria-label={value == null ? 'Portfolio value loading' : `Portfolio value ${fmtCoins(value)}`}>
      <span className="rw-track__bar">
        <i className="mo-grow" style={{ width: `${p * 100}%` }} />
        {value != null && <b style={{ left: `${p * 100}%` }} aria-hidden="true" />}
      </span>
      {STEPS.map((s, i) => (
        <span key={s} className={cn('rw-track__tick', value != null && value >= s && 'is-hit')} style={{ left: `${(i / (STEPS.length - 1)) * 100}%` }}>
          <i />
          <span>{short(s)}</span>
        </span>
      ))}
    </div>
  );
};

// ---------- live previews ----------

/** A pixel scene for the Pyro walkout: the tunnel mouth, the turf and a cannon each side, frames running */
const PYRO_SCENE = (() => {
  const W = 48;
  const H = 34;
  const g: string[][] = Array.from({ length: H }, (_, y) => Array.from({ length: W }, () => (y < 20 ? 'n' : y % 4 < 2 ? 'g' : 'G')));
  for (let y = 4; y < 20; y += 1) {
    const half = y < 10 ? 4 + (y - 4) * 2 : 11;
    for (let x = W / 2 - half - 2; x < W / 2 + half + 2; x += 1) g[y][x] = Math.abs(x - W / 2 + 0.5) > half ? 'f' : 'k';
  }
  for (let x = 0; x < W; x += 1) if (g[20][x] === 'g' || g[20][x] === 'G') g[20][x] = 'w';
  return g.map((r) => r.join(''));
})();
const SCENE_INK = { n: '#0b1020', k: '#05070f', f: '#3d4f80', g: '#2e7d32', G: '#2a7030', w: '#d8e0f0' };
/** The Light show walkout in miniature: the original walkout's own tunnel, exit glow and sweeping beams (collection.css wk__*) */
const LightsPreview = () => (
  <div className="rw-lights" aria-hidden="true">
    <span className="wk__tunnel" />
    <span className="wk__exit" />
    <span className="wk__beam wk__beam--l" />
    <span className="wk__beam wk__beam--r" />
    <span className="wk__beam wk__beam--cl" />
    <span className="wk__beam wk__beam--cr" />
  </div>
);
const PyroPreview = ({ on }: { on: boolean }) => (
  <div className="rw-pyro" style={{ ['--px' as string]: '3px' } as CSSProperties}>
    <svg viewBox="0 0 48 34" shapeRendering="crispEdges" aria-hidden="true">
      <PixelRows rows={PYRO_SCENE} ink={SCENE_INK} />
    </svg>
    <PyroCannon className="rw-pyro__c rw-pyro__c--l" still={!on} />
    <PyroCannon className="rw-pyro__c rw-pyro__c--r" still={!on} />
  </div>
);

const CasePreview = ({ top, count }: { top: TopCard[]; count: number }) => (
  <div className="rw-case rw-case--mini" aria-hidden="true">
    <div className="rw-case__row">
      {[0, 1, 2].map((i) => {
        const t = top[i];
        return <i key={i} className="rw-case__slot" style={{ background: t ? `hsl(${jerseyOf(t).color})` : '#4a3a24' }} />;
      })}
    </div>
    <div className="rw-case__row">
      {Array.from({ length: Math.max(3, Math.min(5, count)) }, (_, i) => (
        <span key={i} className="rw-case__cup">
          <PixelCup band={CUP_BANDS[i]} />
        </span>
      ))}
    </div>
  </div>
);

const SlabPreview = ({ info, state, total }: { info?: CardInfo; state: CollectionState; total: number }) => {
  const entry = info ? state.cards[info.key] : undefined;
  const d = info && entry ? displayWithKit(entry, state.display?.[info.key], info.player) : undefined;
  return (
    <div className="rw-slabbed rw-slabprev">
      {info ? (
        <CollectibleCard owned player={info.player} tier={info.tier} finish={d?.finish ?? 'base'} variant={d?.variant} kit={d?.kit} prizm={d?.prizm} ovr={info.ovr} number={info.number} stats={info.stats} setNo={info.setNo} setTotal={total} />
      ) : (
        <div className="rw-slabprev__blank" />
      )}
      <SlabFrame />
    </div>
  );
};

/** A small pack wrapper chip (the skin that comes with each card back) */
const WrapperChip = ({ skin, solo }: { skin: string; solo?: boolean }) => (
  <span className={cn('rw-wrap', solo && 'rw-wrap--solo', `rw-wrap--${skin}`)} aria-hidden="true">
    <i />
    <b>RV</b>
  </span>
);

const SleevePreview = ({ kind }: { kind: string }) => (
  <div className={cn('rw-sl', `rw-sl--${kind}`)} aria-hidden="true">
    <div className="rw-sl__card">
      <small>88</small>
      DIGGS
    </div>
  </div>
);

const TearPreview = ({ kind }: { kind?: string }) => (
  <div className="rw-tear" aria-hidden="true" style={{ ['--sw' as string]: (SLASH_INFO[kind as SlashKind] ?? SLASH_INFO.blade).swatch } as CSSProperties}>
    <div className="rw-tear__pack">
      <b>RV</b>
    </div>
    <i className="rw-tear__chalk" style={{ background: 'var(--sw)' }} />
    <i className="rw-tear__dust" />
  </div>
);

const CONFETTI = ['#ffc83d', '#e8364a', '#2f9bff', '#ffffff', '#3ecf6a', '#b36bff'];
const ConfettiPreview = ({ on }: { on: boolean }) => (
  <div className={cn('rw-conf', on && 'is-on')} aria-hidden="true">
    {Array.from({ length: 22 }, (_, i) => (
      <i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length], animationDelay: `${((i * 53) % 100) / 60}s`, ['--dx' as string]: `${((i * 29) % 30) - 15}px` } as CSSProperties} />
    ))}
    <span className="rw-conf__badge">LEGENDARY</span>
  </div>
);

const LAUNCH_FALLBACK = ['#3a5fa8', '#a83a3a', '#2f8f4f', '#c98a12', '#6b3aa8'];
const LaunchPreview = ({ top }: { top: TopCard[] }) => (
  <div className="rw-ph" aria-hidden="true">
    <span className="rw-ph__logo">
      RETRO<em>VAULT</em>
    </span>
    <span className="rw-ph__row">
      {Array.from({ length: 5 }, (_, i) => (
        <i key={i} style={{ ['--k' as string]: top[i] ? `hsl(${jerseyOf(top[i]).color})` : LAUNCH_FALLBACK[i] } as CSSProperties} />
      ))}
    </span>
    <span className="rw-ph__turf" />
  </div>
);

const IconPreview = ({ cw }: { cw: string }) => (
  <span className="rw-ic" aria-hidden="true">
    <img src={`${ICON_ART}${cw}/icon-192.png?v=nightgame`} alt="" width={84} height={84} draggable={false} />
  </span>
);

const Preview = ({ m, props }: { m: Tile; props: { state: CollectionState; top: TopCard[]; byKey: Map<string, CardInfo>; total: number; pyro: boolean; confetti: boolean; cups: number } }) => {
  switch (m.kind) {
    case 'binder':
      return (
        <div className={cn('rw-binder', `ec-skin--${m.key}`)}>
          <CoverScene skin={m.key} jerseys={props.top.map(jerseyOf)} />
          <span className="rings" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="lbl">{m.label}</span>
        </div>
      );
    case 'back':
      return (
        <div className="rw-back">
          <CardBackArt finish={m.key} />
        </div>
      );
    case 'wrapper':
      return <WrapperChip skin={m.key} solo />;
    case 'sleeve':
      return <SleevePreview kind={m.key} />;
    case 'tear':
      return <TearPreview kind={m.key} />;
    case 'reveal':
      return <TearPreview kind="blade" />;
    case 'walkout':
      return <LightsPreview />;
    case 'confetti':
      return <ConfettiPreview on={props.confetti} />;
    case 'launch':
      return <LaunchPreview top={props.top} />;
    case 'icon':
      return <IconPreview cw={m.key} />;
    case 'slab': {
      const pick = slabKey(props.state);
      return <SlabPreview info={pick ? props.byKey.get(pick) : props.top[0]?.info} state={props.state} total={props.total} />;
    }
    case 'pyro':
      return <PyroPreview on={props.pyro} />;
    default:
      return <CasePreview top={props.top} count={props.cups} />;
  }
};

/**
 * Milestones: the portfolio's market value crossing each line unlocks a reward for good (it stays unlocked if the value
 * later drops). A value track, every reward as a live preview with its state and switch, and the club pennant wall.
 */
const Milestones = ({ state, value, byKey, top, sets }: MilestonesProps) => {
  const unlocked = new Set(unlockAllOn() ? MILESTONES.map((m) => m.id) : (state.unlocks ?? []));
  const walkouts = walkoutsOn(state);
  const [setOpen, setSetOpen] = useState(false);
  // categories fold shut on a tap of their header (owner: "allow the sections to be collapsible"); remembered on this device
  const [shut, setShut] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(SHUT_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const fold = (id: string, open?: boolean) =>
    setShut((prev) => {
      const next = new Set(prev);
      if (open ?? next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(SHUT_KEY, JSON.stringify([...next]));
      } catch {
        /* private mode: the fold just isn't remembered */
      }
      return next;
    });
  const next = MILESTONES.find((m) => !unlocked.has(m.id));
  const active = {
    binder: activeCosmetic(state, 'binder'),
    back: activeCosmetic(state, 'back'),
    wrapper: activeCosmetic(state, 'wrapper'),
    tear: activeCosmetic(state, 'tear'),
    sleeve: activeCosmetic(state, 'sleeve'),
    icon: activeCosmetic(state, 'icon'),
    reveal: activeCosmetic(state, 'reveal'),
    walkout: activeCosmetic(state, 'walkout'),
  };
  const confetti = confettiOn(state);
  const launch = launchOn(state);
  const slab = slabKey(state);
  const pyro = pyroOn(state);
  const total = byKey.size;
  const cups = MILESTONES.filter((m) => unlocked.has(m.id)).length;
  // Phones choked with every preview animating at once (~220 animations, ~2,800 pixel rects): a preview only animates
  // while it is on screen (.rw-live), the rest hold still
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('rw-live', e.isIntersecting)), { rootMargin: '80px 0px' });
    el.querySelectorAll('.rw-card__stage').forEach((n) => io.observe(n));
    return () => io.disconnect();
  });

  const sections = CATEGORIES.map((c) => {
    const items = TILES.filter((t) => c.kinds.includes(t.kind) && (IS_NFL || t.kind !== 'icon')).sort((a, b) => a.at - b.at);
    return { ...c, items, got: items.filter((t) => unlocked.has(t.id)).length, count: items.length + (c.id === 'backs' ? 1 : 0) };
  }).filter((c) => c.items.length);

  const owned = useMemo(
    () =>
      Object.keys(state.cards)
        .map((k) => byKey.get(k))
        .filter((c): c is CardInfo => !!c)
        .sort((a, b) => (b.ovr ?? 0) - (a.ovr ?? 0))
        .slice(0, 300),
    [state.cards, byKey],
  );

  const clubSets = useMemo(() => new Map(sets.filter((s) => s.kind === 'club').map((s) => [s.team as string, s])), [sets]);
  const wall = NFL_TEAMS.map((t) => {
    const set = clubSets.get(t.name);
    const have = set ? set.members.filter((k) => !!state.cards[k]).length : 0;
    return { team: t, have, total: set?.members.length ?? 0, done: !!set && set.members.length > 0 && have === set.members.length };
  });
  const doneClubs = wall.filter((w) => w.done).length;

  const action = (m: Tile, open: boolean) => {
    if (!open) return null;
    if (m.kind === 'back' || m.kind === 'wrapper') {
      const on = active[m.kind] === m.key;
      return (
        <button type="button" className={cn('ec-btn ec-btn--sm', on ? 'ec-btn--ghost' : 'ec-btn--gold')} aria-pressed={on} onClick={() => setCosmetic(m.kind as CosmeticKind, on ? null : m.key)}>
          {on ? 'In use · switch off' : 'Use it'}
        </button>
      );
    }
    if (m.kind === 'binder' || m.kind === 'tear' || m.kind === 'sleeve' || m.kind === 'icon' || m.kind === 'reveal' || m.kind === 'walkout') {
      const on = active[m.kind] === m.key;
      return (
        <div className="flex w-full flex-col gap-2">
          <button type="button" className={cn('ec-btn ec-btn--sm', on ? 'ec-btn--ghost' : 'ec-btn--gold')} aria-pressed={on} onClick={() => setCosmetic(m.kind as CosmeticKind, on ? null : m.key)}>
            {on ? 'In use · switch off' : 'Use it'}
          </button>
          {m.kind === 'icon' && <p className="rw-card__note">iOS uses the new icon only after the app is added to the Home Screen again. Do Collection → Backup first: re-adding wipes your cards.</p>}
        </div>
      );
    }
    if (m.kind === 'confetti') {
      return (
        <button type="button" className={cn('ec-btn ec-btn--sm', confetti ? 'ec-btn--ghost' : 'ec-btn--gold')} aria-pressed={confetti} onClick={() => setConfetti(!confetti)}>
          {confetti ? 'On · switch off' : 'Switch on'}
        </button>
      );
    }
    if (m.kind === 'launch') {
      return (
        <div className="flex w-full flex-col gap-2">
          <button type="button" className={cn('ec-btn ec-btn--sm', launch ? 'ec-btn--ghost' : 'ec-btn--gold')} aria-pressed={launch} onClick={() => setLaunch(!launch)}>
            {launch ? 'On · switch off' : 'Switch on'}
          </button>
          <p className="rw-card__note">Shows while the app opens. iOS&apos;s own launch picture can&apos;t change.</p>
        </div>
      );
    }
    if (m.kind === 'pyro') {
      return (
        <button type="button" className={cn('ec-btn ec-btn--sm', pyro ? 'ec-btn--ghost' : 'ec-btn--gold')} aria-pressed={pyro} onClick={() => setPyro(!pyro)}>
          {pyro ? 'On · switch off' : 'Switch on'}
        </button>
      );
    }
    if (m.kind === 'slab') {
      return (
        <div className="flex w-full flex-col gap-2">
          <PixelSelect
            label="Card in the slab"
            prefix="Card"
            placeholder="Pick a card"
            value={slab ?? null}
            onChange={(k) => setSlab(k)}
            options={owned.map((c) => ({ value: c.key, label: displayName(c.player.name), text: displayName(c.player.name), hint: c.ovr ?? undefined }))}
          />
          {slab && (
            <button type="button" className="ec-btn ec-btn--sm ec-btn--ghost" onClick={() => setSlab(null)}>
              Take out of the slab
            </button>
          )}
        </div>
      );
    }
    return <span className="ec-kicker">On the Collection page</span>;
  };

  return (
    <div ref={root} className="rw-root space-y-5" data-no-swipe>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="ec-kicker">Portfolio value</p>
          <p className="font-display text-3xl font-extrabold tabular-nums">{value == null ? '…' : fmtCoins(value)}</p>
        </div>
        {next && value != null && (
          <p className="text-xs text-muted-foreground">
            {fmtCoins(Math.max(0, next.at - value))} to {short(next.at)}: {next.label}
          </p>
        )}
        {/* pack settings (walkouts, reveal) fold away behind the gear (owner: "should be minimizable into a ... icon") */}
        <button type="button" className={cn('rw-gear', setOpen && 'is-on')} aria-expanded={setOpen} aria-controls="rw-settings" aria-label="Pack settings" onClick={() => setSetOpen((o) => !o)}>
          <Settings className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <Track value={value} />

      {setOpen && (
        <section id="rw-settings" aria-label="Pack settings" className="rounded-lg border border-line bg-card/40 p-3">
          <h3 className="font-display text-lg font-extrabold uppercase">Walkouts</h3>
          <p className="rw-card__note">The show for big pulls. Off skips it.</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Walkouts">
            {([[true, 'On'], [false, 'Off']] as const).map(([v, label]) => (
              <button key={label} type="button" aria-pressed={walkouts === v} className={cn('ec-btn ec-btn--sm', walkouts === v ? 'ec-btn--gold' : 'ec-btn--ghost')} onClick={() => (dropLinkDemo('walkout'), setWalkoutsDemo(undefined), setWalkouts(v))}>
                {label}
              </button>
            ))}
          </div>
          <h3 className="mt-3 font-display text-lg font-extrabold uppercase">Reveal</h3>
          <p className="rw-card__note">How a big card arrives. Off: it just flips in.</p>
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Walkout reveal">
            {([['off', 'Off', true], ['hold', 'Hold', true], ['slash', 'Slash', rewardUnlocked(state, 'reveal', 'slash')], ['scratch', 'Scratch', rewardUnlocked(state, 'reveal', 'scratch')]] as const).map(([id, label, ok]) => {
              const cur = activeReveal(state) ?? 'hold';
              return (
                <button key={id} type="button" disabled={!ok} aria-pressed={cur === id} className={cn('ec-btn ec-btn--sm', cur === id ? 'ec-btn--gold' : 'ec-btn--ghost')} onClick={() => (dropLinkDemo('reveal'), setCosmetic('reveal', id === 'hold' ? null : id))}>
                  {label}
                  {!ok && <Lock className="ml-1 inline h-3 w-3" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </section>
      )}


      <div className="rw-cats">
        {sections.map((c) => (
          <section key={c.id} id={`rw-cat-${c.id}`} className={cn('rw-cat', c.got === c.items.length && 'is-done', shut.has(c.id) && 'is-shut')} style={{ ['--n' as string]: shut.has(c.id) ? 1 : c.count } as CSSProperties} aria-labelledby={`rw-cat-${c.id}-t`}>
            <button type="button" className="rw-cat__head" aria-expanded={!shut.has(c.id)} aria-controls={`rw-cat-${c.id}-g`} onClick={() => fold(c.id)}>
              <h3 id={`rw-cat-${c.id}-t`}>{c.title}</h3>
              <span className="rw-cat__count">
                <b>{c.got}</b>/{c.items.length}
              </span>
              <ChevronDown className="rw-cat__chev" aria-hidden="true" />
              {!shut.has(c.id) && <p>{c.line}</p>}
            </button>
            <ul className="rw-grid" id={`rw-cat-${c.id}-g`} hidden={shut.has(c.id)}>
              {c.id === 'backs' && (
                /* the default back stays; it is not a reward */
                <li className={cn('rw-card is-open', !active.back && 'is-on')}>
                  <div className="rw-card__stage">
                    <div className="rw-back">
                      <CardBackArt finish="chrome" />
                    </div>
                  </div>
                  <p className="ec-kicker">Default</p>
                  <p className="rw-card__name">White chrome</p>
                  <div className="rw-card__act">
                    {active.back ? (
                      <button type="button" className="ec-btn ec-btn--sm ec-btn--gold" onClick={() => setCosmetic('back', null)}>
                        Use it
                      </button>
                    ) : (
                      <span className="ec-kicker text-gold">In use</span>
                    )}
                  </div>
                </li>
              )}
              {c.items.map((m) => {
                const open = unlocked.has(m.id);
                const on = ((m.kind === 'binder' || m.kind === 'back' || m.kind === 'wrapper' || m.kind === 'tear' || m.kind === 'sleeve' || m.kind === 'icon' || m.kind === 'reveal' || m.kind === 'walkout') && active[m.kind] === m.key) || (m.kind === 'confetti' && open && confetti) || (m.kind === 'launch' && open && launch) || (m.kind === 'pyro' && open && pyro) || (m.kind === 'slab' && !!slab) || (m.kind === 'case' && open);
                const share = value == null ? 0 : Math.min(1, value / m.at);
                return (
                  <li key={`${m.kind}-${m.id}`} className={cn('rw-card', open && 'is-open', on && 'is-on')}>
                    <div className="rw-card__stage">
                      <div className={cn('rw-card__prev', !open && 'is-locked')}>
                        <Preview m={m} props={{ state, top, byKey, total, pyro: open && pyro, confetti: open && confetti, cups }} />
                      </div>
                      {!open && <Lock className="rw-card__lock" aria-hidden="true" />}
                    </div>
                    <p className="ec-kicker">{open ? `Unlocked at ${short(m.at)}` : `Unlocks at ${short(m.at)}`}</p>
                    <p className="rw-card__name">{m.label}</p>
                    <p className="rw-card__blurb">{m.blurb}</p>
                    <div className="rw-card__act">
                      {open ? (
                        action(m, open)
                      ) : (
                        <div className="flex w-full items-center gap-2">
                          <span className="ec-meter flex-1" role="progressbar" aria-label={`${m.label}: ${Math.round(share * 100)}%`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
                            <i className="mo-grow" style={{ width: `${share * 100}%` }} />
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{Math.round(share * 100)}%</span>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <section aria-labelledby="rw-pen-title" className="rw-wall">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="ec-kicker">Club pennants</p>
            <h3 id="rw-pen-title" className="font-display text-2xl font-extrabold uppercase">
              Pennant wall
            </h3>
          </div>
          <span className="font-mono text-sm tabular-nums text-muted-foreground">
            <b className="text-foreground">{doneClubs}</b> / {NFL_TEAMS.length}
          </span>
        </div>
        <ul className="rw-wall__grid">
          {wall.map((w) => (
            <li key={w.team.id} className={cn('rw-wall__item', w.done && 'is-done')}>
              <Pennant club={w.team.name} locked={!w.done} />
              <span className="rw-wall__n">{w.total ? `${w.have}/${w.total}` : '–'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
};

export default Milestones;
