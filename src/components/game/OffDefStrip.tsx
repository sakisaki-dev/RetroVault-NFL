import { useMemo, type CSSProperties } from 'react';
import { useSeasonGames, type GameDetail } from '@/utils/nflGames';
import { findNFLTeam } from '@/utils/nflTeams';
import { clubPlate } from '@/components/arcade';
import { played } from './gameModel';

const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

interface Line { rank: number; val: number }
type Table = Record<string, { off: Line; def: Line }>;

/** Points scored / allowed per game over the season's played regular-season games, each ranked 1 to N (offense: most first; defense: fewest first). */
const tableOf = (games: GameDetail[]): Table => {
  const t: Record<string, { gp: number; pf: number; pa: number }> = {};
  for (const x of games) {
    if (x.type !== 'REG' || !played(x)) continue;
    for (const [club, f, a] of [[norm(x.away), x.awayScore!, x.homeScore!], [norm(x.home), x.homeScore!, x.awayScore!]] as const) {
      const r = (t[club] ??= { gp: 0, pf: 0, pa: 0 });
      r.gp += 1; r.pf += f; r.pa += a;
    }
  }
  const clubs = Object.keys(t);
  const off = Object.fromEntries(clubs.map((c) => [c, t[c].pf / t[c].gp]));
  const def = Object.fromEntries(clubs.map((c) => [c, t[c].pa / t[c].gp]));
  const out: Table = {};
  for (const c of clubs) {
    out[c] = {
      off: { val: off[c], rank: clubs.filter((k) => off[k] > off[c] + 1e-9).length + 1 },
      def: { val: def[c], rank: clubs.filter((k) => def[k] < def[c] - 1e-9).length + 1 },
    };
  }
  return out;
};

/** Offense and defense, ranked against the league, for both clubs of a game; sits right under the banner. */
const OffDefStrip = ({ g }: { g: GameDetail }) => {
  const games = useSeasonGames(g.season);
  const table = useMemo(() => (games ? tableOf(games) : null), [games]);
  const away = norm(g.away);
  const home = norm(g.home);
  if (!table || Object.keys(table).length < 8 || !table[away] || !table[home]) return null;
  const A = table[away];
  const H = table[home];
  const pA = clubPlate(g.away);
  const pH = clubPlate(g.home);
  const style = { ['--oa' as string]: pA.fill, ['--oae' as string]: pA.edge, ['--oh' as string]: pH.fill, ['--ohe' as string]: pH.edge } as CSSProperties;
  const row = (label: 'OFF' | 'DEF', k: 'off' | 'def') => {
    const a = A[k]; const h = H[k];
    const lead = a.rank === h.rank ? -1 : a.rank < h.rank ? 0 : 1;
    const cell = (l: Line, side: 0 | 1) => (
      <span className="gm-od__c" data-side={side} data-lead={lead === side} aria-label={`${label === 'OFF' ? 'Offense' : 'Defense'} rank ${l.rank}, ${l.val.toFixed(1)} points per game`}>
        <b>#{l.rank}</b><i>·</i><em>{l.val.toFixed(1)}</em>
      </span>
    );
    return (
      <div className="gm-od__row" key={label}>
        {cell(a, 0)}
        <span className="gm-od__k">{label}</span>
        {cell(h, 1)}
      </div>
    );
  };
  return (
    <div className="gm-od" style={style} role="group" aria-label="Offense and defense ranks">
      {row('OFF', 'off')}
      {row('DEF', 'def')}
    </div>
  );
};

export default OffDefStrip;
