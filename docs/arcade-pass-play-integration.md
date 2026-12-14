# Pass-and-play: wiring the three new games

**Status (wired):** all three games below are wired. Where the build differs from the plan:

- Four Downs is keyed `downs` (its Arcade id). It uses the practice level last picked on the device. Score is
  `found * 10 + downsLeft`. In a match a turnover does not reveal the groups left, and once the score is in, the field
  seals (no groups, tiles or red herring), so the next player can't read the answers off the screen.
- War Room uses `blind: true` (new in `MpFormat`): the scoreboard and pass bar show a tick, not the rating, until the
  podium. At the end of a match turn there is no final reveal. Every case closes again with no marks, so the board and
  the turn's choices stay hidden from the players still to go.
- Gridiron Links plays through its own `golf/Match.tsx` (blind picks and a shared broadcast reveal), not
  `PassPlayHost`.

Pass-and-play (owner: "give the relevant games across the arcade multiplayer features", chose **Pass-and-play**) lets
2–4 people take turns on one device. The kit is `src/components/games/passPlay/`:

- `types.ts`: `MpTurn` (what a game receives), `MpFormat` (how a game plays as a match), `MpPlayer`.
- `formats.ts`: `MP_FORMATS`, one entry per wired game id. **A game is wired once it has an entry here**: the Arcade
  game bar then shows the `1P / 2–4P` switch and mounts `PassPlayHost` instead of the solo game.
- `PassPlayHost.tsx`: setup sheet → handoff → turn → pass bar → … → podium. It mounts the game fresh for every turn.
- `gameUtils.ts`: `withSeed(seed, fn)` and `rand()` (from `rng.ts`), and `awardPack` / `saveGameStat`, which do nothing
  while a match runs (solo records and packs are never touched by a shared phone).

## The contract for a wired game

1. Take an optional prop `mp?: MpTurn`. Without it the game must behave exactly as before.
2. Deal under the round's seed: `withSeed(mp && \`${mp.seed}:<name>\`, () => deal())`. Every random call inside the
   deal must go through `rand()` / `randomItem` / `shuffle` from `gameUtils`, never `Math.random` (confetti and other
   decoration can keep `Math.random`). A re-deal of an untouched board (data arriving late) must use the same seed.
3. With `mp` set, hide the solo record lamps (streak, best, lifetime), and every control that changes the board
   (skip, new deal, position / level / mode pickers, "next" / "play again").
4. Call `mp.end(score)` once the turn's result is fully on screen (after any reveal animation). Repeats are ignored.
5. Add the entry to `MP_FORMATS` and pass `mp` through in `GamesTab.tsx` (`render: (players, ovrMap, mp) => …`).
6. Import `awardPack` from `./gameUtils` (or `../gameUtils`), not from `@/utils/collection`.

## Four Downs (`game-category`, `src/components/games/fourDowns/`)

Same puzzle for everyone, compare scores.

- The practice board is already seeded: `makePuzzle(prepared, level, hashSeed(\`practice:${deal}:${k}\`))`. In
  pass-and-play, skip the daily board and derive the deal from the turn: `hashSeed(\`${mp.seed}:fourdowns:${k}\`)` at a
  fixed level (Level 2, or a level picked once on the setup sheet if it is added to `MpFormat` later).
- Use the arcade pool (`players`), not `useGamePlayers(false, 'car', 'all')`'s daily pool, so the match follows the
  Arcade's settings like the other games (the host hides the settings during a match).
- Hide the Daily / Practice switch, the level picker and "next drive". The in-game **Shuffle** button reorders tiles
  with `Math.random`; that is fine (it never changes the puzzle).
- Score: groups found (0–4), with downs left as the tie-break folded in, e.g. `found * 10 + downsLeft`; show the unit
  as `pts`. Call `mp.end` when the drive ends (solved or turnover) and the groups have finished revealing.
- Format: `fourdowns: { rounds: [1, 2, 3], turn: 'Same sixteen players for everyone. Most groups wins.', unit: 'pts' }`.
- `awardPack` (the daily-drive pack) and `saveGameStat` (streak, best, level) then go quiet on their own once they
  import from `gameUtils`.

## Gridiron Links (`game-golf`, `src/components/games/golf/`)

Golf: same holes for everyone, fewest strokes wins.

- Holes are already seeded strings: `holeFor(course, \`links:endless:${seed}:${k}\`)`. In pass-and-play, play a fixed
  short round from the turn's seed instead of the daily nine: `roundFor(course, \`${mp.seed}:links\`)`, cut to 3 holes
  (a nine-hole round per player is a long wait for the others). No `withSeed` needed while `course.ts` stays string
  seeded.
- Skip `readDaily` / the daily save, the shared-course link and the Daily / Endless switch while `mp` is set.
- Score: total strokes for the round (`played.reduce((s, p) => s + p.score.strokes, 0)`). Call `mp.end` after the last
  hole's ball has landed and the scorecard is shown.
- Format: `golf: { rounds: [1, 2], turn: 'Same three holes for everyone. Fewest strokes wins.', unit: 'strokes', lowerWins: true }`.
  `lowerWins` makes the scoreboard lead and the podium order fewest-first.
- The confetti uses `Math.random`; leave it.

## War Room (`game-case`, `src/components/games/warroom/`)

Same board for everyone, compare the case each player walks away with.

- `bank.ts` deals with its own `rand` / `shuffleArr` on `Math.random` (lines ~544–557). Switch them to `rand()` from
  `../rng` so `dealBoard` can be seeded, then deal the turn's board as
  `withSeed(\`${mp.seed}:warroom\`, () => dealBoard(bank, 'scout', 'ALL'))`.
- Fix the board kind to `ALL` in pass-and-play and hide the board picker and "new game".
- Everyone sees the same twelve sealed cases; the steals are each player's own calls, so the result is pure decision
  making. Score: the value of the case the player ends with (`mineL.value`, the arcade rating). Call `mp.end` after the
  final `RevealStage` finishes (`onDone`).
- War Room renders its reveal through its own body portal (`.arcade.wr-portal`); the pass bar is portalled too (z-index
  55). Keep the reveal above the bar or let the reveal finish before calling `mp.end`, which is what the contract asks.
- Format: `warroom: { rounds: [1, 3], turn: 'Same twelve cases for everyone. Best case wins.', unit: 'OVR' }`.

## Checks after wiring

- `tsc --noEmit -p tsconfig.app.json`, then the NFL build.
- Play a 2-player and a 3-player match in WebKit at iPhone 13 size: the handoff must show no board, every player in a
  round must get the same board, and the podium must order by the format (`lowerWins` for golf).
