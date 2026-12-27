import PixelLoader from '@/components/ui/PixelLoader';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Player } from '@/types/player';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import PlayerDetailCard from '@/components/PlayerDetailCard';
import { COMP_FINDER_EVENT, HEAD_TO_HEAD_EVENT } from '@/components/stats/comps/compFinderLink';
import { clubPlate } from '@/components/arcade/clubInk';
import { Reveal, useAutoReveal } from '@/components/motion/Reveal';
import { useSlideDir } from '@/hooks/useSlideDir';
import { useLeague } from '@/context/LeagueContext';
import { displayName } from '@/utils/displayName';
import { findNFLTeam } from '@/utils/nflTeams';
import { openGame, useGameIds } from '@/utils/nflGames';
import { CalendarDays, Landmark } from 'lucide-react';
import { JumpBar } from '@/components/nav/JumpBar';
import { PageTabs, type PageTab } from '@/components/nav/PageTabs';
import type { ClubTab } from '@/utils/openClub';
import { mirrorClubHash } from './clubRoute';
import { realNumberOf } from '@/utils/gameSprites';
import { resultOf, ticketsOf, useClubSeason } from '@/utils/clubSeason';
import ClubSeasonPoster from './ClubSeasonPoster';
import ClubSeasonFacing from './ClubSeasonFacing';
import ClubSeasonLineup from './ClubSeasonLineup';
import ClubSeasonInk from './ClubSeasonInk';
import ClubSeasonDraft from './ClubSeasonDraft';
import ClubSeasonSpecial from './ClubSeasonSpecial';
import ClubScheduleAnalysis from './ClubScheduleAnalysis';
import { leagueAnalyses, leagueBoard, scheduleAnalysis, type BoardKey, type LeagueBoard } from '@/utils/scheduleAnalysis';
import { openClub } from '@/utils/openClub';
import { motionOk } from '@/utils/motion';
import { openCollege } from '@/utils/collegeData';
import { Section, accentOn, inkOn, liftOnNight } from './ClubSeasonSection';
import { CapBreakdown, Fixtures, Leaders, Yearbook, type RosterEntry } from './ClubSeasonParts';
import './clubSeason.css';
import './clubTiles.css';
import '@/components/season/seaPhone.css';

const loadFranchise = () => import('./FranchiseTab');
const FranchiseTab = lazy(loadFranchise);
/** A loader that fills the sheet, so the switch between tabs never resizes it */
const FULL = 'calc(var(--safe-h, 100dvh) - 120px)';

const TAB_OPTIONS: PageTab<ClubTab>[] = [
  { value: 'season', label: 'This season', short: 'This season', Icon: CalendarDays },
  { value: 'franchise', label: 'Franchise', short: 'Franchise', Icon: Landmark },
];

interface Props {
  club: string;
  season?: number;
  /** The tab to show when the sheet opens */
  tab?: ClubTab;
  /** Scroll to a part of the Franchise tab */
  section?: 'rafters' | 'schedule' | 'roster' | 'stats';
  /** Changes with every open request, so asking for the same club again resets the tab */
  nonce?: number;
  open: boolean;
  onClose: () => void;
}

/** The sheet's own close: the dialog animates out before whatever it opens takes the screen */
const AFTER_CLOSE_MS = 60;
/** How long the page on screen takes to slide out before the next tab or season comes in */
const LEAVE_MS = 170;

/**
 * The club season sheet as a game-day programme (concept C): full screen on a phone (swipe down to close, a history
 * entry like the other sheets), a centred card from 640px. The cover and the facing page (at a glance, the division
 * table, splits, postseason), the starting lineup as the centre spread, then a two-column magazine (the schedule as a
 * fixture list; stat leaders, black ink and the cap) and the roster as a yearbook. Every season 1999 on.
 * Anything that leaves the sheet (a player card, a game, the club's all-time page) closes it first.
 */
const sheetOf = (el: HTMLElement) => el.closest<HTMLElement>('.cs-sheet');

const ClubSeasonSheet = ({ club, season, tab: tabProp = 'season', section, nonce, open, onClose }: Props) => {
  const team = findNFLTeam(club);
  const abbr = team?.abbreviation;
  const ids = useGameIds(true);
  const years = useMemo(() => (ids ? Object.keys(ids).map(Number).sort((a, b) => b - a) : []), [ids]);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [club, season, nonce]);
  const [tab, setTabNow] = useState<ClubTab>(tabProp);
  // The sheet keeps the height of the tab it is leaving until the new one has rendered (no resize, no jump)
  const view = useRef<HTMLDivElement>(null);
  const autoReveal = useAutoReveal<HTMLDivElement>();
  const tabDir = useSlideDir(TAB_OPTIONS.findIndex((t) => t.value === tab));
  const [hold, setHold] = useState(0);
  // Leaving (a tab or a season): the page on screen slides out toward where it is going first, then the next one comes in
  const [leave, setLeave] = useState<'' | 'l' | 'r'>('');
  const [enter, setEnter] = useState<'' | 'l' | 'r'>('');
  const leaveTimer = useRef(0);
  const enterTimer = useRef(0);
  const leaveThen = useCallback((dir: 'l' | 'r', then: () => void, enterToo = true) => {
    window.clearTimeout(leaveTimer.current);
    if (!motionOk()) return then();
    setLeave(dir);
    leaveTimer.current = window.setTimeout(() => {
      setLeave('');
      if (enterToo) setEnter(dir);
      then();
      window.clearTimeout(enterTimer.current);
      enterTimer.current = window.setTimeout(() => setEnter(''), 900);
    }, LEAVE_MS);
  }, []);
  useEffect(() => () => {
    window.clearTimeout(leaveTimer.current);
    window.clearTimeout(enterTimer.current);
  }, []);
  const setTab = useCallback((t: ClubTab) => {
    const go = () => {
      setHold(view.current?.offsetHeight ?? 0);
      setTabNow(t);
    };
    leaveThen(t === 'franchise' ? 'l' : 'r', go, false);
  }, [leaveThen]);
  useEffect(() => {
    if (!hold) return;
    const id = window.setTimeout(() => setHold(0), 700);
    return () => window.clearTimeout(id);
  }, [hold]);
  // Franchise is the other half of the sheet: its code is fetched as soon as the sheet is open and idle
  useEffect(() => {
    if (!open) return;
    const w = window as unknown as { requestIdleCallback?: (f: () => void) => number; cancelIdleCallback?: (h: number) => void };
    const run = () => { loadFranchise().catch(() => undefined); };
    const h = w.requestIdleCallback ? w.requestIdleCallback(run) : window.setTimeout(run, 300);
    return () => (w.cancelIdleCallback ? w.cancelIdleCallback(h) : window.clearTimeout(h));
  }, [open]);
  useEffect(() => setTabNow(tabProp), [tabProp, club, nonce]);
  const year = picked ?? season ?? years[0] ?? 2026;
  const data = useClubSeason(abbr, year);
  const { getAllPlayers, dataVersion } = useLeague();
  const [card, setCard] = useState<Player | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // a double-tap on a club tile lands its second tap on the overlay while the sheet slides in: not an outside press (UX audit SEASON-5)
  const openedAt = useRef(0);
  useEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  const strip = useRef<HTMLDivElement>(null);
  const byKey = useMemo(() => {
    const m = new Map<string, Player>();
    getAllPlayers().forEach((p) => {
      if (p.isRealLegend) return;
      m.set(`${p.position}:${p.name}`, p);
      m.set(`${p.position}:${displayName(p.name)}`, p);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion]);
  // The player card opens over the sheet; closing it lands back on the sheet (owner: "they should dismiss to go back to
  // the season popup"). Leaving for his Deep Dive closes both (the card changes the route; see onCardLeave).
  const pick = useCallback(
    (key: string) => {
      const p = byKey.get(key);
      if (p) setCard(p);
    },
    [byKey],
  );
  const playerFor = useCallback((key: string) => byKey.get(key), [byKey]);
  const rows = useMemo<RosterEntry[]>(
    () => (data?.roster ?? []).map((r) => {
      const [pos, ...rest] = r.k.split(':');
      return { ...r, pos, name: rest.join(':'), number: r.no ?? realNumberOf(r.k) };
    }),
    [data?.roster],
  );
  const tickets = useMemo(() => (data?.games && abbr ? ticketsOf(data.games, abbr) : []), [data?.games, abbr]);
  // owner: "the tab between season and franchise should also be similar to the sliding tab in the main nav use the same
  // properties for the movement": the main nav pill's liquid stretch (BottomNav PILL_MS / PILL_EASE), the leading edge
  // leaving first and the back edge catching up; the resting place stays PageTabs' own transform
  const tabBar = useRef<HTMLDivElement | null>(null);
  const lastTab = useRef(tab);
  useLayoutEffect(() => {
    const prev = lastTab.current;
    lastTab.current = tab;
    if (prev === tab) return;
    const th = tabBar.current?.querySelector<HTMLElement>('.pt__thumb');
    const m = th?.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/);
    const tabs = [...(tabBar.current?.querySelectorAll<HTMLElement>('.pt__tab') ?? [])];
    const btn = tabs[TAB_OPTIONS.findIndex((t) => t.value === tab)];
    const old = tabs[TAB_OPTIONS.findIndex((t) => t.value === prev)];
    if (!th || !m || !btn || !old || !motionOk() || typeof th.animate !== 'function') return;
    const to = { x: parseFloat(m[1]), y: parseFloat(m[2]), w: btn.offsetWidth };
    const from = { x: to.x + old.getBoundingClientRect().left - btn.getBoundingClientRect().left, w: old.offsetWidth };
    const bw = parseFloat(th.dataset.bw || '') || to.w;
    const at = (x: number, w: number) => `translate(${x}px, ${to.y}px) scaleX(${(w / bw).toFixed(4)})`;
    const right = to.x > from.x;
    const midL = right ? from.x + (to.x - from.x) * 0.12 : to.x;
    const midW = right ? to.x + to.w - midL : from.x + from.w - to.x - (from.x + from.w - (to.x + to.w)) * 0.12;
    th.getAnimations().forEach((a) => a.cancel());
    // the CSS transition would override the stretch (transitions sit above animations in the cascade): off while it runs
    th.style.transition = 'none';
    const a = th.animate(
      [{ transform: at(from.x, from.w) }, { transform: at(midL, midW), offset: 0.45 }, { transform: at(to.x, to.w) }],
      { duration: 380, easing: 'cubic-bezier(.32,.72,0,1)' },
    );
    const back = () => th.style.transition === 'none' && (th.style.transition = '');
    a.onfinish = back;
    a.oncancel = back;
  }, [tab]);
  const analysis = useMemo(() => scheduleAnalysis(tickets, data?.schedule?.table ?? null, data?.cell ?? null), [tickets, data?.schedule, data?.cell]);
  // every club's figures that season, so each figure in the analysis opens a league ranking (owner: "make each expand into
  // a list with the rankings similar to the skill grades ones")
  const boards = useMemo(() => {
    const table = data?.schedule?.table;
    if (!analysis || !data?.league || !table?.length) return null;
    const league = leagueAnalyses(data.league, table);
    const out: Partial<Record<BoardKey, LeagueBoard>> = {};
    (['wins', 'xw', 'sos', 'vs500', 'pf', 'pa', 'ats', 'ou'] as BoardKey[]).forEach((k) => (out[k] = leagueBoard(k, league)));
    return out;
  }, [analysis, data?.league, data?.schedule]);
  const records = useMemo(() => new Map((data?.schedule?.table ?? []).map((r) => [r.abbr, r.record] as const)), [data?.schedule]);
  const result = useMemo(() => (abbr ? resultOf(data?.games ?? null, abbr, data?.schedule ?? null) : { text: '', champion: false, playoffs: false, live: false }), [data, abbr]);
  const record = useMemo(() => {
    if (data?.cell) return data.cell.record;
    const reg = tickets.filter((t) => t.type === 'REG' && t.r);
    const w = reg.filter((t) => t.r === 'W').length;
    const l = reg.filter((t) => t.r === 'L').length;
    const t = reg.filter((x) => x.r === 'T').length;
    return reg.length ? `${w}-${l}${t ? `-${t}` : ''}` : '';
  }, [data?.cell, tickets]);
  const plate = clubPlate(club);
  const lift = liftOnNight(plate.fill);
  const liftEdge = liftOnNight(plate.edge);
  // Toned club colours (owner, 2026-11-27: "keep the colors, just tone them"): the same fills as before with the
  // saturation lowered and a little darker, so a club still reads as itself without the neon.
  const tone = (c: string, sat = 0.66, lit = 0.84) => {
    const m = c.match(/^hsl\(\s*([\d.]+)[ ,]+([\d.]+)%[ ,]+([\d.]+)%/);
    return m ? `hsl(${m[1]} ${(+m[2] * sat).toFixed(1)}% ${(+m[3] * lit).toFixed(1)}%)` : `color-mix(in srgb, ${c} ${Math.round(sat * 100 + 8)}%, #1a2036)`;
  };
  const fill = tone(plate.fill);
  const darkInk = inkOn(plate.fill) !== '#fff';
  const ink = darkInk ? '#14101f' : '#f4f1e8';
  const vars = {
    '--cs-raw': plate.fill,
    '--cs-fill': fill,
    '--cs-edge': tone(plate.edge, 0.7, 0.9),
    '--cs-ink': ink,
    '--cs-acc': accentOn(fill, tone(plate.edge, 0.7, 0.9), ink),
    '--cs-acc-ink': fill,
    '--cs-lift': tone(lift, 0.7, 0.92),
    '--cs-lift2': tone(liftEdge, 0.7, 0.92),
    '--cs-lift-ink': inkOn(lift),
    '--ax-c1': plate.fill,
    '--ax-c2': plate.edge,
    '--ax-ink': plate.ink,
  } as CSSProperties;

  useEffect(() => {
    // keep the picked season's tab in view
    const el = strip.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (el && strip.current) strip.current.scrollLeft = el.offsetLeft - (strip.current.clientWidth - el.offsetWidth) / 2;
  }, [year, years.length, open]);
  useEffect(() => {
    // a new season starts at the cover
    scroller.current?.scrollTo({ top: 0 });
  }, [year, club]);

  // the URL follows the tab and the season (utils/openClub: #season/club?c=…&tab=…&y=…)
  const mirrored = useRef(false);
  useEffect(() => {
    if (!open || !team) {
      mirrored.current = false;
      return;
    }
    // a phone's sheet pushes its history entry as it mounts: the first rewrite of the URL waits for that
    const t = window.setTimeout(() => {
      mirrored.current = true;
      mirrorClubHash(team.name, tab, tab === 'season' ? year : undefined);
    }, mirrored.current ? 0 : 160);
    return () => window.clearTimeout(t);
  }, [open, team, tab, year]);
  const openPlayer = useCallback((p: Player) => setCard(p), []);
  // Leaving the sheet's route (the player card's Deep Dive, a link inside it) closes the sheet and the card with it
  useEffect(() => {
    if (!open) return;
    const away = () => {
      if (!/club\?/.test(window.location.hash)) {
        setCard(null);
        onClose();
      }
    };
    const leave = () => {
      setCard(null);
      onClose();
    };
    window.addEventListener('hashchange', away);
    window.addEventListener(COMP_FINDER_EVENT, leave);
    window.addEventListener(HEAD_TO_HEAD_EVENT, leave);
    return () => {
      window.removeEventListener('hashchange', away);
      window.removeEventListener(COMP_FINDER_EVENT, leave);
      window.removeEventListener(HEAD_TO_HEAD_EVENT, leave);
    };
  }, [open, onClose]);
  useEffect(() => {
    // a new tab starts at its top
    scroller.current?.scrollTo({ top: 0 });
  }, [tab]);
  // A search answer ("chiefs schedule") lands on its part of This season once the season has drawn
  const landed = useRef('');
  useEffect(() => {
    if (!open || tab !== 'season' || data === undefined || !section || section === 'rafters') return;
    const mark = `${nonce}:${section}`;
    if (landed.current === mark) return;
    const t = window.setTimeout(() => {
      const host = scroller.current;
      const target = document.getElementById(`cs-${section}`);
      if (!host || !target) return;
      landed.current = mark;
      const bar = host.querySelector<HTMLElement>('.jb');
      const cover = bar ? (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight + 10 : 70;
      host.scrollTo({ top: Math.max(0, host.scrollTop + target.getBoundingClientRect().top - host.getBoundingClientRect().top - cover), behavior: 'auto' });
    }, 420);
    return () => window.clearTimeout(t);
  }, [open, tab, data, section, nonce]);

  // Section numbers (the outlined 01, 02… behind each title) in reading order: one column on a phone, where CSS
  // order moves the division table up, so there by place on screen; the two-column magazine by its document order
  useEffect(() => {
    if (tab !== 'season' || data === undefined) return;
    const host = scroller.current;
    if (!host) return;
    const number = () => {
      const bands = [...host.querySelectorAll<HTMLElement>('.pg .pg-band')];
      const oneCol = (host.querySelector<HTMLElement>('.pg')?.offsetWidth ?? 0) < 760;
      const ordered = oneCol ? [...bands].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top) : bands;
      ordered.forEach((b, i) => { b.dataset.n = String(i + 1).padStart(2, '0'); });
    };
    const raf = requestAnimationFrame(number);
    const t = window.setTimeout(number, 600);
    window.addEventListener('resize', number);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('resize', number);
    };
  }, [tab, data, year, rows.length, tickets.length]);

  const openGameFromSheet = (id: string) => {
    onClose();
    window.setTimeout(() => openGame(id), AFTER_CLOSE_MS);
  };
  // the Draft outlook's link: the College tab's war room, this club in focus
  const toCollege = (section: 'warroom') => {
    onClose();
    window.setTimeout(() => openCollege(section, { club: abbr ?? '' }), AFTER_CLOSE_MS);
  };
  return (
    <>
      <Dialog open={open && !!team} onOpenChange={(o) => !o && onClose()}>
        <DialogContent
          ref={scroller}
          phoneSheet
          data-peek-ok
          onPointerDownOutside={(e) => {
            if (performance.now() - openedAt.current < 500) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            scroller.current?.focus({ preventScroll: true });
          }}
          style={vars}
          className="cs-sheet grid-cols-[minmax(0,1fr)] w-screen max-w-none h-[var(--safe-h,100dvh)] max-h-none overflow-y-auto overflow-x-hidden rounded-none border-0 gap-0 p-0 sm:h-auto sm:max-h-[calc(var(--safe-h,100dvh)-2rem)] sm:w-[min(1080px,calc(100vw-2rem))] sm:rounded-2xl sm:border [&_.dlg-x]:border-white/20 [&_.dlg-x]:bg-black/55 [&_.dlg-x]:text-white"
        >
          <DialogTitle className="sr-only">{year} {team?.fullName}</DialogTitle>
          <DialogDescription className="sr-only">{tab === 'franchise' ? `The ${team?.name} franchise: titles, history and records.` : `The ${year} ${team?.name} season programme: the cover, the season at a glance, the starting lineup, the schedule, stat leaders, the cap and the roster.`}</DialogDescription>
          {team && abbr && (
            <div className="cs">
              <div className="cs-bar-top" ref={tabBar}>
                <PageTabs<ClubTab> label="Club page" className="cs-tabs" value={tab} onChange={setTab} tabs={TAB_OPTIONS} />
              </div>
              <div className="cs-view" ref={view} data-leave={leave || undefined} data-enter={enter || undefined} style={hold ? { minHeight: hold } : undefined}>
              <div key={tab} className={tabDir ? 'cs-swap rv-view-in' : 'cs-swap'} data-view-dir={tabDir || undefined}>
              {tab === 'franchise' ? (
                <Suspense fallback={<PixelLoader what={`the ${team.name} franchise`} minHeight={FULL} />}>
                  <div className="cs-fadein" ref={autoReveal}><FranchiseTab club={team.name} onPlayer={openPlayer} section={section === 'rafters' ? section : undefined} /></div>
                </Suspense>
              ) : (
                <>
                {data && (
                  <div className="cs-fadein" key={`poster-${abbr}-${year}`}>
                    <ClubSeasonPoster club={club} year={year} record={record || '–'} cell={data.cell} result={result} tickets={tickets} rows={rows} playerFor={playerFor} onPlayer={openPlayer} />
                  </div>
                )}
                <div className="cs-years" ref={strip} role="tablist" aria-label="Season">
                  {years.map((y) => (
                    <button key={y} type="button" role="tab" aria-selected={y === year} aria-current={y === year ? 'true' : undefined} className={y === year ? 'is-on' : ''} onClick={() => y !== year && leaveThen(y > year ? 'r' : 'l', () => setPicked(y))}>{y}</button>
                  ))}
                </div>
              {data === undefined ? (
                <PixelLoader what={`the ${year} ${team.name}`} minHeight={FULL} />
              ) : (
                <>
                <JumpBar variant="club" label="Jump to a part of the season" under=".cs-bar-top" scroller={sheetOf} items={[
                  ...(tickets.length ? [{ id: 'cs-schedule', label: 'Schedule' }] : []),
                  ...(rows.length ? [{ id: 'cs-roster', label: 'Roster' }] : []),
                  { id: 'cs-stats', label: 'Stats' },
                ]} />
                <div className="pg cs-fadein" ref={autoReveal} key={`${abbr}-${year}`}>
                  <Reveal className="pg-front pg-front--solo">
                    <ClubSeasonFacing abbr={abbr} year={year} cell={data.cell} table={data.schedule?.table ?? null} tickets={tickets} result={result} onOpenGame={openGameFromSheet} />
                  </Reveal>
                  <ClubSeasonLineup rows={rows} lineup={data.lineup} club={club} clubName={team.name} year={year} onPick={pick} />
                  <ClubSeasonDraft abbr={abbr} clubName={team.name} year={year} onOpen={toCollege} />
                  <div className="pg-mag">
                    <div className="pg-col pg-col--sched">
                      <Section id="cs-schedule" title="The schedule" note={tickets.length ? `${tickets.filter((t) => !t.bye).length} games` : undefined}>
                        {tickets.length ? <Fixtures tickets={tickets} onOpen={openGameFromSheet} records={records} /> : <p className="pg-note">No games on file for {year}.</p>}
                        {tickets.some((t) => t.upset) && <p className="pg-note">Upset: 3+ points against the closing line</p>}
                      </Section>
                    </div>
                    <div className="pg-col">
                      <Section id="cs-stats" title="Stat leaders">
                        <Leaders rows={rows} club={club} year={year} onPick={pick} />
                      </Section>
                      <ClubSeasonInk club={abbr} season={year} onPick={pick} />
                      <ClubSeasonSpecial st={data.special} club={club} year={year} onPick={pick} />
                      {data.cap?.clubs[abbr] && year <= data.cap.lastSigned && (
                        <Section title="The cap" note="contracts in force">
                          <CapBreakdown cap={data.cap} club={abbr} clubName={team.name} year={year} />
                        </Section>
                      )}
                    </div>
                    {analysis && (
                      <Section id="cs-analysis" title="Schedule analysis" note="against the closing lines" className="pg-ana">
                        <ClubScheduleAnalysis a={analysis} abbr={abbr} boards={boards} onOpenClub={(o) => openClub(findNFLTeam(o)?.name ?? o, { season: year })} />
                      </Section>
                    )}
                  </div>
                  <Section id="cs-roster" title="The roster · yearbook" note={rows.length ? `${rows.length} players` : undefined} className="pg-roster">
                    {rows.length ? <Yearbook rows={rows} club={club} year={year} onPick={pick} /> : <p className="pg-note">No roster lines on file for {year}.</p>}
                  </Section>
                </div>
                </>
              )}
                </>
              )}
              </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <PlayerDetailCard player={card} onClose={() => setCard(null)} />
    </>
  );
};

export default ClubSeasonSheet;
