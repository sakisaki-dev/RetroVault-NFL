import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/timeline/TeamLogo';
import { ArcadeToggle, PixelChip, clubVars } from '@/components/arcade';
import { findNFLTeam } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { peekKeyProps } from '@/components/peek/peekProps';
import { openPlayerCard } from '@/utils/playerCardLink';
import { isReducedMotion } from '@/hooks/usePerfMode';
import type { GameDetail, GamePlayer, Stat } from '@/utils/nflGames';
import { liftForDarkBg } from '@/utils/teamColors';
import { NameStrip, SpriteOf, toneOf, type Linker } from './gameSections';
import { impact, kickScore, score, tackles, unitOf, v, type Side, type UnitId } from './gameModel';
import { pidOf } from './playerJump';
import './gameStats.css';

/**
 * The game page's Player stats: everyone with a line in this game, both clubs, each with his sprite, a club-colour name strip
 * (his card) and his line by role (passing, rushing, receiving, defense, kicking, punting, returns). A find box, a club
 * toggle and a role toggle narrow it; the play feed's names jump to a row. While the game is live the lines come from the
 * live view's own summary poll and a row that just moved glows once.
 */

type GroupId = 'pass' | 'rush' | 'rec' | 'def' | 'kick' | 'punt' | 'ret';
interface Cell { v: string; k: string; zero?: boolean }
interface Group { id: GroupId; label: string; cells: Cell[] }

const n1 = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const cell = (val: number | string, k: string): Cell => ({ v: typeof val === 'number' ? n1(val) : val, k, zero: val === 0 });

const GROUP: Record<GroupId, (s: Stat) => Group | null> = {
  pass: (s) => (v(s, 'attempts') > 0 ? { id: 'pass', label: 'Pass', cells: [cell(`${v(s, 'completions')}/${v(s, 'attempts')}`, 'C/ATT'), cell(v(s, 'passing_yards'), 'YDS'), cell(v(s, 'passing_tds'), 'TD'), cell(v(s, 'passing_interceptions'), 'INT'), ...(v(s, 'sacks_suffered') ? [cell(v(s, 'sacks_suffered'), 'SK')] : [])] } : null),
  rush: (s) => (v(s, 'carries') > 0 ? { id: 'rush', label: 'Rush', cells: [cell(v(s, 'carries'), 'CAR'), cell(v(s, 'rushing_yards'), 'YDS'), cell(v(s, 'rushing_tds'), 'TD')] } : null),
  rec: (s) => (v(s, 'receptions') > 0 || v(s, 'targets') > 0 ? { id: 'rec', label: 'Rec', cells: [cell(v(s, 'receptions'), 'REC'), cell(v(s, 'receiving_yards'), 'YDS'), cell(v(s, 'receiving_tds'), 'TD'), ...(v(s, 'targets') ? [cell(v(s, 'targets'), 'TGT')] : [])] } : null),
  def: (s) =>
    tackles(s) > 0 || impact(s) > 0
      ? { id: 'def', label: 'Def', cells: [cell(tackles(s), 'TKL'), cell(v(s, 'def_sacks'), 'SCK'), cell(v(s, 'def_interceptions'), 'INT'), ...(v(s, 'def_tackles_for_loss') ? [cell(v(s, 'def_tackles_for_loss'), 'TFL')] : []), ...(v(s, 'def_pass_defended') ? [cell(v(s, 'def_pass_defended'), 'PD')] : []), ...(v(s, 'def_fumbles_forced') ? [cell(v(s, 'def_fumbles_forced'), 'FF')] : []), ...(v(s, 'def_tds') ? [cell(v(s, 'def_tds'), 'TD')] : [])] }
      : null,
  kick: (s) => (v(s, 'fg_att') > 0 || v(s, 'pat_att') > 0 ? { id: 'kick', label: 'Kick', cells: [cell(`${v(s, 'fg_made')}/${v(s, 'fg_att')}`, 'FG'), cell(`${v(s, 'pat_made')}/${v(s, 'pat_att')}`, 'XP'), ...(v(s, 'fg_long') ? [cell(v(s, 'fg_long'), 'LNG')] : [])] } : null),
  punt: (s) => (v(s, 'pt_att') > 0 ? { id: 'punt', label: 'Punt', cells: [cell(v(s, 'pt_att'), 'P'), cell(v(s, 'pt_yards'), 'YDS'), cell(n1(Math.round((v(s, 'pt_yards') / v(s, 'pt_att')) * 10) / 10), 'AVG')] } : null),
  ret: (s) =>
    v(s, 'kickoff_returns') > 0 || v(s, 'punt_returns') > 0
      ? { id: 'ret', label: 'Ret', cells: [...(v(s, 'kickoff_returns') ? [cell(`${v(s, 'kickoff_returns')}-${v(s, 'kickoff_return_yards')}`, 'KR')] : []), ...(v(s, 'punt_returns') ? [cell(`${v(s, 'punt_returns')}-${v(s, 'punt_return_yards')}`, 'PR')] : []), ...(v(s, 'special_teams_tds') ? [cell(v(s, 'special_teams_tds'), 'TD')] : [])] }
      : null,
};
/** His role's line first */
const ORDER: Record<UnitId, GroupId[]> = {
  qb: ['pass', 'rush', 'rec', 'def', 'ret', 'kick', 'punt'],
  bf: ['rush', 'rec', 'pass', 'ret', 'def', 'kick', 'punt'],
  rec: ['rec', 'rush', 'pass', 'ret', 'def', 'kick', 'punt'],
  ol: ['rec', 'rush', 'pass', 'def', 'ret', 'kick', 'punt'],
  dl: ['def', 'ret', 'rush', 'rec', 'pass', 'kick', 'punt'],
  lb: ['def', 'ret', 'rush', 'rec', 'pass', 'kick', 'punt'],
  db: ['def', 'ret', 'rec', 'rush', 'pass', 'kick', 'punt'],
  st: ['kick', 'punt', 'ret', 'pass', 'rush', 'rec', 'def'],
};
/** The number each group is read by, lit in the club's colour */
const LEAD: Record<GroupId, string> = { pass: 'YDS', rush: 'YDS', rec: 'YDS', def: 'TKL', kick: 'FG', punt: 'AVG', ret: 'KR' };
const groupsOf = (p: GamePlayer): Group[] => ORDER[unitOf(p)].map((id) => GROUP[id](p.s)).filter((x): x is Group => !!x);

const UNIT_POS: Record<UnitId, string> = { qb: 'QB', bf: 'RB', rec: 'WR', ol: 'OL', dl: 'DL', lb: 'LB', db: 'DB', st: 'K' };
const posOf = (p: GamePlayer) => p.pos || (p.s.pt_att && !p.s.fg_att ? 'P' : UNIT_POS[unitOf(p)]);

type Role = 'all' | 'pass' | 'rush' | 'rec' | 'def' | 'kick';
const ROLE_SORT: Record<Exclude<Role, 'all'>, (s: Stat) => number> = {
  pass: (s) => v(s, 'passing_yards') + v(s, 'attempts') * 0.01,
  rush: (s) => v(s, 'rushing_yards') + v(s, 'carries') * 0.01,
  rec: (s) => v(s, 'receiving_yards') + v(s, 'receptions') * 0.01,
  def: (s) => impact(s),
  kick: (s) => kickScore(s) + v(s, 'pt_att') * 0.1,
};
const inRole = (p: GamePlayer, r: Role) => r === 'all' || (r === 'kick' ? !!(GROUP.kick(p.s) || GROUP.punt(p.s)) : !!GROUP[r](p.s));

const fold = (x: string) => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '');
/** A line's fingerprint: a change marks the row fresh */
const sigOf = (p: GamePlayer) => groupsOf(p).map((g) => g.cells.map((c) => c.v).join(',')).join('|');

const SHOW = 8;

/** Mounts the sprite when its row nears the screen (a full list is ~90 sprites) */
const Lazy = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || on) return;
    if (typeof IntersectionObserver === 'undefined') return setOn(true);
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (setOn(true), io.disconnect()), { rootMargin: '300px' });
    io.observe(el);
    return () => io.disconnect();
  }, [on]);
  return <span ref={ref} className="gs-lazy">{on ? children : null}</span>;
};

const Row = ({ p, g, link, fresh, hit, i }: { p: GamePlayer; g: GameDetail; link: Linker; fresh: boolean; hit: boolean; i: number }) => {
  const href = link(p);
  const groups = groupsOf(p);
  const open = (e: MouseEvent) => {
    // the name strip and the sprite answer their own taps
    if (!href || (e.target as Element).closest('button, a, [role="button"]')) return;
    openPlayerCard(href);
  };
  return (
    <li id={`gs-${pidOf(p).replace(/[^A-Za-z0-9]+/g, '-')}`} className={cn('gs-row', href && 'has-link', fresh && 'is-fresh', hit && 'is-hit')} onClick={open} {...peekKeyProps(href)} style={{ ['--i' as string]: Math.min(i, 10) }}>
      <span className="gs-floor" aria-hidden={false}>
        <Lazy><SpriteOf p={p} g={g} size="s" passive /></Lazy>
      </span>
      <div className="gs-who">
        <NameStrip p={p} g={g} link={link} className="gs-n" />
        <span className="gs-pos">{posOf(p)}</span>
      </div>
      <div className="gs-lines">
        {groups.map((gr) => (
          <div key={gr.id} className="gs-g" data-g={gr.id} aria-label={`${gr.label}: ${gr.cells.map((c) => `${c.v} ${c.k}`).join(', ')}`}>
            <span className="gs-gl" aria-hidden>{gr.label}</span>
            {gr.cells.map((c) => (
              <span key={c.k} className={cn('gs-c', c.zero && 'is-0', c.k === LEAD[gr.id] && 'is-lead')} aria-hidden>
                <b>{c.v}</b>
                <small>{c.k}</small>
              </span>
            ))}
          </div>
        ))}
      </div>
    </li>
  );
};

export interface JumpTo {
  id: string;
  /** bumps on every tap, so the same player can be jumped to twice */
  n: number;
}

export const GameStats = ({ g, players, link, live, scores, focus }: { g: GameDetail; players: GamePlayer[]; link: Linker; live?: boolean; scores?: [number, number] | null; focus?: JumpTo | null }) => {
  const [q, setQ] = useState('');
  const [team, setTeam] = useState<'all' | Side>('all');
  const [role, setRole] = useState<Role>('all');
  const [all, setAll] = useState(false);
  const [hit, setHit] = useState<string | null>(null);

  // a line that moved since the last poll glows once
  const seen = useRef<Map<string, string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const freshT = useRef(0);
  useEffect(() => {
    const now = new Map(players.map((p) => [pidOf(p), sigOf(p)]));
    const before = seen.current;
    seen.current = now;
    if (!before || !live) return;
    const moved = new Set([...now].filter(([id, s]) => before.get(id) !== s).map(([id]) => id));
    if (!moved.size) return;
    setFresh(moved);
    window.clearTimeout(freshT.current);
    freshT.current = window.setTimeout(() => setFresh(new Set()), 2600);
  }, [players, live]);
  useEffect(() => () => window.clearTimeout(freshT.current), []);

  // the play feed's jump: clear what hides him, then bring his row into view
  const listRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!focus) return;
    setQ('');
    setRole('all');
    setTeam('all');
    setAll(true);
    setHit(focus.id);
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = listRef.current?.querySelector<HTMLElement>(`#gs-${focus.id.replace(/[^A-Za-z0-9]+/g, '-')}`);
        el?.scrollIntoView({ behavior: isReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }),
    );
    const t = window.setTimeout(() => setHit(null), 2400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [focus]);

  const query = fold(q.trim());
  const sorted = useMemo(() => {
    const key = role === 'all' ? score : (p: GamePlayer) => ROLE_SORT[role](p.s);
    return players
      .filter((p) => groupsOf(p).length > 0 && inRole(p, role))
      .sort((a, b) => key(b) - key(a) || a.name.localeCompare(b.name));
  }, [players, role]);
  const match = (p: GamePlayer) => !query || query.split(' ').every((w) => fold(displayName(p.name)).includes(w));
  const filtering = !!query || role !== 'all';

  const clubs = ([0, 1] as Side[]).filter((s) => team === 'all' || team === s);
  const blocks = clubs.map((s) => {
    const mine = sorted.filter((p) => p.side === s);
    const hits = mine.filter(match);
    const shown = filtering || all ? hits : hits.slice(0, SHOW);
    return { s, abbr: s === 0 ? g.away : g.home, total: mine.length, shown, more: hits.length - shown.length };
  });
  const anyMore = blocks.some((b) => b.more > 0);
  const nothing = blocks.every((b) => !b.shown.length);
  const shownBlocks = nothing ? blocks : blocks.filter((b) => b.shown.length);
  const count = players.filter((p) => groupsOf(p).length > 0).length;

  if (!count) return <p className="gs-empty">{live ? 'Player lines appear once the box score posts.' : 'No player lines recorded for this game.'}</p>;

  const clubOpt = (s: Side) => {
    const a = s === 0 ? g.away : g.home;
    return { value: s, label: findNFLTeam(a)?.abbreviation ?? a, icon: <TeamLogo team={a} decorative className="h-4 w-4" /> };
  };
  return (
    <div className="gs">
      <div className="gs-bar">
        <label className="gs-find">
          <Search className="h-4 w-4" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a player" aria-label="Find a player" enterKeyHint="search" autoComplete="off" spellCheck={false} />
          {q && (
            <button type="button" className="gs-find__x" aria-label="Clear" onClick={() => setQ('')}>
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </label>
        <ArcadeToggle className="gs-tg" label="Club" size="sm" compact="never" value={team} onChange={(x) => setTeam(x as typeof team)} options={[{ value: 'all', label: 'Both' }, clubOpt(0), clubOpt(1)]} />
        <ArcadeToggle
          className="gs-tg"
          label="Role"
          size="sm"
          value={role}
          onChange={(x) => setRole(x as Role)}
          options={[
            { value: 'all', label: 'All' },
            { value: 'pass', label: 'Pass' },
            { value: 'rush', label: 'Rush' },
            { value: 'rec', label: 'Rec' },
            { value: 'def', label: 'Def' },
            { value: 'kick', label: 'Kick' },
          ]}
        />
      </div>

      <div ref={listRef} className={cn('gs-clubs', shownBlocks.length === 1 && 'is-one')}>
        {nothing ? (
          <p className="gs-empty">No player matches &ldquo;{q.trim() || role}&rdquo;.</p>
        ) : (
          shownBlocks.map(({ s, abbr, total, shown }) => {
            const team = findNFLTeam(abbr);
            const sc = scores?.[s];
            const lead = scores ? (scores[s] > scores[s === 0 ? 1 : 0] ? 'W' : scores[s] < scores[s === 0 ? 1 : 0] ? 'L' : 'T') : null;
            return (
              <section key={s} className="gs-club" style={{ ...clubVars(abbr), ['--tc' as string]: toneOf(abbr), ['--tl' as string]: liftForDarkBg(toneOf(abbr), 58) }} aria-label={`${team?.fullName ?? abbr} player stats`}>
                <header className="gs-band">
                  <TeamLogo team={abbr} decorative className="gs-band__logo" />
                  <span className="gs-band__name">
                    <small>{s === 0 ? 'Away' : 'Home'} · {total} players</small>
                    {team?.fullName ?? abbr}
                  </span>
                  {sc !== undefined && (
                    <span className={cn('gs-band__sc', lead && `is-${lead}`, live && 'is-live')}>
                      {live && <i aria-hidden />}
                      {sc}
                    </span>
                  )}
                </header>
                <ul className="gs-list">
                  {shown.map((p, i) => (
                    <Row key={pidOf(p)} p={p} g={g} link={link} fresh={fresh.has(pidOf(p))} hit={hit === pidOf(p)} i={i} />
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </div>
      {!filtering && (anyMore || all) && (
        <div className="gs-more">
          <PixelChip pressed={all} onClick={() => setAll(!all)}>
            {all ? 'Top lines only' : `All ${blocks.reduce((n, b) => n + b.shown.length + b.more, 0)} players`}
          </PixelChip>
        </div>
      )}
    </div>
  );
};

export default GameStats;
