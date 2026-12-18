import { useCallback, type MouseEvent, type ReactNode } from 'react';
import { useLeague } from '@/context/LeagueContext';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { peekKeyProps } from '@/components/peek/peekProps';
import { displayName } from '@/utils/displayName';
import { stripKeySuffix } from '@/utils/nameSuffix';
import { cn } from '@/lib/utils';
import { sitePos } from './gameModel';
import './spriteHit.css';
import { twoWayOf } from '@/utils/playerExtras';

/*
 * Every player sprite on the game page is a button that opens the site's quick look (components/peek) for him.
 * Only a sprite that maps to a league player is wrapped: real NFL legends and names the data can't match stay plain art.
 */

type Pool = Map<string, string | null>;
const pools = new WeakMap<object, Pool>();

/** POS:Name keys of the league, by exact key first, then the one suffixed match (nflverse names carry no "III", the sheet does) */
const poolOf = (all: () => { position: string; name: string; isRealLegend?: boolean }[]): Pool => {
  const hit = pools.get(all);
  if (hit) return hit;
  const m: Pool = new Map();
  all().forEach((p) => {
    if (p.isRealLegend) return;
    const k = `${p.position}:${displayName(p.name)}`;
    m.set(k, k);
    // a two-way player's other side is listed in the box score at that position (Travis Hunter at CB): same card
    const tw = twoWayOf(p.position, p.name);
    if (tw && !m.has(`${tw.p}:${displayName(p.name)}`)) m.set(`${tw.p}:${displayName(p.name)}`, k);
    const b = stripKeySuffix(k);
    if (b !== k && !m.has(b)) m.set(b, k);
    else if (b !== k && m.get(b) !== k) m.set(b, null);
  });
  pools.set(all, m);
  return m;
};

/** (name, game position) to the site's "POS:Name" key, or null when he isn't a league player */
export const useSpriteKey = () => {
  const { getAllPlayers } = useLeague();
  return useCallback(
    (name: string, pos: string): string | null => {
      const pool = poolOf(getAllPlayers);
      const full = `${sitePos(pos)}:${displayName(name)}`;
      return pool.get(full) ?? pool.get(stripKeySuffix(full)) ?? null;
    },
    [getAllPlayers],
  );
};

/** A sprite that opens his quick look on a tap (and on the press-and-hold the rest of the site has). No key: plain art. */
/** `passive`: the sprite sits inside something tappable (a stat row, a link): on a phone it takes no tap, the container's action wins (a hold still opens the quick look). */
export const SpriteHit = ({ k, name, children, className, passive }: { k: string | null | undefined; name: string; children: ReactNode; className?: string; passive?: boolean }) => {
  if (!k) return <>{children}</>;
  const open = (e: MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const keyboard = e.detail === 0;
    openPlayerPeek(k, keyboard ? r.left + r.width / 2 : e.clientX, keyboard ? r.top + r.height / 2 : e.clientY, { keyboard });
  };
  return (
    <button type="button" className={cn('gm-hit', passive && 'gm-hit--pass', className)} aria-label={`${displayName(name)}, quick look`} onClick={open} {...peekKeyProps(k)}>
      {children}
    </button>
  );
};

/** Hook form for a site that has a name and a game position */
export const SpriteHitOf = ({ name, pos, children, className }: { name: string; pos: string; children: ReactNode; className?: string }) => {
  const keyOf = useSpriteKey();
  return <SpriteHit k={keyOf(name, pos)} name={name} className={className}>{children}</SpriteHit>;
};
