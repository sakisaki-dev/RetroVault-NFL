import { useMemo, type CSSProperties } from 'react';
import { ChevronRight, Search, X } from 'lucide-react';
import type { LeagueData, Player, Position } from '@/types/player';
import { cn } from '@/lib/utils';
import { playerKey } from '@/config/ovr';
import { displayName, surnameOf } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { getReadableTextOn, getTeamColors } from '@/utils/teamColors';
import { usePlayerSearch } from '@/utils/usePlayerSearch';
import { peekProps } from '@/components/peek/peekProps';
import { Input } from '@/components/ui/input';
import PositionBadge from '../../PositionBadge';
import TeamLogo from '../../brand/TeamLogo';
import { KEY_VIEW } from '../../tables/PlayerStatTable';
import StatTables, { TABS } from '../StatTables';
import { StageFigure } from '../visual/ClubStage';
import { clubStyle } from '../visual/clubTone';
import { fmtNum } from '../analytics/viz';
import './playersLobby.css';
import CountUp from '@/components/brand/CountUp';

/*
 * Stats › Players (owner: "pick a position, see the top 10, open the full table"): a lobby. The search, then a puck per
 * position (the all-time leader in his kit on his club's colour), the chosen position's podium (top 3 by its headline
 * stat) and its top 10; "All N" opens the full table. The position and the full table live in the URL
 * (#stats/players?pos=QB&all=1), so Back and links return to them.
 */

/** Big pucks (the six positions with a name) and small chips */
const BIG: Position[] = ['QB', 'RB', 'WR', 'DL', 'DB', 'K'];
const STAT_LABEL: Record<string, string> = {
  passYds: 'pass yds',
  rushYds: 'rush yds',
  recYds: 'rec yds',
  blocks: 'blocks',
  tackles: 'tackles',
  sacks: 'sacks',
  fgMade: 'FG made',
};

interface Row {
  pos: Position;
  label: string;
  stat: string;
  /** League players, best first by the headline stat */
  ranked: Player[];
}

const valueOf = (p: Player, stat: string) => Number((p as unknown as Record<string, unknown>)[stat]) || 0;

/** A name as a club-colour banner strip (never underlined text) */
const Banner = ({ player, className }: { player: Player; className?: string }) => {
  const c = getTeamColors(bannerTeamOf(player));
  return (
    <span
      className={cn('pl-banner', className)}
      style={c ? { background: `hsl(${c.primary})`, color: getReadableTextOn(c.primary), boxShadow: `inset 0 -2px 0 hsl(${c.secondary})` } : undefined}
    >
      {displayName(player.name)}
    </span>
  );
};

const Puck = ({ row, on, onPick }: { row: Row; on: boolean; onPick: () => void }) => {
  const lead = row.ranked[0];
  if (!lead) return null;
  return (
    <button type="button" onClick={onPick} aria-pressed={on} className={cn('pl-puck cs-card', on && 'pl-puck--on')} style={clubStyle(lead)} aria-label={`${row.label}: ${displayName(lead.name)} leads with ${fmtNum(valueOf(lead, row.stat), 0)} ${STAT_LABEL[row.stat] ?? row.stat}`}>
      <span className="pl-puck__pos">{row.pos}</span>
      <StageFigure player={lead} action={on ? 'celebrate' : 'idle'} size="m" className="pl-puck__fig" />
      <span className="pl-puck__name">
        <b>{surnameOf(lead.name)}</b>
        <small><CountUp value={valueOf(lead, row.stat)} /></small>
      </span>
    </button>
  );
};

/** One place on the podium: his figure on a club-colour glow, a banner strip with his name, the stat on the block */
const Step = ({ player, rank, stat, onSelect }: { player: Player; rank: 1 | 2 | 3; stat: string; onSelect: (p: Player) => void }) => (
  <li className={cn('pl-step', `pl-step--${rank}`)} style={clubStyle(player)}>
    <button type="button" {...peekProps(player)} onClick={() => onSelect(player)} aria-label={`Number ${rank}: ${displayName(player.name)}, ${fmtNum(valueOf(player, stat), 0)} ${STAT_LABEL[stat] ?? stat}. Open player`} className="pl-step__hit">
      <span className="pl-step__rank">#{rank}</span>
      <StageFigure player={player} action={rank === 1 ? 'celebrate' : 'idle'} size={rank === 1 ? 'm' : 's'} className="pl-step__fig" />
      <Banner player={player} />
      <span className="pl-step__block"><CountUp value={valueOf(player, stat)} /></span>
    </button>
  </li>
);

const PlayersLobby = ({
  data,
  players,
  pos,
  all,
  onPos,
  onAll,
  onSelect,
}: {
  data: LeagueData;
  /** League players (no real legends), for the search */
  players: Player[];
  pos: Position;
  all: boolean;
  onPos: (p: Position) => void;
  onAll: (all: boolean) => void;
  onSelect: (p: Player) => void;
}) => {
  const rows = useMemo(
    () =>
      TABS.filter((t) => (data[t.key] as Player[]).length > 0).map<Row>((t) => {
        const stat = KEY_VIEW[t.pos].headline;
        const ranked = (data[t.key] as Player[]).filter((p) => !p.isRealLegend).sort((a, b) => valueOf(b, stat) - valueOf(a, stat));
        return { pos: t.pos, label: t.label, stat, ranked };
      }),
    [data],
  );
  const byPos = useMemo(() => new Map(rows.map((r) => [r.pos, r])), [rows]);
  const row = byPos.get(pos) ?? rows[0];
  const search = usePlayerSearch(players, { limit: 8 });

  if (!row) return null;

  // the full table: its own search, filters and sort; one tap back to the lobby
  if (all) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => onAll(false)} className="pl-back">
          <ChevronRight className="h-4 w-4 rotate-180" aria-hidden="true" />
          Top 10
        </button>
        <StatTables data={data} pos={pos} onPos={onPos} bare />
      </div>
    );
  }

  const bigRows = BIG.map((p) => byPos.get(p)).filter((r): r is Row => !!r);
  const small = rows.filter((r) => !BIG.includes(r.pos));
  const [first, second, third] = row.ranked;

  return (
    <div className="space-y-5">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          type="search"
          aria-label="Search players by name or nickname"
          placeholder={`Search ${players.length.toLocaleString()} players…`}
          value={search.query}
          onChange={(e) => search.setQuery(e.target.value)}
          className="rv-search-input h-12 pl-10 pr-10"
        />
        {search.query && (
          <button type="button" aria-label="Clear search" onClick={() => search.setQuery('')} className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center text-muted-foreground">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {search.searching ? (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2" aria-label="Search results">
          {search.rows.map((p) => {
            const c = getTeamColors(bannerTeamOf(p));
            return (
              <li key={playerKey(p)}>
                <button
                  type="button"
                  {...peekProps(p)}
                  onClick={() => onSelect(p)}
                  className="pl-hit"
                  style={c ? ({ boxShadow: `inset 4px 0 0 hsl(${c.primary})` } as CSSProperties) : undefined}
                >
                  {p.team && <TeamLogo team={p.team} size={24} decorative backed />}
                  <span className="min-w-0 flex-1 truncate font-semibold">{displayName(p.name)}</span>
                  <PositionBadge position={p.position} name={p.name} />
                </button>
              </li>
            );
          })}
          {search.rows.length === 0 && <li className="glass-card p-6 text-center text-sm text-muted-foreground md:col-span-2">Nobody matches.</li>}
        </ul>
      ) : (
        <>
          <div className="pl-pucks" role="group" aria-label="Position">
            {bigRows.map((r) => (
              <Puck key={r.pos} row={r} on={r.pos === row.pos} onPick={() => onPos(r.pos)} />
            ))}
          </div>
          <div className="pl-minis" role="group" aria-label="More positions">
            {small.map((r) => (
              <button key={r.pos} type="button" title={r.label} aria-pressed={r.pos === row.pos} onClick={() => onPos(r.pos)} className={cn('pl-mini', r.pos === row.pos && 'pl-mini--on')}>
                {r.pos}
              </button>
            ))}
          </div>

          <div className="pl-stage" key={row.pos}>
            <div className="pl-stage__top">
              <h2 className="section-title text-2xl">{row.label}</h2>
              <span className="pl-stage__stat">{STAT_LABEL[row.stat]}</span>
            </div>
            <div className="pl-stage__body">
              {first && (
                <ol className="pl-podium" aria-label={`${row.label}: top three`}>
                  {second && <Step player={second} rank={2} stat={row.stat} onSelect={onSelect} />}
                  <Step player={first} rank={1} stat={row.stat} onSelect={onSelect} />
                  {third && <Step player={third} rank={3} stat={row.stat} onSelect={onSelect} />}
                </ol>
              )}
              <div className="min-w-0 space-y-2">
                <StatTables data={data} pos={row.pos} onPos={onPos} limit={10} />
                <button type="button" onClick={() => onAll(true)} className="pl-more">
                  <span>
                    All {row.ranked.length.toLocaleString()} {row.label.toLowerCase()}
                  </span>
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default PlayersLobby;
