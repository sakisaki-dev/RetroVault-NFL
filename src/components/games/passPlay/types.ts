/**
 * Pass-and-play (owner: "give the relevant games across the arcade multiplayer features"): 2-4 people take turns on
 * one phone or laptop. The host (PassPlayHost) owns the match; a wired game only takes an optional `mp` prop.
 *
 * A wired game, given `mp`:
 * - deals under the round's seed: withSeed(`${mp.seed}:<deal no>`, () => deal()) (gameUtils), so everyone in a round
 *   gets the same board;
 * - hides its solo records (streak, best, lifetime) and its own "next" / "deal again" / skip / position controls;
 * - calls mp.end(score) once the turn's result is fully on screen (after any reveal). Calling it again is ignored.
 * Records and packs are held back for the whole match (gameUtils setPassPlayOn).
 */
export interface MpPlayer {
  name: string;
  /** NFL club full name: the player's colours and logo */
  club: string;
}

export interface MpTurn {
  /** This round's seed: the same for every player in the round */
  seed: string;
  player: MpPlayer;
  /** 0-based */
  round: number;
  rounds: number;
  /** The turn's result is on screen: record it and show the pass bar */
  end: (score: number) => void;
}

export interface MpFormat {
  /** Round counts offered on the setup sheet (first is the default) */
  rounds: number[];
  /** One short line: what one turn is */
  turn: string;
  /** Score unit on the board and podium */
  unit: string;
  /** Golf-style games: fewest wins */
  lowerWins?: boolean;
  /** What a round is called on the setup sheet, scoreboard and handoff (default 'Round'; golf says 'Hole') */
  noun?: string;
  /** Results stay sealed until the podium (the scoreboard and pass bar say "locked in"), for games whose result would
   * give the shared board away to the players still to go */
  blind?: boolean;
  /** How a score prints (default: whole number) */
  format?: (n: number) => string;
}
