import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import type { LeagueData, Player } from '@/types/player';
import { METRIC_BY_ID, buildContext, evaluateMetric, leaguePlayers, type AdvContext, type AdvMetric } from '@/config/advanced';
import TeamLogo from '../../brand/TeamLogo';
import FitName from '../FitName';
import MetricLabel from './MetricLabel';
import { Reveal, ViewCount, stag } from '@/components/motion/Reveal';
import { GRID_ITEM, gridVars } from '../grid';
import { peekProps } from '@/components/peek/peekProps';
import { ClubWatermark, StageFigure } from '../visual/ClubStage';
import { clubStyle } from '../visual/clubTone';
import { displayName } from '@/utils/displayName';

type Select = (p: Player) => void;

interface Insight {
  metric: AdvMetric;
  caption: string;
  player: Player;
  value: number;
}

/** Leader tiles need a real sample (owner: a 444.4 award rate from a few games is an artefact) */
const TILE_MIN: Record<string, (p: Player) => boolean> = {
  passerRating: (p) => ((p as { attempts?: number }).attempts ?? 0) >= 1500,
  impactPerGame: (p) => p.games >= 48,
  vorPer16: (p) => p.games >= 60,
  awardRate: (p) => p.games >= 60,
};

/** League-wide best for a metric across every position it applies to. */
const bestAcross = (players: Player[], ctx: AdvContext, id: string, caption: string): Insight | null => {
  const metric = METRIC_BY_ID.get(id);
  if (!metric) return null;
  const best = metric.positions
    .flatMap((pos) => evaluateMetric(players, metric, pos, ctx).rows)
    .filter((r) => (TILE_MIN[id] ? TILE_MIN[id](r.player) : true))
    .sort((a, b) => (metric.lowerIsBetter ? a.value - b.value : b.value - a.value))[0];
  return best ? { metric, caption, player: best.player, value: best.value } : null;
};

const InsightTile = ({ insight, index, onSelect }: { insight: Insight; index: number; onSelect: Select }) => (
  <li
    className={`${GRID_ITEM} glass-card cs-card cs-flat cs-card--fig ix-card mo-rise flex flex-col gap-1 p-3`}
    style={{ ...clubStyle(insight.player), ...stag(index, 70) }}
    onClick={(e) => {
      if (!(e.target as HTMLElement).closest('button, a')) onSelect(insight.player);
    }}
  >
    <ClubWatermark player={insight.player} />
    <StageFigure player={insight.player} action="celebrate" />
    <MetricLabel metric={insight.metric} className="font-display text-xs font-bold uppercase tracking-wider cs-flat__sub" />
    <span className="cs-flat__big font-display text-3xl font-extrabold leading-none sm:text-4xl">
      <ViewCount value={insight.value} decimals={insight.metric.decimals} suffix={insight.metric.suffix ?? ''} />
    </span>
    <button
      type="button"
      {...peekProps(insight.player)}
      onClick={() => onSelect(insight.player)}
      className="flex min-w-0 items-center gap-1.5 rounded text-left text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white max-sm:items-start"
    >
      {insight.player.team && <TeamLogo team={insight.player.team} size={18} decorative backed />}
      <span className="truncate max-sm:whitespace-normal max-sm:leading-tight max-sm:[overflow-wrap:anywhere]"><FitName name={displayName(insight.player.name)} /></span>
      <span className="shrink-0 font-pixel text-[9px] cs-flat__sub">{insight.player.position}</span>
    </button>
    <span className="mt-auto pt-1 text-[11px] cs-flat__sub">{insight.caption}</span>
  </li>
);

/** The four league bests (Home's Analytics Lab: cards only; the charts are LabCharts, on Graphs) */
// Built once per league load, in short tasks: Home is visited again and again, and the four leaders walk every position's
// metrics (~70 ms on a phone in one block)
const LEADERS = new WeakMap<object, Insight[]>();
const tick = () => new Promise<void>((r) => window.setTimeout(r, 0));
const SPECS: [string, string][] = [
  ['vorPer16', 'Most value over replacement per season, any position'],
  ['passerRating', 'Best career passer rating'],
  ['impactPerGame', 'Most sacks + INT + FF per game'],
  ['awardRate', 'Most hardware per 100 games'],
];
const useLeaders = (data: LeagueData): Insight[] | null => {
  const [out, setOut] = useState<Insight[] | null>(() => LEADERS.get(data) ?? null);
  useEffect(() => {
    if (LEADERS.has(data)) {
      setOut(LEADERS.get(data)!);
      return;
    }
    let dead = false;
    (async () => {
      const players = leaguePlayers(data);
      await tick();
      const ctx = buildContext(players);
      const found: Insight[] = [];
      for (const [id, caption] of SPECS) {
        await tick();
        const x = bestAcross(players, ctx, id, caption);
        if (x) found.push(x);
      }
      LEADERS.set(data, found);
      if (!dead) setOut(found);
    })();
    return () => {
      dead = true;
    };
  }, [data]);
  return out;
};

/** The four league bests (Home's Analytics Lab: cards only; the charts are LabCharts, on Graphs) */
const LabLeaders = ({ data, onSelect }: { data: LeagueData; onSelect: Select }) => {
  const insights = useLeaders(data);
  if (insights && insights.length === 0) return null;
  // until the cards are built the section holds its place
  if (!insights) return <section id="analytics" aria-busy="true" className="min-h-[540px] sm:min-h-[260px]" />;
  return (
    <section id="analytics" aria-labelledby="analytics-title" className="scroll-mt-20 space-y-3">
      <h2 id="analytics-title" className="section-title text-2xl">
        <FlaskConical className="h-5 w-5 text-gold" aria-hidden="true" />
        Analytics Lab
      </h2>
      <Reveal as="ul" className="flex flex-wrap gap-3" style={gridVars(insights.length, { base: 2, sm: 2, lg: 4 })} aria-label="League bests">
        {insights.map((i, n) => (
          <InsightTile key={i.metric.id} insight={i} index={n} onSelect={onSelect} />
        ))}
      </Reveal>
    </section>
  );
};


export default LabLeaders;
