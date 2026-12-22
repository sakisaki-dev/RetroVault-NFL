import { useEffect, useMemo, useState } from 'react';
import { dataJson } from '@/utils/dataStore';
import { IS_NFL } from '@/config/edition';
import { loadLabFile } from '@/utils/nflLabData';
import { oppFactor, projBase, projectSkill, shareOf, SCORING, type ProjX } from '@/utils/nflFantasy';

/**
 * Fantasy metrics (public/data/nfl/fantasy.json, scripts/nfl/fantasy.py): every figure is a sum, ratio, rank or percentile of
 * nflverse weekly lines in standard PPR. This module is the one place the site reads them and the rules that turn them into
 * labels, so the player card, the Deep Dive, the Team Lab and anything else (a trade simulator) share the same numbers.
 * Nothing here invents data: a missing week is missing, a figure the data cannot back is absent.
 */
export type FPos = 'QB' | 'RB' | 'WR' | 'TE';
export const FANTASY_POS: readonly FPos[] = ['QB', 'RB', 'WR', 'TE'];
export const isFantasyPos = (p: string): p is FPos => (FANTASY_POS as readonly string[]).includes(p);

/** [value, rank at his position, of] (rank null below half his club's games) */
export type RankedStat = [number, number | null, number | null];
/** [week, PPR, opponent, weekly finish at his position] */
export type WeekLine = [number, number, string, number];
export interface FanRec {
  c: string; g: number; t: number; pg: number;
  w: WeekLine[];
  /** [pos rank of total, of, overall rank of total, of, pos rank of per game, of] */
  rk: [number, number, number, number, number | null, number | null];
  l3?: number; p3?: number; l3r?: [number, number];
  sd?: number; cv?: number | null; fl?: number; md?: number; ce?: number;
  sw: number; bm: number; bu: number;
  op?: Partial<Record<'ts' | 'ay' | 'cs' | 'og' | 'po' | 'sn', RankedStat>>;
  /** receptions per game (aligned with w), TD points over his games, opportunities over his games (the trade simulator re-scores with them) */
  wr?: number[]; tp?: number; ot?: number;
}
/** [week, opponent | null (bye), home 1/0, date] */
export type SlotRaw = [number, string | null, number?, string?];
export interface FanRaw {
  season: number;
  week: number;
  n: Record<string, { bye: number | null; nx: SlotRaw[]; /** every remaining game [week, opponent | null (bye)] */ rm?: ([number, string, number, string?] | [number, null])[] }>;
  /** league rates per opportunity by position: PPR points, TD points, receptions */
  lg: Record<FPos, { po: number; tpo: number; rpo: number }>;
  /** defence -> position -> [PPR allowed per game, rank (1 = allows the most), games] */
  d: Record<string, Record<FPos, [number, number, number]>>;
  p: Record<string, FanRec>;
  /** lab.json `x` laid on by the loader: the shared projection's decayed inputs per player */
  x?: Record<string, ProjX>;
}

let job: Promise<FanRaw | null> | null = null;
let loaded: FanRaw | null | undefined;
const load = () =>
  (job ??= Promise.all([dataJson<FanRaw>('data/nfl/fantasy.json').catch(() => null), loadLabFile().catch(() => null)]).then(([d, lab]) => (loaded = d ? { ...d, x: lab?.x } : d)));

/** Today's date in the league's own time zone (game dates are Eastern), "YYYY-MM-DD". */
export const todayET = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** The coming games shown for a club: this many, after the ones already played are dropped. */
export const NEXT_GAMES = 3;

/**
 * The file's schedule, minus every game already played. The bundled file stops at its last built week, which can be days behind
 * the calendar, so its "next" and "remaining" lists would still hold played games: a game dated before today is dropped (and a bye
 * that falls before the last dropped game), and "next" keeps the first NEXT_GAMES games that are left (byes ride along).
 */
export const trimPlayed = (raw: FanRaw, today: string): FanRaw => {
  const n: FanRaw['n'] = {};
  Object.entries(raw.n).forEach(([club, c]) => {
    const dated = [...c.nx, ...(c.rm ?? [])].filter((s) => s[1] && typeof s[3] === 'string' && (s[3] as string) < today).map((s) => s[0]);
    const cut = dated.length ? Math.max(...dated) : 0;
    const keep = <T extends [number, ...unknown[]]>(s: T) => s[0] > cut;
    let games = 0;
    const nx = c.nx.filter(keep).filter((s) => {
      if (!s[1]) return games < NEXT_GAMES;
      return games++ < NEXT_GAMES;
    });
    n[club] = { ...c, nx, rm: c.rm?.filter(keep) };
  });
  return { ...raw, n };
};

/** The whole file; null while loading, off the NFL edition or when it is missing. */
export const useFantasyRaw = (): FanRaw | null => {
  const [raw, setRaw] = useState(loaded);
  useEffect(() => {
    if (!IS_NFL || loaded !== undefined) return void setRaw(loaded);
    let alive = true;
    load().then((d) => alive && setRaw(d));
    return () => { alive = false; };
  }, []);
  const day = todayET();
  return useMemo(() => (IS_NFL && raw ? trimPlayed(raw, day) : null), [raw, day]);
};

// ---- rules -----------------------------------------------------------------------------------------------------------

/** Weekly finish that counts as start-worthy: top 12 QB and TE, top 24 RB and WR. Boom is half of it, bust is past 1.5x. */
export const startN = (pos: FPos) => (pos === 'QB' || pos === 'TE' ? 12 : 24);
export const boomN = (pos: FPos) => startN(pos) / 2;
export const bustN = (pos: FPos) => startN(pos) * 1.5;
export type WeekTier = 'boom' | 'start' | 'flat' | 'bust';
export const tierOfFinish = (pos: FPos, finish: number): WeekTier =>
  finish <= boomN(pos) ? 'boom' : finish <= startN(pos) ? 'start' : finish > bustN(pos) ? 'bust' : 'flat';

export const ord = (n: number) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
};
export const f1 = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(1));
export const pctOf = (n: number, d: number) => (d > 0 ? Math.round((100 * n) / d) : 0);

export type Trend = { dir: 'up' | 'down' | 'flat'; delta: number } | null;
/** Last 3 games against the 3 before: flat inside max(1 point, 10%) of the earlier average. */
export const trendOf = (l3?: number, p3?: number): Trend => {
  if (l3 == null || p3 == null) return null;
  const delta = l3 - p3;
  const band = Math.max(1, 0.1 * p3);
  return { dir: delta > band ? 'up' : delta < -band ? 'down' : 'flat', delta };
};

export type Tone = 'easy' | 'mid' | 'hard';
/** Matchup rank 1 = the defence allows the most to his position. Top 8 of 32 is soft, bottom 8 is tough. */
export const toneOfRank = (rank: number): Tone => (rank <= 8 ? 'easy' : rank >= 25 ? 'hard' : 'mid');
export const TONE_LABEL: Record<Tone, string> = { easy: 'Soft', mid: 'Average', hard: 'Tough' };

export interface Slot {
  week: number;
  /** null on a bye */
  opp: string | null;
  home: boolean;
  date?: string;
  /** the shared projection's opponent factor for this game (1 when unknown) */
  k?: number;
  /** PPR that defence has allowed per game to his position, and its rank (1 = softest) */
  allowed: number | null;
  rank: number | null;
  tone: Tone | null;
}

export interface Fantasy {
  key: string;
  pos: FPos;
  season: number;
  /** last week with scores */
  week: number;
  rec: FanRec;
  club: string;
  bye: number | null;
  next: Slot[];
  /** his decayed projection inputs (lab.json `x`), when loaded */
  x?: ProjX;
  trend: Trend;
  /** share of his games that were start-worthy, 0..1 */
  startRate: number;
  boomRate: number;
  bustRate: number;
  /** points the position's defences allow, league mean (for projections) */
  leagueAllowed: number;
}

export const slotsFor = (raw: FanRaw, club: string, pos: FPos): Slot[] =>
  (raw.n[club]?.nx ?? []).map((s) => {
    const dd = s[1] ? raw.d[s[1]]?.[pos] : undefined;
    return {
      week: s[0], opp: s[1], home: s[2] === 1, date: s[3], k: s[1] ? oppFactor(raw.d, s[1], pos) : undefined,
      allowed: dd ? dd[0] : null, rank: dd ? dd[1] : null, tone: dd ? toneOfRank(dd[1]) : null,
    };
  });

export const leagueAllowedMean = (raw: FanRaw, pos: FPos) => {
  const v = Object.values(raw.d).map((d) => d[pos]?.[0]).filter((x): x is number => typeof x === 'number');
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
};

export const fantasyFrom = (raw: FanRaw | null | undefined, key: string): Fantasy | null => {
  const rec = raw?.p[key];
  const pos = key.slice(0, key.indexOf(':'));
  if (!raw || !rec || !isFantasyPos(pos)) return null;
  return {
    key, pos, season: raw.season, week: raw.week, rec, club: rec.c, x: raw.x?.[key], bye: raw.n[rec.c]?.bye ?? null,
    // a bye already behind him is not his next game (Seattle's week 11 bye listed in week 12's file)
    next: slotsFor(raw, rec.c, pos).filter((sl) => sl.opp || sl.week >= raw.week), trend: trendOf(rec.l3, rec.p3),
    startRate: rec.g ? rec.sw / rec.g : 0, boomRate: rec.g ? rec.bm / rec.g : 0, bustRate: rec.g ? rec.bu / rec.g : 0,
    leagueAllowed: leagueAllowedMean(raw, pos),
  };
};

/** The player's fantasy line for the live season; null while loading, off the NFL edition, or for a player with no game this season. */
export const useFantasy = (key: string | null | undefined): Fantasy | null => {
  const raw = useFantasyRaw();
  return key ? fantasyFrom(raw, key) : null;
};

/**
 * The shared weekly projection (nflFantasy.ts projectSkill: his decayed form and usage-implied points, times the opponent factor), the
 * same number the Fantasy hub and the trade tool show for that week. Floor and ceiling are his own 25th and 75th percentile weeks times
 * the same opponent factor, held around the middle. Null on a bye or before his inputs have loaded.
 */
export interface Projection { mid: number; lo: number | null; hi: number | null; low?: boolean }
export const projectGame = (f: Fantasy, slot?: Slot | null): Projection | null => {
  if (slot && !slot.opp) return null; // bye
  const b = projBase(f.pos, f.x, SCORING.ppr);
  if (!b) return null;
  const k = slot?.k ?? 1;
  const mid = projectSkill(b.base, k, 1, shareOf(f.x));
  const { rec } = f;
  return { mid, lo: rec.fl != null ? Math.min(rec.fl * k, mid) : null, hi: rec.ce != null ? Math.max(rec.ce * k, mid) : null, low: b.low };
};

// ---- start / sit (rules over the same numbers) ------------------------------------------------------------------------

export type HintKind = 'start' | 'sit' | 'swap' | 'watch' | 'risk';
export interface Hint { kind: HintKind; text: string; swap?: string }
/** A player on the user's own bench who could take a slot. */
export interface Alt { key: string; name: string; mid: number }
/** The rest-of-season ranking pool: his per-game rank must exist (at least half his club's games). */
export const isRegular = (f: Fantasy) => f.rec.rk[4] != null;

/** His slot in a given week: the game, a bye slot in his club's bye week, or null (no game that week). */
export const slotAt = (f: Fantasy, week: number): Slot | null =>
  f.next.find((s) => s.week === week) ??
  (f.bye === week ? { week, opp: null, home: false, date: undefined, allowed: null, rank: null, tone: null } : null);
/** His slot for "this week": the given slate week (the Fantasy pages share one), else his club's next listed game. */
export const slotOf = (f: Fantasy, week?: number): Slot | null => (week ? slotAt(f, week) : f.next[0] ?? null);

/** Lineup player's coming game: [Projection, slot] for the slate week (or the first game on his club's schedule). */
export const outlookOf = (f: Fantasy, week?: number): { proj: Projection | null; slot: Slot | null } => {
  const slot = slotOf(f, week);
  return { proj: week && !slot ? null : projectGame(f, slot), slot };
};

/** Replacement level per position: the per-game average of the last start-worthy regular (rank startN) in the league. A rule over the data, no names. */
export const replacementLevels = (raw: FanRaw | null | undefined): Record<FPos, number> => {
  const out: Record<FPos, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
  if (!raw) return out;
  Object.entries(raw.p).forEach(([k, r]) => {
    const pos = k.slice(0, k.indexOf(':'));
    if (isFantasyPos(pos) && r.rk[4] === startN(pos)) out[pos] = Math.max(out[pos], r.pg);
  });
  return out;
};

/** Is the lineup player out for the week (bye, ruled out, IR)? */
export const outReason = (f: Fantasy, injury: string | undefined, week?: number): string | null => {
  const slot = slotOf(f, week);
  if (slot && !slot.opp) return 'Bye week';
  if (week && !slot) return 'No game this week';
  if (injury === 'Out' || injury === 'IR') return injury === 'IR' ? 'Injured reserve' : 'Ruled out';
  return null;
};
/** Swap threshold: a bench player must project at least max(2 points, 15%) more. */
export const swapGain = (alt: number, mid: number) => (alt - mid >= Math.max(2, 0.15 * mid) ? alt - mid : 0);

/**
 * Greedy swap plan over the user's own roster: every (starter slot, bench player) pair the bench player can fill and beat by the
 * threshold, biggest gain first; each slot and each bench player is used at most once.
 */
export const assignSwaps = (slots: { id: string; mid: number; ok: (benchKey: string) => boolean }[], bench: Alt[]): Map<string, { alt: Alt; gain: number }> => {
  const pairs: { id: string; alt: Alt; gain: number }[] = [];
  slots.forEach((s) => bench.forEach((a) => { if (s.ok(a.key)) { const g = swapGain(a.mid, s.mid); if (g > 0) pairs.push({ id: s.id, alt: a, gain: g }); } }));
  pairs.sort((a, b) => b.gain - a.gain);
  const out = new Map<string, { alt: Alt; gain: number }>();
  const used = new Set<string>();
  pairs.forEach((p) => { if (!out.has(p.id) && !used.has(p.alt.key)) { out.set(p.id, { alt: p.alt, gain: p.gain }); used.add(p.alt.key); } });
  return out;
};

export interface HintCtx {
  /** the swap the plan gave this slot (a player on the user's own bench) */
  swap?: { alt: Alt; gain: number } | null;
  /** replacement level at his position (replacementLevels) */
  repl?: number;
  /** where a missing bench would have helped, e.g. "RB" or "FLEX"; set when the bench has nobody for the slot */
  noBenchAt?: string | null;
  /** the slate week the Fantasy pages share; without it, his club's next listed game */
  week?: number;
  /** his projection for that week when the caller has one (the Fantasy pages' shared projection) */
  mid?: number;
}

/**
 * One short call for a lineup player, first rule that fires: bye or out -> swap in a bench player if one is eligible, else sit
 * ("No one on your bench at RB"); a planned bench swap -> swap; his projection under 85% of replacement level -> sit risk;
 * tough matchup (or cooling) and not far above replacement -> watch; otherwise start with the matchup / trend as the reason.
 */
export const hintFor = (f: Fantasy, injury: string | undefined, ctx: HintCtx = {}): Hint | null => {
  const { proj, slot } = outlookOf(f, ctx.week);
  const mid = ctx.mid ?? proj?.mid ?? 0;
  const out = outReason(f, injury, ctx.week);
  const sw = ctx.swap;
  const swap = sw ? ({ kind: 'swap', text: `+${sw.gain.toFixed(1)} with ${sw.alt.name}`, swap: sw.alt.key } as Hint) : null;
  if (out) return swap ? { ...swap, text: `${out}, +${sw!.gain.toFixed(1)} with ${sw!.alt.name}` } : { kind: 'sit', text: ctx.noBenchAt ? `${out}. No one on your bench at ${ctx.noBenchAt}` : out };
  if (swap) return swap;
  const up = f.trend?.dir === 'up';
  const down = f.trend?.dir === 'down';
  const repl = ctx.repl ?? 0;
  if (repl > 0 && mid < 0.85 * repl) return { kind: 'risk', text: `Below replacement level (${mid.toFixed(1)} vs ${repl.toFixed(1)})` };
  if (slot?.tone === 'hard' && (repl <= 0 || mid < 1.15 * repl)) return { kind: 'watch', text: down ? 'Tough matchup, cooling' : 'Tough matchup' };
  if (down && slot?.tone !== 'easy') return { kind: 'watch', text: 'Cooling off' };
  if (slot?.tone === 'easy') return { kind: 'start', text: up ? 'Soft matchup, rising' : 'Soft matchup' };
  if (up) return { kind: 'start', text: 'Rising form' };
  return null;
};
