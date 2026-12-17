import { useDeferredValue, useMemo, useState } from 'react';
import { useStages } from '@/hooks/useStages';
import { Gem, Search, TrendingDown, TrendingUp } from 'lucide-react';
import { ArcadeToggle, PixelSelect } from '@/components/arcade';
import type { OwnedAuto, OwnedCard } from '@/utils/collection';
import { marketIndex, marketMovers, marketNews, pctChange, type MarketHistory } from '@/utils/cardMarket';
import { useMarket } from '@/utils/useMarket';
import type { CardInfo } from '../useCardPool';
import { Board, IndexHeader, NewsChips, Ticker } from './MarketParts';
import type { MarketRow } from './marketRows';
import Heatmap from './Heatmap';
import Portfolio from './Portfolio';
import './market.css';
import PixelLoader from '@/components/ui/PixelLoader';

type Period = 'last' | 'all';

interface MarketViewProps {
  byKey: Map<string, CardInfo>;
  owned: Record<string, OwnedCard>;
  /** Owned autographs (counted in the portfolio) */
  autos?: OwnedAuto[];
  onOpen: (info: CardInfo, list: CardInfo[]) => void;
}

const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'];
const LIST = 5;
const TICKER = 16;
const HEAT = 70;

/** Every card in the latest snapshot with his value, change over the period and value history. */
const allRows = (history: MarketHistory, period: Period, byKey: Map<string, CardInfo>): MarketRow[] => {
  const latest = history[history.length - 1];
  const moves = new Map(marketMovers(history, period).map((m) => [m.key, m]));
  return Object.entries(latest.players).flatMap(([key, p]) => {
    const info = byKey.get(key);
    if (!info) return [];
    const m = moves.get(key);
    // the sparkline is read only for the few rows that draw one: built on first use, not for every card up front
    let spark: number[] | undefined;
    return [
      {
        key,
        value: p.value,
        before: m?.before ?? p.value,
        change: m?.change ?? 0,
        info,
        get spark() {
          return (spark ??= history.flatMap((s) => (s.players[key] ? [s.players[key].value] : [])));
        },
      },
    ];
  });
};

/**
 * Card market on the Collection page, a trading floor: "market open" header with the RVX index, an LED ticker tape
 * of the biggest movers, generated news, gainers / losers leaderboards and the most valuable cards as rich tiles,
 * a value heatmap by position, and the owner's portfolio. Filters: since the last update or all time, position,
 * name search. Prices come from public/data/market.json; any player opens his card.
 */
const MarketView = ({ byKey, owned, autos, onOpen }: MarketViewProps) => {
  const history = useMarket();
  // the view mounts in steps (header and filters, boards, heatmap, portfolio), never as one long task while the page scrolls
  const stage = useStages(4, !!history);
  const ready = !!history && stage >= 1; // the first frame after the file arrives is only the loader; the memos below run in the step after it
  const [period, setPeriod] = useState<Period>('last');
  const [pos, setPos] = useState<string>('all');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => (ready && history?.length ? allRows(history, period, byKey) : []), [ready, history, period, byKey]);
  const index = useMemo(() => (ready && history ? marketIndex(history) : []), [ready, history]);
  const news = useMemo(() => (ready && history ? marketNews(history, 8) : []), [ready, history]);

  const q = useDeferredValue(query).trim().toLowerCase(); // typing never waits for the list
  const filtered = useMemo(
    () => rows.filter((r) => (pos === 'all' || r.info.player.position === pos) && (!q || r.info.player.name.toLowerCase().includes(q))),
    [rows, pos, q],
  );
  const moving = useMemo(() => filtered.filter((r) => Math.abs(r.change) >= 0.0005), [filtered]);
  const ticker = useMemo(() => [...moving].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, TICKER), [moving]);
  const gainers = useMemo(() => moving.filter((r) => r.change > 0).sort((a, b) => b.change - a.change).slice(0, LIST), [moving]);
  const losers = useMemo(() => moving.filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, LIST), [moving]);
  const heat = useMemo(() => [...filtered].sort((a, b) => b.value - a.value).slice(0, HEAT), [filtered]);
  const valuable = useMemo(() => heat.slice(0, LIST), [heat]); // the top of the same ordering

  if (!history || !ready) return <PixelLoader label="Market" what="the market" minHeight={360} />;
  const latest = history[history.length - 1];
  if (!latest) return null;
  const prev = history[history.length - 2];
  const sinceLabel = period === 'last' ? (prev ? `since ${prev.label}` : 'first update') : `since ${history[0].label}`;
  const idxNow = index[index.length - 1]?.value ?? 1000;
  const idxBefore = period === 'last' ? index[index.length - 2]?.value : index[0]?.value;
  const open = (r: MarketRow, list: MarketRow[]) =>
    onOpen(
      r.info,
      list.map((x) => x.info),
    );
  const filterNote = pos !== 'all' || q ? ` (${filtered.length} match${filtered.length === 1 ? '' : 'es'})` : '';

  return (
    <div className="mk space-y-3">
      <IndexHeader index={index} latest={latest.label} sinceLabel={sinceLabel} change={pctChange(idxNow, idxBefore)} cards={Object.keys(latest.players).length} />

      <Ticker rows={ticker} label={`Ticker: biggest movers ${sinceLabel}`} onOpen={(r) => open(r, ticker)} />

      <NewsChips
        news={news}
        onOpen={(n) => {
          const info = byKey.get(n.key);
          if (info) onOpen(info, [info]);
        }}
      />

      <div className="mk-filters" role="group" aria-label="Market filters">
        <ArcadeToggle<'last' | 'all'>
          label="Change since"
          size="sm"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'last', label: 'Last update' },
            { value: 'all', label: 'All time' },
          ]}
        />
        <PixelSelect<string>
          label="Position"
          prefix="POS"
          value={pos}
          onChange={setPos}
          options={['all', ...POSITIONS].map((p) => ({ value: p, label: p === 'all' ? 'All' : p }))}
        />
        <label className="mk-search rv-search">
          <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Search players</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search players" inputMode="search" />
        </label>
        <span className="sr-only" aria-live="polite">
          {filterNote}
        </span>
      </div>

      {stage >= 2 && (
      <div className="mk-grid">
        <Board
          title={`Top gainers${filterNote}`}
          icon={<TrendingUp className="h-4 w-4 text-turf" aria-hidden="true" />}
          rows={gainers}
          bars
          onOpen={open}
          empty={`No gainers ${sinceLabel}.`}
          className="mk-board--up"
        />
        <Board
          title="Top losers"
          icon={<TrendingDown className="h-4 w-4 text-flag" aria-hidden="true" />}
          rows={losers}
          bars
          onOpen={open}
          empty={`No losers ${sinceLabel}.`}
          className="mk-board--down"
        />
        <Board title="Most valuable" icon={<Gem className="h-4 w-4 text-gold" aria-hidden="true" />} rows={valuable} onOpen={open} empty="No cards match." />
      </div>
      )}

      {stage >= 3 && (
      <div className="mk-grid mk-grid--wide">
        <div className="mk-board">
          <h3 className="mk-list__title">Heatmap</h3>
          <p className="mb-2 text-xs text-muted-foreground">
            Top {Math.min(HEAT, heat.length)} by value · colour: change {sinceLabel}
          </p>
          {heat.length ? <Heatmap rows={heat} onOpen={(r) => open(r, heat)} /> : <p className="mk-list__empty">No cards match.</p>}
        </div>
        {stage >= 4 && <Portfolio history={history} owned={owned} autos={autos} byKey={byKey} period={period} sinceLabel={sinceLabel} onOpen={onOpen} />}
      </div>
      )}
    </div>
  );
};

export default MarketView;
