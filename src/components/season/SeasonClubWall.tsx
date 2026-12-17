import { ListOrdered } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { InfoTip } from '@/components/ui/InfoTip';
import { cn } from '@/lib/utils';
import { useLeague } from '@/context/LeagueContext';
import type { Player } from '@/types/player';
import TeamLogo from '@/components/brand/TeamLogo';
import { StarSprite, clinchTags, playoffSeeds, type Clinch } from '@/components/season/NflSeasonExtras';
import { isInLeague } from '@/components/InLeague';
import { findNFLTeam } from '@/utils/nflTeams';
import { getReadableTextOn } from '@/utils/teamColors';
import { useGameSprites } from '@/utils/gameSprites';
import { normalizeName, usePlayerExtras } from '@/utils/playerExtras';
import type { SeasonView } from '@/utils/seasonLive';
import { ArcadeToggle, PixelIcon } from '@/components/arcade';
import { Reveal, stag, useArrive } from '@/components/motion/Reveal';
import { usePlayoffOdds } from '@/utils/playoffOdds';
import { openClubSeason, prefetchClubSeason } from '@/utils/clubSeason';
import { goSeasonSection, SEASON_DIV_EVENT, hashDivision } from '@/utils/seasonLink';
import { SectionTitle } from './SeasonGames';
import { signed } from './seasonGamesUi';
import '@/components/teams/nfl/clubWall.css';
import './seasonWall.css';
import { reducedMotion } from '@/utils/motion';
import { usePhone } from '@/hooks/usePhone';
import { seasonLead } from '@/utils/seasonLive';
import CountUp, { CountText } from '@/components/brand/CountUp';

type Row = SeasonView['table'][number];
type Sort = 'division' | 'power' | 'record' | 'name';
type Conf = 'all' | 'AFC' | 'NFC';

const SORTS: { value: Sort; label: string }[] = [
  { value: 'division', label: 'Division' },
  { value: 'power', label: 'Power' },
  { value: 'record', label: 'Record' },
  { value: 'name', label: 'A–Z' },
];
const CONFS: { value: Conf; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'AFC', label: 'AFC' },
  { value: 'NFC', label: 'NFC' },
];

interface Club {
  row: Row;
  top: Player[];
}

const divLabel = (r: Row) => (r.division ? (r.division.startsWith(r.conference ?? '') ? r.division : `${r.conference} ${r.division}`) : 'League');
const byRecord = (a: Row, b: Row) => b.pct - a.pct || b.diff - a.diff || (a.power || 99) - (b.power || 99);

interface TileProps {
  club: Club;
  leader?: boolean;
  big?: boolean;
  at: number;
  seed?: number;
  tag?: Clinch;
  champion: boolean;
  made: boolean;
  done: boolean;
  hasSprites: boolean;
  year: string;
  /** phone standings (owner picked 5.2 B): the leader's banner carries the table's numbers on a glass plate */
  plate?: boolean;
}

const num = (n: number, f: (n: number) => string) => (Number.isFinite(n) ? f(n) : '–');
const pctText = (p: number) => num(p, (v) => v.toFixed(3).replace(/^0/, ''));
const Nums = ({ row, count }: { row: Row; count?: boolean }) => (
  <>
    <span role="cell"><CountText text={row.record} /></span>
    <span role="cell">{count && Number.isFinite(row.pct) ? <CountUp value={row.pct} decimals={3} format={(v) => v.toFixed(3).replace(/^0/, '')} id="pct" /> : pctText(row.pct)}</span>
    <span role="cell">{count && Number.isFinite(row.diff) ? <CountUp value={row.diff} decimals={0} format={signed} id="diff" /> : num(row.diff, signed)}</span>
    <span role="cell" className={cn(row.streak?.startsWith('W') && 'sw-w', row.streak?.startsWith('L') && 'sw-l')}>{row.streak || '–'}</span>
  </>
);

const Tile = ({ club, leader, big, at, seed, tag, champion, made, done, hasSprites, year, plate }: TileProps) => {
  const { row, top } = club;
  const t = findNFLTeam(row.team);
  if (!t) return null;
  const primary = t.primaryColor;
  const secondary = t.secondaryColor !== t.primaryColor ? t.secondaryColor : '226 33% 18%';
  const sprites = leader ? (top.length === 3 ? [top[1], top[0], top[2]] : top) : top.slice(0, 1);
  const power = Number.isFinite(row.power) ? row.power : null;
  return (
    <div
      className={cn('cw-tile mo-rise', !leader && 'cw-tile--thin', leader && 'cw-tile--lead', plate && 'cw-tile--plate', champion && 'cw-tile--champ', big && 'cw-tile--rank', done && !made && 'sw-out')}
      style={{
        ...stag(at, 40),
        ['--p' as string]: `hsl(${primary})`,
        ['--s' as string]: `hsl(${secondary})`,
        background: `linear-gradient(155deg, hsl(${primary}) 0%, hsl(${primary}) 55%, hsl(${secondary}) 150%)`,
        color: getReadableTextOn(primary),
      }}
    >
      <button
        type="button"
        className="cw-hit"
        onClick={() => openClubSeason(row.team, Number(year))}
        onPointerEnter={prefetchClubSeason}
        aria-label={`${t.fullName}, ${divLabel(row)}. ${year} record ${row.record}${power ? `, power rank ${power}` : ''}${seed ? `, playoff seed ${seed}` : ''}. Open club page`}
      />
      <span aria-hidden="true" className="cw-bglogo">
        <TeamLogo team={t} size={leader ? 340 : 170} decorative />
      </span>
      {big && power && <span aria-hidden="true" className="cw-rank cw-rank--big">#{power}</span>}
      <span className="cw-text">
        {leader ? (
          <span className="cw-city">
            <TeamLogo team={t} size={20} decorative backed />
            {t.city}
          </span>
        ) : (
          <TeamLogo team={t} size={26} decorative className="cw-mini" />
        )}
        <span className="cw-id">
          <span className="cw-name">{t.name}</span>
          <span className="cw-facts">
            {plate ? (power ? `Power #${power}` : '') : `${signed(row.diff)} pts${power ? ` · power #${power}` : ''}`}
          </span>
        </span>
        <span className="cw-row">
          <span className="cw-rec"><CountText text={row.record} /></span>
          {leader && <span aria-hidden="true" className="cw-rank cw-rank--inline">DIV LEADER</span>}
          {seed ? <span className="sw-tag" title="Playoff seed">#{seed}</span> : null}
          {tag ? <span className={cn('sw-tag', tag === 'out' && 'sw-tag--out')} title="Clinched or eliminated by the games left">{tag === 'div' ? 'Div' : tag === 'in' ? 'In' : 'Out'}</span> : null}
          {champion ? <PixelIcon name="trophy" size={14} color="#ffd84a" label="Champion" /> : done && made ? <PixelIcon name="star" size={12} color="#ffd84a" label="Made the playoffs" /> : null}
        </span>
      </span>
      {plate && (
        <span className="sw-plate" aria-hidden="true">
          <Nums row={row} count />
        </span>
      )}
      {hasSprites && sprites.length > 0 && (
        <span className={cn('cw-sprites', leader && 'cw-sprites--lead')} aria-hidden="true">
          {sprites.map((p, i) => (
            <span key={p.name + p.position} className="cw-fig mo-rise" style={stag(at + i + 2, 70)}>
              <StarSprite name={p.name} pos={p.position} team={t.name} size="s" kind={leader ? 'figure' : 'bust'} celebrate={leader ? i === (sprites.length === 3 ? 1 : 0) : false} />
            </span>
          ))}
        </span>
      )}
    </div>
  );
};

/** The division's chasers on phone (owner picked the mini banners: "some of the rows look bland"): each a 56 px club
 *  banner with its best player's bust, a logo watermark and the numbers on a glass plate (W-L, PCT, point diff, streak) */
const ChaseRows = ({ clubs, year, seeds, tags, hasSprites }: { clubs: Club[]; year: string; seeds: Map<string, number>; tags: Map<string, Clinch>; hasSprites: boolean }) => (
  <div className="sw-minis" role="table" aria-label="Standings">
    <div className="sw-minis__h" role="row">
      <span role="columnheader">Team</span>
      <span role="columnheader">W-L</span>
      <span role="columnheader">PCT</span>
      <span role="columnheader">Diff</span>
      <span role="columnheader">Strk</span>
    </div>
    {clubs.map(({ row, top }, i) => {
      const t = findNFLTeam(row.team);
      if (!t) return null;
      const seed = seeds.get(row.abbr);
      const tag = tags.get(row.abbr);
      const star = top[0];
      const power = Number.isFinite(row.power) ? row.power : null;
      const secondary = t.secondaryColor !== t.primaryColor ? t.secondaryColor : '226 33% 18%';
      // the club wall tiles' look (owner: "the bars seem plain can we combine the old design with the new layout and the
      // information"): the primary fading into the secondary, a big logo watermark, the logo chip and the points and power line
      return (
        <button
          key={row.abbr}
          type="button"
          role="row"
          className="sw-mini mo-rise"
          style={{ ...stag(i + 1, 40), background: `linear-gradient(155deg, hsl(${t.primaryColor}) 0%, hsl(${t.primaryColor}) 55%, hsl(${secondary}) 150%)`, color: getReadableTextOn(t.primaryColor), ['--s' as string]: `hsl(${secondary})` }}
          onClick={() => openClubSeason(row.team, Number(year))}
          onPointerEnter={prefetchClubSeason}
          aria-label={`${t.fullName}, ${row.record}. Open club page`}
        >
          <span className="sw-mini__wm" aria-hidden="true">
            <TeamLogo team={t} size={170} decorative />
          </span>
          <span className="sw-mini__fig" aria-hidden="true">
            {hasSprites && star ? <StarSprite name={star.name} pos={star.position} team={t.name} size="s" kind="bust" /> : <TeamLogo team={t} size={28} decorative />}
          </span>
          <TeamLogo team={t} size={26} decorative className="sw-mini__logo" />
          <span className="sw-mini__id" role="cell">
            <b>{t.name}</b>
            <small>
              #{i + 2} in division
              <span className="sw-mini__more"> · {num(row.diff, signed)} pts{power ? ` · power #${power}` : ''}</span>
              {seed ? <span className="sw-tag">#{seed}</span> : null}
              {tag ? <span className={cn('sw-tag', tag === 'out' && 'sw-tag--out')}>{tag === 'div' ? 'Div' : tag === 'in' ? 'In' : 'Out'}</span> : null}
            </small>
          </span>
          {hasSprites && top.length > 0 && (
            <span className="sw-mini__crew" aria-hidden="true">
              {top.slice(0, 3).map((p) => (
                <span key={p.name + p.position} className="sw-mini__bust">
                  <StarSprite name={p.name} pos={p.position} team={t.name} size="m" kind="bust" />
                </span>
              ))}
            </span>
          )}
          <span className="sw-mini__plate">
            <Nums row={row} />
          </span>
        </button>
      );
    })}
  </div>
);

/**
 * The Season page's standings: the club wall (moved here from Teams). One board per division, clubs in standings order,
 * the leader a card with its top three players over its logo; the other sorts are a plain wall. Follows the season
 * switcher: records, power rank and the leader are the shown season's, the players are those on the club in that year
 * (career stints), and the playoff seed and clinched / eliminated marks sit on the cards.
 */
const SeasonClubWall = ({ season, upcoming, live }: { season: SeasonView; upcoming?: { away: string; home: string }[]; live: boolean }) => {
  const arrive = useArrive<HTMLDivElement>();
  const [sort, setSort] = useState<Sort>('division');
  // phone opens on one conference, as in the 5.2 B mockup the owner picked (both stack to ~2,800 px); All is one tap away
  const [conf, setConf] = useState<Conf>(() => (window.matchMedia('(max-width: 639px)').matches ? 'AFC' : 'all'));
  // a division ("NFC North") or conference ("AFC") from a link (#season?div=…, an ESPN story's standings link): the board shows just it
  const [div, setDiv] = useState(hashDivision);
  useEffect(() => {
    const read = (e?: Event) => setDiv(e instanceof CustomEvent ? String(e.detail ?? '') : hashDivision());
    window.addEventListener(SEASON_DIV_EVENT, read);
    window.addEventListener('hashchange', read);
    return () => (window.removeEventListener(SEASON_DIV_EVENT, read), window.removeEventListener('hashchange', read));
  }, []);
  useEffect(() => {
    if (!div) return;
    const t = window.setTimeout(() => goSeasonSection('season-standings', !reducedMotion()), 350);
    return () => window.clearTimeout(t);
  }, [div, season.season]);
  const sprites = useGameSprites();
  const phone = usePhone();
  const { getAllPlayers, dataVersion } = useLeague();
  const extras = usePlayerExtras();
  const year = Number(season.season);

  const seeds = useMemo(() => playoffSeeds(season), [season]);
  const odds = usePlayoffOdds(live);
  // the odds file's marks (proved by a bound check on the standings) lead; the older rule is the fallback
  const tags = useMemo<Map<string, Clinch>>(() => {
    if (season.playoffs?.length) return new Map();
    if (odds && String(odds.season) === season.season && odds.status === 'live') {
      const m = new Map<string, Clinch>();
      Object.entries(odds.clubs).forEach(([abbr, c]) => c.tag && m.set(abbr, c.tag === 'e' ? 'out' : c.tag === 'x' ? 'in' : 'div'));
      return m;
    }
    return upcoming ? clinchTags(season, upcoming) : new Map();
  }, [season, upcoming, odds]);
  const made = useMemo(() => {
    const s = new Set<string>();
    for (const r of season.playoffs ?? []) for (const g of r.games) (s.add(g.away), s.add(g.home));
    return s;
  }, [season.playoffs]);
  const done = made.size > 0;

  // the players on each club that year: stints covering the season (the live season: today's roster), best Career Legacy first
  const byClub = useMemo(() => {
    const m = new Map<string, Player[]>();
    getAllPlayers().forEach((p) => {
      if (p.isRealLegend) return;
      let club: string | undefined;
      if (live) club = isInLeague(p) ? findNFLTeam(p.team)?.name : undefined;
      else club = extras.stints[normalizeName(p.name)]?.stints.map((s) => (s.from <= year && year <= s.to ? findNFLTeam(s.team)?.name : undefined)).find(Boolean);
      if (club) m.set(club, [...(m.get(club) ?? []), p]);
    });
    m.forEach((l) => l.sort((a, b) => (b.careerLegacy ?? 0) - (a.careerLegacy ?? 0)));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getAllPlayers, dataVersion, extras.stints, year, live]);

  const clubs = useMemo<Club[]>(() => {
    const rows = season.table.filter((r) => (!!div || conf === 'all' || r.conference === conf) && (!div || (div.includes(' ') ? divLabel(r) === div : r.conference === div)));
    const sorted = [...rows];
    if (sort === 'power') sorted.sort((a, b) => (a.power || 99) - (b.power || 99));
    else if (sort === 'record') sorted.sort(byRecord);
    else if (sort === 'name') sorted.sort((a, b) => a.team.localeCompare(b.team));
    return sorted.map((row) => ({ row, top: (byClub.get(findNFLTeam(row.team)?.name ?? row.team) ?? []).slice(0, 3) }));
  }, [season.table, conf, div, sort, byClub]);

  const boards = useMemo(() => {
    if (sort !== 'division') return null;
    const m = new Map<string, Row[]>();
    clubs.forEach(({ row }) => m.set(divLabel(row), [...(m.get(divLabel(row)) ?? []), row]));
    const lookup = new Map(clubs.map((c) => [c.row.abbr, c]));
    return [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, rows]) => ({ label, clubs: rows.sort((a, b) => (a.divisionRank ?? 9) - (b.divisionRank ?? 9) || byRecord(a, b)).map((r) => lookup.get(r.abbr)!) }));
  }, [clubs, sort]);

  if (!season.table.some((r) => r.division)) return null;
  const shared = (c: Club) => ({
    club: c,
    seed: seeds.get(c.row.abbr),
    tag: tags.get(c.row.abbr),
    champion: season.superBowl?.winner === c.row.team,
    made: made.has(c.row.abbr),
    done,
    hasSprites: !!sprites,
    year: season.season,
  });
  const old = year < 2002;

  return (
    <div ref={arrive} className="sx-block cw" id="season-standings" style={{ scrollMarginTop: 80 }}>
      <SectionTitle
        kicker={`${season.season} standings`}
        glyph={ListOrdered}
        right={
          <div className="sw-controls">
            {div && (
              <button
                type="button"
                className="ax-chip is-on"
                aria-label={`Showing ${div}. Show every division`}
                onClick={() => {
                  setDiv('');
                  if (hashDivision()) window.history.replaceState(window.history.state, '', '#season');
                }}
              >
                {div} ✕
              </button>
            )}
            <ArcadeToggle<Sort> label="Sort" size="sm" compact="always" value={sort} onChange={setSort} options={SORTS} />
            <ArcadeToggle<Conf> label="Conference" size="sm" value={conf} onChange={setConf} options={CONFS} />
          </div>
        }
      >
        Club wall
      </SectionTitle>
      {boards ? (
        <div className="cw-boards cw-boards--table">
          {boards.map((b) => (
            <Reveal key={b.label} className="cw-board">
              <h3 className="cw-board__h">{b.label}</h3>
              {/* the table on every screen (owner: "the new tables section for seasons shows on mobile but not on desktop") */}
              <div className="cw-board__tiles">
                <Tile leader plate at={0} {...shared(b.clubs[0])} />
                {b.clubs.length > 1 && <ChaseRows clubs={b.clubs.slice(1)} year={season.season} seeds={seeds} tags={tags} hasSprites={!!sprites} />}
              </div>
            </Reveal>
          ))}
        </div>
      ) : (
        <Reveal className="cw-wall">
          {clubs.map((c, i) => (
            <Tile key={c.row.abbr} big={sort === 'power'} at={i % 12} {...shared(c)} />
          ))}
        </Reveal>
      )}
      {old && <p className="sx-note">Today&rsquo;s divisions; seeds from 2002</p>}
      {tags.size > 0 && <p className="sx-note">Div, In, Out: clinched or eliminated by games left</p>}
      {seeds.size > 0 && <p className="sx-note">Seeds by record, then point differential<InfoTip>Division winners first, then wild cards, each by win percentage then point differential (a simplified tiebreak). Gold star: made the playoffs.</InfoTip></p>}
    </div>
  );
};

export default SeasonClubWall;
