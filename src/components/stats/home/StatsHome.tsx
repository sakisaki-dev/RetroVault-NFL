import { lazy, Suspense } from 'react';
import type { LeagueData, Player } from '@/types/player';
import DeferredSection from '@/components/ui/DeferredSection';
import { Reveal } from '@/components/motion/Reveal';
import { useDeferredStage } from '@/hooks/useDeferredStage';
import { RecordStrip } from '../RecordBook';
import StatsStadium from '../visual/StatsStadium';
import CrowdDivider from '../visual/CrowdDivider';
import HiddenGems from '../HiddenGems';
import StatsDoors from './StatsDoors';
import type { RecordBoardData, RecordBook } from '../records';
import './statsDoors.css';

// the lab's four leader cards pull in the metric engine: their own small chunk, mounted after the first screen
const LabLeaders = lazy(() => import('../analytics/LabLeaders'));

/**
 * Stats › Home (owner: "most visits to Stats are to browse who's best, not to sort a table"): the stadium opener, the
 * record book as a swipe row, the lab's leader cards, a hidden-gems preview, then doors into the rest. Only the opener
 * builds in the first frame; the record row mounts the frame after, the rest as it nears the screen.
 */
const StatsHome = ({ data, book, headline, players, onSelect }: { data: LeagueData; book: RecordBook; headline: RecordBoardData[]; players: Player[]; onSelect: (p: Player) => void }) => {
  // one stage per painted frame: the opener, then the record row, then the lab, then the gems, then the doors (each a short task)
  const { stage } = useDeferredStage(true, 4);
  return (
    <>
      <StatsStadium data={data} book={book} headline={headline} onSelect={onSelect} />

      {stage >= 1 ? (
        headline.length > 0 && (
          <Reveal>
            <div className="mo-rise">
              <RecordStrip headline={headline} players={players} onSelect={onSelect} carousel />
            </div>
          </Reveal>
        )
      ) : (
        <div id="record-book" style={{ minHeight: 300 }} aria-busy="true" />
      )}

      {stage >= 2 && (
        <>
          <CrowdDivider />
          <DeferredSection ids={['analytics']} minHeight={[520, 260]}>
            <Suspense fallback={null}>
              <LabLeaders data={data} onSelect={onSelect} />
            </Suspense>
          </DeferredSection>
        </>
      )}
      {stage >= 3 && (
        <DeferredSection ids={['hidden-gems']} minHeight={[640, 420]}>
          <HiddenGems data={data} onSelect={onSelect} preview />
        </DeferredSection>
      )}
      {stage >= 4 && <StatsDoors players={players} />}
    </>
  );
};

export default StatsHome;
