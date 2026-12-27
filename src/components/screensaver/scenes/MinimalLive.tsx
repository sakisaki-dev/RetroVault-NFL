import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import TeamLogo from '@/components/brand/TeamLogo';
import { findNFLTeam } from '@/utils/nflTeams';
import { liftForDarkBg } from '@/utils/teamColors';
import { fmtTimePT } from '@/utils/tz';
import { freshEvent, type LiveGame, type ScoreEvent } from '@/utils/liveGames';
import { Glint, HalfFx, Sheen } from './MinimalScenes';
import './minimalScenes.css';
import './minimalLive.css';

/*
 * Live games in the Minimal show (owner, 2026-12-27: "only minimal screens can be shown which means that the game
 * screens for current games also need to be updated"). Same language as MinimalScenes.tsx: each club's world on black,
 * its logo dark behind, the pixel pattern, the score as a huge outlined number in club colours, one caption.
 *   Game Day       one game: two halves, the scores, a hairline field with the ball, quarter and clock, down and distance;
 *                  a score brightens the scoring club's half (no confetti).
 *   Red Zone wall  the live games set like a newspaper page, leaders bright, red-zone games marked by a red hairline.
 */

const teamOf = (abbr: string) => findNFLTeam(abbr);
const tone = (abbr: string | null): CSSProperties => {
  const t = abbr ? teamOf(abbr) : undefined;
  return t ? ({ '--c': liftForDarkBg(t.primaryColor, 45), '--c2': `hsl(${t.secondaryColor})` } as CSSProperties) : ({ '--c': '#8d97ad', '--c2': '#3b6fd8' } as CSSProperties);
};

const Half = ({ abbr, side, lit }: { abbr: string | null; side?: 'l' | 'r'; lit?: boolean }) => {
  const t = abbr ? teamOf(abbr) : undefined;
  return (
    <div className={`mn-half${side ? ` mn-half--${side}` : ''}${lit ? ' ml-lit' : ''}`} style={tone(abbr)} aria-hidden="true">
      {t && (
        <span className="mn-bgl">
          <TeamLogo team={t.name} size={512} decorative />
        </span>
      )}
      <HalfFx />
    </div>
  );
};

const Num = ({ n, max, style }: { n: string | number; max: number; style?: CSSProperties }) => {
  const s = String(n);
  return (
    <span className="mn-num" style={{ fontSize: `${Math.min(max, 190 / Math.max(1, s.length))}cqw`, ...style }} aria-hidden="true">
      {s}
      <Glint text={s} />
    </span>
  );
};

const LiveDot = ({ children }: { children: ReactNode }) => (
  <p className="mn-k ml-live">
    <i aria-hidden="true" />
    {children}
  </p>
);

const useNow = (ms: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

const quarterWord = (g: LiveGame) => (/half/i.test(g.desc) ? 'Halftime' : g.period > 4 ? 'Overtime' : `${['', '1st', '2nd', '3rd', '4th'][g.period] ?? ''} quarter`);
/** "3rd quarter · 4:12", Halftime, Final, or the kickoff time */
const statusLine = (g: LiveGame) => {
  if (g.state === 'post') return g.period > 4 ? 'Final · OT' : 'Final';
  if (g.state === 'pre') return `Kickoff ${fmtTimePT(g.kick)} PT`;
  if (/half/i.test(g.desc)) return 'Halftime';
  return g.clock ? `${quarterWord(g)} · ${g.clock}` : quarterWord(g);
};
const shortStatus = (g: LiveGame) => {
  if (g.state === 'post') return 'Final';
  if (g.state === 'pre') return fmtTimePT(g.kick);
  if (/half/i.test(g.desc)) return 'Half';
  return `${g.period > 4 ? 'OT' : `Q${g.period}`} ${g.clock}`.trim();
};
/** The ball, 0 (away's goal line) to 100 (home's) */
const ballAt = (g: LiveGame): { x: number; red: boolean } | null => {
  const s = g.sit;
  if (!s?.spot || !s.poss) return null;
  const x = s.spot.side === g.away.abbr ? s.spot.yd : 100 - s.spot.yd;
  const toGo = s.poss === g.away.abbr ? 100 - x : x;
  return { x, red: s.redZone || toGo <= 20 };
};
const inRedZone = (g: LiveGame) => g.state === 'in' && (g.sit?.redZone || (ballAt(g)?.red ?? false));
const ddLine = (g: LiveGame) => (g.sit?.dd ? `${g.sit.dd}${g.sit.spot ? ` at ${g.sit.spot.side} ${g.sit.spot.yd}` : ''}` : '');

export const MinGameDay = ({ g, events }: { g: LiveGame; events: ScoreEvent[] }) => {
  const now = useNow(500);
  const ev = freshEvent(events, g.id, now);
  const rz = inRedZone(g);
  const ball = ballAt(g);
  const a = g.away;
  const h = g.home;
  const side = (t: LiveGame['home'], x: number, lead: boolean, trail: boolean) => (
    <>
      <Num n={t.score} max={38} style={{ left: `${x}%`, opacity: trail ? 0.28 : lead ? 0.7 : 0.55, ...tone(t.abbr) }} />
      <span className="mn-logo" style={{ left: `${x}%`, top: '44%', width: '13cqw', opacity: trail ? 0.55 : 1 }}>
        <TeamLogo team={t.name} size={256} decorative />
      </span>
      {g.sit?.poss === t.abbr && g.state === 'in' && <span className="ml-poss" style={{ left: `${x}%`, ...tone(t.abbr) }} aria-label="Ball" />}
    </>
  );
  const evTeam = ev ? teamOf(ev.abbr) : undefined;
  return (
    <div className={`mn ml-gd${rz ? ' is-rz' : ''}`} style={tone(a.abbr)}>
      <Half abbr={a.abbr} side="l" lit={ev?.side === 'away'} />
      <Half abbr={h.abbr} side="r" lit={ev?.side === 'home'} />
      <span className="mn-dither" aria-hidden="true" />
      <Sheen />
      <span className="mn-hair mn-hair--short" />
      {g.state === 'in' ? <LiveDot>Live · {g.venue || 'Game day'}</LiveDot> : <p className="mn-k mn-top">{g.venue || 'Game day'}</p>}
      {side(a, 30, a.score > h.score, a.score < h.score)}
      {side(h, 70, h.score > a.score, h.score < a.score)}
      {ball && (
        <div className={`ml-field${ball.red ? ' is-red' : ''}`} aria-hidden="true">
          <span className="ml-field__end" />
          <span className="ml-field__mid" />
          <span className="ml-field__end ml-field__end--r" />
          <span className="ml-field__ball" style={{ left: `${ball.x}%` }} />
        </div>
      )}
      <div className="mn-cap">
        {ev ? (
          <p key={ev.at} className="mn-k ml-ev" style={tone(ev.abbr)}>
            {ev.kind.toLowerCase()} · {evTeam?.name ?? ev.abbr}
          </p>
        ) : rz ? (
          <p className="mn-k ml-rzk">Red zone</p>
        ) : null}
        <p className="mn-nm">{statusLine(g)}</p>
        <p className="mn-s">{g.state === 'in' ? ddLine(g) || g.desc : `${a.name} ${a.score} · ${h.name} ${h.score}`}</p>
      </div>
    </div>
  );
};

export const MinRedZone = ({ games, more }: { games: LiveGame[]; more: number }) => {
  const rzCount = games.filter(inRedZone).length;
  const list = games.slice(0, 12);
  const row = (t: LiveGame['home'], other: number, poss: boolean) => (
    <span className={`ml-row${t.score > other ? ' is-lead' : t.score < other ? ' is-trail' : ''}`}>
      <span>
        {t.name}
        {poss && <i className="ml-row__ball" aria-label="Ball" />}
      </span>
      <b>{t.score}</b>
    </span>
  );
  return (
    <div className="mn ml-wall">
      <Half abbr={list[0]?.home.abbr ?? null} />
      <span className="mn-dither" aria-hidden="true" />
      <Sheen />
      <div className="mn-tl">
        <LiveDot>Live · Red zone</LiveDot>
        <p className="mn-nm mn-nm--sm">
          {games.length + more} games on{rzCount ? ` · ${rzCount} in the red zone` : ''}
        </p>
      </div>
      <div className="ml-grid" style={{ '--rows': Math.ceil(list.length / 2) } as CSSProperties}>
        {list.map((g, i) => {
          const rz = inRedZone(g);
          return (
            <div key={g.id} className={`ml-game${rz ? ' is-rz' : ''}`} style={{ animationDelay: `${0.15 + i * 0.06}s` }}>
              {row(g.away, g.home.score, g.state === 'in' && g.sit?.poss === g.away.abbr)}
              {row(g.home, g.away.score, g.state === 'in' && g.sit?.poss === g.home.abbr)}
              <span className="ml-game__st">
                {shortStatus(g)}
                {g.state === 'in' && g.sit?.dd ? ` · ${ddLine(g)}` : ''}
                {rz ? <em> · Red zone</em> : null}
              </span>
            </div>
          );
        })}
      </div>
      {more > 0 && <p className="mn-s ml-more">+{more} more live</p>}
    </div>
  );
};
