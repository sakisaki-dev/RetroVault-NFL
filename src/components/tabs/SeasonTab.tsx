import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { BarChart3, Flag, History, ListOrdered, Star, TrendingUp, Trophy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLeague } from '@/context/LeagueContext';
import type { Player } from '@/types/player';
import { scheduleSeasons, useSchedule, useScheduleSeason } from '@/utils/schedule';
import { SEASON_WEEKS, awardRaces, leaderBoards, liveSeasonView, recordText, scheduleWeeks, seasonEntries, playedThrough, foldTable, nowPhrase, upcomingLeft, useLiveSchedule, useLiveSeason, useUpcoming, withLiveFinals, withUpcoming, type LiveSeason, type SeasonView } from '@/utils/seasonLive';
import { ClubSplits, SeasonScoreboard } from '@/components/season/SeasonScoreboard';
import { NotableGames, NumbersStrip, WeeklyChart } from '@/components/season/SeasonByNumbers';
import { GameLog, GameRecords, LeagueTable, NoScores, SectionTitle } from '@/components/season/SeasonGames';
import { AwardRaces, InjuryReport, NflInjuryReport, Leaders, type PlayerLookup } from '@/components/season/LivePanels';
import { HeadToHeadGrid } from '@/components/season/scheduleParts';
import { FullTable, PlayoffBracket, PowerLadder, SeasonJumbo } from '@/components/season/NflSeason';
import SeasonClubWall from '@/components/season/SeasonClubWall';
import { HighlightReel, useSeasonStars } from '@/components/season/NflSeasonExtras';
import PlayoffRace from '@/components/season/PlayoffRace';
import ThisWeek, { useCurrentOdds } from '@/components/season/ThisWeek';
import Pickem from '@/components/season/Pickem';
import { NextUpLamp, NextUpStrip } from '@/components/season/NextUp';
import TopStories from '@/components/season/TopStories';
import { useOddsState, type PlayoffOdds } from '@/utils/playoffOdds';
import { useLiveSettled, useLiveSlice } from '@/utils/liveLayer';
import SeasonLeaders from '@/components/season/SeasonLeaders';
import PlayoffHistory from '@/components/season/PlayoffHistory';
import AroundTheLeague from '@/components/season/AroundTheLeague';
import ScoresBrowser from '@/components/season/ScoresBrowser';
import Later from '@/components/ui/Later';
import { PowerAdvanced } from '@/components/teams/TeamAdvanced';
import '@/components/season/season.css';
import '@/components/stats/visual/statsArena.css';
import { CrowdDivider, PixelStepper, SectionHeader } from '@/components/arcade';
import { useArrive } from '@/components/motion/Reveal';
import { PageTabBar, PageTabs, type PageTab } from '@/components/nav/PageTabs';
import { useSwipeTabs } from '@/hooks/useSwipeTabs';
import PixelLoader from '@/components/ui/PixelLoader';
import { useTabRest } from '@/hooks/useDeferredStage';
import { IS_NFL, seasonLabel } from '@/config/edition';
import { displayName } from '@/utils/displayName';
import { SEASON_PANES, SEASON_PANE_EVENT, clearSeasonJump, goSeasonSection, hashPane, peekSeasonJump, writeHashPane, writeHashYear, type SeasonPane } from '@/utils/seasonLink';
import { reducedMotion } from '@/utils/motion';
import { useSlideDir } from '@/hooks/useSlideDir';
import { seasonLead } from '@/utils/seasonLive';
import { fmtPT } from '@/utils/tz';

/** The NFL Season page's views (UX audit 4.6 A): one short page each, Scores first */
const PANE_TABS: readonly PageTab<SeasonPane>[] = [
  { value: 'scores', label: 'Scores', Icon: Flag },
  { value: 'standings', label: 'Standings', short: 'Table', Icon: ListOrdered },
  { value: 'leaders', label: 'Leaders', Icon: Star },
  { value: 'playoffs', label: 'Playoffs', Icon: Trophy },
  { value: 'power', label: 'Power', Icon: TrendingUp },
];

/**
 * The Season page. Its backbone is the design that lived on the Timeline as "Season games" (scoreboard, club splits,
 * week-by-week log, by the numbers, the league table, notable games, game records), for every season with weekly
 * scores and, fed the same way, for the season in progress from the game's save. The live season adds its own
 * sections between them: the perfect-season watch, the award race, the league leaders and the injury report; the
 * all-time block adds the playoff history and head-to-head. Everything is computed from data.
 */

const keyOf = (p: Pick<Player, 'name' | 'position'>) => `${p.position}:${displayName(p.name)}`;
const seasonNum = (id: string) => Number(id.replace(/\D/g, ''));

/** The live season's scoreboard kicker and its perfect-season pill (the scoreboard's own pill style). */
const liveStatus = (view: SeasonView) => {
  const l = view.live!;
  const date = l.updated ? ` · ${fmtPT(l.updated, { month: 'short', day: 'numeric' })}` : '';
  return `Live from the save · Week ${l.week} of ${l.weeks}${date}`;
};
const perfectWatch = (s: LiveSeason, view: SeasonView) => {
  const club = s.clubs[s.club];
  if (!club || club.l !== 0 || club.t !== 0 || club.w === 0) return undefined;
  const left = view.live!.left;
  return (
    <>
      <Trophy className="h-3 w-3" aria-hidden /> Perfect season watch · {recordText(club)}
      {left > 0 ? ` · ${left} to play` : ''}
    </>
  );
};

const LiveSections = {
  /** Between the game log and the league table: the award race and the leaders */
  Players: ({ s, lookup, final = false }: { s: LiveSeason; lookup: PlayerLookup; final?: boolean }) => {
    const entries = useMemo(() => seasonEntries(s), [s]);
    const races = useMemo(() => awardRaces(s, entries), [s, entries]);
    const boards = useMemo(() => leaderBoards(entries), [entries]);
    return (
      <>
        <AwardRaces races={races} lookup={lookup} weeksPlayed={Math.max(0, Math.min(s.week, SEASON_WEEKS + 1) - 1)} final={final} />
        <Leaders boards={boards} lookup={lookup} />
      </>
    );
  },
  Injuries: ({ s }: { s: LiveSeason }) => {
    const entries = useMemo(() => seasonEntries(s), [s]);
    return <InjuryReport entries={entries} />;
  },
};

let seasonSeen = false;

const SeasonTab = () => {
  const live = useLiveSeason();
  const liveSched = useLiveSchedule();
  const schedule = useSchedule();
  const { getAllPlayers, dataVersion } = useLeague();
  const players = useMemo(() => {
    const m = new Map<string, Player>();
    getAllPlayers().forEach((p) => m.set(keyOf(p), p));
    return m;
    // dataVersion: a new league load is a new player list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion]);
  const lookup = useCallback<PlayerLookup>((k) => players.get(k), [players]);

  const past = useMemo(() => (schedule ? scheduleSeasons(schedule) : []), [schedule]);
  // once a season-complete import has written the season's weekly scores, it is a finished season, not a live one
  const liveId = live && !past.some((p) => p.season === seasonLabel(live.season)) ? seasonLabel(live.season) : null;
  const liveView = useMemo(() => (live ? liveSeasonView(live, liveSched ?? past.find((p) => p.season === seasonLabel(live.season))) : null), [live, liveSched, past]);
  const options = useMemo(() => {
    const ids = [...new Set([...past.map((p) => p.season), ...(schedule?.seasonIndex ?? []).map((p) => p.season)])].filter((id) => id !== liveId);
    return [...(liveId ? [liveId] : []), ...ids].sort((a, b) => seasonNum(b) - seasonNum(a));
  }, [past, liveId, schedule]);
  // a deep link, #season?y=2003
  const [picked, setPicked] = useState<string | null>(() => peekSeasonJump()?.year ?? new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('y'));
  const wanted = picked && options.includes(picked) ? picked : options[0] ?? null;
  // picking a year writes it into the hash in place, so a reload or a relaunch keeps it (UX audit 4.7)
  // a bad ?y= (or a season that does not exist) falls back to the newest season and the hash says so
  useEffect(() => {
    if (picked && options.length && !options.includes(picked)) writeHashYear('', options[0] ?? null);
  }, [picked, options]);
  const pickYear = useCallback((y: string) => {
    setPicked(y);
    writeHashYear(y, options[0] ?? null);
  }, [options]);
  // the shown season's own file (NFL: one per season, loaded when picked)
  const fetched = useScheduleSeason(schedule, wanted);

  // The season's head (jumbotron, next up, bracket) opens with the page; the sections under it follow its first frame
  // (a visit after the first this session has the whole page in its first commit: no head-then-sections second pass)
  const restStaged = useTabRest();
  const rest = restStaged || seasonSeen;
  useEffect(() => {
    if (restStaged) seasonSeen = true;
  }, [restStaged]);
  // the Teams club wall's chip: scroll to the standings once the season has drawn
  const ready = rest && !!wanted && (!!fetched || past.some((p) => p.season === wanted) || wanted === liveId);
  useEffect(() => {
    const j = peekSeasonJump();
    if (!j || !ready) return;
    const t = window.setTimeout(() => {
      goSeasonSection('season-standings', !reducedMotion());
      clearSeasonJump();
    }, 250);
    return () => window.clearTimeout(t);
  }, [ready]);

  // One "now" for the page: ESPN's finals (the live layer) are folded into the weeks, the games to play and the odds panel
  const liveGames = useLiveSlice('games');
  const upcoming = upcomingLeft(useUpcoming(), liveGames); // a hook: before the early return below
  const { d: rawOdds, done: oddsDone } = useOddsState(IS_NFL);
  const liveSettled = useLiveSettled();
  const stars = useSeasonStars(IS_NFL ? wanted : null);
  // the week's games stay listed all week, finished ones as finals (owner: "it removes games as soon as they're done …
  // put them back", "keep the games in order don't remove them just progress through the week"); the sections read
  // each game's state (live, final) themselves
  const odds = useCurrentOdds(rawOdds);
  // the coming week's games show only on the live season, the one the odds file is about
  const nextUpOn = IS_NFL && !!odds && odds.status === 'live' && !!wanted && String(odds.season) === wanted.replace(/\D/g, '');
  // the view (#season?v=standings): a link into a section (the tab's section menu, Next up, a division chip) switches it
  const [pane, setPaneState] = useState<SeasonPane>(() => hashPane() ?? (peekSeasonJump() ? 'standings' : 'scores'));
  const paneDir = useSlideDir(PANE_TABS.findIndex((t) => t.value === pane));
  // The page's own entrance (Index) carries the first pane in, its blocks cascading after the header; the pane only
  // enters by itself when it is switched, or when its data arrives well after the page opened
  const born = useRef(typeof performance === 'undefined' ? 0 : performance.now());
  const lateEntry = useRef<boolean | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const arrive = useArrive<HTMLDivElement>();
  const swipeRef = useRef<HTMLDivElement | null>(null);
  const setPane = useCallback((p: SeasonPane) => {
    setPaneState(p);
    writeHashPane(p);
  }, []);
  // a tab tap from further down the page lands at the top of the new view, under the bar
  const pickPane = useCallback(
    (p: SeasonPane) => {
      setPane(p);
      const bar = barRef.current;
      if (!bar) return;
      const top = bar.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(bar).top) || 0);
      if (window.scrollY > top + 2) window.scrollTo({ top, behavior: 'auto' });
    },
    [setPane],
  );
  useEffect(() => {
    const onPane = (e: Event) => {
      const p = (e as CustomEvent<SeasonPane>).detail;
      if (SEASON_PANES.includes(p)) setPane(p);
    };
    const onHash = () => {
      const p = hashPane();
      if (p) setPaneState(p);
    };
    window.addEventListener(SEASON_PANE_EVENT, onPane);
    window.addEventListener('hashchange', onHash);
    return () => (window.removeEventListener(SEASON_PANE_EVENT, onPane), window.removeEventListener('hashchange', onHash));
  }, [setPane]);
  useSwipeTabs({ ref: swipeRef, values: SEASON_PANES, value: pane, onChange: pickPane, enabled: IS_NFL });
  // one render: wait for the save, the schedule, the odds and ESPN's first answer, so nothing redraws as each lands
  if (live === undefined || liveSched === undefined || !schedule || !oddsDone || !liveSettled) {
    return <PixelLoader label="Season" what="the season" minHeight="60dvh" className="container justify-start pt-[14dvh]" />;
  }

  const shown = picked && options.includes(picked) ? picked : options[0] ?? null;
  const isLive = !!shown && shown === liveId && !!live && !!liveView;
  // `fetched` carries ESPN's standings over the bundled table
  const pastSeason = fetched ?? past.find((p) => p.season === shown) ?? undefined;
  const loadingSeason = !isLive && !pastSeason && fetched === undefined;
  const season0: SeasonView | null = isLive
    ? liveView
    : pastSeason
      ? { ...pastSeason, weeks: IS_NFL && upcoming && String(upcoming.season) === pastSeason.season ? withUpcoming(withLiveFinals(scheduleWeeks(pastSeason), liveGames, pastSeason.season), upcoming) : withLiveFinals(scheduleWeeks(pastSeason), liveGames, pastSeason.season) }
      : null;
  // QA pass 4, SEASON-3: one "now". The Table counts every final the folded weeks hold (ESPN's standings lag the scoreboard)
  const season: SeasonView | null = season0 && !isLive && !season0.superBowl ? { ...season0, table: foldTable(season0.table, season0.weeks) } : season0;
  // QA pass 4, SEASON-3: the bundled scoring file may stop short of the live weeks; say what it runs through
  const lastScored = season?.league?.weeks?.length ? Math.max(...season.league.weeks.map((w) => w.week)) : 0;
  const scoringKicker = season && !season.superBowl && lastScored ? `League scoring · through week ${lastScored}` : 'League scoring';
  const span = past.length ? `${past[past.length - 1].season}–${past[0].season}` : '';

  const live1 = (id: string) => id === liveId;
  // the last week every game of has a result (UX audit 1.3: say what the page runs through)
  const scoredWeeks = playedThrough(season?.weeks);
  const thisWeekOn = !!season && !!odds && String(odds.season) === season.season && odds.status === 'live' && odds.picks.games.length + (odds.picks.played?.length ?? 0) > 0;
  if (season && lateEntry.current === null) lateEntry.current = performance.now() - born.current > 600;
  const paneEnters = paneDir !== 0 || lateEntry.current === true;
  return (
    <div ref={arrive} className="season rv-load-in container mx-auto space-y-4 px-4 py-4 sm:py-6">
      <section aria-labelledby="season-heading" className="sx-sec">
        <SectionHeader
          className={IS_NFL ? 'sx-titlerow' : undefined}
          icon={Flag}
          kicker={IS_NFL && season && !season.superBowl ? (nowPhrase(season.weeks) ? `In progress · ${nowPhrase(season.weeks)}` : 'In progress') : isLive ? 'Live from the save' : 'Season'}
          title={<span id="season-heading">Season {shown ?? ''}</span>}
          right={
            <div className="flex flex-wrap items-center gap-2">
              {IS_NFL && <NextUpLamp odds={odds} show={nextUpOn} />}
              {options.length > 1 && (
                <PixelStepper
                  label="Season"
                  value={Number(shown)}
                  values={options.map(Number)}
                  format={(v) => (live1(String(v)) ? `${v} LIVE` : String(v))}
                  onChange={(v) => pickYear(String(v))}
                />
              )}
            </div>
          }
        />
        {loadingSeason ? (
          <PixelLoader label="Season" what={`the ${shown} season`} minHeight="40dvh" className="justify-start pt-[8dvh]" />
        ) : season && IS_NFL ? (
          <>
            <NextUpStrip odds={odds} show={nextUpOn && String(odds?.season) === season.season} />
            <TopStories />
            <PageTabBar barRef={barRef} className="sx-panebar">
              <PageTabs<SeasonPane> label="Season views" value={pane} onChange={pickPane} tabs={PANE_TABS} />
            </PageTabBar>
            <div ref={swipeRef} key={pane} data-view-dir={paneDir || undefined} data-mo-stack={paneEnters ? undefined : ''} className={cn('sx-pane space-y-4', paneEnters && 'rv-view-in')}>
              {pane === 'scores' && (
                <>
                  {thisWeekOn ? <ThisWeek odds={odds!} /> : <SeasonJumbo season={season} live={isLive || !season.superBowl} />}
                  {thisWeekOn && (
                    <Later step={1}>
                      <Pickem odds={odds!} />
                    </Later>
                  )}
                  {/* Under This Week's schedule nothing else: the reel, the scores browser and Around the league went (owner: "everything underneath the schedule ... I have never used and I think is redundant"). */}
                  {rest && !thisWeekOn && (
                    <>
                      {!isLive && (
                        <div className="sx-block">
                          <HighlightReel season={season} stars={stars} />
                        </div>
                      )}
                      <Later step={1}>
                        <ScoresBrowser year={shown ? seasonNum(shown) : undefined} />
                      </Later>
                      <Later step={2}>
                        <CrowdDivider />
                        <AroundTheLeague season={season} stars={stars} />
                      </Later>
                    </>
                  )}
                </>
              )}
              {pane === 'standings' && (
                <>
                  <SeasonClubWall season={season} live={isLive} upcoming={upcoming && String(upcoming.season) === season.season ? upcoming.games : undefined} />
                  <Later step={1}>
                    <FullTable season={season} />
                  </Later>
                </>
              )}
              {pane === 'leaders' && (
                <>
                  <SeasonLeaders season={Number(season.season)} inProgress={!season.superBowl} />
                  {isLive && <LiveSections.Players s={live!} lookup={lookup} />}
                  {!isLive && live && shown === seasonLabel(live.season) && <LiveSections.Players s={live} lookup={lookup} final />}
                  <Later step={1}>
                    {season.league && (
                      <div className="sx-block">
                        <SectionTitle kicker={scoringKicker} glyph={BarChart3}>{season.season} by the numbers</SectionTitle>
                        <NumbersStrip season={season} />
                        <WeeklyChart season={season} />
                      </div>
                    )}
                  </Later>
                  <Later step={2}>{isLive ? <LiveSections.Injuries s={live!} /> : <NflInjuryReport lookup={lookup} season={Number(season.season)} />}</Later>
                </>
              )}
              {pane === 'playoffs' && (
                <>
                  {odds && String(odds.season) === season.season && !season.superBowl && !season.playoffs?.length && <PlayoffRace odds={odds} through={scoredWeeks} table={season.table} />}
                  <PlayoffBracket season={season} />
                </>
              )}
              {pane === 'power' && (
                <>
                  <PowerLadder season={season} />
                  <Later step={1}>
                    <PowerAdvanced season={season} />
                  </Later>
                </>
              )}
            </div>
          </>
        ) : season ? (
          <>
            {IS_NFL && <SeasonJumbo season={season} live={isLive || !season.superBowl} />}
            {IS_NFL && <NextUpStrip odds={odds} show={nextUpOn && String(odds?.season) === season.season} />}
            {IS_NFL && <PlayoffBracket season={season} />}
            {rest && (
              <>
                {IS_NFL && <CrowdDivider />}
                {IS_NFL && <SeasonClubWall season={season} live={isLive} upcoming={upcoming && String(upcoming.season) === season.season ? upcoming.games : undefined} />}
                {IS_NFL && odds && String(odds.season) === season.season && !season.superBowl && !season.playoffs?.length && <PlayoffRace odds={odds} through={scoredWeeks} table={season.table} />}
                {IS_NFL && odds && String(odds.season) === season.season && odds.status === 'live' && <ThisWeek odds={odds} />}
                {IS_NFL && <SeasonLeaders season={Number(season.season)} inProgress={!season.superBowl} />}
                {IS_NFL && <CrowdDivider />}
                {IS_NFL && <PowerLadder season={season} />}
                {IS_NFL && <PowerAdvanced season={season} />}
                {!IS_NFL && (
                  <>
                    <SeasonScoreboard season={season} status={isLive ? liveStatus(season) : undefined} badge={isLive ? perfectWatch(live!, season) : undefined} />
                    <ClubSplits season={season} />
                    <GameLog season={season} />
                  </>
                )}
                {IS_NFL && <CrowdDivider />}
                <AroundTheLeague season={season} stars={stars} />
                {isLive && <LiveSections.Players s={live!} lookup={lookup} />}
                {/* a finished season the save still holds (pulled after its Super Bowl): its award ratings and leaders, final */}
                {!isLive && live && shown === seasonLabel(live.season) && <LiveSections.Players s={live} lookup={lookup} final />}
                {season.league && (
                  <div className="sx-block">
                    <SectionTitle kicker={scoringKicker} glyph={BarChart3}>{season.season} by the numbers</SectionTitle>
                    <NumbersStrip season={season} />
                    <WeeklyChart season={season} />
                  </div>
                )}
                {IS_NFL ? <FullTable season={season} /> : <LeagueTable season={season} />}
                {!isLive && (
                  <div className="sx-block">
                    {!IS_NFL && <SectionTitle icon={Trophy}>Notable games</SectionTitle>}
                    {IS_NFL ? <HighlightReel season={season} stars={stars} /> : <NotableGames season={season} />}
                  </div>
                )}
                {IS_NFL && <CrowdDivider />}
                {isLive && <LiveSections.Injuries s={live!} />}
                {IS_NFL && !isLive && <NflInjuryReport lookup={lookup} season={Number(season.season)} />}
              </>
            )}
          </>
        ) : (
          <NoScores season={shown ?? 'This season'} available={options} onSeason={pickYear} />
        )}
      </section>


      {!IS_NFL && rest && (schedule.records.length > 0 || Object.keys(schedule.headToHead).length > 0 || !!live?.coachHistory?.length) && (
        <section aria-labelledby="alltime-heading" className="space-y-4 rounded-xl border border-border/40 bg-card p-3 sm:p-4">
          <div>
            <h2 id="alltime-heading" className="flex items-center gap-2 font-display text-lg font-bold uppercase tracking-wide">
              <History className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> All-time
            </h2>
            <p className="text-xs text-muted-foreground">The coach's playoff history from the save; game records and head-to-head from every season with weekly scores{span ? ` (${span})` : ''}.</p>
          </div>
          {!!live?.coachHistory?.length && <PlayoffHistory history={live.coachHistory} />}
          <GameRecords records={schedule.records} />
          <HeadToHeadGrid h2h={schedule.headToHead} span={span || undefined} />
        </section>
      )}
    </div>
  );
};

export default SeasonTab;
