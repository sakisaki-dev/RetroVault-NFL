import { lazy, Suspense, useMemo, useState, type CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import TeamLogo from '@/components/brand/TeamLogo';
import { teamVars } from '@/components/news/clubArt';
import { useLeague } from '@/context/LeagueContext';
import { kindOf } from '@/components/espn/newsData';
import { NEWS_KIND_LABEL, timeAgo, useEspnNews, type NewsItem } from '@/utils/espnNews';
import './topStories.css';

const ArticleReader = lazy(() => import('@/components/espn/ArticleReader').then((m) => ({ default: m.ArticleReader })));

/**
 * Season page, "Top stories": three of the News tab's stories (same ESPN feed, same reading sheet) in a thin row under the
 * Next up strip. A photo thumbnail, else the club's colour and logo. Drawn only once the news has loaded, and fades in;
 * nothing is reserved while it waits or when the feed fails.
 */
const Card = ({ it, onRead }: { it: NewsItem; onRead: (it: NewsItem) => void }) => {
  const club = it.teams[0];
  return (
    <li className="ts-li">
      <button type="button" className="ts-card" style={teamVars(club) as CSSProperties} onClick={() => onRead(it)} aria-label={`Read: ${it.headline}`}>
        <span className="ts-pic" aria-hidden>
          {it.image ? <img src={it.image.url} alt="" loading="lazy" decoding="async" /> : club ? <TeamLogo team={club} size={40} decorative backed /> : null}
        </span>
        <span className="ts-txt">
          <span className="ts-meta">{NEWS_KIND_LABEL[kindOf(it)]} · {timeAgo(it.published)}</span>
          <span className="ts-h">{it.headline}</span>
        </span>
      </button>
    </li>
  );
};

const TopStories = () => {
  const { items } = useEspnNews();
  const { getAllPlayers } = useLeague();
  const [openId, setOpenId] = useState<string | null>(null);
  const picks = useMemo(() => {
    const ok = items.filter((i) => i.type !== 'Media' && !['betting', 'fantasy'].includes(kindOf(i)));
    const withPic = ok.filter((i) => i.image);
    return [...withPic, ...ok.filter((i) => !i.image)].slice(0, 3).sort((a, b) => b.published.localeCompare(a.published));
  }, [items]);
  if (picks.length < 3) return null;
  const open = picks.find((i) => i.id === openId) ?? items.find((i) => i.id === openId) ?? null;
  return (
    <section className="ts" aria-label="Top stories">
      <div className="ts-head">
        <span className="ts-k">Top stories</span>
        <button type="button" className="ts-all" onClick={() => { window.location.hash = '#news'; }}>News<ChevronRight className="h-3 w-3" aria-hidden /></button>
      </div>
      <ul className="ts-row">
        {picks.map((it) => <Card key={it.id} it={it} onRead={(x) => setOpenId(x.id)} />)}
      </ul>
      {open && (
        <Suspense fallback={null}>
          <ArticleReader item={open} order={picks} onOpen={(x) => setOpenId(x.id)} onClose={() => setOpenId(null)} players={getAllPlayers()} />
        </Suspense>
      )}
    </section>
  );
};
export default TopStories;
