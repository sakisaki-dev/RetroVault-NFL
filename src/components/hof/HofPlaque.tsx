import { wipeProps } from '@/components/motion/Reveal';
import { IS_NFL, seasonLabel } from '@/config/edition';
import { useMemo, useRef } from 'react';
import { Clapperboard, IdCard } from 'lucide-react';
import type { Player } from '@/types/player';
import type { HofMember } from '@/utils/hallOfFame';
import { hofClassLabel } from '@/utils/hallOfFame';
import { normalizeName, type IndexedExtras } from '@/utils/playerExtras';
import type { JerseyIndex, RetiredNumber } from '@/utils/jerseys';
import { findNFLTeam, getNFLTeamById } from '@/utils/nflTeams';
import { usePhone } from '@/hooks/usePhone';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import RetiredRafters from '../teams/RetiredRafters';
import TeamLogo from '../brand/TeamLogo';
import TributeButton from '../tribute/TributeButton';
import { Laurel, RibbonBanner } from './hofParts';
import { POS_NAMES, careerLine, clubColors, fmt, ordinal, yearsOf } from './hofUtils';
import { displayName } from '@/utils/displayName';
import CountUp from '@/components/brand/CountUp';

/** "+15 for one league career record, +5 each for 2 season records" */
const recordsNote = (career: number, season: number): string => {
  const bits = [
    career === 1 ? '+15 for one league career record' : career ? `+15 each for ${career} league career records` : '',
    season === 1 ? '+5 for one league season record' : season ? `+5 each for ${season} league season records` : '',
  ].filter(Boolean);
  return bits.length ? bits.join(', ') : 'No league record when he retired';
};

const PLAQUE_INK = 'hsl(43 70% 84%)';
const PLAQUE_MUTED = 'hsl(40 38% 68%)';

/** The score as an embossed bronze seal with a scalloped edge. */
const ScoreSeal = ({ score }: { score: number }) => {
  const pts = Array.from({ length: 48 }, (_, i) => {
    const a = (i / 48) * Math.PI * 2;
    const r = i % 2 ? 26 : 29;
    return `${(30 + r * Math.cos(a)).toFixed(2)},${(30 + r * Math.sin(a)).toFixed(2)}`;
  }).join(' ');
  return (
    <span className="relative grid h-[60px] w-[60px] place-items-center" role="img" aria-label={`Hall of Fame Score ${score} of 100`}>
      <svg viewBox="0 0 60 60" width={60} height={60} className="absolute inset-0" aria-hidden="true">
        <defs>
          <radialGradient id="hof-seal" cx="0.35" cy="0.3" r="0.8">
            <stop offset="0" stopColor="#fff3cf" />
            <stop offset="0.45" stopColor="#e2a85a" />
            <stop offset="1" stopColor="#7a4319" />
          </radialGradient>
        </defs>
        <polygon points={pts} fill="url(#hof-seal)" stroke="#4e2a10" strokeWidth="1" />
        <circle cx="30" cy="30" r="20.5" fill="none" stroke="#5a3012" strokeOpacity="0.7" strokeWidth="1.2" />
        <circle cx="30" cy="30" r="19" fill="none" stroke="#fff1cf" strokeOpacity="0.45" strokeWidth="0.8" />
      </svg>
      <span
        aria-hidden="true"
        className="relative font-display text-[26px] font-extrabold italic leading-none tabular-nums"
        style={{ color: '#3a1d08', textShadow: '0 1px 0 hsl(40 100% 88% / 0.7), 0 -1px 0 hsl(28 60% 10% / 0.5)' }}
      >
        {score}
      </span>
    </span>
  );
};

const ScorePart = ({ label, value, max, note }: { label: string; value: number; max: number; note: string }) => (
  <div>
    <div className="flex items-baseline justify-between gap-2 text-sm">
      <span className="font-semibold" style={{ color: PLAQUE_INK }}>
        {label}
      </span>
      <span className="font-mono text-xs tabular-nums" style={{ color: PLAQUE_INK }}>
        <CountUp now value={value} /> / {max}
      </span>
    </div>
    <div className="mt-1 h-2 rounded-full" style={{ background: 'hsl(30 30% 8% / 0.7)' }} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span
        className="block h-full rounded-full mo-grow"
        style={{ width: `${Math.max(2, Math.min(100, (value / max) * 100))}%`, background: 'linear-gradient(90deg, hsl(36 90% 42%), hsl(45 100% 70%))' }}
      />
    </div>
    <p className="mt-0.5 text-xs" style={{ color: PLAQUE_MUTED }}>
      {note}
    </p>
  </div>
);

/**
 * The plaque for one Hall of Famer: a bottom sheet on phones, a side panel on desktop (Radix dialog: focus trap,
 * Esc, swipe down and the close button all close it).
 */
const HofPlaque = ({
  member,
  player,
  number,
  club,
  extras,
  jerseys,
  nickname,
  speech,
  onClose,
  onReplay,
  onOpenCard,
}: {
  member: HofMember | null;
  player?: Player;
  number: number | null;
  club: string;
  extras: IndexedExtras;
  jerseys: JerseyIndex;
  nickname?: string;
  speech?: string;
  onClose: () => void;
  onReplay: (m: HofMember) => void;
  onOpenCard: (p: Player) => void;
}) => {
  const phone = usePhone();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const stints = member ? extras.stints[normalizeName(member.name)] : undefined;

  // Every club that hangs his number (a Hall of Famer can be retired by more than one)
  const rafters = useMemo(() => {
    if (!member) return [];
    const out: { teamKey: string; label: string; list: RetiredNumber[] }[] = [];
    jerseys.retired.forEach((list, teamKey) => {
      const mine = list.filter((r) => r.playerKey === member.key);
      if (mine.length) out.push({ teamKey, label: mine[0].teamLabel, list: mine });
    });
    return out;
  }, [jerseys, member]);

  const paragraphs = (speech ?? '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const team = findNFLTeam(club);
  const isDefense = member ? ['LB', 'DB', 'DL'].includes(member.pos) : false;
  const honours = member
    ? [
        { label: 'Rings', value: member.rings },
        { label: 'MVP', value: member.mvp },
        ...(isDefense ? [{ label: 'DPOY', value: member.dpoy }] : [{ label: 'OPOY', value: member.opoy }]),
        ...(isDefense && member.opoy ? [{ label: 'OPOY', value: member.opoy }] : []),
        ...(!isDefense && member.dpoy ? [{ label: 'DPOY', value: member.dpoy }] : []),
        { label: 'SB MVP', value: member.sbmvp },
      ]
    : [];
  const totalSeasons = (stints?.stints ?? []).reduce((n, s) => n + (s.to - s.from + 1), 0);

  return (
    <Sheet open={!!member} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side={phone ? 'bottom' : 'right'}
        // Open on the plaque's name (read first, and the sheet stays at its top), not on the first button
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          titleRef.current?.focus({ preventScroll: true });
        }}
        className={
          phone
            ? 'max-h-[90dvh] overflow-y-auto overflow-x-hidden rounded-t-2xl border-line bg-popover px-3 pb-6 pt-8'
            : 'w-full overflow-y-auto overflow-x-hidden border-l border-line bg-popover p-5 sm:max-w-xl'
        }
      >
        {member && (
          // Clear of the close button and the grab handle (the dialog bar sits over the sheet's top padding)
          <div className="space-y-5 pt-12">
            {/* The plaque */}
            <article className="hof-plaque">
              <div className="hof-plaque__field px-4 pb-5 pt-4 sm:px-6">
                <span aria-hidden="true" className="hof-rivet left-2 top-2" />
                <span aria-hidden="true" className="hof-rivet right-2 top-2" />
                <span aria-hidden="true" className="hof-rivet bottom-2 left-2" />
                <span aria-hidden="true" className="hof-rivet bottom-2 right-2" />

                {/* Crest: the score as an embossed seal inside a laurel wreath */}
                <div className="relative mx-auto grid h-[104px] w-[104px] place-items-center">
                  <Laurel size={104} color="hsl(40 75% 58%)" className="absolute inset-0 drop-shadow-[0_1px_0_hsl(28_60%_3%)]" />
                  <ScoreSeal score={member.score} />
                </div>

                <div className="mt-1 text-center">
                  <p className="hof-plaque-engrave font-pixel text-[9px] uppercase tracking-[0.25em]">
                    Hall of Fame · {hofClassLabel(member.class)}
                  </p>
                  <SheetTitle
                    ref={titleRef}
                    tabIndex={-1}
                    className="hof-plaque-name mt-2 text-transparent font-display text-[34px] font-extrabold uppercase leading-none tracking-wide focus:outline-none sm:text-5xl"
                  >
                    {displayName(member.name)}
                  </SheetTitle>
                  {nickname && (
                    <p className="mt-1 font-display text-lg italic" style={{ color: 'hsl(43 100% 66%)', textShadow: '0 1px 0 hsl(28 60% 3%)' }}>
                      &ldquo;{nickname}&rdquo;
                    </p>
                  )}
                  <div className="hof-plaque-rule mx-auto mt-2 max-w-[260px]" aria-hidden="true" />
                  <SheetDescription className="hof-plaque-engrave mt-2 text-sm" style={{ color: PLAQUE_MUTED }}>
                    {POS_NAMES[member.pos] ?? member.pos}
                    {number != null ? ` · #${number}` : ''}
                    {team ? ` · ${team.fullName}` : ''}
                    {yearsOf(stints) ? ` · ${yearsOf(stints)}` : ''}
                  </SheetDescription>
                  {(member.firstBallot || member.veteran || member.yearsOnBallot > 1) && (
                    <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                      <RibbonBanner firstBallot={member.firstBallot} veteran={member.veteran} />
                      {member.yearsOnBallot > 1 && (
                        <span className="hof-plaque-engrave text-xs">
                          {member.yearsOnBallot} years on the ballot
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Clubs as a stint timeline */}
                {stints?.stints.length ? (
                  <section aria-label="Clubs" className="mt-4">
                    <div {...wipeProps()} className="flex h-7 w-full overflow-hidden rounded-md ring-1 ring-black/40" aria-hidden="true">
                      {stints.stints.map((s, i) => {
                        const c = clubColors(s.team);
                        const len = s.to - s.from + 1;
                        return (
                          <span
                            key={`${s.team}-${s.from}-${i}`}
                            className="flex min-w-0 items-center justify-center overflow-hidden font-pixel text-[8px] uppercase"
                            style={{ width: `${(len / Math.max(1, totalSeasons)) * 100}%`, background: `hsl(${c.primary})`, color: 'white', boxShadow: `inset 0 -3px 0 hsl(${c.secondary})` }}
                          >
                            {len >= 3 ? c.team?.abbreviation ?? s.team.slice(0, 3) : ''}
                          </span>
                        );
                      })}
                    </div>
                    <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                      {stints.stints.map((s, i) => (
                        <li key={`${s.team}-${s.from}-${i}`} className="flex items-center gap-1">
                          <TeamLogo team={s.team} size={14} decorative />
                          <span className="font-semibold" style={{ color: clubColors(s.team).ink }}>
                            {s.team}
                          </span>
                          <span style={{ color: PLAQUE_MUTED }}>
                            {s.from === s.to ? seasonLabel(s.from) : IS_NFL ? `${s.from}–${s.to}` : `Y${s.from}–Y${s.to}`}
                            {s.rings.length ? ` · ${s.rings.length} ring${s.rings.length === 1 ? '' : 's'}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {/* Career line */}
                {player && (
                  <dl className="mt-4 grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                    {careerLine(player).map((s) => (
                      <div key={s.label} className="flex flex-col-reverse rounded-md px-2 py-1.5 text-center" style={{ background: 'hsl(28 40% 6% / 0.55)', boxShadow: 'inset 0 2px 4px hsl(28 60% 2% / 0.7), 0 1px 0 hsl(40 70% 70% / 0.12)' }}>
                        <dt className="font-pixel text-[8px] uppercase" style={{ color: PLAQUE_MUTED }}>
                          {s.label}
                        </dt>
                        <dd className="font-display text-lg font-bold tabular-nums" style={{ color: PLAQUE_INK }}>
                          {fmt(s.value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                {/* Honours */}
                <dl className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 border-y py-2" style={{ borderColor: 'hsl(43 70% 55% / 0.3)' }}>
                  {honours.map((h) => (
                    <div key={h.label} className="flex items-baseline gap-1">
                      <dd className="font-display text-xl font-extrabold tabular-nums" style={{ color: h.value ? 'hsl(43 100% 66%)' : PLAQUE_MUTED }}>
                        {h.value}
                      </dd>
                      <dt className="font-pixel text-[8px] uppercase" style={{ color: PLAQUE_MUTED }}>
                        {h.label}
                      </dt>
                    </div>
                  ))}
                </dl>

                {member.records.length + member.seasonRecords.length > 0 && (
                  <div className="mt-3">
                    <p className="font-pixel text-[8px] uppercase tracking-widest" style={{ color: PLAQUE_MUTED }}>
                      League records held when he retired
                    </p>
                    <ul className="mt-1 flex flex-wrap gap-1.5">
                      {[...member.records.map((r) => `Career ${r.toLowerCase()}`), ...member.seasonRecords].map((r) => (
                        <li key={r} className="rounded-sm px-2 py-0.5 text-xs font-bold text-night" style={{ background: 'linear-gradient(180deg, hsl(45 100% 74%), hsl(40 90% 52%))' }}>
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Score breakdown */}
                <section aria-label="Hall of Fame Score" className="mt-4 space-y-2.5">
                  <ScorePart
                    label="Standing"
                    value={member.parts.standing}
                    max={60}
                    note={`${ordinal(member.rank)} ${member.pos} all-time by Career Legacy when he retired (${member.frozenSeason}, ${fmt(member.careerLegacy)})`}
                  />
                  <ScorePart label="Honours" value={member.parts.honours} max={24} note="MVPs, OPOY / DPOY, Super Bowl MVPs and rings" />
                  <ScorePart
                    label="Records"
                    value={member.parts.records}
                    max={Math.max(30, member.parts.records)}
                    note={recordsNote(member.records.length, member.seasonRecords.length)}
                  />
                  {member.parts.standing + member.parts.honours + member.parts.records > 100 && (
                    <p className="text-xs" style={{ color: PLAQUE_MUTED }}>
                      The score tops out at 100.
                    </p>
                  )}
                </section>
              </div>
            </article>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onReplay(member)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 px-3 font-bold text-night focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <Clapperboard className="h-4 w-4" aria-hidden="true" />
                Replay ceremony
              </button>
              <button
                type="button"
                disabled={!player}
                onClick={() => player && onOpenCard(player)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-line bg-card px-3 font-semibold text-chalk hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
              >
                <IdCard className="h-4 w-4" aria-hidden="true" />
                Player card
              </button>
              {/* His Player Tribute, when one has been written */}
              <TributeButton
                playerKey={member.key}
                label="Read his tribute"
                className="col-span-2 min-h-[44px] rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 text-gold hover:bg-amber-500/20"
              />
            </div>

            {paragraphs.length > 0 && (
              <section aria-labelledby="hof-speech-title" className="rounded-xl border border-amber-500/30 bg-card p-4">
                <h3 id="hof-speech-title" className="font-pixel text-[10px] uppercase tracking-widest text-gold">
                  Induction speech
                </h3>
                <div className="mt-2 space-y-3 text-[15px] leading-relaxed text-chalk/90">
                  {paragraphs.map((p, i) => (
                    <p key={i} className={i === 0 ? 'font-display text-lg font-semibold italic text-chalk' : undefined}>
                      {p}
                    </p>
                  ))}
                </div>
              </section>
            )}

            {rafters.map((r) => (
              <RetiredRafters
                key={r.teamKey}
                team={getNFLTeamById(r.teamKey)}
                retired={r.list}
                title={`Retired by the ${r.label}`}
                headingId={`hof-rafters-${r.teamKey}`}
                compact
              />
            ))}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};

export default HofPlaque;
