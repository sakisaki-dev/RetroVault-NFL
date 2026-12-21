/* eslint-disable @typescript-eslint/no-explicit-any -- ESPN JSON is untyped */
import { useEffect, useState } from 'react';

/**
 * TV networks per game for the Season page's kickoff times ("5:15 PM PT · ESPN/ABC"). One request per game day: ESPN's
 * scoreboard for that day (as WatchOn does), cached and shared by every card. Each event's
 * national broadcasts come from competitions[0].geoBroadcasts / broadcasts. A game the feed doesn't list has no network
 * here, and the card shows none. Nothing is stored.
 */
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const ABBR: Record<string, string> = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX' };
const FRESH_MS = 30 * 60_000;
const SHOW: Record<string, string> = { fox: 'FOX', cbs: 'CBS', nbc: 'NBC', espn: 'ESPN', abc: 'ABC', 'prime video': 'Prime Video', netflix: 'Netflix', 'nfl network': 'NFL Network', youtube: 'YouTube', peacock: 'Peacock' };
const nice = (n: string) => SHOW[n.trim().toLowerCase()] ?? n.trim();

export type NetworkBoard = Record<string, string[]>;
const days = new Map<string, { at: number; job: Promise<NetworkBoard> }>();

/** One day's games (ESPN's ?dates=YYYYMMDD), cached 30 minutes and shared */
const loadDay = (ymd: string): Promise<NetworkBoard> => {
  const hit = days.get(ymd);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.job;
  const job = fetch(`${ESPN}?dates=${ymd.replace(/-/g, '')}`)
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
      days.delete(ymd);
      return {};
    });
  days.set(ymd, { at: Date.now(), job });
  return job;
};

const DAY = 86_400_000;
/**
 * The networks for the games on the dates given (YYYY-MM-DD, Eastern as in the schedule), by "AWAY@HOME". Only dates from
 * yesterday to a week ahead are asked (at most 8 requests, one per distinct day), after first paint.
 */
export const useNetworkBoard = (dates: string[], on = true): NetworkBoard | null => {
  const [board, setBoard] = useState<NetworkBoard | null>(null);
  const key = [...new Set(dates)].sort().join(',');
  useEffect(() => {
    if (!on || !key) return;
    const now = Date.now();
    const want = key.split(',').filter((d) => {
      const t = Date.parse(`${d}T12:00:00Z`);
      return t > now - 1.5 * DAY && t < now + 8 * DAY;
    }).slice(0, 8);
    if (!want.length) return;
    let alive = true;
    const run = () => void Promise.all(want.map(loadDay)).then((all) => alive && setBoard(Object.assign({}, ...all)));
    const t = window.setTimeout(run, 400);
    return () => { alive = false; window.clearTimeout(t); };
  }, [key, on]);
  return board;
};

/** A game's networks joined for display ("ESPN/ABC"), or '' when unknown */
export const netsLabel = (board: NetworkBoard | null, games: { away: string; home: string }[]): string => {
  if (!board) return '';
  const all: string[] = [];
  games.forEach((g) => (board[`${g.away}@${g.home}`] ?? []).forEach((n) => !all.includes(n) && all.push(n)));
  return all.join('/');
};
