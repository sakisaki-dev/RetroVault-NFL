import { useAutoReveal } from '@/components/motion/Reveal';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import PixelLoader from '@/components/ui/PixelLoader';
import { useLeague } from '@/context/LeagueContext';
import type { Player } from '@/types/player';
import PlayerCardLayer from '../player/PlayerCardLayer';
import { useNewSlot } from '@/utils/slot';
import StatsHome from '../stats/home/StatsHome';
import PlayersLobby from '../stats/players/PlayersLobby';
import '../stats/visual/statsArena.css';
import { HEADLINE_IDS, pickBoards, topBook } from '../stats/records';
import StatsHub from '../stats/hub/StatsHub';
import { ClockPage, GamePage, GraphsPage, HeadToHead, PlayerDeepDive, TeamRankingsTab, ViewLoading, prefetchStatsSub } from '../stats/hub/lazyViews';
import { STATS_SUBS, lastNavHero, useHubRoute, type StatsSub } from '../stats/hub/hashRoute';
import { GameSkeleton } from '@/components/game/GameSkeleton';
import { useSlideDir } from '@/hooks/useSlideDir';
import type { Position } from '@/types/player';
import { cn } from '@/lib/utils';

/**
 * Stats hub. A sticky sub-nav switches between Home (the opener, record book, lab leaders, gems, doors), Players (position
 * lobby: podium, top 10, the full table), Teams, Graphs (the Graph Builder, then the long charts), Head-to-Head and Deep Dive (one player, full width). The sub-tab lives in the
 * URL hash (see stats/hub/hashRoute.ts).
 */
const CareerTab = () => {
  const { careerData, isLoading, getAllPlayers } = useLeague();
  const { route, navigate } = useHubRoute();
  // The open player card lives in a slot: opening it re-renders the card only, not the whole hub behind it
  const cardSlot = useNewSlot<Player | null>(null);
  const setSelectedPlayer = cardSlot.set;
  const sub: StatsSub = route.sub ?? 'home';
  // UX audit 3.2: this tab's own mount is already the outer .rv-view-in entrance (Index.tsx), so the first sub-route's
  // wrapper stays still; any later sub-route change (Teams to Graphs, and back to the first) animates once
  const [firstSub] = useState(sub);
  const [moved, setMoved] = useState(false);
  useEffect(() => {
    if (sub !== firstSub) setMoved(true);
  }, [sub, firstSub]);
  const enters = moved || sub !== firstSub;
  const subDir = useSlideDir(STATS_SUBS.indexOf(sub));
  // a hero flying with this page change (utils/hero.ts): the sub-page only fades, and keeps doing so on later renders
  const heroSub = useRef({ sub, hero: false });
  if (heroSub.current.sub !== sub) heroSub.current = { sub, hero: lastNavHero() };
  // Closing the Deep Dive (Back, its X, the swipe): the page under it returns on the touch Back slide (index.css
  // rv-back-in), Home and Players included (they cut in before), unless a hero flies home. Held for as long as that
  // page stays, so a later re-render never changes a running animation's length.
  const diveRef = useRef({ sub, back: false });
  if (diveRef.current.sub !== sub) diveRef.current = { sub, back: diveRef.current.sub === 'deepdive' && !heroSub.current.hero };
  const diveBack = diveRef.current.back ? 'dive' : undefined;
  const autoReveal = useAutoReveal<HTMLDivElement>();

  const book = useMemo(() => topBook(careerData), [careerData]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const players = useMemo(() => getAllPlayers(), [getAllPlayers, careerData]);
  const leaguePlayers = useMemo(() => players.filter((p) => !p.isRealLegend), [players]);


  if (!careerData) {
    // The league loads from the bundled data file; this only shows for a moment (or if that file is missing).
    return <PixelLoader label="Stats" what="the league" minHeight="70dvh" className="container justify-start pt-[18dvh]" />;
  }

  if (isLoading) {
    return <PixelLoader label="Stats" what="league data" minHeight="70dvh" className="container justify-start pt-[18dvh]" />;
  }

  const headline = pickBoards(book.boards, HEADLINE_IDS);
  // Stats › Players keeps its position and the full table in the URL (#stats/players?pos=QB&all=1)
  const pos = (route.q?.pos as Position | undefined) ?? 'QB';
  const all = route.q?.all === '1';

  return (
    <StatsHub
      sub={sub}
      section={route.section}
      onSubChange={(s) => navigate({ tab: 'career', sub: s })}
      players={players}
      onOpenPlayer={setSelectedPlayer}
      onPrefetch={prefetchStatsSub}
    >
      {/* Each sub-tab cross-fades in with a short rise (.rv-view-in). The switch is a transition (hashRoute), and the
          Suspense below stays mounted, so the old sub-tab stays up until a lazy one has loaded. */}
      {/* Home: the opener, the record book, the lab's leaders, gems and the doors */}
      {sub === 'home' && (
        <div ref={autoReveal} data-view-dir={subDir || undefined} data-back={diveBack} className={cn(enters && 'rv-view-in', 'stats-arena container flex flex-col gap-8 py-6 sm:gap-10 sm:py-8')}>
          <StatsHome data={careerData} book={book} headline={headline} players={players} onSelect={setSelectedPlayer} />
        </div>
      )}

      {/* Players: the lobby. The search, a puck per position, the podium and top 10, then the full table on request */}
      {sub === 'players' && (
        <div ref={autoReveal} data-view-dir={subDir || undefined} data-back={diveBack} className={cn(enters && 'rv-view-in', 'stats-arena container py-6 sm:py-8')}>
          <PlayersLobby
            data={careerData}
            players={leaguePlayers}
            pos={pos}
            all={all}
            onPos={(p) => navigate({ tab: 'career', sub: 'players', q: all ? { pos: p, all: '1' } : { pos: p } }, { replace: true })}
            onAll={(on) => navigate({ tab: 'career', sub: 'players', q: on ? { pos, all: '1' } : { pos } })}
            onSelect={setSelectedPlayer}
          />
        </div>
      )}

      <Suspense fallback={sub === 'game' ? <GameSkeleton id={route.q?.id} /> : <ViewLoading label={sub} />}>
      <div key={sub} ref={sub === 'teams' ? autoReveal : undefined} data-view-dir={subDir || undefined} data-back={diveBack} className={diveBack || !(sub === 'home' || sub === 'players' || !enters) ? cn('rv-view-in', heroSub.current.hero && 'rv-view-fade') : undefined}>
      {sub === 'teams' && <TeamRankingsTab />}
      {sub === 'game' && <GamePage gameId={route.q?.id} />}

      {/* Graph Builder full page (src/components/stats/graph); the URL's gx / gy / pos… are the chart. */}
      {sub === 'graphs' && <GraphsPage data={careerData} onSelect={setSelectedPlayer} />}

      {sub === 'h2h' && (
        <div className="container py-6 sm:py-8">
          <HeadToHead data={careerData} onSelect={setSelectedPlayer} />
        </div>
      )}

      {/* Deep Dive (src/components/stats/comps): one player, full width. The hash's ?p= is the player (none = empty state). */}
      {sub === 'deepdive' && (
        <div className="container py-6 sm:py-8">
          <PlayerDeepDive
            data={careerData}
            onSelect={setSelectedPlayer}
            initialPlayerKey={route.p}
            onPlayerChange={(key) => navigate({ tab: 'career', sub: 'deepdive', p: key })}
          />
        </div>
      )}

      {/* The Clock (src/components/clock): ages from the live save; the view is the hash's section */}
      {sub === 'clock' && <ClockPage players={players} onSelect={setSelectedPlayer} />}
      </div>
      </Suspense>

      <PlayerCardLayer slot={cardSlot} career />
    </StatsHub>
  );
};

export default CareerTab;
