import { useEffect, useState } from 'react';
import { useAdvanced } from '@/utils/nflAdvanced';

/**
 * The page's own opening (data, the first tab, its entrance) gets this long to itself before any warm-up starts: begun
 * in the first idle slot, a warm-up's work landed inside the opening and stuttered it (useWarmNflLab.ts, 7766992bd).
 */
export const QUIET_MS = 6000;

/*
 * Motion holds: while a show is on screen (a pack opening), warm-up work waits. Safari has no requestIdleCallback, so its
 * idle slots are plain timers that fired in the middle of the pack's tear and flicks (frames of 70-200 ms).
 */
let holds = 0;
let held: (() => void)[] = [];
/** Holds warm-up work until the returned release is called (and a short beat after, for the closing motion). */
export const holdIdle = (): (() => void) => {
  holds++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--holds > 0) return;
    window.setTimeout(() => {
      if (holds) return;
      const fns = held;
      held = [];
      fns.forEach((f) => f());
    }, 900);
  };
};
/** Runs `fn` now, or once every hold is released. */
export const whenFree = (fn: () => void): void => {
  if (holds) held.push(fn);
  else fn();
};

/** Runs `fn` in the next idle slot (4 s at most): successive warm-up steps each get a slot, so none is one long stall. */
export const idleSlot = (fn: () => void): void => {
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  const go = () => whenFree(fn);
  if (w.requestIdleCallback) w.requestIdleCallback(go, { timeout: 4000 });
  else window.setTimeout(go, 300);
};

/** Runs `fn` in an idle slot once the page has been open QUIET_MS; returns a cancel. */
export const whenQuiet = (fn: () => void): (() => void) => {
  let live = true;
  let handle = 0;
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
  const t = window.setTimeout(
    () => {
      if (!live) return;
      if (w.requestIdleCallback) handle = w.requestIdleCallback(() => live && whenFree(() => live && fn()), { timeout: 8000 });
      else whenFree(() => live && fn());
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
