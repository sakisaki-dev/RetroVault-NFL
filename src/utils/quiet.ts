import { useEffect, useState } from 'react';
import { useAdvanced } from '@/utils/nflAdvanced';

/**
 * The page's own opening (data, the first tab, its entrance) gets this long to itself before any warm-up starts: begun
 * in the first idle slot, a warm-up's work landed inside the opening and stuttered it (useWarmNflLab.ts, 7766992bd).
 */
export const QUIET_MS = 6000;

/** Runs `fn` in the next idle slot (4 s at most): successive warm-up steps each get a slot, so none is one long stall. */
export const idleSlot = (fn: () => void): void => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 4000 });
  else window.setTimeout(fn, 300);
};

/** Runs `fn` in an idle slot once the page has been open QUIET_MS; returns a cancel. */
export const whenQuiet = (fn: () => void): (() => void) => {
  let live = true;
  let handle = 0;
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  const t = window.setTimeout(
    () => {
      if (!live) return;
      if (w.requestIdleCallback) handle = w.requestIdleCallback(() => live && fn(), { timeout: 8000 });
      else fn();
    },
    Math.max(0, QUIET_MS - performance.now()),
  );
  return () => {
    live = false;
    window.clearTimeout(t);
    if (handle) w.cancelIdleCallback?.(handle);
  };
};

/** False until the page has been open QUIET_MS (and an idle slot has come); one re-render of the caller when it flips. */
export const useQuiet = (): boolean => {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => whenQuiet(() => setQuiet(true)), []);
  return quiet;
};

/**
 * True for one window once the page has been quiet, then false for good: a host renders its hidden warm copy during it
 * (the search sheet: PlayerSearchSheet `warm`, the desktop dialog's grades), so the first tap finds everything compiled,
 * laid out and graded. The window stays open until the advanced files have landed and the grades built on them have
 * had a moment (the sheet's rows grade every player: ~190 ms at 4x slowdown, and the tap paid it whenever the files
 * had landed after the last warm render), 3 s at most.
 */
export const useWarmWindow = (): boolean => {
  const [on, setOn] = useState(false);
  const [over, setOver] = useState(false);
  const adv = useAdvanced(undefined, on && !over);
  const loaded = !!adv;
  useEffect(() => whenQuiet(() => setOn(true)), []);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setOver(true), loaded ? 700 : 3000);
    return () => window.clearTimeout(t);
  }, [on, loaded]);
  return on && !over;
};
