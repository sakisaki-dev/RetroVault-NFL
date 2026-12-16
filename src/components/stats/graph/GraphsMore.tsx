import { useAutoReveal } from '@/components/motion/Reveal';
import { useMemo } from 'react';
import type { LeagueData, Player } from '@/types/player';
import DeferredSection from '@/components/ui/DeferredSection';
import LabCharts from '../analytics/AnalyticsLab';
import LeagueGallery from '../visual/LeagueGallery';
import LeagueShape from '../visual/LeagueShape';
import RecordBook from '../RecordBook';
import CrowdDivider from '../visual/CrowdDivider';
import '../visual/statsArena.css';
import { LEADER_IDS, pickBoards, topBook } from '../records';

/**
 * The long charts that used to be the Insights sub-tab (lab charts, League Landscape, League Shape, Efficiency Leaders),
 * below the Graph Builder. Its own chunk; each section mounts as it nears the screen (DeferredSection).
 */
const GraphsMore = ({ data, onSelect }: { data: LeagueData; onSelect: (p: Player) => void }) => {
  const book = useMemo(() => topBook(data), [data]);
  const leaders = useMemo(() => pickBoards(book.boards, LEADER_IDS), [book]);
  const autoReveal = useAutoReveal<HTMLDivElement>();
  return (
    <div ref={autoReveal} className="stats-arena flex flex-col gap-10">
      <CrowdDivider />
      <DeferredSection ids={['analytics-charts']} minHeight={[3300, 2600]}>
        <LabCharts data={data} onSelect={onSelect} />
      </DeferredSection>
      <DeferredSection ids={['landscape']} minHeight={[2200, 1500]}>
        <LeagueGallery data={data} onSelect={onSelect} />
      </DeferredSection>
      <DeferredSection ids={['league-shape']} minHeight={[1650, 1200]}>
        <LeagueShape data={data} onSelect={onSelect} />
      </DeferredSection>
      <DeferredSection ids={['efficiency']} minHeight={[1900, 1070]}>
        <RecordBook leaders={leaders} pace={book.pace} onSelect={onSelect} />
      </DeferredSection>
    </div>
  );
};

export default GraphsMore;
