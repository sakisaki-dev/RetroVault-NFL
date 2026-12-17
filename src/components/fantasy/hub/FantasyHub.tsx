import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ClipboardList, ListChecks, Swords } from 'lucide-react';
import { useSlideDir } from '@/hooks/useSlideDir';
import { PageTabBar, PageTabs, type PageTab } from '@/components/nav/PageTabs';
import { useSwipeTabs } from '@/hooks/useSwipeTabs';
import { StadiumHeader } from '@/components/arcade';
import FootballLoader from '@/components/motion/FootballLoader';
import { ViewCount } from '@/components/motion/Reveal';
import { FANTASY_SUBS, useHubRoute } from '@/components/stats/hub/hashRoute';
import { InfoTip } from '@/components/ui/InfoTip';
import { useNflLab, usePrefs, type NflLabReady } from '@/components/teamlab/nfl/useNflLab';
import type { Turf } from '@/components/teamlab/fieldArt';
import { useTradeEnv } from '@/components/trade/useTrade';
import { SCORING_LABELS } from '@/utils/nflFantasy';
import { useInjuriesSettled } from '@/utils/injuries';
import TeamLogo from '@/components/brand/TeamLogo';
import { hcVars } from './hubParts';
import { bannerTeamOf } from '@/utils/playerExtras';
import { usePhone } from '@/hooks/usePhone';
import { useMedia } from '@/components/teamlab/useMedia';
import { useFantasyHub, type FantasyHub } from './useFantasyHub';
import LeagueSheet, { LeagueChip, leagueSummary } from './LeagueSheet';
import LineupPage from './LineupPage';
import StartSitPage from './StartSitPage';
import HeadToHeadPage from './HeadToHeadPage';
import { CardHost } from './cardContext';
import './fantasyHub.css';
import '@/components/teamlab/teamlab.css';
import '@/components/teamlab/nfl/nflLab.css';
import '@/components/trade/trade.css';

const TradePage = lazy(() => import('./TradePage'));

export type Sub = 'lineup' | 'startsit' | 'h2h' | 'trade';
const SUBS: PageTab<Sub>[] = [
  // UX audit 4.3: Lineup first (the page reopens on the sub-tab used last), Trade last
  { value: 'lineup', label: 'Lineup', short: 'Lineup', Icon: ClipboardList },
  { value: 'startsit', label: 'Start / sit', short: 'Start/sit', Icon: ListChecks },
  { value: 'h2h', label: 'Head-to-head', short: 'H2H', Icon: Swords },
  { value: 'trade', label: 'Trade', short: 'Trade', Icon: ArrowLeftRight },
];
const LAST_SUB_KEY = 'retroVault:fantasySub';
/** The sub-tab used last (localStorage), Lineup the first time */
const lastSub = (): Sub => {
  try {
    const v = window.localStorage.getItem(LAST_SUB_KEY);
    if (v && FANTASY_SUBS.includes(v)) return v as Sub;
  } catch {
    /* storage blocked */
  }
  return 'lineup';
};
const SUB_TITLE: Record<Sub, string> = { lineup: 'Lineup', startsit: 'Start / sit', h2h: 'Head-to-head', trade: 'Trade' };

/** The hero: the stadium painted to a club, the lineup's stars (else the week's top projected scorers) on the turf, a jumbotron total. */
const Hero = ({ hub, sub, turf, onLeague, summary, slotRef }: { hub: FantasyHub; sub: Sub; turf: Turf; onLeague: () => void; summary: string; slotRef: ((el: HTMLDivElement | null) => void) | null }) => {
  const { ctx, fctx, cands, fl, week, total, filled, clubName } = hub;
  const phone = usePhone();
  const stars = useMemo(() => {
    const keys = filled
      ? Object.values(fl).filter((k) => k && !k.startsWith('DST:'))
      : fctx ? cands.filter((c) => c.pos !== 'DST').map((c) => ({ k: c.key, v: fctx ? hub.projectWeek(fctx, c.key, week) : 0 })).sort((a, b) => b.v - a.v).slice(0, 5).map((x) => x.k) : [];
    const ranked = filled && fctx ? [...keys].sort((a, b) => hub.projectWeek(fctx, b, week) - hub.projectWeek(fctx, a, week)) : keys;
    const five = ranked.slice(0, 5);
    // best in the middle, the rest alternating outward
    const order: string[] = [];
    five.forEach((k, i) => (i % 2 ? order.unshift(k) : order.push(k)));
    return order.map((k) => ctx.profiles.get(k)?.player).filter((p): p is NonNullable<typeof p> => !!p).map((player) => ({ player, club: bannerTeamOf(player) }));
  }, [ctx, fctx, cands, fl, week, filled, hub.projectWeek]);
  const proj = filled ? total(fl, week) : 0;
  if (sub === 'trade' && !phone) return null;
  // UX audit 5.7: on a phone every sub-tab opens on a 64 px strip (club logo, title, projected total, the league chip), the full stadium stays on desktop
  if (phone)
    return (
      <div className="fh-strip" style={hcVars(clubName)}>
        <TeamLogo team={clubName} size={36} decorative backed />
        <div className="fh-strip__t">
          <small>{`${week ? `Week ${week} · ` : ''}${SUB_TITLE[sub]}`}</small>
          <b>Fantasy <span className="text-gold">hub</span></b>
        </div>
        {filled && sub !== 'trade' ? <div className="fh-strip__n" aria-label="Projected total (PPR)"><ViewCount className="fh-led__n" value={proj} decimals={1} /><i>proj pts</i></div> : null}
        <LeagueChip summary={summary} onClick={onLeague} />
      </div>
    );
  return (
    <StadiumHeader
      club={clubName}
      time={turf === 'day' ? 'day' : 'night'}
      size={phone ? 's' : 'm'}
      players={stars}
      maxMobile={3}
      // what the projections are built from (UX audit 1.3): the last week with results in the bundled data
      kicker={`${week ? `Week ${week} · ` : ''}${SUB_TITLE[sub]}${hub.played ? ` · stats through week ${hub.played}` : ''}`}
      title={<>Fantasy <span className="text-gold">hub</span></>}
      right={filled && !slotRef ? (
        <div className="fh-led" aria-label="Projected total">
          <span className="ax-kicker">Projected</span>
          <ViewCount className="fh-led__n" value={proj} decimals={1} />
        </div>
      ) : undefined}
    >
      {/* desktop Start / sit: its outlook scoreboard hangs here (the page portals into it), so the projected total shows once */}
      {slotRef && <div className="fh-hero-slot" ref={slotRef} />}
      <div className="fh-hero-chip"><LeagueChip summary={summary} onClick={onLeague} />
        <InfoTip label="About the fantasy page" className="fh-info">
          Projections blend each player's recent games and season with how the opponent defends his position, from nflverse weekly lines. Start / sit and head-to-head read the lineup you build; trades are weighed on rest-of-season value.
        </InfoTip>
      </div>
    </StadiumHeader>
  );
};

const Ready = ({ nl }: { nl: NflLabReady }) => {
  const { route, navigate } = useHubRoute();
  // a link that names a sub-tab wins; a bare #fantasy reopens the last one used
  const sub: Sub = (FANTASY_SUBS.includes(route.section ?? '') ? route.section : lastSub()) as Sub;
  const [prefs, setPrefs] = usePrefs();
  const env = useTradeEnv(sub === 'trade');
  const hub = useFantasyHub(nl, prefs, sub === 'h2h');
  const [open, setOpen] = useState(false);
  const [turf, setTurf] = useState<Turf>('day');
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const deskHero = useMedia('(min-width: 1000px)') && sub === 'startsit';
  // old links (#lab/trade, #lab?mode=fantasy) land here: give the address its new form
  useEffect(() => {
    // (a bare #fantasy gets its sub-tab written in, so a relaunch or reload restores it: UX audit 4.7)
    if (!window.location.hash.startsWith('#fantasy') || !route.section) navigate({ tab: 'fantasy', section: sub, p: route.p }, { replace: true });
  }, [navigate, sub, route.p, route.section]);
  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_SUB_KEY, sub);
    } catch {
      /* storage blocked */
    }
  }, [sub]);
  const go = (s: Sub) => navigate({ tab: 'fantasy', section: s });
  const swipeRef = useRef<HTMLDivElement>(null);
  useSwipeTabs({ ref: swipeRef, values: SUBS.map((s) => s.value), value: sub, onChange: go });
  const subDir = useSlideDir(SUBS.findIndex((s) => s.value === sub));
  const find = useCallback((key: string) => env.cards.get(key) ?? nl.ctx.profiles.get(key)?.player, [env.cards, nl.ctx]);
  const summary = leagueSummary(prefs, env.settings);
  return (
    <CardHost find={find}>
    <div className="fh rv-ix min-w-0" data-sub={sub} ref={swipeRef}>
      {/* the page switcher sits first on every page, so it never moves; each page's banner follows at one height */}
      <PageTabBar>
        <PageTabs<Sub> label="Fantasy pages" value={sub} onChange={go} tabs={SUBS} />
      </PageTabBar>
      <div className="container min-w-0 py-3 sm:py-4">
        <Hero hub={hub} sub={sub} turf={turf} onLeague={() => setOpen(true)} summary={summary} slotRef={deskHero && hub.filled ? setSlot : null} />
        <div key={sub} data-view-dir={subDir || undefined} className="fh-view">
          {sub === 'lineup' && <LineupPage hub={hub} prefs={prefs} setPrefs={setPrefs} turf={turf} />}
          {sub === 'startsit' && <StartSitPage hub={hub} onGo={go} heroSlot={deskHero ? slot : null} />}
          {sub === 'h2h' && <HeadToHeadPage hub={hub} onGo={go} />}
          {sub === 'trade' && (
            <Suspense fallback={<FootballLoader ready={false} minHeight={420} what="the trade desk" />}>
              <TradePage env={env} onLeague={() => setOpen(true)} leagueSummary={summary} />
            </Suspense>
          )}
        </div>
      </div>
      <LeagueSheet open={open} onOpenChange={setOpen} prefs={prefs} setPrefs={setPrefs} settings={env.settings} setSettings={env.setSettings} scoring={hub.scoring} turf={turf} setTurf={setTurf} lab={hub.lab} summary={summary} />
      <span className="sr-only">{SCORING_LABELS[prefs.scoring]}</span>
    </div>
    </CardHost>
  );
};

/** The Fantasy page (#fantasy): lineup, start / sit, head-to-head and trade, with one shared lineup and league format. */
const FantasyHub = () => {
  const nl = useNflLab();
  // (the lab files too: the page rendered once on the bare league and again when they landed; and the injury file, which
  // changes projections and the best lineup: one page, one answer whichever file lands first)
  const injuries = useInjuriesSettled();
  if (!nl.ctx || !nl.data || !injuries) return <div className="container"><FootballLoader ready={false} minHeight="60dvh" what="the league" label="Fantasy" /></div>;
  return <Ready nl={nl as NflLabReady} />;
};

export default FantasyHub;
