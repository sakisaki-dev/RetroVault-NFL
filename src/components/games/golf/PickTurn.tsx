import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import GameSprite from '../../GameSprite';
import { ClubStrip, clubVars } from '@/components/arcade';
import { openPlayerPeek } from '@/components/peek/PlayerPeek';
import { useLeague } from '@/context/LeagueContext';
import { displayName } from '@/utils/displayName';
import { bannerTeamOf } from '@/utils/playerExtras';
import { usePlayerSearch } from '@/utils/usePlayerSearch';
import { reducedMotion } from '@/utils/motion';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import { ArcadeButton } from '../ArcadeUI';
import { PICKS, keyOf, statById, type Course, type Hole } from './course';
import { Jumbotron, type Golfer } from './golfUi';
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
}) => {
  const { getAllPlayers } = useLeague();
  const stat = statById(hole.stat);
  const [picks, setPicks] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const benchRef = useRef<HTMLOListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lockRef = useRef<HTMLButtonElement>(null);
  const holders = useMemo(() => getAllPlayers().filter((p) => !p.isRealLegend && stat.pos.includes(p.position)), [getAllPlayers, stat]);
  const search = usePlayerSearch(holders, { limit: 6 });
  const rows = search.searching ? search.rows : [];
  const full = picks.length >= PICKS;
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
    if (full) return;
    setNote(null);
    search.setQuery('');
    // the new man jogs onto the bench (started before React adds him: the slot pulses now)
    const slot = benchRef.current?.children[picks.length] as HTMLElement | undefined;
    if (slot && !reducedMotion())
      slot.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.08)', offset: 0.35 }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    const next = [...picks, key];
    setPicks(next);
    if (next.length >= PICKS) {
      inputRef.current?.blur();
      window.setTimeout(() => lockRef.current?.focus({ preventScroll: true }), 60);
    }
  };
  const drop = (i: number) => {
    setNote(null);
    setPicks((all) => all.filter((_, k) => k !== i));
  };

  return (
    <div className="gx-turn" style={clubVars(golfer.club)}>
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
        {/* the bench: his five, standing in a row on the sideline */}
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
            return (
              <li key={key} className="gx-slot">
                <button
                  type="button"
                  className="gx-slot-fig"
                  aria-label={`${displayName(p.name)}, quick look`}
                  data-player-key={key}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    openPlayerPeek(key, r.left + r.width / 2, r.top + r.height / 2);
                  }}
                >
                  <GameSprite player={p} team={bannerTeamOf(p)} kind="figure" size="s" hoverName={false} eager />
                </button>
                <span className={cn('gx-slot-nm', displayName(p.name).split(' ').slice(-1)[0].length > 9 && 'is-long')} style={clubVars(bannerTeamOf(p))}>
                  {displayName(p.name).split(' ').slice(-1)[0]}
                </span>
                <button type="button" className="gx-slot-x" aria-label={`Take ${displayName(p.name)} off the bench`} onClick={() => drop(i)}>
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {note && (
        <p className="gx-note" role="status">
          {note}
        </p>
      )}
      <div className="gx-pickbar">
        {!full ? (
          <div className="gx-search">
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
            {focus && rows.length > 0 && (
              <ul className="gx-suggest" role="listbox" aria-label="Players">
                {rows.map((p) => (
                  <li key={keyOf(p)} role="option" aria-selected={false}>
                    <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => add(p)}>
                      <span className="gx-sug-fig">
                        <GameSprite player={p} kind="bust" size="s" hoverName={false} />
                      </span>
                      <ClubStrip club={bannerTeamOf(p)} size="sm" className="gx-sug-strip">
                        {displayName(p.name)}
                      </ClubStrip>
                      <span className="gx-sug-pos">{p.position}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <ArcadeButton ref={lockRef} tone="go" wide className="gx-lock" onClick={() => onLock(picks)}>
            {lockLabel} <span aria-hidden="true">▸</span>
          </ArcadeButton>
        )}
      </div>
    </div>
  );
};

export default PickTurn;
