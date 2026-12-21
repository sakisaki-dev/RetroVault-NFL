import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Gauge, Search } from 'lucide-react';
import ScreensaverButton from './screensaver/ScreensaverButton';
import { NowPlayingPill } from './nowplaying/NowPlaying';
import { setPerfSetting, suggestLite, usePerfMode, type PerfSetting } from '@/hooks/usePerfMode';
import { cn } from '@/lib/utils';
import { openQuickSearch } from '@/utils/quickSearchEvent';
import { useLeague } from '@/context/LeagueContext';
import { useWarmPlayerSearch } from '@/utils/usePlayerSearch';
import { loadGameSprites } from '@/utils/gameSprites';
import { findNFLTeam } from '@/utils/nflTeams';
import { isHallOfFamer } from '@/config/stats';
import { useLeagueContent } from '@/utils/leagueContent';
import BrandMark from '@/components/brand/BrandMark';
import CountUp from '@/components/brand/CountUp';
import { reducedMotion } from '@/utils/motion';
import { usePhone } from '@/hooks/usePhone';

interface HeaderProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

import { buildHash, isKnownTab } from '@/components/stats/hub/hashRoute';
import { IS_NFL, NFL_HIDDEN_TABS, NFL_ONLY_TABS } from '@/config/edition';
import { useNudge } from '@/utils/pickem';
import { useWarmNflLab } from '@/components/teamlab/nfl/useWarmNflLab';
import { setChrome } from '@/utils/chromeFollow';

const ALL_TABS = [
  ...(IS_NFL ? ([{ value: 'season', label: 'Season' }, { value: 'fantasy', label: 'Fantasy' }, { value: 'career', label: 'Stats' }, { value: 'games', label: 'Arcade' }] as const) : ([{ value: 'games', label: 'Arcade' }, { value: 'career', label: 'Stats' }, { value: 'season', label: 'Season' }] as const)),
  { value: 'college', label: 'College' },
  { value: 'lab', label: 'Team Lab' },
  ...(IS_NFL ? [] : ([{ value: 'fantasy', label: 'Fantasy' }] as const)),
  { value: 'hof', label: 'Hall of Fame' },
  { value: 'collection', label: 'Collection' },
  { value: 'timeline', label: 'Timeline' },
  { value: 'news', label: 'News' },
  { value: 'office', label: 'Front Office' },
] as const;
export const NAV_TABS = ALL_TABS.filter((t) => (IS_NFL ? !NFL_HIDDEN_TABS.includes(t.value) && (t.value !== 'college' || isKnownTab('college')) : !NFL_ONLY_TABS.includes(t.value)));

/** Header toggle for performance mode: cycles Auto → On → Off (persisted per viewer). */
const PerfToggle = () => {
  const { setting, lite } = usePerfMode();
  const next: Record<PerfSetting, PerfSetting> = { auto: 'on', on: 'off', off: 'auto' };
  const name = setting === 'auto' ? `Auto (${suggestLite() ? 'on' : 'off'})` : setting === 'on' ? 'On' : 'Off';
  return (
    <button
      type="button"
      onClick={() => setPerfSetting(next[setting])}
      aria-pressed={lite}
      aria-label={`Performance mode: ${name}. On also reduces motion everywhere: counting numbers, animations and smooth scrolling. Click to change.`}
      title={`Performance mode: ${name} (On reduces motion)`}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold',
        lite ? 'border-turf/70 text-turf' : 'border-line text-muted-foreground hover:border-gold/60 hover:text-foreground',
      )}
    >
      <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
};

/*
 * The active tab's gold underline: one line per row that stretches from the old tab to the new one (owner picked
 * "liquid underline": the leading edge reaches the new tab while the trailing edge has barely moved, then the
 * trailing edge catches up). It lives inside the scrolling list so it moves with scroll, measures only its own row
 * (the tablet copy is display:none at desktop widths), and places without animating on first paint, font load and
 * any list resize. A new click retargets from wherever the line is right now. Reduced motion: it jumps.
 */
const LINE_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
function TabLine({ active }: { active: string }) {
  const ref = useRef<HTMLLIElement>(null);
  const shown = useRef<string | null>(null);
  const box = (ul: HTMLElement, tab: string) => {
    const a = ul.querySelector<HTMLElement>(`a[data-tab="${tab}"]`);
    if (!a || !ul.clientWidth) return null; // hidden row or an unknown tab: nothing to measure
    return { l: a.offsetLeft + 8, w: a.offsetWidth - 16, top: a.offsetTop + a.offsetHeight - 3 };
  };
  const put = (line: HTMLElement, b: NonNullable<ReturnType<typeof box>>) => {
    line.getAnimations().forEach((x) => x.cancel());
    line.style.left = `${b.l}px`;
    line.style.width = `${b.w}px`;
    line.style.top = `${b.top}px`;
    line.style.opacity = '1';
  };
  // A tab change: stretch from the current spot
  useLayoutEffect(() => {
    const line = ref.current;
    const ul = line?.parentElement;
    if (!line || !ul) return;
    const b = box(ul, active);
    const first = shown.current === null;
    shown.current = active;
    if (!b) {
      line.style.opacity = '0';
      return;
    }
    if (first || reducedMotion() || line.style.opacity !== '1') {
      put(line, b);
      return;
    }
    const cs = getComputedStyle(line);
    const fl = parseFloat(cs.left);
    const fw = parseFloat(cs.width);
    line.getAnimations().forEach((x) => x.cancel());
    const right = b.l > fl;
    // 45%: the front edge is on the new tab, the back edge has covered only 12% of the way
    const mid = right ? { l: fl + (b.l - fl) * 0.12, r: b.l + b.w } : { l: b.l, r: fl + fw - (fl + fw - (b.l + b.w)) * 0.12 };
    line.style.left = `${b.l}px`;
    line.style.width = `${b.w}px`;
    line.style.top = `${b.top}px`;
    line.animate(
      [
        { left: `${fl}px`, width: `${fw}px` },
        { left: `${mid.l}px`, width: `${mid.r - mid.l}px`, offset: 0.45 },
        { left: `${b.l}px`, width: `${b.w}px` },
      ],
      { duration: 400, easing: LINE_EASE },
    );
  }, [active]);
  // Resize, font load, the pill squeezing the row: re-place without animating
  useEffect(() => {
    const line = ref.current;
    const ul = line?.parentElement;
    if (!line || !ul || typeof ResizeObserver === 'undefined') return;
    const place = () => {
      const b = box(ul, shown.current ?? '');
      if (b) put(line, b);
    };
    const ro = new ResizeObserver(place);
    ro.observe(ul);
    ul.querySelectorAll('a').forEach((a) => ro.observe(a));
    document.fonts?.ready.then(place).catch(() => {});
    return () => ro.disconnect();
  }, []);
  return <li ref={ref} aria-hidden="true" className="pointer-events-none absolute h-[3px] rounded-t bg-gold opacity-0" />;
}

const Header = ({ activeTab, onTabChange }: HeaderProps) => {
  const { careerData, getAllPlayers, dataVersion } = useLeague();
  useWarmPlayerSearch();
  useWarmNflLab();
  // the sprite index (core, then shards on demand) starts with the app, not with the first sprite that mounts
  useEffect(() => loadGameSprites(), []);
  const season = useLeagueContent().content?.season;
  const pickDot = !!useNudge();
  const tabRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const headerRef = useRef<HTMLElement | null>(null);
  const headerH = useRef(0);

  // Publish the sticky header's live height so other sticky bars can sit right below it.
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const set = () => {
      // Written only when it changes: a custom property on the root restyles the whole page
      if (headerH.current === el.offsetHeight) return;
      headerH.current = el.offsetHeight;
      document.documentElement.style.setProperty('--site-header-h', `${el.offsetHeight}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Stats tab: slide the header (and the Stats sub-nav, see StatsHub) away while scrolling down, back on any scroll up.
  // Phones, every other tab: the same signal as 'down', which tucks only the bottom tab bar (BottomNav, .bnav).
  // CSS does the motion (.chrome-hide and .bnav in index.css; instant under reduced motion). Keyboard focus inside the
  // bars, the top of the page and a locked body (an open dialog) always bring them back.
  const phone = usePhone();
  useEffect(() => {
    const root = document.documentElement;
    const show = () => {
      if (root.dataset.chrome) setChrome(null);
    };
    const hiddenAs = activeTab === 'career' ? 'hidden' : 'down';
    if (activeTab !== 'career' && !phone) {
      show();
      return;
    }
    let lastY = window.scrollY;
    let raf = 0;
    // Hysteresis, so a slow or wavering scroll never flickers the bars (hide, show, hide): a clear move down hides them,
    // a clearer move up brings them back, and a toggle holds for a moment before the next one
    let lastToggle = 0;
    const settled = () => performance.now() - lastToggle > 220;
    const check = () => {
      raf = 0;
      const y = window.scrollY;
      const dy = y - lastY;
      // Cached height and an inline-style check: no style or layout read per scroll frame
      const h = headerH.current || 64;
      const locked = document.body.hasAttribute('data-scroll-locked') || document.body.style.overflow === 'hidden';
      // An open dialog locks the page: leave the bars as they are (bringing them back under an opening sheet was a second
      // animation fighting the sheet's)
      if (locked) return;
      if (y <= h * 2) show();
      else if (dy > 12 && settled()) {
        // Keep the bars while keyboard focus is inside one of them
        // (The tab bar only for keyboard focus: Android focuses a tapped tab, which must not pin the bar)
        const a = document.activeElement;
        const focusIn = a?.closest('[data-site-header], [data-chrome-bar]') || (a?.closest('.bnav') && a.matches(':focus-visible'));
        if (!focusIn && root.dataset.chrome !== hiddenAs) {
          setChrome(hiddenAs);
          lastToggle = performance.now();
        }
      } else if (dy < -16 && settled()) {
        if (root.dataset.chrome) lastToggle = performance.now();
        show();
      }
      if (Math.abs(dy) > 16 || y <= h * 2) lastY = y;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('[data-site-header], [data-chrome-bar]') || (t?.closest?.('.bnav') && t.matches(':focus-visible'))) show();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('focusin', onFocus);
      if (raf) cancelAnimationFrame(raf);
      show();
    };
  }, [activeTab, phone]);

  const board = useMemo(() => {
    const players = getAllPlayers();
    const teams = new Set<string>();
    players.forEach((p) => {
      const raw = p.team?.trim();
      if (!raw) return;
      teams.add(findNFLTeam(raw)?.id ?? raw.toLowerCase());
    });
    return {
      // Season tag ("Y80"): content.json derives it from the owner's last coached season
      season: season ?? null,
      players: players.length,
      teams: teams.size,
      hof: IS_NFL ? 0 : players.filter(isHallOfFamer).length,
      mvps: players.reduce((sum, p) => sum + (p.mvp || 0), 0),
      rings: players.reduce((sum, p) => sum + (p.rings || 0), 0),
    };
    // dataVersion bumps after edits/uploads so the board stays in sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [careerData, getAllPlayers, dataVersion, season]);

  // Keep the active tab visible in the scrollable mobile nav
  useEffect(() => {
    tabRefs.current[activeTab]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [activeTab]);

  const nav = (
    <nav aria-label="Primary" className="min-w-0">
      {/* NFL edition: the tabs share the header's free width evenly at every desktop width, from 640 px (owner: "fit the empty space … equally spaced out"; "it kinda leans left … it should always fit") */}
      <ul className={cn('relative flex items-stretch gap-1 overflow-x-auto scrollbar-none -mx-1 px-1', IS_NFL && 'sm:justify-between sm:gap-0 lg:gap-1 xl:gap-2')}>
        {NAV_TABS.map((tab) => {
          const isActive = activeTab === tab.value;
          return (
            <li key={tab.value} className={cn('shrink-0', IS_NFL && 'sm:flex-auto sm:flex sm:justify-center')}>
              <a
                ref={(el) => (tabRefs.current[tab.value] = el)}
                // a real link (middle-click and "open in new tab" work); a plain click switches in place as before
                href={buildHash({ tab: tab.value })}
                onClick={(e) => {
                  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  onTabChange(tab.value);
                }}
                aria-current={isActive ? 'page' : undefined}
                data-tab={tab.value}
                className={cn(
                  'relative inline-flex h-11 items-center px-3 sm:px-2.5 md:px-3 lg:px-2 xl:px-3.5 font-display text-[17px] lg:text-[15px] xl:text-[17px] font-bold uppercase tracking-wide whitespace-nowrap transition-colors',
                  // Inactive tabs grow a grey hover underline from the centre; the active tab's gold line is <TabLine>
                  'after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:rounded-t after:transition-[transform,background-color] after:duration-[var(--dur-3)] after:ease-[var(--ease-spring)]',
                  isActive
                    ? 'text-chalk after:scale-x-0 after:bg-gold'
                    : 'text-muted-foreground hover:text-chalk after:scale-x-0 after:bg-line hover:after:scale-x-100',
                )}
              >
                {tab.label}
                {IS_NFL && tab.value === 'season' && pickDot && <i className="nav-dot" aria-label="Unpicked games soon" />}
              </a>
            </li>
          );
        })}
        <TabLine active={activeTab} />
      </ul>
    </nav>
  );

  const lamps = careerData
    ? [
        { k: 'Players', v: board.players },
        { k: 'Teams', v: board.teams },
        ...(IS_NFL ? [{ k: 'MVPs', v: board.mvps }] : [{ k: 'HOF', v: board.hof }]),
        { k: 'Rings', v: board.rings },
      ]
    : [];

  return (
    <header ref={headerRef} data-site-header className="chrome-hide sticky top-0 z-50 border-b border-line/70 bg-night">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded focus:bg-gold focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Gold rule across the top, like a broadcast bug */}
      <div className="h-[3px] bg-gradient-to-r from-gold via-gold/70 to-turf" aria-hidden="true" />

      <div className="container">
        <div className="flex items-center gap-3 sm:gap-4 lg:gap-5 min-[1440px]:gap-8 h-14 lg:h-16">
          <button
            type="button"
            onClick={() => onTabChange(IS_NFL ? 'season' : 'career')}
            className="shrink-0 rounded-md"
            aria-label="Retro Vault home"
          >
            <BrandMark compact className="sm:hidden" />
            <BrandMark className="hidden sm:inline-flex" />
          </button>

          <div className="hidden lg:block flex-1 min-w-0 self-end">{nav}</div>

          {/* Search and the performance toggle: two small icons side by side */}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 lg:ml-0">
            <button
              type="button"
              onClick={openQuickSearch}
              data-qs-origin
              aria-label="Look up a player or club (Command K)"
              title="Search (⌘K)"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-night/60 max-sm:hidden text-muted-foreground transition-colors hover:border-gold/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              <Search className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4" aria-hidden="true" />
            </button>

            {/* Phones: in the bottom bar's More sheet */}
            <span className="contents max-sm:hidden">
              <PerfToggle />
            </span>
          </div>

          {/* What is playing on Spotify, while connected and a song is on (phones: the strip above the tab bar) */}
          <NowPlayingPill />

          {/* The Season lamp; on a desktop it is also the screensaver's button */}
          {board.season && (
            <>
              <button type="button" onClick={() => onTabChange('season')} className="lamp shrink-0 sm:hidden" aria-label={`Season ${board.season}: open Season`}>
                Season <b>{board.season}</b>
              </button>
              <ScreensaverButton season={board.season} />
            </>
          )}
        </div>

        {/* Tablet nav: horizontal scroll (phones use the bottom tab bar, BottomNav) */}
        <div className="-mt-1 max-sm:hidden lg:hidden">{nav}</div>
      </div>

      {/* Scoreboard strip */}
      {lamps.length > 0 && (
        <div className="scoreboard-strip max-sm:hidden">
          <div className="container">
            <p
              className="flex items-center gap-x-3 overflow-x-auto scrollbar-none py-1.5 font-pixel text-[10px] uppercase text-muted-foreground whitespace-nowrap"
              aria-label="League summary"
            >
              {lamps.map((l, i) => (
                <span key={l.k} className="inline-flex items-center gap-1.5">
                  {i > 0 && <span aria-hidden="true" className="text-line">·</span>}
                  <CountUp now value={Number(l.v)} className="text-gold" />
                  <span>{l.k}</span>
                </span>
              ))}
              <span className="ml-auto pl-4 text-turf" aria-hidden="true">Ready</span>
            </p>
          </div>
        </div>
      )}
    </header>
  );
};

export default Header;
