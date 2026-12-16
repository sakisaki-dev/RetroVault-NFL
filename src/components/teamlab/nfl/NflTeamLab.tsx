import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Dices, Eraser, Plane, Settings2, Sparkles, Users, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import TeamLogo from '@/components/brand/TeamLogo';
import PixelLoader from '@/components/ui/PixelLoader';
import { cn } from '@/lib/utils';
import { reducedMotion } from '@/utils/motion';
import { findNFLTeam, NFL_TEAMS } from '@/utils/nflTeams';
import { bannerTeamOf } from '@/utils/playerExtras';
import {
  RATING_SOURCES,
  activeSlots,
  autoDraftN,
  clubAbbr,
  emptyNLineup,
  filledN,
  isCompleteN,
  keysOf,
  loadClub,
  randomN,
  reformN,
  scoreN,
  setSlotN,
  spotOf,
  type DefForm,
  type NLineup,
  type OffForm,
  type RatingSource,
  type Skipped,
  DEF_FORMS,
  OFF_FORMS,
} from '@/utils/nflLab';
import { ClubSelect, MenuPop, Seg, TURFS, Stands, openPicker, useStage } from './NflShared';
import NflField, { type FieldItem } from './NflField';
import { NflDepthChart } from './NflDepthChart';
import NflHeader from './NflHeader';
import FormationPicker from './FormationPicker';
import { NflH2H, NflReport } from './NflReport';
import NflSaved from './NflSaved';
import type { Turf } from '../fieldArt';
import PlayerDetailCard from '@/components/PlayerDetailCard';
import type { Player } from '@/types/player';
import { useInjuriesSettled } from '@/utils/injuries';
import { useNflLab, usePrefs, useSavedLabs, type NflLabReady } from './useNflLab';
import '../teamlab.css';
import './nflLab.css';

/**
 * Team Lab, NFL edition (#lab): real 11-man lineups on the game's field in a club's kit (that club's real current
 * starters from the nflverse depth charts, or any players), the same "vs random lineups" grades, a call sheet and a
 * head-to-head with real matchup numbers. Fantasy and Trade live on their own page (components/fantasy/hub).
 * Engine: utils/nflLab.ts (team) and utils/nflFantasy.ts (fantasy); data: scripts/nfl/depth_charts.py, lab_data.py.
 */

// The lineup you edited is kept on this device (UX audit lab-2); an untouched real depth chart is always read fresh.
const LAB_LS = 'retroVault:nflLab:team';
interface LabKept { lineup: NLineup; club: string }
const readKept = (): LabKept | null => {
  try {
    const o = JSON.parse(localStorage.getItem(LAB_LS) ?? 'null') as LabKept | null;
    return o && o.lineup && o.lineup.s && typeof o.lineup.off === 'string' && typeof o.lineup.def === 'string' ? o : null;
  } catch {
    return null;
  }
};

const TeamMode = ({ nl, prefs, setPrefs }: { nl: NflLabReady; prefs: ReturnType<typeof usePrefs>[0]; setPrefs: ReturnType<typeof usePrefs>[1] }) => {
  const { ctx, data, injured } = nl;
  const saved = useSavedLabs();
  const kept = useMemo(readKept, []);
  const [lineup, setLineupRaw] = useState<NLineup>(() => {
    if (!kept) return emptyNLineup();
    // a player the league no longer has leaves his slot empty
    const s = Object.fromEntries(Object.entries(kept.lineup.s).map(([id, k]) => [id, k && ctx.profiles.has(k) ? k : ''])) as NLineup['s'];
    return { ...kept.lineup, s };
  });
  const [loaded, setLoaded] = useState<{ club: string; skipped: Skipped[]; filled: string[] } | null>(() => (kept?.club ? { club: kept.club, skipped: [], filled: [] } : null));
  // true once the lineup is no longer the club's real depth chart as loaded
  const [edited, setEdited] = useState(!!kept);
  const setLineup = (v: NLineup | ((l: NLineup) => NLineup)) => { setEdited(true); setLineupRaw(v); };
  const [anyPlayer, setAnyPlayer] = useState(false);
  const [card, setCard] = useState<Player | null>(null);
  const [src, setSrc] = useState<RatingSource>('szn');
  const [kit, setKit] = useState('');
  const auto = useRef(!!kept);
  const depth = data?.depth ?? null;
  const lab = data?.lab ?? null;

  const clubTeam = findNFLTeam(prefs.club);
  const clubName = clubTeam?.name ?? prefs.club;
  const load = useCallback(
    (club: string, off: OffForm, def: DefForm | null) => {
      if (!depth) return;
      const r = loadClub(ctx, depth, club, off, def, injured);
      if (!r) return;
      setLineupRaw(r.lineup);
      setEdited(false);
      setLoaded({ club, skipped: r.skipped, filled: r.filled });
      setKit('');
    },
    [ctx, depth, injured],
  );
  // The first visit opens on the chosen club's real starters
  useEffect(() => {
    if (auto.current || !depth || !data?.lab) return;
    auto.current = true;
    load(prefs.club, '11', null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the data lands
  }, [depth, data]);

  // keep an edited lineup (an empty field, or the untouched real chart, is not kept: the page then reopens on the real starters)
  useEffect(() => {
    try {
      if (edited && filledN(lineup) > 0) localStorage.setItem(LAB_LS, JSON.stringify({ lineup, club: loaded?.club ?? '' } satisfies LabKept));
      else localStorage.removeItem(LAB_LS);
    } catch {
      /* storage blocked: the lineup lasts for this visit */
    }
  }, [edited, lineup, loaded]);

  const autoKit = useMemo(() => {
    const count = new Map<string, number>();
    keysOf(lineup).forEach((k) => {
      const p = ctx.profiles.get(k);
      const t = p ? findNFLTeam(bannerTeamOf(p.player))?.name : undefined;
      if (t) count.set(t, (count.get(t) ?? 0) + 1);
    });
    const best = Math.max(0, ...count.values());
    if (!best) return clubName;
    const top = [...count.entries()].filter(([, n]) => n === best).map(([t]) => t);
    return top.includes(clubName) ? clubName : top.sort()[0];
  }, [ctx, lineup, clubName]);
  const kitClub = kit || autoKit;
  const stage = useStage(kitClub);
  const score = useMemo(() => (isCompleteN(lineup) ? scoreN(ctx, lineup, src, false) : null), [ctx, lineup, src]);
  const filled = filledN(lineup);
  const items: FieldItem[] = activeSlots(lineup).map((s) => {
    const k = lineup.s[s.id];
    const at = spotOf(lineup, s.id, stage.tall);
    return { id: s.id, x: at.x, y: at.y, label: s.label, profile: k ? ctx.profiles.get(k) : undefined, injury: k ? injured.get(k) : undefined };
  });
  const setForms = (off: OffForm, def: DefForm) => {
    if (loaded && depth && filled >= 20) load(loaded.club, off, def);
    else setLineup((l) => reformN(l, off, def));
  };
  const poolClub = anyPlayer ? '' : loaded?.club ?? '';
  const stepAside = (!edited && loaded?.skipped) || [];
  // a hurt player you put in is rated on his stats, as if he were playing (UX audit lab-1)
  const injuredIn = keysOf(lineup).flatMap((k) => { const code = injured.get(k); return code === 'IR' || code === 'Out' ? [{ key: k, code }] : []; });

  return (
    <div className="lab nfl-lab nfl-lab--team rv-load-in container min-w-0 py-3 sm:py-4" style={stage.vars}>
      <div className="lab-stadium" id="lab-field">
        <NflHeader
          kitClub={kitClub}
          kicker="Team Lab"
          title={
            <>
              {loaded && depth && !edited ? `${clubTeam?.name ?? ''} ` : 'Team '}
              <span className="text-gold">{loaded && !edited ? 'starters' : 'Lab'}</span>
            </>
          }
          sub={
            filled === 0
              ? 'Load a club’s starters, or build any 22'
              : isCompleteN(lineup)
                ? `${loaded && !edited ? `${clubTeam?.fullName}${clubTeam?.fullName.endsWith('s') ? "'" : "'s"} depth chart as of ${depth?.at ?? 'now'}` : 'Your lineup'}${stepAside.length ? `; ${stepAside.length} injured starter${stepAside.length === 1 ? '' : 's'} stepped aside` : ''}.`
                : `${filled} of 22 on the field. The full report appears when all 22 are in.`
          }
          leds={[
            { label: 'Team', grade: score?.team.grade, value: score ? Math.round(score.team.score) : undefined },
            { label: 'Offense', grade: score?.offense.grade, value: score ? Math.round(score.offense.score) : undefined },
            { label: 'Defense', grade: score?.defense.grade, value: score ? Math.round(score.defense.score) : undefined },
            { label: 'Formation', value: `${lineup.off}·${lineup.def}`, game: true, title: 'Offensive personnel and base defense' },
          ]}
        >
          <div className="nfl-bar">
            <ClubSelect
              compact
              value={prefs.club}
              onChange={(c) => {
                setPrefs({ club: c });
                load(c, lineup.off, null);
              }}
            />
            <div className="nfl-bar-end">
            <MenuPop aria="Lineup tools" label="Tools" icon={<Wand2 className="h-4 w-4" aria-hidden="true" />}>
              <div className="nfl-opt">
                <button type="button" className="nfl-act" onClick={() => { setLineup(autoDraftN(ctx, lineup.off, lineup.def, src)); setLoaded(null); }}>
                  <Sparkles aria-hidden="true" /><span><b>Dream team</b><i>The best rated player at every slot</i></span>
                </button>
                <button type="button" className="nfl-act" onClick={() => { setLineup(randomN(ctx, lineup.off, lineup.def, Math.floor(Math.random() * 1e9))); setLoaded(null); }}>
                  <Dices aria-hidden="true" /><span><b>Random</b><i>Twenty-two players off the street</i></span>
                </button>
                <button type="button" className="nfl-act" disabled={!depth} onClick={() => load(prefs.club, lineup.off, null)}>
                  <Plane aria-hidden="true" /><span><b>{clubName} starters</b><i>Back to the real depth chart</i></span>
                </button>
                <button type="button" className={cn('nfl-act', anyPlayer && 'is-on')} onClick={() => setAnyPlayer((v) => !v)} aria-pressed={anyPlayer}>
                  <Users aria-hidden="true" /><span><b>Any player</b><i>{anyPlayer ? 'On: pickers list everyone' : 'Off: pickers list the club’s roster'}</i></span>
                </button>
                <button type="button" className="nfl-act" disabled={filled === 0} onClick={() => { setLineup((l) => emptyNLineup(l.off, l.def)); setLoaded(null); }}>
                  <Eraser aria-hidden="true" /><span><b>Clear</b><i>Empty the field</i></span>
                </button>
              </div>
            </MenuPop>
            <MenuPop aria="Display" label="Display" icon={<Settings2 className="h-4 w-4" aria-hidden="true" />}>
              <div className="nfl-opt">
                <Seg label="Rating" value={src} options={RATING_SOURCES.map((r) => ({ id: r.id, label: r.label, title: r.note, disabled: !r.ready }))} onChange={(v) => setSrc(v as RatingSource)} />
                <Seg label="Field" value={stage.turf} options={TURFS.map((t) => ({ id: t.id, label: t.label.replace(' game', '') }))} onChange={(v) => stage.setTurf(v as Turf)} />
                <Seg label="Kit" value={kit ? 'club' : 'auto'} options={[{ id: 'auto', label: 'Auto' }, { id: 'club', label: 'A club' }]} onChange={(v) => setKit(v === 'auto' ? '' : kit || clubName)} />
                {kit && (
                  <div className="nfl-kit-grid" role="group" aria-label="Kits the lineup wears">
                    {[...NFL_TEAMS].sort((a, b) => a.name.localeCompare(b.name)).map((t) => (
                      <button key={t.id} type="button" className={cn('nfl-kit', kit === t.name && 'is-on')} aria-pressed={kit === t.name} title={t.fullName} onClick={() => setKit(t.name)}>
                        <TeamLogo team={t} size={22} decorative />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </MenuPop>
            </div>
          </div>
        </NflHeader>
        <Stands art={stage.art} />
        <div className="lab-pitch">
          <NflField
            items={items}
            kitClub={kitClub}
            turf={stage.turf}
            art={stage.art}
            tall={stage.tall}
            size="s"
            className="nfl-field--team"
            onOpen={(id) => { const k = lineup.s[id]; const pl = k ? ctx.profiles.get(k)?.player : undefined; if (pl) setCard(pl); }}
            corner={<FormationPicker off={lineup.off} def={lineup.def} onChange={setForms} />}
            onPick={openPicker}
            overlay={
              !depth || !lab ? (
                <div className="lab-cta"><PixelLoader size="sm" label="Depth chart" what="the depth charts" /></div>
              ) : filled === 0 ? (
                <div className="lab-cta">
                  <p className="lab-kicker">Empty field</p>
                  <p className="lab-cta-title">Scout a real lineup</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button type="button" onClick={() => load(prefs.club, lineup.off, null)} className="bg-gold font-display text-lg font-extrabold uppercase text-black hover:bg-gold/90">
                      <Plane className="mr-1.5 h-4 w-4" aria-hidden="true" /> Load {clubName}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setLineup(autoDraftN(ctx, lineup.off, lineup.def, src))} className="lab-btn text-lg">
                      <Sparkles className="mr-1.5 h-4 w-4" aria-hidden="true" /> Dream team
                    </Button>
                  </div>
                </div>
              ) : undefined
            }
          />
          <NflDepthChart onOpen={(k) => { const pl = ctx.profiles.get(k)?.player; if (pl) setCard(pl); }} ctx={ctx} lineup={lineup} onSlot={(id, k) => { setLineup((l) => setSlotN(l, id, k)); }} club={poolClub} injured={injured} />
        </div>
      </div>

      <LabJump ready={isCompleteN(lineup)} />

      {injuredIn.length > 0 && (
        <p className="nfl-note" role="status">
          <b>Not playing:</b> {injuredIn.map((s) => `${s.key.slice(s.key.indexOf(':') + 1)} (${s.code})`).join(', ')}. The grades count {injuredIn.length === 1 ? 'him' : 'them'} as healthy.
        </p>
      )}

      {stepAside.length > 0 && (
        <p className="nfl-note" role="status">
          <b>Stepped aside:</b>{' '}
          {stepAside.map((s) => `${s.key.slice(s.key.indexOf(':') + 1)} (${s.code})`).join(', ')}.
        </p>
      )}

      {filled > 0 && !isCompleteN(lineup) && (
        <div className="lab-togo" role="status">
          <span className="lab-togo-n">{22 - filled}</span>
          <span className="min-w-0 flex-1">
            <b>slot{22 - filled === 1 ? '' : 's'} to go</b>
            <span className="block truncate text-xs text-muted-foreground">Still need: {activeSlots(lineup).filter((s) => !lineup.s[s.id]).map((s) => s.label).join(', ')}</span>
          </span>
          <span className="lab-togo-bar" aria-hidden="true"><i style={{ transform: `scaleX(${filled / 22})` }} /></span>
        </div>
      )}

      {isCompleteN(lineup) && (
        <>
          <div id="lab-ratings" className="scroll-mt-28" />
          <NflReport ctx={ctx} lineup={lineup} depth={depth} lab={lab} injured={injured} src={src} clubName={clubName} />
          <div id="lab-h2h" className="scroll-mt-28" />
          <NflH2H ctx={ctx} lineup={lineup} depth={depth} lab={lab} injured={injured} src={src} clubName={clubName} saved={saved.list} kitClub={kitClub} />
        </>
      )}

      <PlayerDetailCard player={card} onClose={() => setCard(null)} />
      <NflSaved
        kind="team"
        list={saved.list}
        canSave={filled > 0}
        onSave={(name) => saved.add({ name, kind: 'team', lineup })}
        onLoad={(s) => { if (s.kind === 'team') { setLineup(s.lineup); setLoaded(null); } }}
        onRename={saved.rename}
        onDelete={saved.remove}
        summary={(s) => {
          if (s.kind !== 'team') return null;
          const sc = scoreN(ctx, s.lineup, src);
          return sc ? `Team ${sc.team.grade.grade} · ${Math.round(sc.team.score)}` : `${filledN(s.lineup)}/22`;
        }}
      />
    </div>
  );
};

/** Phone jump strip under the field: Field / Depth / Ratings / Head-to-head, riding just above the dock. */
const LabJump = ({ ready }: { ready: boolean }) => {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  const items = [
    ['Field', 'lab-field'],
    ['Depth', 'lab-depth'],
    ...(ready ? [['Ratings', 'lab-ratings'], ['Scouting', 'lab-h2h']] : []),
  ];
  return (
    <nav className="lab-jump" aria-label="Jump to">
      {items.map(([l, id]) => (
        <button key={id} type="button" onClick={() => go(id)}>{l}</button>
      ))}
    </nav>
  );
};

const NflLabBody = () => {
  const nl = useNflLab();
  const [prefs, setPrefs] = usePrefs();
  // wait for the depth charts too: a first render on the bare league and a second on the starters ran the 500-lineup benchmark twice
  // and the injury file: the real starters skip the hurt, so a late file used to change the lineup behind the same grades
  const injuries = useInjuriesSettled();
  if (!nl.ctx || !nl.data || !injuries) return <PixelLoader label="Team Lab" what="the league" minHeight="60dvh" className="container justify-start pt-[14dvh]" />;
  return <TeamMode nl={nl as NflLabReady} prefs={prefs} setPrefs={setPrefs} />;
};

/** Team Lab is real football only; Fantasy and Trade are the Fantasy page (#fantasy). */
const NflTeamLab = () => <NflLabBody />;

export default NflTeamLab;
