import { useEffect, useState } from 'react';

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
