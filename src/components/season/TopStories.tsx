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
 * Season page, "Top stories": the News tab's stories (same ESPN feed, same reading sheet) as a ticker under the Next up
 * strip, running right to left and pausing under a finger or the pointer. A photo thumbnail, else the club's logo.
 * Drawn only once the news has loaded; reduced motion gets a still row you can swipe.
 */
const Item = ({ it, onRead, copy }: { it: NewsItem; onRead: (it: NewsItem) => void; copy?: boolean }) => {
  const club = it.teams[0];
  return (
    <li className="ts-li" aria-hidden={copy || undefined}>
      <button type="button" tabIndex={copy ? -1 : undefined} className={club ? 'ts-item ts-item--club' : 'ts-item'} style={teamVars(club) as CSSProperties} onClick={() => onRead(it)} aria-label={`Read: ${it.headline}`}>
        <span className="ts-pic" aria-hidden>
          {it.image ? <img src={it.image.url} alt="" loading="lazy" decoding="async" /> : club ? <TeamLogo team={club} size={24} decorative backed /> : null}
        </span>
        {club && <span className="ts-wm" aria-hidden><TeamLogo team={club} size={72} decorative /></span>}
        <span className="ts-meta">{NEWS_KIND_LABEL[kindOf(it)]} · {timeAgo(it.published)}</span>
        <span className="ts-h">{it.headline}</span>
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
    return [...withPic, ...ok.filter((i) => !i.image)].slice(0, 8).sort((a, b) => b.published.localeCompare(a.published));
  }, [items]);
  if (picks.length < 3) return null;
  const open = picks.find((i) => i.id === openId) ?? items.find((i) => i.id === openId) ?? null;
  return (
    <section className="tstk" aria-label="Top stories">
      <button type="button" className="ts-k" onClick={() => { window.location.hash = '#news'; }} aria-label="Top stories: open News">Top stories<ChevronRight className="h-3 w-3" aria-hidden /></button>
      <div className="ts-view">
        <ul className="ts-row" style={{ '--ts-dur': `${picks.length * 7}s` } as CSSProperties}>
          {picks.map((it) => <Item key={it.id} it={it} onRead={(x) => setOpenId(x.id)} />)}
          {picks.map((it) => <Item key={`c${it.id}`} it={it} onRead={(x) => setOpenId(x.id)} copy />)}
        </ul>
      </div>
      {open && (
        <Suspense fallback={null}>
          <ArticleReader item={open} order={picks} onOpen={(x) => setOpenId(x.id)} onClose={() => setOpenId(null)} players={getAllPlayers()} />
        </Suspense>
      )}
    </section>
  );
};
export default TopStories;
