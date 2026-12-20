import { useMemo, useState } from 'react';
import { InfoTip, NoteChip } from '@/components/ui/InfoTip';
import type { Player } from '@/types/player';
import { seasonLabel } from '@/config/edition';
import { otherSidePlayerOf, playerKey, seasonPlayerOf, type SeasonOvrFile } from '@/config/ovr';
import { careerPool, careerPoolLabel, seasonPoolLabel, foldAdvanced, gradeFor, ovrFromPercentile, percentileOf, playerSkillGrades, tierFor, type Overall } from '@/config/skillGrades';
import { careerRatingOf } from '@/config/ovr';
import { advancedPcts, useAdvanced } from '@/utils/nflAdvanced';
import { useSkillRatings } from '@/utils/useSkillRatings';
import { useTwoWayData, useTwoWaySide, type Side } from '@/utils/twoWay';
import Seg from './Seg';
import type { PeekBoard } from './LeaderboardPeek';
import DdSkills from './DdSkills';
import DdSzn, { hasSznPanel } from './DdSzn';
import DdAdvancedFactors from './DdAdvancedFactors';
import { IS_NFL } from '@/config/edition';
import { CAREER_LABEL } from '@/config/ovr';

interface Props {
  player: Player;
  /** CAR: his career OVR */
  car: number | undefined;
  /** League players (career) */
  players: Player[];
  seasonOvr: SeasonOvrFile | null;
  onOpenPlayer: (p: Player) => void;
  /** Career OVR by key (a retiree's slot under the skill card) */
  careerOvr?: Map<string, number>;
}

/**
 * Skill ratings with a This season / Career switch (owner, 2026-11-23). Default: This season for an active player who
 * played it, Career for a retiree. The season grades rank his season's per-game rates against everyone at his position
 * who played that season (same traits, same curve); a stat the season line lacks shows "no data".
 */
const DdSkillsSwitch = ({ player, car, players, seasonOvr, onOpenPlayer, careerOvr }: Props) => {
  const key = playerKey(player);
  const line = seasonOvr?.lines?.[key];
  const hasSeason = !!line && player.status === 'Active';
  const [mode, setMode] = useState<'season' | 'career' | null>(null);
  // Owner, 2026-11-27: the Deep Dive opens on the SZN grades for an active player who played this season; Career for the rest.
  const shown = mode ?? (hasSeason ? 'season' : 'career');
  // Two-way players (Travis Hunter, WR / CB): a second switch grades his other side against that position (owner: "grade him as cb too")
  const tw = useTwoWayData(player);
  // The one switch for every section below (owner: "the toggle at the top should cascade to all lower sections")
  const [side, setSide] = useTwoWaySide(player, tw);
  const two = side === 'two' && !!tw;
  const twoSeasonLine = tw?.seasons[String(seasonOvr?.season)]?.line;
  const twoMe = useMemo(
    () => (two && tw ? { season: twoSeasonLine ? otherSidePlayerOf(player, tw.p, twoSeasonLine, true) : null, career: otherSidePlayerOf(player, tw.p, tw.career, false) } : null),
    [two, tw, twoSeasonLine, player],
  );
  const pos = two && tw ? tw.p : player.position;

  const seasonPlayers = useMemo(() => {
    const lines = seasonOvr?.lines;
    if (!lines) return [] as Player[];
    return players.flatMap((p) => (lines[playerKey(p)] ? [seasonPlayerOf(p, lines[playerKey(p)])] : []));
  }, [players, seasonOvr]);

  const career = useMemo(() => playerSkillGrades(players, player), [players, player]);
  const seasonMe = useMemo(() => seasonPlayers.find((p) => playerKey(p) === key) ?? null, [seasonPlayers, key]);
  const season = useMemo(() => (seasonMe ? playerSkillGrades(seasonPlayers, seasonMe) : null), [seasonPlayers, seasonMe]);

  const useSeason = shown === 'season' && (two ? !!twoMe?.season : !!season && !!seasonMe);
  const shownMe = two ? (useSeason ? twoMe!.season! : twoMe!.career) : useSeason ? seasonMe! : player;
  const twoBase = useMemo(() => (two ? playerSkillGrades(useSeason ? seasonPlayers : players, shownMe) : null), [two, useSeason, seasonPlayers, players, shownMe]);
  const base = twoBase ?? (useSeason ? season! : career);
  // NFL: the advanced factors of the shown scope count as much as the classic traits (skillGrades.ts foldAdvanced)
  const adv = useAdvanced(pos);
  const scope = useSeason ? String(seasonOvr?.season) : 'c';
  // Career scope: the one career rating the Players table, search and cards show (useSkillRatings: classic overall folded
  // with the advanced factors, ranked among players with the same data coverage), so the two never disagree.
  // This season scope: its own computation (a different number by design), folded and re-ranked in that season's pool.
  const careerRatings = useSkillRatings();
  const foldedPool = useMemo(() => {
    if (!useSeason) return null;
    const pool = IS_NFL && adv && !two ? careerPool(seasonPlayers, player.position) : null;
    if (!pool) return null;
    return pool
      .map((p) => foldAdvanced(playerSkillGrades(seasonPlayers, p).overall, advancedPcts(adv, playerKey(p), String(seasonOvr?.season)))?.pct)
      .filter((x): x is number => typeof x === 'number')
      .sort((a, b) => a - b);
  }, [adv, useSeason, seasonPlayers, seasonOvr, player.position, two]);
  const grades = useMemo(() => {
    if (two) return base; // his other side is graded on its own traits, ungrouped from the advanced factors
    if (!useSeason) return IS_NFL ? { ...base, overall: careerRatings.get(key) ?? base.overall } : base;
    if (!(IS_NFL && adv)) return base;
    const folded = foldAdvanced(base.overall, advancedPcts(adv, key, scope));
    if (!folded || !foldedPool) return { ...base, overall: folded };
    const pct = percentileOf(foldedPool, folded.pct);
    const grade = gradeFor(pct) ?? folded.grade;
    return { ...base, overall: { ...folded, pct, rating: ovrFromPercentile(pct), grade, tier: tierFor(grade) } };
  }, [base, adv, key, scope, foldedPool, useSeason, careerRatings, two]);
  const label = seasonOvr ? seasonLabel(seasonOvr.season) : 'This season';
  const scoreTile = useSeason ? hasSznPanel(player, seasonOvr) : !player.isRealLegend && !!careerOvr?.has(key);

  // The tile's list, ranked by the same numbers the tile shows (owner: "Van Ginkel says A+ but it shows S": the tile
  // read the folded career rating while its list ranked the classic one)
  const overallList = (): PeekBoard | undefined => {
    if (two) return undefined; // the tile's own board (overallBoard) ranks his other side among that position
    type Row = { player: Player; o: Overall };
    let rows: Row[] = [];
    if (!useSeason && IS_NFL) {
      rows = players.filter((p) => p.position === pos).flatMap((p) => {
        const o = careerRatings.get(playerKey(p));
        return o ? [{ player: p, o }] : [];
      });
    } else if (useSeason && IS_NFL && adv && foldedPool) {
      const pool = careerPool(seasonPlayers, pos) ?? [];
      rows = pool.flatMap((p) => {
        const f = foldAdvanced(playerSkillGrades(seasonPlayers, p).overall, advancedPcts(adv, playerKey(p), scope));
        if (!f) return [];
        const pct = percentileOf(foldedPool, f.pct);
        const grade = gradeFor(pct) ?? f.grade;
        return [{ player: p, o: { ...f, pct, rating: ovrFromPercentile(pct), grade, tier: tierFor(grade) } }];
      });
    } else return undefined;
    rows.sort((a, b) => b.o.rating - a.o.rating || b.o.pct - a.o.pct || a.player.name.localeCompare(b.player.name));
    return {
      title: 'Skill rating',
      sub: [useSeason ? `${label} · ${pos}s with ${seasonPoolLabel(seasonPlayers, pos) ?? 'a game'}` : `Career · every ${pos}`, `${rows.length} rated`].join(' · '),
      rows: rows.map((r) => ({ player: r.player, display: String(r.o.rating), grade: r.o.grade })),
    };
  };

  return (
    <div className="space-y-3">
      {(hasSeason || tw) && (
        <div className="flex flex-wrap items-center gap-2">
          {hasSeason && (
            <Seg<'season' | 'career'>
              label="Skill ratings basis"
              items={[{ id: 'season', text: `This season (${label})` }, { id: 'career', text: 'Career' }]}
              value={useSeason ? 'season' : 'career'}
              onChange={setMode}
            />
          )}
          {tw && <Seg<Side> label="Position graded" items={[{ id: 'main', text: player.position }, { id: 'two', text: tw.l }]} value={side} onChange={setSide} />}
          {hasSeason && (
            <p className="text-[11px] text-muted-foreground">
              {useSeason
                ? `${label}${seasonOvr?.live ? ' so far' : ''} · vs ${pos}s with ${seasonPoolLabel(seasonPlayers, pos) ?? 'a game'}`
                : 'Whole career · vs every ' + pos}
            </p>
          )}
        </div>
      )}
      <DdSkills
        player={shownMe}
        // the score sits on its own tile beside this one (DdSzn); the skill tile keeps the skill rating alone, so a season
        // and a career number never share a tile. A player with no score tile keeps his score here.
        ovr={scoreTile ? undefined : useSeason ? seasonOvr?.ovr[key] : car}
        ovrLabel={useSeason ? 'SZN' : CAREER_LABEL}
        traits={grades.traits}
        overall={grades.overall}
        players={useSeason ? seasonPlayers : players}
        onOpenPlayer={(p) => onOpenPlayer(playerKey(p) === playerKey(shownMe) && two ? player : players.find((x) => playerKey(x) === playerKey(p)) ?? p)}
        below={<DdSzn player={player} players={players} seasonOvr={seasonOvr} careerOvr={careerOvr} onOpenPlayer={onOpenPlayer} scope={useSeason ? 'season' : 'career'} />}
        overallList={IS_NFL ? overallList : undefined}
      />
      {IS_NFL && useSeason && (grades as { smallSample?: boolean }).smallSample && seasonPoolLabel(seasonPlayers, pos) && (
        <p><NoteChip short="Small sample">Below the {seasonPoolLabel(seasonPlayers, pos)} bar: his rates are pulled toward the qualified average in proportion to the sample.</NoteChip></p>
      )}
      {IS_NFL && !useSeason && (
        <>
          {(grades as { smallSample?: boolean }).smallSample && careerPoolLabel(pos) && (
            <p><NoteChip short="Small career sample">Under {careerPoolLabel(pos)}: his rates are pulled toward the qualified average in proportion to the sample.</NoteChip></p>
          )}
          {!two && careerRatingOf(key)?.[5] === 1 && <p><NoteChip short="From career totals">No weekly data for his whole career: his rates are compared with players whose careers centre within five years of his, then ranked with everyone else.</NoteChip></p>}
        </>
      )}
      {IS_NFL && !two && <DdAdvancedFactors player={player} players={players} scope={useSeason ? String(seasonOvr?.season) : 'c'} onOpenPlayer={onOpenPlayer} />}
    </div>
  );
};

export default DdSkillsSwitch;
