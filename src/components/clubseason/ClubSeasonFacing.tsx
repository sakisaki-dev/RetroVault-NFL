import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/brand/TeamLogo';
import { Reveal, stag } from '@/components/motion/Reveal';
import { CountText } from '@/components/brand/CountUp';
import { findNFLTeam } from '@/utils/nflTeams';
import { ROUND_LABEL } from '@/utils/gameFinder';
import { openClubSeason, type SeasonResult, type Ticket } from '@/utils/clubSeason';
import type { TableRow } from '@/utils/schedule';
import { Band } from './ClubSeasonSection';
import { ordinal } from './ClubSeasonHero';
import { clubTone, lineText } from './ClubSeasonParts';

interface Props {
  abbr: string;
  year: number;
  cell: TableRow | null;
  table: TableRow[] | null;
  tickets: Ticket[];
  result: SeasonResult;
  onOpenGame: (id: string) => void;
}

const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
const rec = (ts: Ticket[]) => {
  const w = ts.filter((t) => t.r === 'W').length;
  const l = ts.filter((t) => t.r === 'L').length;
  const d = ts.filter((t) => t.r === 'T').length;
  return `${w}-${l}${d ? `-${d}` : ''}`;
};

/**
 * A game as a matchup tile (owner's pick, concept B): the club's colour and logo on the left, the opponent's on the
 * right, split on a slant like the game page's header, and the score in a scoreboard box between them. On a hover the
 * winner's side pushes the slant across. Opens the game.
 */
const Matchup = ({ abbr, t, kicker, label, onOpenGame }: { abbr: string; t: Ticket; kicker: string; label: string; onOpenGame: (id: string) => void }) => {
  const opp = findNFLTeam(t.opp);
  const how = t.r === 'W' ? 'won' : t.r === 'L' ? 'lost' : 'tied';
  const note = [t.ot ? 'OT' : '', t.upset ? 'Upset' : '', lineText(t.fav)].filter(Boolean).join(' · ');
  return (
    <button
      type="button"
      className={cn('pg-mu', t.r && `is-${t.r}`)}
      style={{ ['--a' as string]: clubTone(abbr), ['--b' as string]: clubTone(t.opp) }}
      disabled={!t.game}
      onClick={() => t.game && onOpenGame(t.game.id)}
      aria-label={`${label}: ${t.home ? 'vs' : 'at'} ${opp?.name ?? t.opp}${t.r ? `, ${how} ${t.pf} to ${t.pa}` : ', not played yet'}${t.upset ? (t.upset === 'win' ? `, as a ${Math.abs(t.fav ?? 0)}-point underdog` : `, as a ${t.fav}-point favourite`) : ''}. Open the game`}
    >
      <span className="pg-mu__side"><TeamLogo team={abbr} size={40} decorative className="pg-logo" /></span>
      <span className="pg-mu__box">
        <small>{kicker}</small>
        <b className="num">{t.r ? <><em className={t.r === 'W' ? 'is-w' : undefined}>{t.pf}</em> - <em className={t.r === 'L' ? 'is-w' : undefined}>{t.pa}</em></> : `${t.home ? 'vs' : '@'} ${opp?.abbreviation ?? t.opp}`}</b>
        {note && <i>{note}</i>}
      </span>
      <span className="pg-mu__side"><TeamLogo team={t.opp ?? ''} size={40} decorative className="pg-logo" /></span>
    </button>
  );
};

/**
 * The page facing the cover: club-colour bands for the season at a glance (points, differential, power, division
 * place), that season's division table (the club highlighted; another club opens its own season), the splits and the
 * postseason games. Every figure is the season table's or the game log's.
 */
const ClubSeasonFacing = ({ abbr, year, cell, table, tickets, result, onOpenGame }: Props) => {
  const reg = useMemo(() => tickets.filter((t) => t.type === 'REG' && !t.bye && t.r), [tickets]);
  const post = useMemo(() => tickets.filter((t) => t.type !== 'REG'), [tickets]);
  const division = useMemo(
    () => (cell?.division && table ? table.filter((r) => r.division === cell.division).sort((a, b) => (a.divisionRank ?? 9) - (b.divisionRank ?? 9) || b.pct - a.pct) : []),
    [cell?.division, table],
  );
  // the last game played and the next one to come: on a phone they sit right under the division table
  const lastGame = [...tickets].reverse().find((t) => !t.bye && t.r);
  const nextGame = tickets.find((t) => !t.bye && !t.r && t.game);
  const lastNext = [lastGame ? ([ 'Last game', lastGame ] as const) : null, nextGame ? ([ 'Next game', nextGame ] as const) : null].filter(Boolean) as (readonly [string, Ticket])[];
  const glance: [string, string, string?][] = [];
  if (cell) {
    glance.push(['Points for', String(cell.pf)], ['Against', String(cell.pa)], ['Diff', signed(cell.diff), cell.diff > 0 ? 'is-up' : cell.diff < 0 ? 'is-dn' : '']);
    if (cell.power) glance.push(['Power', `No. ${cell.power}`]);
    if (cell.division && cell.divisionRank) glance.push([cell.division, ordinal(cell.divisionRank)]);
  }
  const margin = (t: Ticket) => (t.pf ?? 0) - (t.pa ?? 0);
  const best = reg.filter((t) => t.r === 'W').sort((a, b) => margin(b) - margin(a))[0];
  const worst = reg.filter((t) => t.r === 'L').sort((a, b) => margin(a) - margin(b))[0];
  const splits: [string, string, string?][] = reg.length
    ? [
        ['Home', cell?.home ?? rec(reg.filter((t) => t.home))],
        ['Away', cell?.away ?? rec(reg.filter((t) => !t.home))],
        ['One-score', cell?.oneScore ?? rec(reg.filter((t) => Math.abs(margin(t)) <= 8)), 'is-up'],
        ...(best ? ([['Biggest win', signed(margin(best))]] as [string, string][]) : []),
        ...(worst ? ([['Worst loss', signed(margin(worst))]] as [string, string][]) : []),
      ]
    : [];
  return (
    <div className="pg-inside">
      {glance.length > 0 && (
        <Reveal as="section" className="pg-sec pg-sec--glance">
          <Band title="At a glance" note={cell ? `${cell.ppg.toFixed(1)} a game for, ${cell.papg.toFixed(1)} against` : undefined} />
          <dl className="pg-glance num">
            {glance.map(([k, v, c], i) => (
              <div key={k} className="mo-rise" style={stag(i, 40)}><dt>{k}</dt><dd className={c}><CountText text={v} /></dd></div>
            ))}
          </dl>
        </Reveal>
      )}
      {division.length > 0 && (
        <Reveal as="section" className="pg-sec pg-sec--div">
          {/* a season still being played has no final table yet: say what the standings run through (UX audit 1.3) */}
          <Band title={cell?.division ?? 'Division'} note={result.live ? `Standings through week ${reg.length ? Math.max(...reg.map((t) => t.week)) : 0}` : `${year} final table`} />
          <ol className="pg-table">
            {division.map((r, i) => {
              const me = r.abbr === abbr;
              const name = findNFLTeam(r.abbr)?.name ?? r.team;
              return (
                <li key={r.abbr} className="mo-rise" style={stag(i, 50)}>
                  <button
                    type="button"
                    className={cn('pg-st', me && 'is-me')}
                    style={{ ['--c' as string]: clubTone(r.abbr) }}
                    disabled={me}
                    aria-current={me ? 'true' : undefined}
                    onClick={() => openClubSeason(name, year)}
                    aria-label={`${ordinal(r.divisionRank ?? i + 1)}: ${name}, ${r.record}${me ? '' : `. Open the ${year} ${name}`}`}
                  >
                    <TeamLogo team={r.abbr} size={96} decorative className="pg-st__wm" />
                    <span className="pg-st__rk num">{r.divisionRank ?? i + 1}</span>
                    <span className="pg-st__n">{name}</span>
                    <b className="num"><CountText text={r.record} /></b>
                  </button>
                </li>
              );
            })}
          </ol>
        </Reveal>
      )}
      {lastNext.length > 0 && (
        <Reveal as="section" className="pg-sec pg-sec--ln">
          <ul className="pg-ln">
            {lastNext.map(([label, t], i) => (
              <li key={label} className="mo-rise" style={stag(i, 60)}>
                <Matchup abbr={abbr} t={t} kicker={`${label} · ${t.type === 'REG' ? `Wk ${t.week}` : ROUND_LABEL[t.type] ?? t.type}`} label={label} onOpenGame={onOpenGame} />
              </li>
            ))}
          </ul>
        </Reveal>
      )}
      {splits.length > 0 && (
        <Reveal as="section" className="pg-sec">
          <Band title="Splits" note="regular season" />
          <dl className="pg-glance is-splits num">
            {splits.map(([k, v, c], i) => (
              <div key={k} className="mo-rise" style={stag(i, 40)}><dt>{k}</dt><dd className={c}><CountText text={v} /></dd></div>
            ))}
          </dl>
        </Reveal>
      )}
      <Reveal as="section" className="pg-sec">
        <Band title="Postseason" note={result.text || undefined} />
        {post.length ? (
          <ul className="pg-post">
            {post.map((t, i) => (
              <li key={t.game?.id ?? i} className="mo-rise" style={stag(i, 60)}>
                <Matchup abbr={abbr} t={t} kicker={ROUND_LABEL[t.type] ?? t.type} label={ROUND_LABEL[t.type] ?? t.type} onOpenGame={onOpenGame} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="pg-post is-none">{result.live ? 'The season is still being played.' : `No playoff games: the ${year} season ended in the regular season.`}</p>
        )}
      </Reveal>
    </div>
  );
};

export default ClubSeasonFacing;
