import { scrollToSection } from './scrollToSection';
/**
 * Opens the Season page at a year's standings (the Teams club wall's chip). The hash router keeps only its own params, so the
 * year and the scroll target ride in a module variable that SeasonTab reads on mount and clears.
 */
let jump: { year: string; at: 'standings' } | null = null;

export const openSeasonStandings = (year: string | number) => {
  jump = { year: String(year), at: 'standings' };
  if (window.location.hash !== '#season') window.location.hash = '#season';
  else window.dispatchEvent(new HashChangeEvent('hashchange'));
};
export const peekSeasonJump = () => jump;
export const clearSeasonJump = () => {
  jump = null;
};

/** Fired with a division ("NFC North"), a conference ("AFC") or "" when the standings board's filter changes from outside */
export const SEASON_DIV_EVENT = 'rv:season-div';
/** Reads the standings filter from the hash (#season?div=NFC%20North) */
export const hashDivision = (): string => {
  const h = window.location.hash;
  if (!/^#\/?season\b/i.test(h)) return '';
  return new URLSearchParams(h.split('?')[1] ?? '').get('div') ?? '';
};
/**
 * Opens the Season page's standings filtered to one division or conference (an ESPN story's "NFC North" link): the
 * hash carries it (#season?div=NFC%20North, linkable) and an event reaches a board that is already showing.
 */
export const openSeasonDivision = (div: string) => {
  const year = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('y');
  const hash = `#season?${year && /^#\/?season/i.test(window.location.hash) ? `y=${year}&` : ''}div=${encodeURIComponent(div)}`;
  if (window.location.hash !== hash) window.location.hash = hash;
  window.dispatchEvent(new CustomEvent(SEASON_DIV_EVENT, { detail: div }));
};

/**
 * The Season page's views (UX audit 4.6, option A, owner: "A"): Scores, Standings, Leaders, Playoffs, Power. The hash
 * carries the view (#season?v=standings, kept with ?y= and ?div=) and every link into a Season section goes through
 * goSeasonSection, which shows that section's view first and scrolls to it once it has drawn.
 */
export type SeasonPane = 'scores' | 'standings' | 'leaders' | 'playoffs' | 'power';
export const SEASON_PANES: readonly SeasonPane[] = ['scores', 'standings', 'leaders', 'playoffs', 'power'];
export const SEASON_PANE_EVENT = 'rv:season-pane';
const PANE_OF: Record<string, SeasonPane> = {
  scores: 'scores',
  'this-week': 'scores',
  pickem: 'scores',
  'season-standings': 'standings',
  'season-table': 'standings',
  'season-leaders': 'leaders',
  'season-bracket': 'playoffs',
  'season-race': 'playoffs',
  'season-power': 'power',
};
export const paneOfSection = (id: string): SeasonPane | undefined => PANE_OF[id];
/** The view in the hash (#season?v=leaders); a division filter means the standings */
export const hashPane = (): SeasonPane | null => {
  const h = window.location.hash;
  if (!/^#\/?season\b/i.test(h)) return null;
  const q = new URLSearchParams(h.split('?')[1] ?? '');
  const v = q.get('v') as SeasonPane | null;
  if (v && SEASON_PANES.includes(v)) return v;
  return q.get('div') ? 'standings' : null;
};
/** Writes the view into the hash in place (no history entry), keeping the page's other params */
export const writeHashPane = (pane: SeasonPane) => {
  const h = window.location.hash;
  if (!/^#\/?season\b/i.test(h)) return;
  const [path, query] = h.split('?');
  const q = new URLSearchParams(query ?? '');
  if (pane === 'scores') q.delete('v');
  else q.set('v', pane);
  const s = q.toString();
  const next = `${path}${s ? `?${s}` : ''}`;
  if (next !== h) window.history.replaceState(window.history.state, '', next);
};
/** Writes the picked year into the hash in place (no history entry), keeping ?v= and ?div=; the newest season drops it (UX audit 4.7) */
export const writeHashYear = (year: string, newest: string | null) => {
  const h = window.location.hash;
  const [path, query] = h.split('?');
  if (!/^#\/?season$/i.test(path)) return; // the Season page itself, not #season/club
  const q = new URLSearchParams(query ?? '');
  if (!year || year === newest) q.delete('y');
  else q.set('y', year);
  const s = q.toString();
  const next = `${path}${s ? `?${s}` : ''}`;
  if (next !== h) window.history.replaceState(window.history.state, '', next);
};
/** Shows the view that holds a Season section, then scrolls to the section once it is on the page (up to 3 s) */
export const goSeasonSection = (id: string, smooth = true) => {
  const pane = PANE_OF[id];
  if (pane) window.dispatchEvent(new CustomEvent(SEASON_PANE_EVENT, { detail: pane }));
  const t0 = performance.now();
  const tick = () => {
    const el = document.getElementById(id);
    if (el) return void window.setTimeout(() => scrollToSection(el, smooth), 40);
    if (performance.now() - t0 < 3000) window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
};

/**
 * A search answer ("passing leaders", "playoff picture"): the Season page on one view, optionally scrolled to a section
 * and with one stat group showing on the Leaders board. The hash carries the view; the group rides in a module variable
 * the board reads on mount, plus an event for a board that is already showing.
 */
export const SEASON_LEADER_GROUP_EVENT = 'rv:season-leader-group';
let pendingLeaderGroup: string | null = null;
export const takeLeaderGroup = () => {
  const g = pendingLeaderGroup;
  pendingLeaderGroup = null;
  return g;
};
export const openSeasonPane = (pane: SeasonPane, opts: { section?: string; group?: string } = {}) => {
  if (opts.group) {
    pendingLeaderGroup = opts.group;
    window.dispatchEvent(new CustomEvent(SEASON_LEADER_GROUP_EVENT, { detail: opts.group }));
  }
  const hash = pane === 'scores' ? '#season' : `#season?v=${pane}`;
  if (window.location.hash !== hash) window.location.hash = hash;
  window.dispatchEvent(new CustomEvent(SEASON_PANE_EVENT, { detail: pane }));
  if (opts.section) goSeasonSection(opts.section, true);
};
