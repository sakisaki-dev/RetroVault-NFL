import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import TeamLogo from '@/components/brand/TeamLogo';
import GameSprite from '@/components/GameSprite';
import ArticleArt from '@/components/news/ArticleArt';
import { HeroLogos, teamVars } from '@/components/news/clubArt';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { NEWS_KIND_LABEL, timeAgo, type NewsItem } from '@/utils/espnNews';
import { bannerTeamOf } from '@/utils/playerExtras';
import { displayName } from '@/utils/displayName';
import { keyOfPlayer } from '@/utils/playerSearch';
import { KIND_ACCENT, kindOf } from './newsData';

/**
 * Story rings above the News front (owner picked "A": "i miss having something above the main article either a ticker or
 * something"): the front page's stories as round bubbles, each the story's first tagged player (or its club's logo), a
 * gold ring until it has been seen. A tap opens story mode: one story per screen with its scene, headline and dek, a
 * progress bar per story that runs on its own, tap right for the next, left for the previous, swipe down or X to close,
 * and "Read the story" opens the full article. Seen stories are remembered in this browser only.
 */

const SEEN_KEY = 'retroVault:newsSeen';
const DWELL_MS = 6500;

const loadSeen = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};
const saveSeen = (s: Set<string>) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200)));
  } catch {
    /* private window: rings just stay gold */
  }
};

const clubOf = (it: NewsItem, cast: Player[]) => it.teams[0] || (cast[0] ? bannerTeamOf(cast[0]) : '');
const labelOf = (it: NewsItem, cast: Player[]) => {
  if (cast[0]) return displayName(cast[0].name).split(' ').slice(-1)[0];
  if (it.teams[0]) return it.teams[0];
  return NEWS_KIND_LABEL[kindOf(it)];
};

interface Props {
  stories: NewsItem[];
  cast: Map<string, Player[]>;
  players: Player[];
  onRead: (it: NewsItem) => void;
}

export const StoryRings = ({ stories, cast, players, onRead }: Props) => {
  const [seen, setSeen] = useState<Set<string>>(loadSeen);
  const [at, setAt] = useState<number | null>(null);
  const markSeen = (id: string) =>
    setSeen((s) => {
      if (s.has(id)) return s;
      const n = new Set(s).add(id);
      saveSeen(n);
      return n;
    });
  useEffect(() => {
    if (at != null && stories[at]) markSeen(stories[at].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at, stories]);
  if (stories.length < 2) return null;
  return (
    <>
      <ul className="en-rings" aria-label="Stories">
        {stories.map((it, i) => {
          const c = cast.get(it.id) ?? [];
          const club = clubOf(it, c);
          return (
            <li key={it.id} className="mo-pop" style={{ ...teamVars(club), '--i': i } as CSSProperties}>
              <button type="button" className={cn('en-ring', seen.has(it.id) && 'is-seen')} onClick={() => setAt(i)} aria-label={`Story: ${it.headline}`}>
                <span className="en-ring__disc" aria-hidden>
                  <span className="en-ring__face">
                    {c[0] ? (
                      <>
                        <TeamLogo team={club} size={22} decorative className="en-ring__logo" />
                        <GameSprite player={c[0]} team={bannerTeamOf(c[0])} kind="bust" size="m" />
                      </>
                    ) : club ? (
                      <TeamLogo team={club} size={36} decorative />
                    ) : (
                      <span className="en-ring__kind">{NEWS_KIND_LABEL[kindOf(it)]}</span>
                    )}
                  </span>
                </span>
                <span className="en-ring__label">{labelOf(it, c)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <StoryMode stories={stories} cast={cast} players={players} at={at} setAt={setAt} onRead={onRead} />
    </>
  );
};

const StoryMode = ({ stories, cast, players, at, setAt, onRead }: Props & { at: number | null; setAt: (i: number | null) => void }) => {
  const it = at != null ? stories[at] : null;
  const [paused, setPaused] = useState(false);
  const holdT = useRef<number>();
  const next = () => setAt(at != null && at < stories.length - 1 ? at + 1 : null);
  const prev = () => setAt(at != null && at > 0 ? at - 1 : at);
  useEffect(() => {
    if (at == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const c = it ? cast.get(it.id) ?? [] : [];
  const club = it ? clubOf(it, c) : '';
  const names = c.map(keyOfPlayer);
  const mode = it && it.teams.length >= 2 ? (kindOf(it) === 'trade' ? 'trade' : 'vs') : 'one';
  // press and hold pauses the timer (as on Instagram); a quick tap moves on
  const down = () => {
    holdT.current = window.setTimeout(() => setPaused(true), 180);
  };
  const up = (go: () => void) => {
    window.clearTimeout(holdT.current);
    if (paused) setPaused(false);
    else go();
  };
  return (
    <Dialog open={it != null} onOpenChange={(o) => !o && setAt(null)}>
      <DialogContent
        hideClose
        className="en-story w-screen max-w-none h-[var(--safe-h,100dvh)] max-h-none rounded-none border-0 p-0 gap-0 sm:w-[min(440px,calc(100vw-2rem))] sm:h-[min(820px,calc(var(--safe-h,100dvh)-2rem))] sm:rounded-2xl sm:border"
        style={teamVars(club)}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {it && (
          <div className="en-story__in">
            <div className="en-story__bars" aria-hidden>
              {stories.map((s, i) => (
                <span key={s.id} className={cn(i < at! && 'is-done')}>
                  {i === at && <i key={s.id} className={cn(paused && 'is-paused')} style={{ animationDuration: `${DWELL_MS}ms` }} onAnimationEnd={next} />}
                </span>
              ))}
            </div>
            <div className="en-story__top">
              <span className="en-story__kind" style={{ '--ss-k': KIND_ACCENT[kindOf(it)] } as CSSProperties}>{NEWS_KIND_LABEL[kindOf(it)]}</span>
              <small>ESPN · {timeAgo(it.published)}</small>
              <button type="button" className="en-story__x" onClick={() => setAt(null)} aria-label="Close stories">
                <X className="h-6 w-6" aria-hidden />
              </button>
            </div>
            <div className="en-story__art">
              <ArticleArt
                variant="hero"
                kind={kindOf(it) === 'trade' ? 'trade' : 'lead'}
                players={names}
                teams={it.teams.slice(0, 2)}
                league={players}
                className="en-story__scene"
                fallback={<HeroLogos teams={(it.teams.length ? it.teams : [club]).filter(Boolean).slice(0, 2)} mode={mode} />}
              />
              <button type="button" className="en-story__tap en-story__tap--prev" aria-label="Previous story" onPointerDown={down} onPointerUp={() => up(prev)} onPointerCancel={() => up(() => {})} />
              <button type="button" className="en-story__tap en-story__tap--next" aria-label="Next story" onPointerDown={down} onPointerUp={() => up(next)} onPointerCancel={() => up(() => {})} />
            </div>
            <DialogTitle className="en-story__h">{it.headline}</DialogTitle>
            {it.description && it.description !== it.headline ? (
              <DialogDescription className="en-story__dek">{it.description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">Story {at! + 1} of {stories.length}</DialogDescription>
            )}
            <button
              type="button"
              className="en-story__go"
              onClick={() => {
                setAt(null);
                onRead(it);
              }}
            >
              {it.type === 'Media' ? 'Watch the clip' : 'Read the story'}
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
