import { TAB_ROOT_EVENT, requestSection } from '@/utils/sectionLink';
import { goSeasonSection, paneOfSection } from '@/utils/seasonLink';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { NowPlayingStrip } from '@/components/nowplaying/NowPlaying';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Building2,
  Flag,
  CalendarRange,
  ChartScatter,
  Crown,
  Gamepad2,
  Gauge,
  GraduationCap,
  Gem,
  Hourglass,
  Landmark,
  Layers,
  Briefcase,
  MoreHorizontal,
  Package,
  Radar,
  House,
  Radio,
  Shield,
  Sparkles,
  Star,
  Swords,
  TrendingUp,
  Trophy,
  Users,
  ClipboardList,
  type LucideIcon,
  Newspaper,
  Search,
  Settings,
  ChevronLeft,
  Check,
  Vibrate,
  MousePointerClick,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { setHaptics, tick, useHaptics } from '@/utils/haptics';
import { setPerfSetting, suggestLite, usePerfMode, type PerfSetting } from '@/hooks/usePerfMode';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { canGoBackInApp, isKnownTab, type Route, type StatsSub } from '@/components/stats/hub/hashRoute';
import { IS_NFL, NFL_HIDDEN_TABS, NFL_ONLY_TABS } from '@/config/edition';
import { reducedMotion } from '@/utils/motion';
import { isLite } from '@/hooks/usePerfMode';
import { openQuickSearch } from '@/utils/quickSearchEvent';
import { primeKeyboard } from '@/utils/primeKeyboard';
import { setChrome } from '@/utils/chromeFollow';
import { useNudge } from '@/utils/pickem';
import { openTapLog } from '@/utils/tapLog';
import { DOCK_CHOICES, DOCK_MAX, DOCK_MIN, resetDock, useDockTabs, writeDock, type DockTab } from '@/utils/dockTabs';

/*
 * Phone navigation (below 640px; the top nav takes over from there): a fixed bottom tab bar with the four main
 * tabs and a "More" sheet for Season, Team Lab, Timeline, Front Office and the performance-mode switch. It publishes its
 * height as --bottom-nav-h so the page, toasts and docked sheets clear it (index.css).
 *
 * Gestures (touch or pen; a mouse or keyboard gets the plain buttons):
 * - Press and slide across the bar: the tab under the finger lifts (.bnav__item[data-hover]); release switches to it.
 * - Slide onto More: its menu pops up above the bar while the finger is down; slide up onto an item and release.
 * - Hold a tab HOLD_MS: that tab's sections pop up above it (Stats sub-tabs, Collection and Hall of Fame sections).
 * - Release anywhere else cancels. A plain tap is an ordinary click (the button's own handler), as before.
 * The pointer is captured once a slide or hold begins; every rectangle is measured once (the tabs at the press, a
 * menu's items when it opens), so a move only compares numbers and sets state when the target under the finger
 * changes. The menus are a pointer shortcut (aria-hidden): keyboard and VoiceOver keep the tabs, the More sheet and
 * each page's own section links.
 */
const ALL_MAIN = [
  { value: 'games', label: 'Arcade', Icon: Gamepad2 },
  { value: 'career', label: 'Stats', Icon: BarChart3 },
  { value: 'collection', label: 'Collection', Icon: Layers },
  { value: 'hof', label: 'Hall of Fame', short: 'HOF', Icon: Crown },
] as const;
/**
 * The NFL edition's dock: Arcade, Stats, Season, News and More (College, Team Lab, Collection; owner: News in the dock). Its Hall of Fame is a
 * plain fact on the player card, so there is no HOF tab; the Season is a main tab because the NFL is read by season.
 */
const NFL_MAIN = [
  { value: 'season', label: 'Season', Icon: Radio },
  { value: 'fantasy', label: 'Fantasy', Icon: ClipboardList },
  { value: 'career', label: 'Stats', Icon: BarChart3 },
  { value: 'games', label: 'Arcade', Icon: Gamepad2 },
  { value: 'news', label: 'News', Icon: Newspaper },
] as const;
type Tab = { value: string; label: string; short?: string; Icon: LucideIcon };
const STATIC_MAIN: readonly Tab[] = IS_NFL ? NFL_MAIN : ALL_MAIN;
/** The pages the NFL dock can hold (Settings › Dock), with the line the More sheet shows under each */
const NFL_PAGES: Record<DockTab, Tab & { blurb: string }> = {
  season: { value: 'season', label: 'Season', Icon: Radio, blurb: 'Scores, standings, leaders and the playoff race' },
  career: { value: 'career', label: 'Stats', Icon: BarChart3, blurb: 'Players, teams, graphs, head-to-head' },
  games: { value: 'games', label: 'Arcade', Icon: Gamepad2, blurb: 'Daily games and the cabinet' },
  news: { value: 'news', label: 'News', Icon: Newspaper, blurb: 'Live NFL headlines and video from ESPN' },
  fantasy: { value: 'fantasy', label: 'Fantasy', Icon: ClipboardList, blurb: 'Lineups, start / sit, head-to-head and trades' },
  college: { value: 'college', label: 'College', Icon: GraduationCap, blurb: 'Draft boards, schools and the projected order' },
  lab: { value: 'lab', label: 'Team Lab', Icon: Users, blurb: 'Build a lineup and get a scouting report' },
  collection: { value: 'collection', label: 'Collection', Icon: Layers, blurb: 'Packs, your binder and the card market' },
};
const NFL_CHOICES = DOCK_CHOICES.filter((v) => v !== 'college' || isKnownTab('college'));
/**
 * Each tab's own colour (owner: "everything is green and yellow which is kinda odd so maybe diff colors for each"): the
 * pill under the current tab, the lifted puck and finger bubble while sliding, and that tab's hold menu wear it. The
 * More menu's items each wear their own page's colour.
 */
const TAB_COLOR: Record<string, string> = {
  games: '#ff5d6c',
  career: '#4fb3ff',
  collection: '#b58cff',
  hof: '#f1c35c',
  more: '#3fd0b4',
  season: '#ff9a3c',
  lab: '#5fd28a',
  fantasy: '#ffd23f',
  college: '#e8794a',
  timeline: '#4fb3ff',
  news: '#4fb3ff',
  office: '#f1c35c',
};
const colorOf = (id: string | null | undefined) => (id && TAB_COLOR[id]) || '#f1c35c';
const ALL_MORE = [
  { value: 'season', label: 'Season', blurb: 'Live standings, leaders and the award race', Icon: Radio },
  { value: 'college', label: 'College', blurb: 'Draft boards, schools and the projected order', Icon: GraduationCap },
  { value: 'lab', label: 'Team Lab', blurb: 'Build a lineup and get a scouting report', Icon: Users },
  { value: 'fantasy', label: 'Fantasy', blurb: 'Lineups, start / sit, head-to-head and trades', Icon: ClipboardList },
  { value: 'timeline', label: 'Timeline', blurb: 'Eras, storylines and what changed', Icon: CalendarRange },
  { value: 'news', label: 'News', blurb: "Live NFL headlines and video from ESPN", Icon: Newspaper },
  { value: 'office', label: 'Front Office', blurb: "The coach's record, seasons and rivals", Icon: Briefcase },
  { value: 'collection', label: 'Collection', blurb: 'Packs, your binder and the card market', Icon: Layers },
] as const;
const STATIC_MORE = ALL_MORE.filter(
  (m) => !(IS_NFL && (m.value === 'season' || m.value === 'news' || m.value === 'fantasy')) && (IS_NFL || m.value !== 'collection') && (IS_NFL ? !NFL_HIDDEN_TABS.includes(m.value) : !NFL_ONLY_TABS.includes(m.value)) && (m.value !== 'college' || (IS_NFL && isKnownTab('college'))),
);

interface Section {
  id: string;
  label: string;
  Icon: LucideIcon;
  /** Stats sub-tab to open */
  sub?: StatsSub;
  /** Element id to scroll to on the tab's page */
  anchor?: string;
  /** A page section to open (Fantasy's routed sub-pages, News sections, Arcade games) */
  section?: string;
}
/** Hold-a-tab sections (the Arcade has no fixed sections: its games are one page) */
const SECTIONS: Record<string, { title: string; items: Section[] }> = {
  career: {
    title: 'Stats',
    items: [
      { id: 'home', label: 'Home', Icon: House, sub: 'home' },
      { id: 'teams', label: 'Teams', Icon: Building2, sub: 'teams' },
      { id: 'graphs', label: 'Graphs', Icon: ChartScatter, sub: 'graphs' },
      { id: 'h2h', label: 'Head-to-Head', Icon: Swords, sub: 'h2h' },
      { id: 'deepdive', label: 'Deep Dive', Icon: Radar, sub: 'deepdive' },
      ...(IS_NFL ? [] : [{ id: 'clock', label: 'The Clock', Icon: Hourglass, sub: 'clock' as const }]),
    ],
  },
  collection: {
    title: 'Collection',
    items: [
      { id: 'packs', label: 'Packs', Icon: Package, anchor: 'col-title' },
      { id: 'best', label: 'Best pulls', Icon: Sparkles, anchor: 'col-best' },
      { id: 'market', label: 'Market', Icon: TrendingUp, anchor: 'col-market' },
      { id: 'exchange', label: 'Exchange', Icon: ArrowLeftRight, anchor: 'col-exchange' },
      { id: 'binder', label: 'Binder', Icon: BookOpen, anchor: 'col-binder' },
    ],
  },
  season: {
    title: 'Season',
    items: [
      { id: 'scores', label: 'Scores', Icon: Flag, anchor: 'scores' },
      { id: 'standings', label: 'Table', Icon: Layers, anchor: 'season-standings' },
      { id: 'leaders', label: 'Leaders', Icon: Star, anchor: 'season-leaders' },
      { id: 'playoffs', label: 'Playoffs', Icon: Trophy, anchor: 'season-bracket' },
      { id: 'power', label: 'Power', Icon: TrendingUp, anchor: 'season-power' },
    ],
  },
  hof: {
    title: 'Hall of Fame',
    items: [
      { id: 'class', label: 'Newest class', Icon: Star, anchor: 'hof-class-title' },
      { id: 'legends', label: "Legends' Row", Icon: Crown, anchor: 'hof-legends-title' },
      { id: 'gallery', label: 'Every bust', Icon: Landmark, anchor: 'hof-gallery-title' },
      { id: 'ballot', label: 'The ballot', Icon: Gem, anchor: 'hof-ballot-title' },
      { id: 'future', label: 'Future HOF', Icon: TrendingUp, anchor: 'hof-future-title' },
      { id: 'rafters', label: 'The Rafters', Icon: Flag, anchor: 'hof-rafters-title' },
      { id: 'rings', label: 'Rings of Honor', Icon: Shield, anchor: 'hof-rings-title' },
    ],
  },
};

// Every main tab gets a hold menu (owner: "arcade, news, fantasy etc don't have this popup of separate items")
if (IS_NFL) {
  Object.assign(SECTIONS, {
    fantasy: {
      title: 'Fantasy',
      items: [
        { id: 'trade', label: 'Trade', Icon: ArrowLeftRight, section: 'trade' },
        { id: 'lineup', label: 'Lineup', Icon: Users, section: 'lineup' },
        { id: 'startsit', label: 'Start / Sit', Icon: Star, section: 'startsit' },
        { id: 'h2h', label: 'Head-to-Head', Icon: Swords, section: 'h2h' },
      ],
    },
    news: {
      title: 'News',
      items: [
        { id: 'all', label: 'All', Icon: Newspaper, section: 'all' },
        { id: 'recap', label: 'Recaps', Icon: Flag, section: 'recap' },
        { id: 'trade', label: 'Moves', Icon: ArrowLeftRight, section: 'trade' },
        { id: 'injury', label: 'Injuries', Icon: Shield, section: 'injury' },
        { id: 'video', label: 'Video', Icon: Sparkles, section: 'video' },
      ],
    },
    games: {
      title: 'Arcade',
      items: [
        { id: 'perfect', label: 'Go 18–0', Icon: Trophy, section: 'perfect' },
        { id: 'hol', label: 'Higher or Lower', Icon: TrendingUp, section: 'hol' },
        { id: 'legend', label: 'Guess the Legend', Icon: Crown, section: 'legend' },
        { id: 'grid', label: 'League Grid', Icon: Layers, section: 'grid' },
        { id: 'rank', label: 'Blind Rank', Icon: Gem, section: 'rank' },
        { id: 'imposter', label: 'Imposter', Icon: Users, section: 'imposter' },
      ],
    },
  });
}
if (IS_NFL) delete (SECTIONS as Record<string, unknown>).hof;
else delete (SECTIONS as Record<string, unknown>).season;

const HOLD_MS = 500;
/** A menu item is never chosen by a release this soon after the menu appeared (a lifted finger is not a choice) */
const MENU_GRACE_MS = 150;
/** ...nor unless the finger has travelled this far since the menu appeared (a deliberate slide onto the item), px */
const MENU_TRAVEL = 24;
/** Space between a menu and the bar (px); index.css .bnav-pop uses the same */
const MENU_GAP = 12;
/** Movement before a press becomes a slide (px) */
const SLOP = 10;
/** The pill's liquid stretch (owner: "A · Liquid stretch"): the leading edge leaves first, the back edge catches up */
const PILL_MS = 380;
const PILL_EASE = 'cubic-bezier(.32,.72,0,1)';
/** The finger bubble's rubber band past the first or last tab: resistance approaches RUBBER_DIM px, never a dead stop */
const RUBBER_DIM = 40;
const rubber = (over: number) => (1 - 1 / ((over * 0.55) / RUBBER_DIM + 1)) * RUBBER_DIM;

type Menu = { kind: 'more' } | { kind: 'sections'; tab: string };
/** A menu on screen: which, and the centre of its tab (px), where it is anchored */
type Shown = Menu & { cx: number };
type Rect = { l: number; r: number; t: number; b: number };

/** Settings: haptics on or off (default on). utils/haptics.ts; the choice is kept with the other display preferences. */
const HapticsRow = () => {
  const on = useHaptics();
  return (
    <div className="rounded-lg border border-line/70 p-3">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <Vibrate className={cn('h-5 w-5', on ? 'text-turf' : 'text-muted-foreground')} aria-hidden="true" />
        Haptics
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">A light tap on every button, tab and swipe.</p>
      <div role="group" aria-label="Haptics" className="mt-2 grid grid-cols-2 gap-1.5">
        {([true, false] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={on === v}
            onClick={() => setHaptics(v)}
            className={cn('h-11 rounded-md border text-sm font-semibold', on === v ? 'border-gold bg-gold text-night' : 'border-line bg-night/60 text-secondary-foreground')}
          >
            {v ? 'On' : 'Off'}
          </button>
        ))}
      </div>
    </div>
  );
};

const PerfRow = () => {
  const { setting, lite } = usePerfMode();
  const opts: { v: PerfSetting; label: string }[] = [
    { v: 'auto', label: `Auto (${suggestLite() ? 'on' : 'off'})` },
    { v: 'on', label: 'On' },
    { v: 'off', label: 'Off' },
  ];
  return (
    <div className="rounded-lg border border-line/70 p-3">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        <Gauge className={cn('h-5 w-5', lite ? 'text-turf' : 'text-muted-foreground')} aria-hidden="true" />
        Performance mode
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">Trims shimmer, glare and walkouts. On also cuts motion.</p>
      <div role="group" aria-label="Performance mode" className="mt-2 grid grid-cols-3 gap-1.5">
        {opts.map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={setting === o.v}
            onClick={() => { tick(); setPerfSetting(o.v); }}
            className={cn(
              'h-11 rounded-md border text-sm font-semibold',
              setting === o.v ? 'border-gold bg-gold text-night' : 'border-line bg-night/60 text-secondary-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
};

/**
 * Settings (More › Settings, NFL): which pages sit in the dock (DOCK_MIN to DOCK_MAX, the rest under More, in the
 * order shown) and performance mode.
 */
const SettingsView = ({ dock, onBack }: { dock: DockTab[]; onBack: () => void }) => {
  const toggle = (v: DockTab) => {
    if (dock.includes(v)) {
      if (dock.length > DOCK_MIN) writeDock(dock.filter((x) => x !== v));
    } else if (dock.length < DOCK_MAX) writeDock(NFL_CHOICES.filter((x) => x === v || dock.includes(x)));
  };
  const full = dock.length >= DOCK_MAX;
  return (
    <>
      <SheetTitle className="flex min-h-[44px] items-center gap-1 pr-14 font-display text-xl font-extrabold uppercase italic">
        <button type="button" onClick={onBack} aria-label="Back to More" className="-ml-2 grid h-11 w-11 place-items-center rounded-full text-gold">
          <ChevronLeft className="h-6 w-6" aria-hidden="true" />
        </button>
        Settings
      </SheetTitle>
      <SheetDescription className="sr-only">Choose the pages in your dock and the performance mode</SheetDescription>
      <div className="mt-2 rounded-lg border border-line/70 p-3">
        <p className="flex items-center justify-between gap-2 text-[15px] font-semibold">
          <span>Dock</span>
          <span className="font-pixel text-[9px] uppercase text-muted-foreground">
            {dock.length} of {DOCK_MAX}
          </span>
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">Pick up to {DOCK_MAX}. The rest live under More.</p>
        <ul className="mt-2 grid grid-cols-2 gap-1.5">
          {NFL_CHOICES.map((v) => {
            const { label, Icon } = NFL_PAGES[v];
            const on = dock.includes(v);
            const locked = (on && dock.length <= DOCK_MIN) || (!on && full);
            return (
              <li key={v}>
                <button
                  type="button"
                  aria-pressed={on}
                  disabled={locked && !on}
                  onClick={() => toggle(v)}
                  className={cn(
                    'flex h-12 w-full items-center gap-2 rounded-md border px-2.5 text-left text-sm font-semibold',
                    on ? 'border-gold bg-gold/15 text-foreground' : 'border-line bg-night/60 text-secondary-foreground',
                    !on && full && 'opacity-45',
                  )}
                >
                  <Icon className={cn('h-5 w-5 shrink-0', on ? 'text-gold' : 'text-muted-foreground')} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {on && <Check className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={resetDock} className="mt-2 h-10 text-xs font-semibold text-muted-foreground">
          Reset to Season, Stats, Arcade, News
        </button>
      </div>
      <div className="mt-3 space-y-3">
        <PerfRow />
        <HapticsRow />
      </div>
    </>
  );
};

/** Scroll to a section once its page has rendered it (a tab switch renders as a transition, lazily) */
const scrollToSection = (id: string) => {
  const t0 = performance.now();
  const tick = () => {
    const el = document.getElementById(id);
    if (!el) {
      if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
      return;
    }
    // One read: where it is, less the sticky header
    const header = parseFloat(document.documentElement.style.getPropertyValue('--site-header-h')) || 56;
    const y = el.getBoundingClientRect().top + window.scrollY - header - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  requestAnimationFrame(tick);
};

const useLinger = <T,>(v: T | null, ms: number): [T | null, boolean] => {
  const [kept, setKept] = useState<T | null>(v);
  useEffect(() => {
    if (v) return setKept(v);
    const t = window.setTimeout(() => setKept(null), ms);
    return () => window.clearTimeout(t);
  }, [v, ms]);
  return [v ?? kept, !v && !!kept];
};

/** The bubble's resting left when centred on the first (0) or last (1) tab: the dock pads 4px and the bubble is one tab + 12px wide */
const bubbleEdge = (b: HTMLElement, dockW: number, end: 0 | 1) => {
  const tab = b.offsetWidth - 12;
  return (end ? dockW - 4 - tab / 2 : 4 + tab / 2) - b.offsetWidth / 2;
};

const BottomNav = ({ activeTab, detour, onTabChange, onRoute }: { activeTab: string; detour?: boolean; onTabChange: (tab: string) => void; onRoute?: (to: Route) => void }) => {
  const ref = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState(false);
  // Gesture state the bar draws: what is under the finger, and which menu is up
  const [hover, setHover] = useState<string | null>(null);
  const [menu, setMenu] = useState<Shown | null>(null);
  // the hold menu leaves with a short fade and drop instead of vanishing (it lingers 140 ms after the finger lifts)
  const [menuShown, menuClosing] = useLinger(menu, 140);
  const [settings, setSettings] = useState(false);
  const dock = useDockTabs();
  const pickDot = !!useNudge();
  const MAIN: readonly Tab[] = useMemo(() => (IS_NFL ? dock.map((v) => NFL_PAGES[v]) : STATIC_MAIN), [dock]);
  const MORE: readonly (Tab & { blurb: string })[] = useMemo(
    () => (IS_NFL ? NFL_CHOICES.filter((v) => !dock.includes(v)).map((v) => NFL_PAGES[v]) : STATIC_MORE),
    [dock],
  );
  const inMore = MORE.find((m) => m.value === activeTab);

  // Publish the bar's height (0 when hidden above the phone breakpoint)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    // Written only when it changes: a custom property on the root restyles the whole page
    let last = '';
    const set = () => {
      const v = `${el.offsetHeight}px`;
      if (v !== last) root.style.setProperty('--bottom-nav-h', (last = v));
    };
    set();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(set) : null;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--bottom-nav-h');
    };
  }, []);

  // Re-tapping the active tab (UX audit 2.6, the iOS convention): the first tap scrolls to the top; a second tap within
  // 2 s, or a tap while already at the top, goes back to the section's root (Stats › Home, the Arcade's cabinet list)
  const lastTap = useRef({ tab: '', t: 0 });
  const toRoot = (tab: string) => {
    if (onRoute) onRoute(tab === 'career' ? { tab: 'career', sub: 'home' } : { tab });
    window.dispatchEvent(new CustomEvent(TAB_ROOT_EVENT, { detail: tab }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const go = (tab: string) => {
    setMore(false);
    // on a game opened from this tab: back to where it was (its view, year and scroll), else to the tab
    if (detour && tab === activeTab) {
      if (canGoBackInApp()) window.history.back();
      else onTabChange(tab);
      return;
    }
    if (tab !== activeTab) {
      lastTap.current = { tab: '', t: 0 };
      onTabChange(tab);
      return;
    }
    const now = Date.now();
    const again = lastTap.current.tab === tab && now - lastTap.current.t < 2000;
    lastTap.current = { tab, t: now };
    if (again || window.scrollY <= 4) toRoot(tab);
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goSection = (tab: string, s: Section) => {
    if (s.section) {
      if (tab === 'fantasy' && onRoute) onRoute({ tab: 'fantasy', section: s.section });
      else {
        if (tab !== activeTab) onTabChange(tab);
        requestSection(tab, s.section);
      }
      return;
    }
    if (s.sub) {
      if (onRoute) onRoute({ tab: 'career', sub: s.sub });
      else onTabChange(tab);
      return;
    }
    if (tab !== activeTab) onTabChange(tab);
    if (s.anchor) {
      if (tab === 'season' && paneOfSection(s.anchor)) goSeasonSection(s.anchor);
      else scrollToSection(s.anchor);
    }
  };

  // The pill's liquid stretch. Every way the tab changes (tap, slide release, Back, programmatic) ends in a new
  // activeIdx, so this one effect animates them all; the resting place stays the CSS transform from --ai, so first
  // paint, resize and rotation put it down without animating. A new change starts from where the pill is right now.
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const activeIdx = inMore ? MAIN.length : Math.max(0, MAIN.findIndex((m) => m.value === activeTab));
  const lastPill = useRef({ idx: activeIdx, nt: MAIN.length + 1 });
  useLayoutEffect(() => {
    const pill = pillRef.current;
    const dock = dockRef.current;
    const prev = lastPill.current;
    const nt = MAIN.length + 1;
    lastPill.current = { idx: activeIdx, nt };
    if (!pill || !dock || prev.idx === activeIdx) return;
    if (prev.nt !== nt || reducedMotion() || !dock.clientWidth || typeof pill.animate !== 'function') {
      pill.getAnimations().forEach((a) => a.cancel());
      return;
    }
    const w = (dock.clientWidth - 8) / nt;
    // Where it is now: mid-flight, what the running stretch shows (it overrides the new --ai); at rest, the old tab (by
    // now the style already holds the new one)
    let fromL = prev.idx * w;
    let fromW = w;
    if (pill.getAnimations().length) {
      fromL = pill.getBoundingClientRect().left - dock.getBoundingClientRect().left - 4;
      fromW = pill.getBoundingClientRect().width;
    }
    pill.getAnimations().forEach((a) => a.cancel());
    const toL = activeIdx * w;
    const at = (l: number) => `translate3d(${l}px, 0, 0)`;
    const opts = { duration: PILL_MS, easing: PILL_EASE };
    if (isLite()) {
      // Lite mode: a plain slide, transform only
      pill.animate([{ transform: at(fromL), width: `${fromW}px` }, { transform: at(toL), width: `${w}px` }], opts);
      return;
    }
    const right = toL > fromL;
    const midL = right ? fromL + (toL - fromL) * 0.12 : toL;
    const midW = right ? toL + w - midL : fromL + fromW - toL - (fromL + fromW - (toL + w)) * 0.12;
    pill.animate(
      [
        { transform: at(fromL), width: `${fromW}px`, top: '6px', bottom: '6px' },
        { transform: at(midL), width: `${midW}px`, top: '9px', bottom: '9px', offset: 0.45 },
        { transform: at(toL), width: `${w}px`, top: '6px', bottom: '6px' },
      ],
      opts,
    );
  }, [activeIdx, MAIN.length]);
  // A resize or rotation mid-slide: the stretch's pixel stops are stale, so drop it and let the CSS place the pill
  useEffect(() => {
    const stop = () => pillRef.current?.getAnimations().forEach((a) => a.cancel());
    window.addEventListener('resize', stop);
    return () => window.removeEventListener('resize', stop);
  }, []);

  // ---------- Gestures ----------
  const g = useRef({
    id: -1,
    sx: 0,
    sy: 0,
    sliding: false,
    tabs: [] as Rect[],
    barTop: 0,
    items: [] as { id: string; r: Rect }[],
    hover: null as string | null,
    menu: null as Menu | null,
    hold: 0,
    suppressClick: false,
    menuAt: 0,
    mx: 0,
    my: 0,
    ox: 0,
    oy: 0,
    travel: 0,
    bx: 0,
    bo: false,
  });
  const tabIds = [...MAIN.map((m) => m.value), 'more'] as string[];

  const setHoverIf = (h: string | null) => {
    if (g.current.hover === h) return;
    g.current.hover = h;
    if (h?.startsWith('tab:')) ref.current?.style.setProperty('--hc', colorOf(h.slice(4)));
    setHover(h);
  };
  const openMenu = (m: Menu | null) => {
    const cur = g.current.menu;
    if (cur === m || (cur && m && cur.kind === m.kind && (cur.kind === 'more' || (m.kind === 'sections' && cur.tab === m.tab)))) return;
    g.current.menu = m;
    g.current.items = [];
    g.current.menuAt = m ? Date.now() : 0;
    g.current.ox = g.current.mx;
    g.current.oy = g.current.my;
    g.current.travel = 0;
    const r = m ? g.current.tabs[m.kind === 'more' ? tabIds.length - 1 : tabIds.indexOf(m.tab)] : undefined;
    setMenu(m ? { ...m, cx: r ? (r.l + r.r) / 2 : window.innerWidth / 2 } : null);
  };
  const clearHold = () => {
    if (g.current.hold) window.clearTimeout(g.current.hold);
    g.current.hold = 0;
  };
  const capture = () => {
    const ul = listRef.current;
    try {
      if (ul && g.current.id >= 0 && !ul.hasPointerCapture(g.current.id)) ul.setPointerCapture(g.current.id);
    } catch {
      /* the pointer is gone */
    }
  };
  // Holding still on a tab with sections (or on More) pops its menu
  const armHold = (tab: string | null) => {
    clearHold();
    if (!tab || (!SECTIONS[tab] && tab !== 'more')) return;
    g.current.hold = window.setTimeout(() => {
      g.current.hold = 0;
      g.current.sliding = true;
      capture();
      setHoverIf(`tab:${tab}`);
      openMenu(tab === 'more' ? { kind: 'more' } : { kind: 'sections', tab });
    }, HOLD_MS);
  };
  const reset = () => {
    clearHold();
    const b = bubbleRef.current;
    if (b) {
      // Let go past an end: the bubble springs back to the tab as it fades (not a snap)
      const dw = dockRef.current?.clientWidth ?? 0;
      if (b.dataset.on !== undefined && g.current.bo && dw && !reducedMotion()) {
        const from = g.current.bx;
        const to = Math.min(Math.max(from, bubbleEdge(b, dw, 0)), bubbleEdge(b, dw, 1));
        b.style.transitionDelay = '160ms';
        b.style.transform = `translate3d(${to}px, 0, 0) scale(1)`;
        b.animate([{ transform: `translate3d(${from}px, 0, 0) scale(1)` }, { transform: `translate3d(${to}px, 0, 0) scale(1)` }], { duration: 320, easing: PILL_EASE });
      }
      g.current.bo = false;
      delete b.dataset.on;
    }
    g.current.id = -1;
    g.current.sliding = false;
    setHoverIf(null);
    openMenu(null);
  };

  // A menu's items are measured once, when it has rendered: from layout offsets (its pop-in scale must not skew them),
  // the box being fixed MENU_GAP above the bar
  useLayoutEffect(() => {
    if (!menu) return;
    const box = menuRef.current;
    if (!box) return;
    const top = g.current.barTop - MENU_GAP - box.offsetHeight;
    const l = box.offsetLeft - 10;
    const r = box.offsetLeft + box.offsetWidth + 10;
    g.current.items = Array.from(box.querySelectorAll<HTMLElement>('[data-target]')).map((el) => {
      let y = el.offsetTop;
      for (let p = el.offsetParent as HTMLElement | null; p && p !== box; p = p.offsetParent as HTMLElement | null) y += p.offsetTop;
      return { id: el.dataset.target!, r: { l, r, t: top + y - 2, b: top + y + el.offsetHeight + 2 } };
    });
  }, [menu]);

  const hitTest = (x: number, y: number): string | null => {
    const s = g.current;
    for (const it of s.items) if (x >= it.r.l && x <= it.r.r && y >= it.r.t && y <= it.r.b) return it.id;
    if (y >= s.barTop - 6) {
      const i = s.tabs.findIndex((r) => x >= r.l && x < r.r);
      if (i >= 0) return `tab:${tabIds[i]}`;
    }
    return null;
  };

  const onPointerDown = (e: RPointerEvent<HTMLUListElement>) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || e.button !== 0) return;
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (!btn) return;
    const s = g.current;
    s.id = e.pointerId;
    s.sx = e.clientX;
    s.sy = e.clientY;
    s.mx = e.clientX;
    s.my = e.clientY;
    s.sliding = false;
    s.suppressClick = false;
    // One measure per press
    const lis = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    s.tabs = lis.map((li) => {
      const r = li.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    });
    s.barTop = s.tabs[0]?.t ?? window.innerHeight - 60;
    armHold(btn.dataset.tab!);
  };

  // The bubble under the finger: moved straight from pointer events (no React state), shown while sliding along the bar
  const moveBubble = (x: number, y: number) => {
    const b = bubbleRef.current;
    if (!b) return;
    const onBar = y >= g.current.barTop - 6;
    if (!onBar) {
      delete b.dataset.on;
      return;
    }
    const dr = dockRef.current?.getBoundingClientRect();
    const navLeft = dr?.left ?? 0;
    let l = x - navLeft - b.offsetWidth / 2;
    // Past the first or last tab the bubble follows with resistance instead of running on beside the finger
    if (dr) {
      const lo = bubbleEdge(b, dr.width, 0);
      const hi = bubbleEdge(b, dr.width, 1);
      const was = l;
      if (l < lo) l = lo - rubber(lo - l);
      else if (l > hi) l = hi + rubber(l - hi);
      g.current.bo = l !== was;
    }
    g.current.bx = l;
    b.style.transitionDelay = '';
    b.style.transform = `translate3d(${l}px, 0, 0) scale(1)`;
    b.dataset.on = '';
  };

  const onPointerMove = (e: RPointerEvent<HTMLUListElement>) => {
    const s = g.current;
    if (e.pointerId !== s.id) return;
    s.mx = e.clientX;
    s.my = e.clientY;
    if (s.menu) s.travel = Math.max(s.travel, Math.hypot(e.clientX - s.ox, e.clientY - s.oy));
    if (!s.sliding) {
      if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) < SLOP) return;
      s.sliding = true;
      capture();
    }
    moveBubble(e.clientX, e.clientY);
    const h = hitTest(e.clientX, e.clientY);
    if (h === s.hover) return;
    if (h?.startsWith('tab:')) {
      const tab = h.slice(4);
      if (tab === 'more') {
        clearHold();
        openMenu({ kind: 'more' });
      } else {
        // A different tab: its menu (if any) needs its own hold
        if (s.menu && !(s.menu.kind === 'sections' && s.menu.tab === tab)) openMenu(null);
        armHold(tab);
      }
    } else if (!h) clearHold();
    setHoverIf(h);
  };

  const onPointerUp = (e: RPointerEvent<HTMLUListElement>) => {
    const s = g.current;
    if (e.pointerId !== s.id) return;
    clearHold();
    if (!s.sliding) {
      // A plain tap: the button's own click does the rest
      s.id = -1;
      return;
    }
    s.suppressClick = true;
    window.setTimeout(() => {
      s.suppressClick = false;
    }, 0);
    // Where the finger ended is where the last move left it (a lift's own jitter is not a slide); a menu item counts
    // only after the menu has been up MENU_GRACE_MS and the finger travelled MENU_TRAVEL px since it appeared
    let h = hitTest(s.mx, s.my);
    const m = s.menu;
    const deliberate = !!m && Date.now() - s.menuAt >= MENU_GRACE_MS && s.travel >= MENU_TRAVEL;
    if (h && !h.startsWith('tab:') && !deliberate) h = null;
    reset();
    if (!h) return;
    const [kind, a, b] = h.split(':');
    if (kind === 'tab') {
      if (a === 'more') setMore(true);
      else go(a);
    } else if (kind === 'more') go(a);
    else if (kind === 'sec' && m?.kind === 'sections') {
      const sec = SECTIONS[a]?.items.find((x) => x.id === b);
      if (sec) goSection(a, sec);
    }
  };

  const onClickGuard = (fn: () => void) => () => {
    if (g.current.suppressClick) return;
    fn();
  };

  useEffect(() => () => clearHold(), []);

  // The menu: over its tab (sections) or the More tab, kept inside the screen
  const MENU_W = 228;
  const vw = typeof window === 'undefined' ? 390 : window.innerWidth;
  const menuLeft = menuShown ? Math.min(vw - MENU_W - 10, Math.max(10, menuShown.cx - MENU_W / 2)) : 10;
  const caretX = menuShown ? menuShown.cx - menuLeft : MENU_W / 2;
  const items =
    menuShown?.kind === 'more'
      ? MORE.map((m) => ({ target: `more:${m.value}`, label: m.label, Icon: m.Icon, on: activeTab === m.value, color: colorOf(m.value) }))
      : menuShown?.kind === 'sections'
        ? SECTIONS[menuShown.tab].items.map((s) => ({ target: `sec:${menuShown.tab}:${s.id}`, label: s.label, Icon: s.Icon, on: false, color: colorOf(menuShown.tab) }))
        : [];
  const menuTitle = menuShown?.kind === 'more' ? 'More' : menuShown ? SECTIONS[menuShown.tab].title : '';
  const menuVars = {
    left: menuLeft,
    width: MENU_W,
    bottom: `calc(var(--bottom-nav-h, 0px) + ${MENU_GAP}px)`,
    '--bn-caret': `${caretX}px`,
    '--mc': colorOf(menuShown?.kind === 'more' ? 'more' : menuShown?.tab),
    '--mc2': colorOf(menuShown?.kind === 'more' ? 'more' : menuShown?.tab),
  } as CSSProperties;

  const activeColor = colorOf(inMore ? inMore.value : activeTab);
  return (
    <>
      {/* While the bar is tucked: a tap at the bottom edge brings it back instead of reaching the page underneath */}
      <div
        className="bnav-reveal sm:hidden"
        aria-hidden="true"
        onPointerDown={(e) => {
          e.preventDefault();
          setChrome(null);
        }}
      />
      <nav ref={ref} aria-label="Primary" className="bnav sm:hidden" data-gesture={hover ? 'true' : undefined}>
        {/* What is playing on Spotify rides above the dock and tucks away with it */}
        <NowPlayingStrip />
        {/* The dock: a floating capsule in the widget's gold rim; the pill under the current tab slides between tabs */}
        <div className="bnav__row">
        <div ref={dockRef} className="bnav__dock" style={{ '--ai': activeIdx, '--nt': MAIN.length + 1, '--ac': activeColor } as CSSProperties}>
        <span ref={pillRef} className="bnav__pill" aria-hidden="true" />
        <span ref={bubbleRef} className="bnav__bubble" aria-hidden="true" />
        <ul
          ref={listRef}
          className="grid" style={{ gridTemplateColumns: `repeat(${MAIN.length + 1}, minmax(0, 1fr))` }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={reset}
          onContextMenu={(e) => e.preventDefault()}
        >
          {MAIN.map(({ value, label, Icon, ...rest }) => {
            const on = activeTab === value;
            return (
              <li key={value}>
                <button
                  type="button"
                  data-tab={value}
                  onClick={onClickGuard(() => go(value))}
                  aria-current={on ? 'page' : undefined}
                  aria-label={label}
                  className="bnav__item"
                  style={{ '--tc': colorOf(value) } as CSSProperties}
                  data-on={on}
                  data-hover={hover === `tab:${value}` || undefined}
                  data-anchor={(menu?.kind === 'sections' && menu.tab === value) || undefined}
                >
                  <span className="bnav__puck" aria-hidden="true">
                    <Icon className="h-[22px] w-[22px]" />
                  </span>
                  <span className="bnav__label">{'short' in rest ? rest.short : label}</span>
                  {IS_NFL && value === 'season' && pickDot && <i className="bnav__dot" aria-label="Unpicked games soon" />}
                </button>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              data-tab="more"
              onClick={onClickGuard(() => setMore(true))}
              aria-haspopup="dialog"
              aria-expanded={more}
              aria-current={inMore ? 'page' : undefined}
              aria-label={inMore ? `More, on ${inMore.label}` : 'More'}
              className="bnav__item"
              style={{ '--tc': colorOf(inMore ? inMore.value : 'more') } as CSSProperties}
              data-on={!!inMore}
              data-hover={hover === 'tab:more' || undefined}
              data-anchor={menu?.kind === 'more' || undefined}
            >
              {/* UX audit 4.5 B (owner: "the more should always stay more with a little label"): the tab keeps its
                  name and icon; a small tag says which More page is open */}
              {inMore && <span className="bnav__tag" aria-hidden="true">{inMore.label.replace('Front Office', 'Office')}</span>}
              <span className="bnav__puck" aria-hidden="true">
                <MoreHorizontal className="h-[22px] w-[22px]" />
              </span>
              <span className="bnav__label">More</span>
            </button>
          </li>
        </ul>
        </div>
        {/* Search, in thumb reach at the dock's right (owner: "a more boxy dock … with the search bar in the bottom right");
            the stand-in focus inside the tap lets iOS raise the keyboard for the sheet */}
        <button
          type="button"
          className="bnav__search"
          aria-label={IS_NFL ? 'Search players, clubs, games, colleges' : 'Search players, clubs, nicknames'}
          onClick={() => {
            primeKeyboard();
            openQuickSearch();
          }}
        >
          <Search className="h-[22px] w-[22px]" aria-hidden="true" />
          <span className="bnav__label">Search</span>
        </button>
        </div>
      </nav>

      {menuShown && (
        <div ref={menuRef} className="bnav-pop sm:hidden" data-closing={menuClosing || undefined} style={menuVars} aria-hidden="true" data-reduced={reducedMotion() || undefined}>
          <p className="bnav-pop__kicker">
            <span>{menuTitle}</span>
            <span className="bnav-pop__hint">{menuShown.kind === 'more' ? 'Slide up' : 'Jump to'}</span>
          </p>
          <ul className="bnav-pop__list">
            {items.map(({ target, label, Icon, on, color }, i) => (
              <li
                key={target}
                data-target={target}
                className="bnav-pop__item"
                data-hover={hover === target || undefined}
                data-on={on || undefined}
                style={{ '--i': items.length - 1 - i, '--ic': color } as CSSProperties}
              >
                <span className="bnav-pop__icon">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="bnav-pop__label">{label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Sheet open={more} onOpenChange={(o) => (setMore(o), o || setSettings(false))}>
        <SheetContent
          side="bottom"
          onOpenAutoFocus={(e) => e.preventDefault()}
          className="rounded-t-2xl border-line bg-popover px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-6"
        >
          {settings && IS_NFL ? (
            <SettingsView dock={dock} onBack={() => setSettings(false)} />
          ) : (
            <>
          <SheetTitle className="flex min-h-[44px] items-center pr-14 font-display text-xl font-extrabold uppercase italic">More</SheetTitle>
          <SheetDescription className="sr-only">{IS_NFL ? 'College, Team Lab, Collection and settings' : 'Season, Team Lab, Timeline, Front Office and settings'}</SheetDescription>
          <ul className="mt-2 space-y-2">
            {MORE.map(({ value, label, blurb, Icon }) => (
              <li key={value}>
                <button
                  type="button"
                  onClick={() => go(value)}
                  aria-current={activeTab === value ? 'page' : undefined}
                  className={cn(
                    'flex min-h-[60px] w-full items-center gap-3 rounded-lg border px-3 text-left',
                    activeTab === value ? 'border-gold/70 bg-gold/10' : 'border-line/70 bg-night/50',
                  )}
                >
                  <Icon className="h-6 w-6 shrink-0 text-gold" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block font-display text-lg font-bold uppercase leading-tight tracking-wide">{label}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{blurb}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {IS_NFL ? (
            <button
              type="button"
              onClick={() => setSettings(true)}
              className="mt-2 flex min-h-[56px] w-full items-center gap-3 rounded-lg border border-line/70 bg-night/50 px-3 text-left"
            >
              <Settings className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block font-display text-lg font-bold uppercase leading-tight tracking-wide">Settings</span>
                <span className="block truncate text-[13px] text-muted-foreground">Your dock and performance mode</span>
              </span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => (setMore(false), window.setTimeout(openTapLog, 250))}
            className="mt-2 flex min-h-[56px] w-full items-center gap-3 rounded-lg border border-line/70 bg-night/50 px-3 text-left"
          >
            <MousePointerClick className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0">
              <span className="block font-display text-lg font-bold uppercase leading-tight tracking-wide">Tap log</span>
              <span className="block truncate text-[13px] text-muted-foreground">What you tap, on this device</span>
            </span>
          </button>
          {IS_NFL ? null : (
            <div className="mt-4 space-y-3">
              <PerfRow />
              <HapticsRow />
            </div>
          )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
};

export default memo(BottomNav);
