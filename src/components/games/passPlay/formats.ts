import type { MpFormat } from './types';

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

/**
 * How each wired game plays as pass-and-play (keyed by the Arcade's game id). Every format deals the same board to
 * everyone in a round; see each game's `mp` handling for what a turn is.
 */
export const MP_FORMATS: Record<string, MpFormat> = {
  legend: { rounds: [3, 1, 5], turn: 'Same mystery legend for everyone each round. Fewer clues, more points.', unit: 'pts' },
  hol: { rounds: [1, 2, 3], turn: 'One run each on the same matchups. Longest streak wins.', unit: 'in a row' },
  imposter: { rounds: [1, 2, 3], turn: 'Three cases each, same suspects. Most imposters busted wins.', unit: 'busted' },
  ou: { rounds: [1, 2, 3], turn: 'Same five lines for everyone. Each slip starts at 100u.', unit: 'units', format: signed },
  rank: { rounds: [3, 1, 5], turn: 'Same five players each round. Best board wins.', unit: 'pts' },
  kc: { rounds: [3, 1, 5], turn: 'Same six players each round. Most right keeps wins.', unit: 'keeps' },
  grid: { rounds: [1, 2], turn: 'Same grid for everyone. Most squares wins.', unit: 'squares' },
  sixdeg: { rounds: [1, 3], turn: 'Same start and target for everyone. Fewest strokes wins.', unit: 'strokes', lowerWins: true },
  // NFL edition games (keyed by their Arcade id)
  warroom: { rounds: [1, 3], turn: 'Same twelve cards for everyone. Cards stay sealed until the podium. Best pick wins.', unit: 'OVR', blind: true },
  downs: { rounds: [1, 2, 3], turn: 'Same sixteen players for everyone. 10 a group, 1 a down left.', unit: 'pts' },
};

export const formatScore = (f: MpFormat, n: number) => (f.format ? f.format(n) : String(Math.round(n * 100) / 100));
