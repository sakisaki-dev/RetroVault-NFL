import { findNFLTeam } from '@/utils/nflTeams';
import type { useThisSeasonAll } from '@/utils/thisSeason';

/** Each club's leaders this season (thisseason.json): the pre-game's players to watch, sky line-up and stadium figures */
const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;

export const LEADS: { label: string; stat: string; pos: string[]; unit: string }[] = [
  { label: 'Passing', stat: 'Pass yds', pos: ['QB'], unit: 'yds' },
  { label: 'Rushing', stat: 'Rush yds', pos: ['RB', 'QB', 'WR'], unit: 'yds' },
  { label: 'Receiving', stat: 'Rec yds', pos: ['WR', 'TE', 'RB'], unit: 'yds' },
  { label: 'Sacks', stat: 'Sacks', pos: ['DL', 'LB', 'DB'], unit: 'sck' },
  { label: 'Interceptions', stat: 'INT', pos: ['DB', 'LB', 'DL'], unit: 'INT' },
];

export interface Lead { label: string; key: string; value: number; unit: string; rank: number | null; of: number | null }

export const leadsOf = (raw: NonNullable<ReturnType<typeof useThisSeasonAll>>, club: string): Lead[] => {
  const out: Lead[] = [];
  for (const L of LEADS) {
    let best: Lead | null = null;
    for (const [key, p] of Object.entries(raw.p)) {
      if (norm(p.c) !== club || !L.pos.includes(key.split(':')[0])) continue;
      const s = p.s.find((x) => x[0] === L.stat);
      if (!s || !(s[1] > 0)) continue;
      if (!best || s[1] > best.value) best = { label: L.label, key, value: s[1], unit: L.unit, rank: s[2], of: s[3] };
    }
    if (best) out.push(best);
  }
  return out;
};

