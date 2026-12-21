/* eslint-disable @typescript-eslint/no-explicit-any -- ESPN JSON is untyped */
import { useEffect, useState } from 'react';

/**
 * TV networks per game for the Season page's kickoff times ("5:15 PM PT · ESPN/ABC"). One request: ESPN's scoreboard for
 * the current week (the same feed the live poller reads), cached ten minutes and shared by every card. Each event's
 * national broadcasts come from competitions[0].geoBroadcasts / broadcasts. A game the feed doesn't list has no network
 * here, and the card shows none. Nothing is stored.
 */
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const ABBR: Record<string, string> = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX' };
const FRESH_MS = 10 * 60_000;
const SHOW: Record<string, string> = { fox: 'FOX', cbs: 'CBS', nbc: 'NBC', espn: 'ESPN', abc: 'ABC', 'prime video': 'Prime Video', netflix: 'Netflix', 'nfl network': 'NFL Network', youtube: 'YouTube', peacock: 'Peacock' };
const nice = (n: string) => SHOW[n.trim().toLowerCase()] ?? n.trim();

export type NetworkBoard = Record<string, string[]>;
let cached: { at: number; job: Promise<NetworkBoard> } | null = null;

const load = (): Promise<NetworkBoard> => {
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.job;
  const job = fetch(ESPN)
    .then((r) => (r.ok ? r.json() : { events: [] }))
    .then((d: { events?: Record<string, any>[] }) => {
      const out: NetworkBoard = {};
      (d.events ?? []).forEach((e) => {
        const c = e.competitions?.[0];
        if (!c) return;
        const side = (h: string) => {
          const a = c.competitors?.find((x: any) => x.homeAway === h)?.team?.abbreviation ?? '';
          return ABBR[a] ?? a;
        };
        const nets: string[] = [];
        const add = (n: unknown) => { if (typeof n === 'string' && n.trim() && !nets.includes(nice(n))) nets.push(nice(n)); };
        (c.geoBroadcasts ?? []).forEach((b: any) => add(b?.media?.shortName));
        if (!nets.length) (c.broadcasts ?? []).forEach((b: any) => (b?.names ?? []).forEach(add));
        if (nets.length) out[`${side('away')}@${side('home')}`] = nets;
      });
      return out;
    })
    .catch(() => {
      cached = null;
      return {};
    });
  cached = { at: Date.now(), job };
  return job;
};

/** The week's networks by "AWAY@HOME" (empty until loaded or when ESPN is unreachable) */
export const useNetworkBoard = (on = true): NetworkBoard | null => {
  const [board, setBoard] = useState<NetworkBoard | null>(null);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    void load().then((b) => alive && setBoard(b));
    return () => { alive = false; };
  }, [on]);
  return board;
};

/** A game's networks joined for display ("ESPN/ABC"), or '' when unknown */
export const netsLabel = (board: NetworkBoard | null, games: { away: string; home: string }[]): string => {
  if (!board) return '';
  const all: string[] = [];
  games.forEach((g) => (board[`${g.away}@${g.home}`] ?? []).forEach((n) => !all.includes(n) && all.push(n)));
  return all.join('/');
};
