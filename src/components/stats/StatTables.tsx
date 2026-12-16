import { useDeferredValue, useMemo, useState } from 'react';
import { tablesTakeaway } from './takeaways';
import SectionIntro from './SectionIntro';
import { Search, SlidersHorizontal, Table2, UserPlus } from 'lucide-react';
import type { LeagueData, Player, Position } from '@/types/player';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';
import { findNFLTeam } from '@/utils/nflTeams';
import TeamFilterButtons from '../TeamFilterButtons';
import PlayerEditDialog from '../PlayerEditDialog';
import QBTable from '../tables/QBTable';
import RBTable from '../tables/RBTable';
import ReceiverTable from '../tables/ReceiverTable';
import OLTable from '../tables/OLTable';
import DefenseTable from '../tables/DefenseTable';
import KickerTable from '../tables/KickerTable';
import { LeaderPool, TableLimit } from '../tables/PlayerStatTable';

export const TABS: { pos: Position; key: keyof Omit<LeagueData, 'metadata'>; label: string }[] = [
  { pos: 'QB', key: 'quarterbacks', label: 'Quarterbacks' },
  { pos: 'RB', key: 'runningbacks', label: 'Running Backs' },
  { pos: 'WR', key: 'widereceivers', label: 'Wide Receivers' },
  { pos: 'TE', key: 'tightends', label: 'Tight Ends' },
  { pos: 'OL', key: 'offensiveline', label: 'Offensive Line' },
  { pos: 'LB', key: 'linebackers', label: 'Linebackers' },
  { pos: 'DB', key: 'defensivebacks', label: 'Defensive Backs' },
  { pos: 'DL', key: 'defensiveline', label: 'Defensive Line' },
  { pos: 'K', key: 'kickers', label: 'Kickers' },
];

const matchesSearch = (p: Player, q: string) =>
  !q || p.name.toLowerCase().includes(q) || (p.nickname ?? '').toLowerCase().includes(q);

interface TablesProps {
  data: LeagueData;
  /** The position shown, when the page owns it (Stats › Players keeps it in the URL) */
  pos?: Position;
  onPos?: (pos: Position) => void;
  /** Only the top N by the headline stat, no search or filters (the Players lobby's top 10) */
  limit?: number;
  /** No title or intro: the page around it has its own */
  bare?: boolean;
}

/** Raw career tables, one position at a time, with search, team filter and Add Player. */
const StatTables = ({ data, pos, onPos, limit, bare }: TablesProps) => {
  const [typed, setSearchQuery] = useState('');
  // typing never waits for the tables: the filter reads the deferred query (utils/usePlayerSearch.ts, the same rule everywhere)
  const searchQuery = useDeferredValue(typed);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [isAddingPlayer, setIsAddingPlayer] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const tabs = TABS.filter((t) => data[t.key].length > 0);
  const [localTab, setLocalTab] = useState<Position>(tabs[0]?.pos ?? 'QB');
  const tab = pos ?? localTab;
  const setTab = (p: Position) => (onPos ? onPos(p) : setLocalTab(p));

  const allPlayers = useMemo(() => TABS.flatMap((t) => data[t.key] as Player[]), [data]);

  const filtered = useMemo(() => {
    const byTeam = (p: Player) => !selectedTeam || findNFLTeam(p.team)?.id === selectedTeam;
    const q = searchQuery.trim().toLowerCase();
    const out = {} as Record<Position, { team: Player[]; count: number }>;
    TABS.forEach((t) => {
      const team = (data[t.key] as Player[]).filter(byTeam);
      out[t.pos] = { team, count: team.filter((p) => matchesSearch(p, q)).length };
    });
    return out;
  }, [data, selectedTeam, searchQuery]);

  const filtering = !!selectedTeam || !!searchQuery.trim();
  const activeTab = tabs.some((t) => t.pos === tab) ? tab : tabs[0]?.pos;

  const renderTable = (pos: Position) => (
    <LeaderPool.Provider value={data[TABS.find((t) => t.pos === pos)!.key] as Player[]}>{renderTableInner(pos)}</LeaderPool.Provider>
  );
  const renderTableInner = (pos: Position) => {
    const players = filtered[pos].team;
    switch (pos) {
      case 'QB':
        return <QBTable players={players as typeof data.quarterbacks} searchQuery={searchQuery} />;
      case 'RB':
        return <RBTable players={players as typeof data.runningbacks} searchQuery={searchQuery} />;
      case 'WR':
        return <ReceiverTable players={players as typeof data.widereceivers} position="WR" title="Wide Receivers" searchQuery={searchQuery} />;
      case 'TE':
        return <ReceiverTable players={players as typeof data.tightends} position="TE" title="Tight Ends" searchQuery={searchQuery} />;
      case 'OL':
        return <OLTable players={players as typeof data.offensiveline} searchQuery={searchQuery} />;
      case 'LB':
        return <DefenseTable players={players as typeof data.linebackers} position="LB" title="Linebackers" searchQuery={searchQuery} />;
      case 'DB':
        return <DefenseTable players={players as typeof data.defensivebacks} position="DB" title="Defensive Backs" searchQuery={searchQuery} />;
      case 'DL':
        return <DefenseTable players={players as typeof data.defensiveline} position="DL" title="Defensive Line" searchQuery={searchQuery} />;
      case 'K':
        return <KickerTable players={players as typeof data.kickers} searchQuery={searchQuery} />;
    }
  };

  if (limit && activeTab) {
    return (
      <section id="tables" aria-label="Top players" className="scroll-mt-20">
        <TableLimit.Provider value={limit}>{renderTable(activeTab)}</TableLimit.Provider>
      </section>
    );
  }

  return (
    <section id="tables" aria-labelledby="tables-title" className="scroll-mt-20 space-y-3">
      {!bare && (
        <h2 id="tables-title" className="section-title text-2xl">
          <Table2 className="h-5 w-5 text-gold" aria-hidden="true" />
          Players
        </h2>
      )}
      {!bare && <SectionIntro id="tables" takeaway={tablesTakeaway(tabs.map((t) => ({ label: t.label, count: (data[t.key] as Player[]).filter((p) => !p.isRealLegend).length })))}>
        Every player&rsquo;s career line. Sort any column, or select a player for the full card. Key shows the headline stat, one more, Legacy and
        OVR; All columns adds the full line, awards, Talent, Dominance, TPG and Skill.
      </SectionIntro>}

      <PlayerEditDialog
        player={null}
        isNewPlayer={isAddingPlayer}
        onClose={() => setIsAddingPlayer(false)}
        onSave={() => setIsAddingPlayer(false)}
      />

      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            aria-label="Search players by name or nickname"
            placeholder="Search players…"
            value={typed}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="rv-search-input h-11 pl-10"
          />
        </div>
        <Button variant="outline" className="h-11 shrink-0 gap-1.5 px-3" onClick={() => setFiltersOpen(true)} aria-haspopup="dialog">
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          Filters
          <span className="rounded-full bg-gold px-1.5 font-display text-xs font-extrabold text-primary-foreground">
            {activeTab}
            {selectedTeam ? ` · ${findNFLTeam(selectedTeam)?.abbreviation ?? ''}` : ''}
          </span>
        </Button>
        <Button variant="outline" className="h-11 w-11 shrink-0 px-0" onClick={() => setIsAddingPlayer(true)} aria-label="Add player">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent side="bottom" className="max-h-[85dvh] space-y-5 overflow-y-auto">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription className="sr-only">Pick a position and a team for the stat table.</SheetDescription>
          <div role="group" aria-label="Position" className="space-y-2">
            <h4 className="font-pixel text-[10px] uppercase text-muted-foreground">Position</h4>
            <div className="flex flex-wrap gap-1.5">
              {tabs.map((t) => (
                <button
                  key={t.pos}
                  type="button"
                  title={t.label}
                  aria-pressed={activeTab === t.pos}
                  onClick={() => setTab(t.pos)}
                  className={cn(
                    'tap-40 inline-flex h-11 min-w-[3.5rem] items-center justify-center gap-1.5 rounded-md border px-3 font-display text-base font-bold uppercase tracking-wide',
                    activeTab === t.pos ? 'border-gold bg-gold text-primary-foreground' : 'border-border bg-secondary/40',
                  )}
                >
                  {t.pos}
                  {filtering && <span className="font-pixel text-[9px] opacity-70">{filtered[t.pos].count}</span>}
                </button>
              ))}
            </div>
          </div>
          <TeamFilterButtons players={allPlayers} selectedTeam={selectedTeam} onSelectTeam={setSelectedTeam} wrap />
          <Button className="h-11 w-full" onClick={() => setFiltersOpen(false)}>
            Show {activeTab ? filtered[activeTab].count.toLocaleString() : 0} players
          </Button>
        </SheetContent>
      </Sheet>

      {activeTab && (filtered[activeTab].count > 0 ? (
        renderTable(activeTab)
      ) : (
        <p className="glass-card p-6 text-center text-sm text-muted-foreground">
          No {tabs.find((t) => t.pos === activeTab)?.label.toLowerCase()} match these filters.
        </p>
      ))}
    </section>
  );
};

export default StatTables;
