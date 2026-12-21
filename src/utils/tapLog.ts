/*
 * Tap log (owner: "add the click tracking too both on desktop and mobile and we can rework to be as intuitive as
 * possible"). Records every tap or click and every page change on this device only: nothing is sent anywhere. One
 * capture-phase listener, a ring buffer of the last MAX events in localStorage (written when the page goes idle or
 * hidden), and summaries for the Tap log panel (More › Tap log on a phone; Option+T or ?taps on a desktop).
 */

export type TapEvent = {
  /** time, ms since epoch */
  t: number;
  /** tap or page change */
  k: 'tap' | 'nav';
  /** the route: location.hash without the leading # (query kept, trimmed) */
  r: string;
  /** what was tapped: its label (aria-label, title or text), for taps */
  l?: string;
  /** 1 when the tap landed on nothing interactive */
  d?: 1;
  /** viewport: p phone, d desktop */
  v?: 'p' | 'd';
};

const KEY = 'rv-taplog';
const MAX = 5000;
export const SESSION_GAP = 30 * 60 * 1000;
export const TAPLOG_OPEN = 'rv:taplog-open';

let buf: TapEvent[] | null = null;
let dirty = false;
let lastRoute = '';

const load = (): TapEvent[] => {
  if (buf) return buf;
  try {
    const raw = localStorage.getItem(KEY);
    buf = raw ? (JSON.parse(raw) as TapEvent[]) : [];
  } catch {
    buf = [];
  }
  return buf;
};

const save = () => {
  if (!dirty || !buf) return;
  dirty = false;
  try {
    localStorage.setItem(KEY, JSON.stringify(buf));
  } catch {
    // Storage full: keep the newer half
    buf = buf.slice(-Math.floor(MAX / 2));
    try { localStorage.setItem(KEY, JSON.stringify(buf)); } catch { /* give up quietly */ }
  }
};

let saveTimer = 0;
const scheduleSave = () => {
  if (saveTimer) return;
  const run = () => ((saveTimer = 0), save());
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  saveTimer = ric ? ric(run, { timeout: 4000 }) : window.setTimeout(run, 1500);
};

const push = (e: TapEvent) => {
  const b = load();
  b.push(e);
  if (b.length > MAX) b.splice(0, b.length - MAX);
  dirty = true;
  scheduleSave();
};

const route = () => (location.hash.replace(/^#/, '') || 'home').slice(0, 120);

const INTERACTIVE =
  'a[href],button,input,select,textarea,label,summary,[role="button"],[role="tab"],[role="link"],[role="option"],[role="menuitem"],[role="switch"],[role="checkbox"],[role="radio"],[tabindex]:not([tabindex="-1"]),[onclick],[data-target]';

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const labelOf = (el: Element): string => {
  const own = clean(el.getAttribute('aria-label')) || clean(el.getAttribute('title')) || clean((el as HTMLImageElement).alt);
  if (own) return own.slice(0, 60);
  const text = clean((el as HTMLElement).innerText);
  if (text) return text.slice(0, 60);
  const img = el.querySelector('img[alt],[aria-label]');
  if (img) return (clean(img.getAttribute('alt')) || clean(img.getAttribute('aria-label'))).slice(0, 60);
  return `<${el.tagName.toLowerCase()}>`;
};

/** A missed tap's label: the element's own words, else the section it fell in */
const deadLabel = (el: Element): string => {
  const own = clean([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
  if (own) return own.slice(0, 60);
  const sec = el.closest('section,[aria-label],article,header,nav,footer');
  const head = sec && (clean(sec.getAttribute('aria-label')) || clean(sec.querySelector('h1,h2,h3')?.textContent));
  return head ? `${head.slice(0, 50)} (blank space)` : `<${el.tagName.toLowerCase()}>`;
};

const checkRoute = () => {
  const r = route();
  if (r === lastRoute) return;
  lastRoute = r;
  push({ t: Date.now(), k: 'nav', r });
};

const onTap = (ev: MouseEvent) => {
  const target = ev.target as Element | null;
  if (!target || !(target instanceof Element)) return;
  if (target.closest('[data-taplog-skip]')) return;
  // A page change the tap's predecessor made through replaceState (no hashchange) still counts before this tap
  checkRoute();
  const hit = target.closest(INTERACTIVE);
  let dead = !hit;
  if (dead) {
    // React handlers on plain elements: a pointer cursor up the chain means it was meant to be tapped
    for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).cursor === 'pointer') { dead = false; break; }
    }
  }
  push({
    t: Date.now(),
    k: 'tap',
    r: route(),
    l: dead ? deadLabel(target) : labelOf(hit ?? target),
    v: matchMedia('(max-width: 639px)').matches ? 'p' : 'd',
    ...(dead ? { d: 1 as const } : {}),
  });
  // The tap's own page change shows up a moment later
  window.setTimeout(checkRoute, 350);
};

let installed = false;
export const installTapLog = () => {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  lastRoute = route();
  push({ t: Date.now(), k: 'nav', r: lastRoute });
  document.addEventListener('click', onTap, { capture: true, passive: true });
  window.addEventListener('hashchange', checkRoute);
  window.addEventListener('popstate', checkRoute);
  // In-app routes that change the address with pushState/replaceState (no hashchange)
  for (const m of ['pushState', 'replaceState'] as const) {
    const orig = history[m].bind(history);
    history[m] = (...a: Parameters<History['pushState']>) => {
      orig(...a);
      queueMicrotask(checkRoute);
    };
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  window.addEventListener('pagehide', save);
  // Desktop door: Option+T, or ?taps in the address
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.code === 'KeyT' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      window.dispatchEvent(new Event(TAPLOG_OPEN));
    }
  });
  if (new URLSearchParams(location.search).has('taps')) window.setTimeout(() => window.dispatchEvent(new Event(TAPLOG_OPEN)), 800);
};

export const openTapLog = () => window.dispatchEvent(new Event(TAPLOG_OPEN));

export const tapEvents = (): TapEvent[] => (save(), [...load()]);

export const clearTapLog = () => {
  buf = [];
  dirty = true;
  save();
  lastRoute = '';
  checkRoute();
};

/* ---------- summaries ---------- */

/** The page part of a route: "stats/deepdive?p=QB:Name" → "stats/deepdive" */
export const pageOf = (r: string) => r.split('?')[0] || 'home';

export type TapSummary = {
  taps: number;
  sessions: number;
  days: number;
  /** most-tapped controls: page › label */
  top: { page: string; label: string; n: number }[];
  /** taps on nothing interactive */
  dead: { page: string; label: string; n: number }[];
  /** 3+ taps within a second on one page */
  rage: { page: string; label: string; n: number }[];
  /** per page: visits, taps from the session's start to the first arrival (median), quick bounces (left within 4 s) */
  pages: { page: string; visits: number; reach: number | null; bounces: number; tapsHere: number }[];
};

const median = (a: number[]) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

const bump = (m: Map<string, { page: string; label: string; n: number }>, page: string, label: string) => {
  const k = `${page}\u0000${label}`;
  const cur = m.get(k);
  if (cur) cur.n++;
  else m.set(k, { page, label, n: 1 });
};

const ranked = (m: Map<string, { page: string; label: string; n: number }>, n: number) =>
  [...m.values()].sort((a, b) => b.n - a.n).slice(0, n);

export const summarize = (events: TapEvent[], view?: 'p' | 'd'): TapSummary => {
  const top = new Map<string, { page: string; label: string; n: number }>();
  const dead = new Map<string, { page: string; label: string; n: number }>();
  const rage = new Map<string, { page: string; label: string; n: number }>();
  const pages = new Map<string, { visits: number; reach: number[]; bounces: number; tapsHere: number }>();
  const pg = (p: string) => {
    let x = pages.get(p);
    if (!x) pages.set(p, (x = { visits: 0, reach: [], bounces: 0, tapsHere: 0 }));
    return x;
  };
  const days = new Set<string>();
  let sessions = 0;
  let taps = 0;
  let prevT = 0;
  let sessTaps = 0;
  let seen = new Set<string>();
  let lastNav: { page: string; t: number } | null = null;
  let recent: TapEvent[] = [];
  let rageMarked = 0;

  for (const e of events) {
    if (!prevT || e.t - prevT > SESSION_GAP) {
      sessions++;
      sessTaps = 0;
      seen = new Set();
      lastNav = null;
      recent = [];
    }
    prevT = e.t;
    days.add(new Date(e.t).toDateString());
    const page = pageOf(e.r);
    if (e.k === 'nav') {
      if (lastNav && lastNav.page !== page && e.t - lastNav.t > 400 && e.t - lastNav.t < 4000) pg(lastNav.page).bounces++;
      if (!lastNav || lastNav.page !== page) {
        const p = pg(page);
        p.visits++;
        if (!seen.has(page)) {
          seen.add(page);
          p.reach.push(sessTaps);
        }
      }
      lastNav = { page, t: e.t };
      continue;
    }
    if (view && e.v && e.v !== view) continue;
    taps++;
    sessTaps++;
    pg(page).tapsHere++;
    const label = e.l ?? '?';
    bump(top, page, label);
    if (e.d) bump(dead, page, label);
    recent = recent.filter((x) => e.t - x.t < 1000 && pageOf(x.r) === page);
    recent.push(e);
    if (recent.length >= 3 && e.t - rageMarked > 1000) {
      bump(rage, page, label);
      rageMarked = e.t;
    }
  }

  return {
    taps,
    sessions,
    days: days.size,
    top: ranked(top, 15),
    dead: ranked(dead, 10),
    rage: ranked(rage, 10),
    pages: [...pages.entries()]
      .map(([page, p]) => ({ page, visits: p.visits, reach: median(p.reach), bounces: p.bounces, tapsHere: p.tapsHere }))
      .sort((a, b) => b.visits - a.visits)
      .slice(0, 20),
  };
};
