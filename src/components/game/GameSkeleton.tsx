import { useRef, type CSSProperties } from 'react';
import { ArrowLeft } from 'lucide-react';
import PixelLoader from '@/components/ui/PixelLoader';
import TeamLogo from '@/components/timeline/TeamLogo';
import { clubPlate } from '@/components/arcade/clubInk';
import { findNFLTeam } from '@/utils/nflTeams';
import { useHeroLanding } from '@/utils/hero';
import { gameHeroPieces } from './gameHero';

/**
 * What a game page can show before its box score has loaded, read from the id alone (nflverse "2024_01_BAL_KC": season,
 * week, away, home): both clubs in their colours on the same header the page uses, "Week 1 · 2024", and held space for
 * the hero. The real page then takes its place and its sections reveal in order (no empty body while the data loads).
 */
export const GameSkeleton = ({ id }: { id?: string }) => {
  const [season, wk, away, home] = (id ?? '').split('_');
  const root = useRef<HTMLDivElement>(null);
  // the card's logos fly onto the skeleton's header; the page that replaces it takes the flight over
  useHeroLanding(id ? [`game:${id}`] : [], () => gameHeroPieces(root.current));
  const a = findNFLTeam(away ?? '');
  const h = findNFLTeam(home ?? '');
  const pA = clubPlate(away);
  const pH = clubPlate(home);
  const vars = { ['--ha' as string]: pA.fill, ['--hae' as string]: pA.edge, ['--hh' as string]: pH.fill, ['--hhe' as string]: pH.edge } as CSSProperties;
  const round = /^\d+$/.test(wk ?? '') ? `Week ${Number(wk)}` : wk ?? '';
  const club = (abbr: string | undefined, name: string | undefined, ink: string, side: string) => (
    <div className="gm-head__club" style={{ color: ink }}>
      {abbr && <TeamLogo team={abbr} decorative className="gm-head__logo" />}
      <b>{name ?? ''}</b>
      <small>{side}</small>
    </div>
  );
  return (
    <div ref={root} className="container gm space-y-7 py-5 sm:py-7" aria-busy="true" aria-label="Loading the game">
      <nav className="flex flex-wrap items-center gap-2 text-sm">
        <span className="gm-back gm-back--main"><ArrowLeft className="h-4 w-4" aria-hidden /> Back</span>
        {season && <span className="gm-back">{season} season</span>}
      </nav>
      <header className="gm-head" style={vars}>
        <div className="gm-head__row">
          {club(away, a?.name, pA.ink, 'Away')}
          <div className="gm-head__mid"><span className="gm-head__fin">…</span></div>
          {club(home, h?.name, pH.ink, 'Home')}
        </div>
        <p className="gm-head__meta"><span>{round}{season ? ` · ${season}` : ''}</span></p>
      </header>
      <PixelLoader label="Kickoff" what="the box score" minHeight="50dvh" className="justify-start pt-10" />
    </div>
  );
};

export default GameSkeleton;
