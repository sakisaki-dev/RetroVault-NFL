import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { clubVars } from '@/components/arcade';
import { displayName } from '@/utils/displayName';
import type { GamePlayer } from '@/utils/nflGames';
import './gameStats.css';

/**
 * The game page's "jump to his line": the play feed names a player ("C.Watson") and a tap on the name scrolls the Player
 * stats section to his row. The page provides the game's players and the jump; the feed reads names out of the play text.
 */

/** A player's id within one game (a name can repeat across the two clubs) */
export const pidOf = (p: Pick<GamePlayer, 'side' | 'name'>) => `${p.side}:${p.name}`;

export interface PlayerJump {
  players: GamePlayer[];
  /** the clubs, side 0 then 1 */
  clubs: [string, string];
  jump: (id: string) => void;
}
const Ctx = createContext<PlayerJump | null>(null);
export const PlayerJumpProvider = ({ value, children }: { value: PlayerJump | null; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>;

const SUFFIX = /\s+(jr|sr|ii|iii|iv|v)\.?$/i;
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Seg = string | { text: string; p: GamePlayer };

/** The play text cut into plain runs and the names of this game's players, as ESPN writes them ("J.Love", "A.St. Brown") or in full.
 * A form two players share is left as text (never guessed). */
const useMatcher = (players: GamePlayer[] | undefined) =>
  useMemo(() => {
    if (!players?.length) return null;
    const forms = new Map<string, GamePlayer | null>();
    const put = (f: string, p: GamePlayer) => {
      if (f.length < 4) return;
      const had = forms.get(f);
      forms.set(f, had === undefined || had === p ? p : null);
    };
    players.forEach((p) => {
      const parts = displayName(p.name).trim().split(/\s+/);
      if (parts.length < 2) return;
      const last = parts.slice(1).join(' ').replace(SUFFIX, '');
      put(`${parts[0][0]}.${last}`, p);
      put(`${parts[0]} ${last}`, p);
      put(displayName(p.name), p);
    });
    const keys = [...forms.keys()].filter((k) => forms.get(k)).sort((a, b) => b.length - a.length);
    if (!keys.length) return null;
    const re = new RegExp(`(^|[^A-Za-z.'])(${keys.map(esc).join('|')})(?![A-Za-z])`, 'g');
    return (text: string): Seg[] => {
      const out: Seg[] = [];
      let at = 0;
      re.lastIndex = 0;
      for (let m = re.exec(text); m; m = re.exec(text)) {
        const start = m.index + m[1].length;
        if (start > at) out.push(text.slice(at, start));
        out.push({ text: m[2], p: forms.get(m[2])! });
        at = start + m[2].length;
      }
      if (at < text.length) out.push(text.slice(at));
      return out;
    };
  }, [players]);

/** A play's text with each player of the game a small club-colour strip that jumps to his line (plain text without the page's jump) */
export const PlayText = ({ text }: { text: string }) => {
  const ctx = useContext(Ctx);
  const match = useMatcher(ctx?.players);
  if (!ctx || !match) return <>{text}</>;
  return (
    <>
      {match(text).map((s, i) =>
        typeof s === 'string' ? (
          s
        ) : (
          <button
            key={i}
            type="button"
            className="gs-inl"
            style={clubVars(ctx.clubs[s.p.side])}
            title={`${displayName(s.p.name)}: his line in this game`}
            onClick={() => ctx.jump(pidOf(s.p))}
          >
            {s.text}
          </button>
        ),
      )}
    </>
  );
};
