/**
 * One call per screen frame: a finger moving on an iPhone reports 60 to 120 times a second, and a React state update
 * on each re-renders the view that often, more than the screen can show. Wrapped, only the latest call of a frame runs,
 * just before that frame paints. `flush` runs a waiting call now (the finger lifted: its last spot counts), `cancel`
 * drops it (the gesture was reset). Compute values from the event before calling: the event itself is not kept.
 */
export interface PerFrame<A extends unknown[]> {
  (...a: A): void;
  flush: () => void;
  cancel: () => void;
}

export const perFrame = <A extends unknown[]>(fn: (...a: A) => void): PerFrame<A> => {
  let id = 0;
  let args: A | null = null;
  const run = () => {
    id = 0;
    const a = args;
    args = null;
    if (a) fn(...a);
  };
  const call = ((...a: A) => {
    args = a;
    if (!id) id = requestAnimationFrame(run);
  }) as PerFrame<A>;
  call.flush = () => {
    if (!id) return;
    cancelAnimationFrame(id);
    run();
  };
  call.cancel = () => {
    if (id) cancelAnimationFrame(id);
    id = 0;
    args = null;
  };
  return call;
};
