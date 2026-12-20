import { useEffect, useRef } from 'react';
import GameSprite from '@/components/GameSprite';
import { launchOn } from '@/utils/economy';
import type { CollectionState } from '@/utils/collection';
import { surnameOf } from '@/utils/displayName';
import { jerseyOf, type TopCard } from './useRewards';

/**
 * The launch line-up (economy.ts m-launch). iOS cannot personalise the Home Screen launch image, so the opening screen
 * the site shows while it loads (index.html's #rv-boot) draws the owner's top five cards' players instead of the vault
 * door, from a snapshot this component keeps in localStorage ("rv:launch", read by index.html's inline script before
 * any code loads). Each player is the site's own sprite in his club kit, copied from the rendered <img>s to a 64 x 64
 * canvas. Mounted by the Collection while the switch is on; switched off, the snapshot is removed.
 */
export const LAUNCH_KEY = 'rv:launch';

const snapshot = (box: HTMLElement): string | null => {
  const r0 = box.getBoundingClientRect();
  if (!r0.width) return null;
  const imgs = [...box.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth > 0);
  if (!imgs.length) return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.imageSmoothingEnabled = false;
  const k = 64 / r0.width;
  for (const im of imgs) {
    const r = im.getBoundingClientRect();
    g.drawImage(im, Math.round((r.left - r0.left) * k), Math.round((r.top - r0.top) * k), Math.round(r.width * k), Math.round(r.height * k));
  }
  try {
    return cv.toDataURL('image/png');
  } catch {
    return null;
  }
};

const LaunchLineup = ({ state, top }: { state: CollectionState; top: TopCard[] }) => {
  const on = launchOn(state);
  const box = useRef<HTMLDivElement>(null);
  const sig = top.map((t) => t.info.key).join('|');

  useEffect(() => {
    if (on) return;
    try {
      localStorage.removeItem(LAUNCH_KEY);
    } catch {
      /* storage unavailable */
    }
  }, [on]);

  useEffect(() => {
    if (!on || !top.length) return;
    let tries = 0;
    let timer = 0;
    const run = () => {
      const cells = [...(box.current?.querySelectorAll<HTMLElement>('[data-launch]') ?? [])];
      const shots = cells.map(snapshot);
      if (shots.some((s) => !s) && tries++ < 20) {
        timer = window.setTimeout(run, 500);
        return;
      }
      const cast = top
        .map((t, i) => (shots[i] ? { n: surnameOf(t.info.player.name), num: t.info.number, c: jerseyOf(t).color, src: shots[i] } : null))
        .filter(Boolean);
      if (!cast.length) return;
      try {
        localStorage.setItem(LAUNCH_KEY, JSON.stringify({ v: 1, cast }));
      } catch {
        /* storage full: the vault door stays */
      }
    };
    timer = window.setTimeout(run, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, sig]);

  if (!on || !top.length) return null;
  return (
    <div ref={box} aria-hidden="true" style={{ position: 'fixed', left: 0, top: 0, width: 640, height: 128, opacity: 0, zIndex: -1, pointerEvents: 'none', display: 'flex' }}>
      {top.map((t) => (
        <span key={t.info.key} data-launch="" style={{ width: 128, height: 128, position: 'relative', display: 'block' }}>
          <GameSprite player={{ name: t.info.player.name, position: t.info.player.position, team: t.info.player.team }} kind="figure" size="m" eager />
        </span>
      ))}
    </div>
  );
};

export default LaunchLineup;
