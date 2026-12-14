import { startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import GameSprite from '../../GameSprite';
import { ClubStrip } from '@/components/arcade';
import { LedDigits } from '@/components/arcade/LedBoard';
import { ArcadeToggle } from '@/components/arcade/PixelChip';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import PixelLoader from '@/components/ui/PixelLoader';
import { loadDraftFile, type DraftFile } from '@/utils/draftInfo';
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
  MAX_PICKS,
  buildCourse,
  eligible,
  holeDone,
  holeFor,
  parsFor,
  rngFrom,
  scoreHole,
  scoreName,
  seasonPlan,
  spreadTag,
  statById,
  toParLabel,
  valueOn,
  yardsOf,
  type Course,
  type Hole,
  type HoleScore,
  type Rule,
} from './course';
import LinksScene, { type SceneHandle, type Shot } from './LinksScene';
import { SEASON_YEARS, loadSeason, useGolfPlayers } from './useCourse';
import './links.css';

/**
 * Gridiron Links: NFL golf. Nine holes a day (or endless): each hole names a stat, a target and a rule; pick up to
 * five players who fit and whose numbers add up to the target. Every pick is a shot down the field toward the pin on
 * the far goal line. Hole out inside the cup (1%), or putt out from where you stop; past the end zone (10% over) is
 * out of bounds. Holes, targets and par come from rules over the data (course.ts).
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

const storeKey = (date: string) => `golf:daily:${date}`;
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
    localStorage.setItem(storeKey(date), JSON.stringify({ picks: played.map((p) => p.picks), done: played.map((p) => !!p.score) }));
  } catch {
    // storage unavailable: the round just won't survive a reload
  }
};

const sumOf = (c: Course, h: Hole, picks: string[]) => picks.reduce((s, k) => s + (c.byKey.get(k) ? valueOn(c, h, c.byKey.get(k)!) : 0), 0);

/** A rule as a chip: a club rule is the club's strip, a college its colours, the rest pixel tags */
const RuleChip = ({ rule, draft }: { rule: Rule; draft: DraftFile | null }) => {
  if (rule.fam === 'club') return <ClubStrip club={rule.val} size="sm">{rule.label}</ClubStrip>;
  if (rule.fam === 'college') {
    const col = draft?.colleges[rule.val];
    const style = { '--rc1': col?.c ? `#${col.c}` : '#1d2a55', '--rc2': col?.a ? `#${col.a}` : '#ffc83d' } as CSSProperties;
    return (
      <span className="gx-rule gx-rule--school" style={style}>
        {rule.label}
      </span>
    );
  }
  return <span className="gx-rule">{rule.label}</span>;
};

/** Club-colour confetti from the pin (canvas, transform-free) */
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
  const strokes = shown.reduce((s, p) => s + (p.score?.strokes ?? 0), 0);
  const par = shown.reduce((s, p) => s + (p.score ? p.hole.par : 0), 0);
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
            {shown[i]?.hole.par ?? ''}
          </span>
        ))}
        <span role="cell">{shown.reduce((s, p) => s + p.hole.par, 0) || ''}</span>
      </div>
      <div className="gx-card-row gx-card-score" role="row">
        <span role="rowheader">Score</span>
        {Array.from({ length: 9 }, (_, i) => {
          const p = shown[i];
          const d = p?.score ? p.score.strokes - p.hole.par : null;
          return (
            <span key={i} role="cell" className={cn(offset + i === cur && 'is-cur')}>
              {p?.score && <b className={cn('gx-mark', d! <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'double')}>{p.score.strokes}</b>}
            </span>
          );
        })}
        <span role="cell" className="gx-card-tot">
          {par ? toParLabel(strokes - par) : ''}
        </span>
      </div>
    </div>
  );
};

const GridironLinks = () => {
  const golfers = useGolfPlayers();
  const [draft, setDraft] = useState<DraftFile | null>(null);
  useEffect(() => void loadDraftFile().then(setDraft), []);
  const [mode, setMode] = useState<Mode>('daily');
  const [date] = useState(today);
  const [course, setCourse] = useState<Course | null>(null);
  const [played, setPlayed] = useState<Played[]>([]);
  const [cur, setCur] = useState(0);
  const [landed, setLanded] = useState(0);
  const [flying, setFlying] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [endlessSeed, setEndlessSeed] = useState(() => String(Date.now()));
  const [best, setBest] = useState(() => loadGameStat(GOLF_BEST_KEY, NO_BEST));
  const scene = useRef<SceneHandle>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // ---- the round: nine holes from the day's seed (season books loaded first), or endless holes one at a time
  useEffect(() => {
    if (!golfers) return;
    let live = true;
    (async () => {
      if (mode === 'daily') {
        const seed = `links:${date}`;
        const plan = seasonPlan(seed, 9, SEASON_YEARS);
        const years = [...new Set(plan.filter((y): y is number => y != null))];
        const books = await Promise.all(years.map(loadSeason));
        const seasons = new Map(years.map((y, i) => [y, books[i]] as const).filter((e): e is [number, NonNullable<(typeof books)[number]>] => !!e[1]));
        const c = buildCourse(golfers, seasons);
        const pars = parsFor(seed);
        const holes = pars.map((par, i) => holeFor(c, `${seed}:h${i}`, par, plan[i] != null && seasons.has(plan[i]!) ? plan[i] : null) ?? holeFor(c, `${seed}:h${i}:c`, par, null));
        const saved = readDaily(date);
        const rows: Played[] = holes.filter((h): h is Hole => !!h).map((hole, i) => {
          const picks = (saved?.[i] ?? []).filter((k) => c.byKey.has(k));
          const sum = sumOf(c, hole, picks);
          const finished = picks.length > 0 && (holeDone(sum, picks.length, hole) || (saved?.[i + 1]?.length ?? 0) > 0);
          return { hole, picks, score: finished ? scoreHole(sum, picks.length, hole) : null };
        });
        if (!live) return;
        const first = rows.findIndex((r) => !r.score);
        setCourse(c);
        setPlayed(rows);
        setCur(first < 0 ? rows.length - 1 : first);
        setLanded(rows[first < 0 ? rows.length - 1 : first]?.picks.length ?? 0);
        setShowResult(first < 0);
      } else {
        const c = await nextEndless(0, buildCourse(golfers, new Map()));
        if (!live || !c) return;
        setCourse(c.course);
        setPlayed([{ hole: c.hole, picks: [], score: null }]);
        setCur(0);
        setLanded(0);
        setShowResult(false);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [golfers, mode, date, endlessSeed]);

  /** Endless hole k: a par and maybe a season from the session seed */
  const nextEndless = async (k: number, base: Course): Promise<{ course: Course; hole: Hole } | null> => {
    if (!golfers) return null;
    const seed = `links:endless:${endlessSeed}:${k}`;
    const r = rngFrom(seed);
    const par = ([3, 4, 4, 4, 5] as const)[Math.floor(r() * 5)];
    const season = r() < 0.28 ? SEASON_YEARS[Math.floor(r() * SEASON_YEARS.length)] : null;
    let c = base;
    if (season != null && !c.seasons.has(season)) {
      const book = await loadSeason(season);
      if (book) c = buildCourse(golfers, new Map([...c.seasons, [season, book]]));
    }
    const hole = holeFor(c, seed, par, season != null && c.seasons.has(season) ? season : null) ?? holeFor(c, `${seed}:c`, par, null);
    return hole ? { course: c, hole } : null;
  };

  const row = played[cur];
  const hole = row?.hole;
  const stat = hole ? statById(hole.stat) : null;
  const sum = course && row ? sumOf(course, hole!, row.picks) : 0;
  const shots: Shot[] = useMemo(() => {
    if (!course || !row) return [];
    let run = 0;
    return row.picks.map((k) => {
      const g = course.byKey.get(k)!;
      const n = valueOn(course, row.hole, g);
      run += n;
      return { player: g.p, n, at: yardsOf(run, row.hole.target) };
    });
  }, [course, row]);
  const shownSum = shots.slice(0, landed).reduce((s, x) => s + x.n, 0);
  // dev server only: the hole's book for the WebKit play-through script (never in a build)
  useEffect(() => {
    if (import.meta.env.DEV && course && hole) (window as unknown as { __gxHole?: unknown }).__gxHole = { ...hole, names: hole.book.map((k) => course.byKey.get(k)?.name) };
  }, [course, hole]);
  const toPin = hole ? hole.target - shownSum : 0;

  // search: only players who hold the stat (any of them may be tried; the rule is checked on the pick)
  const holders = useMemo(() => (course && stat ? course.players.filter((g) => stat.pos.includes(g.pos)).map((g) => g.p) : []), [course, stat]);
  const search = usePlayerSearch(holders, { limit: 6 });
  const [focus, setFocus] = useState(false);

  const roundToPar = played.reduce((s, p) => s + (p.score ? p.score.strokes - p.hole.par : 0), 0);
  const holesDone = played.filter((p) => p.score).length;
  const roundOver = mode === 'daily' && played.length > 0 && holesDone === played.length;

  const finishHole = useCallback(
    (picks: string[]) => {
      if (!course || !row) return;
      const s = sumOf(course, row.hole, picks);
      const score = scoreHole(s, picks.length, row.hole);
      const next = played.map((p, i) => (i === cur ? { ...p, picks, score } : p));
      startTransition(() => {
        setPlayed(next);
        setShowResult(true);
      });
      if (mode === 'daily') {
        writeDaily(date, next);
        if (next.every((p) => p.score)) {
          const total = next.reduce((t, p) => t + p.score!.strokes - p.hole.par, 0);
          if (best === NO_BEST || total < best) {
            saveGameStat(GOLF_BEST_KEY, total);
            setBest(total);
          }
        }
      }
      const team = findNFLTeam(row.hole.club);
      if (score.finish === 'holed') {
        scene.current?.punch('hit');
        burst(team ? [`hsl(${team.primaryColor})`, `hsl(${team.secondaryColor})`, '#ffc83d', '#f1f4ff'] : ['#ffc83d', '#27b36a', '#f1f4ff']);
      } else if (score.finish === 'bust') scene.current?.punch('bust');
      window.setTimeout(() => resultRef.current?.focus({ preventScroll: true }), 60);
    },
    [course, row, played, cur, mode, date, best],
  );

  const tryPick = (p: Player) => {
    if (!course || !row || row.score || flying) return;
    const key = `${p.position}:${p.name}`;
    const g = course.byKey.get(key);
    if (!g) return;
    if (row.picks.includes(key)) return setNote('Already on this hole');
    if (!eligible(course, row.hole, g)) {
      setNote(`${displayName(p.name)} doesn't fit: ${row.hole.rules.map((r) => r.label).join(' · ')}`);
      inputRef.current?.animate([{ transform: 'translateX(0px)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(0px)' }], { duration: 320 });
      return;
    }
    const tag = spreadTag(course, row.hole, g);
    if (tag && row.picks.some((k) => spreadTag(course, row.hole, course.byKey.get(k)!) === tag)) {
      setNote(row.hole.spread === 'clubs' ? 'One pick per club on this hole' : 'One pick per debut decade on this hole');
      return;
    }
    setNote(null);
    search.setQuery('');
    inputRef.current?.blur();
    const n = valueOn(course, row.hole, g);
    const before = sumOf(course, row.hole, row.picks);
    const after = before + n;
    const picks = [...row.picks, key];
    // the ball leaves first; React's render follows inside a transition
    setFlying(true);
    const flight = scene.current?.fly(yardsOf(before, row.hole.target), yardsOf(after, row.hole.target), picks.length - 1, Math.abs(after - row.hole.target) <= row.hole.cup) ?? Promise.resolve();
    startTransition(() => setPlayed((all) => all.map((x, i) => (i === cur ? { ...x, picks } : x))));
    flight.then(() => {
      setFlying(false);
      setLanded(picks.length);
      if (holeDone(after, picks.length, row.hole)) finishHole(picks);
      else scene.current?.punch('hit');
    });
  };

  const nextHole = async () => {
    if (!course) return;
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
    const nx = await nextEndless(played.length, course);
    if (!nx) return;
    setCourse(nx.course);
    setPlayed((all) => [...all, { hole: nx.hole, picks: [], score: null }]);
    setCur(played.length);
    setLanded(0);
  };

  const share = async () => {
    const lines = [
      `Gridiron Links #${roundNo(date)} · ${dateLabel(date)}`,
      `${played.reduce((s, p) => s + (p.score?.strokes ?? 0), 0)} (${toParLabel(roundToPar)}) on par ${played.reduce((s, p) => s + p.hole.par, 0)}`,
      played.map((p) => (p.score ? toParLabel(p.score.strokes - p.hole.par) : '·')).join(' '),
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

  if (!golfers || !course || !row || !hole || !stat) {
    return (
      <div className="gl">
        <PixelLoader label="Mowing" what="the course" minHeight={360} />
      </div>
    );
  }

  const college = hole.college ? { name: hole.college, c: draft?.colleges[hole.college]?.c, a: draft?.colleges[hole.college]?.a } : null;
  const score = row.score;
  const diff = score ? score.strokes - hole.par : 0;
  const team = findNFLTeam(hole.club);
  const clubStyle = {
    '--gx-c1': college?.c ? `#${college.c}` : team ? `hsl(${team.primaryColor})` : '#1d2a55',
    '--gx-c2': college?.a ? `#${college.a}` : team ? `hsl(${team.secondaryColor})` : '#ffc83d',
  } as CSSProperties;
  const picksLeft = MAX_PICKS - row.picks.length;
  const scopeLabel = hole.season ? `${hole.season} season` : 'Career';
  const rows = search.searching ? search.rows : [];
  const verdict = score ? (score.finish === 'bust' ? 'Out of bounds' : score.finish === 'holed' && row.picks.length === 1 ? 'Ace' : scoreName(diff)) : '';
  const endlessOffset = mode === 'endless' ? Math.floor(cur / 9) * 9 : 0;

  return (
    <div className="gl" style={clubStyle}>
      <div className="gx-top">
        <ArcadeToggle
          label="Course"
          value={mode}
          onChange={(m) => {
            setMode(m);
            if (m === 'endless') setEndlessSeed(String(Date.now()));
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
        id="golf"
        accent="var(--turf)"
        steps={[
          'Each hole: a stat, a target and a rule. Pick up to 5 players who fit; their numbers add up.',
          'Every pick is a shot toward the pin. Land within 1% to hole out; stop early and you putt (1 to 3).',
          'Past the end zone (10% over) is out of bounds. Par is the fewest picks that hole out, plus one.',
        ]}
      />

      {/* the hole card: a broadcast lower-third over the clubhouse board */}
      <header className="gx-board">
        <div className="gx-board-hole">
          <span className="gx-k">Hole</span>
          <b>{cur + 1}</b>
          <span className="gx-par">Par {hole.par}</span>
        </div>
        <div className="gx-board-main">
          <span className="gx-k">
            {scopeLabel} · {stat.label}
          </span>
          <div className="gx-target">
            <LedDigits value={fmtN(hole.target)} color="amber" dot={3} />
            <span className="gx-unit">{stat.unit}</span>
          </div>
        </div>
      </header>
      <div className="gx-rules" aria-label="Who can play this hole">
        {hole.rules.map((r) => (
          <RuleChip key={`${r.fam}${r.val}`} rule={r} draft={draft} />
        ))}
        {hole.spread && <span className="gx-rule gx-rule--spread">{hole.spread === 'clubs' ? 'One per club' : 'One per decade'}</span>}
      </div>

      <div className="gx-stage">
        <LinksScene
          ref={scene}
          look={{ club: hole.club, college }}
          shots={shots}
          landed={landed}
          holed={landed > 0 && Math.abs(shownSum - hole.target) <= hole.cup}
          holeNo={cur + 1}
          done={!!score}
          label={`Hole ${cur + 1}: ${fmtN(Math.max(0, toPin))} ${stat.unit} to the pin`}
        />
        {/* the yardage plate, on its own panel under the crowd */}
        <div className="gx-yardage" aria-live="polite">
          <span className="gx-k">{landed && Math.abs(toPin) <= hole.cup ? 'In the cup' : toPin >= 0 ? 'To the pin' : 'Past the pin'}</span>
          <b className="num">{landed && Math.abs(toPin) <= hole.cup ? fmtN(shownSum) : fmtN(Math.abs(toPin))}</b>
          <span className="gx-balls" aria-label={`${picksLeft} picks left`}>
            {Array.from({ length: MAX_PICKS }, (_, i) => (
              <i key={i} className={cn(i < row.picks.length && 'is-used')} />
            ))}
          </span>
        </div>
        {score && showResult && (
          <div className="gx-result" role="status">
            <div ref={resultRef} tabIndex={-1} className={cn('gx-result-plate', `is-${score.finish}`, diff < 0 && 'is-under', diff > 0 && 'is-over')}>
              <span className="gx-k">
                {score.finish === 'holed' ? 'In the cup' : score.finish === 'bust' ? `${fmtN(sum - hole.target)} past the pin` : `${Math.round(score.yards)} yds out · ${score.putts} putt${score.putts > 1 ? 's' : ''}`}
              </span>
              <strong>{verdict}</strong>
              <span className="gx-result-n">
                {score.strokes} <i>on a par {hole.par}</i>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* the shots so far */}
      <ol className="gx-shots" aria-label="Your picks">
        {shots.map((s, i) => (
          <li key={`${s.player.name}-${i}`} className={cn(i >= landed && 'is-air')} style={{ '--i': i } as CSSProperties}>
            <button
              type="button"
              className="gx-shot-fig"
              aria-label={`${displayName(s.player.name)}, quick look`}
              data-player-key={`${s.player.position}:${s.player.name}`}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                openPlayerPeek(`${s.player.position}:${s.player.name}`, r.left + r.width / 2, r.top + r.height / 2);
              }}
            >
              <GameSprite player={s.player} kind="bust" size="s" hoverName={false} />
            </button>
            <ClubStrip club={bannerTeamOf(s.player)} size="sm" className="gx-shot-name">
              {displayName(s.player.name)}
            </ClubStrip>
            <span className="gx-shot-n num">{i < landed ? `+${fmtN(s.n)}` : '···'}</span>
          </li>
        ))}
        {!score &&
          Array.from({ length: Math.max(0, Math.min(2, picksLeft)) }, (_, i) => (
            <li key={`e${i}`} className="is-empty" aria-hidden="true">
              <span className="gx-shot-fig" />
              <span className="gx-shot-slot">Shot {row.picks.length + i + 1}</span>
            </li>
          ))}
      </ol>

      {note && (
        <p className="gx-note" role="status">
          {note}
        </p>
      )}
      {!score ? (
        <div className="gx-tee-box">
          <div className="gx-search">
            <input
              ref={inputRef}
              type="search"
              inputMode="search"
              autoComplete="off"
              enterKeyHint="go"
              placeholder={`Pick a ${stat.label.toLowerCase().replace(/s$/, '')} man…`}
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
                  <li key={`${p.position}:${p.name}`} role="option" aria-selected={false}>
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
          <ArcadeButton tone="ghost" className="gx-putt" disabled={!row.picks.length || flying} onClick={() => finishHole(row.picks)}>
            Putt out
          </ArcadeButton>
        </div>
      ) : (
        <div className="gx-after">
          <div className="gx-book">
            <span className="gx-k">{score.finish === 'holed' && row.picks.length <= hole.best ? 'You found the book' : `The book · ${hole.best} picks`}</span>
            <ul>
              {hole.book.map((k) => {
                const g = course.byKey.get(k);
                if (!g) return null;
                return (
                  <li key={k}>
                    <button
                      type="button"
                      className="gx-book-fig"
                      aria-label={`${displayName(g.name)}, quick look`}
                      data-player-key={k}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        openPlayerPeek(k, r.left + r.width / 2, r.top + r.height / 2);
                      }}
                    >
                      <GameSprite player={g.p} kind="bust" size="s" hoverName={false} />
                    </button>
                    <span className="gx-book-name">{displayName(g.name)}</span>
                    <b className="num">{fmtN(valueOn(course, hole, g))}</b>
                  </li>
                );
              })}
            </ul>
          </div>
          {roundOver ? (
            <div className="gx-final">
              <span className="gx-k">Round {roundNo(date)} · {dateLabel(date)}</span>
              <strong className={cn(roundToPar < 0 && 'is-under', roundToPar > 0 && 'is-over')}>{toParLabel(roundToPar)}</strong>
              <div className="gx-final-actions">
                <ArcadeButton tone="go" onClick={share}>
                  Share card
                </ArcadeButton>
                <ArcadeButton
                  tone="ghost"
                  onClick={() => {
                    setMode('endless');
                    setEndlessSeed(String(Date.now()));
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

/** The Arcade cabinet art: the hole flyover in miniature (a field in perspective, the pin, a shot's tracer) */
export const GolfArt = () => (
  <div className="ma-golf" aria-hidden="true">
    <span className="ma-golf-field" />
    <svg className="ma-golf-arc" viewBox="0 0 150 110" width="150" height="110">
      <path d="M75 100 Q 48 30 86 26" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 5" />
    </svg>
    <span className="ma-golf-pole" />
    <span className="ma-golf-flag" />
    <span className="ma-golf-ball" />
    <span className="ma-golf-card">
      <b>Par 4</b>
      <i>20,350</i>
    </span>
  </div>
);

export default GridironLinks;
