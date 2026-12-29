import { openClub } from '@/utils/openClub';
import { openPlayerCard } from '@/utils/playerCardLink';
import { gameOrigin } from '@/utils/nflGames';
import { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { ArrowLeft, CalendarDays, CloudSun, Gauge, MapPin, ScrollText, Shield, Sparkles, Swords, Trophy, Users, Wind } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLeague } from '@/context/LeagueContext';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/timeline/TeamLogo';
import PixelLoader from '@/components/ui/PixelLoader';
import { findNFLTeam } from '@/utils/nflTeams';
import { openTeamPage } from '@/utils/teamSearch';
import { rowPoints, SCORING } from '@/utils/nflFantasy';
import { useGameDetail, type GameDetail, type GamePlayer, type Stat } from '@/utils/nflGames';
import { buildHash, canGoBackInApp, lastNavKind, useHubRoute } from '../stats/hub/hashRoute';
import { usePageSwipeBack } from '@/hooks/usePageSwipeBack';
import { usePhone } from '@/hooks/usePhone';
import { PodiumStage } from '../season/NflSeasonExtras';
import { useGameSprites } from '@/utils/gameSprites';
import { SpriteHit, useSpriteKey } from './spriteHit';
import { peekKeyProps } from '@/components/peek/peekProps';
import { hslOf } from '../season/seasonGamesUi';
import { liftForDarkBg } from '@/utils/teamColors';
import {
  atsOf, compareRows, podiumOf, fmtDate, hasNgs, hasPfr, hasSnaps, impact, leadersFor, missingFor, played, recapOf, roofLabel, roundLabel, sitePos, snaps,
  lineOf, readableOf, rank, score, tackles, teamName, unitOf, unitsOf, v, winnerOf, hasCardPos, roman, superBowlNumber, type Side, type Star, type Unit,
} from './gameModel';
import { toneOf, NameStrip, NamedProse, SpriteOf, QbDuel, GroundGame, AirAttack, PassRush, Efficiency, Fantasy, SpecialTeams, matchupTabs, type Linker } from './gameSections';
import { clubVars, clubPlate, SectionHeader, Marquee, PixelPanel, PixelChip, ClubBadge, ArcadeToggle, CrowdDivider, ClubStrip } from '@/components/arcade';
import { GameStats, type JumpTo } from './GameStats';
import { PlayerJumpProvider, type PlayerJump } from './playerJump';
import { useLiveSlice } from '@/utils/liveLayer';
import { useLiveForGame } from './live/useLiveForGame';
import { PixelCup } from '../frontoffice/PixelCup';
import { leadsOf } from './concept/leads';
import { useStarterFit } from './concept/starters';
import { useThisSeasonAll } from '@/utils/thisSeason';
import { MoveList, Ticket, type MoveRow } from './concept/Concept';
import { JumpBar } from '@/components/nav/JumpBar';
import { useWatch, WatchLinks, type Service } from './WatchOn';
import ClubWordmark, { logoIsWordmark } from '@/components/brand/ClubWordmark';
import OffDefStrip from './OffDefStrip';
import './game.css';
import './gameStage.css';
import './gameKit.css';
import '@/components/season/seaPhone.css';
import { displayName, surnameOf } from '@/utils/displayName';
import { stripKeySuffix } from '@/utils/nameSuffix';
import { GameSkeleton } from './GameSkeleton';
import { Reveal, ViewCount, stag, useArrive, useAutoReveal, useReveal } from '@/components/motion/Reveal';
import { fmtPT, fmtYmd, kickPT } from '@/utils/tz';
import { useLiveLayer } from '@/utils/liveLayer';
import { twoWayOf } from '@/utils/playerExtras';

const loadMore = () => import('./MoreGames');
const loadPre = () => import('./PreGame');
const loadLive = () => import('./live/LiveGameView');
const MoreGames = lazy(loadMore);
const PreGame = lazy(loadPre);
const LiveGameView = lazy(loadLive);
// this page's own sections are fetched as soon as the page's chunk runs (an idle moment after the first game link is
// seen), so a game never opens with its hero or its lower half still on the way (they used to pop in a beat later)
if (typeof window !== 'undefined') window.setTimeout(() => { loadPre().catch(() => undefined); loadLive().catch(() => undefined); loadMore().catch(() => undefined); }, 400);

/**
 * Stats › Game: one game in depth (#stats/game?id=<nflverse game id>), any game 1999-2026. Broadcast header, recap,
 * team comparison, players of the game, both rosters standing as sprites in the kits of that season, the box score,
 * every advanced stat the year has and a plain note of what it hasn't. Data: public/data/nfl/game/<year>.json
 * (scripts/nfl/game_detail.py), loaded for this game's season only.
 */

const INFER_POS: Record<string, string> = { qb: 'QB', bf: 'RB', rec: 'WR', ol: 'OL', dl: 'DL', lb: 'LB', db: 'DB', st: 'K' };
const abbrOf = (a: string) => findNFLTeam(a)?.abbreviation ?? a;
const fx = (x: number | undefined, d = 0) => (x === undefined || Number.isNaN(x) ? '–' : d ? x.toFixed(d) : String(Math.round(x)));
const sgn = (x: number, d = 1) => (x > 0 ? `+${x.toFixed(d)}` : x < 0 ? `−${Math.abs(x).toFixed(d)}` : (0).toFixed(d));

/** Mounts its children when scrolled near, once (a roster is 70 sprites; only the ones in view draw). */
const InView = ({ children, className, minH = 90 }: { children: ReactNode; className?: string; minH?: number }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    if (typeof IntersectionObserver === 'undefined') return setOn(true);
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setOn(true), io.disconnect()), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [on]);
  return (
    <div ref={ref} className={className} style={on ? undefined : { minHeight: minH }}>
      {on ? children : null}
    </div>
  );
};

const Section = ({ id, icon: Icon, title, kicker, children, className, g }: { id: string; icon: typeof Users; title: string; kicker?: string; children: ReactNode; className?: string; g?: GameDetail }) => (
  <section id={id} aria-labelledby={`${id}-h`} className={cn('space-y-3', className)}>
    <SectionHeader
      title={<span id={`${id}-h`} className="gm-sech"><Icon className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> {title}</span>}
      kicker={kicker}
    />
    {children}
  </section>
);

/** The jump bar's sections, Box score first; a chip shows only while its section is on the page */
const JUMPS = [
  { id: 'gm-watch', label: 'Watch' },
  { id: 'gm-pstats', label: 'Box score' },
  { id: 'gm-recap', label: 'Recap' },
  { id: 'gm-stars', label: 'Stars' },
  { id: 'gm-tape', label: 'Move list' },
  { id: 'gm-matchup', label: 'Matchup' },
  { id: 'pg-tape', label: 'Tape' },
  { id: 'pg-h2h', label: 'Head to head' },
  { id: 'pg-key', label: 'Injuries' },
];

/* ---------------- header ---------------- */

/** A kickoff at 7 pm or later (the file's times are Eastern) or the Super Bowl plays under the lights. */
const isNight = (g: GameDetail) => g.type === 'SB' || (!!g.time && parseInt(g.time, 10) >= 19);

/* ---------------- recap, comparison, stars ---------------- */

const Recap = ({ g, link }: { g: GameDetail; link: Linker }) => {
  const lines = recapOf(g);
  if (!lines.length) return null;
  const w = winnerOf(g);
  const as = g.awayScore!;
  const hs = g.homeScore!;
  const margin = Math.abs(as - hs);
  const win = w === 1 ? g.home : g.away;
  const lose = w === 1 ? g.away : g.home;
  const ball = podiumOf(g)[0];
  const verb = margin <= 3 ? 'edge' : margin >= 21 ? 'rout' : 'beat';
  const head = w === null ? `${teamName(g.away)} and ${teamName(g.home)} tie` : `${teamName(win)} ${verb} ${teamName(lose)}`;
  return (
    <div className="cx-recap" style={{ ['--sc' as string]: clubPlate(win).fill }}>
      <TeamLogo team={win} decorative className="cx-recap__logo" />
      <div className="cx-recap__txt">
        <h3 className="cx-recap__h">{head}{g.ot ? ' in OT' : ''}</h3>
        <p>{lines.map((l, i) => <NamedProse key={i} text={`${l}${i < lines.length - 1 ? ' ' : ''}`} g={g} link={link} />)}</p>
      </div>
      {ball && (
        <div className="cx-recap__star">
          <span className="cx-k">Game ball</span>
          <span className="cx-recap__ln">{lineOf(ball)}</span>
          <span className="cx-recap__spr"><SpriteOf p={ball} g={g} size="m" celebrate /></span>
          <NameStrip p={ball} g={g} link={link} />
        </div>
      )}
    </div>
  );
};

const Compare = ({ g }: { g: GameDetail }) => {
  if (!g.team) return null;
  const [A, H] = g.team;
  const base = compareRows(g);
  const byId = (id: string) => base.find((r) => r.id === id);
  const fgs = (s: Stat) => `${v(s, 'fg_made')}/${v(s, 'fg_att')}`;
  const rows: { id: string; label: string; a: number; h: number; sa?: string; sh?: string; lowerBetter?: boolean; tip?: string }[] = [];
  const pass = byId('pass'); if (pass) rows.push({ ...pass, label: 'Net passing yards', tip: `Passing yards less yards lost to sacks. Gross: ${v(A, 'passing_yards')} ${teamName(g.away)}, ${v(H, 'passing_yards')} ${teamName(g.home)} (the QB lines above are gross).` });
  const rush = byId('rush'); if (rush) rows.push({ ...rush, label: 'Rushing yards' });
  const fd = byId('fd'); if (fd) rows.push({ ...fd });
  if (v(A, 'fg_att') || v(H, 'fg_att')) rows.push({ id: 'fg', label: 'Field goals', a: v(A, 'fg_made'), h: v(H, 'fg_made'), sa: fgs(A), sh: fgs(H) });
  rows.push({ id: 'sk', label: 'Sacks', a: v(A, 'def_sacks'), h: v(H, 'def_sacks'), sa: fx(v(A, 'def_sacks'), Number.isInteger(v(A, 'def_sacks')) ? 0 : 1), sh: fx(v(H, 'def_sacks'), Number.isInteger(v(H, 'def_sacks')) ? 0 : 1) });
  if (v(A, 'penalties') || v(H, 'penalties')) rows.push({ id: 'pen', label: 'Penalties', a: v(A, 'penalty_yards'), h: v(H, 'penalty_yards'), sa: `${v(A, 'penalties')}-${v(A, 'penalty_yards')}`, sh: `${v(H, 'penalties')}-${v(H, 'penalty_yards')}`, lowerBetter: true });
  const to = byId('to'); if (to) rows.push({ ...to });
  const shown = rows.filter((r) => r.a || r.h || r.id === 'sk');
  if (!shown.length) return null;
  const moves: MoveRow[] = shown.map((r) => ({ id: r.id, label: r.label.replace('Net passing yards', 'Net pass yds').replace('Rushing yards', 'Rush yds'), a: r.a, h: r.h, sa: r.sa ?? String(Math.round(r.a)), sh: r.sh ?? String(Math.round(r.h)), lowerBetter: r.lowerBetter }));
  return <MoveList away={g.away} home={g.home} rows={moves} />;
};

/** The ticket's details (venue, surface, coaches, weather, line, over/under, referee) in one row, open to start (owner: "keep
 *  the game info open by default"); its summary still folds it away */
const GameInfo = ({ g }: { g: GameDetail }) => {
  const done = played(g);
  const total = done ? g.awayScore! + g.homeScore! : null;
  const extra = [
    atsChip(g),
    total !== null && g.total !== undefined ? `${total} points · ${total > g.total ? 'over' : total < g.total ? 'under' : 'push'} ${g.total}` : null,
    g.referee ? `Referee ${g.referee}` : null,
  ].filter(Boolean);
  return (
    <details className="gm-info" open>
      <summary><ScrollText className="h-4 w-4" aria-hidden /> Game info</summary>
      <div className="gm-info__body">
        <Ticket g={g} />
        {extra.length > 0 && <p className="gm-info__x">{extra.join(' · ')}</p>}
      </div>
    </details>
  );
};

/** Phones: one slim header, both clubs in their colours on a slanted seam, the score once (UX audit 5.3 A) */
const GameHead = ({ g, watch }: { g: GameDetail; watch?: Service[] | null }) => {
  const done = played(g);
  const w = winnerOf(g);
  const pA = clubPlate(g.away);
  const pH = clubPlate(g.home);
  const vars = { ['--ha' as string]: pA.fill, ['--hae' as string]: pA.edge, ['--hh' as string]: pH.fill, ['--hhe' as string]: pH.edge } as CSSProperties;
  const kp = kickPT(g.date, g.time);
  const date = fmtYmd(kp.ymd, { weekday: 'short', month: 'short', day: 'numeric' });
  const round = g.type === 'REG' ? `Week ${g.week}` : roundLabel(g).replace(/^\d{4} /, '');
  const status = done ? `Final${g.ot ? ' · OT' : ''}${w === null ? ' · Tie' : ''}` : g.time ? clock(g.date, g.time) : 'To play';
  const club = (side: Side) => {
    const abbr = side === 0 ? g.away : g.home;
    return (
      <button type="button" className="gm-head__club" style={{ color: side === 0 ? pA.ink : pH.ink }} onClick={() => openTeamPage(teamName(abbr))} aria-label={`${teamName(abbr)} team page`}>
        {!logoIsWordmark(abbr) && <TeamLogo team={abbr} decorative className="gm-head__logo" />}
        <ClubWordmark team={abbr} className={cn('gm-head__wmk', logoIsWordmark(abbr) && 'is-solo')} fallback={<b>{teamName(abbr)}</b>} />
        <small>{side === 0 ? 'Away' : 'Home'}</small>
      </button>
    );
  };
  return (
    <header className={cn('gm-head', watch && 'has-watch')} style={vars}>
      <span className="gm-head__wm" aria-hidden>
        <TeamLogo team={g.away} decorative className="gm-head__wm-a" />
        <TeamLogo team={g.home} decorative className="gm-head__wm-h" />
      </span>
      {/* with watch links the week, date and venue ride along the top and the links take the foot (owner's pick C) */}
      {watch && <p className="gm-head__top">{round} · {date}{g.stadium ? ` · ${g.stadium}` : ''}</p>}
      <div className="gm-head__row">
        {club(0)}
        <div className="gm-head__mid" role="img" aria-label={done ? `${teamName(g.away)} ${g.awayScore}, ${teamName(g.home)} ${g.homeScore}` : 'Not played yet'}>
          <span className="gm-head__fin">{status}</span>
          {done && (
            <span className="gm-head__score">
              <b className={cn(w === 1 && 'is-lose')}><ViewCount value={g.awayScore!} duration={900} /></b>
              <i>–</i>
              <b className={cn(w === 0 && 'is-lose')}><ViewCount value={g.homeScore!} duration={900} /></b>
            </span>
          )}
        </div>
        {club(1)}
      </div>
      {watch ? (
        <WatchLinks id="gm-watch" list={watch} icons className="gm-head__watch" />
      ) : (
        <p className="gm-head__meta">
          <span>{round} · {date}</span>
          {g.stadium && <span><MapPin className="h-3 w-3" aria-hidden /> {g.stadium}</span>}
        </p>
      )}
    </header>
  );
};

/* ---- stadium: the scoreboard, both clubs' starters squared up on the turf, the line ---- */

const startersOf = (g: GameDetail, side: Side): GamePlayer[] => {
  const mine = g.players.filter((p) => p.side === side && hasCardPos(p.pos));
  const best = (ids: string[]) => mine.filter((p) => ids.includes(unitOf(p))).sort((a, b) => rank(b) - rank(a) || score(b) - score(a))[0];
  const qb = best(['qb']);
  const skill = mine.filter((p) => ['bf', 'rec'].includes(unitOf(p)) && p !== qb).sort((a, b) => rank(b) - rank(a) || score(b) - score(a))[0];
  const def = best(['dl', 'lb', 'db']);
  return [qb, skill, def].filter(Boolean) as GamePlayer[];
};

const clock = (date: string, t?: string) => {
  if (!t) return '';
  if (Number.isNaN(Number(t.split(':')[0]))) return t;
  return kickPT(date, t).timeZ;
};
const kickerOf = (g: GameDetail) => {
  const kp = kickPT(g.date, g.time);
  const day = fmtYmd(kp.ymd, { weekday: 'long' });
  const date = fmtYmd(kp.ymd, { month: 'short', day: 'numeric', year: 'numeric' });
  const round = g.type === 'REG' ? `Week ${g.week}` : roundLabel(g).replace(/^\d{4} /, '');
  const when = isNight(g) ? (day ? `${day} night` : 'Night') : day;
  return [round, when, date, clock(g.date, g.time)].filter(Boolean).join(' · ');
};

const atsChip = (g: GameDetail): string | null => {
  const ats = atsOf(g);
  if (!ats || ats.push || ats.points < 0.5) return null;
  const fav = ats.favorite === 0 ? g.away : g.home;
  const dog = ats.favorite === 0 ? g.home : g.away;
  const w = winnerOf(g);
  const pts = String(ats.points).replace(/\.0$/, '');
  if (w !== null && (w === ats.favorite) === false) return `${teamName(dog)} won as +${pts} underdogs`;
  return ats.covered ? `${teamName(fav)} covered −${pts}` : `${teamName(dog)} covered as +${pts} underdogs`;
};

/** An anchor's props that open the player's card (the key is POS:Name). */
const cardLink = (key: string) => ({ href: '#', onClick: (e: { preventDefault(): void }) => { e.preventDefault(); openPlayerCard(key); } });

const Stadium = ({ g, link, pre, watch }: { g: GameDetail; link: Linker; pre?: GamePlayer[][]; watch?: Service[] | null }) => {
  const done = played(g);
  const w = winnerOf(g);
  const night = isNight(g);
  const total = done ? g.awayScore! + g.homeScore! : null;
  const weather = [g.temp !== undefined ? `${Math.round(g.temp)}°F` : null, g.wind !== undefined ? `${Math.round(g.wind)} mph wind` : null].filter(Boolean).join(' · ');
  const covered = atsChip(g);
  const dome = g.roof === 'dome' || g.roof === 'closed';
  const sq = pre ?? ([0, 1] as Side[]).map((s) => startersOf(g, s));
  const ball = done ? podiumOf(g)[0] : undefined;
  const windy = (g.wind ?? 0) >= 12 && g.roof !== 'dome' && g.roof !== 'closed';
  const cold = g.temp !== undefined && g.temp < 40 && g.roof !== 'dome' && g.roof !== 'closed';
  const revSb = useReveal<HTMLDivElement>();
  const revMu = useReveal<HTMLDivElement>();
  const fig = (p: GamePlayer, side: Side, i: number) => {
    const lastNm = surnameOf(p.name);
    return (
      <li key={p.gsis + p.name} className={cn('gm-mu__fig', side === 1 && 'gm-mu__fig--home', side === 0 ? 'mo-run-l' : 'mo-run-r')} style={stag(i + 2)}>
        <span className="gm-mu__spr">{cold && <i className="gm-breath" aria-hidden />}<SpriteOf p={p} g={g} flip={side === 1} celebrate={w === side && unitOf(p) === 'qb'} /></span>
        <NameStrip p={p} g={g} link={link} beside className="gm-mu__name">{lastNm}</NameStrip>
      </li>
    );
  };
  const club = (side: Side) => {
    const abbr = side === 0 ? g.away : g.home;
    return (
      <button type="button" className={cn('gm-sb__club mo-pop', side === 1 && 'is-home')} onClick={() => openTeamPage(teamName(abbr))} aria-label={`${teamName(abbr)} team page`}>
        {!logoIsWordmark(abbr) && <TeamLogo team={abbr} decorative className="gm-sb__logo" />}
        <ClubWordmark team={abbr} className={cn('gm-sb__wmk', logoIsWordmark(abbr) && 'is-solo')} fallback={<span className="gm-sb__name">{teamName(abbr)}</span>} />
        <span className="gm-sb__role">{side === 0 ? 'Away' : 'Home'}</span>
      </button>
    );
  };
  return (
    <PodiumStage field team={g.home} turf={night ? 'night' : 'day'} className={cn('gm-stage', !night && 'gm-stage--day', dome && 'gm-stage--dome', cold && 'gm-stage--cold')}>
      {dome && <div className="gm-roof" aria-hidden />}
      <span className="gm-ez gm-ez--a" style={{ ['--tc' as string]: toneOf(g.away) }} aria-hidden>{abbrOf(g.away)}</span>
      <span className="gm-ez gm-ez--h" style={{ ['--tc' as string]: toneOf(g.home) }} aria-hidden>{abbrOf(g.home)}</span>
      {windy && <div className="gm-wind" aria-hidden>{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ top: `${14 + i * 9}%`, animationDelay: `${-i * 0.7}s`, width: `${14 + (i % 3) * 8}%` }} />)}</div>}
      <div ref={revSb} className="gm-sb" style={{ ['--ca' as string]: toneOf(g.away), ['--ch' as string]: toneOf(g.home) }}>
        {club(0)}
        <div className="gm-sb__mid" role="img" aria-label={done ? `${teamName(g.away)} ${g.awayScore}, ${teamName(g.home)} ${g.homeScore}` : 'Not played yet'}>
          <span className="gm-sb__fin">{done ? `Final${g.ot ? ' · OT' : ''}${w === null ? ' · Tie' : ''}` : g.time ? clock(g.date, g.time) : 'To play'}</span>
          {/* where to watch, under the kickoff time (owner's pick A for desktop) */}
          {watch && <WatchLinks id="gm-watch" list={watch} className="gm-sb__watch" />}
          {done && (
            <div className="gm-sb__score">
              <span className={cn('gm-num', w === 0 && 'is-win', w === 1 && 'is-lose')}><ViewCount value={g.awayScore!} duration={900} /></span>
              <span className="gm-dash">–</span>
              <span className={cn('gm-num', w === 1 && 'is-win', w === 0 && 'is-lose')}><ViewCount value={g.homeScore!} duration={900} /></span>
            </div>
          )}
        </div>
        {club(1)}
      </div>
      <div ref={revMu} className="gm-mu">
        <ul className="gm-mu__side" aria-label={`${teamName(g.away)} starters`}>{[...sq[0]].reverse().map((p, i) => fig(p, 0, i))}</ul>
        <div className="gm-mu__mid">
          <span className="gm-mu__vs mo-pop" style={stag(5)} aria-hidden>VS</span>
          {ball && (
            <div className="gm-ball mo-pop" style={{ ['--tc' as string]: toneOf(ball.side === 0 ? g.away : g.home), ['--i' as string]: 8 }}>
              <span className="gm-mu__spr gm-ball__spr"><SpriteOf p={ball} g={g} celebrate /></span>
              <NameStrip p={ball} g={g} link={link} beside className="gm-mu__name"><span className="gm-ball__k">Game ball</span> {surnameOf(ball.name)}</NameStrip>
            </div>
          )}
        </div>
        <ul className="gm-mu__side" aria-label={`${teamName(g.home)} starters`}>{sq[1].map((p, i) => fig(p, 1, i))}</ul>
      </div>
      <ul className="gm-chips" aria-label="Game conditions">
        {(g.stadium || g.roof) && <li><MapPin className="h-3 w-3" aria-hidden /> {[g.stadium, g.roof ? roofLabel(g.roof).toLowerCase() : null].filter(Boolean).join(' · ')}</li>}
        {weather && <li><Wind className="h-3 w-3" aria-hidden /> {weather}</li>}
        {g.spread !== undefined && <li title="Closing spread"><Gauge className="h-3 w-3" aria-hidden /> Line <b>{g.spread === 0 ? 'pick' : `${abbrOf(g.spread > 0 ? g.home : g.away)} −${Math.abs(g.spread)}`}</b>{g.total !== undefined ? ` · O/U ${g.total}` : ''}</li>}
        {g.spread === undefined && g.total !== undefined && <li>O/U {g.total}</li>}
        {covered && <li>{covered}</li>}
        {total !== null && g.total !== undefined && <li>{total} points · <b>{total > g.total ? 'over' : total < g.total ? 'under' : 'push'}</b></li>}
      </ul>
    </PodiumStage>
  );
};

/** Before kickoff the header's turf holds each club's season leaders (QB, best rusher or receiver, best defender) */
const PreStadium = ({ g, link, watch }: { g: GameDetail; link: Linker; watch?: Service[] | null }) => {
  const raw = useThisSeasonAll();
  // the current starter at QB, not the season's passing leader (owner: "it shows daniel jones but should be anthony richardson")
  const { fit } = useStarterFit(g.season, raw, [abbrOf(g.away), abbrOf(g.home)]);
  const pre = useMemo(() => {
    if (!raw) return undefined;
    return ([0, 1] as Side[]).map((side) => {
      const club = abbrOf(side === 0 ? g.away : g.home);
      const ls = fit(leadsOf(raw, club), club);
      const pick = [ls.find((l) => l.label === 'Passing'), ls.filter((l) => l.label === 'Rushing' || l.label === 'Receiving').sort((a, b) => b.value - a.value)[0], ls.find((l) => l.label === 'Sacks' || l.label === 'Interceptions')];
      const seen = new Set<string>();
      return pick
        .filter((l): l is NonNullable<typeof l> => !!l && !seen.has(l.key) && !!seen.add(l.key))
        .map((l): GamePlayer => { const [pos, ...rest] = l.key.split(':'); return { name: rest.join(':'), gsis: '', pos, side, s: {} }; });
    });
  }, [raw, fit, g.away, g.home]);
  return <Stadium g={g} link={link} pre={pre} watch={watch} />;
};

/* ---- stars of the game: top three on a podium ---- */

const kickerLine = (g: GameDetail, top: GamePlayer[]): string | null => {
  const k = g.players.filter((p) => !top.includes(p) && (v(p.s, 'fg_made') >= 3 || (v(p.s, 'fg_att') >= 2 && v(p.s, 'fg_made') === v(p.s, 'fg_att'))))
    .sort((a, b) => v(b.s, 'fg_made') - v(a.s, 'fg_made'))[0];
  return k ? `${displayName(k.name)} (${k.side === 0 ? abbrOf(g.away) : abbrOf(g.home)}) went ${v(k.s, 'fg_made')}/${v(k.s, 'fg_att')} on field goals.` : null;
};

const GamePodium = ({ g, link, champions }: { g: GameDetail; link: Linker; champions?: Side }) => {
  const top = useMemo(() => (champions === undefined ? podiumOf(g) : podiumOf({ ...g, players: g.players.filter((p) => p.side === champions) })), [g, champions]);
  if (top.length < 1) return null;
  const order = [top[1], top[0], top[2]].map((p, i) => (p ? { p, rank: [2, 1, 3][i] } : null));
  const winner = winnerOf(g);
  const kick = kickerLine(g, top);
  return (
    <>
      <PodiumStage team={top[0].side === 0 ? g.away : g.home} turf={isNight(g) ? 'night' : 'day'} className="gm-podstage">
        <Reveal as="ol" className="gm-pod" aria-label="Stars of the game: 1st in the middle, 2nd left, 3rd right">
          {order.map((o, i) => {
            if (!o) return <li key={`e${i}`} />;
            const { p, rank: r } = o;
            const abbr = p.side === 0 ? g.away : g.home;
            return (
              <li key={p.gsis + p.name} className={cn('gm-pod__col mo-step', r === 1 && 'is-first')} style={stag(r === 1 ? 3 : r === 2 ? 2 : 0)}>
                {r === 1 && <span className="cx-star">Game ball</span>}
                <SpriteOf p={p} g={g} size="m" celebrate={r === 1 || winner === p.side} />
                <div className="nsx-step gm-pod__step" style={{ minHeight: [92, 118, 84][r - 1], ...clubVars(abbr) }}>
                  <span className="gm-pod__rank">{r}</span>
                  <NameStrip p={p} g={g} link={link} beside className="gm-pod__name" />
                  <span className="gm-pod__team"><TeamLogo team={abbr} decorative className="h-3.5 w-3.5" /> {abbrOf(abbr)} · {p.pos}</span>
                  <span className="gm-pod__line">{lineOf(p)}</span>
                </div>
              </li>
            );
          })}
        </Reveal>
      </PodiumStage>
      {kick && <p className="gm-kick"><NamedProse text={kick} g={g} link={link} /></p>}
    </>
  );
};

/* ---------------- rosters ---------------- */

const shortLine = (p: GamePlayer, unit: Unit['def']['id']): string => {
  const s = p.s;
  switch (unit) {
    case 'qb': return v(s, 'attempts') ? `${v(s, 'completions')}/${v(s, 'attempts')} · ${v(s, 'passing_yards')}` : snaps(p) ? `${snaps(p)} snaps` : '';
    case 'bf': return v(s, 'carries') ? `${v(s, 'carries')} car · ${v(s, 'rushing_yards')}` : v(s, 'receptions') ? `${v(s, 'receptions')} rec · ${v(s, 'receiving_yards')}` : snaps(p) ? `${snaps(p)} snaps` : '';
    case 'rec': return v(s, 'targets') || v(s, 'receptions') ? `${v(s, 'receptions')}/${v(s, 'targets')} · ${v(s, 'receiving_yards')}` : snaps(p) ? `${snaps(p)} snaps` : '';
    case 'ol': return snaps(p) ? `${snaps(p)} snaps` : v(s, 'penalties') ? `${v(s, 'penalties')} pen` : '';
    case 'st': return v(s, 'fg_att') || v(s, 'pat_att') ? `${v(s, 'fg_made')}/${v(s, 'fg_att')} FG · ${v(s, 'pat_made')}/${v(s, 'pat_att')} XP` : v(s, 'pt_att') ? `${v(s, 'pt_att')} punts` : v(s, 'punt_returns') || v(s, 'kickoff_returns') ? `${v(s, 'punt_returns') + v(s, 'kickoff_returns')} ret` : '';
    default: return [tackles(s) ? `${tackles(s)} tkl` : '', v(s, 'def_sacks') ? `${v(s, 'def_sacks')} sck` : '', v(s, 'def_interceptions') ? `${v(s, 'def_interceptions')} INT` : ''].filter(Boolean).join(' · ') || (snaps(p) ? `${snaps(p)} snaps` : '');
  }
};

const Figure = ({ p, g, unit, link }: { p: GamePlayer; g: GameDetail; unit: Unit['def']['id']; link: Linker }) => {
  const abbr = p.side === 0 ? g.away : g.home;
  const href = link(p);
  const keyOf = useSpriteKey();
  const last = surnameOf(p.name);
  const hot = impact(p.s) >= 8 || v(p.s, 'fantasy_points_ppr') >= 15;
  const text = (
    <>
      <span className="gm-fig__pos">{p.pos || '—'}</span>
      <span className="gm-fig__name">{last}</span>
      <span className="gm-fig__line">{shortLine(p, unit) || ' '}</span>
    </>
  );
  const cls = cn('gm-fig', hot && 'is-hot', href && 'has-link');
  // the sprite opens his quick look; the rest of the figure still opens his card (a link stretched under the sprite)
  return (
    <div className={cls} {...peekKeyProps(href)} title={href ? undefined : `${displayName(p.name)}, ${p.pos}`}>
      <span className="gm-fig__stage">
        <SpriteHit k={keyOf(p.name, p.pos)} name={p.name} passive={!!href}>
          <GameSprite player={{ name: p.name, position: sitePos(p.pos), team: abbr, bannerTeam: abbr }} team={abbr} season={g.season} size="s" hoverName />
        </SpriteHit>
      </span>
      {href ? <a {...cardLink(href)} className="gm-fig__a" title={`${displayName(p.name)}, ${p.pos}: open card`}>{text}</a> : text}
    </div>
  );
};

const Roster = ({ g, side, link }: { g: GameDetail; side: Side; link: Linker }) => {
  const abbr = side === 0 ? g.away : g.home;
  const units = useMemo(() => unitsOf(g, side), [g, side]);
  const total = units.reduce((n, u) => n + u.players.length, 0);
  const snapped = hasSnaps(g);
  return (
    <div className="gm-roster" style={{ ['--tc' as string]: hslOf(abbr) }}>
      <div className="gm-roster__head">
        <TeamLogo team={abbr} decorative className="h-8 w-8" />
        <div className="min-w-0">
          <p className="truncate font-display text-lg font-bold uppercase leading-none">{findNFLTeam(abbr)?.fullName ?? abbr}</p>
          <p className="text-[11px] text-muted-foreground">{total} players {snapped ? 'on the field (snap counts)' : 'with a recorded stat'} · {g.season} kit</p>
        </div>
      </div>
      {units.map((u) => {
        const shown = u.players.slice(0, Math.max(u.def.show, 1));
        const rest = u.players.slice(shown.length);
        return (
          <div key={u.def.id} className="gm-unit" data-side={u.def.side}>
            <p className="gm-unit__label">{u.def.label} <b>{u.players.length}</b></p>
            <InView className="gm-unit__turf" minH={110}>
              <div className="gm-unit__row">
                {shown.map((p) => <Figure key={p.gsis + p.name} p={p} g={g} unit={u.def.id} link={link} />)}
              </div>
            </InView>
            {rest.length > 0 && (
              <p className="gm-unit__rest">
                <span>Also played:</span>{' '}
                {rest.map((p, i) => {
                  const href = link(p);
                  const t = `${displayName(p.name)}${shortLine(p, u.def.id) ? ` (${shortLine(p, u.def.id)})` : ''}`;
                  return <span key={p.gsis + p.name}>{href ? <a {...cardLink(href)}>{t}</a> : t}{i < rest.length - 1 ? ', ' : ''}</span>;
                })}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
};

/* ---------------- tables ---------------- */

interface Col {
  h: string;
  title?: string;
  get: (s: Stat) => number | undefined;
  dec?: number;
  fmt?: (s: Stat) => string;
}
const has = (k: string) => (s: Stat) => (k in s ? s[k] : undefined);
const nz = (s: Stat, ...ks: string[]) => ks.some((k) => (s[k] ?? 0) !== 0);

/** Fantasy points for the game (the Fantasy hub's default, PPR), one figure a player from every line he has. */
const FP_TITLE = 'Fantasy points, PPR';
const FP_CATS = new Set(['pass', 'rush', 'rec', 'kick']);
const fpOf = (p: GamePlayer) => rowPoints(p.s as Record<string, number | string | null>, SCORING.ppr);
const fpTxt = (p: GamePlayer) => {
  const x = Math.round(fpOf(p) * 10) / 10;
  return x === 0 ? '' : x.toFixed(1);
};

const BOX: { id: string; title: string; test: (s: Stat) => boolean; sort: (s: Stat) => number; cols: Col[] }[] = [
  { id: 'pass', title: 'Passing', test: (s) => nz(s, 'attempts'), sort: (s) => v(s, 'passing_yards'), cols: [
    { h: 'C/A', get: has('completions'), fmt: (s) => `${v(s, 'completions')}/${v(s, 'attempts')}` }, { h: 'YDS', get: has('passing_yards') }, { h: 'TD', get: has('passing_tds') }, { h: 'INT', get: has('passing_interceptions') },
    { h: 'SK', title: 'Sacks taken', get: has('sacks_suffered') }, { h: 'AIR', title: 'Air yards', get: has('passing_air_yards') }, { h: 'YAC', get: has('passing_yards_after_catch') }, { h: '1D', get: has('passing_first_downs') },
    { h: 'EPA', get: has('passing_epa'), dec: 1 }, { h: 'CPOE', get: has('passing_cpoe'), dec: 1 }, { h: 'PPR', title: 'Fantasy points (PPR)', get: has('fantasy_points_ppr'), dec: 1 } ] },
  { id: 'rush', title: 'Rushing', test: (s) => nz(s, 'carries'), sort: (s) => v(s, 'rushing_yards'), cols: [
    { h: 'CAR', get: has('carries') }, { h: 'YDS', get: has('rushing_yards') }, { h: 'AVG', get: (s) => (v(s, 'carries') ? v(s, 'rushing_yards') / v(s, 'carries') : undefined), dec: 1 }, { h: 'TD', get: has('rushing_tds') },
    { h: '1D', get: has('rushing_first_downs') }, { h: 'EPA', get: has('rushing_epa'), dec: 1 }, { h: 'FUM', title: 'Fumbles lost', get: has('fumbles_lost_total') } ] },
  { id: 'rec', title: 'Receiving', test: (s) => nz(s, 'targets', 'receptions'), sort: (s) => v(s, 'receiving_yards'), cols: [
    { h: 'REC', get: has('receptions'), fmt: (s) => `${v(s, 'receptions')}/${v(s, 'targets')}` }, { h: 'YDS', get: has('receiving_yards') }, { h: 'TD', get: has('receiving_tds') }, { h: 'AIR', title: 'Air yards', get: has('receiving_air_yards') },
    { h: 'YAC', get: has('receiving_yards_after_catch') }, { h: '1D', get: has('receiving_first_downs') }, { h: 'EPA', get: has('receiving_epa'), dec: 1 } ] },
  { id: 'def', title: 'Defense', test: (s) => impact(s) > 0, sort: (s) => impact(s), cols: [
    { h: 'TKL', title: 'Tackles (solo + assists)', get: (s) => tackles(s) }, { h: 'SOLO', get: has('def_tackles_solo') }, { h: 'TFL', get: has('def_tackles_for_loss') }, { h: 'SCK', get: has('def_sacks'), dec: 1 }, { h: 'QBH', title: 'QB hits', get: has('def_qb_hits') },
    { h: 'INT', get: has('def_interceptions') }, { h: 'PD', title: 'Passes defended', get: has('def_pass_defended') }, { h: 'FF', get: has('def_fumbles_forced') }, { h: 'FR', get: has('fumble_recovery_opp') }, { h: 'TD', get: has('def_tds') } ] },
  { id: 'kick', title: 'Kicking, punting and returns', test: (s) => nz(s, 'fg_att', 'pat_att', 'pt_att', 'punt_returns', 'kickoff_returns'), sort: (s) => kick(s), cols: [
    { h: 'FG', get: has('fg_att'), fmt: (s) => (v(s, 'fg_att') ? `${v(s, 'fg_made')}/${v(s, 'fg_att')}` : '') }, { h: 'LNG', get: has('fg_long') }, { h: 'XP', get: has('pat_att'), fmt: (s) => (v(s, 'pat_att') ? `${v(s, 'pat_made')}/${v(s, 'pat_att')}` : '') },
    { h: 'PUNTS', get: has('pt_att') }, { h: 'P YDS', get: has('pt_yards') }, { h: 'PR', title: 'Punt returns / yards', get: has('punt_returns'), fmt: (s) => (v(s, 'punt_returns') ? `${v(s, 'punt_returns')}/${v(s, 'punt_return_yards')}` : '') },
    { h: 'KR', title: 'Kick returns / yards', get: has('kickoff_returns'), fmt: (s) => (v(s, 'kickoff_returns') ? `${v(s, 'kickoff_returns')}/${v(s, 'kickoff_return_yards')}` : '') } ] },
];
function kick(s: Stat) {
  return 3 * v(s, 'fg_made') + v(s, 'pat_made') + v(s, 'pt_att') * 0.1;
}

const ADV: { id: string; title: string; note: string; src: string; test: (s: Stat) => boolean; sort: (s: Stat) => number; cols: Col[] }[] = [
  { id: 'a-pass', title: 'Quarterbacks under pressure', src: 'PFR + NGS', note: 'Pressures, hurries, hits and blitzes faced; bad throws; time to throw and aggressiveness (Next Gen).', test: (s) => nz(s, 'attempts') && nz(s, 'times_pressured', 'times_blitzed', 'avg_time_to_throw', 'passing_bad_throws'), sort: (s) => v(s, 'attempts'), cols: [
    { h: 'PRESS', title: 'Times pressured', get: has('times_pressured') }, { h: 'HURRY', get: has('times_hurried') }, { h: 'HIT', get: has('times_hit') }, { h: 'BLITZ', title: 'Times blitzed', get: has('times_blitzed') },
    { h: 'BAD', title: 'Bad throws', get: has('passing_bad_throws') }, { h: 'DROPS', title: 'Drops by his receivers', get: has('passing_drops') },
    { h: 'TTT', title: 'Average time to throw (sec)', get: has('avg_time_to_throw'), dec: 2 }, { h: 'AGG', title: 'Aggressiveness: share of throws into tight windows', get: has('aggressiveness'), dec: 1 }, { h: 'IAY', title: 'Average intended air yards', get: has('avg_intended_air_yards'), dec: 1 } ] },
  { id: 'a-rush', title: 'The ground game', src: 'PFR + NGS', note: 'Yards before and after contact, broken tackles, rush yards over expected and the share of carries into eight defenders (Next Gen).', test: (s) => nz(s, 'carries') && nz(s, 'rushing_yards_before_contact', 'rushing_yards_after_contact', 'rushing_broken_tackles', 'efficiency'), sort: (s) => v(s, 'carries'), cols: [
    { h: 'CAR', get: has('carries') }, { h: 'YBC', title: 'Yards before contact', get: has('rushing_yards_before_contact') }, { h: 'YAC', title: 'Yards after contact', get: has('rushing_yards_after_contact') }, { h: 'BTK', title: 'Broken tackles', get: has('rushing_broken_tackles') },
    { h: 'RYOE', title: 'Rush yards over expected (NGS)', get: has('rush_yards_over_expected'), dec: 1 }, { h: '8+', title: 'Share of carries against 8 or more defenders (NGS)', get: has('percent_attempts_gte_eight_defenders'), dec: 0 }, { h: 'EFF', title: 'Efficiency (NGS)', get: has('efficiency'), dec: 2 } ] },
  { id: 'a-rec', title: 'Receivers: drops, contact and separation', src: 'PFR + NGS', note: 'Drops and broken tackles after the catch (PFR); cushion, separation and yards after catch above expected (Next Gen).', test: (s) => nz(s, 'targets') && nz(s, 'receiving_drop', 'receiving_broken_tackles', 'avg_separation', 'avg_cushion'), sort: (s) => v(s, 'targets'), cols: [
    { h: 'TGT', get: has('targets') }, { h: 'DROP', get: has('receiving_drop') }, { h: 'BTK', title: 'Broken tackles', get: has('receiving_broken_tackles') },
    { h: 'SEP', title: 'Average separation (yds, NGS)', get: has('avg_separation'), dec: 1 }, { h: 'CUSH', title: 'Average cushion (yds, NGS)', get: has('avg_cushion'), dec: 1 }, { h: 'YAC+', title: 'Yards after catch above expected (NGS)', get: has('avg_yac_above_expectation'), dec: 1 } ] },
  { id: 'a-def', title: 'Pass rush and coverage', src: 'PFR', note: 'Pressures, hurries and blitzes; as a cover man: targets, catches and yards allowed, passer rating when targeted; missed tackles.', test: (s) => nz(s, 'def_pressures', 'def_targets', 'def_missed_tackles', 'def_times_blitzed'), sort: (s) => v(s, 'def_targets') * 3 + v(s, 'def_pressures') * 2 + tackles(s), cols: [
    { h: 'PRESS', title: 'Pressures', get: has('def_pressures') }, { h: 'HURRY', get: has('def_times_hurried') }, { h: 'BLITZ', get: has('def_times_blitzed') },
    { h: 'TGT', title: 'Targets in his coverage', get: has('def_targets') }, { h: 'CMP', title: 'Completions allowed', get: has('def_completions_allowed') }, { h: 'YDS', title: 'Yards allowed', get: has('def_yards_allowed') }, { h: 'RTG', title: 'Passer rating allowed', get: has('def_passer_rating_allowed'), dec: 1 }, { h: 'MT', title: 'Missed tackles', get: has('def_missed_tackles') } ] },
];

const StatTable = ({ title, rows, cols, g, link, tag, fp }: { title: string; rows: GamePlayer[]; cols: Col[]; g: GameDetail; link: Linker; tag?: string; fp?: boolean }) => {
  const shown = cols.filter((c) => !(fp && c.h === 'PPR') && rows.some((p) => (c.get(p.s) ?? 0) !== 0));
  if (!shown.length || !rows.length) return null;
  return (
    <div className="gm-tbl">
      <p className="gm-tbl__t">{title}{tag && <i>{tag}</i>}</p>
      <div className="gm-tbl__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" className="text-left">Player</th>
              {shown.map((c) => <th key={c.h} scope="col" title={c.title}>{c.h}</th>)}
              {fp && <th scope="col" className="fp" title={FP_TITLE}>FPTS</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const href = link(p);
              return (
                <tr key={p.gsis + p.name}>
                  <th scope="row">
                    {href ? <a {...cardLink(href)}>{displayName(p.name)}</a> : p.name}
                    <small>{p.pos}</small>
                  </th>
                  {shown.map((c) => {
                    const val = c.get(p.s);
                    const txt = c.fmt ? c.fmt(p.s) : val === undefined || val === 0 ? '' : fx(val, c.dec);
                    return <td key={c.h} className={txt ? '' : 'is-empty'}>{txt || '·'}</td>;
                  })}
                  {fp && <td className={cn('fp', !fpTxt(p) && 'is-empty')} title={FP_TITLE}>{fpTxt(p) || '·'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ---------------- box score: one compact table a category, both clubs (UX audit 5.3 A) ---------------- */

const BOX_COLS: Record<string, string[]> = {
  pass: ['C/A', 'YDS', 'TD', 'INT', 'SK'],
  rush: ['CAR', 'YDS', 'AVG', 'TD', 'FUM'],
  rec: ['REC', 'YDS', 'TD', 'YAC'],
  def: ['TKL', 'SCK', 'TFL', 'INT', 'PD', 'FF'],
  kick: ['FG', 'XP', 'PUNTS', 'P YDS', 'PR', 'KR'],
};
const BOX_TITLE: Record<string, string> = { pass: 'Passing', rush: 'Rushing', rec: 'Receiving', def: 'Defense', kick: 'Kicking' };
const BOX_SHOW = 8;

const BoxCat = ({ id, rows, cols, g, link }: { id: string; rows: GamePlayer[]; cols: Col[]; g: GameDetail; link: Linker }) => {
  const [all, setAll] = useState(false);
  const shown = cols.filter((c) => rows.some((p) => (c.get(p.s) ?? 0) !== 0));
  if (!shown.length) return null;
  const list = all ? rows : rows.slice(0, BOX_SHOW);
  const short = (n: string) => {
    const full = displayName(n);
    const last = surnameOf(n);
    return full === last ? full : `${full.charAt(0)}. ${last}`;
  };
  return (
    <div className="gb" data-cat={id}>
      <p className="gb__t">{BOX_TITLE[id]}<i>{rows.length}</i></p>
      <div className="gb__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" className="gb__n">Player</th>
              {shown.map((c) => <th key={c.h} scope="col" title={c.title}>{c.h}</th>)}
              {FP_CATS.has(id) && <th scope="col" className="fp" title={FP_TITLE}>FPTS</th>}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.gsis + p.name}>
                <th scope="row" className="gb__n"><NameStrip p={p} g={g} link={link} className="gb__strip">{short(p.name)}</NameStrip></th>
                {shown.map((c) => {
                  const val = c.get(p.s);
                  const txt = c.fmt ? c.fmt(p.s) : val === undefined || val === 0 ? '' : fx(val, c.dec);
                  return <td key={c.h} className={txt ? '' : 'is-empty'}>{txt || '·'}</td>;
                })}
                {FP_CATS.has(id) && <td className={cn('fp', !fpTxt(p) && 'is-empty')} title={FP_TITLE}>{fpTxt(p) || '·'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > BOX_SHOW && (
        <button type="button" className="gb__more" onClick={() => setAll(!all)}>{all ? 'Top 8 only' : `All ${rows.length}`}</button>
      )}
    </div>
  );
};

const BoxScore = ({ g, link }: { g: GameDetail; link: Linker }) => {
  const cats = BOX.map((d) => ({
    d,
    rows: g.players.filter((p) => d.test(p.s)).sort((a, b) => d.sort(b.s) - d.sort(a.s) || a.name.localeCompare(b.name)),
    cols: BOX_COLS[d.id].map((h) => d.cols.find((c) => c.h === h)).filter(Boolean) as Col[],
  })).filter((c) => c.rows.length);
  if (!cats.length) return <p className="text-sm text-muted-foreground">No player lines recorded for this game.</p>;
  return <div className="gb-list">{cats.map(({ d, rows, cols }) => <BoxCat key={d.id} id={d.id} rows={rows} cols={cols} g={g} link={link} />)}</div>;
};

const TeamTables = ({ g, side, link, kind }: { g: GameDetail; side: Side; link: Linker; kind: 'box' | 'adv' }) => {
  const abbr = side === 0 ? g.away : g.home;
  const mine = g.players.filter((p) => p.side === side);
  const defs = kind === 'box' ? BOX : ADV;
  const tables = defs
    .map((d) => ({ d, rows: mine.filter((p) => d.test(p.s)).sort((a, b) => d.sort(b.s) - d.sort(a.s) || a.name.localeCompare(b.name)) }))
    .filter((t) => t.rows.length);
  return (
    <div className="gm-team-tables" style={{ ['--tc' as string]: hslOf(abbr) }}>
      <p className="gm-team-tag"><TeamLogo team={abbr} decorative className="h-5 w-5" /> {findNFLTeam(abbr)?.fullName ?? abbr}</p>
      {tables.length ? tables.map(({ d, rows }) => <StatTable key={d.id} title={d.title} rows={rows} cols={d.cols} g={g} link={link} tag={(d as { src?: string }).src} fp={kind === 'box' && FP_CATS.has(d.id)} />) : <p className="text-sm text-muted-foreground">Nothing recorded for this club.</p>}
    </div>
  );
};

/* ---------------- snap counts ---------------- */

const SnapBars = ({ g, side, link }: { g: GameDetail; side: Side; link: Linker }) => {
  const abbr = side === 0 ? g.away : g.home;
  const mine = g.players.filter((p) => p.side === side);
  const off = mine.filter((p) => v(p.s, 'offense_snaps') > 0).sort((a, b) => v(b.s, 'offense_snaps') - v(a.s, 'offense_snaps'));
  const def = mine.filter((p) => v(p.s, 'defense_snaps') > 0).sort((a, b) => v(b.s, 'defense_snaps') - v(a.s, 'defense_snaps'));
  const mo = Math.max(1, off[0] ? v(off[0].s, 'offense_snaps') : 1);
  const md = Math.max(1, def[0] ? v(def[0].s, 'defense_snaps') : 1);
  const col = (rows: GamePlayer[], key: string, max: number, label: string) => (
    <div>
      <p className="gm-tbl__t">{label}<i>{rows.length ? `${max} snaps` : ''}</i></p>
      <Reveal as="ul" className="gm-snaps">
        {rows.slice(0, 16).map((p, i) => {
          const n = v(p.s, key);
          const href = link(p);
          return (
            <li key={p.gsis + p.name} className="mo-rise" style={stag(i)}>
              <span className="gm-snaps__n">{href ? <a {...cardLink(href)}>{displayName(p.name)}</a> : p.name}<small>{p.pos}</small></span>
              <span className="gm-snaps__bar"><i className="mo-grow" style={{ width: `${(n / max) * 100}%`, ['--i' as string]: i }} /></span>
              <span className="gm-snaps__v">{n}<small>{Math.round((n / max) * 100)}%</small></span>
            </li>
          );
        })}
      </Reveal>
    </div>
  );
  return (
    <div className="gm-team-tables" style={{ ['--tc' as string]: hslOf(abbr) }}>
      <p className="gm-team-tag"><TeamLogo team={abbr} decorative className="h-5 w-5" /> {findNFLTeam(abbr)?.fullName ?? abbr}</p>
      <div className="grid gap-4 md:grid-cols-2">
        {col(off, 'offense_snaps', mo, 'Offense')}
        {col(def, 'defense_snaps', md, 'Defense')}
      </div>
    </div>
  );
};

/* ---------------- page ---------------- */

const SideTabs = ({ g, side, onSide }: { g: GameDetail; side: Side; onSide: (s: Side) => void }) => (
  <div role="group" aria-label="Club" className="gm-sidetabs">
    {([0, 1] as Side[]).map((s) => {
      const a = s === 0 ? g.away : g.home;
      return (
        <button key={s} type="button" aria-pressed={side === s} onClick={() => onSide(s)} style={{ ['--tc' as string]: hslOf(a) }}>
          <TeamLogo team={a} decorative className="h-5 w-5" /> {abbrOf(a)}
        </button>
      );
    })}
  </div>
);

const Missing = ({ g }: { g: GameDetail }) => {
  const items = missingFor(g);
  if (!items.length) return null;
  return (
    <aside className="gm-missing" aria-label="What this game's data does not have">
      <p className="font-pixel text-[9px] uppercase tracking-widest text-[hsl(var(--gold))]">Not in this game&rsquo;s data</p>
      <ul>
        {items.map((m) => <li key={m.id}><b>{m.label}.</b> {m.note}</li>)}
      </ul>
    </aside>
  );
};

/* ---------------- Super Bowl ---------------- */

const CONFETTI = Array.from({ length: 46 }, (_, i) => ({ x: (i * 37) % 100, d: (i * 13) % 17 / 10, t: 3.2 + ((i * 7) % 9) / 3, r: (i * 53) % 90, k: i % 3 }));

const Confetti = ({ club }: { club: string }) => {
  const t = findNFLTeam(club);
  const cols = [t ? `hsl(${t.primaryColor})` : '#f5c542', t ? `hsl(${t.secondaryColor})` : '#fff', '#ffd54a'];
  return (
    <div className="gm-confetti" aria-hidden>
      {CONFETTI.map((c, i) => <i key={i} style={{ left: `${c.x}%`, top: `${(c.x * 7) % 60}%`, background: cols[c.k], animationDelay: `${-c.d}s`, animationDuration: `${c.t}s`, transform: `rotate(${c.r}deg)` }} />)}
    </div>
  );
};

const SuperBowlBanner = ({ g }: { g: GameDetail }) => {
  const w = winnerOf(g);
  const champ = w === null ? g.home : w === 0 ? g.away : g.home;
  const t = findNFLTeam(champ);
  return (
    <div className="gm-sbban">
      <Marquee
        className="gm-sbban__m"
        kicker={`${g.season} season finale`}
        title={`Super Bowl ${roman(superBowlNumber(g.season))}`}
        right={w !== null ? <span className="gm-sbban__champ"><PixelCup band={t?.primaryColor ?? '43 100% 62%'} className="gm-sbban__cup" /><ClubBadge club={champ} size="sm" /></span> : undefined}
      />
      {w !== null && <Confetti club={champ} />}
    </div>
  );
};

/** The champions' three best on a podium under the cup. */
const Champions = ({ g, link }: { g: GameDetail; link: Linker }) => {
  const w = winnerOf(g);
  if (w === null) return null;
  const champ = w === 0 ? g.away : g.home;
  const t = findNFLTeam(champ);
  return (
    <Section g={g} id="gm-champs" icon={Trophy} title={`${teamName(champ)}: world champions`} kicker="The title team's stars">
      <div className="gm-champs">
        <span className="gm-champs__cup"><PixelCup band={t?.primaryColor ?? '43 100% 62%'} spark={1} className="gm-champs__svg" /></span>
        <div className="gm-champs__pod"><GamePodium g={g} link={link} champions={w} /></div>
      </div>
    </Section>
  );
};

const GameView = ({ g }: { g: GameDetail }) => {
  const { getAllPlayers } = useLeague();
  // nflverse lines carry no suffix ("James Cook"); the sheet does ("James Cook III"): exact key first, else the one suffixed match
  const pool = useMemo(() => {
    const m = new Map<string, string | null>();
    getAllPlayers().forEach((p) => {
      const k = `${p.position}:${displayName(p.name)}`;
      m.set(k, k);
      // a two-way player's other side is listed in the box score at that position (Travis Hunter at CB): same card
      const tw = twoWayOf(p.position, p.name);
      if (tw && !m.has(`${tw.p}:${displayName(p.name)}`)) m.set(`${tw.p}:${displayName(p.name)}`, k);
      const b = stripKeySuffix(k);
      if (b !== k && !m.has(b)) m.set(b, k);
      else if (b !== k && m.get(b) !== k) m.set(b, null);
    });
    return m;
  }, [getAllPlayers]);
  const link: Linker = (p) => {
    // an ESPN line (live, or a final the data hasn't caught up with) carries the site key when espn_ids.json knows him
    const espn = p.gsis.startsWith('espn:') ? p.gsis.slice(5) : '';
    if (/^[A-Z]+:/.test(espn) && pool.has(espn)) return pool.get(espn) ?? null;
    if (!hasCardPos(p.pos)) return null;
    const full = `${sitePos(p.pos)}:${displayName(p.name)}`;
    // and the other way: the game line carries a suffix the sheet doesn't ("Deebo Samuel Sr.")
    const key = pool.get(full) ?? pool.get(stripKeySuffix(full));
    return key ?? null;
  };
  const [side, setSide] = useState<Side>(winnerOf(g) === 0 ? 0 : 1);
  const done = played(g);
  // in progress right now (ESPN's feed): the live view stands in for the stadium header, the pre-game sections stay below it
  const { live, ended } = useLiveForGame(g, done);
  // where to watch: for a game to come or on now, inside the header (live, under the live view)
  const watchAll = useWatch(g);
  const watch = !done && !ended ? watchAll : null;
  // over on ESPN, not yet in the data: the header shows the final score until the refresh brings the box score
  // Player stats: the box score's lines; live, the live view's own summary poll (the live layer's copy until it lands)
  const prov = useLiveSlice('games');
  const liveSrc = live ? (live.detail?.players ?? prov.find((x) => x.gameId === g.id && x.state === 'in')?.players ?? null) : null;
  const statPlayers = useMemo<GamePlayer[]>(
    () => (done ? g.players : (liveSrc ?? []).map((x) => {
      const p: GamePlayer = { name: x.name, gsis: `espn:${x.key ?? x.name}`, pos: x.pos, side: x.side, s: x.s };
      // no site key (espn_ids.json not read yet, or a newcomer): his position from his lines, so the name can still find his card
      if (!p.pos) p.pos = x.s.pt_att && !x.s.fg_att ? 'P' : INFER_POS[unitOf(p)];
      return p;
    })),
    [done, g.players, liveSrc],
  );
  const [jumpTo, setJumpTo] = useState<JumpTo | null>(null);
  const jumpCtx = useMemo<PlayerJump | null>(
    () => (statPlayers.length ? { players: statPlayers, clubs: [g.away, g.home], jump: (id) => setJumpTo((j) => ({ id, n: (j?.n ?? 0) + 1 })) } : null),
    [statPlayers, g.away, g.home],
  );
  const liveScores: [number, number] | null = live ? [live.lg.away.score, live.lg.home.score] : done ? [g.awayScore!, g.homeScore!] : null;
  const statsSection = statPlayers.length > 0 && (
    <Section g={g} id="gm-pstats" icon={Users} title="Player stats" kicker={live ? 'Live · every player' : 'Every player'}>
      <GameStats g={g} players={statPlayers} link={link} live={!!live} scores={liveScores} focus={jumpTo} />
    </Section>
  );
  const head = useMemo(() => (ended ? { ...g, awayScore: ended.away, homeScore: ended.home, ot: ended.ot } : g), [g, ended?.away, ended?.home, ended?.ot]);
  const sb = g.type === 'SB' && done;
  const advOk = hasPfr(g) || hasNgs(g);
  const snapOk = hasSnaps(g);
  const away = teamName(g.away);
  const home = teamName(g.home);

  const [matchupPick, setMatchup] = useState<'eff' | 'ground' | 'air' | 'rush' | 'fan' | 'st'>('eff');
  const mTabs = useMemo(() => matchupTabs(g), [g]);
  const matchup = mTabs.some((t) => t.value === matchupPick) ? matchupPick : mTabs[0]?.value ?? 'eff';
  const [deep, setDeep] = useState<'box' | 'rosters' | 'adv' | 'snaps' | 'coaches' | null>(null);
  const { navigate } = useHubRoute();
  const phone = usePhone();
  const { asOf, games: layerGames } = useLiveLayer();
  // opened from Season (or another page): "Season" leads back there (UX audit 4.2 A)
  const from = gameOrigin(g.id);
  const fromLabel = from === 'season' ? 'Season' : from === 'fantasy' ? 'Fantasy' : from === 'news' ? 'News' : from === 'games' ? 'Arcade' : null;
  const back = () => {
    if (canGoBackInApp()) window.history.back();
    else if (from) navigate({ tab: from });
    else navigate({ tab: 'career', sub: 'teams' });
  };
  // Phones: swipe right goes back, like the Deep Dive (to the page that opened the game, else Teams)
  const { ref: swipeRef, hint: swipeHint } = usePageSwipeBack<HTMLDivElement>({ tab: 'career', sub: 'teams' }, canGoBackInApp() ? 'Back' : 'Teams');
  // one shared reveal: the first screenful cascades in top to bottom, the rest rises (and its bars fill) as it scrolls in
  const autoReveal = useAutoReveal<HTMLDivElement>();
  // first time this game is opened in a session: its stage, scoreboard and squads play an arrival (src/hooks/arrive.css)
  const arrive = useArrive<HTMLDivElement>();
  const setRoot = useCallback((el: HTMLDivElement | null) => {
    (swipeRef as unknown as { current: HTMLDivElement | null }).current = el;
    autoReveal(el);
    arrive(el);
  }, [swipeRef, autoReveal, arrive]);
  const tabs = [
    { id: 'box' as const, label: 'Full box score', sub: 'every player', icon: ScrollText, on: g.players.length > 0 },
    { id: 'rosters' as const, label: 'Rosters', sub: snapOk ? 'everyone who took a snap' : 'everyone with a stat', icon: Users, on: g.players.length > 0 },
    { id: 'adv' as const, label: 'Advanced stats', sub: 'pressures, separation', icon: Sparkles, on: advOk },
    { id: 'snaps' as const, label: 'Snap counts', sub: '', icon: Shield, on: snapOk },
    { id: 'coaches' as const, label: 'Coaches', sub: [g.awayCoach, g.homeCoach].filter(Boolean).join(' · '), icon: Swords, on: !!(g.awayCoach || g.homeCoach) },
  ].filter((t) => t.on);
  // Tap to page (owner: "small delay in clicking the team and it opening up the game view"): the header paints on the first
  // frame and the body (recap down to More games, most of the page's ~1,300 elements) mounts on the next one, so the open
  // is two short frames instead of one long one. A Back mounts it all at once, so the scroll it restores has the full page.
  const [body, setBody] = useState(() => lastNavKind() === 'pop');
  useEffect(() => {
    if (body) return;
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => startTransition(() => setBody(true)));
    });
    return () => cancelAnimationFrame(raf);
  }, [body]);
  const pair = (render: (s: Side) => ReactNode) => (
    <>
      <SideTabs g={g} side={side} onSide={setSide} />
      <div className="gm-pair">{([0, 1] as Side[]).map((s) => <div key={s} className="gm-team" data-active={side === s}>{render(s)}</div>)}</div>
    </>
  );

  return (
    <PlayerJumpProvider value={jumpCtx}>
    <div ref={setRoot} className="container gm space-y-7 py-5 sm:py-7">
      {swipeHint}
      <nav aria-label="Game navigation" className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" data-gm-back className="gm-back gm-back--main" onClick={back}><ArrowLeft className="h-4 w-4" aria-hidden /> {fromLabel ?? (canGoBackInApp() ? 'Back' : 'Teams')}</button>
        {/* from the Season page the first chip already goes there: one button, not two that look alike (UX audit GAME-8) */}
        {from !== 'season' && <a href={`#season?y=${g.season}`} className="gm-back">{g.season} season</a>}
        {!(phone && !live) && <span className="gm-kicker">{kickerOf(g)}</span>}
        {/* QA pass 4, GAME-2: the score is the copy this browser kept (ESPN unreachable) */}
        {asOf > 0 && layerGames.some((x) => x.gameId === g.id) && <span className="gm-kicker">Scores as of {fmtPT(asOf, { month: 'short', day: 'numeric' })}</span>}
      </nav>

      {sb && <SuperBowlBanner g={g} />}
      {live ? (
<>
        <Suspense fallback={<PixelLoader size="sm" label="Kickoff" what="the live game" minHeight="21rem" />}><LiveGameView g={g} live={live} kicker={g.type === 'REG' ? `Week ${g.week}` : roundLabel(g).replace(/^\d{4} /, '')} /></Suspense>
        <OffDefStrip g={g} />
        </>
      ) : (
        <>
          {phone ? <GameHead g={head} watch={watch} /> : done || ended ? <Stadium g={head} link={link} /> : <PreStadium g={g} link={link} watch={watch} />}
          <JumpBar label="Jump to a part of the game" items={JUMPS} />
          <OffDefStrip g={g} />
          {ended && <p className="gm-pending">Box score and player stats arrive within about two hours of the final whistle.</p>}
          {done && <GameInfo g={g} />}
        </>
      )}
      {!body ? <div aria-hidden style={{ minHeight: '100dvh' }} /> : <>
      {live && watch && <WatchLinks id="gm-watch" list={watch} />}
      {live && statsSection}

      {done ? (
        <>
          {recapOf(g).length > 0 && (
            <Section g={g} id="gm-recap" icon={ScrollText} title="How it was won" kicker="From the box score">
              <Recap g={g} link={link} />
            </Section>
          )}
          <div className="gm-duo">
            {g.players.length > 0 && (
              <Section g={g} id="gm-stars" icon={Trophy} title="Stars of the game" className="gm-duo__a">
                <GamePodium g={g} link={link} />
              </Section>
            )}
            {g.team && (
              <Section g={g} id="gm-tape" icon={Gauge} title="Move list" className="gm-duo__b">
                <Compare g={g} />
              </Section>
            )}
          </div>
          {sb && <Champions g={g} link={link} />}
          <CrowdDivider />
          <QbDuel g={g} link={link} />
          {mTabs.length > 0 && (
            <Section g={g} id="gm-matchup" icon={Gauge} title="Matchup stats" kicker="Efficiency, rushing, passing, defense, fantasy and kicking">
              <ArcadeToggle
                label="Matchup stats"
                value={matchup}
                onChange={(v) => setMatchup(v as typeof matchup)}
                options={mTabs}
              />
              <div key={matchup} className="mo-xfade">
                {matchup === 'eff' && <Efficiency g={g} />}
                {matchup === 'ground' && <GroundGame g={g} link={link} />}
                {matchup === 'air' && <AirAttack g={g} link={link} />}
                {matchup === 'rush' && <PassRush g={g} link={link} />}
                {matchup === 'fan' && <Fantasy g={g} link={link} />}
                {matchup === 'st' && <SpecialTeams g={g} />}
              </div>
            </Section>
          )}
          {g.players.length > 0 && <CrowdDivider />}
          {g.players.length > 0 && (
            <Section g={g} id="gm-pstats" icon={Users} title="Box score" kicker="Both clubs">
              <BoxScore g={g} link={link} />
            </Section>
          )}

          {tabs.length > 0 && (
            <section id="gm-deeper" aria-label="More of the game's data" className="space-y-3">
              <SectionHeader title="Dig deeper" kicker="Every player, every stat" />
              <div role="group" aria-label="Dig deeper" className="gm-deeper">
                {tabs.map((t) => (
                  <PixelChip key={t.id} pressed={deep === t.id} onClick={() => setDeep(deep === t.id ? null : t.id)} icon={<t.icon className="h-4 w-4" aria-hidden />}>
                    {t.label}{t.sub && <small>{t.sub}</small>}
                  </PixelChip>
                ))}
              </div>
              {deep === 'coaches' && (
                <div className="gm-coaches">
                  {([0, 1] as Side[]).map((s) => {
                    const abbr = s === 0 ? g.away : g.home;
                    const qb = s === 0 ? g.awayQb : g.homeQb;
                    return (
                      <p key={s} style={{ ['--tc' as string]: toneOf(abbr) }}>
                        <TeamLogo team={abbr} decorative className="h-6 w-6" />
                        <span><ClubStrip club={abbr} logo={false} size="sm" onClick={() => openClub(abbr)}>{teamName(abbr)}</ClubStrip>{' '}{[(s === 0 ? g.awayCoach : g.homeCoach) ? `Coach ${s === 0 ? g.awayCoach : g.homeCoach}` : null, qb ? `QB ${displayName(qb)}` : null, g.rest[s] !== undefined ? `${g.rest[s]} days rest` : null].filter(Boolean).join(' · ')}</span>
                      </p>
                    );
                  })}
                  {g.referee && <p className="gm-coaches__ref">Referee {g.referee}</p>}
                </div>
              )}
              {deep === 'box' && pair((s) => <TeamTables g={g} side={s} link={link} kind="box" />)}
              {deep === 'rosters' && (
                <>
                  <p className="text-sm text-muted-foreground">
                    {snapOk ? 'Everyone on the field, by snaps' : <>Players with a stat line<InfoTip className="ml-1 align-middle">Snap counts begin in 2013, so linemen and players with no stat line are not listed.</InfoTip></>} · tap a player for his Deep Dive
                  </p>
                  {pair((s) => <Roster g={g} side={s} link={link} />)}
                </>
              )}
              {deep === 'adv' && (
                <>
                  <p className="font-pixel text-[9px] uppercase tracking-widest text-muted-foreground">{[hasPfr(g) ? 'Pro Football Reference' : '', hasNgs(g) ? 'Next Gen Stats' : ''].filter(Boolean).join(' · ')}</p>
                  {pair((s) => <TeamTables g={g} side={s} link={link} kind="adv" />)}
                </>
              )}
              {deep === 'snaps' && pair((s) => <SnapBars g={g} side={s} link={link} />)}
            </section>
          )}
        </>
      ) : (
        <Suspense fallback={<PixelLoader size="sm" label="Loading" what="the game preview" minHeight="50dvh" />}><PreGame g={g} /></Suspense>
      )}

      {done && <Missing g={g} />}

      <Suspense fallback={<div aria-hidden style={{ minHeight: '16rem' }} />}>
        <MoreGames g={g} />
      </Suspense>
      </>}
    </div>
    </PlayerJumpProvider>
  );
};

const GamePage = ({ gameId }: { gameId?: string }) => {
  const g = useGameDetail(gameId);
  useEffect(() => {
    if (g) document.title = `${teamName(g.away)} at ${teamName(g.home)} · ${roundLabel(g)}`;
  }, [g]);
  if (!gameId) {
    return (
      <div className="container py-16 text-center">
        <Swords className="mx-auto mb-3 h-12 w-12 text-[hsl(var(--gold))]" aria-hidden />
        <h1 className="font-display text-3xl font-bold uppercase">Pick a game</h1>
        <p className="mt-2 text-sm text-muted-foreground">Open any game from a Season page, a player's game log or the Super Bowl timeline on the Teams page.</p>
        <a href="#stats/teams" className="gm-back mt-4 inline-flex">Teams</a>
      </div>
    );
  }
  if (g === undefined) return <GameSkeleton id={gameId} />;
  if (g === null) {
    return (
      <div className="container py-16 text-center">
        <h1 className="font-display text-3xl font-bold uppercase">Game not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">No game has the id {gameId}. Games run from 1999 to the current season.</p>
        <a href="#season" className="gm-back mt-4 inline-flex">Season page</a>
      </div>
    );
  }
  return <GameView g={g} />;
};

export default GamePage;
