import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import TeamLogo from '@/components/brand/TeamLogo';
import { useLeague } from '@/context/LeagueContext';
import { IS_NFL } from '@/config/edition';
import { getLegacyTier, isDefensivePosition, isHallOfFamer } from '@/config/stats';
import { playerSkillGrades } from '@/config/skillGrades';
import { formatDecimal } from '@/utils/metricColors';
import { AWARD_META, positionName } from '@/utils/playerMeta';
import { findNFLTeam } from '@/utils/nflTeams';
import { useJerseyNumbers } from '@/utils/jerseys';
import { useLeagueContent } from '@/utils/leagueContent';
import { normalizeName, usePlayerExtras } from '@/utils/playerExtras';
import { buildCareerArc, stintYears } from '@/components/player/arcData';
import { careerTotals } from '@/components/player/statLines';
import { prizmInfo, prizmSerial, variantLabel, type Finish, type PrizmCopy, type Tier, type Variant } from '@/utils/collection';
import { kitUniform, uniformLabel } from './art/sprite/uniforms';
import type { CardInfo } from './useCardPool';
import { displayName } from '@/utils/displayName';

/** "Art: 70s Topps". */
const artNote = (variant: Variant) => `Art: ${variantLabel(variant)}`;

const fmt = (v: number | null, decimals = 0) => (v == null || !Number.isFinite(v) ? '–' : formatDecimal(v, decimals));

interface CardBackProps {
  info: CardInfo;
  tier: Tier;
  total: number;
  /** Art variant on the front (names the art on the back) */
  variant?: Variant;
  /** Finish on the front (with the variant, decides the uniform roll) */
  finish?: Finish;
  /** The kit the front wears (a stored kit id); omitted = the old fixed roll */
  kit?: string;
  /** Prizm number: the colour parallel the front shows */
  prizm?: PrizmCopy;
  /** Shows the richest set of rows (skill grades, then career arc stops) that fits the card's height, dropping the least important until it does */
  fit?: boolean;
}
/** What `fit` keeps at each step, richest first: [skill grades, arc stops]. Dropped from the front: the arc goes first, then grades */
const FIT_STEPS: [number, number][] = [[6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0], [5, 0], [4, 0], [3, 0], [2, 0], [0, 0]];

/**
 * The back of a card in the large view: career totals, awards, skill-grade bars (league players), a mini career
 * arc (franchise stops with years and rings, from the same builder as the player page) and the set number.
 */
const CardBack = ({ info, tier, total, variant, finish, kit, prizm, fit }: CardBackProps) => {
  const root = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const { getAllPlayers } = useLeague();
  const extras = usePlayerExtras();
  const { content } = useLeagueContent();
  const { retiredInfo } = useJerseyNumbers();
  const p = info.player;
  const legend = !!p.isRealLegend;

  const grades = useMemo(() => {
    if (legend) return [];
    const league = getAllPlayers().filter((x) => !(x as { isRealLegend?: boolean }).isRealLegend);
    return playerSkillGrades(league, p).traits.filter((t) => t.grade);
  }, [getAllPlayers, p, legend]);

  const arc = useMemo(() => {
    const key = normalizeName(p.name);
    return buildCareerArc({
      player: p,
      content,
      card: extras.cards[key],
      retired: retiredInfo(p),
      hofTier: IS_NFL ? null : getLegacyTier(p.careerLegacy)?.label ?? null,
      stints: extras.stints[key],
    });
  }, [p, content, extras, retiredInfo]);

  const totals = careerTotals(p).slice(0, 9);
  const awards = AWARD_META[isDefensivePosition(p.position) ? 'defense' : 'offense']
    .map((a) => ({ ...a, n: (p[a.key] as number) ?? 0 }))
    .filter((a) => a.n > 0);
  const team = findNFLTeam(p.team);
  // Only alternates get a line ("Uniform: Bucs Creamsicle", "Uniform: 1985 Bears (era)"); the home uniform is the standard
  const uniform = variant && variant !== 'auto' ? kitUniform(p, kit, variant, finish) : null;

  useLayoutEffect(() => {
    const el = root.current;
    if (fit && el && step < FIT_STEPS.length - 1 && el.scrollHeight > el.clientHeight + 1) setStep(step + 1);
  });
  const [gradeMax, arcMax] = fit ? FIT_STEPS[step] : [6, 99];

  return (
    <div ref={root} className={cn('cb', `cb--${tier}`, fit && 'cb--fit')}>
      <div className="cb__head">
        <span className="cb__logo">{team ? <TeamLogo team={p.team} size={34} decorative /> : <span aria-hidden="true">★</span>}</span>
        <span className="min-w-0 flex-1">
          <span className="cb__name">{displayName(p.name)}</span>
          <span className="cb__sub">
            {positionName(p.position, p.name)} · {info.cardTeam}
          </span>
        </span>
        <span className="cb__set" title="Set number">
          #{info.setNo}
          <small>/{total}</small>
        </span>
      </div>
      {variant && <p className="cb__art">{artNote(variant)}</p>}
      {uniform && uniform.id !== 'home' && <p className="cb__art">Uniform: {uniformLabel(uniform)}</p>}
      {variant === 'number' && prizm && (
        <p className="cb__art">
          Parallel: Prizm {prizmInfo(prizm.c).label}, numbered {prizmSerial(prizm)}
        </p>
      )}

      <div className="cb__sec cb__sec--career">
        <h4 className="cb__h">Career</h4>
        <dl className="cb__stats">
          {totals.map((s) => (
            <div key={s.key} title={s.title}>
              <dd>{fmt(s.value, s.decimals)}</dd>
              <dt>{s.label}</dt>
            </div>
          ))}
        </dl>
      </div>

      <h4 className="cb__h">Awards</h4>
      {awards.length ? (
        <ul className="cb__awards">
          {awards.map(({ key, label, long, Icon, hsl, n }) => (
            <li key={key} title={`${n}× ${long}`} style={{ color: `hsl(${hsl})` }}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <b>{n}</b>
              <span>{label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cb__none">No major awards</p>
      )}

      {grades.length > 0 && gradeMax > 0 && (
        <>
          <h4 className="cb__h">Skill grades</h4>
          <ul className="cb__grades">
            {grades.slice(0, gradeMax).map((g) => (
              <li key={g.trait.id} title={`${g.trait.name}: ${g.display} (${Math.round(g.percentile)}th percentile at ${p.position})`}>
                <span className="cb__gname">{g.trait.name}</span>
                <span className="cb__bar" aria-hidden="true">
                  <i style={{ width: `${Math.max(4, g.percentile)}%`, background: g.grade!.color }} />
                </span>
                <b style={{ background: g.grade!.color }}>{g.grade!.grade}</b>
              </li>
            ))}
          </ul>
        </>
      )}

      {arc.stints.length > 0 && arcMax > 0 && (
        <>
          <h4 className="cb__h">Career arc</h4>
          <ol className="cb__arc">
            {arc.stints.slice(0, arcMax).map((s) => {
              const years = stintYears(s);
              return (
                <li key={s.key} title={s.source}>
                  <span className="cb__arc-logo">{s.team ? <TeamLogo team={s.team} size={22} decorative /> : '•'}</span>
                  <span className="cb__arc-team">{s.label}</span>
                  {years && <span className="cb__arc-years">{years}</span>}
                  {s.rings.length > 0 && <span className="cb__arc-rings">{s.rings.length}× ring</span>}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {arc.hallOfFame && !legend && isHallOfFamer(p) && <p className="cb__hof">Hall of Fame · {arc.hallOfFame.tier}</p>}
    </div>
  );
};

export default CardBack;
