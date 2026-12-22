import { Trophy } from 'lucide-react';
import { Fragment, useMemo, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { useLeague } from '@/context/LeagueContext';
import type { Player } from '@/types/player';
import { isInLeague } from '@/components/InLeague';
import TeamLogo from '@/components/timeline/TeamLogo';
import { ArcadeToggle, ClubStrip, PixelIcon, clubVars } from '@/components/arcade';
import { Reveal, stag, useArrive } from '@/components/motion/Reveal';
import { CountText } from '@/components/brand/CountUp';
import { StarSprite, seedOrder } from './NflSeasonExtras';
import { SectionTitle } from './SeasonGames';
import { findNFLTeam } from '@/utils/nflTeams';
import { openTeamPage } from '@/utils/teamSearch';
import { displayName } from '@/utils/displayName';
import { playedFor, useSeasonRoster } from '@/utils/clubFaces';
import { ClinchTag } from './ClinchTag';
import { pctText, type OddsClub, type PlayoffOdds } from '@/utils/playoffOdds';
import PlayoffBracket, { type BracketTeam } from './PlayoffBracket';
import './odds.css';

/**
 * Season page, "Playoff race": the odds file's chances for each club in a conference (playoffs, division, bye, title),
 * the clinched / eliminated marks the bound check proved, and what the coming week can settle. Once the regular season
 * is over it shows the final seeds instead and hides the odds. Rules over public/data/nfl/playoff_odds.json.
 */
const nickOf = (abbr: string) => findNFLTeam(abbr)?.name ?? abbr;
const cv = (club?: string | null) => clubVars(club) as CSSProperties;

/** The best player (Career Legacy) on each club's roster now, for the cards that stand someone on the club colour. */
export const useClubStars = (season?: number): Map<string, Player> => {
  const { getAllPlayers, dataVersion } = useLeague();
  const roster = useSeasonRoster(season);
  return useMemo(() => {
    const m = new Map<string, Player>();
    getAllPlayers().forEach((p) => {
      if (p.isRealLegend || !isInLeague(p)) return;
      const club = findNFLTeam(p.team)?.name;
      if (!club || !playedFor(roster, club, p)) return;
      const cur = m.get(club);
      if (!cur || (p.careerLegacy ?? 0) > (cur.careerLegacy ?? 0)) m.set(club, p);
    });
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion, roster]);
};

const Bar = ({ p, club, label }: { p: number; club: string; label: string }) => (
  <span className="po-bar" style={cv(club)} role="img" aria-label={`${label} ${pctText(p)}`}>
    <i className="mo-grow" style={{ width: `${Math.max(p > 0 ? 2 : 0, p * 100)}%` }} />
    <b><CountText text={pctText(p)} /></b>
  </span>
);

const seedLabel = (c: OddsClub) =>
  c.seed == null ? 'Out' : c.seed === 1 ? 'Seed 1 · bye' : c.tag === 'y' ? `Seed ${c.seed} · division` : `Seed ${c.seed} · wild card`;

type SeedRow = { abbr: string; w: number; l: number; t: number; division: string; pct: number; diff: number };

/**
 * Seeds view: both conferences side by side, seeds 1 to 7 by the standings as they stand (the site's own order, see
 * seedOrder: division winners first, then wild cards, by win percentage then point differential), a dashed cut line
 * and the first club out. Seed 1 (the bye) is gold; a row opens the club like the odds table's names do.
 */
const SeedsView = ({ rows }: { rows: Record<'AFC' | 'NFC', SeedRow[]> }) => (
  <div className="ps-grid">
    {(['AFC', 'NFC'] as const).map((conf) => {
      const by = new Map(rows[conf].map((r) => [r.abbr, r] as const));
      const order = seedOrder(rows[conf]).map((a) => by.get(a)!);
      const row = (r: SeedRow, i: number) => {
        const nick = nickOf(r.abbr);
        const out = i >= 7;
        return (
          <li key={r.abbr} className={cn(out && 'is-out')}>
            {i === 7 && <span className="ps-cut" aria-hidden />}
            <button type="button" className={cn('ps-row mo-rise', i === 0 && 'is-bye')} style={{ ...cv(nick), ...stag(i, 40) }} onClick={() => openTeamPage(nick)} aria-label={`${out ? 'First out' : `Seed ${i + 1}`}: ${nick}, ${r.w}-${r.l}${r.t ? `-${r.t}` : ''}${i === 0 ? ', first-round bye' : ''}. Open the team`}>
              <span className="ps-n">{out ? '–' : i + 1}</span>
              <TeamLogo team={nick} decorative className="ps-logo" />
              <b className="ps-abbr">{r.abbr}</b>
              <span className="ps-rec">{r.w}-{r.l}{r.t ? `-${r.t}` : ''}</span>
            </button>
          </li>
        );
      };
      return (
        <section key={conf} className="ps-col" aria-label={`${conf} seeds`}>
          <h4 className="po-h">{conf}</h4>
          <ol className="ps-list">{order.slice(0, 8).map(row)}</ol>
        </section>
      );
    })}
  </div>
);

/** `through`: the week the whole page runs through (ESPN's finals included); the odds themselves may be a few weeks older. */
/**
 * `table`: the page's own standings, whose records (by abbreviation) the race shows, so its W-L matches the Table one
 * tap away; the odds file's records can be weeks older (QA pass 4, SEASON-2: 49ers 9-1 here, 13-1 in the Table).
 */
const PlayoffRace = ({ odds, through, table }: { odds: PlayoffOdds; through?: number; table?: readonly { abbr: string; w: number; l: number; t: number; conference?: string; division?: string; pct?: number; diff?: number }[] }) => {
  const records = useMemo(() => new Map((table ?? []).map((r) => [r.abbr, r] as const)), [table]);
  const arrive = useArrive<HTMLDivElement>();
  const [conf, setConf] = useState<'AFC' | 'NFC'>('AFC');
  const [view, setView] = useState<'bracket' | 'seeds' | 'odds'>('bracket');
  const [open, setOpen] = useState<string | null>(null);
  const [allScen, setAllScen] = useState(false);
  const stars = useClubStars();
  const final = odds.status === 'final';
  const rows = useMemo(
    () =>
      Object.entries(odds.clubs)
        .filter(([, c]) => c.conf === conf)
        .sort(([a, x], [b, y]) =>
          final ? (x.seed ?? 99) - (y.seed ?? 99) || y.w - x.w : y.playoffs - x.playoffs || y.divWin - x.divWin || y.w - x.w || a.localeCompare(b),
        ),
    [odds, conf, final],
  );
  const seedRows = useMemo(() => {
    const out: Record<'AFC' | 'NFC', SeedRow[]> = { AFC: [], NFC: [] };
    const tbl = new Map((table ?? []).map((r) => [r.abbr, r] as const));
    Object.entries(odds.clubs).forEach(([abbr, c]) => {
      const r = tbl.get(abbr);
      const w = r?.w ?? c.w, l = r?.l ?? c.l, t = r?.t ?? c.t;
      out[c.conf].push({ abbr, w, l, t, division: r?.division ?? c.division, pct: r?.pct ?? (w + t / 2) / Math.max(1, w + l + t), diff: r?.diff ?? c.diff });
    });
    return out;
  }, [odds, table]);
  const seeds = !final && view === 'seeds';
  const bracket = !final && view === 'bracket';
  const bracketOrder = useMemo(() => {
    const out: Record<'AFC' | 'NFC', BracketTeam[]> = { AFC: [], NFC: [] };
    (['AFC', 'NFC'] as const).forEach((c) => {
      const by = new Map(seedRows[c].map((r) => [r.abbr, r] as const));
      out[c] = seedOrder(seedRows[c]).slice(0, 7).map((a) => by.get(a)!).filter(Boolean);
    });
    return out;
  }, [seedRows]);
  const lead = final ? rows.find(([, c]) => c.seed === 1) : [...rows].sort(([, a], [, b]) => b.bye - a.bye)[0];
  const leadStar = lead ? stars.get(nickOf(lead[0])) : undefined;
  const scen = odds.scenarios.filter((s) => odds.clubs[s.club]?.conf === conf);
  const shownScen = allScen ? scen : scen.slice(0, 6);
  // the chances are modelled on the games the odds file holds (weeks 1 to odds.week - 1); the standings can be further on
  const modelled = odds.week - 1;
  const kicker = final
    ? `${odds.season} final playoff picture`
    : through && through > modelled
      ? `${odds.season} · after week ${through} of ${odds.weeksTotal} · odds from week ${modelled}`
      : `${odds.season} · after week ${Math.max(through ?? 0, modelled)} of ${odds.weeksTotal}`;

  return (
    <div ref={arrive} className="sx-block po" id="playoff-race">
      <SectionTitle
        kicker={kicker}
        glyph={Trophy}
        right={
          final ? (
            <ArcadeToggle<'AFC' | 'NFC'> label="Conference" size="sm" value={conf} onChange={setConf} options={[{ value: 'AFC', label: 'AFC' }, { value: 'NFC', label: 'NFC' }]} />
          ) : (
            <ArcadeToggle<'bracket' | 'seeds' | 'odds'> label="Playoff view" size="sm" value={view} onChange={setView} options={[{ value: 'bracket', label: 'Bracket' }, { value: 'seeds', label: 'Seeds' }, { value: 'odds', label: 'Odds' }]} />
          )
        }
      >
        {final ? 'Playoff field' : 'Playoff race'}
      </SectionTitle>

      {bracket ? (
        <Reveal className="pb-wrap">
          <PlayoffBracket order={bracketOrder} season={odds.season} />
          <p className="sx-note">If the season ended today. Later rounds assume the higher seed wins.</p>
        </Reveal>
      ) : seeds ? (
        <Reveal className="po-panel ps">
          <SeedsView rows={seedRows} />
          <p className="sx-note">Seed 1 gets the bye. Division winners take 1 to 4, then three wild cards.</p>
        </Reveal>
      ) : (<>
      {!final && (
        <div className="po-conf">
          <ArcadeToggle<'AFC' | 'NFC'> label="Conference" size="sm" value={conf} onChange={setConf} options={[{ value: 'AFC', label: 'AFC' }, { value: 'NFC', label: 'NFC' }]} />
        </div>
      )}
      <div className={cn('po-grid', !final && scen.length === 0 && 'po-grid--solo')}>
        <Reveal className="po-panel">
          {lead && (
            <div className="po-lead mo-rise" style={cv(nickOf(lead[0]))}>
              {leadStar && (
                <span className="po-lead__fig" aria-hidden>
                  <StarSprite name={leadStar.name} pos={leadStar.position} team={nickOf(lead[0])} size="m" celebrate />
                </span>
              )}
              <TeamLogo team={nickOf(lead[0])} decorative className="po-lead__logo" />
              <span className="po-lead__txt">
                <span className="po-lead__kick">{final ? `${conf} No. 1 seed` : `${conf} bye favourite`}</span>
                <span className="po-lead__name">{nickOf(lead[0])}</span>
                <span className="po-lead__sub">{final ? 'Top seed, first-round bye' : `${pctText(lead[1].bye)} to earn the bye · ${pctText(lead[1].superBowl)} to win the Super Bowl`}</span>
              </span>
              {leadStar && <span className="po-lead__who">{displayName(leadStar.name)}</span>}
            </div>
          )}

          <div className="po-scroll" tabIndex={0} aria-label={`${conf} ${final ? 'playoff seeds' : 'playoff odds'}`}>
            <table className="po-table">
              <caption className="sr-only">{conf} {final ? 'final playoff seeds' : 'playoff odds'}, {odds.season}</caption>
              <thead>
                <tr>
                  <th scope="col">Club</th>
                  <th scope="col" className="po-r">W-L</th>
                  {final ? (
                    <th scope="col">Result</th>
                  ) : (
                    <>
                      <th scope="col">Playoffs</th>
                      <th scope="col" className="po-hide">Division</th>
                      <th scope="col" className="po-hide">Bye</th>
                      <th scope="col">Title</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map(([abbr, c], ri) => {
                  const nick = nickOf(abbr);
                  const exp = open === abbr;
                  return (
                    <Fragment key={abbr}>
                      <tr className={cn('po-row', c.tag !== 'e' && 'mo-rise', exp && 'is-open', c.tag === 'e' && 'is-out')} style={stag(ri + 1, 70)} onClick={() => setOpen(exp ? null : abbr)}>
                        <th scope="row">
                          <span className="po-club">
                            {final && <span className="po-seed">{c.seed ?? '–'}</span>}
                            <ClubStrip club={nick} size="sm" onClick={() => openTeamPage(nick)} aria-label={`${nick}: open the team`}>{nick}</ClubStrip>
                            <ClinchTag tag={c.tag} />
                          </span>
                        </th>
                        <td className="po-r po-rec">{(() => {
                          const r = records?.get(abbr) ?? c;
                          return `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}`;
                        })()}</td>
                        {final ? (
                          <td className="po-res">{seedLabel(c)}</td>
                        ) : (
                          <>
                            <td><Bar p={c.tag === 'e' ? 0 : c.playoffs} club={nick} label={`${nick} playoffs`} /></td>
                            <td className="po-hide"><Bar p={c.tag === 'e' ? 0 : c.divWin} club={nick} label={`${nick} division`} /></td>
                            <td className="po-hide"><Bar p={c.tag === 'e' ? 0 : c.bye} club={nick} label={`${nick} bye`} /></td>
                            <td><Bar p={c.tag === 'e' ? 0 : c.superBowl} club={nick} label={`${nick} Super Bowl`} /></td>
                          </>
                        )}
                      </tr>
                      {!final && exp && (
                        <tr className="po-more">
                          <td colSpan={4}>
                            <span>Division <b>{pctText(c.divWin)}</b></span>
                            <span>Bye <b>{pctText(c.bye)}</b></span>
                            <span>Conference <b>{pctText(c.conference)}</b></span>
                            <span>Exp. wins <b>{c.expWins.toFixed(1)}</b></span>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="sx-note">
            <b>x</b> clinched · <b>y</b> division · <b>z</b> top seed · <b>e</b> out · Title = Super Bowl
          </p>
        </Reveal>

        {(final || scen.length > 0) && (
        <Reveal className="po-panel po-scen">
          <h4 className="po-h">
            <PixelIcon name="flag" size={12} /> {final ? 'How the seeds fell' : `What it takes in week ${odds.week}`}
          </h4>
          {final ? (
            <p className="po-empty">Division winners seed 1–4, then the three best records.</p>
          ) : (
            <ul className="po-list">
              {shownScen.map((s, i) => {
                const nick = nickOf(s.club);
                return (
                  <li key={`${s.club}-${s.kind}`} className="mo-rise" style={stag(i, 50)}>
                    <ClinchTag tag={s.kind} />
                    <span>
                      <ClubStrip club={nick} size="sm" onClick={() => openTeamPage(nick)}>{nick}</ClubStrip>
                      {s.text.slice(nick.length)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {!final && scen.length > 6 && (
            <button type="button" className="ax-chip" onClick={() => setAllScen((v) => !v)} aria-expanded={allScen}>
              {allScen ? 'Show fewer' : `All ${scen.length}`}
            </button>
          )}
        </Reveal>
        )}
      </div>
      </>)}
      {!final && !seeds && (
        <p className="sx-note po-method">
          The {odds.left} games left, played {odds.sims.toLocaleString()} times from the betting lines.
        </p>
      )}
    </div>
  );
};

export default PlayoffRace;
