import { createElement, lazy, type ComponentProps, type ComponentType } from 'react';

/** True for the errors a stale or missing code chunk throws (after a rebuild while a tab is open, or a dropped connection). */
export const isChunkError = (e: unknown) => {
  const m = `${(e as { name?: string })?.name ?? ''} ${(e as { message?: string })?.message ?? ''}`;
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(m);
};

/** A lazy component whose chunk has arrived (`loaded`): rendering it can no longer suspend. `preload` fetches the chunk and readies the component itself. */
export type RetryLazy<T extends ComponentType<any>> = ComponentType<ComponentProps<T>> & { loaded: boolean; preload: () => Promise<unknown> };

/**
 * React.lazy that retries a failed import once (a blip) before the tab boundary shows its reload card. A chunk fetched ahead
 * (`preload`, the idle prefetch) renders at once the first time it is shown: a bare React.lazy still suspends on its first
 * render even with the module cached, which flashed a loader when a tab opened.
 */
const registry = new Map<string, RetryLazy<any>>();
/** Preloads the named chunks (those registered with a name) and resolves when they are in, or after `cap` ms. */
export const preloadChunks = (names: string[], cap = 1500): Promise<void> => {
  const todo = names.map((n) => registry.get(n)).filter((c): c is RetryLazy<any> => !!c && !c.loaded);
  if (!todo.length) return Promise.resolve();
  return Promise.race([Promise.all(todo.map((c) => c.preload())).then(() => undefined), new Promise<void>((r) => window.setTimeout(r, cap))]);
};
export const lazyRetry = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>, name?: string) => {
  let ready: T | null = null;
  let job: Promise<{ default: T }> | null = null;
  const fetchOnce = () =>
    (job ??= load()
      .catch(
        (e) =>
          new Promise<{ default: T }>((resolve, reject) => {
            if (!isChunkError(e)) return reject(e);
            window.setTimeout(() => load().then(resolve, reject), 600);
          }),
      )
      .then((m) => {
        ready = m.default;
        C.loaded = true;
        return m;
      }));
  const Lazy = lazy(() => fetchOnce().catch((e) => ((job = null), Promise.reject(e))));
  const C = ((props: ComponentProps<T>) => (ready ? createElement(ready, props) : createElement(Lazy as ComponentType<any>, props))) as RetryLazy<T>;
  C.loaded = false;
  if (name) registry.set(name, C);
  C.preload = () => fetchOnce().catch(() => ((job = null), undefined));
  return C;
};
