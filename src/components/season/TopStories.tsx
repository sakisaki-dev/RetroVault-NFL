import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
 *
 * The strip is a real scroller (owner: "allow me to swipe through the ticker manually as well rather than just constant
 * motion"): a finger or a trackpad swipes it, a mouse drags it, and it drifts on its own between. It holds still under
 * the pointer, while a key's focus is in it, and for a moment after a swipe or a drag, then carries on from there. The
 * row is two copies of the stories, so the scroll position wraps by one copy's width and never runs out either way.
 */
const HOLD_MS = 2500;
const useTicker = (count: number) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const half = () => el.scrollWidth / 2;
    let pos = half();
    let ours = -1;
    let last = performance.now();
    let hold = 0;
    let over = false;
    let raf = 0;
    let drag: { x: number; from: number; id: number; moved: boolean } | null = null;
    const wrap = () => {
      const h = half();
      if (h <= 0) return;
      if (pos >= h) pos -= h;
      else if (pos <= 0) pos += h;
    };
    const set = () => {
      el.scrollLeft = pos;
      ours = el.scrollLeft;
    };
    set();
    const tick = (t: number) => {
      const dt = Math.min(64, t - last);
      last = t;
      const still = over || drag || t < hold || document.hidden || !!el.querySelector(':focus-visible');
      if (!still) {
        pos += (half() / (count * 7000)) * dt;
        wrap();
        set();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // a swipe (finger, trackpad, momentum): follow it, wrap at either end, and wait a moment before drifting again
    const onScroll = () => {
      if (Math.abs(el.scrollLeft - ours) <= 1) return;
      pos = el.scrollLeft;
      hold = Math.max(hold, performance.now() + HOLD_MS);
      const h = half();
      if (h > 0 && (pos >= h || pos <= 0)) {
        wrap();
        set();
      }
    };
    const enter = (e: PointerEvent) => { if (e.pointerType === 'mouse') over = true; };
    const leave = (e: PointerEvent) => { if (e.pointerType === 'mouse') over = false; };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        hold = Infinity;
        return;
      }
      if (e.button === 0) drag = { x: e.clientX, from: pos, id: e.pointerId, moved: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        el.setPointerCapture(e.pointerId);
        el.classList.add('is-drag');
      }
      pos = drag.from - dx;
      wrap();
      set();
    };
    const up = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        hold = performance.now() + HOLD_MS;
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved;
      drag = null;
      el.classList.remove('is-drag');
      if (!moved) return;
      hold = performance.now() + HOLD_MS;
      // a drag is not a tap: the story under the pointer stays closed
      const eat = (c: MouseEvent) => { c.preventDefault(); c.stopPropagation(); };
      el.addEventListener('click', eat, { capture: true, once: true });
      window.setTimeout(() => el.removeEventListener('click', eat, true), 80);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
  }, [count]);
  return ref;
};

const Item = ({ it, onRead, copy }: { it: NewsItem; onRead: (it: NewsItem) => void; copy?: boolean }) => {
  const club = it.teams[0];
  return (
    <li className="ts-li" aria-hidden={copy || undefined}>
      <button type="button" tabIndex={copy ? -1 : undefined} className={club ? 'ts-item ts-item--club' : 'ts-item'} style={teamVars(club) as CSSProperties} onClick={() => onRead(it)} aria-label={`Read: ${it.headline}`}>
        <span className="ts-pic" aria-hidden>
          {it.image ? <img src={it.image.url} alt="" loading="lazy" decoding="async" draggable={false} /> : club ? <TeamLogo team={club} size={24} decorative backed /> : null}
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
  const view = useTicker(picks.length);
  if (picks.length < 3) return null;
  const open = picks.find((i) => i.id === openId) ?? items.find((i) => i.id === openId) ?? null;
  return (
    <section className="tstk" aria-label="Top stories">
      <button type="button" className="ts-k" onClick={() => { window.location.hash = '#news'; }} aria-label="Top stories: open News">Top stories<ChevronRight className="h-3 w-3" aria-hidden /></button>
      <div className="ts-view" ref={view}>
        <ul className="ts-row">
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
