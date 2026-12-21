import type { Intent } from '@/utils/searchIntent';
import { openDeepDiveAt, openInHeadToHead } from '@/components/stats/comps/compFinderLink';
import { openClub } from '@/utils/openClub';
import { openSeasonDivision, openSeasonPane } from '@/utils/seasonLink';
import { pushRecent } from '@/utils/playerSearch';
import { playerKey } from '@/config/ovr';

/** Goes to a "Jump to" row's answer (the search has closed first). */
export const runIntent = (i: Intent) => {
  const t = i.target;
  switch (t.t) {
    case 'h2h':
      pushRecent(playerKey(t.a));
      openInHeadToHead(t.a, t.b, { season: t.season });
      break;
    case 'dd':
      pushRecent(playerKey(t.p));
      openDeepDiveAt(t.p, t.section, t.view);
      break;
    case 'club':
      openClub(t.club, { tab: 'season', section: t.section });
      break;
    case 'news': {
      const hash = `#news?${t.injuries ? 'ns=injury&' : ''}nt=${encodeURIComponent(t.club)}`;
      if (window.location.hash !== hash) window.location.hash = hash;
      break;
    }
    case 'season':
      if (t.div) openSeasonDivision(t.div);
      else openSeasonPane(t.pane, { group: t.group, section: t.pane === 'leaders' ? 'season-leaders' : t.pane === 'standings' ? 'season-standings' : t.pane === 'playoffs' ? 'season-bracket' : undefined });
      break;
  }
};
