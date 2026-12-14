import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import GameSprite from '../../GameSprite';
import { ClubStrip } from '@/components/arcade';
import { LedDigits } from '@/components/arcade/LedBoard';
import { ArcadeToggle } from '@/components/arcade/PixelChip';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import PixelLoader from '@/components/ui/PixelLoader';
import { useLeague } from '@/context/LeagueContext';
import { displayName } from '@/utils/displayName';
import { findNFLTeam } from '@/utils/nflTeams';
import { bannerTeamOf } from '@/utils/playerExtras';
import { usePlayerSearch } from '@/utils/usePlayerSearch';
import { reducedMotion } from '@/utils/motion';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { ArcadeButton } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { loadGameStat, saveGameStat } from '../gameUtils';
import {
  PAR,
  PICKS,
  buildCourse,
  holeDone,
  holeFor,
  keyOf,
  rngFrom,
  roundFor,
  scoreHole,
  scoreName,
  statById,
  toParLabel,
  valueOf,
  yardsOf,
  type Course,
  type Hole,
  type HoleScore,
} from './course';
import LinksScene, { type SceneHandle, type Shot } from './LinksScene';
import './links.css';

/**
 * Gridiron Links: NFL golf. Each hole names a career stat and a target; pick five players and their totals add up.
 * Every pick is a shot down the field toward the pin on the far goal line, and how close the five land decides the
 * score (par 5 = within 5%; past the end zone, 10% over, is out of bounds). Nine holes a day or endless; holes come
 * from rules over the data (course.ts) and replay from a seed (#games?g=golf&seed=<seed>).
 */

export const GOLF_BEST_KEY = 'golf:best';
const NO_BEST = -999;
type Mode = 'daily' | 'endless';

interface Played {
  hole: Hole;
  picks: string[];
  score: HoleScore | null;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const DAY0 = Date.UTC(2026, 11, 1);
const roundNo = (date: string) => Math.max(1, Math.round((Date.parse(`${date}T00:00:00Z`) - DAY0) / 86400000) + 1);
const fmtN = (n: number) => (Number.isInteger(n) ? n : Math.round(n * 10) / 10).toLocaleString('en-US');
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
/** A shared course: #games?g=golf&seed=<seed> plays endless holes from that seed */
const seedFromHash = () => {
  try {
    return window.location.hash.match(/[?&]seed=([\w-]+)/)?.[1] ?? null;
  } catch {
    return null;
  }
};

const storeKey = (date: string) => `golf:daily2:${date}`;
const readDaily = (date: string): string[][] | null => {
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
const clubColors = (club: string) => {
  const t = findNFLTeam(club);
  return t ? [`hsl(${t.primaryColor})`, `hsl(${t.secondaryColor})`] : ['#1d2a55', '#ffc83d'];
};

/** Club-colour confetti from the pin (a canvas; nothing in the page moves) */
const burst = (colors: string[]) => {
  if (reducedMotion()) return;
  const c = document.createElement('canvas');
  c.className = 'gx-confetti';
  c.width = window.innerWidth;
  c.height = window.innerHeight;
  document.body.appendChild(c);
  const g = c.getContext('2d');
  if (!g) return c.remove();
  const bits = Array.from({ length: 140 }, () => ({
    x: c.width / 2 + (Math.random() - 0.5) * 80,
    y: c.height * 0.38,
    vx: (Math.random() - 0.5) * 12,
    vy: -6 - Math.random() * 9,
    s: 4 + Math.floor(Math.random() * 4),
    c: colors[Math.floor(Math.random() * colors.length)],
  }));
  let f = 0;
  const draw = () => {
    g.clearRect(0, 0, c.width, c.height);
    bits.forEach((b) => {
      b.x += b.vx;
      b.y += b.vy;
      b.vy += 0.32;
      b.vx *= 0.985;
      g.fillStyle = b.c;
      g.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);
    });
    if (++f < 150) requestAnimationFrame(draw);
    else c.remove();
  };
  requestAnimationFrame(draw);
};

/** The broadcast scorecard: holes, par, strokes (circle under par, square over) */
const Scorecard = ({ played, offset = 0, cur }: { played: Played[]; offset?: number; cur: number }) => {
  const shown = played.slice(offset, offset + 9);
  const done = shown.filter((p) => p.score);
  const toPar = done.reduce((s, p) => s + p.score!.toPar, 0);
  return (
    <div className="gx-card" role="table" aria-label="Scorecard">
      <div className="gx-card-row gx-card-head" role="row">
        <span role="rowheader">Hole</span>
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} role="columnheader" className={cn(offset + i === cur && 'is-cur')}>
            {offset + i + 1}
          </span>
        ))}
        <span role="columnheader">Tot</span>
      </div>
      <div className="gx-card-row" role="row">
        <span role="rowheader">Par</span>
        {Array.from({ length: 9 }, (_, i) => (
          <span key={i} role="cell" className={cn(offset + i === cur && 'is-cur')}>
            {PAR}
          </span>
        ))}
        <span role="cell">{PAR * 9}</span>
      </div>
      <div className="gx-card-row gx-card-score" role="row">
        <span role="rowheader">Score</span>
        {Array.from({ length: 9 }, (_, i) => {
          const p = shown[i];
          const d = p?.score?.toPar ?? 0;
          return (
            <span key={i} role="cell" className={cn(offset + i === cur && 'is-cur')}>
              {p?.score && <b className={cn('gx-mark', d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double')}>{p.score.strokes}</b>}
            </span>
          );
        })}
        <span role="cell" className="gx-card-tot">
          {done.length ? toParLabel(toPar) : ''}
        </span>
      </div>
    </div>
  );
};

const GridironLinks = () => {
  const { getAllPlayers, dataVersion } = useLeague();
  const [shared] = useState(seedFromHash);
  const [mode, setMode] = useState<Mode>(shared ? 'endless' : 'daily');
  const [date] = useState(today);
  const [played, setPlayed] = useState<Played[]>([]);
  const [cur, setCur] = useState(0);
  const [landed, setLanded] = useState(0);
  const [flying, setFlying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [endlessSeed, setEndlessSeed] = useState(() => shared ?? Date.now().toString(36));
  const [best, setBest] = useState(() => loadGameStat(GOLF_BEST_KEY, NO_BEST));
  const scene = useRef<SceneHandle>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const course = useMemo(() => buildCourse(getAllPlayers()), [getAllPlayers, dataVersion]);
  const ready = course.byKey.size > 50;
  const endlessHole = useCallback(
    (k: number) => holeFor(course, `links:endless:${endlessSeed}:${k}`) ?? holeFor(course, `links:endless:${endlessSeed}:${k}:b`),
    [course, endlessSeed],
  );

  // the round: nine holes from the day's seed (picks restored), or endless holes one at a time
  useEffect(() => {
    if (!ready) return;
    if (mode === 'daily') {
      const holes = roundFor(course, `links:${date}`);
      const saved = readDaily(date);
      const rows: Played[] = holes.map((hole, i) => {
        const picks = (saved?.[i] ?? []).filter((k) => course.byKey.has(k));
        const sum = sumOf(course, hole, picks);
        return { hole, picks, score: holeDone(sum, picks.length, hole.target) ? scoreHole(sum, hole.target) : null };
      });
      const first = rows.findIndex((r) => !r.score);
      const at = first < 0 ? rows.length - 1 : first;
      setPlayed(rows);
      setCur(at);
      setLanded(rows[at]?.picks.length ?? 0);
      setShowResult(first < 0);
    } else {
      const h = endlessHole(0);
      setPlayed(h ? [{ hole: h, picks: [], score: null }] : []);
      setCur(0);
      setLanded(0);
      setShowResult(false);
    }
  }, [ready, course, mode, date, endlessHole]);

  const row = played[cur];
  const hole = row?.hole;
  const stat = hole ? statById(hole.stat) : null;
  const shots: Shot[] = useMemo(() => {
    if (!row) return [];
    let run = 0;
    return row.picks.map((k) => {
      const n = valueOf(course, row.hole.stat, k);
      run += n;
      return { player: course.byKey.get(k)!, n, at: yardsOf(run, row.hole.target) };
    });
  }, [course, row]);
  const shownSum = shots.slice(0, landed).reduce((s, x) => s + x.n, 0);
  const toPin = hole ? hole.target - shownSum : 0;

  // dev server only: the hole's book for the WebKit play-through script (never in a build)
  useEffect(() => {
    if (import.meta.env.DEV && hole) (window as unknown as { __gxHole?: unknown }).__gxHole = { ...hole, names: hole.book.map((k) => course.byKey.get(k)?.name), top: (course.pools.get(hole.stat) ?? []).slice(0, 8).map((e) => course.byKey.get(e.key)?.name) };
  }, [course, hole]);

  // search: the players who hold the stat
  const holders = useMemo(() => (stat ? getAllPlayers().filter((p) => !p.isRealLegend && stat.pos.includes(p.position)) : []), [getAllPlayers, stat]);
  const search = usePlayerSearch(holders, { limit: 6 });
  const [focus, setFocus] = useState(false);

  const roundToPar = played.reduce((s, p) => s + (p.score?.toPar ?? 0), 0);
  const roundOver = mode === 'daily' && played.length > 0 && played.every((p) => p.score);

  const finishHole = useCallback(
    (picks: string[]) => {
      if (!row) return;
      const score = scoreHole(sumOf(course, row.hole, picks), row.hole.target);
      const next = played.map((p, i) => (i === cur ? { ...p, picks, score } : p));
      startTransition(() => {
        setPlayed(next);
        setShowResult(true);
      });
      if (mode === 'daily') {
        writeDaily(date, next);
        if (next.every((p) => p.score)) {
          const total = next.reduce((t, p) => t + p.score!.toPar, 0);
          if (best === NO_BEST || total < best) {
            saveGameStat(GOLF_BEST_KEY, total);
            setBest(total);
          }
        }
      }
      if (score.toPar <= -1) {
        scene.current?.punch('hit');
        burst([...clubColors(row.hole.club), '#ffc83d', '#f1f4ff']);
      } else if (score.finish === 'bust') scene.current?.punch('bust');
    },
    [course, row, played, cur, mode, date, best],
  );

  const tryPick = (p: Player) => {
    if (!row || row.score || flying) return;
    const key = keyOf(p);
    if (row.picks.includes(key)) {
      setNote(`${displayName(p.name)} is already on this hole`);
      return;
    }
    setNote(null);
    search.setQuery('');
    inputRef.current?.blur();
    const before = sumOf(course, row.hole, row.picks);
    const after = before + valueOf(course, row.hole.stat, key);
    const picks = [...row.picks, key];
    const done = holeDone(after, picks.length, row.hole.target);
    // the ball leaves first; React's render follows inside a transition
    setFlying(true);
    const flight = scene.current?.fly(yardsOf(before, row.hole.target), yardsOf(after, row.hole.target), picks.length - 1, done && scoreHole(after, row.hole.target).toPar <= -2) ?? Promise.resolve();
    startTransition(() => setPlayed((all) => all.map((x, i) => (i === cur ? { ...x, picks } : x))));
    flight.then(() => {
      setFlying(false);
      setLanded(picks.length);
      if (done) finishHole(picks);
      else scene.current?.punch('hit');
    });
  };

  const nextHole = () => {
    setShowResult(false);
    setNote(null);
    if (mode === 'daily') {
      const i = played.findIndex((p) => !p.score);
      if (i >= 0) {
        setCur(i);
        setLanded(played[i].picks.length);
      }
      return;
    }
    const h = endlessHole(played.length);
    if (!h) return;
    setPlayed((all) => [...all, { hole: h, picks: [], score: null }]);
    setCur(played.length);
    setLanded(0);
  };

  const share = async () => {
    const lines = [
      `Gridiron Links #${roundNo(date)} · ${dateLabel(date)}`,
      `${played.reduce((s, p) => s + (p.score?.strokes ?? 0), 0)} (${toParLabel(roundToPar)}) on par ${PAR * played.length}`,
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

  if (!ready || !row || !hole || !stat) {
    return (
      <div className="gx">
        <PixelLoader label="Mowing" what="the course" minHeight={360} />
      </div>
    );
  }

  const score = row.score;
  const [c1, c2] = clubColors(hole.club);
  const rows = search.searching ? search.rows : [];
  const verdict = score ? (score.finish === 'bust' ? 'Out of bounds' : scoreName(score.toPar)) : '';
  const endlessOffset = mode === 'endless' ? Math.floor(cur / 9) * 9 : 0;
  const offLabel = (s: HoleScore) =>
    s.finish === 'bust' ? `${fmtN(shownSum - hole.target)} past the pin` : s.finish === 'albatross' ? 'Dead on the pin' : `${s.off < 0.01 ? fmtN(Math.abs(shownSum - hole.target)) : `${(s.off * 100).toFixed(1)}%`} ${shownSum > hole.target ? 'past' : 'short of'} the pin`;

  return (
    <div className="gx" style={{ '--gx-c1': c1, '--gx-c2': c2 } as CSSProperties}>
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
        <span className="gx-total" aria-label={`Round ${toParLabel(roundToPar)}`}>
          <i>Round</i>
          <b className={cn(roundToPar < 0 && 'is-under', roundToPar > 0 && 'is-over')}>{toParLabel(roundToPar)}</b>
        </span>
      </div>

      <HowToStrip
        id="golf2"
        accent="var(--turf)"
        steps={[
          'Pick 5 players. Their career totals add up toward the target.',
          'Finish within 5% for par, 2% for a birdie, 0.5% for an eagle.',
          'More than 10% over is out of bounds. No player twice on a hole.',
        ]}
      />

      {/* the hole card: a broadcast lower third in the club's colours */}
      <header className="gx-board">
        <div className="gx-board-hole">
          <span className="gx-k">Hole</span>
          <b>{cur + 1}</b>
          <span className="gx-par">Par {PAR}</span>
        </div>
        <div className="gx-board-main">
          <span className="gx-k">Career {stat.label.replace(/^\w+/, (w) => w.toLowerCase())}</span>
          <div className="gx-target">
            <LedDigits value={fmtN(hole.target)} color="amber" dot={3} />
            <span className="gx-unit">{stat.unit}</span>
          </div>
        </div>
      </header>

      <div className="gx-stage">
        <LinksScene
          ref={scene}
          club={hole.club}
          shots={shots}
          landed={landed}
          holed={!!score && score.toPar <= -2}
          holeNo={cur + 1}
          done={!!score}
          label={`Hole ${cur + 1}: ${fmtN(Math.max(0, toPin))} ${stat.unit} to the pin`}
        />
        <div className="gx-yardage" aria-live="polite">
          <span className="gx-k">{toPin >= 0 ? 'To the pin' : 'Past the pin'}</span>
          <b className="num">{fmtN(Math.abs(toPin))}</b>
          <span className="gx-balls" aria-label={`${PICKS - row.picks.length} picks left`}>
            {Array.from({ length: PICKS }, (_, i) => (
              <i key={i} className={cn(i < row.picks.length && 'is-used')} />
            ))}
          </span>
        </div>
        {score && showResult && (
          <div className="gx-result" role="status">
            <div className={cn('gx-result-plate', `is-${score.finish}`, score.toPar < 0 && 'is-under', score.toPar > 0 && 'is-over')}>
              <span className="gx-k">{offLabel(score)}</span>
              <strong>{verdict}</strong>
              <span className="gx-result-n">
                {score.strokes} <i>on a par {PAR}</i>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* the five shots */}
      <ol className="gx-shots" aria-label="Your picks">
        {Array.from({ length: PICKS }, (_, i) => {
          const s = shots[i];
          if (!s)
            return (
              <li key={`e${i}`} className={cn('is-empty', i === row.picks.length && !score && 'is-next')} aria-hidden="true">
                <span className="gx-shot-fig" />
                <span className="gx-shot-slot">Shot {i + 1}</span>
              </li>
            );
          return (
            <li key={`${s.player.name}-${i}`} className={cn(i >= landed && 'is-air')}>
              <button
                type="button"
                className="gx-shot-fig"
                aria-label={`${displayName(s.player.name)}, quick look`}
                data-player-key={keyOf(s.player)}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  openPlayerPeek(keyOf(s.player), r.left + r.width / 2, r.top + r.height / 2);
                }}
              >
                <GameSprite player={s.player} kind="bust" size="s" hoverName={false} />
              </button>
              <ClubStrip club={bannerTeamOf(s.player)} size="sm" className="gx-shot-name">
                {displayName(s.player.name)}
              </ClubStrip>
              <span className="gx-shot-n num">{i < landed ? `+${fmtN(s.n)}` : '···'}</span>
            </li>
          );
        })}
      </ol>

      {note && (
        <p className="gx-note" role="status">
          {note}
        </p>
      )}
      {!score ? (
        <div className="gx-search">
          <input
            ref={inputRef}
            type="search"
            inputMode="search"
            autoComplete="off"
            enterKeyHint="go"
            placeholder={`Shot ${row.picks.length + 1}: search players…`}
            aria-label="Search players"
            value={search.query}
            disabled={flying}
            onChange={(e) => {
              search.setQuery(e.target.value);
              setNote(null);
            }}
            onFocus={() => setFocus(true)}
            onBlur={() => window.setTimeout(() => setFocus(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && rows[0]) tryPick(rows[0]);
            }}
          />
          {focus && rows.length > 0 && (
            <ul className="gx-suggest" role="listbox" aria-label="Players">
              {rows.map((p) => (
                <li key={keyOf(p)} role="option" aria-selected={false}>
                  <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => tryPick(p)}>
                    <span className="gx-sug-fig">
                      <GameSprite player={p} kind="bust" size="s" hoverName={false} />
                    </span>
                    <ClubStrip club={bannerTeamOf(p)} size="sm" className="gx-sug-strip">
                      {displayName(p.name)}
                    </ClubStrip>
                    <span className="gx-sug-pos">{p.position}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="gx-after">
          <div className="gx-book">
            <span className="gx-k">
              The book · {fmtN(hole.bookSum)} {stat.unit}
            </span>
            <ul>
              {hole.book.map((k) => {
                const p = course.byKey.get(k);
                if (!p) return null;
                return (
                  <li key={k}>
                    <button
                      type="button"
                      className="gx-book-fig"
                      aria-label={`${displayName(p.name)}, quick look`}
                      data-player-key={k}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        openPlayerPeek(k, r.left + r.width / 2, r.top + r.height / 2);
                      }}
                    >
                      <GameSprite player={p} kind="bust" size="s" hoverName={false} />
                    </button>
                    <span className="gx-book-name">{displayName(p.name)}</span>
                    <b className="num">{fmtN(valueOf(course, hole.stat, k))}</b>
                  </li>
                );
              })}
            </ul>
          </div>
          {roundOver ? (
            <div className="gx-final">
              <span className="gx-k">
                Daily #{roundNo(date)} · {dateLabel(date)}
              </span>
              <strong className={cn(roundToPar < 0 && 'is-under', roundToPar > 0 && 'is-over')}>{toParLabel(roundToPar)}</strong>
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
              {mode === 'daily' ? `Hole ${played.findIndex((p) => !p.score) + 1}` : `Hole ${played.length + 1}`} <span aria-hidden="true">▸</span>
            </ArcadeButton>
          )}
        </div>
      )}

      <Scorecard played={played} offset={endlessOffset} cur={cur} />
      {best !== NO_BEST && mode === 'daily' && <p className="gx-best">Best round {toParLabel(best)}</p>}
    </div>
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
