/**
 * Keeps an open copy of the site on the newest build. A Home Screen app stays in memory for days and GitHub Pages lets
 * a browser reuse index.html for 10 minutes, so a phone kept running builds that had long been replaced (owner,
 * 2026-12-05: two screen recordings of a search fix showed the version from before it). On returning to the app,
 * and once a few seconds after it opens, the page asks for index.html past every cache and compares its entry script
 * with the one running; a different one means a new build, and the page reloads: at once on a return (the screen is
 * the one left), or after opening only while nothing has been touched yet (otherwise at the next return). Local data
 * (cards, settings) lives in storage and is untouched by a reload. Production builds only.
 *
 * The same goes for the data (owner, 2026-12-12: "this website needs to be as instant as possible"): the live job
 * redeploys new injuries, results and odds every few minutes without a new build, so the data manifest
 * (data/manifest.json, every data file's version) is compared too, and a changed one reloads the page the same way.
 */
const ENTRY = /assets\/index-[\w-]+\.js/;

const running = (): string | null => {
  for (const s of Array.from(document.scripts)) {
    const m = s.src.match(ENTRY);
    if (m) return m[0];
  }
  return null;
};

const latest = async (): Promise<string | null> => {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}index.html?fresh=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.text()).match(ENTRY)?.[0] ?? null;
  } catch {
    return null;
  }
};

const dataVersion = async (): Promise<string | null> => {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}data/manifest.json?fresh=${Date.now()}`, { cache: 'no-store' });
    return res.ok ? JSON.stringify(await res.json()) : null;
  } catch {
    return null;
  }
};

export const installFreshBuild = () => {
  if (!import.meta.env.PROD || typeof document === 'undefined') return;
  const mine = running();
  if (!mine) return;
  let touched = false;
  let checking = false;
  let hiddenAt = 0;
  // the data the page opened with (read straight away, so a deploy landing later counts as new)
  // (the manifest the page itself asked for in index.html's head, already on its way or in: no second request in the opening)
  const opened = (window as { __rvManifest?: Promise<unknown> }).__rvManifest;
  let data: Promise<string | null> = opened ? opened.then((m) => (m ? JSON.stringify(m) : null)).catch(() => null) : dataVersion();
  const check = async (reloadNow: () => boolean) => {
    if (checking) return;
    checking = true;
    const [next, was, now] = await Promise.all([latest(), data, dataVersion()]);
    checking = false;
    const newData = !!was && !!now && now !== was;
    if (((next && next !== mine) || newData) && reloadNow()) window.location.reload();
    else if (!was && now) data = Promise.resolve(now);
  };
  window.addEventListener('pointerdown', () => (touched = true), { capture: true, once: true, passive: true });
  window.setTimeout(() => void check(() => !touched), 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    // back after at least a few seconds away: reload straight away if there is a newer build
    else if (hiddenAt && Date.now() - hiddenAt > 4000) void check(() => document.visibilityState === 'visible');
  });
};
