/*
 * Scroll position across a reload or a relaunch (UX audit 4.7): iOS ends a Home Screen app in the background, and the
 * page comes back at its top. The position is saved with the route on `pagehide` (and when the page is hidden: iOS does
 * not always fire pagehide), and put back once on load when the route is the same one. The route is the hash without
 * the open card; the page may still be short while its lazy parts load, so the jump follows it as it grows, until it
 * fits, the reader scrolls, or 3 s.
 */
const KEY = 'retroVault:relaunchScroll';
const routeOf = () => {
  const [path, query] = window.location.hash.split('?');
  const q = new URLSearchParams(query ?? '');
  q.delete('card');
  const s = q.toString();
  return `${path}${s ? `?${s}` : ''}`;
};

const save = () => {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ r: routeOf(), y: Math.round(window.scrollY) }));
  } catch {
    /* storage blocked */
  }
};

const restore = () => {
  let want: { r: string; y: number } | null = null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (raw) want = JSON.parse(raw);
    window.sessionStorage.removeItem(KEY);
  } catch {
    /* storage blocked or unreadable */
  }
  if (!want || typeof want.y !== 'number' || want.y < 2 || want.r !== routeOf()) return () => undefined;
  const y = want.y;
  const jump = () => window.scrollTo({ top: y, left: 0, behavior: 'instant' as ScrollBehavior });
  let done = false;
  const stop = () => {
    if (done) return;
    done = true;
    ro?.disconnect();
    window.clearTimeout(timer);
    ['wheel', 'touchstart', 'keydown'].forEach((t) => window.removeEventListener(t, stop));
  };
  const ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        jump();
        if (Math.abs(window.scrollY - y) < 2) stop();
      })
    : null;
  jump();
  if (Math.abs(window.scrollY - y) < 2) return () => undefined;
  ro?.observe(document.body);
  const timer = window.setTimeout(stop, 3000);
  ['wheel', 'touchstart', 'keydown'].forEach((t) => window.addEventListener(t, stop, { passive: true }));
  return stop;
};

/** Starts saving the position and restores a saved one for this route; returns the cleanup */
export const installRelaunchScroll = () => {
  const onHide = () => {
    if (document.visibilityState === 'hidden') save();
  };
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', onHide);
  const stop = restore();
  return () => {
    stop();
    window.removeEventListener('pagehide', save);
    document.removeEventListener('visibilitychange', onHide);
  };
};
