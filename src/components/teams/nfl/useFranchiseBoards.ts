import { useEffect, useMemo, useState } from 'react';
import type { Player } from '@/types/player';
import { dataResponse } from '@/utils/dataStore';
import { useCareerSeasons, type CareerSeasonsFile } from '@/utils/careerSeasons';
import { normalizeName, usePlayerExtras, type PlayerStints } from '@/utils/playerExtras';
import { findNFLTeam } from '@/utils/nflTeams';
import { displayName } from '@/utils/displayName';
import { useAllTimeRecords } from './allTime';

export interface StatDef {
  key: string;
  label: string;
  unit: string;
  /** (position group, field) pairs summed for a player at that group */
  fields: Partial<Record<string, string[]>>;
}
export const STATS: StatDef[] = [
  { key: 'pass', label: 'Passing yards', unit: 'yds', fields: { QB: ['yds'] } },
  { key: 'rush', label: 'Rushing yards', unit: 'yds', fields: { RB: ['ryds'], QB: ['ryds'] } },
  { key: 'rec', label: 'Receiving yards', unit: 'yds', fields: { WR: ['yds'], TE: ['yds'], RB: ['recyds'] } },
  { key: 'sck', label: 'Sacks', unit: 'sacks', fields: { DEF: ['sck'] } },
  { key: 'int', label: 'Interceptions', unit: 'INT', fields: { DEF: ['int'] } },
];
const GROUP: Record<string, string> = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OL: 'OL', DL: 'DEF', LB: 'DEF', DB: 'DEF' };

export interface Leader {
  player: Player;
  value: number;
}
/** Club (nickname) → stat key → the club's top three */
export type Board = Map<string, Map<string, Leader[]>>;

/** public/data/nfl/franchise_pre1999.json: "POS:Name" → club → stat → amount before 1999; "_pre" → stat → his whole amount before 1999 */
type Pre1999 = Record<string, Record<string, Record<string, number>>>;

let request: Promise<Pre1999> | null = null;
let loaded: Pre1999 | undefined;
const loadPre1999 = (): Promise<Pre1999> => {
  request ??= dataResponse('data/nfl/franchise_pre1999.json')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((d: Pre1999) => (loaded = d));
  return request;
};
const usePre1999 = (): Pre1999 | undefined => {
  const [d, setD] = useState<Pre1999 | undefined>(loaded);
  useEffect(() => {
    let alive = true;
    if (loaded === undefined) loadPre1999().then((v) => alive && setD(v));
    return () => {
      alive = false;
    };
  }, []);
  return d;
};

/** The club a player was with in a season, from his stints; null when two clubs overlap that year (a mid-season move) or none. */
const clubIn = (st: PlayerStints | undefined, year: number): string | null => {
  if (!st) return null;
  const hit = new Set(st.stints.filter((s) => s.from <= year && year <= s.to).map((s) => findNFLTeam(s.team)?.name ?? s.team));
  return hit.size === 1 ? [...hit][0] : null;
};

/**
 * Per club, per stat: each player's total with that club. Before 1999 it is Wikipedia's per-club amount (the pre-1999 file);
 * from 1999 it is the change in his season-end career totals over the seasons he spent there. A 1999-on season split between
 * two clubs is left out. For a player who began before 1999 the 1999 row counts too, against his pre-1999 total.
 */
const buildBoards = (data: CareerSeasonsFile, pre: Pre1999, league: Player[], stints: Record<string, PlayerStints>, last: number): Board => {
  const board: Board = new Map();
  league.forEach((p) => {
    if (p.isRealLegend) return;
    const group = GROUP[p.position];
    if (!group) return;
    const key = `${p.position}:${displayName(p.name)}`;
    const mine = pre[key];
    const totals = new Map<string, Map<string, number>>();
    const add = (club: string, stat: string, d: number) => {
      if (d <= 0) return;
      const m = totals.get(club) ?? new Map<string, number>();
      m.set(stat, (m.get(stat) ?? 0) + d);
      totals.set(club, m);
    };
    if (mine) {
      Object.entries(mine).forEach(([club, amounts]) => {
        if (club === '_pre') return;
        Object.entries(amounts).forEach(([stat, v]) => add(club, stat, v));
      });
    }
    const rec = data.players[key];
    const st = stints[normalizeName(p.name)];
    const names = data.fields[group];
    if (rec && st && names) {
      rec.rows.forEach((row, i) => {
        const year = rec.from + i;
        if (!row || year > last) return;
        const prev = i === 0 ? null : rec.rows[i - 1];
        // the first recorded season's row is his career to date: a player who began that year (17 games or fewer) counts from zero, one
        // from before it counts against his pre-1999 total, and one without it is skipped
        const first = i === 0 && year === data.seasons[0];
        if (first && !mine?._pre) {
          const g = names.indexOf('g');
          if (g < 0 || ((row[5 + g] as number | null) ?? 0) > 17) return;
        }
        if (i > 0 && !prev) return;
        const club = clubIn(st, year);
        if (!club) return;
        STATS.forEach((s) =>
          s.fields[group]?.forEach((f) => {
            const at = names.indexOf(f);
            if (at < 0) return;
            const now = (row[5 + at] as number | null) ?? 0;
            const before = prev ? ((prev[5 + at] as number | null) ?? 0) : first ? (mine?._pre?.[s.key] ?? 0) : 0;
            add(club, s.key, now - before);
          }),
        );
      });
    }
    totals.forEach((m, club) =>
      m.forEach((value, stat) => {
        const cm = board.get(club) ?? new Map<string, Leader[]>();
        cm.set(stat, [...(cm.get(stat) ?? []), { player: p, value }]);
        board.set(club, cm);
      }),
    );
  });
  board.forEach((cm) => cm.forEach((l, k) => cm.set(k, l.sort((a, b) => b.value - a.value).slice(0, 3))));
  return board;
};

/** Franchise boards for the whole league (null while the files load). Shared by Teams › Franchise leaders and the club page. */
export const useFranchiseBoards = (league: Player[]): { board: Board | null; from: number; to: number } => {
  const data = useCareerSeasons();
  const pre = usePre1999();
  const extras = usePlayerExtras();
  const allTime = useAllTimeRecords();
  const board = useMemo(
    () => (data && pre && allTime ? buildBoards(data, pre, league, extras.stints, allTime.to) : null),
    [data, pre, league, extras.stints, allTime],
  );
  return { board, from: allTime?.from ?? 0, to: allTime?.to ?? 0 };
};
