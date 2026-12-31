import { TAB_ROOT_EVENT, useSectionRequest } from '@/utils/sectionLink';
import { IS_NFL } from '@/config/edition';
import { useArrive, useReveal } from '@/components/motion/Reveal';
import { Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import '../games/arcade.css';
import '../games/arcadeHall.css';
import ModeArt from '../games/ModeArt';
import { ERAS, type Era } from '@/utils/gamePool';
import { FilterGroup, SettingsPopover } from '@/components/controls';
import GameToggles, { useGameSettings } from '../games/GameToggles';
import { isInLeague } from '@/components/InLeague';
import { ArcadeButton, Lamp } from '../games/ArcadeUI';
import { HomeNews } from '../news/WhatChanged';
import { ArcadeRatingContext, STAT_KEYS, loadGameStat, saveGameStat, useGamePlayers, type ArcadeRating, type GamePlayer } from '../games/gameUtils';
import { fnv1a } from '@/utils/edition';
import PixelLoader from '@/components/ui/PixelLoader';
import { useLeague } from '@/context/LeagueContext';
import { CAREER_LABEL } from '@/config/ovr';
import { reducedMotion } from '@/utils/motion';
import { ArcadeToggle } from '@/components/arcade';
import { MP_FORMATS } from '../games/passPlay/formats';
import type { MpTurn } from '../games/passPlay/types';
import { lazyRetry } from '@/utils/lazyRetry';
import { ptDayKey } from '@/utils/tz';

/** Each game loads (JS and CSS) only when its cabinet opens; the hall stays light. */
const GuessTheLegend = lazyRetry(() => import('../games/GuessTheLegend'));
const HigherOrLower = lazyRetry(() => import('../games/HigherOrLower'));
const LeagueGrid = lazyRetry(() => import('../games/LeagueGrid'));
const BlindRank = lazyRetry(() => import('../games/BlindRank'));
const PerfectSeason = lazyRetry(() => import('../games/PerfectSeason'));
const KeepCut = lazyRetry(() => import('../games/KeepCut'));
const Imposter = lazyRetry(() => import('../games/Imposter'));
const SixDegrees = lazyRetry(() => import('../games/SixDegrees'));
const OverUnder = lazyRetry(() => import('../games/OverUnder'));
const BuildALegend = lazyRetry(() => import('../games/BuildALegend'));
const WarRoom = lazyRetry(() => import('../games/warroom/WarRoom'));
const FourDowns = lazyRetry(() => import('../games/fourDowns/FourDowns'));
const GridironLinks = lazyRetry(() => import('../games/golf/GridironLinks'));
const PassPlayHost = lazyRetry(() => import('../games/passPlay/PassPlayHost'));
const GOLF_BEST_KEY = 'golf:best'; // mirrors games/golf/GridironLinks

type GameId = 'rank' | 'perfect' | 'kc' | 'legend' | 'hol' | 'grid' | 'imposter' | 'sixdeg' | 'ou' | 'build' | 'warroom' | 'downs' | 'golf';

/** A personal best for the cabinet's score plate: a short label and the value. */
interface Best {
  k: string;
  v: string;
}

interface GameDef {
  id: GameId;
  title: string;
  /** One line for the cabinet */
  pitch: string;
  /** The full rule: the featured cabinet and the screen reader description (each game has its own how-to strip) */
  rule: string;
  /** The rule when the arcade is on SZN (owner: "in the season toggle show season stats"), where it differs */
  ruleSzn?: string;
  color: string;
  /** This browser's best, or null before the first finished game */
  record: () => Best | null;
  /** `ovrMap` is the official OVR over the full game pool (same numbers as the stats pages) */
  render: (players: GamePlayer[], ovrMap: Map<string, number>, mp?: MpTurn) => ReactNode;
}

const best = (key: string, k: string, fmt: (n: number) => string) => (): Best | null => {
  const v = loadGameStat(key, -1);
  return v >= 0 ? { k, v: fmt(v) } : null;
};

const firstSentence = (t: string) => t.split(/(?<=\.)\s/)[0];

const GAMES: GameDef[] = [
  {
    id: 'perfect',
    title: 'Can you go 18–0?',
    pitch: 'Draft sealed prospects, then play the season. Go unbeaten.',
    rule: "Draft nine sealed prospects from partial stat lines, pick a franchise and play 14 games plus four playoff rounds. You won't learn who they are until the season ends.",
    color: 'var(--turf)',
    record: () => {
      const w = loadGameStat(STAT_KEYS.perfectWins, -1);
      return w >= 0 ? { k: 'Best season', v: `${w}-${loadGameStat(STAT_KEYS.perfectLosses, 0)}` } : null;
    },
    render: (players, ovrMap) => <PerfectSeason players={players} ovrMap={ovrMap} />,
  },
  {
    id: 'rank',
    title: 'Blind Rank',
    pitch: 'Slot five players by rating, blind.',
    rule: `Five players arrive one at a time. Slot each from 1 to 5 by rating (${CAREER_LABEL}, or SZN) before you see who comes next. No moving them later.`,
    color: 'var(--gold)',
    record: best(STAT_KEYS.rankBest, 'Best round', (n) => `${n}/10`),
    render: (players, ovrMap, mp) => <BlindRank players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'kc',
    title: 'Keep 3, Cut 3',
    pitch: 'Six players, three roster spots. Every call is final.',
    rule: `Six players arrive one at a time. Keep the three highest ratings (${CAREER_LABEL}, or SZN) and cut the rest. Every call is final.`,
    color: 'var(--flag)',
    record: () => {
      const n = loadGameStat(STAT_KEYS.kcRounds, 0);
      return n ? { k: 'Right keeps', v: `${loadGameStat(STAT_KEYS.kcCorrect, 0)}/${n * 3}` } : null;
    },
    render: (players, ovrMap, mp) => <KeepCut players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'legend',
    title: 'Guess the Legend',
    pitch: 'Name the mystery player. Every miss opens a clue.',
    rule: 'Six clues, one per miss. Clue 1 scores 5; all six scores nothing.',
    color: 'var(--sky)',
    record: best(STAT_KEYS.legendBest, 'Best streak', String),
    render: (players, ovrMap, mp) => <GuessTheLegend players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'hol',
    title: 'Higher or Lower',
    pitch: 'More or fewer? One wrong call ends the run.',
    rule: 'Call more or fewer on career stats and awards. One wrong call ends the streak.',
    ruleSzn: "Call more or fewer on this season's stats. One wrong call ends the streak.",
    color: '#ff8a3d',
    record: best(STAT_KEYS.holBest, 'Best streak', String),
    render: (players, ovrMap, mp) => <HigherOrLower players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'grid',
    title: 'League Grid',
    pitch: 'Nine squares where clubs meet honours. Fill them all.',
    rule: 'Fill all nine cells with a player who fits both the row and the column. Nine guesses, no repeats.',
    color: '#b48cff',
    record: best(STAT_KEYS.gridBest, 'Best grid', (n) => `${n}/9`),
    render: (players, ovrMap, mp) => <LeagueGrid players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'imposter',
    title: "Who's the Imposter?",
    pitch: "Five share a hidden trait. Find the one who doesn't.",
    rule: "Five players share a hidden trait. One doesn't. Find the imposter.",
    color: '#ff6fa8',
    record: best('imposter:best', 'Best streak', String),
    render: (players, ovrMap, mp) => <Imposter players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'sixdeg',
    title: IS_NFL ? 'Six Degrees of the NFL' : 'Six Degrees of Ikarras',
    pitch: 'Link two players through clubs, eras and lineages.',
    rule: 'Connect the start player to the target through teammates, eras, family and lineages. Every link is a stroke and hints cost one. Beat par to keep the streak.',
    color: '#5ce0c6',
    record: best('sixdeg:best', 'Best streak', String),
    render: (players, ovrMap, mp) => <SixDegrees players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'ou',
    title: 'Over/Under',
    pitch: 'Five career prop lines. Take the over or the under.',
    ruleSzn: "Five prop lines on this season's numbers. Take the over or the under, stake 1–3 units on each, or parlay all five for 5×. Lines tighten as your streak grows.",
    rule: 'Five career prop lines from the book. Take the over or the under, stake 1–3 units on each, or parlay all five for 5×. Lines tighten as your streak grows.',
    color: '#3ddc84',
    record: best('ou:best', 'Bankroll', (n) => `${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}u`),
    render: (players, ovrMap, mp) => <OverUnder players={players} ovrMap={ovrMap} mp={mp} />,
  },
  {
    id: 'build',
    title: 'Build-a-Legend',
    pitch: 'Steal traits off real players. Build a perfect clone.',
    rule: 'Spin the reel to land on a league player, then steal one of his play-style traits for your creation. Fill every slot and find out who he plays like: hit 95% for a perfect clone.',
    color: '#e0a3ff',
    record: best('build:best', 'Best match', (n) => `${Math.round(n)}%`),
    render: (players, ovrMap) => <BuildALegend players={players} ovrMap={ovrMap} />,
  },
  {
    id: 'warroom',
    title: 'War Room',
    pitch: 'Draft night. Twelve sealed prospect cards: read the scouting folders, then trade or keep.',
    rule: 'Twelve sealed prospect cards each hide a league player. Pick your guy, then take three calls, comparing scouting folders: trade (both stay sealed) or keep (the other opens: the one you missed). Then your pick is announced.',
    color: '#ffb347',
    record: best('warroom:best', 'Best pick', String),
    render: (players, ovrMap, mp) => <WarRoom players={players} ovrMap={ovrMap} mp={mp} />,
  },
  // NFL edition only: its category bank is built from the NFL data (scripts/nfl/category_bank.py)
  ...(IS_NFL
    ? [
        {
          id: 'downs' as const,
          title: 'Four Downs',
          pitch: 'Sixteen players, four hidden groups. Four downs to find them.',
          rule: 'Sixteen players hide four groups of four: a college, a draft, an award, a club pair, a birthday. Pick four and snap; a miss costs a down, and the fourth miss is a turnover.',
          color: '#ffc83d',
          record: best('fourdowns:best', 'Best streak', String),
          render: (players: GamePlayer[], _ovr: Map<string, number>, mp?: MpTurn) => <FourDowns players={players} mp={mp} />,
        },
        // NFL golf (games/golf): stat-total holes built by rules over the NFL data
        {
          id: 'golf' as const,
          title: 'Gridiron Links',
          pitch: 'Pick five blind, then watch the shots land. 2–4 players.',
          rule: 'Each hole is a career stat and a target. Pick five players (in pass and play, take turns one pick at a time in snake order, and a player can only be picked once); nobody sees a number until the reveal, where the shots fly one at a time. Within 5% is par, closer is a birdie or an eagle, more than 10% over is out of bounds. Pass and play for 2–4, or solo nine a day.',
          color: '#9be15d',
          record: () => {
            const v = loadGameStat(GOLF_BEST_KEY, -999);
            return v > -999 ? { k: 'Best round', v: v === 0 ? 'E' : v > 0 ? `+${v}` : `−${-v}` } : null;
          },
          render: () => <GridironLinks />,
        },
      ]
    : []),
];

/** A link straight into a game (#games/<id>), read once before the router tidies the hash. */
const bootGame = (() => {
  try {
    return /^#\/?(?:games|arcade)\/([a-z]+)/.exec(window.location.hash)?.[1] ?? null;
  } catch {
    return null;
  }
})();

const LAST_KEY = 'retroVault:games:arcade:last';
const readLast = (): GameId | null => {
  try {
    const v = localStorage.getItem(LAST_KEY);
    return GAMES.some((g) => g.id === v) ? (v as GameId) : null;
  } catch {
    return null;
  }
};
const writeLast = (id: GameId) => {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // storage unavailable: no Continue button next time
  }
};

/** Game of the day: the Pacific date hashed, so everyone gets the same cabinet all day and a new one at midnight. */
const gameOfTheDay = (now: Date): GameDef => {
  const day = ptDayKey(now);
  return GAMES[fnv1a(`arcade-gotd:${day}`) % GAMES.length];
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const mcVars = (g: GameDef) => ({ '--mc': g.color }) as CSSProperties;

/** The score plate: a personal best, or "New" before the first game. */
const ScorePlate = ({ rec, className }: { rec: Best | null; className: string }) => (
  <span className={className}>
    {rec ? (
      <>
        <i>{rec.k}</i>
        <b className="num">{rec.v}</b>
      </>
    ) : (
      <>
        <i>Insert coin</i>
        <b className="new">New</b>
      </>
    )}
  </span>
);

/**
 * The Game of the day art, scaled to fill its CRT screen: the mode art is drawn at a fixed size, so measure it at
 * scale 1 and zoom it to the screen (about 78% of the width, 70% of the height), re-measured on resize.
 */
const FitArt = ({ children }: { children: ReactNode }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1.15);
  useEffect(() => {
    const art = ref.current;
    const screen = art?.parentElement;
    if (!art || !screen) return;
    const measure = () => {
      const prev = art.style.zoom;
      art.style.zoom = '1';
      const w = art.offsetWidth;
      const h = art.offsetHeight;
      art.style.zoom = prev;
      if (!w || !h) return;
      const next = Math.min((screen.clientWidth * 0.78) / w, (screen.clientHeight * 0.7) / h, 3.2);
      setFit(Math.max(1, Math.round(next * 100) / 100));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(screen);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="hall-feature-art" style={{ zoom: fit }}>
      {children}
    </div>
  );
};

const GamesTab = () => {
  const sawGame = useRef(false);
  // first visit this session: the hall plays its arrival (src/hooks/arrive.css); the cabinets power on as their row scrolls in
  const arrive = useArrive<HTMLElement>();
  const cabsIn = useReveal<HTMLUListElement>();
  const [includeLegends, setIncludeLegends] = useState(() => loadGameStat(STAT_KEYS.includeLegends, 1) !== 0);
  // Which rating the games rank by (owner, 2026-11-23): CAR (career, everyone; default) or SZN (this season, actives only)
  const [rating, setRating] = useState<ArcadeRating>(() => (loadGameStat('rating:szn', 0) ? 'szn' : 'car'));
  const ruleOf = (g: GameDef) => (rating === 'szn' && g.ruleSzn) || g.rule;
  // The era a game draws its players from, by career span (all / 2020s / 2010s / 2000s); CAR mode only, SZN is this season
  const [era, setEra] = useState<Era>(() => ERAS[loadGameStat('era', 0)]?.id ?? 'all');
  const [game, setGame] = useState<GameId | null>(() => (GAMES.some((g) => g.id === bootGame) ? (bootGame as GameId) : null));
  // Pass-and-play (owner: "give the relevant games across the arcade multiplayer features"): 2-4 people, one device
  const [multi, setMulti] = useState(false);
  const [mpLive, setMpLive] = useState(false);
  // Each game keeps its own Players (All / Active) and Rating (SZN / OVR) choice; the hall's switch seeds a game with none saved
  const gs = useGameSettings(game, rating);
  const effRating: ArcadeRating = game ? gs.settings.rating : rating;
  const leagueState = useLeague();
  const { players: rawPlayers, league, legends, ovrMap, legendsLoaded, dataVersion } = useGamePlayers(includeLegends, effRating, era);
  // Active only: SZN already is; otherwise the active league players. Too few left (under 40): keep the game playable with everyone and say so.
  const MIN_ACTIVE = 40;
  const wantActive = !!game && gs.activeOnly;
  const activeOnly = useMemo(() => rawPlayers.filter((p) => isInLeague(p)), [rawPlayers]);
  const widened = wantActive && effRating !== 'szn' && activeOnly.length < MIN_ACTIVE;
  const players = wantActive && !widened ? activeOnly : rawPlayers;
  const poolNote = widened ? `Only ${activeOnly.length} active players here, so all players are in` : null;
  const [last, setLast] = useState<GameId | null>(readLast);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cameFrom = useRef<GameId | null>(null);
  const active = GAMES.find((g) => g.id === game) ?? null;
  const featured = useMemo(() => gameOfTheDay(new Date()), []);

  // Screen switches: into a game, bring its title bar into view (under the sticky site header) and focus it; back on the landing, return to the cabinet that was opened and focus it.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const behavior: ScrollBehavior = reducedMotion() ? 'auto' : 'smooth';
    if (game) {
      const bar = headingRef.current?.closest('.gamebar');
      if (bar) {
        // land the title bar just under the sticky site header (Header.tsx publishes its height)
        const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-h')) || 0;
        // offsetTop ignores the section's entrance transform, which getBoundingClientRect would include
        let top = 0;
        for (let el = bar as HTMLElement | null; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
        window.scrollTo({ top: Math.max(0, top - headerH - 8), behavior });
      }
      headingRef.current?.focus({ preventScroll: true });
      return;
    }
    const cab = cameFrom.current ? document.querySelector<HTMLElement>(`.arcade .cab[data-game="${cameFrom.current}"]`) : null;
    if (cab) {
      cab.scrollIntoView({ block: 'center', behavior: 'auto' });
      cab.focus({ preventScroll: true });
    } else headingRef.current?.focus({ preventScroll: true });
  }, [game]);

  const toggleRating = () => {
    const next: ArcadeRating = rating === 'szn' ? 'car' : 'szn';
    setRating(next);
    saveGameStat('rating:szn', next === 'szn' ? 1 : 0);
  };

  const toggleLegends = () => {
    const next = !includeLegends;
    setIncludeLegends(next);
    saveGameStat(STAT_KEYS.includeLegends, next ? 1 : 0);
  };

  // The open cabinet is in the URL (#arcade?g=<id>) as its own history entry, so Back or the edge swipe returns to the
  // cabinet list instead of leaving the Arcade, and a game can be linked (UX audit 1.5)
  const gameInUrl = () => (window.location.hash.match(/[?&]g=([\w-]+)/)?.[1]?.toLowerCase() ?? null) as GameId | null;
  const writeUrl = (id: GameId | null) => {
    try {
      const st = (window.history.state ?? {}) as Record<string, unknown>;
      const path = window.location.hash.split('?')[0] || '#arcade';
      if (id) {
        const url = `${path}?g=${id}`;
        if (gameInUrl()) window.history.replaceState(st, '', url);
        else window.history.pushState({ ...st, rvGame: 1 }, '', url);
      } else if (gameInUrl()) {
        // our own entry: step back to the list's entry; a linked game (no entry of ours) just drops the ?g
        if (st.rvGame) window.history.back();
        else window.history.replaceState(st, '', path);
      }
    } catch {
      /* history not available: the game still opens and closes */
    }
  };
  const open = (id: GameId | null, fromUrl = false) => {
    if (!fromUrl) writeUrl(id);
    // Gridiron Links is a pass-and-play game first (owner: "this is mainly a PVP game")
    setMulti(id === 'golf');
    setMpLive(false);
    if (id) {
      writeLast(id);
      setLast(id);
    } else cameFrom.current = game;
    setGame(id);
  };

  useSectionRequest('games', (v) => { if (GAMES.some((x) => x.id === v)) open(v as GameId); });
  // a direct link to one cabinet: #games?g=<id>
  useEffect(() => {
    const id = gameInUrl();
    if (id && GAMES.some((x) => x.id === id)) open(id, true);
    // a game id the Arcade does not have leaves no stale ?g= in the address (UX audit ARCADE-17)
    else if (id) {
      try { window.history.replaceState(window.history.state, '', window.location.hash.split('?')[0] || '#arcade'); } catch { /* history blocked */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Back / Forward between the list and a cabinet
  const gameRef = useRef(game);
  gameRef.current = game;
  useEffect(() => {
    const sync = () => {
      const id = gameInUrl();
      const next = id && GAMES.some((x) => x.id === id) ? id : null;
      if (next !== gameRef.current) open(next, true);
    };
    // a second tap on the Arcade tab goes back to the cabinet list (UX audit 2.6)
    const root = (e: Event) => {
      if ((e as CustomEvent).detail === 'games' && gameRef.current) open(null);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener(TAB_ROOT_EVENT, root);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(TAB_ROOT_EVENT, root);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Records are read on each render of the landing, so a new best shows as soon as you come back.
  const records = GAMES.map((g) => g.record());
  const played = records.filter(Boolean).length;
  const featuredRec = records[GAMES.indexOf(featured)];
  const resume = last && last !== featured.id ? GAMES.find((g) => g.id === last) ?? null : null;

  const marquee = (
    <header className="hall-marquee" aria-label="Arcade">
      <span className="hall-rays" aria-hidden="true" />
      <div className="hall-marquee-in">
        <h1 className="hall-title">
          <span className="hall-kicker">Retro Vault</span>
          <span className="hall-word">Arcade</span>
        </h1>
        <div className="hall-meta">
          {played > 0 && (
            <div className="hall-progress" role="img" aria-label={`Records set in ${played} of ${GAMES.length} games`}>
              <span className="hall-progress-k" aria-hidden="true">
                Records <b className="num">{played}</b>/{GAMES.length}
              </span>
              <span className="hall-pips" aria-hidden="true">
                {GAMES.map((g, i) => (
                  <i key={g.id} className={records[i] ? 'on' : undefined} style={mcVars(g)} />
                ))}
              </span>
            </div>
          )}
          {/* Phone: one chip holds the rating and era switches (the full row stays on wider screens) */}
          <div className="hall-chip">
            <SettingsPopover title="Arcade settings" summary={`${rating === 'szn' ? 'SZN' : CAREER_LABEL}${IS_NFL ? ` · ${ERAS.find((e) => e.id === era)?.label ?? ''}` : ''}`}>
              <FilterGroup label="Rating">
                <ArcadeToggle<ArcadeRating>
                  label="Rating"
                  size="md"
                  value={rating}
                  onChange={(r) => r !== rating && toggleRating()}
                  options={[
                    { value: 'szn', label: 'SZN' },
                    { value: 'car', label: CAREER_LABEL },
                  ]}
                />
              </FilterGroup>
              {IS_NFL && (
                <FilterGroup label="Era">
                  <ArcadeToggle<Era>
                    label="Era"
                    size="md"
                    value={era}
                    onChange={(id) => {
                      setEra(id);
                      saveGameStat('era', Math.max(0, ERAS.findIndex((e) => e.id === id)));
                    }}
                    options={ERAS.map((e) => ({ value: e.id, label: e.label, disabled: rating === 'szn' }))}
                  />
                </FilterGroup>
              )}
            </SettingsPopover>
          </div>
          <div className="hall-switches">
            <Lamp label="Players" value={IS_NFL ? players.length : league.length} />
            <button type="button" role="switch" aria-checked={rating === 'szn'} className="toggle" onClick={toggleRating} title={`Rank by ${CAREER_LABEL} (career rating, everyone) or SZN (this season's OVR, active players only)`}>
              <span className="track" aria-hidden="true" />
              {rating === 'szn' ? 'SZN · this season' : `${CAREER_LABEL} · career`}
            </button>
            {IS_NFL && (
              <div className="hall-era" role="group" aria-label="Era">
                {ERAS.map((e, i) => (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={era === e.id}
                    disabled={rating === 'szn'}
                    title={rating === 'szn' ? 'SZN is this season only' : `Players whose career overlaps ${e.label}`}
                    onClick={() => {
                      setEra(e.id);
                      saveGameStat('era', i);
                    }}
                  >
                    {e.label}
                  </button>
                ))}
              </div>
            )}
            {!IS_NFL && <button type="button" role="switch" aria-checked={includeLegends && rating !== 'szn'} disabled={rating === 'szn'} className="toggle" onClick={toggleLegends}>
              <span className="track" aria-hidden="true" />
              NFL legends
              {includeLegends && legends.length > 0 && <b className="num hall-toggle-n">{legends.length}</b>}
            </button>}
          </div>
        </div>
      </div>
    </header>
  );

  if (league.length < 5 && leagueState.isLoading) {
    return (
      <div className="arcade">
        <div className="wrap">
          {marquee}
          <PixelLoader label="Loading" what="the arcade" minHeight="50dvh" />
        </div>
      </div>
    );
  }

  if (league.length < 5) {
    return (
      <div className="arcade">
        <div className="wrap">
          {marquee}
          <div className="arc-empty">
            <h2 className="disp" style={{ fontSize: 36, color: 'var(--chalk)' }}>
              Arcade closed
            </h2>
            <p>Upload your league data to unlock the games.</p>
          </div>
        </div>
      </div>
    );
  }

  if (active) sawGame.current = true;
  return (
    <div className="arcade">
      <div className="wrap">
        {!active ? (
          <div ref={arrive} className={sawGame.current ? 'hall rv-view-in' : 'hall'} data-view-dir={sawGame.current ? -1 : undefined}>
            {marquee}

            <div className="hall-top">
              <article className="hall-feature" style={mcVars(featured)} aria-labelledby="hall-feature-title">
                <div className="hall-feature-screen" aria-hidden="true">
                  <span className="hall-attract-floor" />
                  <span className="hall-attract-sweep" />
                  <FitArt>
                    <ModeArt id={featured.id} />
                  </FitArt>
                  <span className="hall-attract-k">
                    Attract mode<i>Press start</i>
                  </span>
                </div>
                <div className="hall-feature-body">
                  <p className="hall-tag">
                    <span className="hall-tag-dot" aria-hidden="true" />
                    Game of the day
                  </p>
                  <h2 id="hall-feature-title">{featured.title}</h2>
                  <p className="hall-feature-rule">{firstSentence(ruleOf(featured))}</p>
                  <div className="hall-feature-foot">
                    <ArcadeButton tone="go" className="hall-play" onClick={() => open(featured.id)} aria-label={`Play ${featured.title}`}>
                      Play now
                      <span aria-hidden="true">▸</span>
                    </ArcadeButton>
                    <ScorePlate rec={featuredRec} className="hall-score" />
                  </div>
                  {resume && (
                    <button type="button" className="hall-resume" style={mcVars(resume)} onClick={() => open(resume.id)}>
                      <span className="hall-resume-k">Continue</span>
                      <span className="hall-resume-t">{resume.title}</span>
                      <span aria-hidden="true">▸</span>
                    </button>
                  )}
                </div>
              </article>

              {/* What changed in the latest update, and this edition's Spotlight, as the hall's press box */}
              <section className="hall-news" aria-label="League news">
                <HomeNews />
              </section>
            </div>

            <section className="hall-cabs-sec" aria-labelledby="hall-cabs-title">
              <div className="hall-cabs-head">
                <h2 id="hall-cabs-title" ref={headingRef} tabIndex={-1}>
                  Pick a cabinet
                </h2>
                <p>
                  Every game is built from the league's careers.
                  {includeLegends && legends.length > 0 && ' Real NFL players sneak in too, at most one per deal.'}
                </p>
              </div>
              <ul ref={cabsIn} className="hall-cabs">
                {GAMES.map((g, i) => {
                  const rec = records[i];
                  const today = g.id === featured.id;
                  return (
                    <li key={g.id} style={{ '--i': i } as CSSProperties}>
                      <button
                        type="button"
                        className="cab"
                        data-game={g.id}
                        style={mcVars(g)}
                        onClick={() => open(g.id)}
                        aria-label={`Play ${g.title}${today ? ', game of the day' : ''}. ${ruleOf(g)} ${rec ? `${rec.k} ${rec.v}.` : 'Not played yet.'}`}
                      >
                        <span className="cab-marquee" aria-hidden="true">
                          <span className="cab-no">{pad2(i + 1)}</span>
                          <span className="cab-title">{g.title}</span>
                        </span>
                        <span className="cab-screen" aria-hidden="true">
                          <span className="cab-art">
                            <ModeArt id={g.id} />
                          </span>
                        </span>
                        <span className="cab-deck" aria-hidden="true">
                          <span className="cab-pitch">{g.pitch}</span>
                          <ScorePlate rec={rec} className="cab-score" />
                        </span>
                        {today && (
                          <span className="cab-today" aria-hidden="true">
                            Today
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        ) : (
          <section ref={arrive} className="hall-game rv-view-in" data-view-dir={1} style={mcVars(active)} aria-labelledby="arcade-game-title" aria-describedby="arcade-game-rule">
            <div className="gamebar">
              <ArcadeButton tone="ghost" className="gamebar-back" onClick={() => open(null)} aria-label="Back to all games">
                <span aria-hidden="true">←</span> <span className="gamebar-back-t">Arcade</span>
              </ArcadeButton>
              <h2 id="arcade-game-title" ref={headingRef} tabIndex={-1}>
                <span className="gamebar-no">
                  Cabinet {pad2(GAMES.indexOf(active) + 1)}
                  {active.id === featured.id && ' · Game of the day'}
                </span>
                <span className="gamebar-t">{active.title}</span>
              </h2>
              {(MP_FORMATS[active.id] || active.id === 'golf') && !mpLive && (
                <ArcadeToggle
                  label="Players: 1, or pass and play for 2 to 4"
                  size="sm"
                  className="pp-mode"
                  value={multi ? 'mp' : 'solo'}
                  onChange={(v) => setMulti(v === 'mp')}
                  options={[
                    { value: 'solo', label: '1P' },
                    { value: 'mp', label: '2–4P' },
                  ]}
                />
              )}
              <span id="gamebar-help" className="gamebar-help" />
              {!mpLive && active.id !== 'golf' && <GameToggles settings={gs.settings} onChange={gs.set} showRating={active.id !== 'grid'} note={poolNote} />}
            </div>
            <p id="arcade-game-rule" className="sr-only">
              {ruleOf(active)}
            </p>
            {/* Wait for legends.json / exclusions so OVRs are final, and re-mount on data / legends changes */}
            {legendsLoaded ? (
              <ArcadeRatingContext.Provider value={effRating}>
                <Suspense fallback={<PixelLoader label="Loading" what={active.title} minHeight={320} />}>
                {active.id === 'golf' ? (
                  <GridironLinks key={dataVersion} multi={multi} onExitMulti={() => setMulti(false)} onLive={setMpLive} />
                ) : multi && MP_FORMATS[active.id] ? (
                  <PassPlayHost key={active.id} format={MP_FORMATS[active.id]} title={active.title} onExit={() => setMulti(false)} onLive={setMpLive} renderTurn={(turn) => active.render(players, ovrMap, turn)} />
                ) : (
                  <div key={`${active.id}-${dataVersion}-${effRating}-${wantActive && !widened ? 'a' : 'p'}-${era}-${includeLegends ? legends.length : 0}`}>{active.render(players, ovrMap)}</div>
                )}
                </Suspense>
              </ArcadeRatingContext.Provider>
            ) : (
              <PixelLoader label="Warming up" what="the player pool" minHeight={320} />
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default GamesTab;
