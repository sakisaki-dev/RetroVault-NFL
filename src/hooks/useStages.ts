import { startTransition, useEffect, useState } from 'react';

/**
 * Mount a heavy view in steps instead of one long task: returns a number that starts at `from` and climbs to `last`,
 * one step per frame-then-task (after the previous step has painted), each step a transition (React slices it and yields
 * to touches). A view renders its first screenful at 0 and the sections below at 1, 2, ... so a scroll or a tab tap is
 * never held for the whole mount. `ready` false holds the climb.
 */
export const useStages = (last: number, ready = true, from = 0): number => {
  const [stage, setStage] = useState(from);
  useEffect(() => {
    if (!ready || stage >= last) return;
    let timer = 0;
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => startTransition(() => setStage((s) => Math.min(last, s + 1))), 0);
    });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [stage, last, ready]);
  return stage;
};
