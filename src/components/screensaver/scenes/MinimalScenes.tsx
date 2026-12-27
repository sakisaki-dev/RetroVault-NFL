import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Player } from '@/types/player';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/brand/TeamLogo';
import { bannerStats } from '@/components/hof/hofUtils';
import { entryName, type ClubRecordRow } from '@/components/stats/clubRecords';
import { fmtDate, roundLabel } from '@/components/game/gameModel';
import { findNFLTeam } from '@/utils/nflTeams';
import { bannerTeamOf } from '@/utils/playerExtras';
import { liftForDarkBg } from '@/utils/teamColors';
import { displayName, surnameOf } from '@/utils/displayName';
import { reducedMotion } from '@/utils/motion';
import { timeAgo, type NewsItem } from '@/utils/espnNews';
import { seasonLabel } from '@/config/edition';
import { useLiveSeason, type RoundGame } from '@/utils/seasonLive';
import { stadiumWeather, pctText } from '@/utils/stadiumWeather';
import type { SuperBowlEntry } from '@/utils/leagueContent';
import type { SpriteAction } from '@/utils/gameSprites';
import type { GameDetail } from '@/utils/nflGames';
import type { CareerArcData } from './CareerArcScene';
import type { ChaseData } from './RecordChaseScene';
import type { DraftNightData, HometownData, LongOneData, MilestoneData, OldNewData, TwoMinData, WxGameData } from './eightData';
import { seriesOf, type RivalryNightData, type Series } from './RivalryNightScene';
import type { BannerData } from '@/components/teams/banner/useBannerData';
import type { NowPlaying } from '@/utils/spotify';
import type { SaverWeek } from './nflSaverData';
import './minimalScenes.css';

/*
 * The Minimal show (owner, 2026-12-27: "push this as a minimal toggle"; the look from the card showcase, "the
 * minimalistic look … that I feel gets lost through all the artwork and animations", with "more team theming and
 * gradients … the numbers being in team colors with the logo in the background darkly with the patterned background
 * we saw for the card reveal"). Each scene is the club's world on black: its colours as a soft glow, its logo dark
 * behind, the pack-reveal pixel pattern, a number in club colours, a sprite and one caption. Sizes run off the
 * screen's width (cqw), so every screen gets the same picture.
 */

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const teamOf = (club: string | null | undefined) => (club ? findNFLTeam(club) : undefined);
const clubOfP = (p: Player) => findNFLTeam(bannerTeamOf(p));

/** --c (lifted for black) and --c2 from a club; the league's own gold and blue without one */
const tone = (club: string | null | undefined): CSSProperties => {
  const t = teamOf(club);
  return t ? ({ '--c': liftForDarkBg(t.primaryColor, 45), '--c2': `hsl(${t.secondaryColor})` } as CSSProperties) : ({ '--c': '#8d97ad', '--c2': '#3b6fd8' } as CSSProperties);
};

/** The club's world: glow, its logo dark in the middle (each half of a split scene gets its own) */
/** What keeps a still scene alive (owner: "too static … no shine or like effects like the card turn"): a swaying
 *  spotlight and motes of light rising in the club's colours, per half; the frame adds a sheen that sweeps across */
const MOTES = Array.from({ length: 16 }, (_, i) => i);
export const HalfFx = () => (
  <>
    <span className="mn-cone" />
    <span className="mn-motes">
      {MOTES.map((i) => (
        <i key={i} style={{ '--x': `${(i * 61) % 100}%`, '--d': `${-((i * 37) % 19)}s`, '--t': `${13 + ((i * 7) % 9)}s`, '--s': `${0.25 + ((i * 13) % 5) * 0.08}cqw` } as CSSProperties} />
      ))}
    </span>
  </>
);
export const Sheen = () => <span className="mn-sheen" aria-hidden="true" />;

const Half = ({ club, side }: { club?: string | null; side?: 'l' | 'r' }) => {
  const t = teamOf(club);
  return (
    <div className={side ? `mn-half mn-half--${side}` : 'mn-half'} style={tone(club)} aria-hidden="true">
      {t && (
        <span className="mn-bgl">
          <TeamLogo team={t.name} size={512} decorative />
        </span>
      )}
      <HalfFx />
    </div>
  );
};

/** 1% of the screen's width in px, unitless, for scaling the pixel sprites (CSS can't divide a length by a length) */
const useVw = () => {
  const [vw, setVw] = useState(() => window.innerWidth / 100);
  useEffect(() => {
    const on = () => setVw(window.innerWidth / 100);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return vw;
};

const Frame = ({ a, b, children }: { a?: string | null; b?: string | null; children: ReactNode }) => {
  const vw = useVw();
  return (
  <div className="mn" style={{ ...tone(a), '--vw': vw } as CSSProperties}>
    {b !== undefined ? (
      <>
        <Half club={a} side="l" />
        <Half club={b} side="r" />
      </>
    ) : (
      <Half club={a} />
    )}
    <span className="mn-dither" aria-hidden="true" />
    {children}
    <Sheen />
  </div>
  );
};

/** The shine over a number: a narrow window slides across while the copy of the number inside it slides back the
 *  same distance, so the copy stays on the number; both are plain transforms, so the GPU moves them without repainting
 *  the huge text each frame (owner: "the number shine is kinda choppy") */
export const Glint = ({ text }: { text: string }) => (
  <span className="mn-glint">
    <span className="mn-glint__txt">{text}</span>
  </span>
);

/** A huge number in club colours: gradient fill, outline, drifting. Wide numbers get smaller. */
const Num = ({ n, max = 60, style, className }: { n: string | number; max?: number; style?: CSSProperties; className?: string }) => {
  const s = String(n);
  const size = Math.min(max, 190 / Math.max(1, s.length));
  return (
    <span className={className ? `mn-num ${className}` : 'mn-num'} style={{ fontSize: `${size}cqw`, ...style }} aria-hidden="true">
      {s}
      <Glint text={s} />
    </span>
  );
};

/** The game sprite at h cqw tall (pixels kept square); his club's logo without sprites */
const Fig = ({ p, sprites, h, mirror = false, action = 'idle', style, className }: { p: Player; sprites: boolean; h: number; mirror?: boolean; action?: SpriteAction; style?: CSSProperties; className?: string }) => (
  <span className={className ? `mn-fig ${className}` : 'mn-fig'} style={{ '--h': h, ...style } as CSSProperties} aria-hidden="true">
    {sprites ? (
      <GameSprite eager player={p} kind="figure" size="l" action={action} flip={mirror} className="mn-fig__sprite" />
    ) : (
      <span className="mn-fig__logo">
        <TeamLogo team={bannerTeamOf(p)} size={256} decorative />
      </span>
    )}
  </span>
);

const Cap = ({ k, nm, s, className }: { k?: ReactNode; nm?: ReactNode; s?: ReactNode; className?: string }) => (
  <div className={className ? `mn-cap ${className}` : 'mn-cap'}>
    {k && <p className="mn-k">{k}</p>}
    {nm && <p className="mn-nm">{nm}</p>}
    {s && <p className="mn-s">{s}</p>}
  </div>
);

/** His first career line: "<b>12,120</b> rushing yards" */
const firstStat = (p: Player, label?: string) => bannerStats(p).find((x) => Number.isFinite(Number(x.value)) && (!label || x.label === label));
const statLine = (p: Player) => {
  const x = firstStat(p);
  return x ? (
    <>
      <b>{fmt(Number(x.value))}</b> {x.label.toLowerCase()}
    </>
  ) : null;
};

export const MinSpotlight = ({ player, number, sprites }: { player: Player; number: number | null; sprites: boolean }) => {
  const t = clubOfP(player);
  const line = statLine(player);
  return (
    <Frame a={t?.name}>
      {number != null && <Num n={number} />}
      <Fig p={player} sprites={sprites} h={24} className="mn-rise" style={{ left: '50%', top: '44%' }} />
      <Cap
        k="Legend of the league"
        nm={displayName(player.name)}
        s={
          <>
            {line}
            {line && t ? ' · ' : ''}
            {t?.name}
          </>
        }
      />
    </Frame>
  );
};

export const MinDuel = ({ a, b, pos, number, sprites }: { a: Player; b: Player; pos: string; number: (p: Player) => number | null; sprites: boolean }) => {
  // the same line for both, one they both have
  const label = bannerStats(a).find((x) => firstStat(a, x.label) && firstStat(b, x.label))?.label;
  const sa = label ? firstStat(a, label) : undefined;
  const sb = label ? firstStat(b, label) : undefined;
  const side = (p: Player, x: number, stat: typeof sa, right: boolean) => {
    const n = number(p);
    return (
      <>
        {n != null && <Num n={n} max={40} style={{ left: `${x}%`, ...tone(clubOfP(p)?.name) }} />}
        <Fig p={p} sprites={sprites} h={20} mirror={right} className="mn-rise" style={{ left: `${x}%`, top: '45%' }} />
        <Cap className="mn-cap--side" nm={displayName(p.name)} s={stat ? <><b>{fmt(Number(stat.value))}</b> {stat.label.toLowerCase()}</> : clubOfP(p)?.name} />
      </>
    );
  };
  return (
    <Frame a={clubOfP(a)?.name} b={clubOfP(b)?.name}>
      <span className="mn-hair" />
      <div className="mn-l">{side(a, 27, sa, false)}</div>
      <div className="mn-r">{side(b, 73, sb, true)}</div>
      <p className="mn-k mn-top">The greatest {pos}</p>
    </Frame>
  );
};

export const MinChamps = ({ bowl }: { bowl: SuperBowlEntry }) => {
  const w = teamOf(bowl.winner);
  const l = teamOf(bowl.loser);
  return (
    <Frame a={w?.name ?? bowl.winner}>
      {bowl.score && <Num n={bowl.score.replace('-', '–')} max={44} style={{ top: '46%' }} />}
      {w && (
        <span className="mn-logo mn-breath" style={{ left: '50%', top: '40%', width: '17cqw' }}>
          <TeamLogo team={w.name} size={512} decorative />
        </span>
      )}
      <Cap k={`Super Bowl ${bowl.roman} · ${seasonLabel(bowl.year)}`} nm={w?.fullName ?? bowl.winner} s={l ? `over the ${l.name}` : null} />
    </Frame>
  );
};

export const MinRecord = ({ row, holder, sprites }: { row: ClubRecordRow; holder: Player; sprites: boolean }) => {
  const top = row.league?.top ?? [];
  const t = clubOfP(holder);
  const mark = row.league?.mark ?? fmt(top[0]?.value ?? 0);
  const gap = top[1] ? top[0].value - top[1].value : 0;
  return (
    <Frame a={t?.name}>
      <Num n={mark} max={52} style={{ opacity: 0.7 }} />
      <Fig p={holder} sprites={sprites} h={15} action="stiffarm" className="mn-rise" style={{ left: '50%', top: '46%' }} />
      <Cap
        k={`League record · ${row.scope === 'season' ? 'single season' : 'career'}`}
        nm={row.record}
        s={
          <>
            <b>{displayName(holder.name)}</b>
            {top[1] && gap > 0 ? ` · ${fmt(gap)} clear of ${entryName(top[1])}` : ''}
          </>
        }
      />
    </Frame>
  );
};

/** The walker steps from one season's top to the next */
const useStep = (n: number, ms: number) => {
  const [i, setI] = useState(reducedMotion() ? n - 1 : 0);
  useEffect(() => {
    if (reducedMotion() || n < 2) return;
    const id = window.setInterval(() => setI((x) => (x + 1) % n), ms);
    return () => window.clearInterval(id);
  }, [n, ms]);
  return i;
};

export const MinCareerArc = ({ data, sprites }: { data: CareerArcData; sprites: boolean }) => {
  const pts = data.points;
  const lo = Math.min(...pts.map((p) => p.v)) - 6;
  const hi = Math.max(...pts.map((p) => p.v));
  const hOf = (v: number) => 22 + ((v - lo) / Math.max(1, hi - lo)) * 78;
  const step = useStep(pts.length, 1600);
  const peak = pts.reduce((a, b) => (b.v > a.v ? b : a), pts[0]);
  const t = clubOfP(data.player);
  return (
    <Frame a={t?.name}>
      <div className="mn-bars">
        {pts.map((p, i) => (
          <span key={p.year} className={p.v >= 90 ? 'mn-bar mn-bar--gold' : 'mn-bar'} style={{ height: `${hOf(p.v)}%`, animationDelay: `${0.3 + i * 0.12}s`, ...tone(p.club) }}>
            <i>{p.v}</i>
            <em>{`'${String(p.year).slice(-2)}`}</em>
          </span>
        ))}
        <Fig p={data.player} sprites={sprites} h={8} action="run" className="mn-walker" style={{ left: `${((step + 0.5) / pts.length) * 100}%`, bottom: `${hOf(pts[step].v)}%` }} />
      </div>
      <Cap
        className="mn-cap--tl"
        k="Season by season"
        nm={displayName(data.player.name)}
        s={
          <>
            Peak <b>{peak.v}</b> in {seasonLabel(peak.year)} · {pts.length} seasons
          </>
        }
      />
    </Frame>
  );
};

export const MinLineup = ({ club, players, number, sprites }: { club: string; players: Player[]; number: (p: Player) => number | null; sprites: boolean }) => {
  const t = teamOf(club);
  return (
    <Frame a={club}>
      <div className="mn-five" style={{ gridTemplateColumns: `repeat(${players.length}, 1fr)` }}>
        {players.map((p, i) => {
          const n = number(p);
          return (
            <div key={`${p.position}:${p.name}`} className="mn-five__one" style={{ animationDelay: `${0.2 + i * 0.2}s` }}>
              {n != null && <span className="mn-five__num">{n}</span>}
              <Fig p={p} sprites={sprites} h={i === 0 ? 15 : 13} />
              <span className="mn-s">{surnameOf(displayName(p.name))}</span>
            </div>
          );
        })}
      </div>
      <Cap k="All-time greats" nm={t?.fullName ?? club} />
    </Frame>
  );
};

export const MinFlyover = ({ club }: { club: string }) => {
  const live = useLiveSeason();
  const t = teamOf(club);
  const wx = stadiumWeather(live?.clubs?.[club]);
  const late = wx?.phases.find((ph) => ph.key === 'late');
  const fact = !wx ? null : wx.covered ? 'Under a roof · no weather, ever' : `Rain in ${pctText(late?.rain ?? 0)} of games`;
  return (
    <Frame a={club}>
      <span className="mn-logo mn-breath mn-glow" style={{ left: '50%', top: '44%', width: '32cqw' }}>
        <TeamLogo team={t?.name ?? club} size={512} decorative />
      </span>
      <Cap k="Stadium tour" nm={t?.fullName ?? club} s={fact} />
    </Frame>
  );
};

const played = (g: { awayScore?: number; homeScore?: number }) => g.awayScore != null && g.homeScore != null;

export const MinGameWeek = ({ game, kick = 'Game of the week', sub }: { game: GameDetail; kick?: string; sub?: string }) => {
  const a = teamOf(game.away);
  const h = teamOf(game.home);
  const done = played(game);
  const awayWon = done && game.awayScore! > game.homeScore!;
  const homeWon = done && game.homeScore! > game.awayScore!;
  const side = (t: typeof a, abbr: string, score: number | undefined, x: number, lost: boolean) => (
    <>
      {score != null && <Num n={score} max={38} style={{ left: `${x}%`, opacity: lost ? 0.3 : 0.6, ...tone(t?.name ?? abbr) }} />}
      <span className="mn-logo" style={{ left: `${x}%`, top: '50%', width: '13cqw', opacity: lost ? 0.5 : 1 }}>
        <TeamLogo team={t?.name ?? abbr} size={256} decorative />
      </span>
    </>
  );
  const name = (t: typeof a, abbr: string) => t?.name ?? abbr;
  return (
    <Frame a={a?.name ?? game.away} b={h?.name ?? game.home}>
      <span className="mn-hair mn-hair--short" />
      {side(a, game.away, game.awayScore, 30, homeWon)}
      {side(h, game.home, game.homeScore, 70, awayWon)}
      <Cap
        k={`${kick} · ${roundLabel(game)}${game.ot ? ' · OT' : ''}`}
        s={
          done ? (
            <>
              {awayWon ? <b>{`${name(a, game.away)} ${game.awayScore}`}</b> : `${name(a, game.away)} ${game.awayScore}`}
              {' · '}
              {homeWon ? <b>{`${name(h, game.home)} ${game.homeScore}`}</b> : `${name(h, game.home)} ${game.homeScore}`}
            </>
          ) : (
            `${name(a, game.away)} at ${name(h, game.home)}`
          )
        }
      />
      {sub && <p className="mn-s mn-sub">{sub}</p>}
    </Frame>
  );
};

export const MinMilestone = ({ data, sprites }: { data: MilestoneData; sprites: boolean }) => {
  const t = clubOfP(data.player);
  const pct = Math.min(0.985, data.have / data.mark);
  return (
    <Frame a={t?.name}>
      <svg className="mn-ring" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(255 255 255 / .08)" strokeWidth=".8" />
        <circle className="mn-ring__arc" cx="50" cy="50" r="46" fill="none" strokeWidth="1.2" strokeLinecap="round" pathLength={100} strokeDasharray={`${pct * 100} 100`} transform="rotate(-90 50 50)" />
      </svg>
      <Fig p={data.player} sprites={sprites} h={20} style={{ left: '50%', top: '50%' }} />
      <Cap
        k={data.label}
        nm={displayName(data.player.name)}
        s={
          <>
            <b>{fmt(data.have)}</b> {data.unit} · {fmt(data.mark - data.have)} to {fmt(data.mark)}
          </>
        }
      />
    </Frame>
  );
};

export const MinDraft = ({ data, sprites }: { data: DraftNightData; sprites: boolean }) => {
  const [, pickNo, club, name] = data.pick;
  const t = teamOf(club);
  return (
    <Frame a={t?.name ?? club}>
      <Num n={pickNo} max={56} />
      {data.player && <Fig p={data.player} sprites={sprites} h={22} className="mn-rise" style={{ left: '50%', top: '44%' }} />}
      {t && (
        <span className="mn-logo" style={{ right: '5cqw', top: '5cqw', width: '7cqw', opacity: 0.8 }}>
          <TeamLogo team={t.name} size={256} decorative />
        </span>
      )}
      <Cap k={`${data.year} draft · pick ${pickNo}`} nm={displayName(data.player?.name ?? name)} s={data.school ? `${data.school.name} → ${t?.name ?? club}` : t?.fullName} />
    </Frame>
  );
};

export const MinOldNew = ({ data, number, sprites }: { data: OldNewData; number: (p: Player) => number | null; sprites: boolean }) => {
  const side = (p: Player, x: number, when: string, span: string, old: boolean) => {
    const n = number(p);
    return (
      <>
        {n != null && <Num n={n} max={36} style={{ left: `${x}%`, opacity: 0.35, ...tone(clubOfP(p)?.name) }} />}
        <Fig p={p} sprites={sprites} h={20} mirror={!old} className={old ? 'mn-old' : undefined} style={{ left: `${x}%`, top: '45%' }} />
        <p className="mn-k mn-top" style={{ left: `${x}%` }}>
          {when}
        </p>
        <Cap className="mn-cap--side" nm={displayName(p.name)} s={span} />
      </>
    );
  };
  return (
    <Frame a={clubOfP(data.old)?.name} b={clubOfP(data.neu)?.name}>
      <span className="mn-hair" />
      <div className="mn-l">{side(data.old, 27, 'Then', data.oldSpan, true)}</div>
      <div className="mn-r">{side(data.neu, 73, 'Now', data.neuSpan, false)}</div>
    </Frame>
  );
};

export const MinChase = ({ data }: { data: ChaseData }) => {
  const first = data.chases[0];
  return (
    <Frame a={first ? clubOfP(first.chaser)?.name : null}>
      <p className="mn-k mn-tl">Closing in · league records</p>
      <div className="mn-lines">
        {data.chases.slice(0, 3).map((c, i) => (
          <div key={c.record} className="mn-line" style={tone(clubOfP(c.chaser)?.name)}>
            <p className="mn-s">
              <span>
                <b>{displayName(c.chaser.name)}</b> · {c.unit}
              </span>
              <span className="mn-line__to">
                {fmt(c.have)} / {fmt(c.mark)} <i>· {c.holderName}</i>
              </span>
            </p>
            <div className="mn-line__track">
              <span className="mn-line__fill" style={{ width: `${Math.min(100, c.pct * 100)}%`, animationDelay: `${0.3 + i * 0.3}s` }} />
              <span className="mn-line__mark" />
            </div>
          </div>
        ))}
      </div>
    </Frame>
  );
};

type ScoreRow = { away: string; home: string; awayScore?: number; homeScore?: number; kickoff?: string };
const ScoreList = ({ kick, title, games }: { kick: string; title?: string; games: ScoreRow[] }) => {
  const list = games.slice(0, 16);
  const row = (abbr: string, score: number | undefined, win: boolean, dim: boolean) => (
    <span className={dim ? 'mn-sc__row mn-sc__row--dim' : win ? 'mn-sc__row mn-sc__row--win' : 'mn-sc__row'}>
      <span>{teamOf(abbr)?.name ?? abbr}</span>
      <b>{score ?? ''}</b>
    </span>
  );
  return (
    <Frame a={null}>
      <div className="mn-tl">
        <p className="mn-k">{kick}</p>
        {title && <p className="mn-nm mn-nm--sm">{title}</p>}
      </div>
      <div className="mn-sc" style={{ '--rows': Math.ceil(list.length / 2) } as CSSProperties}>
        {list.map((g, i) => {
          const done = played(g);
          const aw = done && g.awayScore! > g.homeScore!;
          const hw = done && g.homeScore! > g.awayScore!;
          return (
            <div key={`${g.away}-${g.home}-${i}`} className="mn-sc__game" style={{ animationDelay: `${0.15 + i * 0.06}s` }}>
              {row(g.away, g.awayScore, aw, hw)}
              {row(g.home, g.homeScore, hw, aw)}
              {!done && g.kickoff && <span className="mn-sc__ko">{g.kickoff}</span>}
            </div>
          );
        })}
      </div>
    </Frame>
  );
};

export const MinScoreboard = ({ week }: { week: SaverWeek }) => {
  const g0 = week.games[0];
  return <ScoreList kick={g0 ? `${roundLabel(g0)} · final` : `Week ${week.week}`} games={week.games} />;
};

export const MinNflScores = ({ kick, title, games }: { kick: string; title: string; games: RoundGame[] }) => <ScoreList kick={kick} title={title} games={games} />;

export const MinNews = ({ item, players }: { item: NewsItem; players: Player[] }) => {
  const t = players[0] ? clubOfP(players[0]) : undefined;
  return (
    <Frame a={t?.name}>
      {t && (
        <span className="mn-logo" style={{ left: '8cqw', top: '8cqw', width: '7cqw', translate: '0 0', opacity: 0.85 }}>
          <TeamLogo team={t.name} size={256} decorative />
        </span>
      )}
      <p className="mn-nm mn-headline">{item.headline}</p>
      <p className="mn-s mn-news__by">ESPN · {timeAgo(item.published)}</p>
    </Frame>
  );
};

/* ---------- the rest of the NFL show ---------- */

/** A row of up to five players, a line under each (rising stars, final season, the NFL rows) */
export const MinRow = ({ kick, title, items, club, number, sprites }: { kick: string; title: string; items: { p: Player; line: string }[]; club?: string; number: (p: Player) => number | null; sprites: boolean }) => {
  const list = items.slice(0, 5);
  return (
    <Frame a={club ?? (list[0] ? clubOfP(list[0].p)?.name : null)}>
      <div className="mn-five" style={{ gridTemplateColumns: `repeat(${list.length}, 1fr)` }}>
        {list.map(({ p, line }, i) => {
          const n = number(p);
          return (
            <div key={`${p.position}:${p.name}`} className="mn-five__one" style={{ animationDelay: `${0.2 + i * 0.2}s`, ...tone(clubOfP(p)?.name) }}>
              {n != null && <span className="mn-five__num">{n}</span>}
              <Fig p={p} sprites={sprites} h={13} />
              <span className="mn-s mn-five__nm">{surnameOf(displayName(p.name))}</span>
              <span className="mn-s mn-five__line">{line}</span>
            </div>
          );
        })}
      </div>
      <Cap k={kick} nm={title} />
    </Frame>
  );
};

export const MinMarket = ({ title, rows, sprites }: { title: string; rows: { p: Player; text: string; up: boolean | null }[]; sprites: boolean }) => {
  const lead = rows[0]?.p;
  return (
    <Frame a={lead ? clubOfP(lead)?.name : null}>
      {lead && <Fig p={lead} sprites={sprites} h={24} action={rows[0].up === false ? 'idle' : 'celebrate'} className="mn-rise" style={{ left: '74%', top: '46%' }} />}
      <div className="mn-tl">
        <p className="mn-k">Card market</p>
        <p className="mn-nm mn-nm--sm">{title}</p>
      </div>
      <ol className="mn-list">
        {rows.slice(0, 6).map(({ p, text, up }, i) => (
          <li key={`${p.position}:${p.name}`} style={{ animationDelay: `${0.2 + i * 0.12}s`, ...tone(clubOfP(p)?.name) }}>
            <b>{displayName(p.name)}</b>
            <span className={up === null ? 'mn-list__v' : up ? 'mn-list__v mn-up' : 'mn-list__v mn-down'}>
              {up === null ? '' : up ? '▲ ' : '▼ '}
              {text}
            </span>
          </li>
        ))}
      </ol>
    </Frame>
  );
};

export const MinDyk = ({ text, p, club, number, sprites }: { text: string; p: Player | null; club: string; number: (p: Player) => number | null; sprites: boolean }) => {
  const n = p ? number(p) : null;
  return (
    <Frame a={p ? clubOfP(p)?.name ?? club : club}>
      {n != null && <Num n={n} max={44} style={{ left: '76%' }} />}
      {p && <Fig p={p} sprites={sprites} h={22} className="mn-rise" style={{ left: '76%', top: '46%' }} />}
      <p className="mn-k mn-dyk__k">Did you know</p>
      <p className="mn-nm mn-dyk">{text}</p>
    </Frame>
  );
};

/** A thin ring filling toward a mark around his figure */
const Ring = ({ pct }: { pct: number }) => (
  <svg className="mn-ring" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(255 255 255 / .08)" strokeWidth=".8" />
    <circle className="mn-ring__arc" cx="50" cy="50" r="46" fill="none" strokeWidth="1.2" strokeLinecap="round" pathLength={100} strokeDasharray={`${Math.min(98.5, pct * 100)} 100`} transform="rotate(-90 50 50)" />
  </svg>
);

export const MinChaseOne = ({ p, c, sprites }: { p: Player; c: { have: number; mark: number; toGo: number; pct: number; unit: string; holder: string; team: string }; sprites: boolean }) => (
  <Frame a={clubOfP(p)?.name ?? c.team}>
    <Ring pct={c.pct / 100} />
    <Fig p={p} sprites={sprites} h={20} action="run" style={{ left: '50%', top: '44%' }} />
    <Cap
      k={`Record chase · ${c.holder} holds it`}
      nm={displayName(p.name)}
      s={
        <>
          <b>{fmt(c.have)}</b> {c.unit} · {fmt(c.toGo)} to {fmt(c.mark)}
        </>
      }
    />
  </Frame>
);

const AWARDS = ['Ring', 'MVP', 'Player of the Year', 'Rookie of the Year', 'Super Bowl MVP'];
export const MinGauntlet = ({ title, kick, entries, number, sprites }: { title: string; kick: string; entries: { p: Player; has: boolean[] }[]; number: (p: Player) => number | null; sprites: boolean }) => {
  const list = entries.slice(0, 5);
  return (
    <Frame a={list[0] ? clubOfP(list[0].p)?.name : null}>
      <div className="mn-five" style={{ gridTemplateColumns: `repeat(${list.length}, 1fr)` }}>
        {list.map(({ p, has }, i) => {
          const n = number(p);
          return (
            <div key={`${p.position}:${p.name}`} className="mn-five__one" style={{ animationDelay: `${0.2 + i * 0.2}s`, ...tone(clubOfP(p)?.name) }}>
              {n != null && <span className="mn-five__num">{n}</span>}
              <Fig p={p} sprites={sprites} h={13} action={has.every(Boolean) ? 'celebrate' : 'idle'} />
              <span className="mn-s mn-five__nm">{surnameOf(displayName(p.name))}</span>
              <span className="mn-pips" aria-label={AWARDS.filter((_, k) => has[k]).join(', ')}>
                {AWARDS.map((a, k) => (
                  <i key={a} className={has[k] ? 'is-on' : undefined} />
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <Cap k={kick} nm={title} s="Ring · MVP · Player of the Year · Rookie of the Year · Super Bowl MVP" />
    </Frame>
  );
};

export const MinTake = ({ take, players, sprites }: { take: { headline: string; dek?: string | null; heat: number }; players: Player[]; sprites: boolean }) => {
  const p = players[0];
  return (
    <Frame a={p ? clubOfP(p)?.name : null}>
      {p && <Fig p={p} sprites={sprites} h={22} className="mn-rise" style={{ left: '78%', top: '46%' }} />}
      <p className="mn-k mn-dyk__k">
        Hot take
        <span className="mn-heat" aria-label={`Heat ${take.heat}`}>
          {Array.from({ length: 5 }, (_, i) => (
            <i key={i} className={i < take.heat ? 'is-on' : undefined} />
          ))}
        </span>
      </p>
      <p className="mn-nm mn-dyk">“{take.headline}”</p>
      {take.dek && <p className="mn-s mn-dyk__dek">{take.dek}</p>}
    </Frame>
  );
};

type StandRow = { seed: number | null; row: { team: string; record: string; diff?: number }; div: boolean };
export const MinStand = ({ season, tables }: { season: string; tables: { conf: string; rows: StandRow[] }[] }) => (
  <Frame a={null}>
    <div className="mn-tl">
      <p className="mn-k">Playoff picture · {season}</p>
    </div>
    <div className="mn-stand">
      {tables.map((t) => (
        <ol key={t.conf}>
          <li className="mn-k mn-stand__conf">{t.conf}</li>
          {t.rows.slice(0, 10).map(({ seed, row }, i) => (
            <li key={row.team} className={seed ? 'mn-stand__in' : 'mn-stand__out'} style={{ animationDelay: `${0.15 + i * 0.05}s`, ...tone(row.team) }}>
              <i>{seed ?? ''}</i>
              <span className="mn-stand__logo">
                <TeamLogo team={row.team} size={64} decorative />
              </span>
              <span>{row.team}</span>
              <b>{row.record}</b>
            </li>
          ))}
        </ol>
      ))}
    </div>
  </Frame>
);

/** Ring of honor: the all-time power clubs one at a time, each its own world */
export const MinRingSweep = ({ data, picks }: { data: BannerData; picks: string[] }) => {
  const clubs = picks.map((n) => data.clubs.find((c) => c.team.name === n)).filter((c): c is BannerData['clubs'][number] => !!c);
  const step = useStep(clubs.length, 4200);
  const c = clubs[step];
  if (!c) return null;
  return (
    <div key={c.team.name} className="mn-swap">
      <Frame a={c.team.name}>
        <Num n={`#${c.rank}`} max={48} />
        <span className="mn-logo mn-glow" style={{ left: '50%', top: '42%', width: '20cqw' }}>
          <TeamLogo team={c.team.name} size={512} decorative />
        </span>
        <Cap
          k="Ring of honor · all-time power"
          nm={c.team.fullName}
          s={
            <>
              <b>{c.titles}</b> {c.titles === 1 ? 'title' : 'titles'} · <b>{c.rec.appearances}</b> Super Bowl trips · <b>{c.rec.hof.length}</b> Hall of Famers
              {c.star ? ` · greatest: ${displayName(c.star.name)}` : ''}
            </>
          }
        />
      </Frame>
    </div>
  );
};

export const MinRivalry = ({ data }: { data: RivalryNightData }) => {
  const { a, b, years } = data;
  const ta = teamOf(a);
  const tb = teamOf(b);
  const [s, setS] = useState<Series | null>(null);
  useEffect(() => {
    let live = true;
    void seriesOf(a, b, years).then((x) => live && setS(x));
    return () => {
      live = false;
    };
  }, [a, b, years]);
  const last = s?.last;
  return (
    <Frame a={ta?.name ?? a} b={tb?.name ?? b}>
      <span className="mn-hair mn-hair--short" />
      {s && <Num n={s.wa} max={38} style={{ left: '30%', opacity: s.wa < s.wb ? 0.3 : 0.6, ...tone(ta?.name ?? a) }} />}
      {s && <Num n={s.wb} max={38} style={{ left: '70%', opacity: s.wb < s.wa ? 0.3 : 0.6, ...tone(tb?.name ?? b) }} />}
      <span className="mn-logo" style={{ left: '30%', top: '50%', width: '13cqw' }}>
        <TeamLogo team={ta?.name ?? a} size={256} decorative />
      </span>
      <span className="mn-logo" style={{ left: '70%', top: '50%', width: '13cqw' }}>
        <TeamLogo team={tb?.name ?? b} size={256} decorative />
      </span>
      <Cap
        k={`Rivalry night · ${ta?.division === tb?.division && ta?.conference === tb?.conference ? `${ta?.conference} ${ta?.division}` : 'since 1999'}`}
        s={s ? `${s.games} meetings since 1999${s.ties ? ` · ${s.ties} tied` : ''}${last ? ` · latest ${last.season} ${last.label}, ${last.a}–${last.b}` : ''}` : ' '}
      />
    </Frame>
  );
};

export const MinTwoMinute = ({ data }: { data: TwoMinData }) => <MinGameWeek game={data.game} kick="Two-minute drill" sub={fmtDate(data.game.date)} />;

export const MinWeatherGame = ({ data }: { data: WxGameData }) => {
  const g = data.game;
  return <MinGameWeek game={g} kick={data.fx === 'snow' ? 'Snow game' : 'Weather game'} sub={[g.stadium, g.wind ? `wind ${Math.round(g.wind)} mph` : null, g.temp != null ? `${Math.round(g.temp)}°F` : null].filter(Boolean).join(' · ')} />;
};

export const MinLongOne = ({ data, sprites }: { data: LongOneData; sprites: boolean }) => {
  const { game: g, name, yards, kicker } = data;
  const gp = g.players.find((p) => p.name === name && (p.s.fg_long ?? 0) === yards) ?? g.players.find((p) => p.name === name);
  const abbr = gp ? (gp.side === 0 ? g.away : g.home) : g.home;
  const club = teamOf(abbr)?.name ?? abbr;
  const opp = teamOf(abbr === g.away ? g.home : g.away)?.name;
  return (
    <Frame a={club}>
      <Num n={yards} max={56} />
      {kicker && <Fig p={kicker} sprites={sprites} h={22} action="celebrate" className="mn-rise" style={{ left: '50%', top: '44%' }} />}
      <Cap k={`Longest field goal · ${g.season}`} nm={displayName(name)} s={`${yards} yards · ${club}${abbr === g.away ? ' at ' : ' vs '}${opp ?? ''} · ${fmtDate(g.date)}`} />
    </Frame>
  );
};

export const MinHometown = ({ data, sprites }: { data: HometownData; sprites: boolean }) => {
  const list = [...data.players].sort((x, y) => y.careerLegacy - x.careerLegacy).slice(0, 5);
  const best = list[0];
  return (
    <Frame a={best ? clubOfP(best)?.name : null}>
      <Num n={data.school.name} max={30} style={{ top: '40%', opacity: 0.35 }} />
      <div className="mn-five" style={{ gridTemplateColumns: `repeat(${list.length}, 1fr)` }}>
        {list.map((p, i) => {
          return (
            <div key={`${p.position}:${p.name}`} className="mn-five__one" style={{ animationDelay: `${0.2 + i * 0.2}s`, ...tone(clubOfP(p)?.name) }}>
              <Fig p={p} sprites={sprites} h={i === 0 ? 15 : 13} />
              <span className="mn-s mn-five__nm">{surnameOf(displayName(p.name))}</span>
            </div>
          );
        })}
      </div>
      <Cap k="Hometown · best in the league" nm={data.school.name} s={best ? <><b>{displayName(best.name)}</b> leads · {fmt(best.careerLegacy)} Career Legacy</> : null} />
    </Frame>
  );
};

/** Spotify: the cover small and sharp, the song, a hairline for the time */
export const MinPa = ({ np, club }: { np: NowPlaying; club: string }) => (
  <Frame a={club}>
    {np.art && <img className="mn-cover mn-rise" src={np.art} alt="" />}
    <Cap k="Now playing" nm={np.title} s={np.album ? `${np.artist} · ${np.album}` : np.artist} />
    {np.duration > 0 && (
      <span className="mn-pa__bar" aria-hidden="true">
        <span key={`${np.title}-${np.at}`} style={{ '--from': Math.min(1, np.progress / np.duration), '--rest': `${Math.max(0, np.duration - np.progress)}ms` } as CSSProperties} />
      </span>
    )}
  </Frame>
);
