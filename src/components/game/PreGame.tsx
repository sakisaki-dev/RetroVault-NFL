import { Reveal, stag } from '@/components/motion/Reveal';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { CalendarClock, HeartPulse, History, Scale, Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useLeague } from '@/context/LeagueContext';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/timeline/TeamLogo';
import { PlayerStrip } from '@/components/brand/ClubStrip';
import { PixelPanel, ScoreTile, SectionHeader } from '@/components/arcade';
import { findNFLTeam } from '@/utils/nflTeams';
import { gameHash, loadGameSeason, useGameIds, useSeasonGames, type GameDetail } from '@/utils/nflGames';
import { meetingsOf } from '@/utils/gameFinder';
import { pctText, usePlayoffOdds } from '@/utils/playoffOdds';
import { useThisSeasonAll } from '@/utils/thisSeason';
import { useSeasonRoster } from '@/utils/clubFaces';
import { useInjuryList, type InjuryCode } from '@/utils/injuries';
import { displayName } from '@/utils/displayName';
import { keyOfPlayer } from '@/utils/playerSearch';
import { hslOf } from '../season/seasonGamesUi';
import { liftForDarkBg } from '@/utils/teamColors';
import { played, teamName } from './gameModel';
import { KitMan, MoveList, SkyScene, Ticket, VersusStage, Watch, WhoYouGot, type Fig, type MoveRow, type WatchItem } from './concept/Concept';
import { v } from './gameModel';
import { leadsOf, type Lead } from './concept/leads';
import { SpriteHit } from './spriteHit';
import { useSpriteKey } from './spriteHit';
import './pregame.css';
import CountUp from '@/components/brand/CountUp';
import { fmtYmd, kickPT } from '@/utils/tz';

/**
 * Pre-game view for a game not yet played: win chances from the posted line (playoff_odds.json, the Season page's
 * This week), implied team totals, tale of the tape from the season's played games, each club's leaders this season
 * (thisseason.json) and injury report (injuries.json), and the last meetings. Only data the site already loads.
 */
const norm = (a: string) => findNFLTeam(a)?.abbreviation ?? a;
const f1 = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
const signed = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${Math.abs(x)}` : '0');

/** Standard normal CDF (Abramowitz-Stegun), for a win chance from a spread when the odds file lacks the game. */
const phi = (z: number) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
};

interface TapeData {
  w: number; l: number; t: number; gp: number; pf: number; pa: number;
  hw: number; hl: number; ht: number; aw: number; al: number; at: number;
  streak: string; last5: ('W' | 'L' | 'T')[];
}
const rec = (w: number, l: number, t: number) => (t ? `${w}-${l}-${t}` : `${w}-${l}`);

const tapeOf = (games: GameDetail[], club: string): TapeData => {
  const mine = games
    .filter((x) => x.type === 'REG' && played(x) && (norm(x.home) === club || norm(x.away) === club))
    .sort((a, b) => a.date.localeCompare(b.date) || a.week - b.week);
  const t: TapeData = { w: 0, l: 0, t: 0, gp: mine.length, pf: 0, pa: 0, hw: 0, hl: 0, ht: 0, aw: 0, al: 0, at: 0, streak: '–', last5: [] };
  const res: ('W' | 'L' | 'T')[] = [];
  for (const x of mine) {
    const home = norm(x.home) === club;
    const f = home ? x.homeScore! : x.awayScore!;
    const a = home ? x.awayScore! : x.homeScore!;
    t.pf += f; t.pa += a;
    const r = f > a ? 'W' : f < a ? 'L' : 'T';
    res.push(r);
    const k = r === 'W' ? 'w' : r === 'L' ? 'l' : 't';
    t[k] += 1;
    t[`${home ? 'h' : 'a'}${k}` as 'hw'] += 1;
  }
  t.last5 = res.slice(-5);
  if (res.length) {
    const last = res[res.length - 1];
    let n = 0;
    for (let i = res.length - 1; i >= 0 && res[i] === last; i--) n++;
    t.streak = `${last}${n}`;
  }
  return t;
};

/* ---------------- season team stats (the tale of the tape as a move list) ---------------- */

interface Season { gp: number; pass: number; rush: number; sacks: number; give: number; take: number }
const sackYds = (x: Record<string, number>) => Math.abs(v(x, 'sack_yards_lost'));
const giveOf = (x: Record<string, number>) => v(x, 'passing_interceptions') + v(x, 'fumbles_lost_total');
const seasonOf = (games: GameDetail[], club: string): Season => {
  const t: Season = { gp: 0, pass: 0, rush: 0, sacks: 0, give: 0, take: 0 };
  for (const x of games) {
    if (x.type !== 'REG' || !played(x) || !x.team) continue;
    const side = norm(x.away) === club ? 0 : norm(x.home) === club ? 1 : -1;
    if (side < 0) continue;
    const me = x.team[side === 0 ? 0 : 1];
    const opp = x.team[side === 0 ? 1 : 0];
    t.gp += 1;
    t.pass += v(me, 'passing_yards') - sackYds(me);
    t.rush += v(me, 'rushing_yards');
    t.sacks += v(opp, 'sacks_suffered');
    t.give += giveOf(me);
    t.take += giveOf(opp);
  }
  return t;
};

const tapeRows = (A: TapeData, H: TapeData, sa: Season, sh: Season, power: Record<string, number> | null, away: string, home: string): MoveRow[] => {
  const per = (n: number, gp: number) => (gp ? n / gp : 0);
  const d1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
  const wp = (t: TapeData) => (t.w + t.t / 2) / Math.max(1, t.gp);
  const rows: MoveRow[] = [
    { id: 'rec', label: 'Record', a: wp(A), h: wp(H), sa: rec(A.w, A.l, A.t), sh: rec(H.w, H.l, H.t) },
    { id: 'ppg', label: 'Points / gm', a: per(A.pf, A.gp), h: per(H.pf, H.gp), sa: d1(per(A.pf, A.gp)), sh: d1(per(H.pf, H.gp)) },
    { id: 'apg', label: 'Allowed / gm', a: per(A.pa, A.gp), h: per(H.pa, H.gp), sa: d1(per(A.pa, A.gp)), sh: d1(per(H.pa, H.gp)), lowerBetter: true },
  ];
  if (sa.gp && sh.gp) {
    rows.push(
      { id: 'pass', label: 'Net pass / gm', a: per(sa.pass, sa.gp), h: per(sh.pass, sh.gp), sa: d1(per(sa.pass, sa.gp)), sh: d1(per(sh.pass, sh.gp)) },
      { id: 'rush', label: 'Rush yds / gm', a: per(sa.rush, sa.gp), h: per(sh.rush, sh.gp), sa: d1(per(sa.rush, sa.gp)), sh: d1(per(sh.rush, sh.gp)) },
      { id: 'sk', label: 'Sacks', a: sa.sacks, h: sh.sacks, sa: String(sa.sacks), sh: String(sh.sacks) },
      { id: 'to', label: 'Takeaway diff', a: sa.take - sa.give, h: sh.take - sh.give, sa: signed(sa.take - sa.give), sh: signed(sh.take - sh.give) },
    );
  } else rows.push({ id: 'diff', label: 'Point diff', a: A.pf - A.pa, h: H.pf - H.pa, sa: signed(A.pf - A.pa), sh: signed(H.pf - H.pa) });
  if (power && power[away] !== undefined && power[home] !== undefined) {
    rows.push({ id: 'pwr', label: 'Power rank', a: power[away], h: power[home], sa: `#${rankOf(power, away, true)}`, sh: `#${rankOf(power, home, true)}` });
  }
  return rows;
};

const rankOf = (vals: Record<string, number>, club: string, high: boolean) => {
  const mine = vals[club];
  return Object.values(vals).filter((x) => (high ? x > mine : x < mine)).length + 1;
};

/* ---------------- key players and injuries ---------------- */

const HURT: Record<InjuryCode, { label: string; ink: string; rank: number }> = {
  IR: { label: 'IR', ink: 'hsl(0 78% 62%)', rank: 3 },
  Out: { label: 'Out', ink: 'hsl(14 90% 58%)', rank: 0 },
  Doubtful: { label: 'Doubtful', ink: 'hsl(24 95% 58%)', rank: 1 },
  Questionable: { label: 'Questionable', ink: 'hsl(40 95% 58%)', rank: 2 },
};
const SHOWN_HURT = 5;

const PlayerRow = ({ k, club, right }: { k: string; club: string; right: JSX.Element }) => {
  const [pos, ...rest] = k.split(':');
  const name = rest.join(':');
  const keyOf = useSpriteKey();
  return (
    <div className="pg-pl">
      <span className="pg-pl__spr"><SpriteHit k={keyOf(name, pos)} name={name}><GameSprite player={{ name, position: pos, team: club, bannerTeam: club }} team={club} kind="bust" size="s" hoverName /></SpriteHit></span>
      <PlayerStrip name={displayName(name)} position={pos} team={teamName(club)} size="sm" />
      {right}
    </div>
  );
};

const ClubPlayers = ({ club, raw, hurt }: { club: string; raw: ReturnType<typeof useThisSeasonAll>; hurt: { key: string; code: InjuryCode; part: string }[] }) => {
  const leads = useMemo(() => (raw ? leadsOf(raw, club) : []), [raw, club]);
  const [all, setAll] = useState(false);
  const shown = all ? hurt : hurt.slice(0, SHOWN_HURT);
  return (
    <PixelPanel className="pg-club" pad="sm" style={{ ['--tc' as string]: liftForDarkBg(hslOf(club)) } as CSSProperties}>
      <p className="pg-club__tag"><TeamLogo team={club} decorative className="h-5 w-5" /> {teamName(club)}</p>
      {leads.length > 0 && (
        <Reveal as="ul" className="pg-leads" aria-label={`${teamName(club)} leaders this season`}>
          {leads.map((l, i) => (
            <li key={l.label} className="pg-lead mo-rise" style={stag(i)}>
              <span className="pg-leads__k">{l.label}</span>
              <PlayerRow k={l.key} club={club} right={<span className="pg-leads__v"><b><CountUp value={l.value} decimals={Number.isInteger(l.value) ? 0 : 1} format={(n) => n.toLocaleString(undefined, { maximumFractionDigits: 1 })} /></b> {l.unit}{l.rank ? <small>#{l.rank}</small> : null}</span>} />
            </li>
          ))}
        </Reveal>
      )}
      <p className="pg-club__sub"><HeartPulse className="h-3.5 w-3.5" aria-hidden /> Injury report</p>
      {hurt.length === 0 ? <div className="cx-empty"><KitMan club={club} w={30} /><span className="cx-k">Nobody listed</span></div> : (
        <ul className="pg-hurt">
          {shown.map((h) => (
            <li key={h.key} title={h.part || undefined}>
              <PlayerRow k={h.key} club={club} right={<span className="pg-tag" style={{ color: HURT[h.code].ink }}><i aria-hidden />{HURT[h.code].label}</span>} />
            </li>
          ))}
          {hurt.length > SHOWN_HURT && (
            <li><button type="button" className="pg-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `+${hurt.length - SHOWN_HURT} more`}</button></li>
          )}
        </ul>
      )}
    </PixelPanel>
  );
};

/* ---------------- head to head ---------------- */

const H2H = ({ g, away, home }: { g: GameDetail; away: string; home: string }) => {
  const ids = useGameIds(true);
  const [rows, setRows] = useState<GameDetail[] | null>(null);
  useEffect(() => {
    if (!ids) return;
    let live = true;
    const ms = meetingsOf(ids, away, home, 8).filter((m) => m.id !== g.id).slice(0, 5);
    void Promise.all(ms.map(async (m) => (await loadGameSeason(m.season))?.get(m.id))).then((r) => {
      if (live) setRows(r.filter((x): x is GameDetail => !!x && played(x)));
    });
    return () => { live = false; };
  }, [ids, away, home, g.id]);
  if (!rows) return null;
  if (!rows.length) return <div className="cx-empty"><span style={{ display: 'flex', gap: 4 }}><KitMan club={away} w={30} /><KitMan club={home} w={30} flip /></span><span className="cx-k">No meetings on record</span></div>;
  const wins = (c: string) => rows.filter((x) => { const h = norm(x.home) === c; return h ? x.homeScore! > x.awayScore! : x.awayScore! > x.homeScore!; }).length;
  return (
    <>
      <p className="pg-h2h__sum"><b>{away}</b> {wins(away)} · <b>{home}</b> {wins(home)}{rows.length - wins(away) - wins(home) ? ` · ${rows.length - wins(away) - wins(home)} tied` : ''}<span> in the last {rows.length}</span></p>
      <Reveal as="ul" className="pg-h2h">
        {rows.map((x, i) => (
          <li key={x.id} className="mo-rise" style={stag(i)}>
            <span className="pg-h2h__when">{x.type === 'REG' ? `${x.season} · Wk ${x.week}` : `${x.season} · ${x.type}`}</span>
            <ScoreTile gameId={x.id} away={{ club: x.away, score: x.awayScore }} home={{ club: x.home, score: x.homeScore }} onClick={() => { window.location.hash = gameHash(x.id); }} />
          </li>
        ))}
      </Reveal>
    </>
  );
};

/* ---------------- the view ---------------- */

const PreGame = ({ g }: { g: GameDetail }) => {
  const away = norm(g.away);
  const home = norm(g.home);
  const odds = usePlayoffOdds(true);
  const season = useSeasonGames(g.season);
  const raw = useThisSeasonAll();
  const inj = useInjuryList();
  const { getAllPlayers } = useLeague();

  const pick = odds?.picks.games.find((x) => x.week === g.week && norm(x.away) === away && norm(x.home) === home);
  const line = pick?.line ?? g.spread;
  const pHome = pick?.pHome ?? (line !== undefined ? phi(line / 13.45) : undefined);

  const tapes = useMemo(() => {
    const m: Record<string, TapeData> = {};
    if (season) for (const c of [away, home]) m[c] = tapeOf(season, c);
    // every club, for the offense / defense ranks
    if (season) {
      const clubs = new Set<string>();
      season.forEach((x) => { clubs.add(norm(x.away)); clubs.add(norm(x.home)); });
      clubs.forEach((c) => { if (!m[c]) m[c] = tapeOf(season, c); });
    }
    return m;
  }, [season, away, home]);
  const power = useMemo(() => (odds ? Object.fromEntries(Object.entries(odds.clubs).map(([c, o]) => [norm(c), o.rating])) : null), [odds]);

  const hurtBy = useMemo(() => {
    const by: Record<string, { key: string; code: InjuryCode; part: string; legacy: number }[]> = { [away]: [], [home]: [] };
    if (!inj) return by;
    const byKey = new Map(getAllPlayers().map((p) => [keyOfPlayer(p), p]));
    for (const e of inj.entries) {
      const p = byKey.get(e.key);
      const c = p?.team ? norm(p.team) : '';
      if (p && by[c]) by[c].push({ ...e, legacy: p.careerLegacy ?? 0 });
    }
    for (const c of Object.keys(by)) by[c].sort((a, b) => HURT[a.code].rank - HURT[b.code].rank || b.legacy - a.legacy || a.key.localeCompare(b.key));
    return by;
  }, [inj, getAllPlayers, away, home]);

  const seasons = useMemo(() => (season ? { a: seasonOf(season, away), h: seasonOf(season, home) } : null), [season, away, home]);
  const leads = useMemo(() => ({ a: raw ? leadsOf(raw, away) : [], h: raw ? leadsOf(raw, home) : [] }), [raw, away, home]);
  // owner: "it says players to watch for drake maye but he's out": a player listed Out or on IR is not one to watch (nor on
  // the sky's line-up); Key players still lists him as a leader, with the injury report beside it
  const sidelined = useMemo(() => new Set((inj?.entries ?? []).filter((e) => e.code === 'Out' || e.code === 'IR').map((e) => e.key)), [inj]);
  // owner: "isn't it tommy devito?": the passer to watch is the depth chart's QB1 (the club's starter now), not the season's
  // passing leader, when the two differ
  const qb1 = (useSeasonRoster(g.season) as { qb1?: Record<string, string> } | null | undefined)?.qb1;
  const starterOf = (club: string): Lead | undefined => {
    const k = qb1?.[club];
    const p = k ? raw?.p[k] : undefined;
    const st = p && norm(p.c) === club && !sidelined.has(k!) ? p.s.find((x) => x[0] === 'Pass yds') : undefined;
    return st ? { label: 'Passing', key: k!, value: st[1], unit: 'yds', rank: st[2], of: st[3] } : undefined;
  };
  const fit = (ls: Lead[], club: string) => {
    const ok = ls.filter((l) => !sidelined.has(l.key));
    const st = starterOf(club);
    return st ? [st, ...ok.filter((l) => l.label !== 'Passing' && l.key !== st.key)] : ok;
  };
  const figOf = (l: Lead): Fig => {
    const [pos, ...rest] = l.key.split(':');
    return { name: rest.join(':'), pos, key: l.key };
  };
  // the sky's two lines: each club's passing, rushing and receiving leaders (offence first, no one twice)
  const lineUp = (ls: Lead[]) => {
    const seen = new Set<string>();
    return ls.filter((l) => ['Passing', 'Rushing', 'Receiving', 'Sacks', 'Interceptions'].includes(l.label) && !seen.has(l.key) && seen.add(l.key)).slice(0, 3).map(figOf);
  };
  const qb = (ls: Lead[]) => ls.find((l) => l.label === 'Passing') ?? ls[0];
  const watch: WatchItem[] = (['a', 'h'] as const).flatMap((k) => {
    const club = k === 'a' ? away : home;
    const ls = fit(leads[k], club);
    const off = ls.filter((l) => l.label === 'Rushing' || l.label === 'Receiving').sort((x, y) => y.value - x.value)[0];
    const def = ls.filter((l) => l.label === 'Sacks' || l.label === 'Interceptions')[0];
    const two = [qb(ls), off ?? def].filter((l): l is Lead => !!l).filter((l, i, arr) => arr.findIndex((x) => x.key === l.key) === i);
    // two a side: with the passer out, the club's next leader fills his place
    const more = ls.find((l) => !two.some((x) => x.key === l.key));
    return (two.length < 2 && more ? [...two, more] : two).map((l) => ({ club, fig: figOf(l), label: l.label, line: `${l.value.toLocaleString()} ${l.unit}${l.rank ? ` · #${l.rank}` : ''}` }));
  });
  const A = tapes[away];
  const H = tapes[home];
  const tape = A?.gp && H?.gp && seasons ? tapeRows(A, H, seasons.a, seasons.h, power, away, home) : [];
  const night = !!g.time && parseInt(g.time, 10) >= 19;
  const kp = kickPT(g.date, g.time);
  const when = fmtYmd(kp.ymd, { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '');
  const kick = kp.timeZ;
  const pA = pHome === undefined ? undefined : 1 - pHome;
  const lineTxt = [line !== undefined ? (line === 0 ? 'Pick' : `${line > 0 ? home : away} −${Math.abs(line)}`) : '', g.total !== undefined ? `O/U ${g.total}` : ''].filter(Boolean).join(' · ');
  const recOf = (t?: TapeData) => (t?.gp ? ` · ${rec(t.w, t.l, t.t)}` : '');
  const round = g.type === 'REG' ? `Week ${g.week}` : g.type;

  return (
    <>
      <div className="cx-duo">
        <SkyScene away={away} home={home} season={g.season} tag={[when, kick].filter(Boolean).join(' · ')} a={lineUp(fit(leads.a, away))} h={lineUp(fit(leads.h, home))} night={night} />
        <Ticket g={g} />
      </div>
      <div className="cx-duo">
        <VersusStage
          away={away}
          home={home}
          season={g.season}
          tag={`${round} · Preview`}
          score={pA === undefined ? null : { a: Math.round(pA * 100), h: 100 - Math.round(pA * 100), unit: '%', lead: pA > 0.5 ? 0 : pA < 0.5 ? 1 : null }}
          sub={['Win chance', lineTxt].filter(Boolean).join(' · ')}
          figs={[leads.a.length ? figOf(qb(leads.a)!) : undefined, leads.h.length ? figOf(qb(leads.h)!) : undefined]}
          strips={[`${teamName(away)}${recOf(A)}`, `${teamName(home)}${recOf(H)}`]}
          night={night}
        />
        <div className="cx-col">
          <section aria-labelledby="pg-pick-h" className="space-y-3">
            <SectionHeader title={<span id="pg-pick-h" className="gm-sech"><Scale className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> Who you got?</span>} />
            <WhoYouGot id={g.id} away={away} home={home} pA={pA} />
          </section>
          {watch.length > 0 && (
            <section aria-labelledby="pg-watch-h" className="space-y-3">
              <SectionHeader title={<span id="pg-watch-h" className="gm-sech"><Star className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> Players to watch</span>} />
              <Watch items={watch} season={g.season} />
            </section>
          )}
        </div>
      </div>
      <div className="pg-duo">
        {tape.length > 0 && (
          <section id="pg-tape" aria-labelledby="pg-tape-h" className="space-y-3 pg-duo__a">
            <SectionHeader title={<span id="pg-tape-h" className="gm-sech"><Star className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> Tale of the tape</span>} kicker={`${g.season} so far`} />
            <MoveList away={away} home={home} rows={tape} title="Tale of the tape" />
          </section>
        )}
        <section id="pg-h2h" aria-labelledby="pg-h2h-h" className="space-y-3 pg-duo__b">
          <SectionHeader title={<span id="pg-h2h-h" className="gm-sech"><History className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> Head to head</span>} kicker="Last five meetings" />
          <H2H g={g} away={away} home={home} />
        </section>
      </div>
      <section id="pg-key" aria-labelledby="pg-key-h" className="space-y-3">
        <SectionHeader title={<span id="pg-key-h" className="gm-sech"><CalendarClock className="h-5 w-5 text-[hsl(var(--gold))]" aria-hidden /> Key players</span>} kicker="Leaders and injuries" />
        <Reveal className="pg-clubs">
          <div className="mo-run-l min-w-0"><ClubPlayers club={away} raw={raw} hurt={hurtBy[away]} /></div>
          <div className="mo-run-r min-w-0" style={stag(1)}><ClubPlayers club={home} raw={raw} hurt={hurtBy[home]} /></div>
        </Reveal>
      </section>
    </>
  );
};

export default PreGame;
