import PixelLoader from '@/components/ui/PixelLoader';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { PixelChip, PixelIcon } from '@/components/arcade';
import TeamLogo from '@/components/brand/TeamLogo';
import GameSprite from '@/components/GameSprite';
import RetiredRafters from '@/components/teams/RetiredRafters';
import StadiumWeather from '@/components/teams/StadiumWeather';
import TitlesTimeline from '@/components/teams/TitlesTimeline';
import { useTeamSummaries } from '@/components/teams/useTeamSummaries';
import { franchiseLeaders, tenureText, type FranchiseStop } from '@/components/teams/teamStats';
import { useAllTimeRecords, recordLine } from '@/components/teams/nfl/allTime';
import { peekProps } from '@/components/peek/peekProps';
import type { Player } from '@/types/player';
import type { RingOfHonorEntry } from '@/utils/hallOfFame';
import { cn } from '@/lib/utils';
import { IS_NFL, seasonLabel } from '@/config/edition';
import { STATS, useFranchiseBoards, type Board } from '@/components/teams/nfl/useFranchiseBoards';
import { isHallOfFamer } from '@/config/stats';
import { displayName } from '@/utils/displayName';
import { useGameSprites } from '@/utils/gameSprites';
import { useJerseyNumbers, type RetiredNumber } from '@/utils/jerseys';
import { latestSeasonYear, matchPlayerByName, useLeagueContent } from '@/utils/leagueContent';
import { normalizeName, usePlayerExtras, type PlayerStints } from '@/utils/playerExtras';
import { findNFLTeam } from '@/utils/nflTeams';
import { useRafters } from '@/utils/rafters';
import { scrollToTeamRafters } from '@/utils/raftersLink';
import { reducedMotion } from '@/utils/motion';
import { usePhone } from '@/hooks/usePhone';
import ClubPoster, { type PosterStat } from './ClubPoster';
import ClubFranchiseBand from './ClubFranchiseBand';
import PixelCup from '@/components/frontoffice/PixelCup';
import { Reveal, stag } from '@/components/motion/Reveal';
import './franchiseTab.css';

const PLAYERS_SHOWN = 8;

const stopYears = (l: FranchiseStop, last: number) => {
  if (l.approx) return null;
  if (last && l.from > last) return `Joins for ${seasonLabel(l.from)}`;
  return l.from === l.to ? `${seasonLabel(l.from)}` : `${seasonLabel(l.from)}–${l.to}`;
};

/** Share of his career's seasons spent with this club (from his stints); unknown stints count as all here. */
const shareHere = (st: PlayerStints | undefined, club: string) => {
  if (!st?.stints.length) return 1;
  let here = 0;
  let all = 0;
  st.stints.forEach((s) => {
    const n = Math.max(1, s.to - s.from + 1);
    all += n;
    if ((findNFLTeam(s.team)?.name ?? s.team) === club) here += n;
  });
  return all ? here / all : 0;
};

/** The all-time team's spots on the field: offence at the bottom, defence at the top (x, y = feet, in % of the field) */
const SLOTS: { pos: string; x: number; y: number }[] = [
  { pos: 'RB', x: 31, y: 97 }, { pos: 'QB', x: 50, y: 97 },
  { pos: 'WR', x: 8, y: 76 }, { pos: 'OL', x: 31, y: 76 }, { pos: 'OL', x: 50, y: 76 }, { pos: 'TE', x: 69, y: 76 }, { pos: 'WR', x: 92, y: 76 },
  { pos: 'DL', x: 31, y: 54 }, { pos: 'DL', x: 50, y: 54 }, { pos: 'LB', x: 69, y: 54 },
  { pos: 'DB', x: 18, y: 32 }, { pos: 'K', x: 50, y: 32 }, { pos: 'DB', x: 82, y: 32 },
];

/** The name on a field tag: the surname, never a suffix ("Aaron Jones Sr." → Jones) */
const surname = (n: string) => displayName(n).split(' ').filter((w) => !/^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(w)).slice(-1)[0] ?? displayName(n);

const CHAPTERS = [
  { id: 'ft-records', label: 'Records' },
  { id: 'ft-rafters', label: 'Rafters' },
  { id: 'ft-team', label: 'All-time team' },
  { id: 'ft-trophies', label: 'Trophies' },
  { id: 'ft-players', label: 'Players' },
] as const;

interface LeaderCard {
  key: string;
  label: string;
  unit: string;
  top: { player: Player; value: number }[];
}

const noBoards = (): { board: Board | null } => ({ board: null });
const useBoards = IS_NFL ? useFranchiseBoards : noBoards;

const Chapter = ({ id, n, title, children }: { id: string; n: number; title: string; children: React.ReactNode }) => (
  <section id={id} className="ftc" aria-labelledby={`${id}-h`}>
    <p className="ftc__n" aria-hidden="true">{String(n).padStart(2, '0')}</p>
    <h3 id={`${id}-h`} className="ftc__h">{title}</h3>
    {children}
  </section>
);

/**
 * The club page's Franchise tab, laid out as a tour (owner picked option B, "go with B make sure to have the adequate
 * team theming"): a poster of the franchise's faces, then chapters with a sticky rail to jump between them: Records
 * (what players did with this club), Rafters, the All-time team on a field, Trophies and Players. Every surface takes
 * the club's own tones from the sheet's --cs-* variables.
 */
const FranchiseTab = ({ club, onPlayer, section }: { club: string; onPlayer: (p: Player) => void; section?: 'rafters' }) => {
  const { teams, records, coached: coachedMap, league, ovrFor } = useTeamSummaries();
  const summary = useMemo(() => teams.find((t) => t.team?.name === club || t.label === club) ?? null, [teams, club]);
  const record = summary ? records.get(summary.key) : undefined;
  const coached = summary ? coachedMap.get(summary.team?.id ?? summary.label) : undefined;
  const { content } = useLeagueContent();
  const lastSeason = latestSeasonYear(content);
  const t = summary?.team ?? null;
  const name = t?.name ?? summary?.label ?? club;
  const sprites = useGameSprites();
  const phone = usePhone();
  const extras = usePlayerExtras();
  const allTime = useAllTimeRecords();
  const { board } = useBoards(league);
  const { numberFor, retiredFor } = useJerseyNumbers();
  const { ringFor, players: leagueByKey } = useRafters();
  const [showAll, setShowAll] = useState(false);
  const [active, setActive] = useState<string>(CHAPTERS[0].id);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => setShowAll(false), [club]);
  useEffect(() => {
    if (section === 'rafters' && summary) scrollToTeamRafters();
  }, [section, summary]);

  // the rail sticks under the sheet's tab bar, whatever its height
  useEffect(() => {
    const bar = root.current?.closest('.cs')?.querySelector<HTMLElement>('.cs-bar-top');
    if (!bar || !root.current) return;
    const set = () => root.current?.style.setProperty('--ft-top', `${bar.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [summary]);
  // the rail lights the chapter in view
  useEffect(() => {
    const scroller = root.current?.closest<HTMLElement>('.cs-sheet') ?? null;
    if (!root.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { root: scroller, rootMargin: '-30% 0px -60% 0px' },
    );
    root.current.querySelectorAll('.ftc').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [summary]);
  const jump = (id: string) => {
    setActive(id);
    root.current?.querySelector<HTMLElement>(`#${id}`)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  };

  const scoreOf = useCallback(
    (p: Player) => (p.careerLegacy || 0) * shareHere(extras.stints[normalizeName(p.name)], name),
    [extras.stints, name],
  );
  const players = useMemo(() => {
    if (!summary) return [];
    const stops = new Map(summary.legends.map((l) => [l.player, l]));
    return summary.franchisePlayers
      .map((player) => {
        const stop = stops.get(player);
        return { player, years: stop ? stopYears(stop, lastSeason) : null, rings: stop?.rings ?? [], score: scoreOf(player) };
      })
      .sort((a, b) => b.score - a.score);
  }, [summary, lastSeason, scoreOf]);

  const cards = useMemo<LeaderCard[]>(() => {
    if (IS_NFL) {
      const mine = board?.get(name);
      return STATS.map((s) => ({ key: s.key, label: s.label, unit: s.unit, top: mine?.get(s.key) ?? [] })).filter((c) => c.top.length > 0);
    }
    return summary ? franchiseLeaders(summary.franchisePlayers).map((r) => ({ key: r.stat.key, label: r.stat.label, unit: '', top: r.top })) : [];
  }, [board, name, summary]);

  // the all-time team: at each spot, the best player by Career Legacy weighted by the share of his career spent here
  const lineup = useMemo(() => {
    const used = new Set<Player>();
    return SLOTS.map((slot) => {
      const p = players.find((x) => x.player.position === slot.pos && !used.has(x.player))?.player;
      if (p) used.add(p);
      return p ? { ...slot, player: p } : null;
    }).filter(Boolean) as ((typeof SLOTS)[number] & { player: Player })[];
  }, [players]);

  const yearsFor = useCallback(
    (r: RetiredNumber) => {
      const note = content?.playerNotes && matchPlayerByName(r.name, content.playerNotes);
      return note?.era?.match(/~?Y\d+(?:\s*[–-]\s*Y?\d+)?/)?.[0];
    },
    [content],
  );
  const openRetired = (r: RetiredNumber) => {
    const p = summary?.franchisePlayers.find((x) => `${x.position}:${displayName(x.name)}` === r.playerKey) ?? (r.playerKey ? leagueByKey.get(r.playerKey) : undefined);
    if (p) onPlayer(p);
  };
  const openRing = (e: RingOfHonorEntry) => {
    const p = leagueByKey.get(`${e.pos}:${displayName(e.name)}`);
    if (p) onPlayer(p);
  };

  if (!summary) return <PixelLoader what={`the ${club} franchise`} minHeight={420} />;

  const retired = retiredFor(t?.id ?? summary.label);
  const lead = (k: string) => cards.find((c) => c.key === k)?.top[0]?.player ?? null;
  const star = lead('pass') ?? players[0]?.player ?? null;
  const flanks = [lead('rush'), lead('rec'), ...players.slice(1, 4).map((x) => x.player)].filter((p, i, a): p is Player => !!p && p !== star && a.indexOf(p) === i).slice(0, 2);
  const at = allTime?.byClub.get(name);
  const stats: PosterStat[] = [
    ...(at && allTime ? [{ value: recordLine(at), label: `${allTime.from}–${allTime.to}` }, { value: String(at.playoffs), label: 'Playoff trips' }] : []),
    ...(record ? [{ value: String(record.titles), label: record.titles === 1 ? 'Title' : 'Titles' }, { value: String(record.hof.length), label: 'Hall of Famers' }] : []),
  ];
  const chips = [t ? `${t.conference} ${t.division}` : '', record ? `Power #${record.powerRank}` : ''].filter(Boolean);
  const sbChips = record ? [...record.titleYears.map((y) => ({ y, won: true })), ...record.lossYears.map((y) => ({ y, won: false }))].sort((a, b) => a.y - b.y) : [];
  const shown = showAll ? players : players.slice(0, PLAYERS_SHOWN);
  const chapters = CHAPTERS.filter((c) => (c.id === 'ft-records' ? cards.length > 0 : c.id === 'ft-team' ? lineup.length > 0 : c.id === 'ft-players' ? players.length > 0 : true));
  const num = (id: string) => chapters.findIndex((c) => c.id === id) + 1;

  return (
    <div ref={root} className="ft" data-club-tab="franchise">
      <ClubPoster club={name} kicker={t ? `${t.city}` : 'Franchise'} star={star} flanks={flanks} stats={stats} chips={chips} band={<ClubFranchiseBand club={name} />} onPlayer={onPlayer} />

      <nav className="ft-rail" aria-label="Chapters">
        {chapters.map((c) => (
          <button key={c.id} type="button" className={cn(active === c.id && 'is-on')} aria-current={active === c.id ? 'true' : undefined} onClick={() => jump(c.id)}>
            {c.label}
          </button>
        ))}
      </nav>

      <div className="ft-body">
        {cards.length > 0 && (
          <Chapter id="ft-records" n={num('ft-records')} title="Records">
            <Reveal as="ul" className="ft-lc">
              {cards.map((c, i) => {
                const [first, ...rest] = c.top;
                return (
                  <li key={c.key} className="ft-lc__card mo-rise" style={stag(i, 50)}>
                    <button type="button" className="ft-lc__top" onClick={() => onPlayer(first.player)} {...peekProps(first.player)} aria-label={`${c.label} leader with the ${name}: ${displayName(first.player.name)}, ${first.value.toLocaleString()}. Open player`}>
                      <span className="ft-lc__k">{c.label}</span>
                      <span className="ft-lc__wm" aria-hidden="true"><TeamLogo team={name} size={120} decorative /></span>
                      <span className="ft-lc__sp" aria-hidden="true">{sprites ? <GameSprite player={{ ...first.player, team: name, bannerTeam: name }} team={name} kind="figure" size="m" /> : <TeamLogo team={name} size={72} decorative />}</span>
                      <span className="ft-lc__v num">{first.value.toLocaleString()}{c.unit && <small> {c.unit}</small>}</span>
                      <b className="ft-lc__who">{displayName(first.player.name)}</b>
                    </button>
                    {rest.length > 0 && (
                      <ol className="ft-lc__rest">
                        {rest.map((r, k) => (
                          <li key={`${r.player.position}:${r.player.name}`}>
                            <button type="button" onClick={() => onPlayer(r.player)} {...peekProps(r.player)}>
                              <span className="num">{k + 2}</span> {displayName(r.player.name)}
                            </button>
                            <em className="num">{r.value.toLocaleString()}</em>
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                );
              })}
            </Reveal>
          </Chapter>
        )}

        <Chapter id="ft-rafters" n={num('ft-rafters')} title="Rafters">
          <RetiredRafters team={t} retired={retired} yearsFor={yearsFor} onSelect={openRetired} ring={ringFor(t)} onRing={openRing} />
        </Chapter>

        {lineup.length > 0 && (
          <Chapter id="ft-team" n={num('ft-team')} title="All-time team">
            <div className="ft-field" role="list" aria-label={`${name} all-time team`}>
              <span className="ft-field__ez" aria-hidden="true"><TeamLogo team={name} size={phone ? 26 : 34} decorative /><b>{name}</b></span>
              <span className="ft-field__los" aria-hidden="true" />
              {lineup.map((s) => (
                <div key={`${s.pos}-${s.x}-${s.y}`} role="listitem" className="ft-fp" style={{ left: `${s.x}%`, top: `${s.y}%` } as CSSProperties}>
                  <button type="button" onClick={() => onPlayer(s.player)} {...peekProps(s.player)} aria-label={`${s.pos}: ${displayName(s.player.name)}. Open player`}>
                    {sprites && <span className="ft-fp__sp" aria-hidden="true"><GameSprite player={{ ...s.player, team: name, bannerTeam: name }} team={name} kind="figure" size={phone ? 's' : 'm'} /></span>}
                    <span className="ft-fp__tag"><i>{s.pos}</i>{surname(s.player.name)}</span>
                  </button>
                </div>
              ))}
            </div>
          </Chapter>
        )}

        <Chapter id="ft-trophies" n={num('ft-trophies')} title="Trophies">
          {record && record.titleYears.length > 0 && (
            <Reveal as="ul" className="ft-case" aria-label="Super Bowl titles">
              {record.titleYears.map((y, i) => (
                <li key={y} className="mo-pop" style={stag(i, 70)}>
                  <PixelCup band={t?.primaryColor ?? '43 100% 50%'} spark={i} className="ft-case__cup" />
                  <b className="num">{seasonLabel(y)}</b>
                </li>
              ))}
            </Reveal>
          )}
          {sbChips.length > 0 ? (
            <>
              <ul className="ft-sbs" aria-label="Super Bowl appearances">
                {sbChips.map(({ y, won }) => (
                  <li key={`${y}-${won}`} className={won ? 'is-won' : ''}>
                    <PixelIcon name="trophy" size={11} color={won ? 'hsl(var(--gold))' : 'rgba(255,255,255,.7)'} />
                    {seasonLabel(y)}
                    <span className={won ? 'sr-only' : ''}>{won ? ' won' : ' L'}</span>
                  </li>
                ))}
              </ul>
              <TitlesTimeline teamName={summary.label} primary={t?.primaryColor ?? '226 33% 30%'} titleYears={record?.titleYears ?? []} lossYears={record?.lossYears ?? []} coachedYears={coached?.years ?? []} years={lastSeason || undefined} />
            </>
          ) : (
            <p className="ft-empty"><span aria-hidden="true" className="ft-empty__cup" />No Super Bowl titles yet</p>
          )}
          {coached && (
            <p className="ft-coached">
              <b>Coached here</b>
              <span>{tenureText(coached.stints)} · {coached.w}–{coached.l}{coached.t ? `–${coached.t}` : ''} · {coached.titles} {coached.titles === 1 ? 'title' : 'titles'}</span>
            </p>
          )}
        </Chapter>

        {players.length > 0 && (
          <Chapter id="ft-players" n={num('ft-players')} title="Players">
            <ul className="ft-strips">
              {shown.map(({ player, years }) => {
                const ovr = ovrFor(player);
                const no = numberFor(player);
                return (
                  <li key={`${player.position}:${player.name}`}>
                    <button type="button" className="ft-strip" onClick={() => onPlayer(player)} {...peekProps(player)} aria-label={`${displayName(player.name)}, ${player.position}${years ? `, here ${years}` : ''}. Open player`}>
                      <span className="ft-strip__sp" aria-hidden="true">{sprites ? <GameSprite player={{ ...player, team: name, bannerTeam: name }} team={name} kind="bust" size="m" /> : <TeamLogo team={name} size={34} decorative />}</span>
                      <span className="ft-strip__t">
                        <b>{displayName(player.name)}</b>
                        <small>{player.position}{no != null ? ` #${no}` : ''}{years ? ` · ${years}` : ''}{isHallOfFamer(player) ? ' · HOF' : ''}</small>
                      </span>
                      {ovr != null && <em className="num">{Math.round(Number(ovr))}</em>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {players.length > PLAYERS_SHOWN && (
              <PixelChip className="mt-3 w-full justify-center" pressed={showAll} onClick={() => setShowAll((v) => !v)}>
                {showAll ? `Show top ${PLAYERS_SHOWN}` : `Show all ${players.length}`}
              </PixelChip>
            )}
          </Chapter>
        )}

        <StadiumWeather teamName={name} accent="hsl(var(--gold))" />
      </div>
    </div>
  );
};

export default FranchiseTab;
