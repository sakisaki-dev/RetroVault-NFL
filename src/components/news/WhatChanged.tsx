import { useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowLeftRight,
  Award,
  ChevronRight,
  Flame,
  Milestone,
  Newspaper,
  Sparkles,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Player } from '@/types/player';
import GameSprite from '../GameSprite';
import { useLeague } from '@/context/LeagueContext';
import { matchPlayerByName, useLeagueContent, type Edition, type Headline, type HeadlinesInfo, type HeadlineKind, type PlayerNote, type SeasonRewindIndexEntry, type SeasonStoryIndexEntry } from '@/utils/leagueContent';
import { openSeasonRewind } from '@/utils/seasonRewind';
import RewindRings from '@/components/rewind/RewindRings';
import { editionShuffle } from '@/utils/edition';
import { getTeamColors } from '@/utils/teamColors';
import { useHubRoute } from '@/components/stats/hub/hashRoute';
import PlayerDetailCard from '@/components/PlayerDetailCard';
import PositionBadge from '@/components/PositionBadge';
import './news.css';
import { reducedMotion } from '@/utils/motion';
import { SeasonStoryDesk, openSeasonStory } from './SeasonStory';
import RivalryFilesRow from '@/components/rivalry/RivalryFilesRow';
import { peekProps } from '@/components/peek/peekProps';
import { IS_NFL } from '@/config/edition';
import NflSpotlight from './NflSpotlight';
import { displayName } from '@/utils/displayName';

/**
 * "What changed": the generated headlines in content.json (scripts/build_league_content.py build_headlines(), rules
 * over the data diff of the latest update), shown as a compact ticker on the landing tab and a full list on the
 * Timeline. A headline about a player opens his card. The Spotlight beside the ticker rotates per edition
 * (utils/edition.ts), preferring players in the headlines.
 */

type Icon = LucideIcon;
const KIND: Record<HeadlineKind, { icon: Icon; label: string }> = {
  superbowl: { icon: Trophy, label: 'Super Bowl' },
  hof: { icon: Award, label: 'Hall of Fame' },
  record: { icon: Flame, label: 'Record' },
  trade: { icon: ArrowLeftRight, label: 'Trade' },
  'new-player': { icon: UserPlus, label: 'New player' },
  award: { icon: Star, label: 'Award' },
  milestone: { icon: Milestone, label: 'Milestone' },
  grade: { icon: Sparkles, label: 'Skill grade' },
  market: { icon: TrendingUp, label: 'Market' },
  chase: { icon: Target, label: 'Record chase' },
};
const iconFor = (h: Headline): Icon => (h.kind === 'market' && /−\d/.test(h.text) ? TrendingDown : KIND[h.kind].icon);
const tone = (h: Headline) => (h.kind === 'market' ? (/−\d/.test(h.text) ? 'down' : 'up') : h.kind);

export const scopeLabel = (info?: HeadlinesInfo) =>
  info?.scope === 'Last update' ? `Last update${info.label ? ` · ${info.label}` : ''}` : 'This update';

/** League players (no real NFL legends), for resolving headline names to cards. */
const useLeaguePlayers = () => {
  const { getAllPlayers } = useLeague();
  return useMemo(() => getAllPlayers().filter((p) => !p.isRealLegend), [getAllPlayers]);
};

interface HeadlineButtonProps {
  h: Headline;
  player?: Player;
  onPlayer: (p: Player) => void;
  copy?: boolean;
  className?: string;
}

const HeadlineItem = ({ h, player, onPlayer, copy, className }: HeadlineButtonProps) => {
  const Ico = iconFor(h);
  const body = (
    <>
      <Ico className="wc-item__icon" aria-hidden="true" />
      <span className="wc-item__text">{h.text}</span>
      {player && <ChevronRight className="wc-item__go" aria-hidden="true" />}
    </>
  );
  const cls = cn('wc-item', `wc-item--${tone(h)}`, className);
  return player ? (
    <button
      type="button"
      className={cls}
      onClick={() => onPlayer(player)}
      {...peekProps(player)}
      tabIndex={copy ? -1 : undefined}
      aria-label={copy ? undefined : `${h.text}. Open ${displayName(player.name)}'s card`}
    >
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  );
};

/**
 * Compact ticker. The second copy of the track only makes the marquee seamless (aria-hidden, unfocusable). Pauses on
 * hover / focus; with data-perf="lite" or reduced motion it is a static wrapped list (news.css).
 */
export const HeadlineTicker = ({
  headlines,
  info,
  players,
  onPlayer,
  onMore,
  title = 'What changed',
  story,
  onStory,
  rewind,
  onRewind,
}: {
  headlines: Headline[];
  info?: HeadlinesInfo;
  players: Player[];
  onPlayer: (p: Player) => void;
  onMore?: () => void;
  title?: string;
  /** The latest Season Story's index entry: its lead is linked above the ticker (no need to load the story file) */
  story?: SeasonStoryIndexEntry;
  onStory?: (id: string) => void;
  /** The latest Season Rewind (its index entry): a link that opens it on the Timeline */
  rewind?: SeasonRewindIndexEntry;
  onRewind?: (season: string) => void;
}) => {
  const items = headlines.slice(0, 10);
  if (!items.length) return null;
  const lead = story?.lead;
  const find = (h: Headline) => (h.players[0] ? matchPlayerByName(h.players[0], players) : undefined);
  const track = (copy: boolean) => (
    <ul className={cn('wc-ticker__track', copy && 'wc-ticker__track--dup')} aria-hidden={copy || undefined}>
      {items.map((h) => (
        <li key={h.text}>
          <HeadlineItem h={h} player={find(h)} onPlayer={onPlayer} copy={copy} />
        </li>
      ))}
    </ul>
  );
  return (
    <section className="wc wc-strip" aria-labelledby="wc-strip-title">
      <div className="wc-strip__head">
        <h2 id="wc-strip-title" className="wc-strip__title">
          <Newspaper className="h-4 w-4" aria-hidden="true" /> {title}
        </h2>
        <span className="wc-strip__scope">{scopeLabel(info)}</span>
        {onMore && (
          <button type="button" className="wc-strip__more" onClick={onMore}>
            All headlines <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="wc-ticker" style={{ '--wc-dur': `${Math.max(24, items.length * 7)}s` } as CSSProperties}>
        {track(false)}
        {track(true)}
      </div>
      {rewind && onRewind && (
        <button type="button" className="wc-story-link wc-story-link--rewind" onClick={() => onRewind(rewind.season)}>
          <span className="wc-story-link__kick">Season Rewind</span>
          <span className="wc-story-link__text">
            Tap through {rewind.season}: {rewind.champion ? `the ${rewind.champion}' title, ` : ''}the awards, the records and more
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      )}
      {lead && story && onStory && (
        <button type="button" className="wc-story-link" onClick={() => onStory(lead.id)}>
          <span className="wc-story-link__kick">{story.season} Season Story</span>
          <span className="wc-story-link__text">{lead.headline}</span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      )}
    </section>
  );
};

/** The full list (Timeline): every headline, heaviest first. */
export const HeadlineList = ({
  headlines,
  info,
  players,
  onPlayer,
  anchor = true,
}: {
  headlines: Headline[];
  info?: HeadlinesInfo;
  players: Player[];
  onPlayer: (p: Player) => void;
  /** Carry the #what-changed anchor (off when a wrapper carries it) */
  anchor?: boolean;
}) => {
  if (!headlines.length) return null;
  return (
    <section id={anchor ? 'what-changed' : undefined} className="wc wc-list scroll-mt-24" aria-labelledby="wc-list-title">
      <div className="wc-list__head">
        <h2 id="wc-list-title" className="font-display text-lg font-bold uppercase tracking-wide">
          What changed
        </h2>
        <p className="text-xs text-muted-foreground">
          {scopeLabel(info)}
          {info?.since && info.label ? ` · market snapshot ${info.since} → ${info.label}` : ''}
          {info?.scope === 'Last update' ? ' · the latest upload changed no stats, so these are from the update before it' : ''}
        </p>
      </div>
      <ul className="wc-list__grid">
        {headlines.map((h) => {
          const player = h.players[0] ? matchPlayerByName(h.players[0], players) : undefined;
          return (
            <li key={h.text}>
              <HeadlineItem h={h} player={player} onPlayer={onPlayer} className="wc-item--row" />
              <span className="sr-only">{KIND[h.kind].label}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/**
 * Spotlight: three players for this edition. Players in the headlines come first (up to two), shuffled per
 * edition; the rest come from the top Career Legacy cards, shuffled per edition. Same picks for everyone until the
 * next update.
 */
export const pickSpotlight = (players: Player[], headlines: Headline[], edition: Edition | undefined, n = 3): Player[] => {
  const inNews = [...new Set(headlines.flatMap((h) => h.players.slice(0, 1)))]
    .map((name) => matchPlayerByName(name, players))
    .filter((p): p is Player => !!p);
  // NFL (owner: "why 2 OL"): linemen have no box-score line to show, so they never take a spotlight, and no two picks
  // share a position
  const showable = (p: Player) => !IS_NFL || p.position !== 'OL';
  const picked: Player[] = [];
  const take = (p: Player) => {
    if (picked.length >= n || picked.includes(p) || !showable(p)) return;
    if (IS_NFL && picked.some((q) => q.position === p.position)) return;
    picked.push(p);
  };
  editionShuffle(inNews, edition, 'home-spotlight-news').filter(showable).slice(0, Math.min(2, n)).forEach(take);
  const top = [...players]
    .sort((a, b) => (b.careerLegacy || 0) - (a.careerLegacy || 0) || a.name.localeCompare(b.name))
    .filter((p) => !IS_NFL || (!!p.team && p.team !== 'FA' && p.status === 'Active')) // NFL: players on a club, with a 2026 game log
    .filter(showable)
    .slice(0, 24);
  editionShuffle(top, edition, 'home-spotlight').forEach(take);
  return picked;
};

export const Spotlight = ({
  picks,
  headlines,
  notes,
  onPlayer,
}: {
  picks: Player[];
  headlines: Headline[];
  notes: PlayerNote[];
  onPlayer: (p: Player) => void;
}) => {
  if (!picks.length) return null;
  if (IS_NFL) return <NflSpotlight picks={picks} headlines={headlines} notes={notes} onPlayer={onPlayer} />;
  return (
    <section className="wc wc-spot" aria-labelledby="wc-spot-title">
      <h2 id="wc-spot-title" className="wc-spot__title">
        <Star className="h-4 w-4" aria-hidden="true" /> Spotlight
      </h2>
      <ul className="wc-spot__grid">
        {picks.map((p) => {
          const news = headlines.find((h) => h.players[0] === p.name);
          const note = notes.find((x) => x.name === p.name);
          const c = getTeamColors(p.team);
          return (
            <li key={`${p.position}:${displayName(p.name)}`}>
              <button
                type="button"
                className="wc-spot__card"
                style={c ? ({ '--tc': `hsl(${c.primary})`, '--tc2': `hsl(${c.secondary})` } as CSSProperties) : undefined}
                onClick={() => onPlayer(p)}
                {...peekProps(p)}
                aria-label={`Open ${displayName(p.name)}'s card`}
              >
                <GameSprite player={p} kind="figure" size="m" className="wc-spot__sprite" />
                <span className="wc-spot__top">
                  <PositionBadge position={p.position} name={p.name} />
                  <span className="wc-spot__team">{p.team || 'Free agent'}</span>
                </span>
                <span className="wc-spot__name">{displayName(p.name)}</span>
                <span className="wc-spot__legacy">
                  Career Legacy <b>{Math.round(p.careerLegacy || 0).toLocaleString('en-US')}</b>
                </span>
                <span className="wc-spot__line">{news?.text ?? note?.tag ?? note?.era ?? `${p.games} games, ${p.rings} rings`}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

/** Landing block: the ticker plus the Spotlight, with the player card they open. */
export const HomeNews = () => {
  const { content } = useLeagueContent();
  const players = useLeaguePlayers();
  const { navigate } = useHubRoute();
  const [selected, setSelected] = useState<Player | null>(null);
  const headlines = useMemo(() => content?.headlines ?? [], [content]);
  const picks = useMemo(() => pickSpotlight(players, headlines, content?.edition), [players, headlines, content?.edition]);
  if (!content || (!headlines.length && !picks.length)) return null;
  return (
    <div className="wc-home">
      <HeadlineTicker
        headlines={headlines}
        info={content.headlinesInfo}
        players={players}
        onPlayer={setSelected}
        onMore={() => {
          navigate({ tab: 'timeline' });
          // the list sits under the Timeline masthead; wait for the lazy tab to mount
          window.setTimeout(() => document.getElementById('what-changed')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }), 400);
        }}
        story={content.seasonStoryIndex?.at(-1)}
        onStory={(id) => {
          // the Timeline's story desk opens it when it mounts (or right away if it already is)
          openSeasonStory(id);
          navigate({ tab: 'timeline' });
          window.setTimeout(() => document.getElementById('season-story')?.scrollIntoView({ block: 'start', behavior: 'auto' }), 400);
        }}
        rewind={content.seasonRewindIndex?.at(-1)}
        onRewind={(season) => {
          // the Timeline's rings open it when they mount (or right away if they already are)
          openSeasonRewind(season);
          navigate({ tab: 'timeline' });
        }}
      />
      <Spotlight picks={picks} headlines={headlines} notes={content.playerNotes} onPlayer={setSelected} />
      <PlayerDetailCard player={selected} onClose={() => setSelected(null)} />
    </div>
  );
};

/**
 * Timeline news block: the rule-based headlines as "The Wire" (a ticker, with the full list folded below) and the
 * Season Story desk (SeasonStory.tsx). Without a story it is the plain headline list, as before.
 */
export const TimelineNews = ({
  headlines,
  info,
  stories,
  onPlayer,
  season,
  onSeason,
  rewinds,
}: {
  headlines?: Headline[];
  info?: HeadlinesInfo;
  /** content.json's Season Story index; each season's stories load when shown */
  stories?: SeasonStoryIndexEntry[];
  /** content.json's Season Rewind index: the story rings at the top */
  rewinds?: SeasonRewindIndexEntry[];
  onPlayer: (p: Player) => void;
  /** The Timeline's shared season (Season Story and Season games show the same one) */
  season?: string | null;
  onSeason?: (season: string) => void;
}) => {
  const players = useLeaguePlayers();
  const rings = rewinds?.length ? <RewindRings index={rewinds} players={players} /> : null;
  if (!stories?.length)
    return (
      <>
        {rings}
        <HeadlineList headlines={headlines ?? []} info={info} players={players} onPlayer={onPlayer} />
      </>
    );
  return (
    <div id="what-changed" className="wc-news scroll-mt-24">
      {rings}
      <HeadlineTicker headlines={headlines ?? []} info={info} players={players} onPlayer={onPlayer} title="The Wire" />
      <SeasonStoryDesk index={stories} players={players} onPlayer={onPlayer} season={season} onSeason={onSeason} />
      <RivalryFilesRow />
      {!!headlines?.length && (
        <details className="wc-wire-all">
          <summary>All wire items ({headlines.length})</summary>
          <HeadlineList headlines={headlines} info={info} players={players} onPlayer={onPlayer} anchor={false} />
        </details>
      )}
    </div>
  );
};

/** Timeline block: the full list with its own player card. */
export const WhatChangedList = ({ headlines, info, onPlayer }: { headlines?: Headline[]; info?: HeadlinesInfo; onPlayer: (p: Player) => void }) => {
  const players = useLeaguePlayers();
  return <HeadlineList headlines={headlines ?? []} info={info} players={players} onPlayer={onPlayer} />;
};
