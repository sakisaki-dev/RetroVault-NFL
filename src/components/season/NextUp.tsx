import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import { clubPlate } from '@/components/arcade';
import { spotLabel } from '@/components/game/live/liveField';
import { liveFixtureOn } from '@/components/game/live/useLiveForGame';
import { findNFLTeam } from '@/utils/nflTeams';
import { openGame, regularGameId, useGameIds } from '@/utils/nflGames';
import { useLiveGames, type LiveGame } from '@/utils/liveGames';
import { etInstant, matchLive } from '@/utils/liveMatch';
import { reducedMotion } from '@/utils/motion';
import type { PickGame, PlayoffOdds } from '@/utils/playoffOdds';
import { goSeasonSection } from '@/utils/seasonLink';
import { netsLabel, useNetworkBoard, type NetworkBoard } from '@/utils/gameNetworks';
import './nextUp.css';
import { fmtPT, fmtTimePT } from '@/utils/tz';

/**
 * Season page, "Next up": a thin strip of ticket cards under the jumbotron for the coming week's games, and a small LED
 * lamp in the season header counting down to the next kickoff (red and "LIVE" once a game is on). Both read the same
 * data as "This week" (public/data/nfl/playoff_odds.json: kickoffs in Eastern time, records, win chances from the posted
 * lines). ESPN's scoreboard (the shared liveGames poller) is asked only while a kickoff is near or under way, to show
 * a live score; without it a game is "live" for its first 3.5 hours by the clock.
 */
const WINDOW = 3.5 * 3600_000;
const SOON = 15 * 60_000;
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const pc = (p: number) => `${Math.round(p * 100)}%`;

export const tagOf = (g: PickGame): string | null => {
  const [, mo, da] = g.date.split('-').map(Number);
  const hour = Number(g.time.split(':')[0]);
  if (mo === 12 && da === 25) return 'Christmas';
  if (g.day === 'Thu' && mo === 11 && da >= 22 && da <= 28) return 'Thanksgiving';
  if (g.day === 'Fri' && mo === 11 && da >= 23 && da <= 29) return 'Black Friday';
  if (g.day === 'Thu' && hour >= 19) return 'TNF';
  if (g.day === 'Sun' && hour >= 19) return 'SNF';
  if (g.day === 'Mon' && hour >= 19) return 'MNF';
  return null;
};

export interface NextGame {
  g: PickGame;
  kick: number;
  tag: string | null;
  phase: 'pre' | 'live' | 'final';
  live?: LiveGame;
  /** the final score from the data, for a game already played (picks.played) */
  fin?: { a: number; h: number };
}

export const useNow = (ms: number): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let t: number | undefined;
    const on = () => { setNow(Date.now()); t = window.setInterval(() => setNow(Date.now()), ms); };
    const off = () => { if (t !== undefined) window.clearInterval(t); t = undefined; };
    const vis = () => (document.hidden ? off() : (off(), on()));
    if (!document.hidden) on();
    document.addEventListener('visibilitychange', vis);
    return () => { off(); document.removeEventListener('visibilitychange', vis); };
  }, [ms]);
  return now;
};

/** The coming week's games with their phase now; finished games stay as finals (owner: "put them back with the updated score"). */
export const useNextGames = (odds: PlayoffOdds | null, on: boolean, tickMs: number) => {
  const now = useNow(tickMs);
  const base = useMemo(() => {
    if (!on || !odds) return [];
    const up = odds.picks.games.map((g) => ({ g, kick: etInstant(g.date, g.time), tag: tagOf(g), fin: undefined as NextGame['fin'] }));
    // the week's games already played come back as finals, in kickoff order with the rest
    const done = (odds.picks.played ?? []).map((d) => {
      const g: PickGame = { ...d, line: null, pHome: 0.5, basis: 'rating', ratings: [0, 0], gotw: !!d.gotw };
      return { g, kick: etInstant(d.date, d.time), tag: tagOf(g), fin: { a: d.as, h: d.hs } };
    });
    return [...done, ...up];
  }, [on, odds]);
  return usePhased(base, now);
};

type PhaseBase = Omit<NextGame, 'phase' | 'live'>;
/** Each game's phase now (live from ESPN, final with its score, or still to come), in kickoff order. `near` says when ESPN is asked. */
export const usePhased = (base: PhaseBase[], now: number, near: boolean = base.some((b) => b.kick - now < SOON)) => {
  // ESPN is asked while a kickoff is near, a game is on, or a game is over (for its final score)
  const snap = useLiveGames(near);
  // dev only (?liveFixture=1): the game nearest its kickoff is shown live from a recorded state
  const fixture = liveFixtureOn();
  useEffect(() => {
    if (!fixture || !base.length) return;
    // the game whose kickoff is nearest now
    const at = [...base].sort((a, b) => Math.abs(a.kick - Date.now()) - Math.abs(b.kick - Date.now()))[0];
    void import('@/components/game/live/liveViewFixture').then((m) => m.installLiveViewFixture(at.g.away, at.g.home, at.kick));
  }, [fixture, base]);
  const games = useMemo(() => {
    const out: NextGame[] = [];
    base.forEach((b) => {
      const lg = matchLive(snap.games, b.g.away, b.g.home, b.kick);
      if (lg?.state === 'in') out.push({ ...b, phase: 'live', live: lg });
      else if (lg?.state === 'post' || b.fin) out.push({ ...b, phase: 'final', live: lg });
      else if (b.kick > now) out.push({ ...b, phase: 'pre' });
      else if (now - b.kick < WINDOW) out.push({ ...b, phase: 'live' });
      else out.push({ ...b, phase: 'final', live: lg ?? undefined });
    });
    return out.sort((a, b) => a.kick - b.kick);
  }, [base, snap.games, now]);
  return { games, now };
};

const goThisWeek = () => goSeasonSection('this-week', !reducedMotion());
const localKick = (kick: number) => {
  return `${fmtPT(kick, { weekday: 'short' })} ${fmtTimePT(kick)}`;
};
/** a final's foot: "Bills win 27–20", "Tie 20–20", or plain "Final" when ESPN has no score for it */
export const finalLine = (n: NextGame): string => {
  const sc = n.live ? { a: n.live.away.score, h: n.live.home.score } : n.fin;
  if (!sc) return 'Game over';
  const { a, h } = sc;
  if (a === h) return `Tie ${a}–${h}`;
  return `${nickOf(a > h ? n.g.away : n.g.home)} win ${Math.max(a, h)}–${Math.min(a, h)}`;
};
/** A game's score now (live from ESPN, or the final from the data), if it has started */
export const scoreOf = (n: NextGame): { a: number; h: number } | undefined =>
  n.live && n.phase !== 'pre' ? { a: n.live.away.score, h: n.live.home.score } : n.phase === 'final' ? n.fin : undefined;
export const phaseText = (l?: LiveGame) => (l ? (l.period > 4 ? 'OT' : l.desc && /half|final/i.test(l.desc) ? l.desc : `Q${l.period || 1} ${l.clock}`.trim()) : '');

const Ticket = ({ n, ids, season, board }: { n: NextGame; ids: ReturnType<typeof useGameIds>; season: number; board: NetworkBoard | null }) => {
  const { g } = n;
  const net = n.phase === 'final' ? '' : netsLabel(board, [g]);
  const favHome = g.pHome >= 0.5;
  const fav = favHome ? g.home : g.away;
  const p = favHome ? g.pHome : 1 - g.pHome;
  const toss = Math.abs(g.pHome - 0.5) < 0.03;
  const plate = clubPlate(nickOf(fav));
  const awayFill = clubPlate(nickOf(g.away)).fill;
  const homeFill = clubPlate(nickOf(g.home)).fill;
  const row = (abbr: string, rec: string, score?: number) => (
    <span className={cn('nu-tm', n.phase === 'final' ? showScore && (abbr === winner ? 'is-win' : winner && 'is-lose') : abbr === fav && !toss && 'is-fav')}>
      <TeamLogo team={nickOf(abbr)} decorative className="h-[22px] w-[22px]" />
      <b>{abbr}</b>
      {n.phase === 'live' && n.live?.sit?.poss && nickOf(n.live.sit.poss) === nickOf(abbr) && <i className="nu-poss" title="Has the ball" aria-label="has the ball" />}
      <em>{score != null ? <i className="nu-sc">{score}</i> : rec}</em>
    </span>
  );
  const l = n.live;
  const sc = l && n.phase !== 'pre' ? { a: l.away.score, h: l.home.score } : n.phase === 'final' ? n.fin : undefined;
  const showScore = !!sc;
  const winner = sc && n.phase === 'final' ? (sc.a > sc.h ? g.away : sc.h > sc.a ? g.home : null) : null;
  const gid = regularGameId(ids, season, g.week, g.away, g.home) ?? g.id;
  const open = () => openGame(gid);
  return (
    <li className="nu-li">
      <button
        type="button"
        data-preload={`game:${gid}`}
        className={cn('nu-ticket', n.phase === 'live' && 'is-live', n.phase === 'final' && 'is-final')}
        style={{ '--nu-fav': plate.fill, '--nu-a': awayFill, '--nu-h': homeFill } as CSSProperties}
        aria-label={`${nickOf(g.away)} at ${nickOf(g.home)}, ${n.phase === 'live' ? 'live' : n.phase === 'final' ? 'final' : localKick(n.kick)}${net ? `, on ${net}` : ''}. Open the game`}
        onClick={open}
      >
        {/* the matchup in club colours: each club's half of the ticket toned in its colour, its logo as a faint watermark */}
        <span className="nu-wm nu-wm--a" aria-hidden><TeamLogo team={nickOf(g.away)} decorative className="h-full w-full" /></span>
        <span className="nu-wm nu-wm--h" aria-hidden><TeamLogo team={nickOf(g.home)} decorative className="h-full w-full" /></span>
        <span className="nu-top">
          <span className="nu-when">{n.phase === 'live' ? <b className="nu-livetag"><i aria-hidden />LIVE</b> : n.phase === 'final' ? 'Final' : localKick(n.kick)}{net && <em className="nu-net">{net}</em>}</span>
          {n.phase === 'live' ? <span>{phaseText(l)}</span> : n.tag && <span className={cn('nu-tag', n.tag.length <= 3 && 'is-prime')}>{n.tag}</span>}
        </span>
        {row(g.away, g.awayRec, sc?.a)}
        {row(g.home, g.homeRec, sc?.h)}
        {n.phase === 'live' && l ? (
          <>
            {/* owner: keep the ticket, add a live tag and more: the bar is the share of the game played, the foot the down and distance */}
            <span className="nu-wp nu-wp--clock" aria-hidden><i style={{ width: pc(playedShare(l)) }} /></span>
            <span className="nu-bot">
              <span>{l.sit?.dd ? [l.sit.dd, spotLabel(l)].filter(Boolean).join(' · ') : /half/i.test(l.desc) ? 'Halftime' : l.desc}</span>
              <b>{l.sit?.redZone ? 'Red zone' : ''}</b>
            </span>
          </>
        ) : n.phase === 'final' ? (
          <>
            <span className="nu-wp nu-wp--none" aria-hidden />
            <span className="nu-bot">
              <span>{finalLine(n)}</span>
              <b>{l && l.period > 4 ? 'OT' : ''}</b>
            </span>
          </>
        ) : (
          <>
            <span className="nu-wp" aria-hidden><i style={{ width: pc(p) }} /></span>
            <span className="nu-bot">
              <span>{toss ? 'Toss-up' : `${nickOf(fav)} favoured`}</span>
              <b>{toss ? '' : pc(p)}</b>
            </span>
          </>
        )}
      </button>
    </li>
  );
};

/** Share of regulation played (0–1) from the quarter and the clock; a break counts its quarter as done; OT reads full */
const playedShare = (l: LiveGame): number => {
  const q = Math.max(1, l.period || 1);
  if (q > 4) return 1;
  const [m, sec] = (l.clock || '15:00').split(':').map(Number);
  const left = Number.isFinite(m) ? m * 60 + (sec || 0) : 900;
  const brk = /half|end of|end qtr|end quarter/i.test(l.desc);
  return Math.min(1, ((q - 1) * 900 + (brk ? 900 : 900 - left)) / 3600);
};

export const NextUpStrip = ({ odds, show }: { odds: PlayoffOdds | null; show: boolean }) => {
  const { games } = useNextGames(odds, show, 30_000);
  const ids = useGameIds(true);
  const board = useNetworkBoard(games.map((n) => n.g.date), show && !!odds);
  const box = useRef<HTMLUListElement | null>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  const jumped = useRef(false);
  const touched = useRef(false);
  const byHand = useCallback(() => { touched.current = true; }, []);
  const measure = useCallback(() => {
    const el = box.current;
    if (el) setEdge({ l: el.scrollLeft > 2, r: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  const count = games.length;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    // a vertical wheel scrolls the row sideways (a trackpad's own sideways swipe is left alone)
    const wheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const atEnd = e.deltaY > 0 ? el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 : el.scrollLeft <= 0;
      if (atEnd) return; // let the page scroll on past either end
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { ro?.disconnect(); el.removeEventListener('wheel', wheel); };
  }, [measure, count]);
  // games stay in kickoff order all week; the row sits at the first game still to come or on, and moves on by itself as
  // each one finishes (owner: "keep the games in order don't remove them just progress through the week"), until the
  // row is scrolled by hand
  const at = games.findIndex((n) => n.phase !== 'final');
  useEffect(() => {
    const el = box.current;
    if (!el || touched.current || !games.length) return;
    const li = at > 0 ? (el.children[at] as HTMLElement | undefined) : undefined;
    const left = li ? li.offsetLeft - (el.children[0] as HTMLElement).offsetLeft : 0;
    const first = !jumped.current;
    jumped.current = true;
    if (Math.abs(el.scrollLeft - left) < 2) return;
    if (first || reducedMotion()) el.scrollLeft = left;
    else el.scrollTo({ left, behavior: 'smooth' });
    measure();
  }, [at, games.length, measure]);
  if (!show || !odds || !count) return null;
  const page = (d: number) => box.current?.scrollBy({ left: d * box.current.clientWidth * 0.7, behavior: reducedMotion() ? 'auto' : 'smooth' });
  return (
    <section className="nu" aria-label="Next up">
      <div className="nu-head">
        <span className="nu-k">Next up · Week {odds.picks.week}</span>
        <span className="nu-m">{count} game{count === 1 ? '' : 's'}</span>
        <span className="nu-arrows">
          <button type="button" aria-label="Scroll back" tabIndex={-1} disabled={!edge.l} onClick={() => { byHand(); page(-1); }}><ChevronLeft className="h-4 w-4" aria-hidden /></button>
          <button type="button" aria-label="Scroll forward" tabIndex={-1} disabled={!edge.r} onClick={() => { byHand(); page(1); }}><ChevronRight className="h-4 w-4" aria-hidden /></button>
        </span>
        <button type="button" className="nu-all" onClick={goThisWeek}>All scores →</button>
      </div>
      <ul ref={box} className="nu-row" onScroll={measure} onPointerDown={byHand} onWheel={byHand} onTouchStart={byHand} data-l={edge.l ? '' : undefined} data-r={edge.r ? '' : undefined}>
        {games.map((n) => <Ticket key={n.g.id} n={n} ids={ids} season={odds.season} board={board} />)}
      </ul>
    </section>
  );
};

const fmtLeft = (s: number) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const z = (n: number) => String(n).padStart(2, '0');
  return d ? `${d}D ${z(h)}H ${z(m)}M` : `${z(h)}:${z(m)}:${z(ss)}`;
};

export const NextUpLamp = ({ odds, show }: { odds: PlayoffOdds | null; show: boolean }) => {
  const { games, now } = useNextGames(odds, show, 1000);
  if (!show || !games.length) return null;
  const live = games.filter((n) => n.phase === 'live');
  const next = games.find((n) => n.phase === 'pre');
  if (!live.length && !next) return null;
  const isLive = live.length > 0;
  const left = next ? Math.max(0, Math.round((next.kick - now) / 1000)) : 0;
  const what = isLive ? `LIVE · ${live.length} game${live.length === 1 ? '' : 's'}` : `${next!.g.away} @ ${next!.g.home}`;
  const body = (
    <>
      <span className="nu-dot" aria-hidden />
      <span className="nu-what">{what}</span>
      {!isLive && <span className="nu-led">{fmtLeft(left)}</span>}
    </>
  );
  const cls = cn('nu-lamp', isLive && 'is-live', reducedMotion() && 'is-still');
  const label = isLive ? `${live.length} games live. Go to this week's games` : `Next game ${next!.g.away} at ${next!.g.home} in ${fmtLeft(left)}. Go to this week's games`;
  return (
    <button type="button" className={cls} aria-label={label} onClick={goThisWeek}>
      {body}
    </button>
  );
};
