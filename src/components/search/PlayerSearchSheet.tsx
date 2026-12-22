import { useCollegeSearch } from '@/utils/collegeSearch';
import { CollegeMark } from '@/components/player/DraftTiles';
import { markInfo } from '@/utils/collegeData';
import { displayName, firstAndLast } from '@/utils/displayName';
import { ovrLabelOf } from '@/utils/useOfficialOvr';
import { Fragment, memo, startTransition, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent as RTouchEvent } from 'react';
import { CalendarClock, Clock, Flame, CornerDownLeft, CornerDownRight, Radio, Search, Shield, Star, X, GraduationCap } from 'lucide-react';
import type { Player, Position } from '@/types/player';
import { cn } from '@/lib/utils';
import { isHallOfFamer } from '@/config/stats';
import { useSkillRatings } from '@/utils/useSkillRatings';
import { useJerseyNumbers } from '@/utils/jerseys';
import { bannerTeamOf, usePlayerExtras } from '@/utils/playerExtras';
import { findNFLTeam, NFL_TEAMS, type NFLTeam } from '@/utils/nflTeams';
import { searchTeams } from '@/utils/teamSearch';
import { clubsOfQuery, clubsScore, gamesScore, type Meeting } from '@/utils/gameFinder';
import { MeetingButton, useGameQuery, useMeetings, warmMeetings } from './GameMeetings';
import { warmColleges } from '@/utils/collegeSearch';
import { buildSearchIndex, keyOfPlayer, pushRecent, readRecent, searchPlayers, searchPlayersScored } from '@/utils/playerSearch';
import { useSwipeToDismiss } from '@/hooks/useSwipeToDismiss';
import { pushOverlay, uaBack } from '@/utils/overlayHistory';
import { warmPlayerCard } from '@/components/player/warmPlayerCard';
import { PEEK_ACTION_EVENT, peekProps } from '@/components/peek/peekProps';
import GameSprite from '@/components/GameSprite';
import InLeague, { isInLeague } from '@/components/InLeague';
import { RookieBadge } from '@/components/rookie/Rookie';
import TeamLogo from '@/components/brand/TeamLogo';
import { alsoTry, makeIntentCtx, parseIntents, type Intent } from '@/utils/searchIntent';
import { AlsoTry, INTENT_ICON, intentVars, isSplit } from './SearchIntentBits';
import './searchSheet.css';
import { posLabel } from '@/utils/playerExtras';
import { reducedMotion } from '@/utils/motion';

/** Open sheets holding the page's scroll lock */
let sheetLocks = 0;

/*
 * The window's grow and shrink run as Web Animations whose keyframes carry the pill's rectangle as plain numbers.
 * They were CSS @keyframes built from var(--m-*): iOS ran those on the main thread, where the keyboard dropping and
 * React's close render froze the shrink partway ("the search bar stutters stopping halfway", owner, 2026-12-12, on the
 * Home Screen app). A transform/opacity animation with literal keyframes runs on the GPU and keeps going through both.
 */
// UX audit 3.3: the old curve (0.3,0.1,0.1,1) crawled through its first ~100 ms, so the morph looked late; this is
// the strong ease-out of --ease-drawer (literal: WAAPI keyframes take plain values)
const MORPH_EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const pillTransform = (root: HTMLElement) => {
  const v = (k: string, d: string) => root.style.getPropertyValue(k).trim() || d;
  return `translate3d(${v('--m-x', '0px')}, ${v('--m-y', '100vh')}, 0) scale(${v('--m-sx', '1')}, ${v('--m-sy', '0.06')})`;
};
/** The close is quicker than the open and leaves on a steeper curve: no long soft tail (owner: "make the closing ... the
 *  search faster quicker and smoother"). Keep in step with searchSheet.css (pill hand-off, backdrop). */
const CLOSE_MS = 200;
const CLOSE_EASE = 'cubic-bezier(0.3, 0, 0.2, 1)';
const outAnims = new WeakMap<HTMLElement, Animation>();
/** Typing pause after which the results move (a dimmed list until then) */
const SETTLE_MS = 240;
/** Start the close on the GPU (once): shrink into the pill, or, with the keyboard up, fade where it is. */
const playOut = (root: HTMLElement | null): Animation | null => {
  const m = root?.querySelector<HTMLElement>('.ss-morph');
  if (!root || !m || typeof m.animate !== 'function' || reducedMotion() || uaBack()) return null;
  const had = outAnims.get(m);
  if (had) return had;
  const kb = root.dataset.kb !== undefined;
  // pill rectangle is in layout-viewport coordinates: drop the keyboard-up offset first (not the height: changing it
  // re-laid out every result row mid-shrink)
  root.style.transform = '';
  // Taps reach the page as soon as the window starts to go, not only once React has unmounted it
  root.style.pointerEvents = 'none';
  document.documentElement.dataset.searchClosing = kb ? 'kb' : '';
  const a = kb
    ? m.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.97)' }], { duration: CLOSE_MS, easing: CLOSE_EASE, fill: 'forwards' })
    : m.animate([{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: pillTransform(root), opacity: 0 }], { duration: CLOSE_MS, easing: CLOSE_EASE, fill: 'forwards' });
  outAnims.set(m, a);
  return a;
};

/*
 * The phone player search: a full-screen sheet, like a native app's search.
 *
 *   Opening   the caller opens it inside the tap (flushSync), and the input is focused in this commit's layout
 *             effect, so iOS raises the keyboard with it. The sheet sizes itself to the visual viewport, so results
 *             end above the keyboard, and respects the safe areas.
 *   Typing    the index is built once per player pool (utils/playerSearch.ts, cached by the pool), results follow a
 *             deferred copy of the query, and only the top 20 render (rows memoised by player). Enter or the
 *             keyboard's Go picks the first result (marked GO).
 *   Empty     recent players (shared localStorage list), then the caller's suggestions.
 *   Closing   Cancel, Escape, or a swipe down on the header (or on the list from its top); scrolling the list drops
 *             the keyboard. A quick-look action closes it too.
 *
 * Rows are the site's search rows (owner, 2026-12-05: "keep the old row design with the sprite"): his sprite on a floor,
 * position and number, LAST NAME in condensed italics, the club line, OVR; the row wears his club colours. The sheet
 * around them is lean ("it buffers and is choppy"): a plain header, a few suggestion rows, off-screen rows not drawn. Desktop never shows this (the dropdowns stay).
 */

const POSITIONS: Position[] = ['QB', 'RB', 'WR', 'TE', 'OL', 'LB', 'DB', 'DL', 'K'];
const LIMIT = 20;
/** Rows per suggestion group while the field is empty (the sheet opens fast: a few rows, not a roster) */
const SUGGEST = 6;

export interface SheetGroup {
  id: string;
  label: string;
  players: Player[];
}

export interface PlayerSearchSheetProps {
  open: boolean;
  onClose: () => void;
  /** Everyone who can be picked */
  players: Player[];
  ovrMap?: Map<string, number>;
  onPick: (p: Player) => void;
  /** Kept for callers; the lean sheet shows no title */
  title?: string;
  word?: string;
  placeholder?: string;
  /** OVR and skill grade on the rows (off in guessing games) */
  showOvr?: boolean;
  /** The Active tag (off in guessing games: never a clue) */
  showActive?: boolean;
  /** Press and hold a row for the quick look */
  peek?: boolean;
  /** Shown under the recent players while the field is empty */
  suggestions?: SheetGroup[];
  selectedKey?: string;
  /** A footer note (the header search's pool size) */
  footer?: ReactNode;
  /** Clubs matching the query lead the results (the header search); picking one calls this */
  onPickTeam?: (team: NFLTeam) => void;
  /** NFL: a college picked from the Colleges group (opens its school page) */
  onPickCollege?: (slug: string) => void;
  /** NFL: two clubs typed list their latest meetings; picking one calls this */
  onPickGame?: (m: Meeting) => void;
  /** Search that answers: a typed question ("mahomes vs allen") gets a "Jump to" row; picking it calls `run` */
  intents?: { season?: string; run: (i: Intent) => void };
  /** A line of extra figures on the right of each row (the Fantasy slot picker's projection and salary) */
  extra?: (p: Player) => ReactNode;
  /** Hide the position chips (the pool is already one slot's players) */
  hidePositions?: boolean;
  /** From 768px: a centred panel instead of full screen */
  dock?: boolean;
  /** Controls under the field (the Fantasy bench's Players / Defences switch) */
  subheader?: ReactNode;
  /** Defence mode (Fantasy D/ST): the results are the 32 clubs, searched by name, city or abbreviation */
  defence?: { onPick: (t: NFLTeam) => void; extra?: (t: NFLTeam) => ReactNode };
  /** Changing it clears the query (a mode switch) */
  mode?: string;
  /**
   * Warm-up: rendered once while closed and invisible (the host does it after the page has been quiet), with none of the
   * open's side effects (no lock, animation, focus or Back entry), so the first real tap finds the code compiled, the
   * fonts laid out and the suggestions' rows built. Never together with `open`.
   */
  warm?: boolean;
}

const teamVars = (team?: string): CSSProperties => {
  const t = findNFLTeam(team);
  return {
    '--ss-1': t ? `hsl(${t.primaryColor})` : 'hsl(var(--gold))',
    '--ss-2': t ? `hsl(${t.secondaryColor})` : 'hsl(var(--muted-foreground))',
  } as CSSProperties;
};

const splitName = (rawName: string) => firstAndLast(rawName);

/**
 * The row's sprite, mounted a moment after its row (~60 ms): the tap that opens the sheet renders text and colours only,
 * so the slide starts at once, and a row replaced while typing never paints a kit at all. The figures arrive while the
 * sheet is still sliding (the slide runs on the compositor), fading in (GameSprite).
 */
const RowSprite = ({ p }: { p: Player }) => {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (on) return;
    const t = window.setTimeout(() => setOn(true), 60);
    return () => window.clearTimeout(t);
  }, [on]);
  return on ? <GameSprite player={p} kind="figure" size="s" legend={p.isRealLegend} /> : null;
};

interface RowProps {
  player: Player;
  number: number;
  ovr?: number;
  grade?: { grade: string; color: string };
  showActive: boolean;
  peek: boolean;
  first: boolean;
  selected: boolean;
  onPick: (p: Player) => void;
  extra?: ReactNode;
}

export const Row = memo(({ player: p, number, ovr, grade, showActive, peek, first, selected, onPick, extra }: RowProps) => {
  const { first: firstName, last } = splitName(p.name);
  const club = bannerTeamOf(p);
  const team = findNFLTeam(club);
  return (
    <li data-k={keyOfPlayer(p)}>
      <button
        type="button"
        className="ss-row"
        style={teamVars(club)}
        data-first={first ? '' : undefined}
        aria-current={selected ? 'true' : undefined}
        onPointerDown={() => warmPlayerCard(p)}
        onClick={() => onPick(p)}
        aria-label={`${displayName(p.name)}, ${p.position}${team ? `, ${team.fullName}` : ''}${ovr != null ? `, ${ovrLabelOf(p)} ${ovr}` : ''}`}
        {...(peek ? peekProps(p) : {})}
      >
        <span className="ss-logo" aria-hidden="true">
          {club && <TeamLogo team={club} size={72} decorative />}
        </span>
        <span className="ss-fig" aria-hidden="true">
          <span className="ss-floor" />
          <RowSprite p={p} />
        </span>
        <span className="ss-id">
          <span className="ss-line1">
            <span className="ss-pos">{posLabel(p.position, p.name)}</span>
            <span className="ss-num">#{number}</span>
            {firstName && <span className="ss-first">{firstName}</span>}
            {!p.isRealLegend && isHallOfFamer(p) && <Star className="ss-star" aria-label="Hall of Famer" />}
            {p.isRealLegend && <span className="ss-nfl">NFL</span>}
            {!p.isRealLegend && isHallOfFamer(p) && !isInLeague(p) && <span className="ss-nfl">Legend</span>}
          </span>
          <span className="ss-last">{last}</span>
          <span className="ss-club">
            {team ? team.name : p.isRealLegend ? 'Real NFL' : 'Free agent'}
            {p.nickname ? <i> · "{p.nickname}"</i> : null}
            {showActive && <InLeague player={p} />}
            <RookieBadge player={p} />
          </span>
        </span>
        <span className="ss-right">
          {first && (
            <span className="ss-go" aria-hidden="true">
              <CornerDownLeft className="h-2.5 w-2.5" />
              Go
            </span>
          )}
          {extra}
          {grade && (
            <span className="ss-grade" style={{ background: grade.color }}>
              {grade.grade}
            </span>
          )}
          {ovr != null && (
            <span className="ss-ovr">
              <b>{ovr}</b>
              <i>{ovrLabelOf(p)}</i>
            </span>
          )}
        </span>
      </button>
    </li>
  );
});
Row.displayName = 'SearchSheetRow';

interface ListProps {
  query: string;
  pos: Position | 'ALL';
  players: Player[];
  ovrMap?: Map<string, number>;
  showOvr: boolean;
  showActive: boolean;
  peek: boolean;
  suggestions?: SheetGroup[];
  selectedKey?: string;
  onPick: (p: Player) => void;
  onPickTeam?: (team: NFLTeam) => void;
  /** NFL: a college picked from the Colleges group (opens its school page) */
  onPickCollege?: (slug: string) => void;
  onPickGame?: (m: Meeting) => void;
  intents?: PlayerSearchSheetProps['intents'];
  /** An "Also try" chip fills the field with its phrase */
  fill: (q: string) => void;
  extra?: (p: Player) => ReactNode;
  defence?: PlayerSearchSheetProps['defence'];
  /** Reports the Enter target (the first row) */
  firstRef: { current: Player | null };
  /** While the sheet slides in: at most this many player rows (the rest arrive when it is in place) */
  cap?: number;
}

/**
 * Rows find their places (owner: results should "fall in one at a time", not reorder "snappily"): after each render,
 * a row that was already there and moved glides from its old spot to the new one, and rows that are new drop in one
 * after another (the first ones after the window has grown, on open). Transform and opacity animations only (WAAPI),
 * keyed by data-k; offsetTop ignores transforms, so an animation in flight never skews the next measure.
 * The desktop search (QuickPlayerSearch) uses it too, on cmdk items keyed by data-value, with a shorter open delay.
 */
export const usePlaces = (
  box: { current: HTMLElement | null },
  { sel = 'li[data-k]', keyOf = (li: HTMLElement) => li.dataset.k ?? '', openDelay = 100 }: { sel?: string; keyOf?: (el: HTMLElement) => string; openDelay?: number } = {},
) => {
  const prev = useRef<Map<string, number> | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    // Gone (a closed dialog): the next open cascades in again
    if (!el) {
      prev.current = null;
      return;
    }
    const now = new Map<string, number>();
    const calm = reducedMotion();
    const opening = prev.current == null;
    let fresh = 0;
    el.querySelectorAll<HTMLElement>(sel).forEach((li) => {
      const k = keyOf(li);
      if (!k) return;
      const top = li.offsetTop;
      now.set(k, top);
      if (calm || typeof li.animate !== 'function') return;
      const was = prev.current?.get(k);
      if (was == null) {
        const i = fresh++;
        // On open the rows still drop in one after another; after that a newcomer just fades in while the rows that
        // stay glide (owner picked "Pause, then glide", 2026-12-14: results "flying in all the time" was distracting)
        if (opening) {
          // UX audit 3.3: 30 ms apart, the first six only (was 55 ms apart, 14 rows: the last landed at +1.4 s)
          if (i < 6)
            li.animate([{ opacity: 0, transform: 'translate3d(0, -12px, 0)' }, { opacity: 1, transform: 'none' }], {
              duration: 220,
              delay: openDelay + i * 30,
              easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
              fill: 'backwards',
            });
        } else li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 90, easing: 'ease-out', fill: 'backwards' });
      } else if (was !== top) {
        li.getAnimations().forEach((a) => a.cancel());
        li.animate([{ transform: `translate3d(0, ${was - top}px, 0)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.3, 0.1, 0.1, 1)' });
      }
    });
    prev.current = now;
  });
};

/** Results for the deferred query: re-renders only when the deferred query, filter or pool change */
const Results = memo(({ query, pos, players, ovrMap, showOvr, showActive, peek, suggestions, selectedKey, onPick, onPickTeam, onPickCollege, onPickGame, intents, fill, extra, defence, firstRef, cap }: ListProps) => {
  const extras = usePlayerExtras();
  const skills = useSkillRatings(true, true);
  const { numberFor } = useJerseyNumbers();
  const index = useMemo(() => buildSearchIndex(players, { ovr: ovrMap, formerNames: extras.formerNames }), [players, ovrMap, extras]);
  const keep = useMemo(() => (pos === 'ALL' ? undefined : (p: Player) => p.position === pos), [pos]);
  const [groups, topScore] = useMemo((): [SheetGroup[], number] => {
    if (query.trim()) {
      const hits = searchPlayersScored(index, query, LIMIT, keep);
      return [[{ id: 'results', label: 'Results', players: hits.map((x) => x.e.p) }].filter((g) => g.players.length), hits[0]?.s ?? 0];
    }
    const recent = readRecent()
      .map((k) => index.byKey.get(k)?.p)
      .filter((p): p is Player => !!p && (!keep || keep(p)))
      .slice(0, 5);
    const seen = new Set(recent.map(keyOfPlayer));
    const more = (suggestions ?? []).map((g) => {
      const ps = g.players.filter((p) => !seen.has(keyOfPlayer(p)) && (!keep || keep(p))).slice(0, SUGGEST);
      ps.forEach((p) => seen.add(keyOfPlayer(p)));
      return { ...g, players: ps };
    });
    const all = [{ id: 'recent', label: 'Recent', players: recent }, ...more].filter((g) => g.players.length);
    if (cap == null) return [all, 0];
    let left = cap;
    return [
      all
        .map((g) => {
          const ps = g.players.slice(0, Math.max(0, left));
          left -= ps.length;
          return { ...g, players: ps };
        })
        .filter((g) => g.players.length),
      0,
    ];
  }, [query, index, keep, suggestions, cap]);
  const clubs = useMemo(() => (onPickTeam && pos === 'ALL' ? clubsOfQuery(query) : []), [onPickTeam, pos, query]);
  const meetings = useMeetings(onPickGame ? query : '');
  const gameQuery = useGameQuery(onPickGame ? query : '');
  const schools = useCollegeSearch(query, !!onPickCollege && pos === 'ALL');
  // Groups lead with the one that matches the query best; ties keep Teams, Colleges, Games, Players
  const order = useMemo(() => {
    const ql = query.trim().toLowerCase();
    const scored = [
      { id: 'teams', s: clubs.length ? clubsScore(query, clubs) : -1 },
      // a college named exactly what was typed leads; one that only starts with it ("lamb": Lambuth) stays under a player
      // whose surname or name starts with it (480+), so CeeDee Lamb comes first
      { id: 'schools', s: schools.length ? (schools.some((c) => [c.name, c.s].some((n) => n.toLowerCase() === ql)) ? 600 : schools.some((c) => [c.name, c.s].some((n) => n.toLowerCase().startsWith(ql))) ? 450 : 300) : -1 },
      { id: 'games', s: meetings.length ? gamesScore(gameQuery) : -1 },
      { id: 'players', s: groups.length ? (query.trim() ? topScore : 0) : -1 },
    ];
    return scored.sort((a, b) => b.s - a.s).map((x) => x.id);
  }, [query, clubs, schools, meetings.length, gameQuery, groups.length, topScore]);
  // Search that answers: "Jump to" rows lead, "Also try" chips close the list (one player or one club typed)
  const ictx = useMemo(() => (intents ? makeIntentCtx(index, intents.season) : null), [intents?.season, !!intents, index]); // eslint-disable-line react-hooks/exhaustive-deps
  const jumps = useMemo(() => (ictx && pos === 'ALL' ? parseIntents(query, ictx) : []), [ictx, pos, query]);
  const also = useMemo(() => (ictx && pos === 'ALL' ? alsoTry(query, ictx) : []), [ictx, pos, query]);
  // A head-to-head question names two players no single result matches: list both under its row
  const shown = useMemo((): SheetGroup[] => {
    const h = jumps[0]?.target;
    if (!h || h.t !== 'h2h' || groups.some((g) => g.id === 'results' && g.players.length)) return groups;
    return [{ ...(groups.find((g) => g.id === 'results') ?? { id: 'results', label: 'Results' }), players: [h.a, h.b] } as SheetGroup, ...groups.filter((g) => g.id !== 'results')];
  }, [jumps, groups]);
  const jumpList = jumps.length > 0 && (
    <section aria-label="Jump to">
      <h3 className="ss-head">
        <span className="lamp">
          <CornerDownRight className="h-3 w-3" aria-hidden="true" />
          Jump to
        </span>
      </h3>
      <ul className="ss-list">
        {jumps.map((j) => {
          const Icon = INTENT_ICON[j.kind];
          return (
            <li key={j.id} data-k={`j:${j.id}`}>
              <button type="button" className="ss-team ss-jump" style={intentVars(j.clubs, 'ss')} data-split={isSplit(j) ? '' : undefined} onClick={() => intents?.run(j)}>
                <span className="ss-jump__icon" aria-hidden="true">
                  <Icon />
                </span>
                <span className="ss-team__text">
                  <span className="ss-team__name">{j.label}</span>
                  <span className="ss-team__sub">{j.sub}</span>
                </span>
                <span className="ss-team__go">Go</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
  const firstPlayer = query.trim() ? groups[0]?.players[0] ?? null : null;
  useLayoutEffect(() => {
    firstRef.current = firstPlayer;
  }, [firstPlayer, firstRef]);

  const clubList = clubs.length > 0 && (
    <section aria-label="Teams">
      <h3 className="ss-head">
        <span className="lamp">
          <Shield className="h-3 w-3" aria-hidden="true" />
          Teams
        </span>
      </h3>
      <ul className="ss-list">
        {clubs.map((t) => (
          <li key={t.id} data-k={`t:${t.id}`}>
            <button type="button" className="ss-team" style={teamVars(t.name)} onClick={() => onPickTeam?.(t)}>
              <TeamLogo team={t.name} size={34} decorative />
              <span className="ss-team__text">
                <span className="ss-team__name">{t.name}</span>
                <span className="ss-team__sub">
                  {t.city} · {t.conference} {t.division}
                </span>
              </span>
              <span className="ss-team__go">Team page</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  const schoolList = schools.length > 0 && (
    <section aria-label="Colleges">
      <h3 className="ss-head">
        <span className="lamp">
          <GraduationCap className="h-3 w-3" aria-hidden="true" />
          Colleges
        </span>
      </h3>
      <ul className="ss-list">
        {schools.map((c) => {
          const info = markInfo(c);
          return (
            <li key={c.slug} data-k={`c:${c.slug}`}>
              <button type="button" className="ss-team" style={c.c ? ({ '--ss-1': `#${c.c}` } as CSSProperties) : undefined} onClick={() => onPickCollege?.(c.slug)}>
                <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center">{info && <CollegeMark info={info} size={32} />}</span>
                <span className="ss-team__text">
                  <span className="ss-team__name">{c.name}</span>
                  <span className="ss-team__sub">
                    {c.drafted} drafted · {c.active} active
                  </span>
                </span>
                <span className="ss-team__go">School page</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  const gameList = meetings.length > 0 && (
    <section aria-label="Games">
      <h3 className="ss-head">
        <span className="lamp">
          <Radio className="h-3 w-3" aria-hidden="true" />
          Games
        </span>
      </h3>
      <ul className="ss-list">
        {meetings.map((m) => (
          <li key={m.id} data-k={`g:${m.id}`}>
            <MeetingButton m={m} onOpen={() => onPickGame?.(m)} />
          </li>
        ))}
      </ul>
    </section>
  );

  if (defence) {
    const ts = query.trim() ? searchTeams(query, 32) : [...NFL_TEAMS].sort((a, b) => a.name.localeCompare(b.name));
    if (!ts.length) return <p className="ss-empty">No defence matches <b>{query.trim()}</b>.</p>;
    return (
      <ul className="ss-list">
        {ts.map((t) => (
          <li key={t.id} data-k={`t:${t.id}`}>
            <button type="button" className="ss-team" style={teamVars(t.name)} onClick={() => defence.onPick(t)}>
              <TeamLogo team={t.name} size={34} decorative />
              <span className="ss-team__text">
                <span className="ss-team__name">{t.fullName}</span>
                <span className="ss-team__sub">{t.city} · {t.conference} {t.division}</span>
              </span>
              {defence.extra?.(t)}
            </button>
          </li>
        ))}
      </ul>
    );
  }
  if (!groups.length && !clubList && !schoolList && !gameList && !jumpList)
    return (
      <p className="ss-empty">
        {query.trim() ? (
          <>
            No players, clubs, colleges or games match <b>{query.trim()}</b>
            {pos !== 'ALL' ? ` at ${pos}` : ''}.
          </>
        ) : (
          'Type a name, nickname, club, college or position.'
        )}
      </p>
    );
  return (
    <>
      {jumpList}
      {order.map((id) => {
        if (id === 'teams') return <Fragment key={id}>{clubList}</Fragment>;
        if (id === 'schools') return <Fragment key={id}>{schoolList}</Fragment>;
        if (id === 'games') return <Fragment key={id}>{gameList}</Fragment>;
        return <Fragment key={id}>
      {shown.map((g) => (
        <section key={g.id} aria-label={g.label}>
          <h3 className="ss-head">
            <span className="lamp">
              {g.id === 'recent' ? <Clock className="h-3 w-3" aria-hidden="true" /> : g.id === 'hot' ? <Flame className="h-3 w-3" aria-hidden="true" /> : g.id === 'today' ? <CalendarClock className="h-3 w-3" aria-hidden="true" /> : <Search className="h-3 w-3" aria-hidden="true" />}
              {g.label}
              {g.id === 'results' && <b>{g.players.length >= LIMIT ? `Top ${LIMIT}` : g.players.length}</b>}
            </span>
          </h3>
          <ul className="ss-list">
            {g.players.map((p, i) => {
              const k = keyOfPlayer(p);
              return (
                <Row
                  key={k}
                  player={p}
                  number={numberFor(p)}
                  ovr={showOvr ? ovrMap?.get(k) : undefined}
                  grade={showOvr ? skills.get(k)?.grade : undefined}
                  showActive={showActive}
                  peek={peek}
                  first={!!query.trim() && g === shown[0] && i === 0}
                  selected={selectedKey === k}
                  onPick={onPick}
                  extra={extra?.(p)}
                />
              );
            })}
          </ul>
        </section>
      ))}
        </Fragment>;
      })}
      {also.length > 0 && <AlsoTry phrases={also} onPick={fill} />}
    </>
  );
});
Results.displayName = 'SearchSheetResults';

const PlayerSearchSheet = (props: PlayerSearchSheetProps) => {
  // Mounted while open and through its exit
  const [shown, setShown] = useState(props.open);
  if (props.open && !shown) setShown(true);
  const warm = !!props.warm && !props.open && !shown;
  if (!shown && !warm) return null;
  // Keyed: the warm copy is dropped and the real one mounted fresh (all its mount effects run) the moment it opens
  return <Sheet key={warm ? 'warm' : 'live'} {...props} warm={warm} onGone={() => setShown(false)} />;
};

const Sheet = ({
  open,
  onClose,
  players,
  ovrMap,
  onPick,
  placeholder = 'Player, club or nickname',
  showOvr = true,
  showActive = true,
  peek = true,
  suggestions,
  selectedKey,
  footer,
  onPickTeam,
  onPickCollege,
  onPickGame,
  intents,
  extra,
  hidePositions,
  dock,
  subheader,
  defence,
  mode,
  warm,
  onGone,
}: PlayerSearchSheetProps & { onGone: () => void }) => {
  // Colleges and games load as the sheet mounts (open, or its warm copy), not on the first keystroke (MISC-4)
  useEffect(() => {
    if (onPickCollege) warmColleges();
    if (onPickGame) warmMeetings();
  }, [onPickCollege, onPickGame]);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<Position | 'ALL'>('ALL');
  // No viewport refits while the sheet slides in (the keyboard rises on the same frames); it refits once it is in place
  const [ready, setReady] = useState(() => reducedMotion());
  // How far the sheet travels to leave the screen, in pixels. Viewport units shrink while the iPhone keyboard is up
  // (the layout viewport resizes), so a 100lvh slide stopped ~60% down the screen and then vanished in one frame
  // (owner's recording, 2026-12-05). The screen's own height never changes.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || warm) return;
    const H = Math.round(Math.max(window.screen?.height ?? 0, window.innerHeight));
    const W = window.innerWidth;
    root.style.setProperty('--ss-travel', `${H + 40}px`);
    // Where the window grows from (and shrinks back to): the search pill when it is on screen, else a pill-sized
    // strip at the foot of the screen
    const pill = document.querySelector<HTMLElement>('.bnav__search')?.getBoundingClientRect();
    const r = pill && pill.height > 0 && pill.top < window.innerHeight ? pill : { left: 16, top: window.innerHeight - 76, width: W - 32, height: 44 };
    root.style.setProperty('--m-h', `${H}px`);
    root.style.setProperty('--m-x', `${Math.round(r.left)}px`);
    root.style.setProperty('--m-y', `${Math.round(r.top)}px`);
    root.style.setProperty('--m-sx', `${(r.width / W).toFixed(4)}`);
    root.style.setProperty('--m-sy', `${(r.height / H).toFixed(4)}`);
    const m = root.querySelector<HTMLElement>('.ss-morph');
    if (m && typeof m.animate === 'function' && !reducedMotion()) {
      const a = m.animate([{ transform: pillTransform(root) }, { transform: 'none' }], { duration: 400, easing: MORPH_EASE, fill: 'backwards' });
      a.finished.then(() => setReady(true), () => {});
    }
    const html = document.documentElement;
    html.dataset.searchOpen = '';
    return () => {
      delete html.dataset.searchOpen;
      delete html.dataset.searchClosing;
    };
  }, []);
  useEffect(() => {
    setQuery('');
    if (!warm) inputRef.current?.focus({ preventScroll: true });
  }, [mode]);
  // Pause, then glide: the list holds still while you type and moves once you pause (SETTLE_MS); leaving or returning
  // to the suggestions (the first letter, a cleared field) goes at once. Enter still takes the live query's first result
  const [settledQuery, setSettledQuery] = useState(query);
  useEffect(() => {
    if (query === settledQuery) return;
    if (!query.trim() || !settledQuery.trim()) {
      setSettledQuery(query);
      return;
    }
    const t = window.setTimeout(() => setSettledQuery(query), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [query, settledQuery]);
  const deferredQuery = useDeferredValue(settledQuery);
  const fill = (q: string) => {
    setQuery(q);
    setSettledQuery(q);
    inputRef.current?.focus({ preventScroll: true });
  };
  const deferredPos = useDeferredValue(pos);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<Player | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Closing starts in the tap itself: the slide down begins on this frame, not after React's render (~70 ms later,
  // which read as the sheet ignoring the tap); the keyboard drops with it
  const close = useRef(() => {
    const r = rootRef.current;
    if (r) r.dataset.state = 'closed';
    // The shrink starts in this frame on the GPU, and the pill fades back in under its last part (searchSheet.css),
    // not after the unmount: on an iPhone the unmount lands well after the shrink ends, and the gap read as the close
    // buffering (owner, 2026-12-12)
    playOut(r);
    inputRef.current?.blur();
    // React's close render (75-100 ms on a fast Mac, far more on a phone) waits a frame and runs in yielding chunks,
    // so it never holds the first frames of the shrink
    requestAnimationFrame(() => startTransition(() => closeRef.current()));
  }).current;
  // Swiped away: the sheet and its dim have already left with the finger, so the page is itself again in this frame
  // (taps, the scroll lock, the pill), and React's close follows in a transition. Waiting on that render kept the page
  // dark and frozen for a beat after the sheet had gone (owner: the search "dragging down has it stop halfway")
  const swipeRef = useSwipeToDismiss<HTMLDivElement>({
    onDismiss: () => {
      const r = rootRef.current;
      if (r) {
        r.style.pointerEvents = 'none';
        r.style.visibility = 'hidden';
      }
      document.documentElement.dataset.searchClosing = '';
      unlock();
      requestAnimationFrame(() => startTransition(() => closeRef.current()));
    },
    enabled: open,
    backdrop: () => backdropRef.current,
    // The window's surface (.ss-morph) is the whole screen tall while the panel ends at the keyboard: slide over the
    // surface's height, or its lower part stayed on screen until the sheet was hidden (the swipe "stops halfway")
    extent: () => rootRef.current?.querySelector<HTMLElement>('.ss-morph')?.offsetHeight ?? 0,
    // Released to close: the keyboard drops now, alongside the slide out, not after it (owner's recording: the
    // keyboard sat on screen while the sheet slid away behind it). The sheet keeps its size while it leaves, and the
    // pill fades back in with it.
    onRelease: () => {
      const r = rootRef.current;
      if (r) r.dataset.leaving = '';
      document.documentElement.dataset.searchClosing = '';
      inputRef.current?.blur();
    },
  });

  // Phones: the system Back (the edge swipe) closes the sheet like Cancel, as every other sheet does
  useEffect(() => {
    if (!open) return;
    return pushOverlay(close);
  }, [open]);

  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const pick = useRef((p: Player) => {
    pushRecent(keyOfPlayer(p));
    pickRef.current(p);
  }).current;

  // Focus in the opening commit (the caller opened us inside the tap: iOS raises the keyboard)
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      if (prev && prev !== document.body && document.contains(prev)) prev.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (ready || warm) return;
    const panel = panelRef.current;
    const done = () => setReady(true);
    const t = window.setTimeout(done, 620);
    const end = (e: AnimationEvent) => {
      if (e.animationName === 'ssheet-morph-in') done();
    };
    panel?.addEventListener('animationend', end);
    return () => {
      window.clearTimeout(t);
      panel?.removeEventListener('animationend', end);
    };
  }, [ready]);

  // Fit the visual viewport: with the keyboard up, the sheet ends at the keyboard (no result hides behind it).
  // Written straight to the element: no React render per viewport change. Not during the slide in: refitting the
  // panel every frame while the keyboard rises made the slide stutter; the sheet refits once it is in place.
  useLayoutEffect(() => {
    if (!ready) return;
    const el = rootRef.current;
    const vv = window.visualViewport;
    if (!el || !vv) return;
    let raf = 0;
    const apply = () => {
      raf = 0;
      // Closing: keep the size it has. Refitting while the keyboard drops grew the sheet under its own slide down
      if (el.dataset.state === 'closed' || 'leaving' in el.dataset) return;
      // Keyboard up: the close fades in place instead of shrinking down under the keyboard as it drops
      const kb = window.innerHeight - vv.height > 120;
      if (kb !== ('kb' in el.dataset)) {
        if (kb) el.dataset.kb = '';
        else delete el.dataset.kb;
      }
      el.style.height = `${Math.round(vv.height)}px`;
      el.style.transform = vv.offsetTop ? `translate3d(0, ${Math.round(vv.offsetTop)}px, 0)` : '';
    };
    const on = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };
    apply();
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [ready]);

  // The page under the sheet doesn't scroll
  // Counted, so two sheets open at once can never leave the page locked: the last one out always clears it. Released
  // once (the close's end, or the unmount, whichever comes first)
  const lockHeld = useRef(false);
  const unlock = useRef(() => {
    if (!lockHeld.current) return;
    lockHeld.current = false;
    sheetLocks = Math.max(0, sheetLocks - 1);
    if (sheetLocks === 0) {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
  }).current;
  useEffect(() => {
    if (warm) return;
    sheetLocks += 1;
    lockHeld.current = true;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return unlock;
  }, []);

  // Opened again during its close: take the window back (taps, paint, the scroll lock), stop the shrink
  useEffect(() => {
    if (!open) return;
    const r = rootRef.current;
    if (!r) return;
    r.style.pointerEvents = '';
    r.style.visibility = '';
    delete r.dataset.leaving;
    const m = r.querySelector<HTMLElement>('.ss-morph');
    const out = m ? outAnims.get(m) : undefined;
    if (m && out) {
      out.cancel();
      outAnims.delete(m);
      delete document.documentElement.dataset.searchClosing;
    }
    if (!lockHeld.current) {
      sheetLocks += 1;
      lockHeld.current = true;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
    }
  }, [open]);

  // A quick-look action (open card, Deep Dive...) takes over: close
  useEffect(() => {
    const on = () => closeRef.current();
    window.addEventListener(PEEK_ACTION_EVENT, on);
    return () => window.removeEventListener(PEEK_ACTION_EVENT, on);
  }, []);

  // Closing: slide away (or, after a swipe, just go: the swipe already moved it out)
  useEffect(() => {
    if (open || warm) return;
    inputRef.current?.blur();
    const panel = panelRef.current;
    if (!panel || panel.dataset.swiped !== undefined || reducedMotion() || uaBack()) {
      onGone();
      return;
    }
    // Same animation the tap started (or start it now: Back, a quick-look action), then unmount when it ends.
    // A long fallback: Safari can start an animation late while the keyboard drops
    const a = playOut(rootRef.current);
    let live = true;
    // The page is itself again the moment the shrink ends (owner: the search "still gets stuck on closing"): the
    // finished window stops painting and the scroll lock lifts on that frame, and React's unmount (a long task on a
    // phone) follows in a transition, after the page already scrolls
    const gone = () => {
      if (!live) return;
      live = false;
      const r = rootRef.current;
      if (r) r.style.visibility = 'hidden';
      unlock();
      requestAnimationFrame(() => {
        // reopened in that frame: keep the window
        if (r?.dataset.state === 'open') {
          r.style.visibility = '';
          r.style.pointerEvents = '';
        } else startTransition(onGone);
      });
    };
    const t = window.setTimeout(gone, 1100);
    a?.finished.then(gone, () => {});
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [open, onGone]);

  // Scrolling the results drops the keyboard, like a native search, but only once the finger lifts: blurring mid-drag
  // resizes the sheet under the moving list, which was the jolt.
  const touchY = useRef(0);
  const dragged = useRef(false);
  const onListTouchStart = (e: RTouchEvent) => {
    touchY.current = e.touches[0]?.clientY ?? 0;
    dragged.current = false;
  };
  const onListTouchMove = (e: RTouchEvent) => {
    const y = e.touches[0]?.clientY ?? 0;
    if (Math.abs(y - touchY.current) > 24) dragged.current = true;
  };
  const onListTouchEnd = () => {
    if (dragged.current && document.activeElement === inputRef.current) inputRef.current?.blur();
    dragged.current = false;
  };

  const stale = query !== deferredQuery || pos !== deferredPos;

  // Typing never scrolls the list: it stays at the top while the groups (Teams, Games, Players) change
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  usePlaces(resultsRef);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [query, deferredQuery, pos]);

  return (
    <div
      ref={rootRef}
      className="ss-root"
      data-state={open ? 'open' : 'closed'}
      data-dock={dock ? '' : undefined}
      // The warm copy: laid out (fonts, rows) but never painted, never tappable, hidden from assistive tech
      {...(warm ? { 'aria-hidden': true, style: { visibility: 'hidden', pointerEvents: 'none' } as CSSProperties } : null)}
    >
      <div ref={backdropRef} className="ss-backdrop" aria-hidden="true" />
      <div
        ref={(n) => {
          panelRef.current = n;
          swipeRef(n);
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Search players"
        data-peek-ok
        className="ss-panel"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
          }
        }}
      >
        <div className="ss-morph" aria-hidden="true" />
        <div className="ss-top" data-swipe-handle>
          <span className="ss-grab" aria-hidden="true" />
          <div className="ss-bar">
          <form
            role="search"
            className="ss-field rv-search"
            onSubmit={(e) => {
              e.preventDefault();
              // The first result of what was typed (computed now if the deferred list is a frame behind)
              if (defence) {
                const t = searchTeams(query, 1)[0];
                if (t) defence.onPick(t);
                return;
              }
              // A typed question ("mahomes vs allen") answers first
              if (intents && pos === 'ALL') {
                const j = parseIntents(query, makeIntentCtx(buildSearchIndex(players, { ovr: ovrMap }), intents.season))[0];
                if (j) return void intents.run(j);
              }
              const p = stale ? searchPlayers(buildSearchIndex(players, { ovr: ovrMap }), query, 1, pos === 'ALL' ? undefined : (x) => x.position === pos)[0]?.p : firstRef.current;
              if (p) pick(p);
            }}
          >
            <Search className="ss-field__icon" aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              inputMode="search"
              enterKeyHint="go"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label="Search players"
              placeholder={placeholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="ss-clear"
                aria-label="Clear"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </form>
          <button type="button" className="ss-cancel" onClick={close}>
            Cancel
          </button>
          </div>
          {!hidePositions && <div role="group" aria-label="Filter by position" className="ss-chips" data-no-swipe>
            {(['ALL', ...POSITIONS] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={pos === k}
                className="ss-chip"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => setPos(pos === k && k !== 'ALL' ? 'ALL' : k)}
              >
                {k === 'ALL' ? 'All' : k}
              </button>
            ))}
          </div>}
          {subheader && <div className="ss-sub" data-no-swipe>{subheader}</div>}
        </div>
        <div ref={scrollRef} className={cn('ss-scroll', stale && 'is-stale')} onTouchStart={onListTouchStart} onTouchMove={onListTouchMove} onTouchEnd={onListTouchEnd}>
          <div ref={resultsRef} className="ss-results">
          <Results
            query={deferredQuery}
            pos={deferredPos}
            players={players}
            ovrMap={ovrMap}
            showOvr={showOvr}
            showActive={showActive}
            peek={peek}
            suggestions={suggestions}
            selectedKey={selectedKey}
            onPick={pick}
            onPickTeam={onPickTeam}
            onPickCollege={onPickCollege}
            onPickGame={onPickGame}
            intents={intents}
            fill={fill}
            extra={extra}
            defence={defence}
            firstRef={firstRef}
          />
          </div>
          {footer && <p className="ss-foot">{footer}</p>}
        </div>
      </div>
    </div>
  );
};

export default PlayerSearchSheet;
