import { useCallback, useEffect, useRef, useState } from 'react';
import { thud, tick } from '@/utils/haptics';
import type { MpTurn } from './passPlay/types';
import InLeague from '@/components/InLeague';
import type { Player } from '@/types/player';
import { cn } from '@/lib/utils';
import { useJerseyNumbers } from '@/utils/jerseys';
import { Confetti, CountUp } from './ArcadeUI';
import {
  STAT_CATEGORIES,
  STAT_KEYS,
  awardPack,
  fmt,
  isLegend,
  legendLabel,
  loadGameStat,
  playerKey,
  playersForCategory,
  randomItem,
  seasonOf,
  useArcadeSeason,
  saveGameStat,
  type GamePlayer,
  type StatCategory,
  useRatingTag,
  withSeed
} from './gameUtils';
import { ClubLogo, playerClub, splitName, useReducedMotion } from './stageKit';
import { CardName } from './cardLink';
import HowToStrip from './HowToStrip';
import GameSprite from '../GameSprite';
import { useFieldArt } from '@/components/teamlab/fieldArt';
import { useMedia } from '@/components/teamlab/useMedia';
import { useCurrentClub } from '@/utils/club';
import './higherLower.css';
import { displayName } from '@/utils/displayName';

interface Round {
  /** dealt from this season's numbers (SZN mode) */
  szn?: boolean;
  category: StatCategory;
  a: Player;
  b: Player;
}

type Season = ReturnType<typeof useArcadeSeason>;

/** SZN mode: [file label, question label, phrase, positions to leave out]. Only this season's numbers, never awards. */
const SEASON_ROWS: Array<[string, string, string, Player['position'][]?]> = [
  ['Pass yds', 'Pass yds this season', 'passing yards this season'],
  ['Pass TD', 'Pass TD this season', 'passing touchdowns this season'],
  ['Rush yds', 'Rush yds this season', 'rushing yards this season'],
  ['Rush TD', 'Rush TD this season', 'rushing touchdowns this season'],
  ['Carries', 'Carries this season', 'carries this season'],
  ['Rec yds', 'Rec yds this season', 'receiving yards this season'],
  ['Rec TD', 'Rec TD this season', 'receiving touchdowns this season'],
  ['Rec', 'Catches this season', 'catches this season'],
  ['Targets', 'Targets this season', 'targets this season'],
  ['Tackles', 'Tackles this season', 'tackles this season'],
  ['Sacks', 'Sacks this season', 'sacks this season'],
  ['TFL', 'Tackles for loss this season', 'tackles for loss this season'],
  ['Pass def', 'Pass breakups this season', 'pass breakups this season'],
  ['INT', 'Interceptions this season', 'interceptions this season', ['QB']],
];

const seasonStat = (season: NonNullable<Season>, label: string) => (p: Player) => seasonOf(season, p)?.stats.find(([l]) => l === label)?.[1] ?? NaN;

/** One category per season stat (plus games played), reading the season file */
const seasonCategories = (season: NonNullable<Season>): StatCategory[] => [
  ...SEASON_ROWS.map(([label, text, phrase, skip]): StatCategory => ({
    key: `szn-${label}`,
    label: text,
    phrase,
    get: seasonStat(season, label),
    positions: skip ? (['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'] as Player['position'][]).filter((x) => !skip.includes(x)) : undefined,
  })),
  { key: 'games', label: 'Games played this season', phrase: 'games played this season', get: (p) => seasonOf(season, p)?.g ?? NaN },
];

/** Picks a category and two players with different values for it. League-only metrics never include legends. */
const makeRound = (players: Player[], previous?: Round, season?: Season): Round | null => {
  const szn = season != null;
  const cats = season ? seasonCategories(season) : STAT_CATEGORIES;
  for (let attempt = 0; attempt < 50; attempt++) {
    const category = randomItem(cats);
    // a player with no games has no line to compare
    const pool = szn
      ? players.filter((p) => (!category.positions || category.positions.includes(p.position)) && Number.isFinite(category.get(p)) && (seasonOf(season, p)?.g ?? 0) > 0)
      : playersForCategory(players, category).filter((p) => (p.games ?? 0) > 0);
    if (pool.length < 2) continue;
    // Carry the previous "challenger" forward as the new anchor when it fits, like the classic game.
    const a = previous && attempt < 10 && pool.some((p) => playerKey(p) === playerKey(previous.b)) ? previous.b : randomItem(pool);
    const others = pool.filter((p) => playerKey(p) !== playerKey(a) && category.get(p) !== category.get(a));
    if (others.length === 0) continue;
    return { szn, category, a, b: randomItem(others) };
  }
  return null;
};

/** Streak length that earns a pack (every 5th, Premium on every 15th). */
const PACK_EVERY = 5;
/** How long the mystery number rolls before the verdict lands. */
const ROLL_MS = 1100;

interface Won {
  id: string;
  category: StatCategory;
  a: Player;
  b: Player;
}

/** One side of the head-to-head: the player's card in club colours with the stat plate under it. */
const Fighter = ({
  player,
  value,
  category,
  side,
  sealed,
  revealed,
  winner,
  ovr,
  rollMs,
  games,
}: {
  player: Player;
  value: number;
  category: StatCategory;
  side: 'known' | 'mystery';
  sealed: boolean;
  revealed: boolean;
  winner: boolean | null;
  ovr: number | null;
  rollMs: number;
  games: number;
}) => {
  const tag = useRatingTag();
  const look = playerClub(player);
  const { numberFor } = useJerseyNumbers();
  const { first, last } = splitName(player.name);
  const legend = isLegend(player);
  // The games line would give the answer away when the category is games
  const showGames = !sealed || category.key !== 'games';
  return (
    <article
      className={cn('hl-fighter', side, revealed && (winner ? 'win' : 'lose'))}
      style={look.vars}
      aria-label={`${side === 'known' ? 'Known' : 'Challenger'}: ${displayName(player.name)}, ${look.name}${sealed ? `, ${category.label} hidden` : `, ${fmt(value, category.decimals)} ${category.label}`}`}
    >
      <div className="hl-card">
        <ClubLogo look={look} className="hl-card-logo" />
        <span className="hl-card-num" aria-hidden="true">
          {numberFor(player as GamePlayer)}
        </span>
        <GameSprite player={player} legend={legend} kind="figure" size="l" action={revealed && winner ? 'celebrate' : 'idle'} className="hl-card-sprite" />
        <div className="hl-card-tags">
          <span className="hl-pos">{player.position}</span>
          <InLeague player={player} />
          {revealed && ovr != null && <span className="hl-ovr">{ovr} {tag}</span>}
          {revealed && legend && <span className="hl-legend">{legendLabel(player)}</span>}
        </div>
        <div className="hl-card-name">
          {first && <span className="first">{first}</span>}
          <span className="last">{last}</span>
        </div>
        <span className="hl-card-club">{look.abbr}</span>
      </div>
      <div className="hl-plate">
        <span className="hl-plate-k">{category.label}</span>
        {sealed ? (
          <span className="hl-plate-v sealed" aria-hidden="true">
            <i>?</i>
            <i>?</i>
            <i>?</i>
          </span>
        ) : (
          <span className="hl-plate-v num">
            {side === 'mystery' ? <CountUp value={value} duration={rollMs} format={(n) => fmt(n, category.decimals)} /> : fmt(value, category.decimals)}
          </span>
        )}
        <span className="hl-plate-games">{showGames ? `${fmt(games)} games` : 'games hidden'}</span>
      </div>
    </article>
  );
};

/** Desktop arena's crowd band: the stadium crowd painted to the current club (CSS dots without the private art). */
const HolCrowd = () => {
  const club = useCurrentClub() ?? 'Eagles';
  const art = useFieldArt(club, 'night');
  return (
    <div className={cn('hl-crowd', art.crowd && 'hl-crowd--art')} style={art.crowd ? { backgroundImage: `url(${art.crowd})` } : undefined} aria-hidden="true">
      <span className="hl-crowd-rail" />
    </div>
  );
};

const HigherOrLower = ({ players, ovrMap, mp }: { players: Player[]; ovrMap: Map<string, number>; mp?: MpTurn }) => {
  const reduced = useReducedMotion();
  const rollMs = reduced ? 0 : ROLL_MS;
  // Pass-and-play: one run a turn; matchup n is dealt under the round's seed, so everyone faces the same run
  const seedFor = (n: number) => mp && `${mp.seed}:hol${n}`;
  const season = useArcadeSeason();
  const szn = useRatingTag() === 'SZN';
  const [round, setRound] = useState<Round | null>(() => withSeed(seedFor(0), () => makeRound(players, undefined, season)));
  const [roundNo, setRoundNo] = useState(0);
  const [result, setResult] = useState<'correct' | 'wrong' | null>(null);
  const [guess, setGuess] = useState<'more' | 'fewer' | null>(null);
  // The verdict lands after the mystery number has rolled up
  const [settled, setSettled] = useState(false);
  const [streak, setStreak] = useState(0);
  const [best, setBest] = useState(() => loadGameStat(STAT_KEYS.holBest));
  const [startBest, setStartBest] = useState(best);
  const [confetti, setConfetti] = useState<number | false>(false);
  const [run, setRun] = useState<Won[]>([]);
  const nextRef = useRef<HTMLButtonElement>(null);
  // Desktop: a full-width arena under a crowd band (phones keep the compact stage)
  const wide = useMedia('(min-width: 1100px)');

  const answer = useCallback(
    (guessHigher: boolean) => {
      if (!round || result) return;
      const va = round.category.get(round.a);
      const vb = round.category.get(round.b);
      const correct = guessHigher ? vb > va : vb < va;
      setGuess(guessHigher ? 'more' : 'fewer');
      setResult(correct ? 'correct' : 'wrong');
      if (correct) tick();
      else thud();
      setSettled(false);
      if (correct) {
        const next = streak + 1;
        if (next % 15 === 0) awardPack('premium', `Higher or Lower, ${next} in a row`, { once: round });
        else if (next % PACK_EVERY === 0) awardPack('standard', `Higher or Lower, ${next} in a row`, { once: round });
        setStreak(next);
        setRun((r) => [...r, { id: `${roundNo}`, ...round }]);
        if (next > best) {
          setBest(next);
          saveGameStat(STAT_KEYS.holBest, next);
        }
        if (next % 10 === 0) setConfetti(Date.now());
      }
    },
    [round, result, streak, best, roundNo],
  );

  useEffect(() => {
    if (!result) return;
    const t = window.setTimeout(() => setSettled(true), rollMs + 80);
    return () => window.clearTimeout(t);
  }, [result, rollMs]);

  useEffect(() => {
    if (settled) nextRef.current?.focus({ preventScroll: true });
  }, [settled]);

  const next = useCallback(() => {
    if (result === 'wrong') {
      setStreak(0);
      setRun([]);
      setStartBest(best);
    }
    setRound(withSeed(seedFor(roundNo + 1), () => makeRound(players, result === 'correct' && !!round?.szn === szn ? round ?? undefined : undefined, season)));
    setRoundNo((n) => n + 1);
    setResult(null);
    setGuess(null);
    setSettled(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, best, players, round, roundNo, season, szn]);

  // The CAR/SZN toggle flipped (or the season file arrived): deal a fresh run from the right numbers
  useEffect(() => {
    if (szn ? !season || round?.szn : !round?.szn) return;
    setRound(makeRound(players, undefined, season));
    setRoundNo((n) => n + 1);
    setResult(null);
    setGuess(null);
    setSettled(false);
    setStreak(0);
    setRun([]);
    setStartBest(best);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [szn, season]);

  // Keyboard: ↑ / ↓ to call it, Enter or Space moves on (ignored while typing anywhere)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!result && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        answer(e.key === 'ArrowUp');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer, result]);

  const mpEnd = mp?.end;
  useEffect(() => {
    if (mpEnd && result === 'wrong' && settled) mpEnd(streak);
  }, [mpEnd, result, settled, streak]);

  if (szn && !season) return <p className="arc-empty">Loading this season's numbers…</p>;
  if (!round || !!round.szn !== szn) return <p className="arc-empty">Not enough players to play yet.</p>;

  const { category, a, b } = round;
  const va = category.get(a);
  const vb = category.get(b);
  const bLast = splitName(b.name).last;
  const aLast = splitName(a.name).last;
  const toPack = PACK_EVERY - (streak % PACK_EVERY);
  const gameOver = result === 'wrong' && settled;
  const diff = Math.abs(vb - va);
  const gamesOf = (p: Player) => (round.szn ? seasonOf(season, p)?.g ?? 0 : p.games ?? 0);

  return (
    <div className="hl">
      <Confetti fire={confetti} />
      <HowToStrip
        id="hol"
        accent="var(--sky, #5cc8ff)"
        steps={[
          <>
            The <strong>left</strong> card shows its number. The <strong>challenger</strong> on the right hides his.
          </>,
          <>
            Call it: does the challenger have <strong>more</strong> or <strong>fewer</strong>? Keys ↑ and ↓ work too.
          </>,
          <>
            Right calls build a <strong>streak</strong>. Every 5 in a row earns a pack. One miss ends the run.
          </>,
        ]}
      />

      <div className="hl-hud">
        <div className="hl-streak">
          <span className="k">Streak</span>
          <span key={streak} className={cn('v num', streak > 0 && 'bump')} aria-live="polite">
            {streak}
          </span>
        </div>
        {!mp && <div className="hl-meter" role="img" aria-label={`${toPack} more for a pack`}>
          <span className="k">{toPack === PACK_EVERY && streak > 0 ? 'Pack earned' : `Pack in ${toPack}`}</span>
          <span className="hl-meter-bar">
            {Array.from({ length: PACK_EVERY }, (_, i) => (
              <i key={i} className={cn(i < streak % PACK_EVERY || (streak > 0 && streak % PACK_EVERY === 0) ? 'on' : '')} />
            ))}
          </span>
        </div>}
        {!mp && (
          <div className="hl-streak best">
            <span className="k">Best</span>
            <span className="v num">{best}</span>
          </div>
        )}
      </div>

      <div className="hl-arena">
        {wide && <HolCrowd />}
        <div className="hl-cat" key={`cat-${roundNo}`}>
          <span className="hl-cat-k">{round.szn ? 'This season' : /career/i.test(category.label) ? 'Stat' : 'Career'}</span>
          <span className="hl-cat-v">{category.label}</span>
        </div>
        <h3 className="hl-q">
          Does <b style={{ color: playerClub(b).ink }}>{bLast}</b> have more or fewer {category.phrase} than <b style={{ color: playerClub(a).ink }}>{aLast}</b>?
        </h3>

        <div className={cn('hl-stage', result === 'wrong' && settled && 'shake')} key={`stage-${roundNo}`}>
          <Fighter player={a} value={va} category={category} side="known" sealed={false} revealed={settled} winner={settled ? va > vb : null} ovr={ovrMap.get(playerKey(a)) ?? null} rollMs={rollMs} games={gamesOf(a)} />
          <div className={cn('hl-vs', result && 'rolling', settled && 'done')} aria-hidden="true">
            <span>VS</span>
          </div>
          <Fighter player={b} value={vb} category={category} side="mystery" sealed={!result} revealed={settled} winner={settled ? vb > va : null} ovr={ovrMap.get(playerKey(b)) ?? null} rollMs={rollMs} games={gamesOf(b)} />
          {settled && (
            <div className={cn('hl-stamp', result === 'correct' ? 'good' : 'bad')} role="status">
              <b>{result === 'correct' ? 'Correct' : 'Wrong'}</b>
              <span>
                {bLast} has {fmt(diff, category.decimals)} {vb > va ? 'more' : 'fewer'}
              </span>
            </div>
          )}
        </div>

        {!result ? (
          <div className="hl-calls" role="group" aria-label={`Does ${displayName(b.name)} have more or fewer ${category.phrase} than ${displayName(a.name)}?`}>
            <button type="button" className="hl-call more" onClick={() => answer(true)}>
              <span className="arrow" aria-hidden="true">
                ▲
              </span>
              More
            </button>
            <button type="button" className="hl-call fewer" onClick={() => answer(false)}>
              <span className="arrow" aria-hidden="true">
                ▼
              </span>
              Fewer
            </button>
          </div>
        ) : !settled ? (
          <div className="hl-calls locked" aria-hidden="true">
            <span className={cn('hl-call', guess === 'more' ? 'more' : 'fewer', 'picked')}>
              <span className="arrow">{guess === 'more' ? '▲' : '▼'}</span>
              {guess === 'more' ? 'More' : 'Fewer'} locked
            </span>
          </div>
        ) : result === 'correct' ? (
          <div className="hl-calls">
            <button type="button" className="btn go wide hl-next" ref={nextRef} onClick={next}>
              Next matchup →
            </button>
          </div>
        ) : null}
      </div>

      {gameOver && (
        <section className="hl-over" aria-label="Run over">
          <div className="hl-over-top">
            <div>
              <span className="hl-over-k">Run over</span>
              <span className="hl-over-v num">
                <CountUp value={streak} duration={600} />
              </span>
              <span className="hl-over-sub">{streak === 1 ? 'right call' : 'right calls in a row'}</span>
            </div>
            {!mp && <div className="hl-over-best">
              {streak > startBest ? <span className="hl-newbest">New best</span> : <span>Best {best}</span>}
              <span className="hl-over-pack">{streak >= PACK_EVERY ? `${Math.floor(streak / PACK_EVERY)} pack${streak >= PACK_EVERY * 2 ? 's' : ''} earned` : `${PACK_EVERY - streak} short of a pack`}</span>
            </div>}
          </div>
          {run.length > 0 && (
            <ol className="hl-run" aria-label="Your run">
              {run.slice(-8).map((w, i) => {
                const wa = w.category.get(w.a);
                const wb = w.category.get(w.b);
                return (
                  <li key={w.id} style={{ animationDelay: `${i * 60}ms` }}>
                    <span className="hl-run-cat">{w.category.label}</span>
                    <span className="hl-run-names">
                      <CardName player={w.b} style={playerClub(w.b).vars}>{splitName(w.b.name).last}</CardName> {fmt(wb, w.category.decimals)}
                      <i>{wb > wa ? '>' : '<'}</i>
                      <CardName player={w.a} style={playerClub(w.a).vars}>{splitName(w.a.name).last}</CardName> {fmt(wa, w.category.decimals)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {!mp && (
            <button type="button" className="btn go wide" ref={nextRef} onClick={next}>
              Play again
            </button>
          )}
        </section>
      )}
    </div>
  );
};

export default HigherOrLower;
