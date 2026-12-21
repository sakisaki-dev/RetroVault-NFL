/* eslint-disable @typescript-eslint/no-explicit-any -- ESPN JSON is untyped */
import { useEffect, useState } from 'react';
import { etInstant } from '@/utils/liveMatch';
import type { GameDetail } from '@/utils/nflGames';
import './watchOn.css';

/**
 * Where to watch a game still to play or under way (owner: "note which streaming services with logos right underneath
 * the lions v vikings black banner … with the relevant links"). The networks come from ESPN's scoreboard for the game's
 * day (its national broadcasts); each network maps to the services that stream it, by rule. NFL+ and YouTube TV carry
 * every network, and Sunday Ticket the out-of-market Sunday afternoon games on CBS and FOX. Logos are each service's own
 * site icon. Nothing is stored.
 */
export interface Service {
  name: string;
  url: string;
  domain: string;
  tone: string;
}
const S: Record<string, Service> = {
  cbs: { name: 'CBS', url: 'https://www.cbs.com/live-tv/stream/', domain: 'cbs.com', tone: '#1f5fff' },
  paramount: { name: 'Paramount+', url: 'https://www.paramountplus.com/', domain: 'paramountplus.com', tone: '#0064ff' },
  fox: { name: 'FOX One', url: 'https://www.foxone.com/', domain: 'foxone.com', tone: '#e4002b' },
  nbc: { name: 'NBC', url: 'https://www.nbc.com/live', domain: 'nbc.com', tone: '#f6b400' },
  peacock: { name: 'Peacock', url: 'https://www.peacocktv.com/', domain: 'peacocktv.com', tone: '#a5a5ff' },
  espn: { name: 'ESPN', url: 'https://www.espn.com/watch/', domain: 'espn.com', tone: '#d00' },
  abc: { name: 'ABC', url: 'https://abc.com/watch-live', domain: 'abc.com', tone: '#e5e5e5' },
  prime: { name: 'Prime Video', url: 'https://www.primevideo.com/', domain: 'primevideo.com', tone: '#1a98ff' },
  netflix: { name: 'Netflix', url: 'https://www.netflix.com/', domain: 'netflix.com', tone: '#e50914' },
  nflnet: { name: 'NFL Network', url: 'https://www.nfl.com/network/watch/nfl-network-live', domain: 'nfl.com', tone: '#013369' },
  youtube: { name: 'YouTube', url: 'https://www.youtube.com/', domain: 'youtube.com', tone: '#ff0000' },
  nflplus: { name: 'NFL+', url: 'https://www.nfl.com/plus/', domain: 'nfl.com', tone: '#013369' },
  yttv: { name: 'YouTube TV', url: 'https://tv.youtube.com/', domain: 'tv.youtube.com', tone: '#ff0000' },
  ticket: { name: 'Sunday Ticket', url: 'https://tv.youtube.com/learn/nflsundayticket/', domain: 'tv.youtube.com', tone: '#ff0000' },
};
/** ESPN's network name -> the services that show it */
const BY_NET: [RegExp, string[]][] = [
  [/^CBS/i, ['cbs', 'paramount']],
  [/^FOX/i, ['fox']],
  [/^NBC|PEACOCK/i, ['nbc', 'peacock']],
  [/^ESPN|^ABC/i, ['espn', 'abc']],
  [/PRIME|AMAZON/i, ['prime']],
  [/NETFLIX/i, ['netflix']],
  [/^NFL ?NET|^NFLN/i, ['nflnet']],
  [/YOUTUBE/i, ['youtube']],
];

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const ABBR: Record<string, string> = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX' };
const cache = new Map<string, Promise<Record<string, string[]>>>();
/** The day's games (by "AWAY@HOME") with their national networks */
const networksOn = (ymd: string) => {
  let job = cache.get(ymd);
  if (!job) {
    job = fetch(`${ESPN}?dates=${ymd.replace(/-/g, '')}`)
      .then((r) => (r.ok ? r.json() : { events: [] }))
      .then((d: { events?: Record<string, any>[] }) => {
        const out: Record<string, string[]> = {};
        (d.events ?? []).forEach((e) => {
          const c = e.competitions?.[0];
          if (!c) return;
          const side = (h: string) => {
            const a = c.competitors?.find((x: any) => x.homeAway === h)?.team?.abbreviation ?? '';
            return ABBR[a] ?? a;
          };
          const nets = new Set<string>();
          (c.geoBroadcasts ?? []).forEach((b: any) => b?.media?.shortName && nets.add(String(b.media.shortName)));
          (c.broadcasts ?? []).forEach((b: any) => (b?.names ?? []).forEach((n: string) => nets.add(n)));
          out[`${side('away')}@${side('home')}`] = [...nets];
        });
        return out;
      })
      .catch(() => ({}));
    cache.set(ymd, job);
  }
  return job;
};

const servicesFor = (nets: string[], sundayAfternoon: boolean): Service[] => {
  const keys: string[] = [];
  nets.forEach((n) => BY_NET.find(([re]) => re.test(n))?.[1].forEach((k) => !keys.includes(k) && keys.push(k)));
  if (!keys.length) return [];
  const broadcast = keys.some((k) => ['cbs', 'fox', 'nbc', 'abc', 'espn', 'nflnet'].includes(k));
  if (broadcast) keys.push('yttv');
  if (sundayAfternoon && keys.some((k) => k === 'cbs' || k === 'fox')) keys.push('ticket');
  keys.push('nflplus');
  return keys.map((k) => S[k]);
};

const Logo = ({ s }: { s: Service }) => {
  const [bad, setBad] = useState(false);
  if (bad) return <i className="wo-mono" style={{ background: s.tone }} aria-hidden>{s.name[0]}</i>;
  return <img src={`https://www.google.com/s2/favicons?domain=${s.domain}&sz=64`} alt="" width={20} height={20} loading="lazy" onError={() => setBad(true)} />;
};

/** The services for a game still to come (within a fortnight) or on now; null until known or outside that window */
export const useWatch = (g: GameDetail): Service[] | null => {
  const [list, setList] = useState<Service[] | null>(null);
  useEffect(() => {
    const kick = etInstant(g.date, g.time || '13:00');
    const now = Date.now();
    if (now - kick > 5 * 3600_000 || kick - now > 14 * 86400_000) return;
    let alive = true;
    const hour = Number((g.time || '13:00').split(':')[0]);
    const sun = new Date(Date.UTC(+g.date.slice(0, 4), +g.date.slice(5, 7) - 1, +g.date.slice(8, 10), 12)).getUTCDay() === 0;
    void networksOn(g.date).then((m) => {
      const nets = m[`${g.away}@${g.home}`] ?? [];
      if (alive) setList(servicesFor(nets, sun && hour < 19));
    });
    return () => { alive = false; };
  }, [g.date, g.time, g.away, g.home]);
  return list?.length ? list : null;
};

/**
 * The watch links, drawn inside the game's header (owner, 2026-12-21: "put the watch buttons in the big black header";
 * picked C for the phone, a watch bar along the header's foot with logo buttons, and A for desktop, a row of named
 * pills under the kickoff time in the scoreboard). `icons` drops the names; each link still says its service.
 */
export const WatchLinks = ({ list, icons, className, id }: { list: Service[]; icons?: boolean; className?: string; id?: string }) => (
  <nav id={id} className={className ? `wo ${className}` : 'wo'} aria-label="Where to watch">
    <span className="wo-k">Watch</span>
    <ul className="wo-row">
      {list.map((s) => (
        <li key={s.name}>
          <a href={s.url} target="_blank" rel="noopener noreferrer" className={icons ? 'wo-pill wo-ico' : 'wo-pill'} style={{ ['--wo' as string]: s.tone }} aria-label={`Watch on ${s.name}`} title={icons ? s.name : undefined}>
            <Logo s={s} />
            {!icons && <span>{s.name}</span>}
          </a>
        </li>
      ))}
    </ul>
  </nav>
);
