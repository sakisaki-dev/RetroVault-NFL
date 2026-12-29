import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import GameSprite from '../../GameSprite';
import { ClubStrip, clubVars } from '@/components/arcade';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { useLeague } from '@/context/LeagueContext';
import { displayName, surnameOf } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { usePlayerSearch } from '@/utils/usePlayerSearch';
import { reducedMotion } from '@/utils/motion';
import { drawnAsSilhouette, useGameSprites, HELMETED_SILHOUETTES } from '@/utils/gameSprites';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { ArcadeButton } from '../ArcadeUI';
import { PICKS, keyOf, statById, type Course, type Hole } from './course';
import { Jumbotron, PlayerRow, useWide, type Golfer } from './golfUi';
import LinksScene from './LinksScene';

/**
 * One golfer's turn on a hole: the stadium in his club's colours, the hole card on the jumbotron, him on the tee box, and
 * a bench of five he fills from the search. Nothing here shows a number: no totals, no distance, no flight. The five
 * are locked in blind and only the reveal says how far they carried.
 */
const PickTurn = ({
  course,
  hole,
  holeNo,
  holes,
  golfer,
  figure,
  lockLabel,
  onLock,
  top,
  locked = [],
  taken,
  need = PICKS,
}: {
  course: Course;
  hole: Hole;
  holeNo: number;
  holes?: number;
  golfer: Golfer;
  /** him, standing on the tee */
  figure: ReactNode;
  lockLabel: string;
  onLock: (picks: string[]) => void;
  /** the scoreboard above the jumbotron in a match */
  top?: ReactNode;
  /** a match's draft: his picks from earlier turns this hole (kept, can't be taken off) */
  locked?: string[];
  /** a match's draft: players another golfer already took this hole (key -> golfer) */
  taken?: Map<string, string>;
  /** how many he has once this turn is done (a draft turn adds one) */
  need?: number;
}) => {
  const { getAllPlayers } = useLeague();
  const stat = statById(hole.stat);
  const [picks, setPicks] = useState<string[]>(locked);
  const [note, setNote] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const benchRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lockRef = useRef<HTMLButtonElement>(null);
  const holders = useMemo(() => getAllPlayers().filter((p) => !p.isRealLegend && stat.pos.includes(p.position)), [getAllPlayers, stat]);
  const wide = useWide();
  // a player the NFL edition would draw as the black silhouette stands on the bench as his club's helmet (HelmetOrBust)
  const sprites = useGameSprites();
  const silhouette = (p: Player) => !HELMETED_SILHOUETTES && !!sprites?.regular && drawnAsSilhouette(sprites.nfl, keyOf(p));
  const search = usePlayerSearch(holders, { limit: wide ? 6 : 5 });
  const rows = search.searching ? search.rows : [];
  // a wide screen types straight into the docked search
  useEffect(() => {
    if (wide) inputRef.current?.focus({ preventScroll: true });
  }, [wide]);
  const full = picks.length >= need;
  // dev server only: the hole's book for the WebKit play-through script (never in a build)
  useEffect(() => {
    if (import.meta.env.DEV)
      (window as unknown as { __gxHole?: unknown }).__gxHole = {
        ...hole,
        names: hole.book.map((k) => course.byKey.get(k)?.name),
        top: (course.pools.get(hole.stat) ?? []).slice(0, 8).map((e) => course.byKey.get(e.key)?.name),
        mid: (course.pools.get(hole.stat) ?? []).slice(40, 60).map((e) => course.byKey.get(e.key)?.name),
      };
  }, [course, hole]);

  const add = (p: Player) => {
    const key = keyOf(p);
    if (picks.includes(key)) {
      setNote(`${displayName(p.name)} is already on your bench`);
      return;
    }
    const who = taken?.get(key);
    if (who) {
      setNote(`${displayName(p.name)} is already on ${who}'s bench`);
      return;
    }
    if (full) return;
    setNote(null);
    search.setQuery('');
    // the new man jogs onto the bench (started before React adds him: the slot pulses now)
    const slot = benchRef.current?.children[picks.length] as HTMLElement | undefined;
    if (slot && !reducedMotion())
      slot.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const next = [...picks, key];
    setPicks(next);
    if (next.length >= need) {
      inputRef.current?.blur();
      window.setTimeout(() => lockRef.current?.focus({ preventScroll: true }), 60);
    }
  };
  const drop = (i: number) => {
    if (i < locked.length) return;
    setNote(null);
    setPicks((all) => all.filter((_, k) => k !== i));
  };

  const peek = (key: string) => (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    openPlayerPeek(key, r.left + r.width / 2, r.top + r.height / 2);
  };

  const input = (
    <input
      ref={inputRef}
      type="search"
      inputMode="search"
      autoComplete="off"
      enterKeyHint="go"
      placeholder={`Pick ${picks.length + 1} of ${PICKS}: search players…`}
      aria-label="Search players"
      value={search.query}
      onChange={(e) => {
        search.setQuery(e.target.value);
        setNote(null);
      }}
      onFocus={() => setFocus(true)}
      onBlur={() => window.setTimeout(() => setFocus(false), 150)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && rows[0]) add(rows[0]);
      }}
    />
  );
  const results = (
    <ul className={cn('gx-suggest', wide && 'is-docked')} role="listbox" aria-label="Players">
      {rows.map((p) => {
        const who = taken?.get(keyOf(p));
        return (
          <li key={keyOf(p)} role="option" aria-selected={false} aria-disabled={who ? true : undefined}>
            <button type="button" className={cn(who && 'is-taken')} disabled={!!who} onPointerDown={(e) => e.preventDefault()} onClick={() => add(p)}>
              <PlayerRow p={p} />
              {who && <span className="gx-taken">{who}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
  const lock = (
    <ArcadeButton ref={lockRef} tone="go" wide className="gx-lock" onClick={() => onLock(picks)}>
      {lockLabel} <span aria-hidden="true">▸</span>
    </ArcadeButton>
  );
  const noteEl = note && (
    <p className="gx-note" role="status">
      {note}
    </p>
  );

  return (
    <div className={cn('gx-turn', wide && 'is-wide')} style={clubVars(golfer.club)}>
      <div className="gx-main">
        {top}
        <Jumbotron hole={hole} stat={stat} holeNo={holeNo} holes={holes} club={golfer.club}>
          <span className="gx-live-tee">
            <ClubStrip club={golfer.club} size="sm" className="gx-live-strip">
              {golfer.name}
            </ClubStrip>
            <i>on the tee</i>
            <span className="gx-balls" aria-label={`${picks.length} of ${PICKS} picked`}>
              {Array.from({ length: PICKS }, (_, i) => (
                <b key={i} className={cn(i < picks.length && 'is-in')} />
              ))}
            </span>
          </span>
        </Jumbotron>

        <div className="gx-stage">
          <LinksScene club={golfer.club} holeNo={holeNo} label={`Hole ${holeNo}: ${golfer.name} on the tee`} tee={figure} />
          {/* the bench: his five, standing in a row on the sideline (phones; the dock lists them on a wide screen) */}
          {!wide && (
            <ol ref={benchRef} className="gx-bench" aria-label={`Your bench, ${picks.length} of ${PICKS}`}>
              {Array.from({ length: PICKS }, (_, i) => {
                const key = picks[i];
                const p = key ? course.byKey.get(key) : null;
                if (!p)
                  return (
                    <li key={`e${i}`} className={cn('gx-slot is-empty', i === picks.length && 'is-next')}>
                      <span className="gx-slot-ghost" aria-hidden="true" />
                      <span className="gx-slot-no">{i + 1}</span>
                    </li>
                  );
                const last = surnameOf(p.name);
                return (
                  <li key={key} className="gx-slot">
                    <button type="button" className="gx-slot-fig" aria-label={`${displayName(p.name)}, quick look`} data-player-key={key} onClick={peek(key)}>
                      {silhouette(p) ? <GameSprite player={p} team={bannerTeamOf(p)} kind="helmet" size="s" hoverName={false} className="is-helmet" /> : <GameSprite player={p} team={bannerTeamOf(p)} kind="figure" size="m" hoverName={false} eager />}
                    </button>
                    <span className={cn('gx-slot-nm', last.length > 8 && 'is-long')} style={clubVars(bannerTeamOf(p))}>
                      {last}
                    </span>
                    {i >= locked.length && (
                      <button type="button" className="gx-slot-x" aria-label={`Take ${displayName(p.name)} off the bench`} onClick={() => drop(i)}>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        {!wide && noteEl}
        {!wide && (
          <div className="gx-pickbar">
            {!full ? (
              <div className="gx-search">
                {input}
                {focus && rows.length > 0 && results}
              </div>
            ) : (
              lock
            )}
          </div>
        )}
      </div>

      {/* wide screens: the players dock on the right, always open (search, results, his five, lock in) */}
      {wide && (
        <aside className="gx-dock" aria-label="Players">
          {full ? lock : <div className="gx-search is-docked">{input}</div>}
          {noteEl}
          {rows.length > 0 && results}
          <ol ref={benchRef} className={cn('gx-five', rows.length > 0 && 'is-tight')} aria-label={`Your five, ${picks.length} of ${PICKS}`}>
            {Array.from({ length: PICKS }, (_, i) => {
              const key = picks[i];
              const p = key ? course.byKey.get(key) : null;
              if (!p)
                return (
                  <li key={`e${i}`} className={cn('gx-five-slot is-empty', i === picks.length && 'is-next')}>
                    <span className="gx-five-no">{i + 1}</span>
                    <span className="gx-five-ghost" aria-hidden="true" />
                  </li>
                );
              return (
                <li key={key} className="gx-five-slot" style={clubVars(bannerTeamOf(p))}>
                  <span className="gx-five-no">{i + 1}</span>
                  <button type="button" className="gx-five-row" aria-label={`${displayName(p.name)}, quick look`} data-player-key={key} onClick={peek(key)}>
                    <PlayerRow p={p} eager />
                  </button>
                  {i >= locked.length && (
                    <button type="button" className="gx-five-x" aria-label={`Take ${displayName(p.name)} off`} onClick={() => drop(i)}>
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </aside>
      )}
    </div>
  );
};

export default PickTurn;
