import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArcadeToggle } from '@/components/arcade/PixelChip';
import PixelLoader from '@/components/ui/PixelLoader';
import { useLeague } from '@/context/LeagueContext';
import { cn } from '@/lib/utils';
import { ArcadeButton } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { loadGameStat, saveGameStat } from '../gameUtils';
import { PAR, buildCourse, holeFor, roundFor, scoreHole, toParLabel, valueOf, type Course, type Hole, type HoleScore } from './course';
import { GolfCard, tonesFor, type Golfer } from './golfUi';
import Match from './Match';
import { SeatFigure } from '../passPlay/parts';
import PickTurn from './PickTurn';
import Reveal from './Reveal';
import './links.css';

/**
 * Gridiron Links: NFL golf (owner: "pick 5 players to get closest to 20K rushing yards or smth like that"; "i shouldn't
 * know how much a selection has until the very end (this is mainly a PVP game)"). Each hole names a career stat and a
 * target; you pick five players blind and their career totals add up. Nobody sees a number until the reveal, where the
 * shots fly down the side-on field one at a time. Par 5 = within 5%; past the end zone (10% over) is out of bounds.
 *
 * Pass-and-play is the headline (Match.tsx: 2-4 golfers, 3 or 9 holes). Solo plays nine holes a day or endless against
 * par, with the book shown after each reveal. Holes come from rules over the data (course.ts) and replay from a seed
 * (#games?g=golf&seed=<seed> plays endless holes from that seed).
 */

export const GOLF_BEST_KEY = 'golf:best';
const NO_BEST = -999;
type Mode = 'daily' | 'endless';

interface Played {
  hole: Hole;
  picks: string[] | null;
  score: HoleScore | null;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const DAY0 = Date.UTC(2026, 11, 1);
const roundNo = (date: string) => Math.max(1, Math.round((Date.parse(`${date}T00:00:00Z`) - DAY0) / 86400000) + 1);
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const seedFromHash = () => {
  try {
    return window.location.hash.match(/[?&]seed=([\w-]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
};

const storeKey = (date: string) => `golf:daily3:${date}`;
const readDaily = (date: string): (string[] | null)[] | null => {
  try {
    const v = JSON.parse(localStorage.getItem(storeKey(date)) ?? 'null');
    return Array.isArray(v?.picks) ? v.picks : null;
  } catch {
    return null;
  }
};
const writeDaily = (date: string, played: Played[]) => {
  try {
    localStorage.setItem(storeKey(date), JSON.stringify({ picks: played.map((p) => p.picks) }));
  } catch {
    // storage unavailable: the round just won't survive a reload
  }
};
const sumOf = (c: Course, h: Hole, picks: string[]) => picks.reduce((s, k) => s + valueOf(c, h.stat, k), 0);

/** Solo: nine holes a day (or endless) against par */
const Solo = ({ course }: { course: Course }) => {
  const [shared] = useState(seedFromHash);
  const [mode, setMode] = useState<Mode>(shared ? 'endless' : 'daily');
  const [date] = useState(today);
  const [played, setPlayed] = useState<Played[]>([]);
  const [cur, setCur] = useState(0);
  const [restored, setRestored] = useState(false);
  const [endlessSeed, setEndlessSeed] = useState(() => shared ?? Date.now().toString(36));
  const [best, setBest] = useState(() => loadGameStat(GOLF_BEST_KEY, NO_BEST));
  const [note, setNote] = useState<string | null>(null);
  const endlessHole = useCallback(
    (k: number) => holeFor(course, `links:endless:${endlessSeed}:${k}`) ?? holeFor(course, `links:endless:${endlessSeed}:${k}:b`),
    [course, endlessSeed],
  );

  useEffect(() => {
    if (mode === 'daily') {
      const holes = roundFor(course, `links:${date}`);
      const saved = readDaily(date);
      const rows: Played[] = holes.map((hole, i) => {
        const picks = saved?.[i]?.filter((k) => course.byKey.has(k)) ?? null;
        return { hole, picks: picks?.length ? picks : null, score: picks?.length ? scoreHole(sumOf(course, hole, picks), hole.target) : null };
      });
      const open = rows.findIndex((r) => !r.score);
      setPlayed(rows);
      setCur(open < 0 ? rows.length - 1 : open);
      setRestored(open < 0);
    } else {
      const h = endlessHole(0);
      setPlayed(h ? [{ hole: h, picks: null, score: null }] : []);
      setCur(0);
      setRestored(false);
    }
  }, [course, mode, date, endlessHole]);

  const row = played[cur];
  // dev server only: the hole's book for the WebKit play-through script (never in a build)
  useEffect(() => {
    if (import.meta.env.DEV && row)
      (window as unknown as { __gxHole?: unknown }).__gxHole = {
        ...row.hole,
        names: row.hole.book.map((k) => course.byKey.get(k)?.name),
        top: (course.pools.get(row.hole.stat) ?? []).slice(0, 8).map((e) => course.byKey.get(e.key)?.name),
      };
  }, [course, row]);

  const you: Golfer = useMemo(() => ({ name: 'You', club: row?.hole.club ?? '', seat: 0 }), [row?.hole.club]);
  const tones = useMemo(() => tonesFor([you]), [you]);
  const toPar = played.reduce((s, p) => s + (p.score?.toPar ?? 0), 0);
  const roundOver = mode === 'daily' && played.length > 0 && played.every((p) => p.score);

  const lock = (picks: string[]) => {
    setRestored(false);
    setPlayed((all) => all.map((p, i) => (i === cur ? { ...p, picks } : p)));
  };
  const scored = useCallback(
    (scores: HoleScore[]) => {
      setPlayed((all) => {
        const next = all.map((p, i) => (i === cur ? { ...p, score: scores[0] } : p));
        if (mode === 'daily') {
          writeDaily(date, next);
          if (next.every((p) => p.score)) {
            const total = next.reduce((t, p) => t + p.score!.toPar, 0);
            const b = loadGameStat(GOLF_BEST_KEY, NO_BEST);
            if (b === NO_BEST || total < b) {
              saveGameStat(GOLF_BEST_KEY, total);
              setBest(total);
            }
          }
        }
        return next;
      });
    },
    [cur, mode, date],
  );
  const nextHole = () => {
    setRestored(false);
    if (mode === 'daily') {
      const i = played.findIndex((p) => !p.score);
      if (i >= 0) setCur(i);
      return;
    }
    const h = endlessHole(played.length);
    if (!h) return;
    setPlayed((all) => [...all, { hole: h, picks: null, score: null }]);
    setCur(played.length);
  };
  const share = async () => {
    const lines = [
      `Gridiron Links #${roundNo(date)} · ${dateLabel(date)}`,
      `${played.reduce((s, p) => s + (p.score?.strokes ?? 0), 0)} (${toParLabel(toPar)}) on par ${PAR * played.length}`,
      played.map((p) => (p.score ? toParLabel(p.score.toPar) : '·')).join(' '),
    ].join('\n');
    try {
      if (navigator.share) await navigator.share({ text: lines });
      else {
        await navigator.clipboard.writeText(lines);
        setNote('Scorecard copied');
      }
    } catch {
      // share sheet dismissed
    }
  };

  if (!row) return <PixelLoader label="Mowing" what="the course" minHeight={360} />;

  const offset = mode === 'endless' ? Math.floor(cur / 9) * 9 : 0;
  const cardScores = [Array.from({ length: 9 }, (_, i) => played[offset + i]?.score?.toPar ?? null)];
  const nextOpen = played.findIndex((p, i) => i !== cur && !p.score);

  return (
    <div className="gx">
      <div className="gx-top">
        <ArcadeToggle
          label="Course"
          value={mode}
          onChange={(m) => {
            setMode(m);
            if (m === 'endless') setEndlessSeed(Date.now().toString(36));
          }}
          options={[
            { value: 'daily', label: `Daily #${roundNo(date)}` },
            { value: 'endless', label: 'Endless' },
          ]}
          size="sm"
        />
        <span className="gx-total" aria-label={`Round ${toParLabel(toPar)}`}>
          <i>Round</i>
          <b className={cn(toPar < 0 && 'is-under', toPar > 0 && 'is-over')}>{toParLabel(toPar)}</b>
        </span>
      </div>
      <HowToStrip
        id="golf3"
        accent="var(--turf)"
        steps={['Pick 5 players blind. Their career totals add up toward the target.', 'The reveal flies them down the field. Within 5% is par, 2% a birdie.', 'More than 10% over is out of bounds. 2–4P is pass and play.']}
      />
      {!row.picks ? (
        <PickTurn key={`${mode}-${cur}-${row.hole.id}`} course={course} hole={row.hole} holeNo={cur + 1} golfer={you} figure={<SeatFigure player={{ name: 'You', club: row.hole.club }} seat={0} size="s" />} lockLabel="Lock in · tee off" onLock={lock} />
      ) : (
        <Reveal
          key={`${mode}-${cur}-${row.hole.id}-r`}
          course={course}
          hole={row.hole}
          holeNo={cur + 1}
          golfers={[you]}
          picks={[row.picks]}
          tones={tones}
          instant={restored}
          showBook
          onDone={scored}
          after={
            roundOver ? (
              <div className="gx-final">
                <span className="gx-k">
                  Daily #{roundNo(date)} · {dateLabel(date)}
                </span>
                <strong className={cn(toPar < 0 && 'is-under', toPar > 0 && 'is-over')}>{toParLabel(toPar)}</strong>
                <div className="gx-final-actions">
                  <ArcadeButton tone="go" onClick={share}>
                    Share card
                  </ArcadeButton>
                  <ArcadeButton
                    tone="ghost"
                    onClick={() => {
                      setMode('endless');
                      setEndlessSeed(Date.now().toString(36));
                    }}
                  >
                    Play endless
                  </ArcadeButton>
                </div>
              </div>
            ) : (
              <ArcadeButton tone="go" wide className="gx-next" onClick={nextHole}>
                {mode === 'daily' ? `Hole ${nextOpen + 1}` : `Hole ${played.length + 1}`} <span aria-hidden="true">▸</span>
              </ArcadeButton>
            )
          }
        />
      )}
      {note && (
        <p className="gx-note" role="status">
          {note}
        </p>
      )}
      <GolfCard golfers={[you]} scores={cardScores} holes={9} cur={cur - offset} tones={tones} />
      {best !== NO_BEST && mode === 'daily' && <p className="gx-best">Best round {toParLabel(best)}</p>}
    </div>
  );
};

const GridironLinks = ({ multi = false, onExitMulti, onLive }: { multi?: boolean; onExitMulti?: () => void; onLive?: (live: boolean) => void }) => {
  const { getAllPlayers, dataVersion } = useLeague();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const course = useMemo(() => buildCourse(getAllPlayers()), [getAllPlayers, dataVersion]);
  if (course.byKey.size <= 50)
    return (
      <div className="gx">
        <PixelLoader label="Mowing" what="the course" minHeight={360} />
      </div>
    );
  return multi ? (
    <div className="gx">
      <Match course={course} onExit={() => onExitMulti?.()} onLive={onLive} />
    </div>
  ) : (
    <Solo course={course} />
  );
};

/** The Arcade cabinet art: the hole side-on in miniature (tee, a shot's tracer, the pin on the far goal line) */
export const GolfArt = () => (
  <div className="ma-golf" aria-hidden="true">
    <span className="ma-golf-field" />
    <svg className="ma-golf-arc" viewBox="0 0 150 110" width="150" height="110">
      <path d="M16 80 Q 74 6 131 78" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 5" />
    </svg>
    <span className="ma-golf-pole" />
    <span className="ma-golf-flag" />
    <span className="ma-golf-ball" />
    <span className="ma-golf-card">
      <b>Par 5</b>
      <i>20,000</i>
    </span>
  </div>
);

export default GridironLinks;
