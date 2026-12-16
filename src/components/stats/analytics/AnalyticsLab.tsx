import { useMemo, useState } from 'react';
import { labTakeaway } from '../takeaways';
import SectionIntro from '../SectionIntro';
import { SlidersHorizontal } from 'lucide-react';
import type { LeagueData, Player, Position } from '@/types/player';
import { METRIC_BY_ID, POSITIONS, buildContext, leaguePlayers, type AdvMetric } from '@/config/advanced';
import { POSITION_NAMES } from '@/utils/playerMeta';
import Chips from './Chips';
import MetricLeaderboard from './MetricLeaderboard';
import PlusHeatTable from './PlusHeatTable';
import ValueAcrossBoard from './ValueAcrossBoard';
import LabGraphs from '../graph/LabGraphs';
import LegendsToggle from '../visual/LegendsToggle';
import { useOverlayLegends } from '../visual/useIncludeLegends';
import { useGraphDeps } from '../graph/useGraphDeps';
import { DEFAULT_CONFIG, useSavedPresets, type GraphConfig } from '../graph/graphConfig';
import { lastGraph, openInGraphs } from '../graph/graphPrefs';
import { useHubRoute } from '../hub/hashRoute';
import LegacyMix from './LegacyMix';

type Select = (p: Player) => void;

/** The lab's long charts (Value per game, the position leaderboard and index grid, Peak vs longevity, Legacy mix): Stats › Graphs. */
const LabCharts = ({ data, onSelect }: { data: LeagueData; onSelect: Select }) => {
  const players = useMemo(() => leaguePlayers(data), [data]);
  const ctx = useMemo(() => buildContext(players), [players]);
  const positions = POSITIONS.filter((pos) => players.some((p) => p.position === pos));
  const [position, setPosition] = useState<Position>(positions[0] ?? 'QB');
  const legends = useOverlayLegends();
  const deps = useGraphDeps(players);
  const { presets, remove } = useSavedPresets();

  // Graph Builder: the same page, a section above
  const { navigate } = useHubRoute();
  const openBuilder = (c: GraphConfig) => openInGraphs(navigate, c);

  const takeaway = useMemo(
    () => labTakeaway(players, ctx, ['vorPer16', 'passerRating', 'impactPerGame', 'awardRate'].map((id) => METRIC_BY_ID.get(id)).filter((m): m is AdvMetric => !!m)),
    [players, ctx],
  );

  if (players.length === 0) return null;

  return (
    <section id="analytics-charts" aria-labelledby="analytics-charts-title" className="scroll-mt-20 space-y-4">
      <div className="space-y-1">
        <h2 id="analytics-charts-title" className="section-title text-2xl">
          <SlidersHorizontal className="h-5 w-5 text-gold" aria-hidden="true" />
          Lab Charts
        </h2>
        <SectionIntro id="analytics-charts" takeaway={takeaway}>
          Career-total rates and indexes. Tap an underlined metric for its formula.
        </SectionIntro>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <LegendsToggle />
        </div>
      </div>

      <ValueAcrossBoard players={players} onSelect={onSelect} />

      <div className="glass-card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <span id="lab-pos-label" className="font-display text-sm font-bold uppercase tracking-wide text-muted-foreground">
          Position
        </span>
        <Chips
          label="Position for the leaderboard, + index grid and efficiency chart"
          value={position}
          onChange={setPosition}
          options={positions.map((p) => ({ value: p, label: p, title: POSITION_NAMES[p] }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <MetricLeaderboard players={players} ctx={ctx} position={position} extras={legends} onSelect={onSelect} />
        <PlusHeatTable players={players} ctx={ctx} position={position} extras={legends} onSelect={onSelect} />
      </div>

      <LabGraphs
        players={players}
        legends={legends}
        deps={deps}
        position={position}
        presets={presets}
        onRemovePreset={remove}
        onSelect={onSelect}
        onOpenBuilder={openBuilder}
      />

      <LegacyMix players={players} onSelect={onSelect} />
    </section>
  );
};

export default LabCharts;
