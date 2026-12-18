import { useMemo, type ReactNode } from 'react';
import { Building2, ChartScatter, ChevronRight, Radar, Swords, type LucideIcon } from 'lucide-react';
import type { Player } from '@/types/player';
import { NFL_TEAMS } from '@/utils/nflTeams';
import { bannerTeamOf } from '@/utils/playerExtras';
import TeamLogo from '../../brand/TeamLogo';
import { StageFigure } from '../visual/ClubStage';
import { buildHash, useHubRoute, type StatsSub } from '../hub/hashRoute';
import { listIn } from '@/components/motion/Reveal';

/** "Go deeper": a door into each of the rest of Stats, with a short line each and the site's own figures and logos */
const StatsDoors = ({ players }: { players: Player[] }) => {
  const { navigate } = useHubRoute();
  // the league's greatest three stand in the doors (the best first), their clubs' logos in Clubs
  const top = useMemo(() => [...players].filter((p) => !p.isRealLegend).sort((a, b) => b.careerLegacy - a.careerLegacy).slice(0, 3), [players]);
  const clubs = useMemo(() => Array.from(new Set(top.map((p) => bannerTeamOf(p)).filter(Boolean))).slice(0, 3), [top]);

  const doors: { sub: StatsSub; title: string; line: string; Icon: LucideIcon; art: ReactNode }[] = [
    {
      sub: 'teams',
      title: 'Clubs',
      line: `${NFL_TEAMS.length} franchises`,
      Icon: Building2,
      art: (
        <span className="sd-door__logos" aria-hidden="true">
          {clubs.map((c) => (
            <TeamLogo key={c} team={c} size={34} decorative />
          ))}
        </span>
      ),
    },
    { sub: 'h2h', title: 'Head to head', line: 'Any two careers', Icon: Swords, art: top[1] && top[2] ? <><StageFigure player={top[1]} size="s" className="sd-door__fig !right-[44px]" /><StageFigure player={top[2]} size="s" className="sd-door__fig !right-[2px]" /></> : null },
    { sub: 'graphs', title: 'Graphs', line: 'Build your own', Icon: ChartScatter, art: null },
    { sub: 'deepdive', title: 'Deep dive', line: 'One player, every angle', Icon: Radar, art: top[0] ? <StageFigure player={top[0]} size="s" className="sd-door__fig !right-[2px]" /> : null },
  ];

  return (
    <section id="go-deeper" aria-labelledby="go-deeper-title" className="scroll-mt-20 space-y-3">
      <h2 id="go-deeper-title" className="section-title text-2xl">
        Go deeper
      </h2>
      <ul ref={listIn} className="sd-doors">
        {doors.map((d) => (
          <li key={d.sub}>
            <a
              href={buildHash({ tab: 'career', sub: d.sub })}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                navigate({ tab: 'career', sub: d.sub });
              }}
              className="sd-door"
            >
              <b>
                <d.Icon className="sd-door__icon" aria-hidden="true" />
                {d.title}
              </b>
              <em>{d.line}</em>
              {d.art}
              <ChevronRight className="sd-door__go" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default StatsDoors;
