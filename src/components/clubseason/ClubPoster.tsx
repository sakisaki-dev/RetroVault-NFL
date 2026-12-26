import type { CSSProperties, ReactNode } from 'react';
import type { Player } from '@/types/player';
import GameSprite from '@/components/GameSprite';
import TeamLogo from '@/components/brand/TeamLogo';
import { peekProps } from '@/components/peek/peekProps';
import { displayName } from '@/utils/displayName';
import { useGameSprites } from '@/utils/gameSprites';
import ClubOffDefBand from './ClubOffDefBand';
import { Reveal, stag } from '@/components/motion/Reveal';
import { CountText } from '@/components/brand/CountUp';
import { useThisSeasonAll } from '@/utils/thisSeason';
import { useClubOffDef } from '@/utils/clubOffDef';
import './franchiseTab.css';

export interface PosterStat {
  value: string;
  label: string;
}

interface Props {
  club: string;
  kicker: string;
  /** The big outlined word behind the figures (default: the club's name) */
  word?: string;
  /** The season the figures stand in (a past season's kit and number) */
  season?: number;
  /** The franchise's face: the passing leader where there is one */
  star: Player | null;
  /** Two more beside him (the rushing and receiving leaders) */
  flanks: Player[];
  stats: PosterStat[];
  chips: string[];
  /** The season whose offense / defense ranks fill the poster's bottom (default: `season`) */
  opsYear?: number;
  /** In place of the season's offense / defense band (the Franchise tab's all-time band) */
  band?: ReactNode;
  /** The This season tab (owner's pick, concept A): offense, defense and the corner numbers as raised tiles under the art */
  tiles?: boolean;
  onPlayer: (p: Player) => void;
}

/**
 * The Franchise tab's poster (owner picked "Club tour", option B): the club's name huge and outlined behind its
 * franchise passer, two more leaders either side, the all-time numbers in the corner. Every colour is the club's own
 * (the sheet's --cs-* tones), so each club gets its own poster. Without the private sprites the club logo stands in.
 */
const ClubPoster = ({ club, kicker, word, season, star, flanks, stats, chips, opsYear, band, tiles = false, onPlayer }: Props) => {
  const live = useThisSeasonAll()?.season;
  const year = season ?? opsYear ?? live;
  const ops = (!!useClubOffDef(club, year) || !!band) && !tiles;
  const sprites = useGameSprites();
  const fig = (p: Player, cls: string, lead: boolean) => (
    <button
      key={`${p.position}:${p.name}`}
      type="button"
      className={cls}
      onClick={() => onPlayer(p)}
      {...peekProps(p)}
      aria-label={`Open ${displayName(p.name)}`}
    >
      <GameSprite player={{ ...p, team: club, bannerTeam: club }} team={club} season={season} kind="figure" size={lead ? 'l' : 'm'} action={lead ? 'celebrate' : undefined} />
    </button>
  );
  return (
    <>
    <section className={ops ? 'fp fp--ops' : 'fp'} style={{ ['--n' as string]: Math.max(5, (word ?? club).length) } as CSSProperties} aria-label={`${club}, ${kicker}`}>
      <span className="fp__word" aria-hidden="true">{word ?? club}</span>
      {sprites && star ? (
        <div className="fp__cast">
          {flanks[0] && fig(flanks[0], 'fp__fig fp__fig--l', false)}
          {fig(star, 'fp__fig fp__fig--star', true)}
          {flanks[1] && fig(flanks[1], 'fp__fig fp__fig--r', false)}
        </div>
      ) : (
        <span className="fp__logo" aria-hidden="true"><TeamLogo team={club} size={200} decorative /></span>
      )}
      <div className="fp__id">
        <p className="fp__k">{kicker}</p>
        <h2 className="fp__name">{club}</h2>
        {chips.length > 0 && (
          <p className="fp__chips">
            {chips.map((c) => <span key={c}>{c}</span>)}
          </p>
        )}
      </div>
      {!tiles && <dl className="fp__stats fp__stats--in">
        {stats.map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd className="num">{s.value}</dd>
          </div>
        ))}
      </dl>}
      {!tiles && (band ?? <ClubOffDefBand club={club} year={year} />)}
    </section>
    {tiles ? (
      <Reveal className="cs-ptiles">
        <ClubOffDefBand club={club} year={year} tiles />
        <dl className="cs-four">
          {stats.map((s, i) => (
            <div key={s.label} className="mo-rise" style={stag(i + 2, 50)}>
              <dt>{s.label}</dt>
              <dd className="num"><CountText text={s.value} /></dd>
            </div>
          ))}
        </dl>
      </Reveal>
    ) : (
    <dl className="fp__stats fp__stats--out">
      {stats.map((s) => (
        <div key={s.label}>
          <dt>{s.label}</dt>
          <dd className="num">{s.value}</dd>
        </div>
      ))}
    </dl>
    )}
    </>
  );
};

export default ClubPoster;
