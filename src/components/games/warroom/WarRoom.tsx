import { createPortal } from 'react-dom';
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import GameSprite from '@/components/GameSprite';
import { SpriteHit } from '@/components/game/spriteHit';
import { PodiumStage } from '@/components/season/NflSeasonExtras';
import ShareImageButton from '@/components/share/ShareImageButton';
import SharePosterFrame from '@/components/share/SharePosterFrame';
import PixelLoader from '@/components/ui/PixelLoader';
import { IS_NFL } from '@/config/edition';
import TeamLogo from '@/components/brand/TeamLogo';
import { useCurrentClub } from '@/utils/club';
import { useJerseyNumbers } from '@/utils/jerseys';
import { displayName, firstAndLast } from '@/utils/displayName';
import { reducedMotion } from '@/utils/motion';
import { NFL_TEAMS, findNFLTeam } from '@/utils/nflTeams';
import { usePlayoffOdds } from '@/utils/playoffOdds';
import { ArcadeButton, Confetti } from '../ArcadeUI';
import HowToStrip from '../HowToStrip';
import { InfoTip } from '@/components/ui/InfoTip';
import { teamLook } from '../rosterKit';
import { loadGameStat, saveGameStat, type GamePlayer } from '../gameUtils';
import { withSeed } from '../rng';
import type { MpTurn } from '../passPlay/types';
import { BOARDS, CHANCES, boardsFor, dealBoard, type Bank, type Board, type Locker } from './bank';
import { useCaseBank } from './useCaseBank';
import './warroom.css';
import AutoLogo from '@/components/brand/AutoLogo';

/**
 * War Room, draft night: twelve sealed prospect cards on the club's big board, each hiding a league player. Pick your
 * guy, then take three calls: tap another card and, with both scouting folders open on the GM's desk, trade (both stay
 * sealed) or keep (the card you passed on opens on the draft-ticker TV: the one you missed). After the third call your
 * pick is announced at the podium. Values are the arcade's own rating (the official OVR, or SZN). Each card's scouting
 * facts come from bank.ts (rules over the data).
 */

type Phase = 'pick' | 'steal' | 'decide' | 'done';

interface Move {
  /** the case looked at */
  no: number;
  /** your case at the time */
  from: number;
  action: 'swap' | 'keep';
}

interface Game {
  id: number;
  board: Locker[];
  mine: number | null;
  moves: Move[];
  opened: number[];
  /** cases you swapped away (sealed until the end) */
  passed: number[];
  looking: number | null;
  phase: Phase;
}

interface Reveal {
  no: number;
  kind: 'missed' | 'final';
}

const BEST_KEY = 'warroom:best';
const BOARD_KEY = 'warroom:board';
const pad2 = (n: number) => String(n).padStart(2, '0');
const BOARD_LABEL: Record<Board, string> = { ALL: 'All', QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OL: 'OL', DL: 'DL', LB: 'LB', DB: 'DB', K: 'K' };
const PHONE_PATH =
  'M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z';
/** phones and narrow tablets: the desk sits under the board */
const stacked = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches;
const glide = (el: Element | null, block: ScrollLogicalPosition) => el?.scrollIntoView({ block, behavior: reducedMotion() ? 'auto' : 'smooth' });

/** Club-colour name strip (a banner, never an underline) */
const NamePlate = ({ p, small }: { p: GamePlayer; small?: boolean }) => {
  const { first, last } = firstAndLast(p.name);
  const look = teamLook(p);
  return (
    <span className={cn('wrd-strip', small && 'sm')} style={look.vars}>
      {look.team && <AutoLogo src={look.team.logoUrl} alt="" aria-hidden="true" loading="lazy" />}
      <span>
        <small>{first}</small>
        <b>{last}</b>
      </span>
    </span>
  );
};

// ---------- the big board ----------

type Mark = 'mine' | 'look' | 'passed' | 'missed' | 'swapped' | null;
const MARK_LABEL: Record<Exclude<Mark, null>, string> = { mine: 'Your guy', look: 'On the line', passed: 'Traded', missed: 'Missed', swapped: 'Traded' };

/** His head and shoulders: GameSprite's plain bust for everyone, whole-pixel scaled (a faceless player's helmet comes from the sprite itself) */
const CardBust = ({ player }: { player: GamePlayer }) => <GameSprite player={player} kind="bust" size="l" hoverName={false} />;

/** One prospect card on the magnetic board: sealed (number, a blacked-out bust, a big ?), or open (club colours and crest, his bust, rating, number) */
const Card = ({
  l,
  idx,
  open,
  mark,
  actionable,
  revealDelay,
  anon,
  number,
  onTap,
}: {
  l: Locker;
  idx: number;
  open: boolean;
  mark: Mark;
  actionable: boolean;
  revealDelay: number;
  /** the one blacked-out bust every sealed card shows (the same on all twelve, so it gives nothing away) */
  anon: GamePlayer | null;
  /** his jersey number, for the watermark */
  number: number | null;
  onTap: (l: Locker) => void;
}) => {
  const ref = useRef<HTMLLIElement>(null);
  const wasOpen = useRef(open);
  // opened by the game (a keep, or the end): the card flips over on the board, staggered
  useLayoutEffect(() => {
    if (open && !wasOpen.current && ref.current && !reducedMotion()) {
      ref.current.animate(
        [
          { transform: 'perspective(700px) rotateY(90deg)', opacity: 0.3 },
          { transform: 'perspective(700px) rotateY(-8deg)', opacity: 1, offset: 0.7 },
          { transform: 'perspective(700px) rotateY(0deg)', opacity: 1 },
        ],
        { duration: 480, delay: revealDelay, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' },
      );
    }
    wasOpen.current = open;
  }, [open, revealDelay]);

  const look = teamLook(l.player);
  const style = { ...(open ? look.vars : null), animationDelay: `${idx * 35}ms` } as CSSProperties;
  const rib = mark === 'mine' || mark === 'look' ? MARK_LABEL[mark] : null;
  const cls = cn('wrd-card', open ? 'open' : 'sealed', mark && `m-${mark}`, actionable && 'can');
  if (open)
    return (
      <li ref={ref} className={cls} style={style} data-no={l.no}>
        <span className="wrd-cbody">
          {look.team && (
            <span className="wrd-crest" aria-hidden="true">
              <TeamLogo team={look.team} size={150} decorative />
            </span>
          )}
          {number != null && (
            <span className="wrd-jno num" aria-hidden="true">
              {number}
            </span>
          )}
          <span className="wrd-bust">
            <SpriteHit k={l.key} name={l.player.name}>
              <CardBust player={l.player} />
            </SpriteHit>
          </span>
          <span className="wrd-ctop" aria-hidden="true">
            <span className="wrd-cpos">{l.player.position}</span>
            <b className="wrd-cval num">{l.value}</b>
          </span>
          {mark === 'mine' && <span className="wrd-mag" aria-hidden="true" />}
          {mark === 'missed' && <span className="wrd-tag missed">Missed</span>}
          {mark === 'swapped' && <span className="wrd-tag">Traded</span>}
        </span>
        <NamePlate p={l.player} small />
      </li>
    );
  return (
    <li ref={ref} className={cls} style={style} data-no={l.no}>
      <button type="button" className="wrd-card-in" disabled={!actionable} onClick={() => onTap(l)} aria-label={`Card ${l.no}${mark ? `, ${MARK_LABEL[mark]}` : ''}`}>
        <span className="wrd-band">
          <b>{pad2(l.no)}</b>
          <small>{mark === 'passed' ? 'Traded' : 'Sealed'}</small>
        </span>
        <span className="wrd-cbody">
          {anon && (
            <span className="wrd-bust anon" aria-hidden="true">
              <GameSprite player={anon} kind="bust" size="l" hoverName={false} />
            </span>
          )}
          <span className="wrd-q" aria-hidden="true">?</span>
          {mark === 'mine' && <span className="wrd-mag" aria-hidden="true" />}
          {mark === 'passed' && <span className="wrd-stamp-traded" aria-hidden="true">Traded</span>}
        </span>
        {rib && <span className="wrd-rib">{rib}</span>}
      </button>
    </li>
  );
};

/** The ratings in play, low to high; each one is struck through as its card opens */
const Ratings = ({ board, opened, got }: { board: Locker[]; opened: Set<number>; got: number | null }) => {
  const sorted = [...board].sort((a, b) => a.value - b.value);
  const half = Math.ceil(sorted.length / 2);
  return (
    <ol
      className="wrd-vals"
      aria-label={`Ratings in play, still sealed: ${sorted
        .filter((l) => !opened.has(l.no))
        .map((l) => l.value)
        .join(', ')}`}
    >
      {sorted.map((l, i) => (
        <li key={l.no} className={cn('num', i >= half && 'hi', opened.has(l.no) && (l.no === got ? 'got' : 'gone'))}>
          {l.value}
        </li>
      ))}
    </ol>
  );
};

/** The three phone lines: the next one rings; a used line wears T (traded) or K (kept) */
const Lines = ({ moves, ringing }: { moves: Move[]; ringing: number | null }) => (
  <span className="wrd-lines" role="img" aria-label={`${CHANCES - moves.length} of ${CHANCES} calls left`}>
    {Array.from({ length: CHANCES }, (_, i) => {
      const m = moves[i];
      return (
        <i key={i} className={cn('wrd-line', m ? `used ${m.action}` : 'live', !m && i === ringing && 'next')}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d={PHONE_PATH} />
          </svg>
          <em>{m ? (m.action === 'swap' ? 'T' : 'K') : i + 1}</em>
        </i>
      );
    })}
  </span>
);

// ---------- the GM's desk ----------

/** A manila scouting folder: the card number on its tab, the clues as rows (lined up against the other folder's) */
const Folder = ({ l, tone, label, rows, blank, reveal, className }: { l: Locker | null; tone: 'a' | 'b'; label: string; rows: number; blank?: string; reveal?: boolean; className?: string }) => (
  <div className={cn('wrd-folder', tone, !l && 'empty', className)} style={{ gridRow: `1 / span ${rows + 2}` }} aria-label={l ? `${label}: card ${l.no}` : label} role="group">
    <div className="wrd-ftab">
      <b className="num">{l ? pad2(l.no) : '--'}</b>
      <i>{label}</i>
      {l && reveal && <b className="wrd-ftab-val num">{l.value}</b>}
    </div>
    {l
      ? Array.from({ length: rows }, (_, i) => (
          <p key={l.bullets[i]?.id ?? `x${i}`} className={cn('wrd-clue', !l.bullets[i] && 'none')}>
            {l.bullets[i]?.text ?? ' '}
          </p>
        ))
      : Array.from({ length: rows }, (_, i) => (
          <p key={i} className="wrd-clue none">
            {i === 0 ? blank : ' '}
          </p>
        ))}
    {l && reveal && (
      <span className="wrd-fname">
        <NamePlate p={l.player} small />
      </span>
    )}
  </div>
);

/** The notepad: one line per call */
const CallLog = ({ moves, byNo, opened, started }: { moves: Move[]; byNo: (n: number) => Locker | null; opened: Set<number>; started: boolean }) => (
  <ol className="wrd-log" aria-label="Call log">
    {Array.from({ length: CHANCES }, (_, i) => {
      const m = moves[i];
      if (!m)
        return (
          <li key={i} className="wait">
            <i>Line {i + 1}</i>
            <span>{started ? 'Waiting' : '—'}</span>
            <b>??</b>
          </li>
        );
      const away = byNo(m.action === 'keep' ? m.no : m.from)!;
      const shown = opened.has(away.no);
      const last = firstAndLast(away.player.name).last;
      const text =
        m.action === 'keep'
          ? `Kept ${pad2(m.from)} · ${pad2(m.no)} ${shown ? `was ${last}` : 'opened'}`
          : `Traded ${pad2(m.from)} for ${pad2(m.no)}${shown ? ` · ${pad2(m.from)} was ${last}` : ''}`;
      return (
        <li key={i} className={cn(m.action, shown && 'shown')} style={shown ? teamLook(away.player).vars : undefined}>
          <i>Line {i + 1}</i>
          <span>{text}</span>
          <b className="num">{shown ? away.value : '??'}</b>
        </li>
      );
    })}
  </ol>
);

// ---------- the reveals ----------

type Tier = 'high' | 'mid' | 'low';
const FLASHES = 14;

/** The overlay both reveals sit in (on the page body: the arcade section is transformed, which would pin a fixed layer to it) */
const useOverlayClose = (onDone: () => void) => {
  const root = useRef<HTMLDivElement>(null);
  const close = () => {
    const el = root.current;
    if (!el || reducedMotion()) return onDone();
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    a.onfinish = () => startTransition(onDone);
  };
  return { root, close };
};

/** Focus the reveal's button once the beat has played */
const useLateFocus = (ms: number) => {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const tm = window.setTimeout(() => btn.current?.focus({ preventScroll: true }), reducedMotion() ? 0 : ms);
    return () => window.clearTimeout(tm);
  }, [ms]);
  return btn;
};

/** A keep: the card you passed on comes up on the draft-ticker TV */
const TickerTV = ({ l, kept, tier, onDone }: { l: Locker; kept: number; tier: Tier; onDone: () => void }) => {
  const look = teamLook(l.player);
  const { root, close } = useOverlayClose(onDone);
  const btn = useLateFocus(1300);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) return;
    const q = (s: string) => el.querySelector<HTMLElement>(s);
    const ease = 'cubic-bezier(.2,.9,.3,1)';
    const anims = [
      q('.wrd-ov-dim')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: 'both' }),
      q('.wrd-tv')?.animate([{ opacity: 0, transform: 'translateY(24px) scale(0.94)' }, { opacity: 1, transform: 'translateY(0) scale(1)' }], { duration: 320, easing: ease, fill: 'both' }),
      // the set warms up: a bright line that opens into the picture
      q('.wrd-tv-scr')?.animate([{ transform: 'scaleY(0.02)', opacity: 0.6 }, { transform: 'scaleY(0.02)', opacity: 1, offset: 0.35 }, { transform: 'scaleY(1)', opacity: 1 }], {
        duration: 420,
        delay: 160,
        easing: 'cubic-bezier(.5,0,.2,1)',
        fill: 'both',
      }),
      q('.wrd-tv-fig')?.animate(
        [
          { opacity: 0, transform: 'translateY(26px) scale(0.8)' },
          { opacity: 1, transform: 'translateY(-4px) scale(1.04)', offset: 0.7 },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 560, delay: 520, easing: ease, fill: 'both' },
      ),
      q('.wrd-tv .wrd-stamp')?.animate([{ opacity: 0, transform: 'scale(2.6) rotate(-16deg)' }, { opacity: 1, transform: 'scale(0.94) rotate(-6deg)', offset: 0.8 }, { opacity: 1, transform: 'scale(1) rotate(-6deg)' }], {
        duration: 380,
        delay: 950,
        easing: 'cubic-bezier(.6,0,.9,.5)',
        fill: 'both',
      }),
      ...[...el.querySelectorAll<HTMLElement>('.wrd-tv-tail > *')].map((x, i) =>
        x.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 300, delay: 1050 + i * 90, easing: ease, fill: 'both' }),
      ),
    ];
    return () => anims.forEach((a) => a?.cancel());
  }, [root]);
  const tick = `Draft ticker · card ${pad2(l.no)} · you kept card ${pad2(kept)} · `;
  return createPortal(
    <div ref={root} className={cn('arcade wrd-ov missed', `t-${tier}`)} role="dialog" aria-modal="true" aria-label="The one you missed">
      <span className="wrd-ov-dim" aria-hidden="true" />
      <div className="wrd-tv">
        <div className="wrd-tv-scr" style={look.vars}>
          <div className="wrd-tick" aria-hidden="true">
            <span>
              {tick}
              {tick}
            </span>
          </div>
          {look.team && <AutoLogo className="wrd-tv-logo" src={look.team.logoUrl} alt="" aria-hidden="true" />}
          <span className="wrd-kick">You passed on</span>
          <span className="wrd-tv-fig">
            <SpriteHit k={l.key} name={l.player.name}>
              <GameSprite player={l.player} kind="figure" size="l" hoverName={false} />
            </SpriteHit>
          </span>
          <span className="wrd-tv-id">
            <NamePlate p={l.player} />
            <b className="wrd-stamp num">{l.value}</b>
          </span>
          <div className="wrd-tv-tail">
            <ul className="wrd-tv-facts" aria-label="Scouting report">
              {l.bullets.map((b) => (
                <li key={b.id}>{b.text}</li>
              ))}
            </ul>
            <ArcadeButton ref={btn} tone="green" wide onClick={close}>
              Back to the board
            </ArcadeButton>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

/** The final: at the podium, in the current club's stadium, the pick card rises over the lectern */
const PickPodium = ({
  l,
  club,
  pickNo,
  tier,
  verdict,
  line,
  won,
  onDone,
}: {
  l: Locker;
  club: string | null;
  pickNo: number | null;
  tier: Tier;
  verdict: string;
  line: string;
  won: boolean;
  onDone: () => void;
}) => {
  const look = teamLook(l.player);
  const clubTeam = findNFLTeam(club);
  const { root, close } = useOverlayClose(onDone);
  const btn = useLateFocus(2300);
  const { first, last } = firstAndLast(l.player.name);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || reducedMotion()) return;
    const q = (s: string) => el.querySelector<HTMLElement>(s);
    const qa = (s: string) => [...el.querySelectorAll<HTMLElement>(s)];
    const ease = 'cubic-bezier(.2,.9,.3,1)';
    const anims = [
      q('.wrd-ov-dim')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: 'both' }),
      q('.wrd-pod')?.animate([{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 320, easing: ease, fill: 'both' }),
      // the house lights hold, then the commissioner's card comes up from behind the lectern
      q('.wrd-pod-night')?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }], { duration: 900, delay: 100, fill: 'both' }),
      q('.wrd-pick')?.animate(
        [
          { opacity: 0, transform: 'translateY(70px) scale(0.82)' },
          { opacity: 1, transform: 'translateY(-6px) scale(1.03)', offset: 0.75 },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 760, delay: 800, easing: ease, fill: 'both' },
      ),
      q('.wrd-pick .wrd-stamp')?.animate([{ opacity: 0, transform: 'scale(2.6) rotate(-16deg)' }, { opacity: 1, transform: 'scale(0.94) rotate(4deg)', offset: 0.8 }, { opacity: 1, transform: 'scale(1) rotate(4deg)' }], {
        duration: 380,
        delay: 1600,
        easing: 'cubic-bezier(.6,0,.9,.5)',
        fill: 'both',
      }),
      // camera flashes in the crowd (a big pick), or the room goes quiet (a low one)
      ...(tier === 'high'
        ? qa('.wrd-flashes i').map((x, i) =>
            x.animate([{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: 'scale(1.2)', offset: 0.15 }, { opacity: 0, transform: 'scale(0.6)' }], {
              duration: 420,
              delay: 1650 + ((i * 137) % 900),
              easing: 'ease-out',
              fill: 'both',
            }),
          )
        : []),
      ...(tier === 'low' ? [q('.wrd-pod-hush')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 1700, fill: 'both' })] : []),
      ...qa('.wrd-pod-foot > *').map((x, i) =>
        x.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 320, delay: 1900 + i * 110, easing: ease, fill: 'both' }),
      ),
    ];
    return () => anims.forEach((a) => a?.cancel());
  }, [root, tier]);
  const lead = club ? `With ${pickNo ? `pick ${pickNo}` : 'their pick'}, the ${club} select` : 'With the pick';
  return createPortal(
    <div ref={root} className={cn('arcade wrd-ov final', `t-${tier}`, won && 'won')} role="dialog" aria-modal="true" aria-label="Your pick">
      <span className="wrd-ov-dim" aria-hidden="true" />
      <div className="wrd-pod">
        <PodiumStage team={club ?? ''} className="wrd-pod-stage">
          <span className="wrd-kick">The pick is in</span>
          <span className="wrd-flashes" aria-hidden="true">
            {tier === 'high' && Array.from({ length: FLASHES }, (_, i) => <i key={i} style={{ left: `${(i * 37 + 6) % 94}%`, top: `${10 + ((i * 23) % 34)}%` }} />)}
          </span>
          <div className="wrd-pick" style={look.vars}>
            <small>{lead}</small>
            <div className="wrd-pick-who">
              <span className="wrd-pick-fig">
                <SpriteHit k={l.key} name={l.player.name}>
                  <GameSprite player={l.player} kind="figure" size="m" hoverName={false} action={won ? 'celebrate' : 'idle'} />
                </SpriteHit>
              </span>
              <span className="wrd-pick-nm">
                <span>{first}</span>
                <b>{last}</b>
                <i>
                  {look.team && <AutoLogo src={look.team.logoUrl} alt="" aria-hidden="true" />}
                  {l.player.position} · {look.team?.name ?? look.name}
                </i>
              </span>
            </div>
            <b className="wrd-stamp num">{l.value}</b>
          </div>
          <span className="wrd-lectern" aria-hidden="true">
            {clubTeam && <AutoLogo src={clubTeam.logoUrl} alt="" />}
          </span>
          <span className="wrd-pod-hush" aria-hidden="true" />
          <span className="wrd-pod-night" aria-hidden="true" />
        </PodiumStage>
        <div className="wrd-pod-foot">
          <b className={cn('wrd-verdict', won ? 'won' : 'lost')}>{verdict}</b>
          <span className="wrd-vline">{line}</span>
          <ArcadeButton ref={btn} tone="go" wide onClick={close}>
            See the board
          </ArcadeButton>
        </div>
      </div>
    </div>,
    document.body,
  );
};

// ---------- the game ----------

const WarRoom = ({ players, ovrMap, mp }: { players: GamePlayer[]; ovrMap: Map<string, number>; mp?: MpTurn }) => {
  const bank = useCaseBank(players, ovrMap);
  const { numberFor } = useJerseyNumbers();
  const ownClub = useCurrentClub();
  // the projected first round of the next draft (scripts/nfl/playoff_odds.py), by average slot
  const odds = usePlayoffOdds(IS_NFL);
  const order = odds?.draft?.order ?? [];
  // the club in the room: the save's current club; the NFL edition has none, so the club on the clock (the projected first pick)
  const clubTeam = findNFLTeam(ownClub) ?? (ownClub ? null : (NFL_TEAMS.find((t) => t.abbreviation === order[0]) ?? null));
  const club = clubTeam?.name ?? ownClub;
  // its slot in that order; no projection, no number
  const pickNo = clubTeam && order.includes(clubTeam.abbreviation) ? order.indexOf(clubTeam.abbreviation) + 1 : null;
  // Pass-and-play: everyone in a round gets the same twelve cases (seeded), on the full board
  const [boardKind, setBoardKind] = useState<Board>(() => (mp ? 'ALL' : (BOARDS[loadGameStat(BOARD_KEY, 0)] ?? 'ALL')));
  // A match turn ends with your case still sealed: it opens on the podium, so the board isn't given away to the next player
  const [sealed, setSealed] = useState(false);
  const mpSeed = mp ? `${mp.seed}:warroom` : null;
  const [game, setGame] = useState<Game | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [best, setBest] = useState(() => loadGameStat(BEST_KEY, -1));
  const [confetti, setConfetti] = useState<number | false>(false);
  // a decision is playing out on the desk (the folders trade places): the buttons wait
  const [busy, setBusy] = useState(false);
  const deskRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const foldersRef = useRef<HTMLDivElement>(null);

  const deal = useCallback((b: Bank, kind: Board) => {
    setReveal(null);
    setBusy(false);
    setGame({ id: Date.now(), board: withSeed(mpSeed, () => dealBoard(b, 'scout', kind)), mine: null, moves: [], opened: [], passed: [], looking: null, phase: 'pick' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mpSeed]);

  useEffect(() => {
    if (!bank || game) return;
    // a saved board this pool can't deal (no kickers in it, say) falls back to ALL
    const kind = boardsFor(bank).includes(boardKind) ? boardKind : 'ALL';
    if (kind !== boardKind) setBoardKind(kind);
    deal(bank, kind);
  }, [bank, game, deal, boardKind]);

  const opened = useMemo(() => new Set(game?.opened ?? []), [game?.opened]);
  const boards = useMemo(() => (bank ? boardsFor(bank) : BOARDS), [bank]);
  // the unlit figure on every sealed card: one fixed pool player, the same on all twelve
  const anon = useMemo(() => players.find((p) => p.position === 'WR') ?? players[0] ?? null, [players]);

  if (!bank || !game)
    return (
      <div className="wrd wrd-loading">
        <PixelLoader label="Opening the war room" />
      </div>
    );

  const byNo = (n: number | null) => game.board.find((l) => l.no === n) ?? null;
  const mineL = byNo(game.mine);
  const lookL = byNo(game.looking);
  const done = game.phase === 'done';
  // everything you passed on: the cases you kept away from (missed) and the ones you swapped away
  const touched = game.moves
    .map((m) => (m.action === 'keep' ? m.no : m.from))
    .map(byNo)
    .filter((l): l is Locker => !!l);
  const bestTouched = touched.reduce<Locker | null>((a, l) => (!a || l.value > a.value ? l : a), null);
  const won = !!mineL && (!bestTouched || mineL.value >= bestTouched.value);
  const rank = mineL ? [...game.board].sort((a, b) => b.value - a.value).findIndex((l) => l.no === mineL.no) + 1 : 0;
  const verdict = !mineL ? '' : rank === 1 ? 'Best on the board' : won ? 'Steal of the draft' : 'Left one on the table';
  const verdictLine = !mineL
    ? ''
    : bestTouched && !won
      ? `${displayName(bestTouched.player.name)} (${bestTouched.value}) got away. Yours ranks ${rank} of ${game.board.length}.`
      : `Ranks ${rank} of ${game.board.length}${bestTouched ? `, above all ${touched.length} you passed on` : ''}.`;

  const finish = (g: Game) => {
    if (mp) {
      // the match keeps every case sealed (the missed ones close again) until the podium
      const mine = g.board.find((l) => l.no === g.mine);
      setGame({ ...g, phase: 'steal', looking: null, opened: [] });
      setSealed(true);
      window.setTimeout(() => mp.end(mine?.value ?? 0), reducedMotion() ? 0 : 500);
      return;
    }
    setGame({ ...g, phase: 'steal' });
    setReveal({ no: g.mine!, kind: 'final' });
  };

  const tap = (l: Locker) => {
    if (game.phase === 'pick') {
      startTransition(() => setGame({ ...game, mine: l.no, phase: 'steal' }));
      return;
    }
    if (sealed || reveal || busy) return;
    // your own card: its folder is on the desk
    if (l.no === game.mine) {
      if (stacked()) glide(deskRef.current, 'center');
      return;
    }
    if (game.phase !== 'steal' || opened.has(l.no) || game.passed.includes(l.no)) return;
    startTransition(() => setGame({ ...game, looking: l.no, phase: 'decide' }));
    // on a phone the desk is under the board: bring both folders and the buttons up
    if (stacked()) requestAnimationFrame(() => requestAnimationFrame(() => glide(deskRef.current, 'center')));
  };

  const decide = (action: 'swap' | 'keep') => {
    if (!game.looking || !game.mine || busy) return;
    const move: Move = { no: game.looking, from: game.mine, action };
    const last = game.moves.length + 1 >= CHANCES;
    const apply = () => {
      setBusy(false);
      if (action === 'swap') {
        const next: Game = { ...game, mine: game.looking, passed: [...game.passed, game.mine!], moves: [...game.moves, move], looking: null, phase: 'steal' };
        if (last) finish(next);
        else {
          setGame(next);
          if (stacked()) glide(boardRef.current, 'start');
        }
      } else {
        setGame({ ...game, moves: [...game.moves, move], looking: null, phase: 'steal' });
        setReveal({ no: move.no, kind: 'missed' });
      }
    };
    const box = foldersRef.current;
    if (!box || reducedMotion()) return apply();
    setBusy(true);
    // trade: the two folders change places on the desk and the two cards lift on the board; keep: yours lifts
    const a = box.querySelector<HTMLElement>('.wrd-folder.a');
    const b = box.querySelector<HTMLElement>('.wrd-folder.b');
    const dx = a && b ? b.getBoundingClientRect().left - a.getBoundingClientRect().left : 0;
    const lift = (n: number) =>
      boardRef.current
        ?.querySelector<HTMLElement>(`.wrd-card[data-no="${n}"]`)
        ?.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-10px) scale(1.06)' }, { transform: 'translateY(0) scale(1)' }], { duration: 420, easing: 'ease-in-out' });
    if (action === 'swap' && a && b) {
      a.animate([{ transform: 'translate(0, 0)' }, { transform: `translate(${Math.round(dx / 2)}px, -16px)` }, { transform: `translate(${Math.round(dx)}px, 0)` }], { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
      b.animate([{ transform: 'translate(0, 0)' }, { transform: `translate(${Math.round(-dx / 2)}px, 16px)` }, { transform: `translate(${Math.round(-dx)}px, 0)` }], { duration: 420, easing: 'ease-in-out', fill: 'forwards' });
      lift(move.from);
      lift(move.no);
    } else if (a) {
      a.animate([{ transform: 'translateY(0) scale(1)' }, { transform: 'translateY(-10px) scale(1.04)' }, { transform: 'translateY(0) scale(1)' }], { duration: 360, easing: 'ease-out' });
      lift(move.from);
    }
    window.setTimeout(() => startTransition(apply), action === 'swap' ? 440 : 380);
  };

  const closeReveal = () => {
    if (!reveal) return;
    setReveal(null);
    if (reveal.kind === 'missed') {
      const next = { ...game, opened: [...game.opened, reveal.no] };
      setGame(next);
      // the card flips on the board, then (after the third call) your pick is announced
      if (next.moves.length >= CHANCES) window.setTimeout(() => finish(next), reducedMotion() ? 0 : 900);
      else if (stacked()) glide(boardRef.current, 'start');
      return;
    }
    // the final: your card, then everything else, opens on the board
    const all = game.board.map((l) => l.no);
    setGame({ ...game, phase: 'done', opened: [...game.opened, ...all.filter((n) => !game.opened.includes(n))] });
    if (mineL) {
      if (mineL.value > loadGameStat(BEST_KEY, -1)) {
        saveGameStat(BEST_KEY, mineL.value);
        setBest(mineL.value);
      }
      if (won) setConfetti(Date.now());
    }
  };

  const pickBoard = (b: Board) => {
    setBoardKind(b);
    saveGameStat(BOARD_KEY, BOARDS.indexOf(b));
    deal(bank, b);
  };

  const line = game.moves.length + 1;
  const prompt = sealed
    ? 'Locked in · it opens on the podium'
    : game.phase === 'pick'
      ? 'Pick your guy off the big board'
      : done
        ? verdict
        : game.phase === 'decide'
          ? `Card ${pad2(game.looking ?? 0)} on line ${line}: trade or keep?`
          : reveal || game.moves.length >= CHANCES
            ? 'The pick is in'
            : `Line ${line} of ${CHANCES}: tap a card to take the call`;
  const markOf = (l: Locker): Mark => {
    // sealed for the next player: no marks that say which cases this turn liked
    if (sealed) return null;
    if (l.no === game.mine) return 'mine';
    if (l.no === game.looking) return 'look';
    if (game.moves.some((x) => x.no === l.no && x.action === 'keep')) return 'missed';
    if (game.passed.includes(l.no)) return done ? 'swapped' : 'passed';
    return null;
  };
  const revealL = reveal ? byNo(reveal.no) : null;
  const revealRank = revealL ? [...game.board].sort((a, b) => b.value - a.value).findIndex((l) => l.no === revealL.no) + 1 : 0;
  const revealTier: Tier = revealRank <= 3 ? 'high' : revealRank >= 9 ? 'low' : 'mid';
  const ringing = !sealed && !done && game.mine != null && game.moves.length < CHANCES ? game.moves.length : null;
  const rows = Math.max(3, ...game.board.map((l) => l.bullets.length));
  const canDecide = game.phase === 'decide' && !!lookL && !busy && !reveal;
  const roomVars = (clubTeam ? { '--club': `hsl(${clubTeam.primaryColor})`, '--club2': `hsl(${clubTeam.secondaryColor})` } : {}) as CSSProperties;

  let folders: ReactNode;
  if (sealed) folders = <Folder l={null} tone="a" label="Your guy" rows={rows} blank="Locked in" />;
  else if (done && mineL)
    folders = (
      <>
        <Folder key={`a-${game.id}-done`} l={mineL} tone="a" label="Your pick" rows={rows} reveal />
        <Folder key={`b-${game.id}-done`} l={bestTouched} tone="b" label="Best you passed" rows={rows} reveal blank="Kept every call" />
      </>
    );
  else
    folders = (
      <>
        <Folder key={`a-${game.id}-${game.mine ?? 'none'}`} l={mineL} tone="a" label="Your guy" rows={rows} blank="Pick a card" className={mineL ? 'new' : undefined} />
        <Folder key={`b-${game.id}-${game.looking ?? 'none'}`} l={lookL} tone="b" label="On the line" rows={rows} blank={mineL ? 'No call yet' : '—'} className={lookL ? 'new' : undefined} />
      </>
    );

  return (
    <div className={cn('wrd', `ph-${game.phase}`, sealed && 'is-sealed')}>
      <Confetti fire={confetti} />
      <HowToStrip
        id="warroom"
        steps={[
          <>Twelve sealed prospect cards, each hiding a league player. Pick your guy.</>,
          <>Three calls: tap another card to read both scouting folders, then trade (both stay sealed) or keep (his card opens: the one you missed).</>,
          <>After the third call your pick is announced. Beat everything you passed on.</>,
        ]}
      />

      <section className="wrd-room" style={roomVars} aria-label="War room">
        {clubTeam && <AutoLogo className="wrd-room-logo" src={clubTeam.logoUrl} alt="" aria-hidden="true" />}
        <header className="wrd-top">
          <span className="wrd-sign">
            <i>Draft night</i>
            <b>War Room</b>
            <InfoTip label="About the scouting folders" className="absolute -right-2 -top-2 !h-4 !w-4">
              {bank.facts.length.toLocaleString('en-US')} scouting facts · {bank.templates} rules · {bank.pool.size.toLocaleString('en-US')} players
            </InfoTip>
          </span>
          {pickNo && odds?.draft ? (
            <span className="wrd-slot" title={`The ${club}' slot in the projected ${odds.draft.year} first round`}>
              {clubTeam && <AutoLogo src={clubTeam.logoUrl} alt="" aria-hidden="true" />}
              <span>
                <i>{odds.draft.year} draft</i>
                <b className="num">Pick {pickNo}</b>
              </span>
            </span>
          ) : (
            <span aria-hidden="true" />
          )}
          <Lines moves={sealed ? [] : game.moves} ringing={ringing} />
        </header>
        <p className={cn('wrd-say', done && (won ? 'won' : 'lost'))} aria-live="polite">
          {prompt}
        </p>

        <div className="wrd-main">
          <div className="wrd-bigboard" ref={boardRef}>
            <div className="wrd-bb-h">
              <b>Big board</b>
              {!mp && (
                <div className="wrd-chips" role="group" aria-label="Board" style={{ ['--n' as string]: boards.length }}>
                  {boards.map((b) => (
                    <button key={b} type="button" className="wrd-chip" aria-pressed={b === boardKind} onClick={() => pickBoard(b)}>
                      {BOARD_LABEL[b]}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <ol className="wrd-cards" aria-label="Prospect cards">
              {game.board.map((l, i) => {
                const isOpen = opened.has(l.no);
                const actionable =
                  !sealed &&
                  !busy &&
                  !reveal &&
                  (game.phase === 'pick' || (game.phase === 'steal' && !isOpen && !game.passed.includes(l.no)));
                return (
                  <Card
                    key={`${game.id}-${l.no}`}
                    l={l}
                    idx={i}
                    open={isOpen}
                    mark={markOf(l)}
                    actionable={actionable}
                    revealDelay={done ? (l.no === game.mine ? 0 : 200 + i * 70) : 0}
                    anon={anon}
                    number={isOpen ? numberFor(l.player) : null}
                    onTap={tap}
                  />
                );
              })}
            </ol>
            <Ratings board={game.board} opened={opened} got={done ? game.mine : null} />
          </div>

          <div className="wrd-desk" ref={deskRef}>
            <div className="wrd-folders" ref={foldersRef} style={{ gridTemplateRows: `auto repeat(${rows}, auto) auto` }}>
              {folders}
            </div>
            {done && mineL && !mp ? (
              <div className="wrd-acts">
                <ArcadeButton tone="go" onClick={() => deal(bank, boardKind)}>
                  New draft
                </ArcadeButton>
                <ShareImageButton
                  shareKey={`warroom-${game.id}`}
                  fileName={`war-room-${mineL.value}.png`}
                  title="War Room"
                  label="Share"
                  className="wrd-share"
                  eager={false}
                  poster={() => (
                    <SharePosterFrame width={360}>
                      <div className="wrd-poster">
                        <span className="wrd-sign">
                          <i>Draft night · {BOARD_LABEL[boardKind]}</i>
                          <b>War Room</b>
                        </span>
                        <span className="wrd-poster-verdict">{verdict}</span>
                        <span className="wrd-poster-fig">
                          <GameSprite player={mineL.player} kind="figure" size="l" hoverName={false} />
                        </span>
                        <NamePlate p={mineL.player} />
                        <b className="wrd-poster-val num">{mineL.value}</b>
                        <span className="wrd-poster-line">
                          {game.moves.map((m) => (m.action === 'swap' ? 'Trade' : 'Keep')).join(' · ')}
                          {bestTouched ? ` · best passed ${bestTouched.value}` : ''}
                        </span>
                      </div>
                    </SharePosterFrame>
                  )}
                />
              </div>
            ) : !sealed ? (
              <div className="wrd-acts sticky">
                <ArcadeButton tone="sky" disabled={!canDecide} onClick={() => decide('swap')}>
                  Trade{lookL && <small>for {pad2(lookL.no)}</small>}
                </ArcadeButton>
                <ArcadeButton tone="green" disabled={!canDecide} onClick={() => decide('keep')}>
                  Keep{mineL && <small>{pad2(mineL.no)}</small>}
                </ArcadeButton>
              </div>
            ) : null}
            {!sealed && <CallLog moves={game.moves} byNo={byNo} opened={opened} started={game.mine != null} />}
            {done && (
              <p className="wrd-foot">
                <span>{verdictLine}</span>
                {best >= 0 && (
                  <span className="wrd-best">
                    Best pick <b className="num">{best}</b>
                  </span>
                )}
              </p>
            )}
          </div>
        </div>
      </section>

      {reveal && revealL && reveal.kind === 'missed' && (
        <TickerTV key={`${game.id}-${reveal.no}-m`} l={revealL} kept={game.mine ?? 0} tier={revealTier} onDone={closeReveal} />
      )}
      {reveal && revealL && reveal.kind === 'final' && (
        <PickPodium
          key={`${game.id}-${reveal.no}-f`}
          l={revealL}
          club={club}
          pickNo={pickNo}
          tier={revealTier}
          verdict={verdict}
          line={verdictLine}
          won={won}
          onDone={closeReveal}
        />
      )}
    </div>
  );
};

export default WarRoom;
