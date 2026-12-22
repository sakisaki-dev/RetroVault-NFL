// Retro Vault NFL widget for Scriptable (iOS): follows one club (the Vikings) through the NFL season. One script, every
// size (config.widgetFamily): large, medium, small and the lock screen's inline, circular and rectangular. It decides
// what to show each time it runs:
//
//   1  the club's game is live        the live game (score bug, drive, field, leaders, team stats, win chance), read from
//                                     ESPN's public scoreboard and the game's summary
//   2  any other game is live         one game: the same view for it; several: the score ticker (1b) with all of them
//   3  Sunday with games on           the slate (large) or the score ticker (medium, small)
//   4  within 12 hours after the game the final with its stars and the playoff odds change
//   5  the day before                 the preview: the opponent, kickoff, win chance
//   6  weekdays                       a rotating between-games view: the club card, the playoff race, the MVP race
//   7  the offseason                  the season in the books
//
// Data: widget.json and its sprites and art (rebuilt daily on GitHub Actions in the repo below; widget/scripts/widget_data.py
// is the local copy), live scores from ESPN. Both are cached, so it still draws offline.
//
// Refresh (refreshAfterDate): every 5 minutes while any game is live, at kickoff
// (waking up exactly then) before a game, once in the morning on weekdays. iOS treats the date as a hint, so a phone in
// Low Power Mode can run it late; five minutes is the best a widget can do.
//
// Tap: the widget's Parameter field. Empty = open the site (SITE). A Shortcut's name = run it. A URL = open it. The
// live views use the pixel score bug; the word `classic` in the Parameter brings back the old layout (`bug` is the default); `classic` pins the
// first one; otherwise they alternate.

// ---------- where the data lives ----------
// One public repo, github.com/sakisaki-dev/RetroVault-NFL (the NFL edition's site). widget.json is rebuilt every morning
// by a GitHub Actions workflow there (nfl-widget-daily.yml; nothing runs on a Mac) and kept on the `widget-data` branch;
// the sprites and art are the site's own public/data/nfl/ files on `main`. Read from raw.githubusercontent.com first,
// then the same files on GitHub Pages (widget.json at /widget/widget.json), then the last cached copy: no key, no API
// rate limit. LAN_BASE is an optional override for testing: `npm run nfl:dev` serves public/ at :4174 on the LAN, e.g.
// 'http://192.168.1.243:4174/'.
const REPO = 'sakisaki-dev/RetroVault-NFL';
const PAGES = 'https://sakisaki-dev.github.io/RetroVault-NFL/';
const LAN_BASE = '';
// Tap with no Parameter: the NFL edition's public site
const SITE = 'https://sakisaki-dev.github.io/RetroVault-NFL/';
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/football/nfl/';
// Kept for the offline screen's wording: the repo is public, so a key is never needed
const TOKEN = 'public';
// widget.json names files by their site path ('data/nfl/widget-sprites/x.png'). Where one of our files can be fetched, in
// order: raw GitHub, then Pages. widget.json itself is the one file that lives on the widget-data branch.
const FEED = 'data/nfl/widget.json';
function dataUrls(path) {
  if (LAN_BASE) return [LAN_BASE + path];
  if (path === FEED) return [`https://raw.githubusercontent.com/${REPO}/widget-data/widget.json`, PAGES + 'widget/widget.json'];
  return [`https://raw.githubusercontent.com/${REPO}/main/public/${path}`, PAGES + path];
}

// ---------- look ----------
const HEX = {
  night: '#070b16', night2: '#10162b', panel: '#111627', panel2: '#1a2137', line: '#2a3352', gold: '#ffd84a',
  goldHi: '#ffe58a', goldDeep: '#b8741a', chalk: '#eef1f8', dim: '#98a2bf', live: '#ff4545', up: '#26d980', amber: '#ffb347',
};
const C = Object.fromEntries(Object.entries(HEX).map(([k, v]) => [k, new Color(v)]));
const dispI = (s) => new Font('AvenirNextCondensed-HeavyItalic', s); // the scores (Barlow Condensed italic)
const disp = (s) => new Font('AvenirNextCondensed-Heavy', s);
const bodyF = (s) => Font.mediumSystemFont(s);
const boldF = (s) => Font.boldSystemFont(s);
const semiF = (s) => Font.semiboldSystemFont(s);

// nflverse abbreviation: [nickname, primary, secondary, ESPN logo slug, ESPN abbreviation]
const TEAMS = {
  ARI: ['Cardinals', '#97233F', '#000000', 'ari', 'ARI'], ATL: ['Falcons', '#A71930', '#000000', 'atl', 'ATL'],
  BAL: ['Ravens', '#241773', '#9E7C0C', 'bal', 'BAL'], BUF: ['Bills', '#00338D', '#C60C30', 'buf', 'BUF'],
  CAR: ['Panthers', '#101820', '#0085CA', 'car', 'CAR'], CHI: ['Bears', '#0B162A', '#C83803', 'chi', 'CHI'],
  CIN: ['Bengals', '#FB4F14', '#111111', 'cin', 'CIN'], CLE: ['Browns', '#311D00', '#FF3C00', 'cle', 'CLE'],
  DAL: ['Cowboys', '#869397', '#003594', 'dal', 'DAL'], DEN: ['Broncos', '#FB4F14', '#002244', 'den', 'DEN'],
  DET: ['Lions', '#0076B6', '#B0B7BC', 'det', 'DET'], GB: ['Packers', '#203731', '#FFB612', 'gb', 'GB'],
  HOU: ['Texans', '#03202F', '#A71930', 'hou', 'HOU'], IND: ['Colts', '#002C5F', '#A2AAAD', 'ind', 'IND'],
  JAX: ['Jaguars', '#006778', '#D7A22A', 'jax', 'JAX'], KC: ['Chiefs', '#E31837', '#FFB81C', 'kc', 'KC'],
  LAC: ['Chargers', '#0080C6', '#FFC20E', 'lac', 'LAC'], LAR: ['Rams', '#FFD100', '#003594', 'lar', 'LAR'],
  LV: ['Raiders', '#A5ACAF', '#000000', 'lv', 'LV'], MIA: ['Dolphins', '#008E97', '#FC4C02', 'mia', 'MIA'],
  MIN: ['Vikings', '#4F2683', '#FFC62F', 'min', 'MIN'], NE: ['Patriots', '#002244', '#C60C30', 'ne', 'NE'],
  NO: ['Saints', '#D3BC8D', '#101820', 'no', 'NO'], NYG: ['Giants', '#0B2265', '#A71930', 'nyg', 'NYG'],
  NYJ: ['Jets', '#125740', '#FFFFFF', 'nyj', 'NYJ'], PHI: ['Eagles', '#004C54', '#A5ACAF', 'phi', 'PHI'],
  PIT: ['Steelers', '#FFB612', '#101820', 'pit', 'PIT'], SEA: ['Seahawks', '#4C8C2B', '#002244', 'sea', 'SEA'],
  SF: ['49ers', '#AA0000', '#B3995D', 'sf', 'SF'], TB: ['Buccaneers', '#D50A0A', '#34302B', 'tb', 'TB'],
  TEN: ['Titans', '#4B92DB', '#0C2340', 'ten', 'TEN'], WAS: ['Commanders', '#5A1414', '#FFB612', 'wsh', 'WSH'],
};
const ESPN_ABBR = { WSH: 'WAS', LA: 'LAR', JAC: 'JAX', OAK: 'LV' }; // ESPN's abbreviation -> nflverse's
const abbrOf = (a) => ESPN_ABBR[a] || a;
const tm = (a) => TEAMS[a] || ['', '#2a3352', '#ffd84a', 'nfl', a];
const primary = (a) => tm(a)[1];
const secondary = (a) => tm(a)[2];
// A club colour made legible against dark panels
const lumOf = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
// Club colour for strips and bars on dark panels: the primary, or the secondary when the primary is nearly black/navy
const stripColor = (a) => (lumOf(primary(a)) < 0.03 ? secondary(a) : primary(a));
// A club colour for text and thin lines on dark panels: lifted toward white when it is too dark to read
const inkOf = (a) => { const c = stripColor(a); return lumOf(c) < 0.12 ? mixHex(c, '#ffffff', lumOf(c) < 0.05 ? 0.55 : 0.4) : c; };
const stripEdge = (a) => (stripColor(a) === primary(a) ? secondary(a) : primary(a));

// ---------- family, size, time ----------
const FORCE = (typeof RV_FORCE !== 'undefined' && RV_FORCE) || {}; // harness only: {mode, style, lock}
const FAMILY = (typeof RV_FAMILY !== 'undefined' && RV_FAMILY) || config.widgetFamily || 'large';
const PARAM = String((typeof args !== 'undefined' && args && args.widgetParameter) || (typeof RV_PARAM !== 'undefined' && RV_PARAM) || '').trim();
const NOW = typeof RV_NOW !== 'undefined' && RV_NOW ? new Date(RV_NOW) : new Date();
const NOWMS = NOW.getTime();
const SCALE = (() => { try { return Device.screenScale() || 3; } catch (e) { return 3; } })();
const WIDGET_SIZES = {
  '430x932': [170, 364, 382], '428x926': [170, 364, 382], '414x896': [169, 360, 379], '414x736': [159, 348, 357],
  '393x852': [158, 338, 354], '390x844': [158, 338, 354], '375x812': [155, 329, 345], '375x667': [148, 321, 324],
  '320x568': [141, 292, 311],
  // iPhone 16 Pro and 16 Pro Max: Apple lists no sizes. A picture larger than the real widget is refused by iOS (the
  // widget goes black); a smaller one is stretched to fit, so these err small.
  '402x874': [158, 338, 354], '440x956': [170, 364, 382],
};
function widgetSize(family) {
  let row;
  try {
    const s = Device.screenSize();
    const w = Math.round(Math.min(s.width, s.height)), h = Math.round(Math.max(s.width, s.height));
    row = WIDGET_SIZES[`${w}x${h}`] || (Device.isPad() ? [158, 338, 354] : [Math.floor(w * 0.39), Math.floor(w * 0.84), Math.floor(w * 0.88)]);
  } catch (e) { row = [158, 338, 354]; }
  const [sm, wide, tall] = row;
  return family === 'small' ? { w: sm, h: sm } : family === 'medium' ? { w: wide, h: sm } : { w: wide, h: tall };
}
const tap = (url) => {
  const p = PARAM.replace(/\bscreen:[a-z]+/gi, '').replace(/\b(bug|classic|board|news|old)\b/gi, '').trim();
  if (!p) return url;
  if (/^http/i.test(p) || p.includes('://')) return p;
  return 'shortcuts://run-shortcut?name=' + encodeURIComponent(p);
};
const mod = (a, n) => ((a % n) + n) % n;
const arr = (x) => (Array.isArray(x) ? x : []);
const pct = (p) => (p == null ? '' : p >= 0.995 ? '>99%' : p < 0.005 && p > 0 ? '<1%' : Math.round(p * 100) + '%');
const MIN = 60e3, HOUR = 3600e3;
const dayNum = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const TODAY = dayNum(NOW);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clockText = (d) => { const h = d.getHours(), m = d.getMinutes(); return `${h % 12 || 12}:${String(m).padStart(2, '0')}`; };
const clockAmPm = (d) => `${clockText(d)} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
const kickShort = (iso) => { const d = new Date(iso); return `${DAYS[d.getDay()]} ${clockText(d)}`; };
const kickText = (iso) => { const d = new Date(iso); return `${DAYS[d.getDay()]} ${clockText(d)} ${d.getHours() < 12 ? 'AM' : 'PM'}`; };
function untilText(ms) {
  const m = Math.max(0, Math.round(ms / MIN));
  if (m >= 2880) return `${Math.floor(m / 1440)}d ${Math.round((m % 1440) / 60)}h`;
  if (m >= 1440) return `1d ${Math.round((m - 1440) / 60)}h`;
  if (m >= 90) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}m`;
}

// ---------- files, cache, requests ----------
const fm = FileManager.local();
// Run log (owner: the Home Screen widget shows black): each step of a run, appended to rv-nfl-widget-log.txt in
// Scriptable's iCloud folder so it can be read from the Mac. Last 200 lines kept; never throws.
const RV_T0 = Date.now();
function rvlog(msg) {
  if (typeof RV_FAMILY !== 'undefined') return; // not in the test harness
  try {
    const ic = FileManager.iCloud();
    const p = ic.joinPath(ic.documentsDirectory(), 'rv-nfl-widget-log.txt');
    let old = '';
    try { if (ic.fileExists(p)) old = ic.readString(p) || ''; } catch (e) { /* not downloaded yet: start fresh */ }
    const line = `${new Date().toISOString()} +${Date.now() - RV_T0}ms [${config.runsInWidget ? 'widget' : 'app'} ${config.widgetFamily || '-'}] ${msg}`;
    ic.writeString(p, (old.split('\n').filter(Boolean).slice(-199).concat(line)).join('\n') + '\n');
  } catch (e) { /* logging must never break the widget */ }
}
rvlog('start v4');
const cacheDir = fm.joinPath(fm.cacheDirectory(), 'rv-nfl');
if (!fm.fileExists(cacheDir)) fm.createDirectory(cacheDir, true);
const safe = (s) => s.replace(/[^a-z0-9.]+/gi, '_').slice(-120);
const cachePath = (k) => fm.joinPath(cacheDir, safe(k));
const ageOf = (p) => { try { return NOWMS - fm.modificationDate(p).getTime(); } catch (e) { return Infinity; } };
// src: a URL (ESPN) or {path} (our data: raw GitHub, then Pages). Returns the Requests to try in order.
let REQ_TIMEOUT = 10; // seconds a request may take; the Vault view shortens it so a slow network falls back to the cache
function makeRequests(src, timeout) {
  return (typeof src === 'string' ? [src] : dataUrls(src.path)).map((u) => {
    const r = new Request(u);
    r.timeoutInterval = timeout || REQ_TIMEOUT;
    return r;
  });
}
// JSON from the network, else the last good copy. maxAge (ms): a cached copy younger than that skips the network.
async function getJson(src, key, maxAge = 0) {
  const p = cachePath(key);
  if (maxAge && fm.fileExists(p) && ageOf(p) < maxAge) {
    try { return JSON.parse(fm.readString(p)); } catch (e) { /* refetch */ }
  }
  for (const r of makeRequests(src)) {
    try {
      const text = await r.loadString();
      if (r.response && r.response.statusCode >= 400) throw new Error('http');
      if (/^\s*</.test(text)) throw new Error('html');
      const data = JSON.parse(text);
      try { fm.writeString(p, text); } catch (e) { /* best effort */ }
      return data;
    } catch (e) { /* the next source */ }
  }
  if (fm.fileExists(p)) { try { return JSON.parse(fm.readString(p)); } catch (e2) { /* none */ } }
  return null;
}
const IMGS = {};
// An image from the network, kept in the cache (fresh for maxAge ms), else the stale copy, else null
async function getImage(src, key, maxAge = 864e5, minWidth = 8) {
  if (key in IMGS) return IMGS[key];
  const p = cachePath(key);
  let img = null;
  if (fm.fileExists(p) && ageOf(p) < maxAge) { try { img = fm.readImage(p); } catch (e) { img = null; } }
  if (!img) {
    for (const r of makeRequests(src, 8)) {
      try {
        const got = await r.loadImage();
        if (got && got.size && got.size.width >= minWidth) { img = got; try { fm.writeImage(p, got); } catch (e) { /* best effort */ } break; }
      } catch (e) { /* the next source, else offline */ }
    }
  }
  if (!img && fm.fileExists(p)) { try { img = fm.readImage(p); } catch (e) { img = null; } }
  return (IMGS[key] = img);
}
const dataImage = (path) => (path ? getImage({ path }, 'd-' + path, 7 * 864e5, 4) : Promise.resolve(null));
async function logoImage(abbr) {
  const slug = tm(abbr)[3];
  return getImage(`https://a.espncdn.com/combiner/i?img=/i/teamlogos/nfl/500-dark/${slug}.png&h=120&w=120`, `logo-${slug}.png`, 30 * 864e5);
}

// ---------- drawing primitives ----------
const rgba = (hex, a) => new Color(hex, a == null ? 1 : a);
function mixHex(a, b, t) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * Math.max(0, Math.min(1, t))).toString(16).padStart(2, '0')).join('');
}
function newCtx(w, h) {
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  return dc;
}
function fillRounded(dc, x, y, w, h, r, color) {
  const p = new Path();
  p.addRoundedRect(new Rect(x, y, w, h), r, r);
  dc.addPath(p);
  dc.setFillColor(color);
  dc.fillPath();
}
function strokeRounded(dc, x, y, w, h, r, lw, color) {
  const p = new Path();
  p.addRoundedRect(new Rect(x, y, w, h), r, r);
  dc.addPath(p);
  dc.setStrokeColor(color);
  dc.setLineWidth(lw);
  dc.strokePath();
}
const R = (dc, x, y, w, h, color) => { dc.setFillColor(color); dc.fillRect(new Rect(x, y, w, h)); };
function glow(dc, cx, cy, rx, ry, hex, peak) {
  const n = 14;
  for (let i = 0; i < n; i++) {
    const k = 1 - i / n;
    dc.setFillColor(rgba(hex, peak / n));
    dc.fillEllipse(new Rect(cx - rx * k, cy - ry * k, 2 * rx * k, 2 * ry * k));
  }
}
function fillVertical(dc, x, y, w, h, top, bottom, bands = 40, alpha = 1) {
  for (let i = 0; i < bands; i++) {
    dc.setFillColor(rgba(mixHex(top, bottom, i / (bands - 1)), alpha));
    dc.fillRect(new Rect(x, y + (h * i) / bands, w, h / bands + 0.6));
  }
}
// Text in a box (DrawContext text does not wrap or shrink: the caller measures). y is the top of the line box.
function T(dc, s, x, y, w, size, opts = {}) {
  dc.setFont(opts.font || bodyF(size));
  dc.setTextColor(opts.color || C.chalk);
  if (opts.align === 'center') dc.setTextAlignedCenter();
  else if (opts.align === 'right') dc.setTextAlignedRight();
  else dc.setTextAlignedLeft();
  dc.drawTextInRect(String(s), new Rect(x, y, w, opts.h || Math.ceil(size * 1.3)));
}
// Width estimates (points) of a string at a size: condensed display fonts ~0.43 em a character, system ~0.55
const estW = (s, size, kind = 'sys') => String(s).length * size * (kind === 'cond' ? 0.54 : 0.55);
function fitSize(s, maxW, size, kind = 'sys', min = 7) {
  let z = size;
  while (z > min && estW(s, z, kind) > maxW) z -= 0.5;
  return z;
}
function clip(s, maxW, size, kind = 'sys') {
  const per = size * (kind === 'cond' ? 0.54 : 0.55);
  const n = Math.max(3, Math.floor(maxW / per));
  s = String(s);
  return s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…';
}

// ---------- pixel text (5-row font after Silkscreen) ----------
const GLYPHS = {
  A: ['.##.', '#..#', '####', '#..#', '#..#'], B: ['###.', '#..#', '###.', '#..#', '###.'], C: ['.###', '#...', '#...', '#...', '.###'],
  D: ['###.', '#..#', '#..#', '#..#', '###.'], E: ['####', '#...', '###.', '#...', '####'], F: ['####', '#...', '###.', '#...', '#...'],
  G: ['.###', '#...', '#.##', '#..#', '.###'], H: ['#..#', '#..#', '####', '#..#', '#..#'], I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..##', '...#', '...#', '#..#', '.##.'], K: ['#..#', '#.#.', '##..', '#.#.', '#..#'], L: ['#...', '#...', '#...', '#...', '####'],
  M: ['#...#', '##.##', '#.#.#', '#...#', '#...#'], N: ['#..#', '##.#', '#.##', '#..#', '#..#'], O: ['.##.', '#..#', '#..#', '#..#', '.##.'],
  P: ['###.', '#..#', '###.', '#...', '#...'], Q: ['.##.', '#..#', '#..#', '#.#.', '.#.#'], R: ['###.', '#..#', '###.', '#.#.', '#..#'],
  S: ['.###', '#...', '.##.', '...#', '###.'], T: ['#####', '..#..', '..#..', '..#..', '..#..'], U: ['#..#', '#..#', '#..#', '#..#', '.##.'],
  V: ['#...#', '#...#', '.#.#.', '.#.#.', '..#..'], W: ['#...#', '#...#', '#.#.#', '##.##', '#...#'], X: ['#..#', '#..#', '.##.', '#..#', '#..#'],
  Y: ['#...#', '.#.#.', '..#..', '..#..', '..#..'], Z: ['####', '..#.', '.#..', '#...', '####'],
  0: ['.##.', '#.##', '##.#', '#..#', '.##.'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['###.', '...#', '.##.', '#...', '####'],
  3: ['###.', '...#', '.##.', '...#', '###.'], 4: ['#..#', '#..#', '####', '...#', '...#'], 5: ['####', '#...', '###.', '...#', '###.'],
  6: ['.##.', '#...', '###.', '#..#', '.##.'], 7: ['####', '...#', '..#.', '.#..', '.#..'], 8: ['.##.', '#..#', '.##.', '#..#', '.##.'],
  9: ['.##.', '#..#', '.###', '...#', '.##.'], ' ': ['..', '..', '..', '..', '..'], '·': ['.', '.', '#', '.', '.'],
  ':': ['.', '#', '.', '#', '.'], '-': ['...', '...', '###', '...', '...'], '+': ['...', '.#.', '###', '.#.', '...'],
  '%': ['#..#', '...#', '..#.', '.#..', '#..#'], '/': ['...#', '..#.', '.#..', '#...', '....'], '.': ['.', '.', '.', '.', '#'],
  '!': ['#', '#', '#', '.', '#'], '&': ['.#..', '#.#.', '.#.#', '#.#.', '.#.#'], '@': ['.###.', '#.#.#', '#.###', '#....', '.###.'],
  '#': ['#.#', '###', '#.#', '###', '#.#'], '$': ['.###', '##..', '.##.', '..##', '###.'], '?': ['###.', '...#', '.##.', '....', '.#..'],
  ',': ['..', '..', '..', '.#', '#.'], '’': ['#', '#', '.', '.', '.'], '↓': ['..#..', '..#..', '#.#.#', '.###.', '..#..'], '≡': ['###', '...', '###', '...', '###'],
};
const glyphW = (ch) => (GLYPHS[ch] || GLYPHS[' '])[0].length;
const pixW = (s) => [...String(s).toUpperCase()].reduce((n, ch) => n + glyphW(ch) + 1, 0) - 1;
// Pixel text drawn into a context at (x, y): px = points per art pixel. Returns the width drawn.
function pix(dc, s, x, y, px, hex, shadow) {
  let cx = 0;
  for (const ch of String(s).toUpperCase()) {
    const g = GLYPHS[ch] || GLYPHS[' '];
    g.forEach((row, ry) => [...row].forEach((c, rx) => {
      if (c !== '#') return;
      if (shadow) R(dc, x + (cx + rx) * px + px * 0.6, y + ry * px + px * 0.6, px, px, rgba('#000000', 0.55));
    }));
    g.forEach((row, ry) => [...row].forEach((c, rx) => {
      if (c === '#') R(dc, x + (cx + rx) * px, y + ry * px, px, px, new Color(hex));
    }));
    cx += g[0].length + 1;
  }
  return (cx - 1) * px;
}
const PX = Math.max(1, Math.round(1.34 * SCALE)) / SCALE; // a pixel-font pixel on device pixels
const pixRight = (dc, s, xr, y, px, hex, shadow) => pix(dc, s, xr - pixW(s) * px, y, px, hex, shadow);
const pixCenter = (dc, s, xc, y, px, hex, shadow) => pix(dc, s, xc - (pixW(s) * px) / 2, y, px, hex, shadow);

// ---------- images in a context ----------
// Draw one sprite with its centre line at x and the bottom of its feet at y (points). k device pixels per game pixel;
// the files are 6x, so k of 2, 3 or 6 draws every game pixel whole.
function drawSprite(dc, img, x, y, k) {
  if (!img) return;
  const u = k / SCALE;
  const snap = (v) => Math.round(v * SCALE) / SCALE;
  dc.drawImageInRect(img, new Rect(snap(x - 32 * u), snap(y - 59 * u), 64 * u, 64 * u));
}
// A rectangle of an image as a new image (DrawContext clips to its bounds)
function cropImage(img, sx, sy, sw, sh, drawW, drawH, outW, outH) {
  const dc = newCtx(outW, outH);
  dc.drawImageInRect(img, new Rect(-sx, -sy, drawW, drawH));
  return dc.getImage();
}
// A player's head and shoulders in a rounded tile in his club's colours (the site's bust)
function bustImage(sprite, size, abbr, ring) {
  const dc = newCtx(size, size);
  const c1 = stripColor(abbr), c2 = stripEdge(abbr);
  // Scriptable can't clip an image to a rounded shape, so the corners stay tight and the figure is inset inside them
  // (owner: the sprites "overflow the rounded square borders in a very odd way")
  const r = size * 0.14, inset = Math.max(2, size * 0.08);
  fillRounded(dc, 0, 0, size, size, r, new Color(c1));
  fillVertical(dc, 0, size * 0.55, size, size * 0.45, c1, mixHex(c1, '#000000', 0.45), 12, 0.55);
  if (sprite) {
    const s = (size - 2 * inset) / 32; // game pixels 16..48 x 3..35, shoulders inside the corners, head clear of the top
    dc.drawImageInRect(sprite, new Rect(inset - 16 * s, size - inset * 0.5 - 35 * s, 64 * s, 64 * s));
  }
  strokeRounded(dc, 0.75, 0.75, size - 1.5, size - 1.5, r, 1.5, new Color(ring || c2));
  return dc.getImage();
}
// A club-colour name strip (the site's player names)
function nameStrip(dc, text, x, y, abbr, size = 13, align = 'left', maxW = 120) {
  const t = clip(text.toUpperCase(), maxW - 12, size, 'cond');
  const w = Math.min(maxW, estW(t, size, 'cond') + 12);
  const bx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  fillRounded(dc, bx, y, w, size + 5, 4, new Color(stripColor(abbr)));
  fillRounded(dc, bx + 1, y + size + 2.5, w - 2, 1.5, 0.75, new Color(stripEdge(abbr)));
  T(dc, t, bx, y + 1.5, w, size, { font: dispI(size), color: Color.white(), align: 'center' });
  return { x: bx, w };
}
// Whole-device-pixel drawing of a pre-scaled art piece at k device pixels per art pixel; (x, y) its top-left corner
function drawArt(dc, img, x, y, artW, artH, k) {
  if (!img) return;
  const u = k / SCALE;
  dc.drawImageInRect(img, new Rect(Math.round(x * SCALE) / SCALE, Math.round(y * SCALE) / SCALE, artW * u, artH * u));
}

// ---------- widget shell: the one gold gradient rim, the club colours behind ----------
function roundedPoints(x, y, w, h, r, step) {
  const pts = [];
  const arc = (cx, cy, a0) => {
    const n = Math.max(4, Math.ceil((Math.PI / 2) * r / step));
    for (let i = 0; i <= n; i++) { const a = a0 + (Math.PI / 2) * (i / n); pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  };
  const line = (x1, y1, x2, y2) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step));
    for (let i = 1; i < n; i++) pts.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  };
  arc(x + r, y + r, Math.PI); line(x + r, y, x + w - r, y);
  arc(x + w - r, y + r, -Math.PI / 2); line(x + w, y + r, x + w, y + h - r);
  arc(x + w - r, y + h - r, 0); line(x + w - r, y + h, x + r, y + h);
  arc(x + r, y + h - r, Math.PI / 2); line(x, y + h - r, x, y + r);
  return pts;
}
function strokeGoldRim(dc, x, y, w, h, r, lw) {
  const pts = roundedPoints(x, y, w, h, r, 2);
  const shade = (px, py) => {
    const t = ((px - x) / w + (py - y) / h) / 2;
    const hex = t < 0.3 ? mixHex(HEX.goldHi, HEX.gold, t / 0.3) : mixHex(HEX.gold, HEX.goldDeep, (t - 0.3) / 0.7);
    const a = t < 0.35 ? 0.95 : 0.95 - (t - 0.35) * 1.05;
    return [hex, Math.max(0.2, Math.min(1, a))];
  };
  dc.setLineWidth(lw);
  let path = null, cur = null;
  const flush = () => { if (path) { dc.addPath(path); dc.setStrokeColor(rgba(cur[0], cur[1])); dc.strokePath(); } };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const s = shade(a[0], a[1]);
    const q = [s[0], Math.round(s[1] * 20) / 20];
    if (!cur || q[0] !== cur[0] || q[1] !== cur[1]) { flush(); path = new Path(); path.move(new Point(a[0], a[1])); cur = q; }
    path.addLine(new Point(b[0], b[1]));
  }
  flush();
}
const RIM_INSET = 3, RIM_W = 1.7, RIM_R = 19;
const PAD = { side: 14, top: 14, bottom: 12 };
// kinds: 'duo' (the two clubs split on a diagonal), 'solo' (one club), 'league' (night with colour corners), 'night'
let BGFN = () => '#0b1020'; // the colour behind any point of the widget (to patch rounded corners over it)
function backgroundCtx(w, h, kind, a, b, logos) {
  const dc = newCtx(w, h);
  const A = primary(a || 'MIN'), B = b ? primary(b) : secondary(a || 'MIN');
  const base = '#0b1020';
  if (kind === 'duo') {
    const mixA = mixHex(base, stripColor(a), 0.42), mixB = mixHex(base, stripColor(b), 0.46);
    BGFN = (x, y) => (x < w * (0.62 - 0.24 * (y / h)) ? mixA : mixB);
    R(dc, 0, 0, w, h, new Color(mixB));
    // the diagonal: A's side is everything left of the line from (0.62w, 0) to (0.38w, h)
    const n = Math.ceil(h);
    for (let i = 0; i < n; i++) {
      const y = i, xEdge = w * (0.62 - 0.24 * (i / n));
      R(dc, 0, y, xEdge, 1.2, new Color(mixA));
    }
    const dg = new Path();
    dg.move(new Point(w * 0.62, 0)); dg.addLine(new Point(w * 0.38, h));
    dc.addPath(dg); dc.setStrokeColor(rgba('#ffffff', 0.14)); dc.setLineWidth(1); dc.strokePath();
    // faint logos: the mark, then a wash of the same background colour over it
    if (logos && logos[0]) { dc.drawImageInRect(logos[0], new Rect(-w * 0.1, -h * 0.12, w * 0.5, w * 0.5)); R(dc, -w * 0.1, -h * 0.12, w * 0.5, w * 0.5, rgba(mixA, 0.85)); }
    if (logos && logos[1]) { dc.drawImageInRect(logos[1], new Rect(w * 0.6, h - w * 0.4, w * 0.5, w * 0.5)); R(dc, w * 0.6, h - w * 0.4, w * 0.5, w * 0.5, rgba(mixB, 0.85)); }
  } else if (kind === 'solo') {
    BGFN = (x, y) => (y < 3 ? secondary(a) : mixHex(base, stripColor(a), 0.46));
    R(dc, 0, 0, w, h, new Color(mixHex(base, stripColor(a), 0.46)));
    R(dc, 0, 0, w, 3, new Color(secondary(a)));
    const sm = mixHex(base, stripColor(a), 0.46);
    if (logos && logos[0]) { dc.drawImageInRect(logos[0], new Rect(w * 0.42, h * 0.3, w * 0.7, w * 0.7)); R(dc, w * 0.42, h * 0.3, w * 0.7, w * 0.7, rgba(sm, 0.85)); }
  } else {
    BGFN = (x, y) => mixHex('#10162b', '#070b16', y / h);
    fillVertical(dc, 0, 0, w, h, '#10162b', '#070b16', 64);
    R(dc, 0, 0, w, 3, new Color(stripColor(a || 'MIN')));
  }
  return dc;
}
function finishShell(dc, w, h) {
  strokeGoldRim(dc, RIM_INSET, RIM_INSET, w - 2 * RIM_INSET, h - 2 * RIM_INSET, RIM_R, RIM_W);
}
function newWidget(w, h, dc, url) {
  const wd = new ListWidget();
  wd.setPadding(0, 0, 0, 0);
  const img = dc.getImage();
  rvlog(`image ${w}x${h}pt -> ${Math.round(img.size.width)}x${Math.round(img.size.height)}px scale ${SCALE}`);
  wd.backgroundImage = img;
  if (url) wd.url = url;
  if (config.runsInWidget) { try { fm.writeImage(cachePath('last-' + FAMILY + '.png'), img); } catch (e) { /* best effort */ } } // the fallback if a later run is cut short
  return wd;
}

// ---------- ESPN: scoreboard and summary, normalised ----------
const eNum = (x) => { const n = parseFloat(x); return isNaN(n) ? null : n; };
function normGame(e) {
  const c = (e.competitions || [])[0];
  if (!c) return null;
  const st = c.status || e.status || {};
  const side = (ha) => {
    const x = (c.competitors || []).find((k) => k.homeAway === ha);
    if (!x) return null;
    const rec = ((x.records || [])[0] || {}).summary || '';
    return { abbr: abbrOf(x.team.abbreviation), id: x.team.id || x.id, score: eNum(x.score), ls: arr(x.linescores).map((l) => eNum(l.value != null ? l.value : l.displayValue)),
      rec, name: x.team.shortDisplayName || x.team.displayName, winner: !!x.winner };
  };
  const g = { id: e.id, date: e.date, kick: Date.parse(e.date), state: (st.type || {}).state || 'pre', period: st.period || 0,
    clock: st.displayClock || '', detail: (st.type || {}).shortDetail || '', desc: (st.type || {}).description || '',
    home: side('home'), away: side('away'), venue: (c.venue || {}).fullName || '', indoor: !!(c.venue || {}).indoor,
    leaders: arr(c.leaders), headline: ((arr(c.headlines)[0]) || {}).shortLinkText || '', odds: ((arr(c.odds)[0]) || {}).details || '',
    rawOdds: arr(c.odds)[0] || null, tv: ((arr(arr(c.broadcasts)[0] && arr(c.broadcasts)[0].names))[0]) || '' };
  const s = c.situation;
  if (s) {
    const possId = s.possession;
    const poss = [g.home, g.away].find((t) => t && String(t.id) === String(possId));
    const m = /([A-Z]{2,3})\s+(\d+)/.exec(s.possessionText || s.downDistanceText || '');
    g.sit = { down: s.down, dist: s.distance, dd: s.shortDownDistanceText || s.downDistanceText || '', poss: poss ? poss.abbr : null,
      spot: m ? { side: abbrOf(m[1]), yd: +m[2] } : null, redZone: !!s.isRedZone, homeTO: s.homeTimeouts, awayTO: s.awayTimeouts,
      last: (s.lastPlay || {}).text || '' };
  }
  if (!g.home || !g.away) return null;
  return g;
}
const involves = (g, abbr) => g && (g.home.abbr === abbr || g.away.abbr === abbr);
async function loadBoard(maxAge) {
  return getEvents(ESPN + 'scoreboard', 'espn-scoreboard-games', maxAge, normGame);
}
// A scoreboard's games, each event parsed alone and cut down by norm; only the cut-down list is cached. Parsing a whole
// ~250 KB scoreboard at once is what got Home Screen runs killed (the widget's ~30 MB limit). null when ESPN and the cache both fail.
async function getEvents(url, key, maxAge, norm, revive) {
  const p = cachePath(key);
  const cached = () => { try { const l = JSON.parse(fm.readString(p)); return revive ? l.map(revive) : l; } catch (e) { return null; } };
  if (maxAge && fm.fileExists(p) && ageOf(p) < maxAge) { const l = cached(); if (l) return l; }
  try {
    const r = new Request(url);
    r.timeoutInterval = REQ_TIMEOUT;
    let text = await r.loadString();
    if (!(r.response && r.response.statusCode >= 400) && !/^\s*</.test(text) && text.indexOf('"events"') >= 0) {
      const list = [];
      jsonEach(text, 'events', (e) => { const g = norm(e); if (g) list.push(g); });
      text = null;
      try { fm.writeString(p, JSON.stringify(list)); } catch (e) { /* best effort */ }
      return list;
    }
  } catch (e) { /* offline: the cached copy */ }
  return fm.fileExists(p) ? cached() : null;
}
async function loadSummary(id, maxAge) {
  return id ? getJson(ESPN + 'summary?event=' + id, 'espn-summary-' + id, maxAge) : null;
}

// ---------- NBA scoreboard and the NFL / NBA slate (data layer for the scoreboard redesign; not drawn yet) ----------
// <slate-logic>
const ESPN_NBA = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/';
const PT = 'America/Los_Angeles';
// A date's Pacific calendar day as YYYYMMDD (ESPN's `dates=` format) and as a day number (for same-day tests)
function ptParts(ms) {
  const o = {};
  new Intl.DateTimeFormat('en-US', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).forEach((p) => { o[p.type] = p.value; });
  return o;
}
const ptYmd = (ms) => { const p = ptParts(ms); return p.year + p.month + p.day; };
const ptDay = (ms) => { const p = ptParts(ms); return Math.floor(Date.UTC(+p.year, +p.month - 1, +p.day) / 864e5); };
// One NBA scoreboard event -> {away, home: {abbr, name, color, record, score, logoUrl}, state: 'pre'|'in'|'post', period, clock,
// ot, kickoff (Date), tv}. Quarters are periods 1-4; anything past 4 is overtime.
function normNbaGame(e) {
  const c = ((e && e.competitions) || [])[0];
  if (!c) return null;
  const st = e.status || c.status || {};
  const side = (ha) => {
    const x = (c.competitors || []).find((k) => k.homeAway === ha);
    if (!x || !x.team) return null;
    const t = x.team;
    const col = t.color || t.alternateColor || '333333';
    return { abbr: t.abbreviation, name: t.shortDisplayName || t.displayName || t.abbreviation, color: '#' + String(col).replace('#', ''),
      record: (((x.records || [])[0]) || {}).summary || '', score: eNum(x.score), logoUrl: t.logo || '', winner: !!x.winner };
  };
  const away = side('away'), home = side('home');
  if (!away || !home) return null;
  const state = (st.type || {}).state || 'pre', period = st.period || 0;
  const tvGeo = arr(c.geoBroadcasts).find((g) => ((g.type || {}).shortName) === 'TV');
  const names = arr(c.broadcasts).reduce((a, b) => a.concat(arr(b.names)), []).filter((n) => !/league pass/i.test(n));
  const tv = tvGeo && tvGeo.media ? tvGeo.media.shortName : names[0] || '';
  return { id: e.id, away, home, state, period, clock: state === 'in' ? (st.displayClock || '') : '', ot: period > 4,
    detail: (st.type || {}).shortDetail || '', kickoff: new Date(e.date), tv, rawOdds: arr(c.odds)[0] || null };
}
// Today's NBA games (Pacific date), from ESPN's public scoreboard; null when ESPN and the cache both fail
async function loadNbaBoard(maxAge, ms) {
  const ymd = ptYmd(ms == null ? Date.now() : ms);
  return getEvents(ESPN_NBA + 'scoreboard?dates=' + ymd, 'espn-nba-games-' + ymd, maxAge, normNbaGame, (g) => Object.assign(g, { kickoff: new Date(g.kickoff) }));
}
// Games of either league, one shape for the sort: NFL's normGame has .kick (ms) and home/away.score; NBA's has .kickoff
const slKick = (g) => (g.kick != null ? g.kick : +g.kickoff);
const slMargin = (g) => Math.abs((g.home.score || 0) - (g.away.score || 0));
const slInvolves = (g, abbr) => !!abbr && (g.home.abbr === abbr || g.away.abbr === abbr);
// live first (closest game first), then upcoming by kickoff, then finals (latest first)
function sortSlate(list) {
  const rank = { in: 0, pre: 1, post: 2 };
  return list.slice().sort((a, b) => (rank[a.state] - rank[b.state]) ||
    (a.state === 'in' ? slMargin(a) - slMargin(b) || slKick(a) - slKick(b) : a.state === 'post' ? slKick(b) - slKick(a) : slKick(a) - slKick(b)));
}
// Featured game: the followed club's if live or today, else the closest live game, else the next to start, else the latest final
function pickFeatured(sorted, club, today) {
  const mine = sorted.find((g) => slInvolves(g, club) && (g.state === 'in' || today(g)));
  if (mine) return mine;
  const live = sorted.filter((g) => g.state === 'in');
  if (live.length) return live.slice().sort((a, b) => slMargin(a) - slMargin(b))[0];
  return sorted.find((g) => g.state === 'pre') || sorted[0] || null;
}
// What the widget shows. 'nfl': two or more NFL games today (Pacific) or live; 'nfl+nba': exactly one NFL game on;
// 'nba': none; nextNfl = the next NFL game not already on today's list, for a footer. now: Date or ms; club: the followed club's abbreviation.
function pickSlate(nflGames, nbaGames, now, club) {
  const ms = now instanceof Date ? now.getTime() : now == null ? Date.now() : now;
  const day = ptDay(ms), today = (g) => ptDay(slKick(g)) === day;
  const nflAll = arr(nflGames), nbaAll = arr(nbaGames);
  const nflOn = sortSlate(nflAll.filter((g) => g.state === 'in' || today(g)));
  const nba = sortSlate(nbaAll.filter((g) => g.state === 'in' || today(g)));
  const nextNfl = nflAll.filter((g) => g.state === 'pre' && slKick(g) > ms && !nflOn.includes(g)).sort((a, b) => slKick(a) - slKick(b))[0] || null;
  if (nflOn.length >= 2) return { mode: 'nfl', featured: pickFeatured(nflOn, club, today), nfl: nflOn, nba: [], nextNfl };
  if (nflOn.length === 1) return { mode: 'nfl+nba', featured: nflOn[0], nfl: nflOn, nba, nextNfl };
  return { mode: 'nba', featured: pickFeatured(nba, null, today), nfl: [], nba, nextNfl };
}
// </slate-logic>
// <odds-logic>
// Pre-game home win probability: the de-vigged moneyline, else ESPN's predictor, else the scoreboard's own line, else null
const mlImplied = (m) => (m < 0 ? -m / (-m + 100) : 100 / (m + 100));
function mlProb(homeMl, awayMl) {
  const h = parseFloat(homeMl), a = parseFloat(awayMl);
  if (!isFinite(h) || !isFinite(a) || !h || !a) return null;
  const ph = mlImplied(h), pa = mlImplied(a);
  return ph / (ph + pa);
}
function oddsFromBoard(o) {
  if (!o) return null;
  if (o.homeTeamOdds && o.awayTeamOdds) { const p = mlProb(o.homeTeamOdds.moneyLine, o.awayTeamOdds.moneyLine); if (p != null) return p; }
  const ml = o.moneyline;
  if (ml && ml.home && ml.away) {
    const side = (x) => (x.close && x.close.odds) || (x.open && x.open.odds);
    const p = mlProb(side(ml.home), side(ml.away));
    if (p != null) return p;
  }
  return null;
}
function oddsFromSummary(s) {
  if (!s) return null;
  const pc = arr(s.pickcenter)[0];
  if (pc && pc.homeTeamOdds && pc.awayTeamOdds) { const p = mlProb(pc.homeTeamOdds.moneyLine, pc.awayTeamOdds.moneyLine); if (p != null) return p; }
  const pr = s.predictor && s.predictor.homeTeam && parseFloat(s.predictor.homeTeam.gameProjection);
  if (isFinite(pr) && pr > 0 && pr < 100) return pr / 100;
  return null;
}
// </odds-logic>
// Primetime is judged on the league's own clock (US Eastern), not the phone's, so a trip west or abroad never turns
// Sunday Night Football into an afternoon game: a kickoff at 7 pm Eastern or later (TNF, SNF, MNF, Saturday nights).
const etOffsetH = (ms) => {
  // US Eastern: EDT (UTC-4) from 2 am on the second Sunday in March to 2 am on the first Sunday in November, else EST (UTC-5)
  const y = new Date(ms).getUTCFullYear();
  const nthSunday = (month, n) => { const d = new Date(Date.UTC(y, month, 1)); const first = (7 - d.getUTCDay()) % 7; return Date.UTC(y, month, 1 + first + 7 * (n - 1)); };
  const start = nthSunday(2, 2) + 7 * 3600e3, end = nthSunday(10, 1) + 6 * 3600e3;
  return ms >= start && ms < end ? -4 : -5;
};
const etHour = (ms) => new Date(ms + etOffsetH(ms) * 3600e3).getUTCHours();
const prime = (g) => { const hr = etHour(g.kick); return hr >= 19 || hr < 3; };

// ---------- the mode ----------
// The most recent final in the board is the club's game within 12 h of its end (kickoff + about 3.5 h)
const FINAL_WINDOW = 12 * HOUR, GAME_LEN = 3.5 * HOUR;
function decide(data, board) {
  const club = data.club.abbr;
  const nk = data.next && Date.parse(data.next.kickoff);
  const lk = data.last && Date.parse(data.last.kickoff);
  const f = FORCE.mode;
  const mine = board && board.find((g) => involves(g, club));
  const live = board ? board.filter((g) => g.state === 'in') : [];
  const mineLive = live.find((g) => involves(g, club));
  const kickToday = (g) => dayNum(new Date(g.kick)) === TODAY;
  const sunday = NOW.getDay() === 0;
  const mineFinal = mine && mine.state === 'post' && NOWMS - mine.kick < GAME_LEN + FINAL_WINDOW ? mine : null;
  let mode = null, game = null;
  if (mineLive) { mode = 'live'; game = mineLive; }
  // every live game is followed (owner: "it needs to follow all games"): one game on = its live view; several = the
  // score ticker (concepts 1b, the one the owner liked) with every live game on it
  else if (live.length === 1) { mode = 'live'; game = live[0]; }
  else if (live.length > 1) { mode = 'slate'; }
  else if (board && sunday && board.some(kickToday) && !mineFinal) { mode = 'slate'; }
  else if (mineFinal) { mode = 'final'; game = mineFinal; }
  else if (!mineFinal && !board && lk && NOWMS - lk > 0 && NOWMS - lk < GAME_LEN + FINAL_WINDOW && NOWMS - lk > GAME_LEN) { mode = 'final'; game = null; }
  else if (nk && nk - NOWMS > 0 && nk - NOWMS < 30 * HOUR) { mode = 'preview'; }
  else if (data.status !== 'live' || !data.next) mode = 'offseason';
  else mode = 'between';
  if (f) { mode = f; if (f === 'live' && !game) game = mine || live[0] || (board && board[0]); if (f === 'final' && !game) game = mine; }
  return { mode, game, board, live };
}
const wantsMineFirst = (board, club) => board.slice().sort((a, b) => (involves(b, club) ? 1 : 0) - (involves(a, club) ? 1 : 0) || a.kick - b.kick);

// How soon to run again. nextKicks: every upcoming kickoff we know of (ms)
function refreshDate(data, ctx) {
  let at;
  const mineLive = ctx.mode === 'live' && ctx.game && involves(ctx.game, data.club.abbr);
  const anyLive = ctx.live && ctx.live.length;
  if (mineLive || anyLive) at = NOWMS + 5 * MIN;
  else {
    const kicks = arr(data.slate).map((g) => Date.parse(g.kickoff)).concat(data.next ? [Date.parse(data.next.kickoff)] : [])
      .concat((ctx.board || []).map((g) => g.kick)).filter((k) => k > NOWMS + MIN).sort((a, b) => a - b);
    const morning = new Date(NOW); morning.setHours(7, 0, 0, 0);
    if (morning.getTime() <= NOWMS + MIN) morning.setDate(morning.getDate() + 1);
    at = morning.getTime();
    if (kicks.length && kicks[0] < at) at = kicks[0]; // wake at kickoff
    if (ctx.mode === 'final') at = Math.min(at, NOWMS + 60 * MIN);
    if (ctx.mode === 'slate') at = Math.min(at, NOWMS + 10 * MIN);
    // the large rotation: the next screen at the next 15-minute step
    if (ctx.screen) { const a = ctx.rotAnchor || 0; at = Math.min(at, a + (Math.floor((NOWMS - a) / ROT_STEP) + 1) * ROT_STEP); }
  }
  return new Date(at);
}

// ---------- live state helpers ----------
// The club's side, then the opponent's (the club first, whichever side it is)
function sides(g, club) {
  const mineAway = g.away.abbr === club;
  return { a: g.away, h: g.home, me: mineAway ? g.away : g.home, opp: mineAway ? g.home : g.away };
}
function quarterText(g) {
  if (g.state === 'post') return 'Final' + (g.period > 4 ? '/OT' : '');
  if (g.state === 'pre') return kickText(new Date(g.kick).toISOString());
  if (/half/i.test(g.desc) || /half/i.test(g.detail)) return 'Half';
  return (g.period > 4 ? 'OT' : 'Q' + g.period) + (g.clock ? ' · ' + g.clock : '');
}
const ordinal = (n) => ({ 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' })[n] || '';
function ddText(g) {
  const s = g.sit;
  if (!s) return '';
  // ESPN's own short text first ("1st & Goal"); between plays (timeouts, reviews) the down is -1 and there is none
  if (/^\d(st|nd|rd|th)\b/i.test(s.dd || '')) return s.dd.replace(/\s+at\s+.*$/i, '');
  if (!(s.down >= 1 && s.down <= 4)) return '';
  return `${ordinal(s.down)} & ${s.dist > 0 ? s.dist : 'Goal'}`;
}
// Field position as a fraction 0..1 from the possessing club's own goal line, and the spot's text
function fieldPos(g) {
  const s = g.sit;
  if (!s || !s.spot || !s.poss) return null;
  const own = s.spot.side === s.poss;
  const yd = own ? s.spot.yd : 100 - s.spot.yd; // yards from his own goal line
  return { yard: yd, frac: yd / 100, text: `${s.spot.side} ${s.spot.yd}`, first: Math.min(100, yd + (s.dist || 0)) };
}
// Leaders per club for the duel row: the summary's per-club leaders when there is one, else the scoreboard's game leaders
function clubLeaders(g, summary, byEspn) {
  const out = {};
  const take = (abbr, cat, l) => {
    const a = l.athlete || {};
    const rec = { cat, name: (a.displayName || a.shortName || '').trim(), short: a.shortName || '', id: a.id, jersey: a.jersey, pos: (a.position || {}).abbreviation,
      line: l.displayValue || '', value: l.value };
    (out[abbr] = out[abbr] || []).push(rec);
  };
  if (summary && arr(summary.leaders).length) {
    arr(summary.leaders).forEach((grp) => {
      const abbr = abbrOf((grp.team || {}).abbreviation);
      arr(grp.leaders).forEach((c) => arr(c.leaders).forEach((l) => take(abbr, c.name, l)));
    });
  } else {
    const idToAbbr = { [String(g.home.id)]: g.home.abbr, [String(g.away.id)]: g.away.abbr };
    g.leaders.forEach((c) => arr(c.leaders).forEach((l) => { const t = idToAbbr[String(((l.team || {}).id))]; if (t) take(t, c.name, l); }));
  }
  return out;
}
// "7 REC, 112 YDS, 1 TD" -> "7 rec · 112 yds · TD"; "21/26, 255 YDS, 3 TD" -> "21/26 · 255 yds · 3 TD"
function prettyLine(s) {
  return String(s).split(',').map((p) => p.trim()).map((p) => {
    if (/^1 TD$/i.test(p)) return 'TD';
    return p.replace(/\b(REC|YDS|CAR|TD|INT|SCK)\b/g, (m) => (m === 'TD' ? 'TD' : m.toLowerCase()));
  }).join(' · ');
}
// The hot hand: the best rushing / receiving leader (the QB stands on the turf)
function hotHand(list) {
  const pool = arr(list).filter((x) => /rushing|receiving/i.test(x.cat));
  return (pool.sort((a, b) => (b.value || 0) - (a.value || 0))[0]) || arr(list)[0] || null;
}
function boxStat(summary, abbr, name) {
  const t = arr(((summary || {}).boxscore || {}).teams).find((x) => abbrOf(x.team.abbreviation) === abbr);
  const s = t && arr(t.statistics).find((x) => x.name === name);
  return s ? s.displayValue : null;
}
const toSeconds = (t) => { const m = /^(\d+):(\d+)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
// Win probability series for the club: [0..1] each
function winSeries(summary, g, club) {
  const w = arr((summary || {}).winprobability);
  if (!w.length) return null;
  const home = g.home.abbr === club;
  return w.map((x) => (home ? x.homeWinPercentage : 1 - x.homeWinPercentage));
}
const lastPlayText = (g, summary) => {
  if (g.sit && g.sit.last) return g.sit.last;
  const sp = arr((summary || {}).scoringPlays);
  return sp.length ? sp[sp.length - 1].text : '';
};
const driveText = (summary) => {
  const cur = ((summary || {}).drives || {}).current;
  if (cur && cur.description) return cur.description;
  const prev = arr(((summary || {}).drives || {}).previous);
  return prev.length ? prev[prev.length - 1].description || '' : '';
};

// ---------- assets for a view ----------
async function loadAssets(data, abbrs, keys = [], kinds = ['fig']) {
  const art = data.art || {};
  const names = ['ball_1', 'clock_on', 'clock_off', 'firstdown_3', 'scoreboard_0', 'turf-day', 'turf-night'];
  const imgs = await Promise.all(names.map((n) => dataImage(art[n])));
  const A = { ball: imgs[0], clockOn: imgs[1], clockOff: imgs[2], fd: imgs[3], sb: imgs[4], turfDay: imgs[5], turfNight: imgs[6], logos: {}, crowd: {}, spr: {} };
  const uniq = [...new Set(abbrs.filter(Boolean))];
  await Promise.all(uniq.map(async (a) => { A.logos[a] = await logoImage(a); A.crowd[a] = await dataImage((art.crowd || {})[a]); }));
  A.stands = await dataImage((art.stands || {})[uniq[0] || data.club.abbr]);
  await Promise.all(keys.map(async (k) => {
    const p = (data.players || {})[k];
    if (!p) return;
    A.spr[k] = {};
    await Promise.all(kinds.map(async (kind) => { A.spr[k][kind] = await dataImage((p.sprites || {})[kind] || (kind !== 'fig' ? null : null)); }));
  }));
  return A;
}
const sprOf = (A, key, kind = 'fig') => (key && A.spr[key] && (A.spr[key][kind] || (kind === 'left' || kind === 'cheer' ? A.spr[key].fig : null))) || null;
// widget.json's `roster` (every other active player with a published sprite: ESPN id -> [key, last, file stem, mirrored?])
// joins `players` here, so a live leader in any game gets his face (owner: "we do have a Konata Mumpfield sprite")
function withRoster(data) {
  if (!data || data._rosterIn) return data;
  data.players = data.players || {};
  Object.entries(data.roster || {}).forEach(([id, r]) => {
    const [key, last, stem, left] = r;
    if (data.players[key]) return;
    const base = 'data/nfl/widget-sprites/' + stem;
    data.players[key] = { key, last, pos: key.split(':')[0], espn: id, sprites: Object.assign({ fig: base + '.png' }, left ? { left: base + '-left.png' } : {}) };
  });
  data._rosterIn = true;
  return data;
}
const byEspnId = (data) => { withRoster(data); const m = {}; Object.values(data.players || {}).forEach((p) => { if (p.espn) m[String(p.espn)] = p; }); return m; };
// A player the widget has a sprite for: the ESPN leader's athlete id -> our player
function playerFor(data, espnMap, leader) {
  return leader && leader.id ? espnMap[String(leader.id)] || null : null;
}
// The club's quarterback: ESPN's passing leader when we know him, else the club's top SZN quarterback
function qbFor(data, espnMap, leaders, abbr) {
  const pl = arr(leaders[abbr]).find((x) => /passing/i.test(x.cat));
  const p = playerFor(data, espnMap, pl);
  if (p) return p;
  const key = arr((data.top || {})[abbr]).find((k) => k.startsWith('QB:'));
  return key ? data.players[key] : null;
}

// ---------- pieces ----------
// The stage: the game's stands and crowd (each half in its club's colours) over its turf
function drawStage(dc, A, x, y, w, h, leftAbbr, rightAbbr, night) {
  const g = newCtx(w, h);
  R(g, 0, 0, w, h, new Color('#0a1020'));
  const turf = night ? A.turfNight : A.turfDay;
  if (turf) g.drawImageInRect(turf, new Rect(0, 54, w, h - 54));
  else R(g, 0, 54, w, h - 54, new Color('#2e6b2f'));
  const half = Math.ceil(w / 2);
  const crowdAt = 24;
  [[leftAbbr, 0], [rightAbbr, half]].forEach(([ab, hx]) => {
    // two tiles of the 320-point art cover the width; each half is cut from its own club's crowd
    const tile = newCtx(half, 33);
    if (A.crowd[ab]) { tile.drawImageInRect(A.crowd[ab], new Rect(-hx % 320 || 0, 0, 320, 33)); if (hx + half > 320) tile.drawImageInRect(A.crowd[ab], new Rect(320 - hx, 0, 320, 33)); }
    else R(tile, 0, 0, half, 33, new Color(mixHex('#0a1020', stripColor(ab), 0.4)));
    g.drawImageInRect(tile.getImage(), new Rect(hx, crowdAt, half, 33));
  });
  if (A.stands) {
    const st = newCtx(w, 28);
    st.drawImageInRect(A.stands, new Rect(0, 0, 320, 33));
    if (w > 320) st.drawImageInRect(A.stands, new Rect(320, 0, 320, 33));
    g.drawImageInRect(st.getImage(), new Rect(0, 0, w, 28));
  }
  R(g, 0, 0, w, 1, rgba('#ffffff', 0.0));
  // floodlights
  glow(g, w * 0.2, 0, w * 0.4, h * 0.7, '#fff8dc', 0.14);
  glow(g, w * 0.8, 0, w * 0.4, h * 0.7, '#fff8dc', 0.14);
  // rounded corners: the stage is a card
  const r = 12;
  drawRounded(dc, g.getImage(), x, y, w, h, r);
}
// Draw an image with rounded corners: DrawContext has no clip, so the four corners are patched with the colour behind
// them (BGFN)
function drawRounded(dc, img, x, y, w, h, r) {
  dc.drawImageInRect(img, new Rect(x, y, w, h));
  for (let i = 0; i < r; i++) {
    const d = r - Math.sqrt(Math.max(0, r * r - (r - i - 0.5) * (r - i - 0.5)));
    if (d <= 0) continue;
    [[x, y + i, 1, -1], [x + w - d, y + i, 1, 1], [x, y + h - i - 1, 1, -1], [x + w - d, y + h - i - 1, 1, 1]].forEach(([cx, cy], k) => {
      dc.setFillColor(new Color(BGFN(cx + d / 2, cy)));
      dc.fillRect(new Rect(cx, cy, d, 1.05));
    });
  }
}
let CORNER = '#0b1020';
// Score with a shadow
function scoreText(dc, n, x, y, w, size, color, align) {
  T(dc, n, x + 1.5, y + 1.5, w, size, { font: dispI(size), color: rgba('#000000', 0.5), align });
  T(dc, n, x, y, w, size, { font: dispI(size), color, align });
}
const LOSE = '#8f98b3';
function liveBadge(dc, xr, y, text, size = 11) {
  const w = estW(text, size) + 12;
  dc.setFillColor(C.live);
  dc.fillEllipse(new Rect(xr - w, y + size * 0.42, 6, 6));
  T(dc, text, xr - w + 9, y, w, size, { font: boldF(size), color: C.live });
}
function timeoutPips(dc, A, x, y, left, size = 8) {
  for (let i = 0; i < 3; i++) {
    const img = i < left ? A.clockOn : A.clockOff;
    if (img) dc.drawImageInRect(img, new Rect(x + i * (size + 2), y, size, size));
  }
}
// The field tracker: the possessing club's end zone on the left, drive in white, line of scrimmage in blue, first-down
// line in gold, the ball on the spot
function fieldTracker(dc, A, x, y, w, h, g, summary) {
  const sit = g.sit, fp = fieldPos(g);
  const t = newCtx(w, h);
  if (A.turfDay) t.drawImageInRect(A.turfDay, new Rect(0, -10, w, h + 20)); else R(t, 0, 0, w, h, new Color('#2e6b2f'));
  const ez = Math.round(w * 0.08);
  const offense = sit && sit.poss ? sit.poss : g.away.abbr;
  const defense = offense === g.home.abbr ? g.away.abbr : g.home.abbr;
  R(t, 0, 0, ez, h, new Color(primary(offense) === '#101820' ? secondary(offense) : primary(offense)));
  R(t, w - ez, 0, ez, h, new Color(primary(defense) === '#101820' ? secondary(defense) : primary(defense)));
  pixCenter(t, offense, ez / 2, h / 2 - 2.5 * 1.1, 1.1, '#ffffff');
  pixCenter(t, defense, w - ez / 2, h / 2 - 2.5 * 1.1, 1.1, '#ffffff');
  const field = w - 2 * ez;
  const px = (yd) => ez + field * (yd / 100);
  if (fp) {
    const dm = /(\d+)\s*yards?/i.exec(driveText(summary));
    const start = dm ? Math.max(0, fp.yard - +dm[1]) : null;
    if (start != null && fp.yard - start > 3) R(t, px(start), h * 0.44, px(fp.yard) - px(start), 4, rgba('#ffffff', 0.55));
    R(t, px(fp.first), 0, 2, h, new Color(HEX.gold));
    R(t, px(fp.yard) - 1, 0, 2, h, new Color('#4ea3ff'));
    if (A.ball) drawArt(t, A.ball, px(fp.yard) - 7, h * 0.3, 40, 20, 1);
  }
  drawRounded(dc, t.getImage(), x, y, w, h, 7);
}
// A pair of team bars: left value, a split bar, right value
function statBar(dc, x, y, w, leftText, rightText, frac, abbrL, abbrR) {
  const vw = 40;
  T(dc, leftText, x, y, vw - 4, 10.5, { font: boldF(10.5), align: 'right' });
  T(dc, rightText, x + w - vw + 4, y, vw - 4, 10.5, { font: boldF(10.5), align: 'left' });
  const bx = x + vw, bw = w - 2 * vw, f = Math.max(0.04, Math.min(0.96, frac));
  fillRounded(dc, bx, y + 3.5, bw, 6, 3, rgba('#ffffff', 0.12));
  fillRounded(dc, bx, y + 3.5, Math.max(6, bw * f), 6, 3, new Color(stripColor(abbrL)));
  fillRounded(dc, bx + bw * f, y + 3.5, Math.max(6, bw * (1 - f)), 6, 3, new Color(stripColor(abbrR) === stripColor(abbrL) ? secondary(abbrR) : stripColor(abbrR)));
}
// A sparkline of the win chance (the club's), 0..1
function sparkline(dc, x, y, w, h, series, hex) {
  fillRounded(dc, x, y, w, h, 7, rgba('#000000', 0.28));
  if (!series || series.length < 2) return;
  const n = Math.min(series.length, 60), step = (series.length - 1) / (n - 1);
  const p = new Path();
  for (let i = 0; i < n; i++) {
    const v = series[Math.round(i * step)];
    const pt = new Point(x + 4 + ((w - 8) * i) / (n - 1), y + 4 + (h - 8) * (1 - v));
    if (i) p.addLine(pt); else p.move(pt);
  }
  dc.setStrokeColor(new Color(hex)); dc.setLineWidth(1.6); dc.addPath(p); dc.strokePath();
  const half = new Path();
  half.move(new Point(x + 4, y + h / 2)); half.addLine(new Point(x + w - 4, y + h / 2));
  dc.setStrokeColor(rgba('#ffffff', 0.2)); dc.setLineWidth(0.6); dc.addPath(half); dc.strokePath();
}
// A hot-hand tile: bust on the outer edge, name strip and stat line aligned to it, nothing in the middle
function handTile(dc, A, data, x, y, w, side, abbr, hand, espnMap) {
  if (!hand) return;
  const pl = playerFor(data, espnMap, hand);
  const spr = pl ? sprOf(A, pl.key, 'fig') : null;
  const bx = side === 'left' ? x : x + w - 32;
  if (spr) dc.drawImageInRect(bustImage(spr, 32, abbr), new Rect(bx, y, 32, 32));
  else {
    // no game sprite for him yet (a rookie the sprite set hasn't got): his club's logo on a dark plate, his number under
    // it, instead of the outlined number tile (owner: "this weird outline and his face doesn't show")
    fillRounded(dc, bx, y, 32, 32, 8, rgba('#080c1a', 0.7));
    if (A.logos[abbr]) dc.drawImageInRect(A.logos[abbr], new Rect(bx + 5, y + 2, 22, 22));
    if (hand.jersey) T(dc, '#' + hand.jersey, bx, y + 22, 32, 9, { font: dispI(9), color: C.chalk, align: 'center' });
  }
  const tw = w - 32 - 7;
  const tx = side === 'left' ? x + 39 : x;
  const last = (hand.short || hand.name).split(' ').slice(-1)[0];
  nameStrip(dc, pl ? pl.last : last, side === 'left' ? tx : tx + tw, y, abbr, 12.5, side, tw);
  const lsz = fitSize(prettyLine(hand.line), tw, 10.5, 'sys', 8.5);
  T(dc, clip(prettyLine(hand.line), tw, lsz), tx, y + 19, tw, lsz, { font: bodyF(lsz), align: side === 'left' ? 'left' : 'right' });
}

// ---------- the live game, large (classic) ----------
async function liveLarge(data, ctx) {
  const sz = widgetSize('large');
  const g = ctx.game, club = data.club.abbr;
  const summary = ctx.summary;
  const espnMap = byEspnId(data);
  const leaders = clubLeaders(g, summary, espnMap);
  const L = g.away, Rr = g.home;
  const hands = { [L.abbr]: hotHand(leaders[L.abbr]), [Rr.abbr]: hotHand(leaders[Rr.abbr]) };
  const qbL = qbFor(data, espnMap, leaders, L.abbr), qbR = qbFor(data, espnMap, leaders, Rr.abbr);
  const keys = [qbL && qbL.key, qbR && qbR.key, ...[L, Rr].map((t) => { const p = playerFor(data, espnMap, hands[t.abbr]); return p && p.key; })].filter(Boolean);
  const A = await loadAssets(data, [L.abbr, Rr.abbr], keys, ['fig', 'left']);
  const dc = backgroundCtx(sz.w, sz.h, 'duo', L.abbr, Rr.abbr, [A.logos[L.abbr], A.logos[Rr.abbr]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  // kicker row
  pix(dc, `WEEK ${data.week}${g.venue ? ' · ' + clip(g.venue, 150, 6.7).toUpperCase() : ''}`, x0, y + 1, PX, HEX.gold);
  liveBadge(dc, x0 + cw, y - 2, quarterText(g), 11);
  y += 16;
  // team stats first: their count decides how tall the stage can be
  const ty = boxStat(summary, L.abbr, 'totalYards'), ty2 = boxStat(summary, Rr.abbr, 'totalYards');
  const tp = boxStat(summary, L.abbr, 'possessionTime'), tp2 = boxStat(summary, Rr.abbr, 'possessionTime');
  const td = boxStat(summary, L.abbr, 'thirdDownEff'), td2 = boxStat(summary, Rr.abbr, 'thirdDownEff');
  const series = winSeries(summary, g, involves(g, club) ? club : g.home.abbr);
  const nBars = [ty && ty2, tp && tp2 && toSeconds(tp) != null, td && td2].filter(Boolean).length;
  // stage: as tall as the rest leaves room for, so the bottom rows never run into the footer (owner's screenshot:
  // the timeouts sat under "UPDATED")
  const lp = lastPlayText(g, summary);
  const below = 4 + 19 + 33 + 50 + nBars * 17 + 3 + (lp ? 24 : 0) + 30 + 14;
  const stageH = Math.max(84, Math.min(112 + (3 - nBars) * 17, sz.h - PAD.bottom - y - below));
  drawStage(dc, A, x0, y, cw, stageH, L.abbr, Rr.abbr, false);
  const lg = (ab, x) => { if (A.logos[ab]) dc.drawImageInRect(A.logos[ab], new Rect(x, y + 12, 26, 26)); };
  lg(L.abbr, x0 + cw * 0.25 - 13); lg(Rr.abbr, x0 + cw * 0.75 - 13);
  const spriteY = y + stageH - 5;
  if (qbL) drawSprite(dc, sprOf(A, qbL.key, 'fig'), x0 + cw * 0.11, spriteY, 3);
  if (qbR) drawSprite(dc, sprOf(A, qbR.key, 'left'), x0 + cw * 0.89, spriteY, 3);
  const sL = L.score == null ? 0 : L.score, sR = Rr.score == null ? 0 : Rr.score;
  scoreText(dc, sL, x0 + cw * 0.17, y + 46, cw * 0.2, 46, new Color(sL >= sR ? '#ffffff' : LOSE), 'center');
  scoreText(dc, sR, x0 + cw * 0.63, y + 46, cw * 0.2, 46, new Color(sR >= sL ? '#ffffff' : LOSE), 'center');
  T(dc, 'AT', x0 + cw * 0.46, y + 56, cw * 0.08, 11, { font: dispI(11), color: rgba('#ffffff', 0.75), align: 'center' });
  if (g.sit && g.sit.poss && A.ball) {
    const left = g.sit.poss === L.abbr;
    drawArt(dc, A.ball, left ? x0 + cw * 0.37 : x0 + cw * 0.83, y + 64, 40, 20, 2);
  }
  y += stageH + 4;
  // down & distance, drive
  const fp = fieldPos(g);
  const dd = ddText(g);
  T(dc, dd || (g.state === 'in' ? quarterText(g) : ''), x0, y, 150, 15, { font: dispI(15) });
  if (fp) T(dc, '· ' + fp.text, x0 + estW(dd, 15, 'cond') + 5, y + 1.5, 100, 12, { font: bodyF(12), color: C.dim });
  T(dc, driveText(summary), x0 + cw * 0.4, y + 2, cw * 0.6, 11, { font: bodyF(11), color: C.dim, align: 'right' });
  y += 19;
  fieldTracker(dc, A, x0, y, cw, 28, g, summary);
  y += 33;
  // the hot hands, left player left, right player right, nothing between them
  fillRounded(dc, x0, y, cw, 44, 10, rgba('#080c1a', 0.62));
  handTile(dc, A, data, x0 + 7, y + 6, cw / 2 - 14, 'left', L.abbr, hands[L.abbr], espnMap);
  handTile(dc, A, data, x0 + cw / 2 + 7, y + 6, cw / 2 - 14, 'right', Rr.abbr, hands[Rr.abbr], espnMap);
  y += 50;
  // team stats
  const rowsData = [
    ty && ty2 ? [ty, ty2, +ty / Math.max(1, +ty + +ty2)] : null,
    tp && tp2 && toSeconds(tp) != null ? [tp, tp2, toSeconds(tp) / Math.max(1, toSeconds(tp) + toSeconds(tp2))] : null,
    td && td2 ? [td.replace('-', '/'), td2.replace('-', '/'), (() => { const a = td.split('-'), b = td2.split('-'); return (+a[0] / Math.max(1, +a[1])) / Math.max(0.01, (+a[0] / Math.max(1, +a[1])) + (+b[0] / Math.max(1, +b[1]))); })()] : null,
  ].filter(Boolean);
  rowsData.forEach((r) => { statBar(dc, x0 + 6, y, cw - 12, r[0], r[1], isNaN(r[2]) ? 0.5 : r[2], L.abbr, Rr.abbr); y += 17; });
  y += 3;
  // last play
  if (lp) {
    fillRounded(dc, x0, y, cw, 20, 8, rgba('#080c1a', 0.55));
    const kw = pix(dc, 'LAST PLAY', x0 + 8, y + 7.5, 1.1, HEX.dim);
    T(dc, clip(lp, cw - kw - 22, 10.5), x0 + 8 + kw + 6, y + 3.5, cw - kw - 20, 10.5, { font: bodyF(10.5) });
  }
  if (lp) y += 24;
  // win chance and timeouts
  const me = g.home.abbr === club || g.away.abbr === club ? club : g.home.abbr;
  const stripH = 28;
  // the label sits above the line (it used to be struck through by it), both on a dark plate
  const wp = series ? series[series.length - 1] : null;
  if (series) {
    fillRounded(dc, x0, y, cw * 0.62, stripH, 8, rgba('#080c1a', 0.62));
    sparkline(dc, x0 + 4, y + 12, cw * 0.62 - 8, stripH - 14, series, stripColor(me) === '#101820' ? secondary(me) : mixHex(stripColor(me), '#ffffff', 0.35));
    if (wp != null) T(dc, `${me} ${Math.round(wp * 100)}%`, x0 + 7, y + 2, 100, 10, { font: boldF(10), color: C.chalk });
  }
  const tx = series ? x0 + cw * 0.62 + 8 : x0;
  fillRounded(dc, tx, y, x0 + cw - tx, stripH, 8, rgba('#080c1a', 0.62));
  const to = (ab, n, yy) => { T(dc, ab, tx + 8, yy, 30, 9.5, { font: boldF(9.5), color: C.chalk }); timeoutPips(dc, A, tx + 42, yy + 1, n == null ? 3 : n); };
  to(L.abbr, g.sit && g.sit.awayTO, y + 3);
  to(Rr.abbr, g.sit && g.sit.homeTO, y + 15);
  y += stripH + 6;
  fillRounded(dc, x0 - 4, sz.h - PAD.bottom - 10, cw + 8, 12, 5, rgba('#080c1a', 0.55));
  pix(dc, series ? `WIN CHANCE · TIMEOUTS` : 'TIMEOUTS', x0, sz.h - PAD.bottom - 7, 0.95, '#aab3cc');
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 7, 0.95, '#aab3cc');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- the broadcast score bug (the game's pixels: its football, timeout clocks and first-down ref) ----------
// One horizontal bug: both clubs in their colours with a pixel bevel, the quarter and clock, down and distance in yellow
function bugBlock(dc, A, x, y, w, h, t, g, hasBall, big) {
  R(dc, x, y, w, h, new Color(stripColor(t.abbr)));
  R(dc, x, y, w, 1.4, rgba('#ffffff', 0.28));
  R(dc, x, y + h - 1.4, w, 1.4, rgba('#000000', 0.35));
  const ls = big ? 21 : 18;
  if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x + 4, y + (h - ls) / 2 - 3, ls, ls));
  pix(dc, t.abbr, x + 6 + ls, y + h / 2 - 9, 1.33, '#ffffff', true);
  pixRight(dc, String(t.score == null ? 0 : t.score), x + w - 7, y + h / 2 - 9.5, 2.67, '#ffffff', true);
  if (hasBall && A.ball) drawArt(dc, A.ball, x + w - 17, y + 2.5, 40, 20, 1);
  return ls;
}
function drawBug(dc, A, x, y, w, g, opts = {}) {
  const h = 38;
  fillRounded(dc, x - 4, y - 4, w + 8, h + 8, 5, new Color('#0b0d16'));
  fillRounded(dc, x - 2, y - 2, w + 4, h + 4, 3.5, new Color('#f4f4f4'));
  fillRounded(dc, x, y, w, h, 2, new Color('#141826'));
  const clockW = 54, dnW = opts.noDown ? 0 : 80;
  const tw = (w - clockW - dnW) / 2;
  const poss = g.sit && g.sit.poss;
  [g.away, g.home].forEach((t, i) => {
    const bx = x + i * tw;
    bugBlock(dc, A, bx, y, tw, h, t, g, poss === t.abbr, true);
    const n = i === 0 ? g.sit && g.sit.awayTO : g.sit && g.sit.homeTO;
    timeoutPips(dc, A, bx + 28, y + h - 11, n == null ? 3 : n, 7);
    if (i === 0) R(dc, bx + tw - 1, y, 2, h, new Color('#0b0d16'));
  });
  const cx = x + 2 * tw;
  R(dc, cx, y, clockW, h, new Color('#20263a'));
  R(dc, cx, y, 2, h, new Color('#0b0d16'));
  R(dc, cx, y, clockW, 1.4, rgba('#ffffff', 0.2));
  const q = g.state === 'post' ? 'FINAL' : g.period > 4 ? 'OT' : ['', '1ST', '2ND', '3RD', '4TH'][g.period] || '';
  pixCenter(dc, q, cx + clockW / 2, y + 9, 1.33, '#ffffff');
  pixCenter(dc, g.clock || '', cx + clockW / 2, y + 22, 1.33, '#ffb84a');
  if (!opts.noDown) {
    const dx = x + w - dnW;
    R(dc, dx, y, dnW, h, new Color('#ffd84a'));
    R(dc, dx, y, 2, h, new Color('#0b0d16'));
    R(dc, dx, y, dnW, 1.4, rgba('#ffffff', 0.4));
    if (A.fd) drawArt(dc, A.fd, dx + 5, y + h / 2 - 6.5, 20, 20, 2);
    const txt = (ddText(g) || (g.state === 'post' ? 'FINAL' : '')).toUpperCase().replace('&', '&');
    pix(dc, txt, dx + 21, y + h / 2 - 3.3, 1.33, '#1a1400');
  }
}
// Stacked bug for the small widget: both clubs, the quarter, down and distance
function drawBugStack(dc, A, x, y, w, g) {
  const rowH = 26;
  fillRounded(dc, x - 4, y - 4, w + 8, rowH * 2 + 20 + 22 + 8, 5, new Color('#0b0d16'));
  fillRounded(dc, x - 2, y - 2, w + 4, rowH * 2 + 20 + 22 + 4, 3.5, new Color('#f4f4f4'));
  const poss = g.sit && g.sit.poss;
  [g.away, g.home].forEach((t, i) => {
    const by = y + i * rowH;
    R(dc, x, by, w, rowH, new Color(stripColor(t.abbr)));
    R(dc, x, by, w, 1.4, rgba('#ffffff', 0.28));
    R(dc, x, by + rowH - 1.4, w, 1.4, rgba('#000000', 0.35));
    if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x + 3, by + 3, 17, 17));
    pix(dc, t.abbr, x + 24, by + 5, 1.33, '#ffffff', true);
    const n = i === 0 ? g.sit && g.sit.awayTO : g.sit && g.sit.homeTO;
    timeoutPips(dc, A, x + 24, by + rowH - 9.5, n == null ? 3 : n, 6.5);
    pixRight(dc, String(t.score == null ? 0 : t.score), x + w - 6, by + 5, 2.67, '#ffffff', true);
    if (poss === t.abbr && A.ball) drawArt(dc, A.ball, x + w - 35, by + 3, 40, 20, 1);
  });
  const cy = y + rowH * 2;
  R(dc, x, cy, w, 20, new Color('#20263a'));
  const q = g.period > 4 ? 'OT' : ['', '1ST', '2ND', '3RD', '4TH'][g.period] || '';
  pixCenter(dc, `${q} ${g.clock || ''}`.trim(), x + w / 2, cy + 7.5, 1.33, '#ffb84a');
  const yy = cy + 20;
  R(dc, x, yy, w, 22, new Color('#ffd84a'));
  if (A.fd) drawArt(dc, A.fd, x + 4, yy + 4.5, 20, 20, 2);
  const fp = fieldPos(g);
  pix(dc, `${ddText(g)}${fp ? ' · ' + fp.text : ''}`.toUpperCase(), x + 20, yy + 8, 1.2, '#1a1400');
}
function chipLabel(dc, text, x, y, bg, fg = '#ffffff', px = 1.1) {
  const w = pixW(text) * px + 10;
  fillRounded(dc, x, y, w, 5 * px + 8, 4, rgba(bg, 0.8));
  pix(dc, text, x + 5, y + 4, px, fg);
  return w;
}
// The broadcast shot: a scrimmage on the turf, the line of scrimmage (blue) and the first-down line (gold)
function drawCamera(dc, A, x, y, w, h, g, figs, opts = {}) {
  const c = newCtx(w, h);
  if (opts.crowd) {
    c.drawImageInRect(A.turfDay || A.turfNight, new Rect(0, 52, w, h - 52));
    const half = Math.ceil(w / 2);
    [[g.away.abbr, 0], [g.home.abbr, half]].forEach(([ab, hx]) => {
      const tile = newCtx(half, 33);
      if (A.crowd[ab]) { tile.drawImageInRect(A.crowd[ab], new Rect(-hx % 320 || 0, 0, 320, 33)); if (hx + half > 320) tile.drawImageInRect(A.crowd[ab], new Rect(320 - hx, 0, 320, 33)); }
      c.drawImageInRect(tile.getImage(), new Rect(hx, 22, half, 33));
    });
    if (A.stands) { const st = newCtx(w, 28); st.drawImageInRect(A.stands, new Rect(0, 0, 320, 33)); if (w > 320) st.drawImageInRect(A.stands, new Rect(320, 0, 320, 33)); c.drawImageInRect(st.getImage(), new Rect(0, 0, w, 28)); }
  } else if (A.turfDay) c.drawImageInRect(A.turfDay, new Rect(0, -6, w, h + 12));
  else R(c, 0, 0, w, h, new Color('#2e6b2f'));
  const top = opts.crowd ? 52 : 0;
  const los = w * 0.46, fd = w * 0.6;
  R(c, los, top, 2, h - top, rgba('#4ea3ff', 0.85));
  R(c, fd, top, 2, h - top, rgba(HEX.gold, 0.85));
  const feet = h - 8;
  figs.forEach((f) => { if (f.img) drawSprite(c, f.img, w * f.at, feet - (f.dy || 0), f.k || 3); });
  drawRounded(dc, c.getImage(), x, y, w, h, 10);
}
const fdChip = (g) => { const f = fieldPos(g); return `${ddText(g) || quarterText(g)}${f ? ' · ' + f.text : ''}`.toUpperCase(); };

// A bust-sized sprite from a club's QB at a position
async function figsFor(data, A, g, espnMap, leaders) {
  return null;
}

// ---------- live: the broadcast bug, large ("the TV picture") ----------
async function liveLargeBug(data, ctx) {
  const sz = widgetSize('large');
  const g = ctx.game, summary = ctx.summary;
  const espnMap = byEspnId(data), leaders = clubLeaders(g, summary, espnMap);
  const off = (g.sit && g.sit.poss) || g.away.abbr, def = off === g.home.abbr ? g.away.abbr : g.home.abbr;
  const offQb = qbFor(data, espnMap, leaders, off);
  const hand = (ab) => playerFor(data, espnMap, hotHand(leaders[ab]));
  const hOff = hand(off), hDef = hand(def);
  const keys = [offQb, hOff, hDef].filter(Boolean).map((p) => p.key);
  const A = await loadAssets(data, [g.away.abbr, g.home.abbr], keys, ['fig', 'left']);
  const dc = backgroundCtx(sz.w, sz.h, 'duo', g.away.abbr, g.home.abbr, [A.logos[g.away.abbr], A.logos[g.home.abbr]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  pix(dc, `WEEK ${data.week}${g.venue ? ' · ' + clip(g.venue, 150, 6.7).toUpperCase() : ''}`, x0, y + 1, PX, HEX.gold);
  liveBadge(dc, x0 + cw, y - 2, 'Live', 11);
  y += 17;
  const camH = 128;
  drawCamera(dc, A, x0, y, cw, camH, g, [
    hOff && { img: sprOf(A, hOff.key, 'fig'), at: 0.2 }, offQb && { img: sprOf(A, offQb.key, 'fig'), at: 0.4 },
    hDef && { img: sprOf(A, hDef.key, 'left'), at: 0.74 },
  ].filter(Boolean), { crowd: true });
  chipLabel(dc, fdChip(g), x0 + 8, y + 8, '#000000', '#ffffff', 1.1);
  const fp = fieldPos(g);
  if (fp && fp.yard >= 75) chipLabel(dc, 'RED ZONE', x0 + cw - 70, y + 8, '#d93b3b', '#ffffff', 1.1);
  y += camH + 14;
  drawBug(dc, A, x0 + 4, y, cw - 8, g);
  y += 38 + 14;
  // the line score in the game's scoreboard frame, a performer line under each club
  lineScore(dc, A, x0 + (cw - 277) / 2, y, g, leaders);
  const wc = winChance(ctx, g, data.club.abbr);
  const me = involves(g, data.club.abbr) ? data.club.abbr : g.home.abbr;
  pix(dc, wc ? `WIN CHANCE ${me} ${Math.round(wc.p * 100)}%` : 'WIN CHANCE', x0, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
const SB_K = 4; // device pixels per art pixel: the frame is stored 4x, so 4 draws every pixel whole
function lineScore(dc, A, x, y, g, leaders) {
  const W = 208 / 3 * SB_K * 0.75 * 1, H = 88 / 3 * SB_K * 0.75; // 208 x 88 art pixels at 4 device px = 277 x 117 pt
  const w = 208 * SB_K / SCALE, h = 88 * SB_K / SCALE;
  R(dc, x, y, w, h, new Color('#141826'));
  if (A.sb) dc.drawImageInRect(A.sb, new Rect(x, y, w, h));
  const sx = (px) => x + (px / 208) * w, sy = (py) => y + (py / 88) * h;
  const rows = [[g.away, 2.27, 32.95], [g.home, 51.14, 81.82]];
  rows.forEach(([t, top, strip]) => {
    const ry = y + (top / 100) * h, rh = 0.2841 * h;
    if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x + 8, ry + rh / 2 - 9, 18, 18));
    T(dc, t.abbr, x + 30, ry + rh / 2 - 7, 50, 13, { font: disp(13) });
    const cols = [30.77, 42.79, 54.81, 66.83].map((c) => x + (c / 100) * w);
    cols.forEach((cx, i) => T(dc, t.ls[i] != null ? t.ls[i] : '-', cx, ry + rh / 2 - 7, 0.1202 * w, 13, { font: boldF(12), align: 'center' }));
    T(dc, t.score == null ? 0 : t.score, x + 0.7885 * w, ry + rh / 2 - 10, 0.2019 * w, 20, { font: dispI(20), color: new Color(inkOf(t.abbr)), align: 'center' });
    const lead = arr(leaders[t.abbr]).find((l) => /passing/i.test(l.cat)) || arr(leaders[t.abbr])[0];
    if (lead) {
      const nm = (lead.short || lead.name).split(' ').slice(-1)[0];
      T(dc, clip(`${nm} ${prettyLine(lead.line)}`.toUpperCase(), w - 12, 8.5), x + 7, y + (strip / 100) * h + 3, w - 12, 8.5, { font: boldF(8.5), color: new Color('#c9d0e4') });
    }
  });
}

// ---------- live: medium ----------
const tickStyle = (names) => {
  if (FORCE.style && names.includes(FORCE.style)) return FORCE.style;
  const m = /\b(bug|classic)\b/i.exec(PARAM);
  if (m && names.includes(m[1].toLowerCase())) return m[1].toLowerCase();
  return names[Math.floor(NOWMS / (15 * MIN)) % names.length];
};
/** One live game: the "Game in progress" designs (concepts section 1). The 1a score bug is the one the owner didn't
 * want ("the widget that is live is the 1a version ... not a fan"), so it shows only when the Parameter says `bug` */
const liveStyle = (names) => {
  if (FORCE.style && names.includes(FORCE.style)) return FORCE.style;
  const m = /\b(bug|classic)\b/i.exec(PARAM);
  if (m && names.includes(m[1].toLowerCase())) return m[1].toLowerCase();
  return names.includes('classic') ? 'classic' : names.includes('live') ? 'live' : names[0];
};
function winChance(ctx, g, club) {
  const s = winSeries(ctx.summary, g, g.home.abbr === club || g.away.abbr === club ? club : g.home.abbr);
  return s ? { p: s[s.length - 1], series: s } : null;
}
async function liveCommon(data, ctx, kinds = ['fig', 'left', 'cheer']) {
  const g = ctx.game, espnMap = byEspnId(data), leaders = clubLeaders(g, ctx.summary, espnMap);
  const ab = [g.away.abbr, g.home.abbr];
  const off = (g.sit && g.sit.poss) || g.away.abbr;
  const qbs = ab.map((a) => qbFor(data, espnMap, leaders, a));
  const hands = ab.map((a) => playerFor(data, espnMap, hotHand(leaders[a])));
  const handRaw = ab.map((a) => hotHand(leaders[a]));
  const keys = [...qbs, ...hands].filter(Boolean).map((p) => p.key);
  const A = await loadAssets(data, ab, keys, kinds);
  return { g, A, espnMap, leaders, ab, off, qbs, hands, handRaw };
}
// "CIN @ WAS" kicker + the live badge
function liveHead(dc, x, y, w, g, data, short) {
  pix(dc, `${g.away.abbr} @ ${g.home.abbr}`, x, y + 1, PX, HEX.gold);
  liveBadge(dc, x + w, y - 2, quarterText(g), 11);
}
async function liveMedium(data, ctx) {
  const sz = widgetSize('medium');
  const style = liveStyle(['classic', 'bug']);
  const L = await liveCommon(data, ctx);
  const { g, A } = L;
  const club = data.club.abbr;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', g.away.abbr, g.home.abbr, [A.logos[g.away.abbr], A.logos[g.home.abbr]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side, y0 = PAD.top;
  const wc = winChance(ctx, g, club);
  const me = involves(g, club) ? club : g.home.abbr;
  if (style === 'classic') {
    const rw = 104, lw = cw - rw - 8;
    // the hot hand celebrating on the right
    const hot = L.hands.slice().sort((a, b) => 0)[0];
    const pick = (L.handRaw[0] && L.handRaw[0].value || 0) >= (L.handRaw[1] && L.handRaw[1].value || 0) ? 0 : 1;
    const hp = L.hands[pick] || L.hands[1 - pick], hr = L.handRaw[pick] || L.handRaw[1 - pick], hab = L.ab[pick];
    const px = x0 + lw + 8, ph = sz.h - PAD.top - PAD.bottom;
    drawStage(dc, A, px, y0, rw, ph, hab, hab, false);
    if (hp) drawSprite(dc, sprOf(A, hp.key, 'cheer'), px + rw / 2, y0 + ph - 22, 3);
    fillRounded(dc, px + 5, y0 + ph - 30, rw - 10, 26, 7, rgba('#080c1a', 0.72));
    if (hr) {
      nameStrip(dc, hp ? hp.last : (hr.short || '').split(' ').slice(-1)[0], px + rw / 2, y0 + ph - 29, hab, 10, 'center', rw - 14);
      T(dc, clip(prettyLine(hr.line).split(' · ').slice(1).join(' · ') || prettyLine(hr.line), rw - 14, 9.5), px + 7, y0 + ph - 14.5, rw - 14, 9.5, { font: boldF(9.5), align: 'center' });
    }
    // left: heads, scores, down and distance, tracker, last play
    liveHead(dc, x0, y0, lw, g, data);
    let y = y0 + 18;
    const sL = g.away.score || 0, sR = g.home.score || 0;
    if (A.logos[g.away.abbr]) dc.drawImageInRect(A.logos[g.away.abbr], new Rect(x0, y + 4, 28, 28));
    scoreText(dc, sL, x0 + 30, y, 60, 38, new Color(sL >= sR ? '#ffffff' : LOSE), 'left');
    if (g.sit && g.sit.poss === g.away.abbr && A.ball) drawArt(dc, A.ball, x0 + 30 + estW(String(sL), 38, 'cond') + 2, y + 16, 40, 20, 2);
    if (A.logos[g.home.abbr]) dc.drawImageInRect(A.logos[g.home.abbr], new Rect(x0 + lw - 28, y + 4, 28, 28));
    scoreText(dc, sR, x0 + lw - 92, y, 60, 38, new Color(sR >= sL ? '#ffffff' : LOSE), 'right');
    if (g.sit && g.sit.poss === g.home.abbr && A.ball) drawArt(dc, A.ball, x0 + lw - 92 - 30, y + 16, 40, 20, 2);
    y += 40;
    const fp = fieldPos(g), dd = ddText(g);
    T(dc, dd, x0, y, 90, 13, { font: dispI(13) });
    if (fp) T(dc, '· ' + fp.text, x0 + estW(dd, 13, 'cond') + 4, y + 1, 70, 11, { font: bodyF(11), color: C.dim });
    if (wc) T(dc, `Win ${me} ${Math.round((me === club || me === g.home.abbr ? wc.p : wc.p) * 100)}%`, x0 + lw - 90, y + 1, 90, 11, { font: bodyF(11), color: C.dim, align: 'right' });
    y += 17;
    fieldTracker(dc, A, x0, y, lw, 22, g, ctx.summary);
    y += 27;
    const lp = lastPlayText(g, ctx.summary);
    fillRounded(dc, x0, y, lw, 21, 8, rgba('#080c1a', 0.58));
    const kw = pix(dc, 'LAST PLAY', x0 + 7, y + 8, 1, HEX.dim);
    T(dc, clip(lp, lw - kw - 22, 10), x0 + 7 + kw + 5, y + 4.5, lw - kw - 16, 10, { font: bodyF(10) });
  } else if (style === 'shot') {
    const camH = 88;
    drawCamera(dc, A, x0, y0, cw, camH, g, [
      L.hands[0] && { img: sprOf(A, L.hands[0].key, 'fig'), at: 0.16, k: 3 }, L.qbs[0] && { img: sprOf(A, L.qbs[0].key, 'fig'), at: 0.36, k: 3 },
      L.hands[1] && { img: sprOf(A, L.hands[1].key, 'left'), at: 0.7, k: 3 },
    ].filter(Boolean), {});
    chipLabel(dc, fieldPos(g) ? fieldPos(g).text : quarterText(g), x0 + cw - 62, y0 + 6, '#000000', '#ffffff', 1.05);
    drawBug(dc, A, x0 + 4, y0 + camH + 14, cw - 8, g);
  } else {
    liveHead(dc, x0, y0, cw, g, data);
    drawBug(dc, A, x0 + 4, y0 + 22, cw - 8, g);
    const y = y0 + 22 + 38 + 12;
    const half = (cw - 8) / 2 - 3;
    const fp = fieldPos(g);
    fillRounded(dc, x0 + 2, y, half + 20, 20, 3, rgba('#0b0d16', 0.85));
    pix(dc, `${fp ? fp.text : quarterText(g)}${g.sit && g.sit.poss ? ' · ' + g.sit.poss + ' BALL' : ''}`.toUpperCase(), x0 + 9, y + 7.2, 1.2, '#ffffff');
    fillRounded(dc, x0 + 2 + half + 24, y, half - 4, 20, 3, rgba('#0b0d16', 0.85));
    pix(dc, wc ? `WIN ${me} ${Math.round(wc.p * 100)}%` : quarterText(g), x0 + 2 + half + 31, y + 7.2, 1.2, '#ffffff');
    if (g.sit && g.sit.redZone) { fillRounded(dc, x0 + cw - 44, y, 42, 20, 3, new Color('#ffcc00')); pix(dc, 'FLAG', x0 + cw - 38, y + 7.2, 1.2, '#1a1400'); }
    const lp = lastPlayText(g, ctx.summary), dr = driveText(ctx.summary);
    const ly = y + 27;
    const kw = pix(dc, 'LAST PLAY', x0 + 2, ly + 3, 1, HEX.dim);
    T(dc, clip(lp, cw - kw - 12, 10), x0 + 2 + kw + 6, ly, cw - kw - 12, 10, { font: bodyF(10) });
    if (dr) { const dw = pix(dc, 'DRIVE', x0 + 2, ly + 17, 1, HEX.dim); T(dc, clip(dr, cw - dw - 12, 10), x0 + 2 + dw + 6, ly + 14, cw - dw - 12, 10, { font: bodyF(10), color: C.dim }); }
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
// ---------- live: small ----------
async function liveSmall(data, ctx) {
  const sz = widgetSize('small');
  const style = liveStyle(['live', 'bug', 'duel']);
  const L = await liveCommon(data, ctx, ['fig', 'left']);
  const { g, A } = L;
  const club = data.club.abbr;
  const me = involves(g, club) ? club : g.home.abbr;
  const wc = winChance(ctx, g, club);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side, y0 = PAD.top;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', g.away.abbr, g.home.abbr, [A.logos[g.away.abbr], A.logos[g.home.abbr]]);
  CORNER = '#0b1020';
  if (style === 'live') {
    dc.setFillColor(C.live);
    dc.fillEllipse(new Rect(x0, y0 + 2, 6, 6));
    T(dc, quarterText(g), x0 + 10, y0 - 2, cw, 11, { font: boldF(11), color: C.live });
    let y = y0 + 15;
    [g.away, g.home].forEach((t, i) => {
      const other = i === 0 ? g.home : g.away;
      const sc = t.score || 0;
      if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x0, y + 2, 28, 28));
      scoreText(dc, sc, x0 + 34, y - 2, 60, 36, new Color(sc >= (other.score || 0) ? '#ffffff' : LOSE), 'left');
      if (g.sit && g.sit.poss === t.abbr && A.ball) drawArt(dc, A.ball, x0 + 36 + estW(String(sc), 36, 'cond'), y + 12, 40, 20, 2);
      y += 36;
    });
    const fp = fieldPos(g), dd = ddText(g);
    T(dc, dd, x0, y + 1, cw, 13, { font: dispI(13) });
    if (fp) T(dc, '· ' + fp.text, x0 + estW(dd, 13, 'cond') + 4, y + 2.5, 70, 11, { font: bodyF(11), color: C.dim });
    y += 20;
    if (wc) {
      fillRounded(dc, x0, y, cw, 7, 3.5, rgba('#ffffff', 0.14));
      fillRounded(dc, x0, y, Math.max(7, cw * wc.p), 7, 3.5, new Color(me === g.home.abbr ? stripColor(me) : stripColor(me)));
      T(dc, `Win ${me} ${Math.round(wc.p * 100)}%`, x0, y + 10, cw, 10, { font: bodyF(10), color: C.dim });
    }
    const toL = g.sit && (g.home.abbr === club ? g.sit.homeTO : g.sit.awayTO), toR = g.sit && (g.home.abbr === club ? g.sit.awayTO : g.sit.homeTO);
    if (toL != null) T(dc, `TO ${toL}-${toR}`, x0, y + 10, cw, 10, { font: bodyF(10), color: C.dim, align: 'right' });
  } else if (style === 'bug') {
    pix(dc, `WEEK ${data.week}`, x0, y0, PX, HEX.gold);
    drawBugStack(dc, A, x0 + 4, y0 + 18, cw - 8, g);
    if (wc) pixCenter(dc, `WIN ${me} ${Math.round(wc.p * 100)}%`, x0 + cw / 2, sz.h - PAD.bottom - 8, 1, '#8f98b3');
  } else {
    const sh = sz.h - PAD.top - PAD.bottom;
    drawStage(dc, A, x0, y0, cw, sh - 30, g.away.abbr, g.home.abbr, false);
    const feet = y0 + sh - 30 - 4;
    if (L.qbs[0]) drawSprite(dc, sprOf(A, L.qbs[0].key, 'fig'), x0 + cw * 0.2, feet, 2);
    if (L.qbs[1]) drawSprite(dc, sprOf(A, L.qbs[1].key, 'left'), x0 + cw * 0.8, feet, 2);
    const by = y0 + sh - 22;
    const sL = g.away.score || 0, sR = g.home.score || 0;
    T(dc, sL, x0 + 2, by - 6, 50, 24, { font: dispI(24), color: new Color(sL >= sR ? '#ffffff' : LOSE) });
    T(dc, sR, x0 + cw - 52, by - 6, 50, 24, { font: dispI(24), color: new Color(sR >= sL ? '#ffffff' : LOSE), align: 'right' });
    liveBadge(dc, sz.w / 2 + 11, by - 2, 'Q' + g.period, 10);
    const ln = (p, ab) => (p ? p.last : '');
    pixCenter(dc, `${ln(L.qbs[0])} VS ${ln(L.qbs[1])}`.toUpperCase(), sz.w / 2, sz.h - PAD.bottom - 8, 0.95, '#c9d0e4');
    // crowd tint strip behind the lower text
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- slate and ticker ----------
function oddsFavourite(g) {
  const m = /^([A-Z]{2,3})\s+-(\d+(?:\.\d)?)/.exec(g.odds || '');
  return m ? { abbr: abbrOf(m[1]), spread: +m[2] } : null;
}
function flagOf(g) {
  if (g.state === 'in') {
    if (g.sit && g.sit.redZone) return ['RED ZONE', HEX.live];
    const fav = oddsFavourite(g);
    if (fav && fav.spread >= 6) { const t = g.home.abbr === fav.abbr ? g.home : g.away, o = t === g.home ? g.away : g.home; if ((t.score || 0) < (o.score || 0)) return ['UPSET?', HEX.live]; }
    if (g.period >= 4 && Math.abs((g.home.score || 0) - (g.away.score || 0)) <= 8) return ['CLOSE', HEX.gold];
  }
  if (g.state === 'post') {
    const fav = oddsFavourite(g);
    if (fav && fav.spread >= 6) { const t = g.home.abbr === fav.abbr ? g.home : g.away, o = t === g.home ? g.away : g.home; if ((t.score || 0) < (o.score || 0)) return ['UPSET', HEX.live]; }
  }
  return null;
}
const statusLine = (g) => (g.state === 'pre' ? clockAmPm(new Date(g.kick)).replace(/ [AP]M/, '') : quarterText(g));
function slateOrder(board, club) {
  const rank = (g) => (involves(g, club) ? 0 : g.state === 'in' ? 1 : g.state === 'pre' ? 2 : 3);
  return board.slice().sort((a, b) => rank(a) - rank(b) || a.kick - b.kick);
}
// A two-row game cell: logos, abbreviations, scores, status and flag
function gameCell(dc, A, x, y, w, h, g, club, opts = {}) {
  const mine = involves(g, club);
  fillRounded(dc, x, y, w, h, 9, rgba('#080c1a', 0.62));
  if (mine) strokeRounded(dc, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 8.5, 1.5, new Color(HEX.live));
  const rowH = opts.rowH || 17;
  [g.away, g.home].forEach((t, i) => {
    const ry = y + 5 + i * rowH;
    const o = i === 0 ? g.home : g.away;
    const lose = g.state !== 'pre' && (t.score || 0) < (o.score || 0);
    if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x + 7, ry, 15, 15));
    T(dc, t.abbr, x + 26, ry - 0.5, 40, 12.5, { font: semiF(12.5), color: lose ? new Color('#7f88a4') : C.chalk });
    if (g.state !== 'pre') T(dc, t.score == null ? '' : t.score, x + w - (opts.scoreInset || 8) - 40, ry - 2, 40, 17, { font: disp(17), color: lose ? new Color('#7f88a4') : C.chalk, align: 'right' });
  });
  if (opts.status !== false) {
    const sy = y + 5 + 2 * rowH + 1;
    T(dc, statusLine(g), x + 7, sy, w * 0.5, 9.5, { font: bodyF(9.5), color: g.state === 'in' ? C.dim : C.dim });
    const fl = flagOf(g);
    if (fl) T(dc, fl[0], x + w - 8 - w * 0.4, sy, w * 0.4, 9.5, { font: boldF(9.5), color: new Color(fl[1]), align: 'right' });
    else if (g.state === 'in') T(dc, g.sit && g.sit.poss ? g.sit.poss + ' ball' : '', x + w - 8 - w * 0.4, sy, w * 0.4, 9.5, { font: bodyF(9.5), color: C.dim, align: 'right' });
  }
}
// The bottom-line ticker bar: the logo chip, then compact scores in turn
function tickerBar(dc, A, x, y, w, h, games, label) {
  fillRounded(dc, x, y, w, h, 7, rgba('#05070f', 0.85));
  fillRounded(dc, x, y, 36, h, 7, new Color(HEX.gold));
  T(dc, label || 'RV', x, y + (h - 14) / 2 - 0.5, 36, 14, { font: dispI(14), color: new Color('#1a1400'), align: 'center' });
  let cx = x + 44;
  for (const g of games) {
    const live = g.state !== 'pre';
    const need = live ? 76 : 80;
    if (cx + need > x + w - 4) break;
    if (live) {
      if (A.logos[g.away.abbr]) dc.drawImageInRect(A.logos[g.away.abbr], new Rect(cx, y + (h - 13) / 2, 13, 13));
      T(dc, g.away.score || 0, cx + 15, y + (h - 14) / 2 - 1, 22, 14, { font: disp(14) });
      if (A.logos[g.home.abbr]) dc.drawImageInRect(A.logos[g.home.abbr], new Rect(cx + 36, y + (h - 13) / 2, 13, 13));
      T(dc, g.home.score || 0, cx + 51, y + (h - 14) / 2 - 1, 22, 14, { font: disp(14) });
    } else {
      T(dc, statusLine(g), cx, y + (h - 10) / 2, 32, 10, { font: bodyF(9.5), color: C.dim });
      if (A.logos[g.away.abbr]) dc.drawImageInRect(A.logos[g.away.abbr], new Rect(cx + 31, y + (h - 12) / 2, 12, 12));
      T(dc, '@', cx + 44, y + (h - 10) / 2, 10, 10, { font: boldF(9.5), color: C.dim });
      if (A.logos[g.home.abbr]) dc.drawImageInRect(A.logos[g.home.abbr], new Rect(cx + 55, y + (h - 12) / 2, 12, 12));
    }
    cx += need + 6;
    R(dc, cx - 4, y + 5, 1, h - 10, rgba('#ffffff', 0.12));
  }
}
const liveCount = (board) => board.filter((g) => g.state === 'in').length;
async function slateAssets(data, games, keys = []) {
  const ab = [...new Set(games.flatMap((g) => [g.away.abbr, g.home.abbr]))];
  return loadAssets(data, ab.concat([data.club.abbr]), keys, ['fig', 'cheer']);
}
// The day's top performer: the biggest yardage leader among the board's games (his sprite when we have it)
function topPerformer(data, board) {
  const espnMap = byEspnId(data);
  let best = null;
  board.filter((g) => g.state !== 'pre').forEach((g) => {
    const idToAbbr = { [String(g.home.id)]: g.home.abbr, [String(g.away.id)]: g.away.abbr };
    g.leaders.forEach((c) => arr(c.leaders).forEach((l) => {
      const a = l.athlete || {};
      const v = l.value || 0;
      const score = /passing/i.test(c.name) ? v * 0.55 : v;
      const pl = a.id ? espnMap[String(a.id)] : null;
      if (!best || score + (pl ? 3 : 0) > best.score) best = { score: score + (pl ? 3 : 0), abbr: idToAbbr[String((l.team || {}).id)] || g.home.abbr, name: a.displayName || a.shortName, short: a.shortName || '', line: l.displayValue, cat: c.name, pl, g };
    }));
  });
  return best;
}
const performerLine = (p) => prettyLine(p.line).replace(/^(\d+\/\d+) · /, '$1 · ');
async function slateLarge(data, ctx) {
  const sz = widgetSize('large');
  const club = data.club.abbr;
  const games = slateOrder(ctx.board, club);
  const top = topPerformer(data, ctx.board);
  const A = await slateAssets(data, games, top && top.pl ? [top.pl.key] : []);
  const dc = backgroundCtx(sz.w, sz.h, 'league', club, null);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  const day = DAYS[NOW.getDay()].toUpperCase();
  pix(dc, `WEEK ${data.week} · ${day} GAMES`, x0, y + 1, PX, HEX.gold);
  const n = liveCount(ctx.board);
  if (n) liveBadge(dc, x0 + cw, y - 2, `${n} live`, 11);
  y += 17;
  const cellW = (cw - 8) / 2, cellH = 52;
  games.slice(0, 6).forEach((g, i) => gameCell(dc, A, x0 + (i % 2) * (cellW + 8), y + Math.floor(i / 2) * (cellH + 6), cellW, cellH, g, club));
  y += 3 * (cellH + 6) + 2;
  const sh = sz.h - PAD.bottom - 14 - y;
  if (top) {
    drawStage(dc, A, x0, y, cw, sh, top.abbr, top.abbr, true);
    if (top.pl) drawSprite(dc, sprOf(A, top.pl.key, 'cheer'), x0 + cw * 0.14, y + sh - 4, 3);
    const bx = x0 + cw * 0.24, bw = cw * 0.74 - 8;
    fillRounded(dc, bx, y + sh - 40, bw, 34, 9, rgba('#080c1a', 0.78));
    pix(dc, 'TOP PERFORMER SO FAR', bx + 9, y + sh - 36, 1, HEX.gold);
    const nm = top.pl ? top.pl.last : (top.short || top.name).split(' ').slice(-1)[0];
    const ns = nameStrip(dc, nm, bx + 9, y + sh - 25, top.abbr, 12, 'left', 100);
    T(dc, clip(performerLine(top), bw - ns.w - 22, 11.5), bx + 9 + ns.w + 7, y + sh - 23, bw - ns.w - 20, 11.5, { font: boldF(11.5) });
  }
  pix(dc, `${data.season} · WK ${data.week}`, x0, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function slateMedium(data, ctx) {
  const sz = widgetSize('medium');
  const club = data.club.abbr;
  const games = slateOrder(ctx.board, club);
  const style = tickStyle(['ticker', 'bottom']);
  const top = topPerformer(data, ctx.board);
  const A = await slateAssets(data, games, top && top.pl ? [top.pl.key] : []);
  const dc = backgroundCtx(sz.w, sz.h, style === 'bottom' && involves(ctx.board[0] || games[0], club) ? 'solo' : 'league', club, null);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  const n = liveCount(ctx.board);
  if (style === 'ticker') {
    const pages = Math.max(1, Math.ceil(games.length / 4));
    const page = pages === 1 ? 0 : Math.floor(NOWMS / (10 * MIN)) % pages;
    pix(dc, `SCORES · PAGE ${page + 1} OF ${pages}`, x0, y + 1, PX, HEX.gold);
    if (n) liveBadge(dc, x0 + cw, y - 2, `${n} live`, 11);
    y += 16;
    const cellW = (cw - 6) / 2, cellH = 44;
    games.slice(page * 4, page * 4 + 4).forEach((g, i) => gameCell(dc, A, x0 + (i % 2) * (cellW + 6), y + Math.floor(i / 2) * (cellH + 4), cellW, cellH, g, club, { status: false, rowH: 16, scoreInset: 52 }));
    // status at the cell's right edge for medium
    games.slice(page * 4, page * 4 + 4).forEach((g, i) => {
      const cx = x0 + (i % 2) * (cellW + 6), cy = y + Math.floor(i / 2) * (cellH + 4);
      const live = g.state === 'in';
      const lines = g.state === 'in' ? [quarterText(g).split(' · ')[0], quarterText(g).split(' · ')[1] || ''] : g.state === 'post' ? ['Final', ''] : [statusLine(g), ''];
      T(dc, lines[0], cx + cellW - 44, cy + 11, 38, 10, { font: boldF(10), color: live ? C.live : C.dim, align: 'right' });
      if (lines[1]) T(dc, lines[1], cx + cellW - 44, cy + 23, 38, 10, { font: boldF(10), color: C.live, align: 'right' });
    });
    y += 2 * (cellH + 4);
    const upcoming = games.filter((g) => g.state === 'pre');
    tickerBar(dc, A, x0, sz.h - PAD.bottom - 24, cw, 24, upcoming.length ? upcoming : games.slice(4), 'NEXT');
  } else {
    pix(dc, `NFL · WEEK ${data.week}`, x0, y + 1, PX, HEX.gold);
    if (n) liveBadge(dc, x0 + cw, y - 2, `${n} live`, 11);
    y += 17;
    const hl = top;
    if (hl && hl.pl) drawSprite(dc, sprOf(A, hl.pl.key, 'cheer'), x0 + 18, y + 60, 2);
    fillRounded(dc, x0 + 42, y, cw - 42, 62, 10, rgba('#080c1a', 0.75));
    if (hl) {
      const nm = hl.pl ? hl.pl.last : (hl.short || hl.name).split(' ').slice(-1)[0];
      T(dc, clip(`${nm} ${performerLine(hl)}`, cw - 62, 13), x0 + 52, y + 7, cw - 62, 13, { font: boldF(13) });
      const words = (hl.g.headline || `${hl.g.away.abbr} ${hl.g.away.score}, ${hl.g.home.abbr} ${hl.g.home.score}`).split(' ');
      const lines = ['', ''];
      let li = 0;
      words.forEach((wd) => { if (li === 0 && estW(lines[0] + ' ' + wd, 10.5) > cw - 66) li = 1; lines[li] += (lines[li] ? ' ' : '') + wd; });
      T(dc, clip(lines[0], cw - 62, 10.5), x0 + 52, y + 27, cw - 62, 10.5, { font: bodyF(10.5), color: C.dim });
      if (lines[1]) T(dc, clip(lines[1], cw - 62, 10.5), x0 + 52, y + 41, cw - 62, 10.5, { font: bodyF(10.5), color: C.dim });
    }
    tickerBar(dc, A, x0, sz.h - PAD.bottom - 26, cw, 26, games.filter((g) => g.state !== 'pre').concat(games.filter((g) => g.state === 'pre')));
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function slateSmall(data, ctx) {
  const sz = widgetSize('small');
  const club = data.club.abbr;
  const games = slateOrder(ctx.board, club);
  const A = await slateAssets(data, games);
  const dc = backgroundCtx(sz.w, sz.h, 'league', club, null);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  const pages = Math.max(1, Math.ceil(games.length / 2));
  const page = pages === 1 ? 0 : Math.floor(NOWMS / (10 * MIN)) % pages;
  pix(dc, `SCORES · ${page + 1}/${pages}`, x0, PAD.top + 1, PX, HEX.gold);
  let y = PAD.top + 14;
  games.slice(page * 2, page * 2 + 2).forEach((g, i) => {
    gameCell(dc, A, x0, y + i * 52, cw, 48, g, club, { status: false, rowH: 16, scoreInset: 48 });
    const lt = g.state === 'in' ? quarterText(g).split(' · ')[0] : g.state === 'post' ? 'F' : statusLine(g);
    T(dc, lt, x0 + cw - 36, y + i * 52 + 17, 30, 10, { font: boldF(10), color: g.state === 'in' ? C.live : C.dim, align: 'right' });
  });
  const n = liveCount(ctx.board);
  const mine = games.some((g) => involves(g, club));
  T(dc, mine ? 'Your game first' : 'League scores', x0, sz.h - PAD.bottom - 11, cw, 10, { font: bodyF(10), color: C.dim });
  if (n > 0) T(dc, `${n} live`, x0, sz.h - PAD.bottom - 11, cw, 10, { font: boldF(10), color: new Color(HEX.gold), align: 'right' });
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
// The bottom line, large: the headline over the performer on the turf, the live games with context, the ticker bar
async function slateLargeBottom(data, ctx) {
  const sz = widgetSize('large');
  const club = data.club.abbr;
  const games = slateOrder(ctx.board, club);
  const top = topPerformer(data, ctx.board);
  const A = await slateAssets(data, games, top && top.pl ? [top.pl.key] : []);
  const dc = backgroundCtx(sz.w, sz.h, 'league', club, null);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  pix(dc, `BOTTOM LINE · WEEK ${data.week}`, x0, y + 1, PX, HEX.gold);
  const live = liveCount(ctx.board), fin = ctx.board.filter((g) => g.state === 'post').length;
  liveBadge(dc, x0 + cw, y - 2, `${live} live · ${fin} final`, 11);
  y += 17;
  const sh = 92;
  drawStage(dc, A, x0, y, cw, sh, top ? top.abbr : club, top ? top.abbr : club, false);
  if (top && top.pl) drawSprite(dc, sprOf(A, top.pl.key, 'cheer'), x0 + 28, y + sh - 3, 3);
  fillRounded(dc, x0 + 60, y + 38, cw - 68, 46, 9, rgba('#080c1a', 0.78));
  pix(dc, 'HEADLINE', x0 + 69, y + 43, 1, HEX.gold);
  if (top) {
    const nm = top.pl ? top.pl.last : (top.short || top.name).split(' ').slice(-1)[0];
    T(dc, clip(`${nm} ${performerLine(top)}`, cw - 88, 12.5), x0 + 69, y + 55, cw - 88, 12.5, { font: boldF(12.5) });
    T(dc, clip(top.g.headline || `${top.g.away.abbr} ${top.g.away.score}, ${top.g.home.abbr} ${top.g.home.score}`, cw - 88, 10), x0 + 69, y + 69, cw - 88, 10, { font: bodyF(10), color: C.dim });
  }
  y += sh + 6;
  const shown = games.filter((g) => g.state !== 'pre').slice(0, 5);
  shown.forEach((g) => {
    fillRounded(dc, x0, y, cw, 36, 9, rgba('#080c1a', 0.62));
    const mine = involves(g, club);
    if (mine) strokeRounded(dc, x0 + 0.75, y + 0.75, cw - 1.5, 34.5, 8.5, 1.5, new Color(HEX.live));
    const lead = (g.away.score || 0) >= (g.home.score || 0) ? g.away : g.home;
    if (A.logos[lead.abbr]) dc.drawImageInRect(A.logos[lead.abbr], new Rect(x0 + 8, y + 9, 18, 18));
    T(dc, `${g.away.abbr} ${g.away.score || 0} · ${g.home.abbr} ${g.home.score || 0}`, x0 + 34, y + 3.5, cw - 100, 13, { font: semiF(13) });
    const fl = flagOf(g);
    const ctxLine = fl ? fl[0] === 'UPSET?' || fl[0] === 'UPSET' ? `Upset alert: ${oddsFavourite(g) ? oddsFavourite(g).abbr : ''} was a ${oddsFavourite(g) ? oddsFavourite(g).spread : ''}-pt favourite` : fl[0] === 'CLOSE' ? `One-score game${g.sit && g.sit.poss ? ', ' + g.sit.poss + ' ball' : ''}` : 'In the red zone' : g.sit && g.sit.dd ? `${g.sit.dd}${g.sit.spot ? ' at ' + g.sit.spot.side + ' ' + g.sit.spot.yd : ''}` : g.headline || '';
    T(dc, clip(ctxLine, cw - 100, 10), x0 + 34, y + 19.5, cw - 100, 10, { font: bodyF(10), color: fl ? new Color(fl[1] === HEX.gold ? HEX.gold : fl[1]) : C.dim });
    T(dc, g.state === 'post' ? 'Final' : quarterText(g), x0 + cw - 72, y + 11, 64, 11, { font: boldF(11), color: g.state === 'in' ? C.live : C.dim, align: 'right' });
    y += 38;
  });
  // leaders today
  const ld = top;
  if (ld) {
    fillRounded(dc, x0, y, cw, 24, 8, rgba('#080c1a', 0.55));
    const kw = pix(dc, 'LEADERS TODAY', x0 + 8, y + 9.5, 1, HEX.dim);
    T(dc, clip(`${(ld.short || '').split(' ').slice(-1)[0]} ${performerLine(ld)}`, cw - kw - 24, 10.5), x0 + 8 + kw + 6, y + 5.5, cw - kw - 20, 10.5, { font: bodyF(10.5) });
  }
  tickerBar(dc, A, x0, sz.h - PAD.bottom - 26, cw, 26, games.filter((g) => g.state === 'pre').concat(games.filter((g) => g.state !== 'pre')));
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- shared: rings, the club's side of a game ----------
function ringArc(dc, cx, cy, r, lw, from, to, color) {
  const p = new Path();
  const n = Math.max(2, Math.ceil((to - from) * 60));
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + 2 * Math.PI * (from + ((to - from) * i) / n);
    const pt = new Point(cx + r * Math.cos(a), cy + r * Math.sin(a));
    if (i) p.addLine(pt); else p.move(pt);
  }
  dc.addPath(p); dc.setStrokeColor(color); dc.setLineWidth(lw); dc.strokePath();
}
const upDown = (d) => (d > 0 ? ['▲', HEX.up] : ['▼', HEX.live]);
const oddsDelta = (data) => (data.odds && data.odds.prev != null ? Math.round((data.odds.playoffs - data.odds.prev) * 100) : null);
const seedNow = (data) => { const s = (data.odds && data.odds.seeds) || []; const m = Math.max(...s, 0); return m > 0 ? s.indexOf(m) + 1 : null; };
const ordinalN = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : Math.min(n % 10, 4) % 4] || 'th');
const wlText = (c) => `${c.w}-${c.l}${c.t ? '-' + c.t : ''}`;
function resultWord(g, club) {
  const s = sides(g, club);
  const a = s.me.score || 0, b = s.opp.score || 0;
  return a > b ? 'W' : a < b ? 'L' : 'T';
}
const WLC = { W: HEX.up, L: HEX.live, T: HEX.gold };
const clubSideFirst = (g, club) => { const s = sides(g, club); return involves(g, club) ? [s.me, s.opp] : [g.away, g.home]; };

// ---------- the final ----------
async function finalCommon(data, ctx) {
  const g = ctx.game, club = data.club.abbr;
  const espnMap = byEspnId(data), leaders = clubLeaders(g, ctx.summary, espnMap);
  const [me, opp] = clubSideFirst(g, club);
  const qb = qbFor(data, espnMap, leaders, me.abbr);
  const hand = playerFor(data, espnMap, hotHand(leaders[me.abbr]));
  const keys = [qb, hand].filter(Boolean).map((p) => p.key);
  const A = await loadAssets(data, [me.abbr, opp.abbr], keys, ['fig', 'left', 'cheer']);
  return { g, A, club, me, opp, leaders, qb, hand, handRaw: hotHand(leaders[me.abbr]), oppRaw: hotHand(leaders[opp.abbr]), oppQbRaw: arr(leaders[opp.abbr]).find((l) => /passing/i.test(l.cat)),
    myQbRaw: arr(leaders[me.abbr]).find((l) => /passing/i.test(l.cat)) };
}
function oddsNote(dc, data, x, y, w, size = 11) {
  const d = oddsDelta(data);
  let s = `Playoffs ${pct(data.odds.playoffs)}`;
  T(dc, s, x, y, w, size, { font: bodyF(size), color: C.dim, align: 'right' });
  if (d) { const [ar, col] = upDown(d); T(dc, `${ar} ${Math.abs(d)}`, x, y, w - estW(s, size) - 4, size, { font: boldF(size), color: new Color(col), align: 'right' }); }
}
async function finalMedium(data, ctx) {
  const sz = widgetSize('medium');
  const F = await finalCommon(data, ctx);
  const { g, A, me, opp } = F;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', me.abbr, opp.abbr, [A.logos[me.abbr], A.logos[opp.abbr]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  pix(dc, `FINAL · WEEK ${data.week}`, x0, y + 1, PX, HEX.gold);
  oddsNote(dc, data, x0 + cw - 150, y - 2, 150, 11);
  y += 15;
  const a = me.score || 0, b = opp.score || 0;
  if (A.logos[me.abbr]) dc.drawImageInRect(A.logos[me.abbr], new Rect(x0, y + 3, 30, 30));
  scoreText(dc, a, x0 + 34, y - 3, 64, 40, new Color(a >= b ? '#ffffff' : LOSE), 'left');
  T(dc, 'FINAL', x0 + cw / 2 - 25, y + 14, 50, 11, { font: dispI(11), color: C.dim, align: 'center' });
  scoreText(dc, b, x0 + cw - 98, y - 3, 64, 40, new Color(b >= a ? '#ffffff' : LOSE), 'right');
  if (A.logos[opp.abbr]) dc.drawImageInRect(A.logos[opp.abbr], new Rect(x0 + cw - 30, y + 3, 30, 30));
  y += 42;
  const bh = sz.h - PAD.bottom - y;
  drawStage(dc, A, x0, y, 112, bh, me.abbr, me.abbr, false);
  const feet = y + bh - 3;
  if (F.qb) drawSprite(dc, sprOf(A, F.qb.key, 'cheer'), x0 + 34, feet, 2);
  if (F.hand) drawSprite(dc, sprOf(A, F.hand.key, 'cheer'), x0 + 76, feet, 2);
  const tx = x0 + 122, tw = cw - 122;
  const line = (raw, pl, yy) => {
    if (!raw) return;
    const nm = pl ? pl.last : (raw.short || raw.name).split(' ').slice(-1)[0];
    const ns = nameStrip(dc, nm, tx, yy, me.abbr, 12, 'left', 90);
    T(dc, clip(prettyLine(raw.line), tw - ns.w - 8, 11), tx + ns.w + 7, yy + 1.5, tw - ns.w - 8, 11, { font: boldF(11) });
  };
  line(F.myQbRaw, F.qb, y + 2);
  line(F.handRaw, F.hand, y + 26);
  if (F.oppRaw || F.oppQbRaw) {
    const o = F.oppQbRaw && /TD/.test(F.oppQbRaw.line) ? F.oppQbRaw : F.oppRaw || F.oppQbRaw;
    const nm = (o.short || o.name).split(' ').slice(-1)[0];
    const td = /(\d+) TD/.exec(o.line);
    T(dc, clip(`${nm} ${td ? td[1] + ' TD' : prettyLine(o.line)} in the ${resultWord(g, F.club) === 'W' ? 'loss' : 'win'}`, tw, 10.5), tx, y + 52, tw, 10.5, { font: bodyF(10.5), color: C.dim });
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function finalLarge(data, ctx) {
  const sz = widgetSize('large');
  const F = await finalCommon(data, ctx);
  const { g, A, me, opp } = F;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', me.abbr, opp.abbr, [A.logos[me.abbr], A.logos[opp.abbr]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  pix(dc, `FINAL · WEEK ${data.week}`, x0, y + 1, PX, HEX.gold);
  oddsNote(dc, data, x0 + cw - 150, y - 2, 150, 11);
  y += 16;
  const a = me.score || 0, b = opp.score || 0;
  if (A.logos[me.abbr]) dc.drawImageInRect(A.logos[me.abbr], new Rect(x0, y + 4, 34, 34));
  scoreText(dc, a, x0 + 40, y - 2, 70, 46, new Color(a >= b ? '#ffffff' : LOSE), 'left');
  T(dc, 'FINAL', x0 + cw / 2 - 25, y + 17, 50, 12, { font: dispI(12), color: C.dim, align: 'center' });
  scoreText(dc, b, x0 + cw - 110, y - 2, 70, 46, new Color(b >= a ? '#ffffff' : LOSE), 'right');
  if (A.logos[opp.abbr]) dc.drawImageInRect(A.logos[opp.abbr], new Rect(x0 + cw - 34, y + 4, 34, 34));
  y += 48;
  const sh = 92;
  drawStage(dc, A, x0, y, cw, sh, me.abbr, opp.abbr, false);
  const feet = y + sh - 4;
  const row = [[F.qb, 0.2], [F.hand, 0.4]];
  row.forEach(([p, at]) => { if (p) drawSprite(dc, sprOf(A, p.key, 'cheer'), x0 + cw * at, feet, 3); });
  const stat = (raw) => (raw ? prettyLine(raw.line).split(' · ').slice(0, 2).join(' · ') : '');
  const tx = x0 + cw * 0.5, tw = cw * 0.48 - 8;
  fillRounded(dc, tx - 6, y + 40, tw + 8, 46, 9, rgba('#080c1a', 0.74));
  [[F.myQbRaw, F.qb, y + 44], [F.handRaw, F.hand, y + 63]].forEach(([raw, pl, yy]) => {
    if (!raw) return;
    const nm = pl ? pl.last : (raw.short || raw.name).split(' ').slice(-1)[0];
    const ns = nameStrip(dc, nm, tx, yy, me.abbr, 10, 'left', 70);
    T(dc, clip(stat(raw), tw - ns.w - 6, 9.5), tx + ns.w + 5, yy + 1, tw - ns.w - 6, 9.5, { font: boldF(9.5) });
  });
  y += sh + 8;
  lineScore(dc, A, x0 + (cw - 277) / 2, y, g, F.leaders);
  y += 117 + 9;
  fillRounded(dc, x0, y, cw, 26, 9, rgba('#080c1a', 0.62));
  const d = oddsDelta(data);
  const parts = [`${data.club.place} ${data.club.division}`.toUpperCase(), `${wlText(data.club)}`];
  pix(dc, `PLAYOFFS ${pct(data.odds.playoffs)}`, x0 + 9, y + 10.5, 1.15, HEX.gold);
  if (d) { const [ar, col] = upDown(d); T(dc, `${ar}${Math.abs(d)}`, x0 + 9 + pixW(`PLAYOFFS ${pct(data.odds.playoffs)}`) * 1.15 + 6, y + 6, 40, 11, { font: boldF(11), color: new Color(col) }); }
  T(dc, parts.join(' · '), x0 + cw - 190, y + 6, 181, 11, { font: boldF(11), color: C.dim, align: 'right' });
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 5, 0.95, '#6d7896');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function finalSmall(data, ctx) {
  const sz = widgetSize('small');
  const F = await finalCommon(data, ctx);
  const { g, A, me, opp } = F;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', me.abbr, opp.abbr, [A.logos[me.abbr], A.logos[opp.abbr]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  const res = resultWord(g, F.club);
  pix(dc, `FINAL · WK ${data.week}`, x0, PAD.top + 1, PX, HEX.gold);
  let y = PAD.top + 14;
  [me, opp].forEach((t, i) => {
    const o = i === 0 ? opp : me;
    const sc = t.score || 0;
    if (A.logos[t.abbr]) dc.drawImageInRect(A.logos[t.abbr], new Rect(x0, y + 2, 28, 28));
    scoreText(dc, sc, x0 + 34, y - 2, 60, 36, new Color(sc >= (o.score || 0) ? '#ffffff' : LOSE), 'left');
    y += 35;
  });
  const w = 26;
  fillRounded(dc, x0, y + 4, w, 18, 5, new Color(WLC[res]));
  T(dc, res, x0, y + 5.5, w, 14, { font: dispI(14), color: Color.white(), align: 'center' });
  T(dc, me.rec || wlText(data.club), x0 + w + 8, y + 6, 70, 13, { font: boldF(13) });
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- preview: the day before ----------
async function previewAssets(data) {
  const n = data.next, club = data.club.abbr;
  const myQb = arr((data.top || {})[club]).find((k) => k.startsWith('QB:'));
  const oppQb = arr((data.top || {})[n.opp]).find((k) => k.startsWith('QB:'));
  const keys = [myQb, oppQb].filter(Boolean);
  const A = await loadAssets(data, [club, n.opp], keys, ['fig', 'left']);
  return { A, myQb, oppQb };
}
const winBar = (dc, x, y, w, p, ca, cb, h = 8) => {
  fillRounded(dc, x, y, w, h, h / 2, new Color(cb));
  fillRounded(dc, x, y, Math.max(h, w * p), h, h / 2, new Color(ca));
};
const lineText = (data) => { const n = data.next; const l = n.line; return l == null ? '' : `${l >= 0 ? data.club.abbr + ' -' + l : n.opp + ' -' + Math.abs(l)}`; };
async function previewLarge(data) {
  const sz = widgetSize('large');
  const { A, myQb, oppQb } = await previewAssets(data);
  const club = data.club.abbr, n = data.next;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', club, n.opp, [A.logos[club], A.logos[n.opp]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  let y = PAD.top;
  pix(dc, `NEXT GAME · WEEK ${n.week}`, x0, y + 1, PX, HEX.gold);
  T(dc, `in ${untilText(Date.parse(n.kickoff) - NOWMS)}`, x0 + cw - 120, y - 2, 120, 11, { font: boldF(11), color: new Color(HEX.gold), align: 'right' });
  y += 17;
  const sh = 142;
  drawStage(dc, A, x0, y, cw, sh, club, n.opp, false);
  const lgS = 30;
  if (A.logos[club]) dc.drawImageInRect(A.logos[club], new Rect(x0 + cw * 0.24 - lgS / 2, y + 8, lgS, lgS));
  if (A.logos[n.opp]) dc.drawImageInRect(A.logos[n.opp], new Rect(x0 + cw * 0.76 - lgS / 2, y + 8, lgS, lgS));
  if (myQb) drawSprite(dc, sprOf(A, myQb, 'fig'), x0 + cw * 0.14, y + sh - 6, 3);
  if (oppQb) drawSprite(dc, sprOf(A, oppQb, 'left'), x0 + cw * 0.86, y + sh - 6, 3);
  fillRounded(dc, x0 + cw * 0.5 - 72, y + 62, 144, 56, 10, rgba('#080c1a', 0.78));
  T(dc, kickText(n.kickoff).toUpperCase(), x0 + cw * 0.5 - 72, y + 66, 144, 22, { font: dispI(22), align: 'center' });
  T(dc, `${n.home ? 'vs' : '@'} ${tm(n.opp)[0]}`, x0 + cw * 0.5 - 72, y + 93, 144, 12, { font: boldF(11), color: C.chalk, align: 'center' });
  y += sh + 8;
  // win chance
  fillRounded(dc, x0, y, cw, 40, 10, rgba('#080c1a', 0.62));
  const wp = n.win;
  if (wp != null) {
    T(dc, `${Math.round(wp * 100)}%`, x0 + 10, y + 5, 60, 20, { font: dispI(20) });
    T(dc, `win ${n.home ? 'vs' : '@'} ${n.opp}`, x0 + 10 + estW(`${Math.round(wp * 100)}%`, 20, 'cond') + 8, y + 11, 90, 11, { font: bodyF(11), color: C.dim });
    winBar(dc, x0 + 10, y + 29, cw - 20, wp, stripColor(club) === '#101820' ? secondary(club) : mixHex(stripColor(club), '#ffffff', 0.25), stripColor(n.opp));
  } else T(dc, 'Win chance after the next update', x0 + 10, y + 12, cw - 20, 12, { color: C.dim });
  T(dc, [lineText(data), n.roof === 'dome' || n.roof === 'closed' ? 'dome' : 'outdoors'].filter(Boolean).join(' · '), x0 + cw - 150, y + 6, 140, 11, { font: bodyF(11), color: C.dim, align: 'right' });
  T(dc, `${wlText(data.club)} · ${data.club.place} ${data.club.division}`, x0 + cw - 190, y + 19, 180, 10, { font: bodyF(10), color: C.dim, align: 'right' });
  y += 48;
  // playoff tiles
  const half = (cw - 8) / 2;
  [['PLAYOFFS', pct(data.odds.playoffs), `seed ${seedNow(data) || ''}`.trim()], ['DIVISION', pct(data.odds.divWin), `${data.club.division}`]].forEach(([k, v, sub], i) => {
    const bx = x0 + i * (half + 8);
    fillRounded(dc, bx, y, half, 46, 10, rgba('#080c1a', 0.62));
    pix(dc, k, bx + 9, y + 7, 1, HEX.dim);
    T(dc, v, bx + 9, y + 17, 80, 22, { font: dispI(22) });
    T(dc, sub, bx + half - 94, y + 25, 86, 10, { font: bodyF(10), color: C.dim, align: 'right' });
  });
  y += 54;
  // injuries
  const inj = arr(data.injuries);
  const ih = sz.h - PAD.bottom - 14 - y;
  fillRounded(dc, x0, y, cw, ih, 10, rgba('#080c1a', 0.55));
  const last = data.last;
  let iy = y + 8;
  if (last) {
    pix(dc, 'LAST GAME', x0 + 9, iy, 1, HEX.dim);
    T(dc, `${last.result} ${last.for}-${last.against} ${last.home ? 'vs' : '@'} ${last.opp}`, x0 + 9 + 66, iy - 4, cw - 90, 12, { font: boldF(12), color: new Color(WLC[last.result] || '#ffffff') });
    iy += 22;
  }
  pix(dc, 'INJURY REPORT', x0 + 9, iy, 1, HEX.dim);
  if (!inj.length) T(dc, 'Nobody listed', x0 + 9, iy + 14, cw - 18, 11, { color: C.dim });
  inj.slice(0, Math.max(1, Math.floor((y + ih - iy - 14) / 22))).forEach((p, i) => {
    const ry = iy + 12 + i * 22;
    nameStrip(dc, p.last, x0 + 9, ry, club, 11.5, 'left', 110);
    T(dc, `${p.pos} · ${p.status}${p.part ? ' · ' + p.part : ''}`, x0 + 128, ry + 2.5, cw - 140, 10.5, { font: bodyF(10.5), color: p.status === 'Out' || p.status === 'IR' ? new Color(HEX.live) : C.dim });
  });
  pix(dc, `${data.season} · WK ${data.week}`, x0, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function previewMedium(data) {
  const sz = widgetSize('medium');
  const { A, myQb, oppQb } = await previewAssets(data);
  const club = data.club.abbr, n = data.next;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', club, n.opp, [A.logos[club], A.logos[n.opp]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  const lw = cw - 118;
  let y = PAD.top;
  pix(dc, `NEXT · WEEK ${n.week}`, x0, y + 1, PX, HEX.gold);
  T(dc, `in ${untilText(Date.parse(n.kickoff) - NOWMS)}`, x0 + lw - 90, y - 2, 90, 11, { font: boldF(11), color: new Color(HEX.gold), align: 'right' });
  y += 16;
  if (A.logos[n.opp]) dc.drawImageInRect(A.logos[n.opp], new Rect(x0, y, 34, 34));
  T(dc, `${n.home ? 'vs' : '@'} ${n.opp}`, x0 + 40, y - 1, lw - 40, 26, { font: dispI(26) });
  T(dc, `${tm(n.opp)[0]}${n.oppRec ? ' · ' + n.oppRec : ''}`, x0 + 40, y + 27, lw - 40, 10, { font: bodyF(10), color: C.dim });
  y += 40;
  T(dc, kickText(n.kickoff), x0, y, lw, 15, { font: dispI(15) });
  T(dc, [lineText(data), n.roof === 'dome' ? 'dome' : ''].filter(Boolean).join(' · '), x0 + lw - 110, y + 2, 110, 10.5, { font: bodyF(10.5), color: C.dim, align: 'right' });
  y += 22;
  if (n.win != null) {
    T(dc, `${Math.round(n.win * 100)}%`, x0, y - 3, 50, 17, { font: dispI(17) });
    T(dc, `win ${n.home ? 'vs' : '@'} ${n.opp}`, x0 + estW(`${Math.round(n.win * 100)}%`, 17, 'cond') + 8, y, 90, 11, { font: bodyF(11), color: C.dim });
    winBar(dc, x0, y + 17, lw, n.win, mixHex(stripColor(club), '#ffffff', 0.25), stripColor(n.opp), 7);
  }
  const px = x0 + lw + 10, pw = 108, ph = sz.h - PAD.top - PAD.bottom;
  drawStage(dc, A, px, PAD.top, pw, ph, club, n.opp, false);
  if (myQb) drawSprite(dc, sprOf(A, myQb, 'fig'), px + 27, PAD.top + ph - 5, 3);
  if (oppQb) drawSprite(dc, sprOf(A, oppQb, 'left'), px + pw - 27, PAD.top + ph - 5, 3);
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function previewSmall(data) {
  const sz = widgetSize('small');
  const A = await loadAssets(data, [data.club.abbr, data.next.opp], [], []);
  const club = data.club.abbr, n = data.next;
  const dc = backgroundCtx(sz.w, sz.h, 'duo', club, n.opp, [A.logos[club], A.logos[n.opp]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  pix(dc, `NEXT · WK ${n.week}`, x0, PAD.top + 1, PX, HEX.gold);
  if (A.logos[n.opp]) dc.drawImageInRect(A.logos[n.opp], new Rect(x0, PAD.top + 16, 38, 38));
  T(dc, `${n.home ? 'vs' : '@'} ${n.opp}`, x0 + 44, PAD.top + 17, cw - 44, 28, { font: dispI(28) });
  let y = PAD.top + 62;
  T(dc, kickText(n.kickoff), x0, y, cw, 16, { font: dispI(16) });
  T(dc, `in ${untilText(Date.parse(n.kickoff) - NOWMS)}`, x0, y + 19, cw, 11, { font: bodyF(11), color: C.dim });
  if (n.win != null) {
    y = sz.h - PAD.bottom - 32;
    T(dc, `${Math.round(n.win * 100)}% win`, x0, y, cw, 12, { font: boldF(12) });
    winBar(dc, x0, y + 18, cw, n.win, mixHex(stripColor(club), '#ffffff', 0.25), stripColor(n.opp), 7);
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- between games ----------
async function betweenAssets(data) {
  const club = data.club.abbr;
  const keys = [data.best && data.best.key, ...arr(data.mvp).map((p) => p.key)].filter(Boolean);
  const abbrs = [club, ...(data.next ? [data.next.opp] : []), ...arr(data.mvp).map((p) => p.team)];
  const A = await loadAssets(data, abbrs, keys, ['fig', 'cheer']);
  return A;
}
const SEASON_TAG = { x: 'Clinched a playoff spot', y: 'Won the division', z: 'Clinched the No. 1 seed', e: 'Eliminated' };
// The club card: his best player celebrating on the club's turf, the record, the next game, the odds
function clubCard(dc, A, data, x, y, w, h, opts = {}) {
  const club = data.club.abbr, n = data.next;
  const sw = opts.stageW || 118;
  drawStage(dc, A, x, y, sw, h, club, club, false);
  const b = data.best;
  if (b) {
    drawSprite(dc, sprOf(A, b.key, 'cheer'), x + sw / 2, y + h - (opts.nameBelow === false ? 6 : 28), 3);
    nameStrip(dc, b.last, x + sw / 2, y + h - 22, club, 11, 'center', sw - 22);
  }
  const tx = x + sw + 12, tw = w - sw - 12;
  let ty = y + 2;
  if (A.logos[club]) dc.drawImageInRect(A.logos[club], new Rect(tx, ty, 30, 30));
  T(dc, wlText(data.club), tx + 36, ty - 3, 90, 34, { font: dispI(34) });
  T(dc, `${data.club.place} ${data.club.division.replace(/^[AN]FC /, '')}`, tx + 36 + estW(wlText(data.club), 34, 'cond') + 6, ty + 12, tw, 11, { font: bodyF(11), color: C.dim });
  ty += 36;
  if (n && !opts.offseason) {
    if (A.logos[n.opp]) dc.drawImageInRect(A.logos[n.opp], new Rect(tx, ty, 16, 16));
    T(dc, `${n.home ? 'vs' : '@'} ${n.opp} · ${kickShort(n.kickoff)}`, tx + 21, ty + 1, tw - 80, 12, { font: boldF(12) });
    T(dc, untilText(Date.parse(n.kickoff) - NOWMS), tx + tw - 60, ty + 1, 60, 12, { font: boldF(12), color: new Color(HEX.gold), align: 'right' });
  } else if (opts.offseason) {
    T(dc, 'Season complete', tx, ty, tw, 12, { font: boldF(12) });
  }
  ty += 21;
  const o = data.odds;
  T(dc, pct(o.playoffs), tx, ty - 3, 60, 18, { font: dispI(18) });
  T(dc, 'playoffs', tx + estW(pct(o.playoffs), 18, 'cond') + 8, ty, 60, 11, { font: bodyF(11), color: C.dim });
  if (n && n.win != null && !opts.offseason) {
    const wx = tx + tw * 0.52;
    T(dc, `${Math.round(n.win * 100)}%`, wx, ty - 3, 50, 18, { font: dispI(18) });
    T(dc, `win ${n.home ? 'vs' : '@'} ${n.opp}`, wx + estW(`${Math.round(n.win * 100)}%`, 18, 'cond') + 8, ty, 80, 11, { font: bodyF(11), color: C.dim });
  } else if (opts.offseason) T(dc, SEASON_TAG[o.tag] || (o.playoffs > 0.5 ? 'In the field' : 'Missed the playoffs'), tx + tw * 0.46, ty, tw * 0.54, 11, { font: bodyF(11), color: C.dim, align: 'right' });
  ty += 22;
  const last = data.last;
  if (last) {
    T(dc, clip(`LAST  ${last.result} ${last.for}-${last.against} ${last.home ? 'vs' : '@'} ${last.opp}`, tw, 10.5), tx, ty, tw, 10.5, { font: bodyF(10.5), color: C.dim });
  }
  const inj = arr(data.injuries)[0];
  if (inj && h > 120) T(dc, clip(`INJURY  ${inj.last} (${inj.status})`, tw, 10.5), tx, ty + 14, tw, 10.5, { font: bodyF(10.5), color: C.dim });
}
function playoffBlock(dc, A, data, x, y, w, h) {
  const club = data.club.abbr, o = data.odds;
  fillRounded(dc, x, y, w, h, 10, rgba('#080c1a', 0.62));
  const rs = Math.min(h - 14, 54), cx = x + 10 + rs / 2, cy = y + h / 2;
  ringArc(dc, cx, cy, rs / 2 - 3, 6, 0, 1, rgba('#ffffff', 0.12));
  ringArc(dc, cx, cy, rs / 2 - 3, 6, 0, Math.max(0.02, Math.min(1, o.playoffs)), new Color(inkOf(club)));
  if (A.logos[club]) dc.drawImageInRect(A.logos[club], new Rect(cx - 10, cy - 10, 20, 20));
  const tx = x + rs + 24;
  pix(dc, `PLAYOFF RACE · ${data.club.conf}`, tx, y + 8, 1, HEX.dim);
  T(dc, pct(o.playoffs), tx, y + 17, 70, 24, { font: dispI(24) });
  const seed = seedNow(data);
  const lines = [o.tag ? SEASON_TAG[o.tag] : (seed ? `Most likely seed: ${ordinalN(seed)}` : ''), o.scenarios && o.scenarios[0] ? o.scenarios[0] : `Division ${pct(o.divWin)} · bye ${pct(o.bye)}`];
  T(dc, clip(lines[0], w - rs - 34, 10.5), tx + 76, y + 20, w - rs - 110, 10.5, { font: boldF(10.5), color: C.chalk });
  T(dc, clip(lines[1], w - rs - 34, 10), tx, y + h - 17, w - rs - 34, 10, { font: bodyF(10), color: C.dim });
}
function mvpRows(dc, A, data, x, y, w, rowH, n = 3) {
  arr(data.mvp).slice(0, n).forEach((p, i) => {
    const ry = y + i * rowH;
    const bust = bustImage(sprOf(A, p.key, 'fig'), rowH - 4, p.team);
    dc.drawImageInRect(bust, new Rect(x, ry, rowH - 4, rowH - 4));
    nameStrip(dc, p.last, x + rowH + 2, ry + (rowH - 4 - 18) / 2, p.team, 13, 'left', 130);
    T(dc, `${p.pos} · ${p.team}`, x + rowH + 122, ry + (rowH - 4) / 2 - 6, 70, 10.5, { font: bodyF(10.5), color: C.dim });
    T(dc, p.szn, x + w - 50, ry + (rowH - 4) / 2 - 10, 50, 20, { font: dispI(20), align: 'right' });
  });
}
async function betweenLarge(data, ctx) {
  const sz = widgetSize('large');
  const A = await betweenAssets(data);
  const club = data.club.abbr;
  const dc = backgroundCtx(sz.w, sz.h, 'solo', club, null, [A.logos[club]]);
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  const off = ctx.mode === 'offseason';
  let y = PAD.top;
  pix(dc, off ? `${data.season} SEASON` : `WEEK ${data.week} · ${data.club.name.toUpperCase()}`, x0, y + 1, PX, HEX.gold);
  pixRight(dc, `POWER NO. ${data.club.power}`, x0 + cw, y + 1, PX, '#c9d0e4');
  y += 16;
  clubCard(dc, A, data, x0, y, cw, 140, { offseason: off, stageW: 124 });
  y += 146;
  playoffBlock(dc, A, data, x0, y, cw, 70);
  y += 76;
  const mh = sz.h - PAD.bottom - 14 - y;
  fillRounded(dc, x0, y, cw, mh, 10, rgba('#080c1a', 0.62));
  pix(dc, 'MVP RACE · BY SZN', x0 + 9, y + 8, 1, HEX.dim);
  mvpRows(dc, A, data, x0 + 9, y + 20, cw - 18, Math.floor((mh - 22) / 3));
  pix(dc, `${data.season} · WK ${data.week}`, x0, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  pixRight(dc, `UPDATED ${clockAmPm(NOW)}`, x0 + cw, sz.h - PAD.bottom - 6, 0.95, '#6d7896');
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
const betweenView = () => FORCE.view || ['club', 'race', 'mvp'][TODAY % 3];
async function betweenMedium(data, ctx) {
  const sz = widgetSize('medium');
  const A = await betweenAssets(data);
  const club = data.club.abbr, view = betweenView();
  const off = ctx.mode === 'offseason';
  const dc = backgroundCtx(sz.w, sz.h, view === 'mvp' ? 'league' : 'solo', club, null, [A.logos[club]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side, ph = sz.h - PAD.top - PAD.bottom;
  if (view === 'club') {
    clubCard(dc, A, data, x0, PAD.top, cw, ph, { offseason: off, stageW: 112, nameBelow: true });
    pix(dc, `POWER NO. ${data.club.power}${data.best ? ' · ' + data.best.last.toUpperCase() + ' SZN ' + data.best.szn : ''}`, x0 + 124, sz.h - PAD.bottom - 5, 0.95, '#c9d0e4');
  } else if (view === 'race') {
    playoffBlock(dc, A, data, x0, PAD.top, cw, 74);
    const seeds = data.odds.seeds || [];
    const by = PAD.top + 82, bh = sz.h - PAD.bottom - by;
    pix(dc, 'CHANCE OF EACH SEED', x0, by, 1, HEX.dim);
    const bw = (cw - 6 * 5) / 7, maxH = bh - 26;
    seeds.forEach((v, i) => {
      const bx = x0 + i * (bw + 5), hh = Math.max(3, maxH * Math.min(1, v * 2.4));
      fillRounded(dc, bx, by + 12 + (maxH - hh), bw, hh, 3, new Color(inkOf(club)));
      T(dc, i + 1, bx, by + 12 + maxH + 2, bw, 9, { font: boldF(9), color: C.dim, align: 'center' });
    });
  } else {
    pix(dc, 'MVP RACE · BY SZN', x0, PAD.top + 1, PX, HEX.gold);
    arr(data.mvp).slice(0, 3).forEach((p, i) => {
      const cwid = (cw - 12) / 3, bx = x0 + i * (cwid + 6);
      fillRounded(dc, bx, PAD.top + 14, cwid, ph - 14, 10, rgba('#080c1a', 0.62));
      drawStage(dc, A, bx + 4, PAD.top + 18, cwid - 8, ph - 52, p.team, p.team, false);
      drawSprite(dc, sprOf(A, p.key, 'fig'), bx + cwid / 2, PAD.top + ph - 38, 2);
      nameStrip(dc, p.last, bx + cwid / 2, PAD.top + ph - 31, p.team, 11, 'center', cwid - 8);
      T(dc, p.szn, bx, PAD.top + ph - 14, cwid, 14, { font: dispI(14), align: 'center' });
    });
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}
async function betweenSmall(data, ctx) {
  const sz = widgetSize('small');
  const A = await betweenAssets(data);
  const club = data.club.abbr, view = betweenView() === 'club' ? 'race' : betweenView();
  const dc = backgroundCtx(sz.w, sz.h, view === 'mvp' ? 'league' : 'solo', club, null, [A.logos[club]]);
  CORNER = '#0b1020';
  const cw = sz.w - 2 * PAD.side, x0 = PAD.side;
  if (view === 'race') {
    const o = data.odds, cx = sz.w / 2, cy = PAD.top + 54, r = 46;
    ringArc(dc, cx, cy, r, 11, 0, 1, rgba('#ffffff', 0.14));
    ringArc(dc, cx, cy, r, 11, 0, Math.max(0.02, Math.min(1, o.playoffs)), new Color(inkOf(club)));
    if (A.logos[club]) dc.drawImageInRect(A.logos[club], new Rect(cx - 15, cy - 34, 30, 30));
    T(dc, pct(o.playoffs), cx - 40, cy - 6, 80, 26, { font: dispI(26), align: 'center' });
    const seed = seedNow(data);
    T(dc, `Playoffs${seed ? ' · seed ' + seed + ' likely' : ''}`, x0, sz.h - PAD.bottom - 14, cw, 11, { font: bodyF(11), color: C.dim, align: 'center' });
  } else {
    pix(dc, 'MVP RACE · SZN', x0, PAD.top + 1, PX, HEX.gold);
    mvpRows(dc, A, data, x0, PAD.top + 17, cw, 33, 3);
    pix(dc, `WK ${data.week}`, x0, sz.h - PAD.bottom - 5, 0.95, '#6d7896');
  }
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(SITE));
}

// ---------- lock screen (white only: iOS tints it) ----------
function lockText(w, s, font, alpha, lines) {
  const t = w.addText(s);
  t.font = font; t.textColor = new Color('#ffffff', alpha == null ? 1 : alpha);
  t.lineLimit = lines || 1; t.minimumScaleFactor = 0.7;
  return t;
}
function lockLine(data, ctx) {
  const club = data.club.abbr, g = ctx.game, n = data.next;
  if (ctx.mode === 'live' && g) { const s = sides(g, club); const dd = ddText(g); return `${s.a.abbr} ${s.a.score || 0} · ${s.h.abbr} ${s.h.score || 0} · ${quarterText(g).split(' · ')[0]}${dd ? ' · ' + dd : ''}`; }
  if (ctx.mode === 'final' && g) { const [me, opp] = clubSideFirst(g, club); return `Final · ${me.abbr} ${me.score} ${opp.abbr} ${opp.score}`; }
  if (ctx.mode === 'preview' && n) return `${club} ${n.home ? 'vs' : '@'} ${n.opp} · ${kickText(n.kickoff)}${n.win != null ? ' · ' + Math.round(n.win * 100) + '%' : ''}`;
  if (ctx.mode === 'offseason') return `${data.club.name} ${wlText(data.club)} · ${data.season} complete`;
  const opts = [`${club} ${wlText(data.club)} · ${data.club.place} ${data.club.division.replace(/^[AN]FC /, '')} · ${pct(data.odds.playoffs)}`,
    n ? `Next: ${n.home ? 'vs' : '@'} ${n.opp} ${kickText(n.kickoff)}` : null, data.mvp && data.mvp[0] ? `MVP race: ${data.mvp[0].last} ${data.mvp[0].szn}` : null].filter(Boolean);
  return opts[TODAY % opts.length];
}
function gaugeImage(p, big, small, s = 64) {
  const dc = newCtx(s, s);
  ringArc(dc, s / 2, s / 2, 27, 5.5, 0, 1, new Color('#ffffff', 0.25));
  ringArc(dc, s / 2, s / 2, 27, 5.5, 0, Math.max(0.02, Math.min(1, p)), Color.white());
  const a = -Math.PI / 2 + 2 * Math.PI * Math.min(1, p);
  dc.setFillColor(Color.white());
  dc.fillEllipse(new Rect(s / 2 + 27 * Math.cos(a) - 4, s / 2 + 27 * Math.sin(a) - 4, 8, 8));
  dc.setTextAlignedCenter();
  dc.setFont(Font.heavyRoundedSystemFont ? Font.heavyRoundedSystemFont(17) : Font.boldSystemFont(17));
  dc.setTextColor(Color.white());
  dc.drawTextInRect(big, new Rect(0, s / 2 - 14, s, 22));
  dc.setFont(Font.boldSystemFont(small.length > 7 ? 7 : 8));
  dc.setTextColor(new Color('#ffffff', 0.8));
  dc.drawTextInRect(small, new Rect(9, s / 2 + 7, s - 18, 11));
  return dc.getImage();
}
function textRing(big, small, label) {
  const s = 64, dc = newCtx(s, s);
  ringArc(dc, s / 2, s / 2, 28, 2, 0, 1, new Color('#ffffff', 0.35));
  dc.setTextAlignedCenter();
  dc.setFont(Font.boldSystemFont(8)); dc.setTextColor(new Color('#ffffff', 0.85));
  dc.drawTextInRect(label, new Rect(8, 13, s - 16, 11));
  dc.setFont(Font.heavyRoundedSystemFont ? Font.heavyRoundedSystemFont(21) : Font.boldSystemFont(21)); dc.setTextColor(Color.white());
  dc.drawTextInRect(big, new Rect(0, s / 2 - 9, s, 26));
  dc.setFont(Font.boldSystemFont(8)); dc.setTextColor(new Color('#ffffff', 0.85));
  dc.drawTextInRect(small, new Rect(8, s / 2 + 14, s - 16, 11));
  return dc.getImage();
}
async function silhouetteOf(data, key) {
  const p = key && (data.players || {})[key];
  return p && p.sprites && p.sprites.sil ? dataImage(p.sprites.sil) : null;
}
function silhouetteFigure(img, w, h) {
  const dc = newCtx(w, h);
  drawSprite(dc, img, w / 2, h - 3, 2);
  return dc.getImage();
}
async function renderLock(data, ctx) {
  const club = data.club.abbr, g = ctx.game, n = data.next;
  const w = new ListWidget();
  w.url = tap(SITE);
  if (FAMILY === 'accessoryInline') {
    const t = w.addText(lockLine(data, ctx)); t.lineLimit = 1;
    return w;
  }
  if (FAMILY === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true;
    w.setPadding(0, 0, 0, 0);
    let image;
    const wc = ctx.mode === 'live' && g ? winChance(ctx, g, club) : null;
    if (wc) image = gaugeImage(wc.p, `${Math.round(wc.p * 100)}%`, `WIN ${involves(g, club) ? club : g.home.abbr}`);
    else if (ctx.mode === 'final' && g) { const [me, opp] = clubSideFirst(g, club); image = textRing(resultWord(g, club), `${me.score}-${opp.score}`, 'FINAL'); }
    else if ((ctx.mode === 'preview' || ctx.mode === 'between') && n && (ctx.mode === 'preview' || betweenView() !== 'race')) {
      if (ctx.mode === 'between' && betweenView() === 'mvp' && data.mvp[0]) {
        const sil = await silhouetteOf(data, data.mvp[0].key);
        if (sil) { const dc = newCtx(64, 64); drawSprite(dc, sil, 32, 62, 3); image = dc.getImage(); }
      }
      image = image || textRing(untilText(Date.parse(n.kickoff) - NOWMS).split(' ')[0], `${n.home ? 'vs' : '@'}${n.opp}`, 'KICKOFF');
    } else image = gaugeImage(data.odds.playoffs, pct(data.odds.playoffs), 'PLAYOFFS');
    const im = w.addImage(image); im.imageSize = new Size(64, 64); im.centerAlignImage();
    return w;
  }
  w.addAccessoryWidgetBackground = false;
  w.setPadding(2, 4, 2, 4);
  if (ctx.mode === 'live' && g) {
    const s = sides(g, club);
    const row = w.addStack();
    row.layoutHorizontally();
    row.centerAlignContent();
    const col = row.addStack();
    col.layoutVertically();
    lockText(col, `${quarterText(g)}${g.sit && g.sit.poss ? ' · ' + g.sit.poss + ' ball' : ''}`, Font.boldSystemFont(9.5), 0.75);
    lockText(col, `${s.a.abbr} ${s.a.score || 0}`, Font.heavySystemFont(15), 1);
    lockText(col, `${s.h.abbr} ${s.h.score || 0}`, Font.heavySystemFont(15), 0.7);
    row.addSpacer();
    const qbKey = arr((data.top || {})[club]).find((k) => k.startsWith('QB:'));
    const sil = await silhouetteOf(data, qbKey);
    if (sil) { const im = row.addImage(silhouetteFigure(sil, 40, 62)); im.imageSize = new Size(40, 62); }
  } else if (ctx.mode === 'final' && g) {
    const [me, opp] = clubSideFirst(g, club);
    lockText(w, `FINAL · WEEK ${data.week}`, Font.boldSystemFont(10), 0.75);
    lockText(w, `${resultWord(g, club) === 'W' ? 'Win' : 'Loss'} ${me.score}-${opp.score}`, Font.heavySystemFont(17), 1);
    lockText(w, `${me.abbr} ${me.rec || wlText(data.club)} · playoffs ${pct(data.odds.playoffs)}`, Font.mediumSystemFont(11), 0.85);
  } else if (ctx.mode === 'preview' && n) {
    lockText(w, `NEXT · ${kickText(n.kickoff).toUpperCase()}`, Font.boldSystemFont(10), 0.75);
    lockText(w, `${n.home ? 'vs' : '@'} ${tm(n.opp)[0]}`, Font.heavySystemFont(17), 1);
    lockText(w, n.win != null ? `${Math.round(n.win * 100)}% win · ${lineText(data)}` : lineText(data), Font.mediumSystemFont(11), 0.85);
  } else if (ctx.mode === 'offseason') {
    lockText(w, `${data.season} SEASON`, Font.boldSystemFont(10), 0.75);
    lockText(w, `${data.club.name} ${wlText(data.club)}`, Font.heavySystemFont(17), 1);
    lockText(w, SEASON_TAG[data.odds.tag] || 'Season complete', Font.mediumSystemFont(11), 0.85);
  } else {
    lockText(w, `PLAYOFF RACE · ${data.club.conf}`, Font.boldSystemFont(10), 0.75);
    lockText(w, `${club} ${pct(data.odds.playoffs)}`, Font.heavySystemFont(17), 1);
    const sc = data.odds.scenarios && data.odds.scenarios[0];
    lockText(w, sc || (n ? `Next ${n.home ? 'vs' : '@'} ${n.opp} ${kickText(n.kickoff)}` : `${wlText(data.club)}`), Font.mediumSystemFont(11), 0.85, 2);
  }
  w.addSpacer();
  return w;
}

// ---------- the large rotation: one screen per refresh (owner, 2026-12-12: "perf put them live") ----------
// Twelve screens after the approved mockup (large only): next game, last game, team leaders, division, playoff seeds,
// injury report, MVP race, sack race, road ahead, game of the week + slate, milestone watch, and the live scoreboard (a
// live style). Text sits only on its own surface (header bar, plate, scoreboard cell, podium step, ticket), never on a
// sprite, the crowd or the turf; nothing comes within 8 pt of the edge. Every number and label comes from widget.json.
const RX = {
  purple: '#4F2683', deep: '#2a1650', plateTop: '#22184e', plateBot: '#140e32', plateEdge: '#46358a', led: '#ffd84a', grn: '#5be38a',
  red: '#ff6b6b', dim: '#9aa3bf', cream: '#f3ead2', ink: '#1a0d33', mut: '#aab3cf', fill: '#070b18', gold: '#FFC62F', sky: '#7cc4ff',
  seg: '#1d2645', amber: '#b8741a', out: '#c0392b', hdrR: '#e6dcff', win: '#1c7a52', board: '#0b1124',
};
// harness only: every surface, sprite and pixel-text box, for the measured layout check (scripts/nfl/widget_layout.mjs)
const MARK = (kind, x, y, w, h, tag) => { if (typeof RV_BOX === 'function') RV_BOX({ kind, x, y, w, h, tag: tag == null ? '' : String(tag) }); };
const P1 = 1, P43 = 4 / 3, P53 = 5 / 3, P2 = 2, P73 = 7 / 3; // pixel-font sizes: whole device pixels on a 3x phone
const snap3 = (v) => Math.round(v * 3) / 3;
const fmtN = (n) => { const s = String(Math.abs(Math.round(n * 10) / 10)); const [a, b] = s.split('.'); return (n < 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : ''); };
// Pixel text at a size that fits maxW (shrinking a third of a point at a time, then cut), marked for the check
function ptext(dc, s, x, y, px, hex, opts = {}) {
  s = String(s).toUpperCase().replace(/'/g, '’');
  let z = px;
  const min = opts.min || 1;
  if (opts.maxW) while (z > min && pixW(s) * z > opts.maxW) z = Math.round((z - 1 / 3) * 3) / 3;
  if (opts.maxW) while (s.length > 1 && pixW(s) * z > opts.maxW) s = s.slice(0, -1).trimEnd();
  const w = pixW(s) * z;
  const bx = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
  const by = opts.mid ? y - (5 * z) / 2 : y;
  pix(dc, s, snap3(bx), snap3(by), z, hex);
  MARK('text', snap3(bx), snap3(by), w, 5 * z, s);
  return { w, px: z, x: bx };
}
function hGrad(dc, x, y, w, h, stops, bands = 48) {
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1];
    dc.setFillColor(new Color(mixHex(c0, c1, (t - t0) / Math.max(1e-6, t1 - t0))));
    dc.fillRect(new Rect(x + (w * i) / bands, y, w / bands + 0.6, h));
  }
}
const HB = 28; // the header bar
function rHeader(dc, A, W, title, right, o = {}) {
  hGrad(dc, 0, 0, W, HB, o.stops || [[0, RX.purple], [1, RX.deep]]);
  R(dc, 0, HB - 2, W, 2, new Color(o.rule || o.color || RX.gold));
  let x = 18;
  const sh = A.shield;
  if (sh) { dc.drawImageInRect(sh, new Rect(x, 5, 18, 18)); x += 25; }
  arr(o.logos).forEach((img) => { if (img) { dc.drawImageInRect(img, new Rect(x, 5, 18, 18)); x += 23; } });
  if (o.dot) { R(dc, snap3(x), snap3(HB / 2 - 2), 4, 4, new Color(o.color || RX.gold)); x += 9; }
  const rw = right ? Math.min(pixW(String(right).toUpperCase()) * P43, (W - 36) * 0.42) : 0;
  ptext(dc, title, x, HB / 2 - 1, P43, o.color || RX.gold, { mid: true, maxW: W - 18 - x - rw - 12 });
  if (right) ptext(dc, right, W - 18, HB / 2 - 1, P43, o.rightColor || RX.hdrR, { mid: true, align: 'right', maxW: rw });
  MARK('surface', 0, 0, W, HB - 2, 'header');
}
// The game's art in a band, clipped to it (stands and crowd at 1 pt an art pixel, tiled, bottom-aligned)
function rBand(dc, img, y, h, W) {
  const b = newCtx(W, h);
  if (img) for (let x = 0; x < W; x += 320) b.drawImageInRect(img, new Rect(x, h - 33, 320, 33));
  else R(b, 0, 0, W, h, new Color('#1a1f3a'));
  dc.drawImageInRect(b.getImage(), new Rect(0, y, W, h));
}
function rTurf(dc, A, x, y, w, h, night = true) {
  const img = night ? A.turfNight : A.turfDay;
  const b = newCtx(w, h);
  if (img) { const s = Math.max(w / 440, h / 76); b.drawImageInRect(img, new Rect((w - 440 * s) / 2, h - 76 * s, 440 * s, 76 * s)); } else R(b, 0, 0, w, h, new Color('#2e6b2f'));
  dc.drawImageInRect(b.getImage(), new Rect(x, y, w, h));
}
const rFill = (dc, y, h, W, hex = RX.fill) => R(dc, 0, y, W, h, new Color(hex));
// A plate: the purple gradient with a lighter border (or a solid colour), a drop shadow, marked as a text surface
function rPlate(dc, x, y, w, h, o = {}) {
  const r = o.r == null ? 6 : o.r;
  fillRounded(dc, x, y + 3, w, h, r, rgba('#000000', 0.4));
  if (o.bg) fillRounded(dc, x, y, w, h, r, new Color(o.bg));
  else {
    const top = o.top || RX.plateTop, bot = o.bot || RX.plateBot;
    fillRounded(dc, x, y, w, h * 0.5 + r, r, new Color(top));
    fillRounded(dc, x, y + h - 2 * r, w, 2 * r, r, new Color(bot));
    fillVertical(dc, x, y + r, w, h - 2 * r, mixHex(top, bot, r / h), mixHex(top, bot, 1 - r / h), 24);
  }
  if (o.edge !== false) strokeRounded(dc, x + 1, y + 1, w - 2, h - 2, Math.max(1, r - 1), 2, new Color(o.edge || RX.plateEdge));
  MARK('surface', x, y, w, h, o.tag || 'plate');
}
// A sprite standing with its feet at (cx, feet): k device pixels per game pixel (6 = the file's own pixels), marked
function rSprite(dc, img, cx, feet, k = 6) {
  if (!img) return false;
  drawSprite(dc, img, cx, feet, k);
  const u = k / SCALE;
  MARK('sprite', cx - 16 * u, feet - 48 * u, 32 * u, 50 * u);
  return true;
}
const rLogo = (dc, A, abbr, x, y, s) => { const img = A.logos[abbr]; if (img) dc.drawImageInRect(img, new Rect(x, y, s, s)); return !!img; };
// A wordmark at height h, no wider than maxW; returns its width (0 = none)
function rWordmark(dc, A, abbr, x, y, h, maxW, draw = true) {
  const img = A.wm && A.wm[abbr];
  if (!img || !img.size) return 0;
  let wh = h, ww = (h * img.size.width) / img.size.height;
  if (ww > maxW) { wh = (h * maxW) / ww; ww = maxW; }
  if (draw) dc.drawImageInRect(img, new Rect(x, y + (h - wh) / 2, ww, wh));
  return ww;
}
// Big condensed numbers (Barlow Condensed italic in the mockup)
function rBig(dc, s, x, y, size, hex, align = 'left', w) {
  const tw = w || estW(s, size, 'cond') + 8;
  T(dc, s, align === 'right' ? x - tw : align === 'center' ? x - tw / 2 : x, y, tw, size, { font: dispI(size), color: new Color(hex), align, h: Math.ceil(size * 1.25) });
  return estW(s, size, 'cond');
}
function rSegs(dc, x, y, w, h, n, total, hex, off = RX.seg) {
  const gap = 2, sw = (w - gap * (total - 1)) / total;
  for (let i = 0; i < total; i++) fillRounded(dc, x + i * (sw + gap), y, sw, h, 1, new Color(i < n ? hex : off));
}
// The game's scoreboard frame (white bars) over a dark fill, LED text in its cells: rows [[cells x6]], strips
const BXS = [[8, 256], [264, 356], [364, 456], [464, 556], [564, 656], [664, 824]], BYS = [[8, 100], [108, 166], [174, 272], [280, 344]];
function rBoard(dc, A, x, y, w, h, rows, strips) {
  fillRounded(dc, x, y + 3, w, h, 3, rgba('#000000', 0.5));
  fillRounded(dc, x, y, w, h, 3, new Color(RX.board));
  if (A.sb) dc.drawImageInRect(A.sb, new Rect(snap3(x), snap3(y), snap3(w), snap3(h)));
  const sx = w / 832, sy = h / 352;
  const cell = (c0, c1, r, t) => {
    const L = x + BXS[c0][0] * sx, Rr = x + BXS[c1][1] * sx, Tt = y + BYS[r][0] * sy, B = y + BYS[r][1] * sy;
    MARK('surface', L, Tt, Rr - L, B - Tt, 'cell');
    if (!t || t.s == null || t.s === '') return;
    ptext(dc, t.s, (L + Rr) / 2, (Tt + B) / 2, t.px || P53, t.c || RX.led, { align: 'center', mid: true, maxW: Rr - L - 4, min: P1 });
  };
  rows.forEach((row, i) => row.forEach((t, c) => cell(c, c, i * 2, t)));
  strips.forEach((t, i) => cell(0, 5, i * 2 + 1, t));
}
// clubs whose wordmark is mostly dark ink (mean luminance under 0.2 in public/data/nfl/wordmarks/)
const WM_DARK = new Set(['ATL', 'BAL', 'BUF', 'CIN', 'DAL', 'DEN', 'HOU', 'IND', 'JAX', 'LAR', 'LV', 'NE', 'NO', 'NYG', 'PIT', 'SEA', 'WAS', 'GB']);
const formCell = (r) => (r ? { s: r, c: r === 'W' ? RX.grn : r === 'L' ? RX.red : RX.led } : { s: '' });
const teamName = (a) => tm(a)[0] || a;
// Contrast ink for a colour
const inkFor = (hex) => (lumOf(hex) > 0.35 ? RX.ink : '#ffffff');
const statusShort = (s) => ({ Questionable: 'Q', Doubtful: 'D', Out: 'OUT', IR: 'IR', 'Injured Reserve': 'IR', 'Physically Unable to Perform': 'PUP' })[s] || String(s || '').slice(0, 3).toUpperCase();
const dateText = (iso) => { const d = new Date(iso); return `${DAYS[d.getDay()]} ${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][d.getMonth()]} ${d.getDate()}`.toUpperCase(); };
// The club's players with a figure, best first (top three, the best player, then everyone else the feed draws)
function clubKeys(data, kind = 'fig') {
  const club = data.club.abbr, P = data.players || {};
  const keys = [...arr((data.top || {})[club]), data.best && data.best.key, ...arr(data.leaders).map((l) => l.key),
    ...Object.values(P).filter((p) => p.team === club).sort((a, b) => (b.szn || 0) - (a.szn || 0)).map((p) => p.key)];
  return [...new Set(keys.filter((k) => k && P[k] && P[k].team === club && P[k].sprites && (P[k].sprites[kind] || P[k].sprites.fig)))];
}
async function rotAssets(data, o) {
  const keys = [...new Set(arr(o.keys).filter(Boolean))];
  const A = await loadAssets(data, arr(o.abbrs), keys, o.kinds || ['fig', 'left', 'cheer']);
  const sp = data.art || {};
  A.standsOf = {}; A.crowdOf = {};
  await Promise.all(arr(o.stands).map(async (t) => { A.standsOf[t] = await dataImage((sp.stands || {})[t]); A.crowdOf[t] = A.crowd[t] || (await dataImage((sp.crowd || {})[t])); }));
  A.wm = {};
  await Promise.all(arr(o.wm).map(async (t) => { A.wm[t] = await dataImage(`data/nfl/wordmarks/${t}.png`); }));
  A.shield = await leagueMark('nfl');
  if (o.conf) A.conf = await leagueMark(o.conf);
  return A;
}
// The NFL shield and the NFC / AFC marks, hotlinked from ESPN like the club logos
function leagueMark(which) {
  const path = which === 'nfl' ? '/i/teamlogos/leagues/500/nfl.png' : `/i/teamlogos/nfl/500/${String(which).toLowerCase()}.png`;
  return getImage(`https://a.espncdn.com/combiner/i?img=${path}&h=120&w=120`, `mark-${String(which).toLowerCase()}.png`, 30 * 864e5);
}
function rotStart(sz, A, title, right, o) {
  const W = sz.w, H = sz.h;
  const dc = newCtx(W, H);
  R(dc, 0, 0, W, H, new Color(RX.fill));
  BGFN = () => RX.fill;
  return { dc, W, H, head: () => rHeader(dc, A, W, title, right, o) };
}
function rotEnd(dc, sz, url) {
  finishShell(dc, sz.w, sz.h);
  return newWidget(sz.w, sz.h, dc, tap(url || SITE));
}
const remaining = (data) => arr(data.schedule).filter((g) => !g.played);
const recOf = (data, a) => { const t = (data.teams || {})[a]; return t ? wlText(t) : ''; };

// 1 Next game
async function scrNext(data) {
  const sz = widgetSize('large'), club = data.club.abbr, n = data.next, opp = n.opp;
  const mine = clubKeys(data).slice(0, 3), theirs = arr((data.top || {})[opp]).slice(0, 3);
  const A = await rotAssets(data, { abbrs: [club, opp], stands: [club], keys: [...mine, ...theirs], wm: [club, opp] });
  const { dc, W, H, head } = rotStart(sz, A, `NEXT GAME · WEEK ${n.week}`, `IN ${untilText(Date.parse(n.kickoff) - NOWMS)}`);
  rBand(dc, A.standsOf[club], HB, 33, W); rBand(dc, A.crowdOf[club], HB + 33, 33, W);
  const top = HB + 66;
  const turfY = top + 6 + 46 + 8 + 88 + 6;
  rFill(dc, top, turfY - top, W);
  // the match-up plate: logo, wordmark, VS / AT, wordmark, logo
  const py = top + 6, pw = W - 20;
  rPlate(dc, 10, py, pw, 46, { bg: RX.cream, edge: RX.gold });
  const vs = n.home ? 'VS' : 'AT';
  let wmH = 22;
  const widthAt = (h) => 34 + 30 + 4 * 10 + estW(vs, 18, 'cond') + rWordmark(dc, A, club, 0, 0, h, 999, false) + rWordmark(dc, A, opp, 0, 0, h, 999, false);
  while (wmH > 10 && widthAt(wmH) > pw - 28) wmH -= 1;
  let x = 10 + (pw - widthAt(wmH)) / 2;
  rLogo(dc, A, club, x, py + 6, 34); x += 44;
  x += rWordmark(dc, A, club, x, py + 23 - wmH / 2, wmH, 140) + 10;
  rBig(dc, vs, x, py + 11, 18, RX.purple); x += estW(vs, 18, 'cond') + 10;
  x += rWordmark(dc, A, opp, x, py + 23 - wmH / 2, wmH, 140) + 10;
  rLogo(dc, A, opp, x, py + 8, 30);
  // the scoreboard: each club's last four results and record, kickoff, the line and the roof
  const by = py + 46 + 8, bw = Math.min(284, W - 40);
  const form = (a) => String(((data.teams || {})[a] || {}).form || '').slice(-4).padStart(4, ' ').split('').map((r) => formCell(r.trim()));
  const line = n.line == null ? '' : n.line === 0 ? 'PICK' : n.line > 0 ? `${data.club.name} -${fmtN(n.line)}` : `${teamName(opp)} -${fmtN(-n.line)}`;
  const roof = n.roof === 'dome' || n.roof === 'closed' ? 'DOME' : n.roof === 'open' ? 'OPEN ROOF' : n.roof ? 'OUTDOORS' : '';
  rBoard(dc, A, (W - bw) / 2, by, bw, 88, [
    [{ s: club, c: '#ffffff' }, ...form(club), { s: wlText(data.club), px: P43 }],
    [{ s: opp, c: '#ffffff' }, ...form(opp), { s: recOf(data, opp) || n.oppRec || '', px: P43 }],
  ], [{ s: `${dateText(n.kickoff)} · ${clockAmPm(new Date(n.kickoff))}`, px: P43 }, { s: [line, roof].filter(Boolean).join(' · '), px: P43 }]);
  rTurf(dc, A, 0, turfY, W, H - turfY);
  const feet = H - 12;
  const at = [0.121, 0.275, 0.429, 0.577, 0.731, 0.885];
  mine.forEach((k, i) => rSprite(dc, sprOf(A, k, i === 2 && k === (data.best || {}).key ? 'cheer' : 'fig'), W * at[i], feet - (i % 2) * 6));
  theirs.forEach((k, i) => rSprite(dc, sprOf(A, k, 'left'), W * at[3 + i], feet - ((i + 1) % 2) * 6));
  head();
  return rotEnd(dc, sz);
}

// 2 Last game: the final by quarter, three game balls from the box score
function gameBalls(summary, club) {
  const tp = arr(((summary || {}).boxscore || {}).players).find((t) => abbrOf((t.team || {}).abbreviation) === club);
  if (!tp) return [];
  const by = {};
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  arr(tp.statistics).forEach((st) => {
    const keys = arr(st.keys);
    arr(st.athletes).forEach((a) => {
      const id = String((a.athlete || {}).id || '');
      if (!id) return;
      const s = {}; keys.forEach((k, i) => { s[k] = (a.stats || [])[i]; });
      const p = by[id] = by[id] || { id, name: (a.athlete || {}).displayName || '', short: (a.athlete || {}).shortName || '', off: 0, def: 0, parts: [] };
      if (st.name === 'passing') { const y = num(s.passingYards), td = num(s.passingTouchdowns), it = num(s.interceptions); p.off += y / 25 + 4 * td - 2 * it; p.parts.push([y / 25 + 4 * td, `${s['completions/passingAttempts'] || ''} ${y} YDS${td ? ' ' + td + ' TD' : ''}`.trim()]); }
      if (st.name === 'rushing') { const y = num(s.rushingYards), td = num(s.rushingTouchdowns); p.off += y / 10 + 6 * td; p.parts.push([y / 10 + 6 * td, `${num(s.rushingAttempts)} CAR ${y} YDS${td ? ' ' + td + ' TD' : ''}`]); }
      if (st.name === 'receiving') { const y = num(s.receivingYards), td = num(s.receivingTouchdowns), r = num(s.receptions); p.off += y / 10 + 6 * td + r / 2; p.parts.push([y / 10 + 6 * td + r / 2, `${r} REC ${y} YDS${td ? ' ' + td + ' TD' : ''}`]); }
      if (st.name === 'defensive') { const t = num(s.totalTackles), sk = num(s.sacks); p.def += t + 4 * sk; p.dl = `${t} TKL${sk ? ' ' + fmtN(sk) + ' SACK' + (sk > 1 ? 'S' : '') : ''}`; }
      if (st.name === 'interceptions') { const n = num(s.interceptions); if (n) { p.def += 6 * n; p.dl = `${p.dl ? p.dl + ' ' : ''}${n} INT`; } }
    });
  });
  const all = Object.values(by);
  const off = all.filter((p) => p.off > 0).sort((a, b) => b.off - a.off).slice(0, 2).map((p) => ({ ...p, line: p.parts.sort((a, b) => b[0] - a[0])[0][1] }));
  const def = all.filter((p) => p.def > 0 && !off.includes(p)).sort((a, b) => b.def - a.def).slice(0, 1).map((p) => ({ ...p, line: p.dl }));
  return [...off, ...def];
}
function quarterScores(summary, abbr) {
  const c = arr(((((summary || {}).header || {}).competitions || [])[0] || {}).competitors).find((x) => abbrOf((x.team || {}).abbreviation) === abbr);
  return c ? arr(c.linescores).map((l) => eNum(l.displayValue != null ? l.displayValue : l.value)) : [];
}
async function scrLast(data, ctx) {
  const sz = widgetSize('large'), club = data.club.abbr, L = data.last, opp = L.opp, homeClub = L.home ? club : opp;
  const summary = ctx.lastSummary;
  const espnMap = byEspnId(data);
  let balls = gameBalls(summary, club).map((b) => ({ ...b, pl: espnMap[b.id] || null }));
  const boxed = balls.length > 0;
  if (!boxed) balls = clubKeys(data).slice(0, 3).map((k) => ({ pl: data.players[k], line: `SZN ${data.players[k].szn || ''}`.trim() }));
  const A = await rotAssets(data, { abbrs: [club, opp], stands: [homeClub], keys: balls.map((b) => b.pl && b.pl.key) });
  const streak = ((data.teams || {})[club] || {}).streak || L.result;
  const { dc, W, H, head } = rotStart(sz, A, `FINAL · WK ${L.week} · ${L.home ? 'VS' : 'AT'} ${opp}`, streak || '');
  rBand(dc, A.standsOf[homeClub], HB, 33, W); rBand(dc, A.crowdOf[homeClub], HB + 33, 33, W);
  const top = HB + 66, plH = 50, turfB = H - plH - 16;
  const bh = 94, by = top + 6, turfY = by + bh + 6;
  rFill(dc, top, turfY - top, W);
  const bw = Math.min(260, W - 104);
  const bx = (W - bw) / 2;
  rLogo(dc, A, club, bx - 42, by + 6, 34);
  rLogo(dc, A, opp, bx + bw + 8, by + bh - 40, 34);
  const qs = (a, total) => { const q = quarterScores(summary, a); return [0, 1, 2, 3].map((i) => ({ s: q[i] == null ? (summary ? '' : '-') : (i === 3 && q.length > 4 ? q.slice(3).reduce((s, v) => s + (v || 0), 0) : q[i]) })); };
  const win = L.result === 'W', lose = L.result === 'L';
  rBoard(dc, A, bx, by, bw, bh, [
    [{ s: club, c: '#ffffff' }, ...qs(club), { s: L.for, px: P73, c: lose ? RX.dim : RX.led }],
    [{ s: opp, c: '#ffffff' }, ...qs(opp), { s: L.against, px: P73, c: win ? RX.dim : RX.led }],
  ], [{ s: `${win ? 'WIN' : lose ? 'LOSS' : 'TIE'} · ${dateText(L.kickoff)}`, px: P43, c: win ? RX.grn : lose ? RX.red : RX.led }, { s: boxed ? 'GAME BALLS ↓' : 'TOP OF THE ROSTER ↓', px: P43 }]);
  rTurf(dc, A, 0, turfY, W, turfB - turfY, false);
  rFill(dc, turfB, H - turfB, W);
  const cols = [0.176, 0.5, 0.824];
  balls.slice(0, 3).forEach((b, i) => {
    const cx = W * cols[i];
    if (!(b.pl && rSprite(dc, sprOf(A, b.pl.key, 'fig'), cx, turfB - 8))) rLogo(dc, A, club, cx - 22, turfB - 60, 44);
    const pw = Math.min(108, W / 3 - 10);
    rPlate(dc, cx - pw / 2, turfB + 6, pw, plH);
    const nm = b.pl ? b.pl.last : (b.short || b.name).split(' ').slice(-1)[0];
    ptext(dc, nm, cx, turfB + 6 + 17, P43, RX.mut, { align: 'center', mid: true, maxW: pw - 14 });
    ptext(dc, b.line || '', cx, turfB + 6 + 35, P43, RX.led, { align: 'center', mid: true, maxW: pw - 14 });
  });
  head();
  return rotEnd(dc, sz);
}

// 3 Team leaders: five rows, tile + stat + NFL rank at the position
const LEAD_ORDER = ['passYds', 'recYds', 'rushYds', 'sacks', 'tackles', 'fgMade'];
function leaderRows(data) {
  const ls = arr(data.leaders);
  const out = [];
  for (const st of LEAD_ORDER) ls.filter((l) => l.stat === st).forEach((l) => out.push(l));
  return out.slice(0, 5);
}
async function scrLeaders(data) {
  const sz = widgetSize('large'), club = data.club.abbr;
  const rows = leaderRows(data);
  const A = await rotAssets(data, { abbrs: [club], keys: rows.map((r) => r.key) });
  const { dc, W, H, head } = rotStart(sz, A, `${data.club.name} LEADERS`, 'NFL RANK');
  const gap = 6, y0 = HB + 8, rh = Math.floor((H - y0 - 10 - gap * (rows.length - 1)) / rows.length);
  rows.forEach((r, i) => {
    const y = y0 + i * (rh + gap);
    // the tile: club purple over a strip of grass, the player (or the logo and the game's ball)
    fillRounded(dc, 10, y, 58, rh, 6, new Color(RX.deep));
    R(dc, 12, y + rh * 0.6, 54, rh * 0.4 - 2, new Color('#2b6b2b'));
    fillRounded(dc, 12, y + rh - 8, 54, 6, 4, new Color('#2b6b2b'));
    strokeRounded(dc, 11, y + 1, 56, rh - 2, 5, 2, new Color(RX.gold));
    const img = r.key ? sprOf(A, r.key, 'fig') : null;
    if (img) rSprite(dc, img, 39, y + rh - 5, 3);
    else { rLogo(dc, A, club, 22, y + rh / 2 - 22, 34); if (A.ball) drawArt(dc, A.ball, 26, y + rh / 2 + 10, 40, 20, 2); }
    const px = 76, pw = W - 10 - px;
    rPlate(dc, px, y, pw, rh);
    ptext(dc, `${r.label} · ${r.last}`, px + 14, y + 10, P1, RX.mut, { maxW: pw - 28 });
    const chip = `${ordinalN(r.rank)} ${r.pos}`.toUpperCase();
    const cw = pixW(chip) * P43 + 12;
    const vs = rh >= 56 ? 30 : 26;
    const vy = y + rh - vs * 1.25 - 5;
    const vw = rBig(dc, fmtN(r.value), px + 14, vy, vs, '#ffffff');
    ptext(dc, r.unit, px + 14 + vw + 8, vy + vs * 0.72, P43, RX.gold, { maxW: pw - 28 - vw - 8 - cw - 10 });
    const cy = y + rh / 2 + 3;
    fillRounded(dc, px + pw - 14 - cw, cy - 9, cw, 18, 3, new Color(RX.gold));
    MARK('surface', px + pw - 14 - cw, cy - 9, cw, 18, 'chip');
    ptext(dc, chip, px + pw - 14 - cw / 2, cy, P43, RX.ink, { align: 'center', mid: true });
  });
  head();
  return rotEnd(dc, sz);
}

// 4 Division: standings strips, playoff and division odds
function gamesBack(data) {
  const T_ = data.teams || {}, d = arr(data.division), club = data.club.abbr;
  const me = T_[club], lead = T_[d[0]];
  if (!me || !lead) return '';
  const gb = (a, b) => ((a.w - b.w) + (b.l - a.l)) / 2;
  if (d[0] === club) { const s = T_[d[1]]; const g = s ? gb(me, s) : 0; return g <= 0 ? 'TIED FOR 1ST' : g === 0.5 ? 'UP HALF A GAME' : `UP ${fmtN(g)} GAMES`; }
  const g = gb(lead, me);
  return g <= 0 ? 'TIED FOR 1ST' : g === 0.5 ? 'HALF GAME BACK' : `${fmtN(g)} GAME${g === 1 ? '' : 'S'} BACK`;
}
async function scrDivision(data) {
  const sz = widgetSize('large'), club = data.club.abbr, div = arr(data.division);
  const keys = clubKeys(data).slice(0, 4);
  const A = await rotAssets(data, { abbrs: div, stands: [club], keys, wm: div, conf: data.club.conf });
  const { dc, W, H, head } = rotStart(sz, A, `${data.club.division} · ${data.club.left} LEFT`, gamesBack(data));
  rBand(dc, A.standsOf[club], HB, 33, W);
  const top = HB + 33;
  const rowH = 31, rowG = 4, oddsY = top + 6 + 4 * (rowH + rowG) + 2, turfY = oddsY + 56 + 6;
  rFill(dc, top, turfY - top, W);
  div.forEach((a, i) => {
    const y = top + 6 + i * (rowH + rowG), me = a === club;
    const bg = me ? secondary(a) : mixHex(stripColor(a), RX.fill, 0.3), edge = me ? primary(a) : stripEdge(a), fg = me ? primary(a) : '#ffffff';
    fillRounded(dc, 10, y, W - 20, rowH, 5, new Color(bg));
    R(dc, 10, y + 2, 5, rowH - 4, new Color(edge));
    if (me) strokeRounded(dc, 11, y + 1, W - 22, rowH - 2, 4, 2, new Color(edge));
    MARK('surface', 10, y, W - 20, rowH, 'row');
    rLogo(dc, A, a, 26, y + 4.5, 22);
    const t = (data.teams || {})[a] || {};
    const rec = wlText(t);
    const rw = estW(rec, 20, 'cond');
    const side = `${t.streak || ''}${t.diff != null ? ' · ' + (t.diff > 0 ? '+' : '') + t.diff : ''}`;
    const sw = pixW(side) * P1;
    const wmMax = W - 20 - 16 - 22 - 10 - rw - sw - 40;
    // a dark wordmark (made for a light page) would vanish on a dark strip: the nickname in white instead
    if (me || !WM_DARK.has(a)) rWordmark(dc, A, a, 58, y + 7.5, 16, wmMax);
    else { const nm = teamName(a).toUpperCase(); rBig(dc, nm, 58, y + 5, fitSize(nm, wmMax, 18, 'cond', 11), '#ffffff', 'left', wmMax); }
    rBig(dc, rec, W - 22, y + 3, 20, fg, 'right', rw + 10);
    ptext(dc, side, W - 22 - rw - 12, y + rowH / 2, P1, me ? fg : RX.mut, { align: 'right', mid: true });
  });
  rPlate(dc, 10, oddsY, W - 20, 56);
  if (A.conf) dc.drawImageInRect(A.conf, new Rect(20, oddsY + 11, 34, 34));
  const gx = 64, gw = W - 20 - (gx - 10) - 12;
  const row = (y, label, p, hex) => {
    ptext(dc, label, gx, y, P1, hex, { mid: true });
    const vx = 10 + (W - 20) - 12;
    ptext(dc, pct(p), vx, y, P1, hex, { mid: true, align: 'right' });
    rSegs(dc, gx + 70, y - 5, gw - 70 - 40, 10, Math.round((p || 0) * 20), 20, hex);
  };
  row(oddsY + 19, 'PLAYOFFS', data.odds.playoffs, RX.led);
  row(oddsY + 37, 'DIVISION', data.odds.divWin, '#9fd3ff');
  rTurf(dc, A, 0, turfY, W, H - turfY);
  keys.forEach((k, i) => rSprite(dc, sprOf(A, k, k === (data.best || {}).key ? 'cheer' : 'fig'), W * (0.2 + 0.2 * i), H - 12));
  head();
  return rotEnd(dc, sz);
}

// 5 Playoff seed odds
async function scrSeeds(data) {
  const sz = widgetSize('large'), club = data.club.abbr, o = data.odds;
  const keys = clubKeys(data).slice(0, 5);
  const A = await rotAssets(data, { abbrs: [club], stands: [club], keys, conf: data.club.conf });
  const { dc, W, H, head } = rotStart(sz, A, `${data.club.conf} PLAYOFF SEED`, 'WHERE WE LAND');
  rBand(dc, A.crowdOf[club], HB, 33, W);
  const top = HB + 33, turfY = H - 76, tilesY = turfY - 6 - 44, colsY = top + 6 + 26 + 4;
  rFill(dc, top, turfY - top, W);
  rPlate(dc, 10, top + 6, W - 20, 26);
  if (A.conf) dc.drawImageInRect(A.conf, new Rect(20, top + 11, 16, 16));
  const cw = (W - 20 - 16) / 7, cx0 = 18;
  ptext(dc, 'DIVISION WINNERS', cx0 + 2 * cw + 8, top + 19, P1, RX.mut, { align: 'center', mid: true });
  ptext(dc, 'WILD CARDS', cx0 + 5.5 * cw, top + 19, P1, RX.mut, { align: 'center', mid: true });
  const ch = tilesY - 6 - colsY;
  rPlate(dc, 10, colsY, W - 20, ch);
  const seeds = arr(o.seeds), mx = Math.max(0.4, ...seeds);
  seeds.slice(0, 7).forEach((p, i) => {
    const x = cx0 + i * cw, wc = i >= 4, hex = wc ? RX.sky : RX.gold;
    ptext(dc, `${Math.round(p * 100)}%`, x + cw / 2, colsY + 15, P43, wc ? RX.sky : RX.led, { align: 'center', mid: true, maxW: cw - 4 });
    const sy = colsY + 26, sh = ch - 26 - 34, n = p > 0 ? Math.max(1, Math.round((8 * p) / mx)) : 0;
    const segH = (sh - 2 * 7) / 8;
    for (let k = 0; k < 8; k++) fillRounded(dc, x + 3, sy + sh - (k + 1) * segH - k * 2, cw - 6, segH, 1, new Color(k < n ? hex : RX.seg));
    rBig(dc, String(i + 1), x + cw / 2, colsY + ch - 30, 20, '#ffffff', 'center', cw - 6);
    if (i === 3) for (let dy = colsY + 10; dy < colsY + ch - 10; dy += 6) R(dc, x + cw - 1, dy, 2, 3, new Color('#263055'));
  });
  const tw = (W - 20 - 20) / 3;
  [['IN', o.playoffs, RX.grn], ['BYE', o.bye, RX.led], ['SUPER BOWL', o.superBowl, RX.led]].forEach(([k, v, hex], i) => {
    const x = 10 + i * (tw + 10);
    rPlate(dc, x, tilesY, tw, 44);
    ptext(dc, k, x + tw / 2, tilesY + 15, P1, RX.mut, { align: 'center', mid: true, maxW: tw - 14 });
    ptext(dc, pct(v) || '0%', x + tw / 2, tilesY + 30, P43, hex, { align: 'center', mid: true });
  });
  rTurf(dc, A, 0, turfY, W, H - turfY);
  keys.forEach((k, i) => rSprite(dc, sprOf(A, k, k === (data.best || {}).key ? 'cheer' : 'fig'), W * (0.11 + 0.195 * i), H - 10, 3));
  head();
  return rotEnd(dc, sz);
}

// 6 Injury report
async function scrInjuries(data) {
  const sz = widgetSize('large'), club = data.club.abbr;
  const inj = arr(data.injuries).filter((p) => p.team === club || !p.team);
  const P = data.players || {};
  const hurt = new Set(inj.map((p) => p.key));
  const withFig = (k) => P[k] && P[k].sprites && P[k].sprites.fig;
  const healthy = clubKeys(data).filter((k) => !hurt.has(k));
  const injFig = inj.map((p) => p.key).filter(withFig).slice(0, 2);
  const row = [...healthy.slice(0, 4 - injFig.length), ...injFig];
  const A = await rotAssets(data, { abbrs: [club], stands: [club], keys: row });
  const counts = {};
  inj.forEach((p) => { const s = statusShort(p.status); counts[s] = (counts[s] || 0) + 1; });
  const right = Object.entries(counts).map(([s, n]) => `${n} ${s}`).join(' · ');
  const { dc, W, H, head } = rotStart(sz, A, `INJURIES · WEEK ${data.week}`, right, { color: '#ff8a8a', stops: [[0, '#4a1a2a'], [1, RX.deep]] });
  rBand(dc, A.standsOf[club], HB, 33, W);
  const rowsN = Math.min(2, inj.length);
  const bottom = 6 + 42 + 8 + rowsN * 54 + 4;
  const turfY = HB + 33, turfB = H - bottom - 4;
  rTurf(dc, A, 0, turfY, W, turfB - turfY, false);
  rFill(dc, turfB, H - turfB, W);
  const n = row.length, slot = (W - 20) / Math.max(4, n);
  const bestSzn = Math.max(0, ...row.filter((k) => !hurt.has(k)).map((k) => (P[k] || {}).szn || 0));
  row.forEach((k, i) => {
    const cx = 10 + slot * (i + 0.5) + (slot * (4 - n)) / 2;
    if (hurt.has(k)) R(dc, cx - slot / 2 + 2, turfY, slot - 4, turfB - turfY, rgba('#000000', 0.45));
    rSprite(dc, sprOf(A, k, 'fig'), cx, turfB - 10, turfB - turfY >= 112 ? 6 : 3);
    const p = P[k] || {}, ij = inj.find((x) => x.key === k);
    const best = !ij && p.szn === bestSzn;
    const bg = ij ? RX.amber : best ? RX.gold : null;
    rPlate(dc, cx - slot / 2 + 3, turfB + 6, slot - 6, 42, bg ? { bg, edge: RX.plateEdge } : {});
    ptext(dc, p.last || '', cx, turfB + 6 + 15, P1, ij ? '#ffffff' : best ? RX.ink : RX.mut, { align: 'center', mid: true, maxW: slot - 18 });
    ptext(dc, ij ? statusShort(ij.status) : p.szn || '', cx, turfB + 6 + 30, P43, ij ? '#ffffff' : best ? RX.ink : RX.led, { align: 'center', mid: true });
  });
  inj.slice(0, rowsN).forEach((p, i) => {
    const y = turfB + 6 + 42 + 8 + i * 54;
    rPlate(dc, 10, y, W - 20, 48);
    const st = statusShort(p.status), cw = pixW(st) * P43 + 12;
    const chipBg = /^(Q|D)$/.test(st) ? RX.amber : RX.out;
    fillRounded(dc, 24, y + 13, cw, 22, 3, new Color(chipBg));
    MARK('surface', 24, y + 13, cw, 22, 'chip');
    ptext(dc, st, 24 + cw / 2, y + 24, P43, '#ffffff', { align: 'center', mid: true });
    rLogo(dc, A, club, 24 + cw + 10, y + 11, 26);
    const part = String(p.part || '').toUpperCase();
    const pw = part ? Math.min(pixW(part) * P1, 90) : 0;
    const nx = 24 + cw + 46, nmax = W - 10 - 14 - pw - 12 - nx;
    const nm = `${p.last} · ${p.pos}`.toUpperCase();
    const fs = fitSize(nm, nmax, 22, 'cond', 14);
    rBig(dc, nm, nx, y + 24 - fs * 0.62, fs, '#ffffff', 'left', nmax);
    if (part) ptext(dc, part, W - 24, y + 24, P1, RX.mut, { align: 'right', mid: true, maxW: 90 });
  });
  head();
  return rotEnd(dc, sz);
}

// 7 MVP race: the podium, the club's best
async function scrMvp(data) {
  const sz = widgetSize('large'), club = data.club.abbr, m = arr(data.mvp).slice(0, 3), b = data.best;
  const A = await rotAssets(data, { abbrs: [club, ...m.map((p) => p.team)], stands: [club], keys: [...m.map((p) => p.key), b && b.key] });
  const { dc, W, H, head } = rotStart(sz, A, 'MVP RACE', 'SEASON SCORE');
  rBand(dc, A.standsOf[club], HB, 33, W); rBand(dc, A.crowdOf[club], HB + 33, 33, W);
  const turfY = HB + 66, turfB = H - 72;
  rTurf(dc, A, 0, turfY, W, turfB - turfY);
  rFill(dc, turfB, H - turfB, W);
  const room = turfB - turfY - 104;
  const k = Math.min(1, room / 114);
  const steps = [[1, 0.181, 104, 92], [0, 0.5, 112, 114], [2, 0.819, 104, 80]];
  steps.forEach(([i, at, w, h]) => {
    const p = m[i];
    if (!p) return;
    const sh = Math.max(64, Math.round(h * k)), cx = W * at, top = turfB - sh;
    const bg = i === 0 ? RX.gold : stripColor(p.team), fg = inkFor(bg);
    fillRounded(dc, cx - w / 2, top, w, sh + 6, 4, new Color(bg));
    R(dc, cx - w / 2 + 2, top + 1, w - 4, 3, rgba('#ffffff', 0.3));
    MARK('surface', cx - w / 2, top, w, sh, 'step');
    rSprite(dc, sprOf(A, p.key, 'fig'), cx, top - 4);
    const rank = String(i + 1);
    const rw = estW(rank, 34, 'cond');
    rLogo(dc, A, p.team, cx - (26 + 4 + rw) / 2, top + 9, 26);
    rBig(dc, rank, cx - (26 + 4 + rw) / 2 + 30, top + 2, 34, fg, 'left', rw + 6);
    const fs = fitSize(p.last.toUpperCase(), w - 16, 20, 'cond', 12);
    rBig(dc, p.last.toUpperCase(), cx, top + 40 + (20 - fs) / 2, fs, fg, 'center', w - 12);
    ptext(dc, `${p.team} · SZN ${p.szn}`, cx, top + 64, P1, fg, { align: 'center', mid: true, maxW: w - 14 });
  });
  if (b) {
    const y = H - 66;
    fillRounded(dc, 10, y, 58, 58, 6, new Color(RX.deep));
    R(dc, 12, y + 35, 54, 21, new Color('#2b6b2b'));
    strokeRounded(dc, 11, y + 1, 56, 56, 5, 2, new Color(RX.gold));
    rSprite(dc, sprOf(A, b.key, 'fig'), 39, y + 53, 3);
    const px = 76, pw = W - 10 - px;
    rPlate(dc, px, y, pw, 58);
    rLogo(dc, A, club, px + 10, y + 14, 30);
    const chip = `SZN ${b.szn}`, cw = pixW(chip) * P43 + 12;
    ptext(dc, `${data.club.name} BEST`, px + 50, y + 14, P1, RX.mut, { maxW: pw - 50 - cw - 24 });
    const nm = b.last.toUpperCase(), fs = fitSize(nm, pw - 50 - cw - 24, 26, 'cond', 14);
    rBig(dc, nm, px + 50, y + 24 + (26 - fs) / 2, fs, '#ffffff', 'left', pw - 50 - cw - 20);
    fillRounded(dc, px + pw - 14 - cw, y + 20, cw, 18, 3, new Color(RX.gold));
    MARK('surface', px + pw - 14 - cw, y + 20, cw, 18, 'chip');
    ptext(dc, chip, px + pw - 14 - cw / 2, y + 29, P43, RX.ink, { align: 'center', mid: true });
  }
  head();
  return rotEnd(dc, sz);
}

// 8 Sack race: the league's top five and the club's own, bars in each club's colour
async function scrSacks(data) {
  const sz = widgetSize('large'), club = data.club.abbr, sr = data.sackRace;
  const rows = [...arr(sr.top)];
  arr(sr.club).forEach((p) => { if (rows.length < 7 && !rows.some((r) => r.key === p.key)) rows.push(p); });
  const mineK = arr(sr.club).map((p) => p.key).slice(0, 2);
  const A = await rotAssets(data, { abbrs: [...new Set(rows.map((r) => r.team).concat([club]))], stands: [club], keys: mineK });
  const { dc, W, H, head } = rotStart(sz, A, 'SACK RACE · NFL', `${data.club.name} IN GOLD`);
  rBand(dc, A.standsOf[club], HB, 33, W);
  const top = HB + 33;
  rFill(dc, top, H - top, W);
  rTurf(dc, A, 0, top, 96, H - top);
  const half = (H - top) / 2;
  mineK.forEach((k, i) => rSprite(dc, sprOf(A, k, i === 0 && k === (data.best || {}).key ? 'cheer' : 'fig'), 48, top + half * (i + 1) - 12));
  const px = 104, pw = W - 10 - px, py = top + 8, ph = H - 8 - py;
  rPlate(dc, px, py, pw, ph);
  const mx = Math.max(...rows.map((r) => r.value), 1);
  const rh = (ph - 12) / 7;
  rows.forEach((r, i) => {
    const y = py + 6 + i * rh, me = r.team === club;
    if (me) { fillRounded(dc, px + 8, y + 1, pw - 16, rh - 2, 3, new Color(RX.deep)); R(dc, px + 8, y + 1, 3, rh - 2, new Color(RX.gold)); }
    MARK('surface', px + 8, y + 1, pw - 16, rh - 2, 'row');
    ptext(dc, String(r.rank), px + 20, y + 13, P1, RX.mut, { mid: true });
    const ab = r.team, aw = pixW(ab) * P1;
    ptext(dc, ab, px + pw - 18, y + 13, P1, '#c8cde0', { align: 'right', mid: true });
    rLogo(dc, A, ab, px + pw - 18 - aw - 22, y + 5, 16);
    const nmax = pw - 18 - aw - 30 - 34;
    const fs = fitSize(r.last.toUpperCase(), nmax, 16, 'cond', 11);
    rBig(dc, r.last.toUpperCase(), px + 34, y + 5 + (16 - fs) / 2, fs, '#ffffff', 'left', nmax);
    const hex = me ? RX.gold : inkOf(ab);
    rSegs(dc, px + 34, y + rh - 12, pw - 34 - 60, 5, Math.round((13 * r.value) / mx), 13, hex);
    ptext(dc, fmtN(r.value), px + pw - 18, y + rh - 10, P1, RX.led, { align: 'right', mid: true });
  });
  head();
  return rotEnd(dc, sz);
}

// 9 Road ahead: the games left as tickets, the last five
async function scrRoad(data) {
  const sz = widgetSize('large'), club = data.club.abbr;
  const left = remaining(data).slice(0, 4), done = arr(data.schedule).filter((g) => g.played).slice(-5);
  const keys = clubKeys(data).slice(0, 6);
  const A = await rotAssets(data, { abbrs: [club, ...left.map((g) => g.opp), ...done.map((g) => g.opp)], stands: [club], keys, wm: left.map((g) => g.opp) });
  const { dc, W, H, head } = rotStart(sz, A, `ROAD AHEAD · ${data.club.left} LEFT`, wlText(data.club));
  rBand(dc, A.standsOf[club], HB, 33, W);
  const top = HB + 33, tw = (W - 28) / 2, th = 98;
  const lastY = top + 6 + 2 * (th + 6), turfY = lastY + 38 + 6;
  rFill(dc, top, turfY - top, W);
  left.forEach((g, i) => {
    const x = 10 + (i % 2) * (tw + 8), y = top + 6 + Math.floor(i / 2) * (th + 6);
    fillRounded(dc, x, y + 3, tw, th, 6, rgba('#000000', 0.5));
    fillRounded(dc, x, y, tw, th, 6, new Color(RX.cream));
    fillRounded(dc, x, y, tw, 18, 6, new Color(primary(club)));
    R(dc, x, y + 10, tw, 8, new Color(primary(club)));
    MARK('surface', x, y, tw, 18, 'ticket');
    ptext(dc, `WK ${g.week}`, x + 8, y + 9, P1, secondary(club), { mid: true });
    ptext(dc, dateText(g.kickoff), x + tw - 8, y + 9, P1, secondary(club), { mid: true, align: 'right' });
    // the stub: a dashed tear line with notches
    for (let dx = x + 6; dx < x + tw - 8; dx += 7) R(dc, dx, y + 62, 4, 1.5, rgba(RX.ink, 0.35));
    dc.setFillColor(new Color(RX.fill)); dc.fillEllipse(new Rect(x - 6, y + 56, 12, 12)); dc.fillEllipse(new Rect(x + tw - 6, y + 56, 12, 12));
    const lgS = 30, wm = rWordmark(dc, A, g.opp, 0, 0, 18, tw - 24 - lgS - 8, false);
    const tot = lgS + (wm ? 8 + wm : 0);
    const mx = x + (tw - tot) / 2;
    rLogo(dc, A, g.opp, mx, y + 25, lgS);
    if (wm) rWordmark(dc, A, g.opp, mx + lgS + 8, y + 31, 18, tw - 24 - lgS - 8);
    MARK('surface', x, y + 64, tw, th - 64, 'ticket');
    ptext(dc, `${g.home ? 'HOME' : 'AWAY'} · ${clockAmPm(new Date(g.kickoff))}`, x + 8, y + 81, P1, RX.ink, { mid: true, maxW: tw - 60 });
    ptext(dc, recOf(data, g.opp), x + tw - 8, y + 81, P1, RX.ink, { mid: true, align: 'right' });
  });
  rPlate(dc, 10, lastY, W - 20, 38);
  const lw = ptext(dc, `LAST ${done.length}`, 22, lastY + 19, P1, RX.mut, { mid: true }).w;
  const pts = done.reduce((s, g) => [s[0] + (g.for || 0), s[1] + (g.against || 0)], [0, 0]);
  const ps = `${pts[0]}-${pts[1]}`, psw = pixW(ps) * P1;
  ptext(dc, ps, W - 22, lastY + 19, P1, RX.mut, { mid: true, align: 'right' });
  const cx0 = 22 + lw + 8, cx1 = W - 22 - psw - 8, cw = (cx1 - cx0 - 4 * 5) / 5;
  done.forEach((g, i) => {
    const x = cx0 + i * (cw + 5);
    fillRounded(dc, x, lastY + 9, cw, 20, 3, new Color(g.result === 'W' ? RX.win : g.result === 'L' ? RX.out : RX.amber));
    MARK('surface', x, lastY + 9, cw, 20, 'chip');
    rLogo(dc, A, g.opp, x + cw / 2 - 15, lastY + 12, 14);
    ptext(dc, g.result, x + cw / 2 + 4, lastY + 19, P43, '#ffffff', { mid: true });
  });
  rTurf(dc, A, 0, turfY, W, H - turfY);
  if (H - turfY >= 62) keys.forEach((k, i) => rSprite(dc, sprOf(A, k, 'fig'), W * (0.093 + 0.162 * i), H - 10, 3));
  head();
  return rotEnd(dc, sz);
}

// 10 Game of the week and the slate
function slateGames(data) {
  return arr(data.slate).filter((g) => Date.parse(g.kickoff) > NOWMS - GAME_LEN).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff) || (a.away < b.away ? -1 : 1));
}
function gameOfWeek(data, games) {
  const T_ = data.teams || {};
  const pctOf = (a) => { const t = T_[a]; return t ? (t.w + t.t / 2) / Math.max(1, t.w + t.l + t.t) : 0; };
  const pool = games.filter((g) => g.home !== data.club.abbr && g.away !== data.club.abbr);
  return pool.find((g) => g.gotw) || pool.slice().sort((a, b) => pctOf(b.away) + pctOf(b.home) - pctOf(a.away) - pctOf(a.home))[0];
}
async function scrSlate(data) {
  const sz = widgetSize('large'), club = data.club.abbr;
  const games = slateGames(data), g = gameOfWeek(data, games);
  const list = games.filter((x) => x !== g && x.home !== club && x.away !== club);
  const ka = arr((data.top || {})[g.away]).slice(0, 2), kh = arr((data.top || {})[g.home]).slice(0, 2);
  const A = await rotAssets(data, { abbrs: [g.away, g.home, ...list.flatMap((x) => [x.away, x.home])], stands: [g.home], keys: [...ka, ...kh], wm: [g.away, g.home] });
  const { dc, W, H, head } = rotStart(sz, A, 'GAME OF THE WEEK', kickText(g.kickoff).toUpperCase(), { color: '#ffffff', stops: [[0, stripColor(g.away)], [0.5, '#0b0f20'], [1, stripColor(g.home)]] });
  rBand(dc, A.standsOf[g.home], HB, 33, W); rBand(dc, A.crowdOf[g.home], HB + 33, 33, W);
  const top = HB + 66, py = top + 6, turfY = py + 40 + 6, turfB = turfY + 106;
  rFill(dc, top, turfY - top, W);
  rPlate(dc, 10, py, W - 20, 40, { bg: RX.cream, edge: RX.gold });
  let wmH = 18;
  const widthAt = (h) => 28 * 2 + 4 * 10 + estW('AT', 18, 'cond') + rWordmark(dc, A, g.away, 0, 0, h, 999, false) + rWordmark(dc, A, g.home, 0, 0, h, 999, false);
  while (wmH > 10 && widthAt(wmH) > W - 48) wmH -= 1;
  let x = 10 + (W - 20 - widthAt(wmH)) / 2;
  rLogo(dc, A, g.away, x, py + 6, 28); x += 38;
  x += rWordmark(dc, A, g.away, x, py + 20 - wmH / 2, wmH, 140) + 10;
  rBig(dc, 'AT', x, py + 8, 18, RX.purple); x += estW('AT', 18, 'cond') + 10;
  x += rWordmark(dc, A, g.home, x, py + 20 - wmH / 2, wmH, 140) + 10;
  rLogo(dc, A, g.home, x, py + 6, 28);
  rTurf(dc, A, 0, turfY, W, turfB - turfY);
  ka.forEach((k, i) => rSprite(dc, sprOf(A, k, 'fig'), W * (0.137 + 0.181 * i), turfB - 4));
  kh.forEach((k, i) => rSprite(dc, sprOf(A, k, 'left'), W * (0.681 + 0.181 * i), turfB - 4));
  rFill(dc, turfB, H - turfB, W);
  const lh = H - 8 - (turfB + 6);
  if (list.length) {
    rPlate(dc, 10, turfB + 6, W - 20, lh, { top: '#141c3a', bot: RX.board, edge: '#2a3666' });
    const rows = Math.max(1, Math.min(6, Math.floor((lh - 12) / 16))), rh = (lh - 12) / rows;
    const colW = (W - 20 - 20 - 14) / 2;
    const day0 = new Date(Date.parse(g.kickoff)).getDay();
    list.slice(0, rows * 2).forEach((s, i) => {
      const cx = 20 + (i >= rows ? colW + 14 : 0), cy = turfB + 6 + 6 + (i % rows) * rh + rh / 2;
      rLogo(dc, A, s.away, cx, cy - 7, 14);
      ptext(dc, s.away, cx + 17, cy, P43, '#ffffff', { mid: true });
      ptext(dc, '@', cx + 50, cy, P1, RX.dim, { mid: true });
      rLogo(dc, A, s.home, cx + 60, cy - 7, 14);
      ptext(dc, s.home, cx + 77, cy, P43, '#ffffff', { mid: true });
      const d = new Date(Date.parse(s.kickoff));
      const t = (d.getDay() !== day0 ? DAYS[d.getDay()].slice(0, 2) + ' ' : '') + clockText(d);
      ptext(dc, t, cx + colW, cy, P43, RX.led, { mid: true, align: 'right', maxW: colW - 108 });
    });
  }
  head();
  return rotEnd(dc, sz);
}

// 11 Milestone watch
async function scrMilestones(data) {
  const sz = widgetSize('large'), club = data.club.abbr, ms = arr(data.milestones).slice(0, 2);
  const A = await rotAssets(data, { abbrs: [club], stands: [club], keys: ms.map((m) => m.key) });
  const { dc, W, H, head } = rotStart(sz, A, 'MILESTONE WATCH', 'THIS SEASON');
  rBand(dc, A.standsOf[club], HB, 33, W);
  const top = HB + 33;
  rTurf(dc, A, 0, top, W, H - top);
  const ch = Math.floor((H - top - 10 - 8 - 20 * (ms.length - 1)) / 2), cx = 150 * W / 364;
  ms.forEach((m, i) => {
    const y = top + 10 + i * (ch + 20), cw = W - 10 - cx;
    rSprite(dc, sprOf(A, m.key, 'fig'), cx / 2, y + ch - 8);
    rPlate(dc, cx, y, cw, ch);
    rLogo(dc, A, club, cx + cw - 32, y + 8, 24);
    ptext(dc, `${m.last} · ${m.label}`, cx + 14, y + 22, P1, RX.mut, { maxW: cw - 28 - 30 });
    const to = fmtN(m.goal - m.value);
    const vw = rBig(dc, to, cx + 14, y + 36, 44, '#ffffff');
    ptext(dc, `TO ${fmtN(m.goal)}`, cx + 14 + vw + 10, y + 36 + 34, P43, RX.gold, { maxW: cw - 28 - vw - 10 });
    rSegs(dc, cx + 14, y + ch - 46, cw - 28, 10, Math.round((20 * m.value) / m.goal), 20, RX.gold);
    ptext(dc, `${fmtN(m.value)} · ON PACE FOR ${fmtN(m.pace)}`, cx + 14, y + ch - 24, P1, RX.mut, { maxW: cw - 28 });
  });
  head();
  return rotEnd(dc, sz);
}

// 12 Live: the scoreboard view (one more large live style)
async function liveLargeBoard(data, ctx) {
  const sz = widgetSize('large'), g = ctx.game, summary = ctx.summary, club = data.club.abbr;
  const [a, b] = clubSideFirst(g, club);
  const espnMap = byEspnId(data), leaders = clubLeaders(g, summary, espnMap);
  const qb = qbFor(data, espnMap, leaders, a.abbr);
  const hand = (ab) => playerFor(data, espnMap, hotHand(leaders[ab]));
  const hA = hand(a.abbr), hB = hand(b.abbr);
  const keys = [qb, hA, hB].filter(Boolean).map((p) => p.key);
  const A = await rotAssets(data, { abbrs: [a.abbr, b.abbr], stands: [a.abbr], keys, kinds: ['fig', 'left', 'cheer'] });
  const live = g.state === 'in';
  const { dc, W, H, head } = rotStart(sz, A, `${live ? 'LIVE · ' : ''}${quarterText(g)}`, `WEEK ${data.week}`, { color: '#ff5a5a', stops: [[0, '#5a1020'], [1, '#2a0b14']], dot: live });
  rBand(dc, A.crowdOf[a.abbr], HB, 33, W);
  const top = HB + 33, bh = 106, turfY = top + 6 + bh + 6;
  rFill(dc, top, turfY - top, W);
  const bw = W - 20 - 66 - 8;
  const ls = (t) => [0, 1, 2, 3].map((i) => ({ s: t.ls[i] == null ? '' : i === 3 && t.ls.length > 4 ? t.ls.slice(3).reduce((s, v) => s + (v || 0), 0) : t.ls[i] }));
  const lead = (a.score || 0) - (b.score || 0);
  const dd = (fdChip(g) || '').replace(/^Q\d.*$/, '');
  const drive = driveText(summary).toUpperCase().replace(/PLAYS?/g, (m) => m).replace(/YARDS?/g, 'YDS').replace(/,/g, ' ·').replace(/\s+·\s+\d+:\d+$/, '');
  rBoard(dc, A, 10, top + 6, bw, bh, [
    [{ s: a.abbr, c: '#ffffff' }, ...ls(a), { s: a.score == null ? 0 : a.score, px: P73, c: lead < 0 ? RX.dim : RX.led }],
    [{ s: b.abbr, c: '#ffffff' }, ...ls(b), { s: b.score == null ? 0 : b.score, px: P73, c: lead > 0 ? RX.dim : RX.led }],
  ], [{ s: dd || (g.state === 'post' ? 'FINAL' : ''), px: P43 }, { s: drive, px: P43 }]);
  // timeouts
  const tx = 10 + bw + 8, tw = W - 10 - tx;
  rPlate(dc, tx, top + 6, tw, bh);
  ptext(dc, 'TIMEOUTS', tx + tw / 2, top + 6 + 18, P1, RX.mut, { align: 'center', mid: true, maxW: tw - 10 });
  const sit = g.sit || {};
  [[a, 0], [b, 1]].forEach(([t, i]) => {
    const y = top + 6 + 36 + i * 34;
    ptext(dc, t.abbr, tx + tw / 2, y, P1, RX.mut, { align: 'center', mid: true });
    const left = t === g.home ? sit.homeTO : sit.awayTO;
    for (let k = 0; k < 3; k++) { const img = k < (left == null ? 3 : left) ? A.clockOn : A.clockOff; if (img) dc.drawImageInRect(img, new Rect(tx + tw / 2 - 24 + k * 16, y + 7, 14, 14)); }
  });
  // the field: the club's end zone on the left, line of scrimmage blue, first-down line gold, the ball on the spot
  rTurf(dc, A, 0, turfY, W, H - turfY);
  const ez = 34;
  R(dc, 0, turfY, ez, H - turfY, rgba(stripColor(a.abbr), 0.82));
  R(dc, W - ez, turfY, ez, H - turfY, rgba(stripColor(b.abbr), 0.82));
  rLogo(dc, A, a.abbr, (ez - 22) / 2 + 2, turfY + (H - turfY) / 2 - 11, 22);
  rLogo(dc, A, b.abbr, W - ez + (ez - 22) / 2 - 2, turfY + (H - turfY) / 2 - 11, 22);
  const fp = fieldPos(g), field = W - 2 * ez;
  const xAt = (yd, poss) => (poss === a.abbr ? ez + (field * yd) / 100 : W - ez - (field * yd) / 100);
  let losX = null;
  if (fp && sit.poss) {
    losX = xAt(fp.yard, sit.poss);
    const fdX = xAt(fp.first, sit.poss);
    R(dc, losX - 1.5, turfY, 3, H - turfY, new Color('#3b8cff'));
    R(dc, fdX - 1.5, turfY, 3, H - turfY, new Color('#ffd400'));
    if (A.fd) drawArt(dc, A.fd, fdX - 11, turfY + 6, 26, 26, 3);
  }
  const feet = H - 12;
  if (qb) rSprite(dc, sprOf(A, qb.key, 'fig'), W * 0.2, feet);
  if (hA && (!qb || hA.key !== qb.key)) rSprite(dc, sprOf(A, hA.key, 'fig'), W * 0.47, feet);
  if (hB) rSprite(dc, sprOf(A, hB.key, 'left'), W * 0.82, feet);
  if (A.ball && losX != null) drawArt(dc, A.ball, Math.max(ez + 4, Math.min(W - ez - 24, losX - 10)), H - 22, 40, 20, 3);
  head();
  return rotEnd(dc, sz);
}

// ---------- which screen ----------
const ROT_ORDER = ['next', 'last', 'leaders', 'division', 'seeds', 'injuries', 'mvp', 'sacks', 'road', 'slate', 'milestones'];
const ROT_ALIAS = { injury: 'injuries', milestone: 'milestones', sack: 'sacks', seed: 'seeds', board: 'live', scoreboard: 'live', gotw: 'slate', leader: 'leaders' };
const pinnedScreen = () => { const m = /\bscreen:([a-z]+)/i.exec(PARAM); if (!m) return null; const s = m[1].toLowerCase(); return ROT_ALIAS[s] || s; };
function rotAvailable(data) {
  const live = data.status === 'live';
  const has = {
    next: !!(live && data.next && data.next.opp && data.teams),
    last: !!(data.last && data.last.played && data.last.for != null),
    leaders: leaderRows(data).length >= 3,
    division: arr(data.division).length === 4 && !!data.teams,
    seeds: live && arr((data.odds || {}).seeds).reduce((s, v) => s + v, 0) > 0.01,
    injuries: live && arr(data.injuries).length > 0,
    mvp: arr(data.mvp).length >= 3,
    sacks: !!(data.sackRace && arr(data.sackRace.top).length >= 3),
    road: live && remaining(data).length > 0 && !!data.teams,
    slate: slateGames(data).length >= 3 && !!gameOfWeek(data, slateGames(data)),
    milestones: live && arr(data.milestones).length > 0,
  };
  return ROT_ORDER.filter((k) => has[k]);
}
// One screen per 15 minutes: index = floor((now - anchor) / 15 min) mod the screens with data. The anchor is the start
// of the final window (Last game comes first) or of the day before a game (Next game first); otherwise 0.
const ROT_STEP = 15 * MIN;
function rotPick(data, ctx) {
  let list = rotAvailable(data);
  let anchor = 0;
  const lk = data.last && Date.parse(data.last.kickoff), nk = data.next && Date.parse(data.next.kickoff);
  if (ctx.mode === 'final' && lk) { anchor = lk + GAME_LEN; list = ['last', ...list.filter((k) => k !== 'last')]; }
  else if (ctx.mode === 'preview' && nk) { anchor = nk - 30 * HOUR; list = ['next', ...list.filter((k) => k !== 'next')]; }
  if (!list.length) return null;
  ctx.rotAnchor = anchor;
  const pin = FORCE.screen || pinnedScreen();
  if (pin && list.includes(pin)) return pin;
  return list[mod(Math.floor((NOWMS - anchor) / ROT_STEP), list.length)];
}
const ROT_FN = { next: scrNext, last: scrLast, leaders: scrLeaders, division: scrDivision, seeds: scrSeeds, injuries: scrInjuries, mvp: scrMvp,
  sacks: scrSacks, road: scrRoad, slate: scrSlate, milestones: scrMilestones };
async function rotLarge(data, ctx) {
  const name = rotPick(data, ctx);
  if (!name) return null;
  ctx.screen = name;
  if (name === 'last') ctx.lastSummary = FORCE.summary || (data.last.espn ? await loadSummary(data.last.espn, 6 * HOUR) : null);
  return ROT_FN[name](data, ctx);
}
// Large, not live: the rotation in the between, preview, final and offseason modes, and on a Sunday before kickoff when
// the club isn't playing that day; the Parameter `screen:classic` keeps the earlier single view
function rotates(data, ctx) {
  if (FAMILY !== 'large' || FORCE.screen === 'classic' || pinnedScreen() === 'classic') return false;
  if (['between', 'offseason', 'preview', 'final'].includes(ctx.mode)) return true;
  if (ctx.mode === 'slate') {
    const club = data.club.abbr;
    return !(ctx.live && ctx.live.length) && !arr(ctx.board).some((g) => involves(g, club) && dayNum(new Date(g.kick)) === TODAY);
  }
  return false;
}
// Large live: the classic view and the scoreboard view alternate every 15 minutes; the Parameter `bug`, `classic` or
// `board` (or `screen:live`) pins one
function liveLargeStyle() {
  if (FORCE.style && ['classic', 'bug', 'board'].includes(FORCE.style)) return FORCE.style;
  const m = /\b(bug|classic|board)\b/i.exec(PARAM);
  if (m) return m[1].toLowerCase();
  if (pinnedScreen() === 'live') return 'board';
  return ['classic', 'board'][Math.floor(NOWMS / (15 * MIN)) % 2];
}

// ---------- the news widget (large; widget Parameter `news`) ----------
// League-wide breaking news from ESPN's public NFL news feed (owner, 2026-12-12: "all of them are amazing only focusing
// on the largest one"): a stadium video board, the wire list, the front page, and the players in the story (only when
// the story names players the feed has sprites for). One screen per refresh, every 15 minutes; the tap opens the
// article. Headlines are never cut: the type shrinks until the whole headline fits its plate.
const NEWS_URL = ESPN + 'news?limit=25';
// ESPN's NFL team ids -> nflverse abbreviations (a category naming any other team, a college, is not an NFL club)
const ESPN_TEAM = { 1: 'ATL', 2: 'BUF', 3: 'CHI', 4: 'CIN', 5: 'CLE', 6: 'DAL', 7: 'DEN', 8: 'DET', 9: 'GB', 10: 'TEN', 11: 'IND', 12: 'KC', 13: 'LV',
  14: 'LAR', 15: 'MIA', 16: 'MIN', 17: 'NE', 18: 'NO', 19: 'NYG', 20: 'NYJ', 21: 'PHI', 22: 'ARI', 23: 'PIT', 24: 'LAC', 25: 'SF', 26: 'SEA', 27: 'TB',
  28: 'WAS', 29: 'CAR', 30: 'JAX', 33: 'BAL', 34: 'HOU' };
// Character widths (em) of the fonts the news draws with, measured from the fonts themselves, for word wrapping
const CW_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz .,;:\'"!?-$%&()/—–’';
const CW = Object.fromEntries(Object.entries({
  cond: '55,55,55,55,55,55,55,55,55,55,59,57,52,61,46,45,60,63,32,48,62,46,80,63,63,56,64,58,49,46,60,60,84,59,53,49,48,55,36,55,49,33,55,56,30,30,54,30,83,57,52,55,56,38,43,34,57,51,75,51,51,43,20,29,29,31,31,25,42,34,45,25,55,76,65,29,29,31,45,35,24',
  demi: '50,50,50,50,50,50,50,50,50,50,51,52,50,57,44,42,55,59,26,42,53,39,75,59,59,50,60,51,45,38,57,51,77,50,46,43,44,50,35,50,45,27,49,50,25,25,45,25,76,51,47,50,50,31,37,28,51,43,64,42,43,37,20,25,25,28,28,23,37,31,40,24,50,67,57,27,27,26,46,36,21',
  serif: '70,49,63,62,65,60,65,55,68,65,76,76,72,83,72,67,81,91,45,60,82,69,102,84,82,70,82,80,65,68,83,76,113,81,73,69,60,65,53,66,57,39,58,68,35,35,63,34,102,69,64,66,65,52,51,40,68,57,86,59,56,53,25,33,33,37,37,27,51,38,55,38,64,88,80,45,45,47,93,70,27',
}).map(([k, v]) => { const w = v.split(',').map(Number); return [k, Object.fromEntries([...CW_CHARS].map((c, i) => [c, w[i] / 100]))]; }));
const NF = { cond: (s) => dispI(s), demi: (s) => new Font('AvenirNextCondensed-DemiBold', s), serif: (s) => new Font('Georgia-Bold', s) };
const textW = (s, size, kind) => [...String(s)].reduce((n, c) => n + (CW[kind][c] != null ? CW[kind][c] : kind === 'serif' ? 0.8 : 0.6), 0) * size * 1.05;
function wrapLines(s, size, kind, maxW) {
  const words = String(s).split(/\s+/).filter(Boolean), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (!cur || textW(t, size, kind) <= maxW) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}
// The largest size (down to 6 pt) at which the whole text fits w x h in at most maxLines lines: never cut
function fitBlock(s, kind, w, h, maxSize, maxLines = 9, lh = 1.08) {
  for (let z = maxSize; z >= 6; z -= 0.5) {
    const ls = wrapLines(s, z, kind, w);
    if (ls.length <= maxLines && ls.length * z * lh <= h && ls.every((l) => textW(l, z, kind) <= w)) return { size: z, lines: ls, h: ls.length * z * lh };
  }
  const z = 6, ls = wrapLines(s, z, kind, w);
  return { size: z, lines: ls, h: ls.length * z * lh };
}
function drawBlock(dc, b, kind, x, y, w, hex, lh = 1.08, align = 'left') {
  b.lines.forEach((l, i) => T(dc, l, x, y + i * b.size * lh, w, b.size, { font: NF[kind](b.size), color: new Color(hex), align, h: Math.ceil(b.size * 1.3) }));
}
const ageText = (iso) => {
  const m = Math.max(0, Math.round((NOWMS - Date.parse(iso)) / MIN));
  return m < 60 ? `${m}M` : m < 1440 ? `${Math.floor(m / 60)}H` : `${Math.floor(m / 1440)}D`;
};
// The feed in order: breaking (HeadlineNews) newest first, then the stories, newest first; no headline, no item
function newsItems(feed) {
  const items = arr((feed || {}).articles).filter((a) => a && a.headline && (a.type === 'HeadlineNews' || a.type === 'Story')).map((a) => {
    const cats = arr(a.categories);
    const teams = [...new Set(cats.filter((c) => c.type === 'team').map((c) => ESPN_TEAM[c.teamId || (c.team || {}).id]).filter(Boolean))];
    return { breaking: a.type === 'HeadlineNews', headline: String(a.headline).trim(), desc: String(a.description || '').trim(), published: a.published || a.lastModified,
      img: ((arr(a.images)[0]) || {}).url || null, url: ((a.links || {}).web || {}).href || SITE, teams, athletes: cats.filter((c) => c.type === 'athlete').map((c) => String(c.athleteId || (c.athlete || {}).id)) };
  });
  const t = (x) => Date.parse(x.published) || 0;
  return items.filter((x) => x.breaking).sort((a, b) => t(b) - t(a)).concat(items.filter((x) => !x.breaking).sort((a, b) => t(b) - t(a)));
}
// A photo through ESPN's resizer when it is ESPN's (smaller to fetch and to hold in memory)
function newsPhoto(url) {
  if (!url) return Promise.resolve(null);
  const m = /^https:\/\/a\.espncdn\.com(\/photo\/.+?\.(?:jpg|jpeg|png))/i.exec(url);
  const src = m ? `https://a.espncdn.com/combiner/i?img=${m[1]}&w=640&h=360` : url;
  return getImage(src, 'news-' + url.replace(/^.*\//, ''), 3 * 864e5);
}
// Cover-fit a photo into a box (clipped), with the video board's scanlines when asked
function photoBox(dc, img, x, y, w, h, scan) {
  const b = newCtx(w, h);
  R(b, 0, 0, w, h, new Color('#05070d'));
  if (img && img.size) {
    const s = Math.max(w / img.size.width, h / img.size.height);
    b.drawImageInRect(img, new Rect((w - img.size.width * s) / 2, (h - img.size.height * s) / 2, img.size.width * s, img.size.height * s));
  }
  if (scan) for (let yy = 2; yy < h; yy += 3) R(b, 0, yy, w, 1, rgba('#000000', 0.2));
  dc.drawImageInRect(b.getImage(), new Rect(x, y, w, h));
  MARK('photo', x, y, w, h);
}
// The video board: a dark bezel with a gold ring, the photo, the LED strip (its own text surface)
function videoBoard(dc, img, x, y, w, h, strip) {
  fillRounded(dc, x - 2, y - 2, w + 4, h + 4 + 4, 8, rgba('#000000', 0.5));
  fillRounded(dc, x - 2, y - 2, w + 4, h + 4, 8, new Color(RX.gold));
  fillRounded(dc, x, y, w, h, 6, new Color('#232a44'));
  fillRounded(dc, x + 3, y + 3, w - 6, h - 6, 4, new Color('#05070d'));
  const sh = strip ? 18 : 0;
  photoBox(dc, img, x + 5, y + 5, w - 10, h - 10 - (strip ? sh + 2 : 0), true);
  if (strip) {
    const sy = y + h - 5 - sh;
    R(dc, x + 5, sy, w - 10, sh, new Color(RX.board));
    MARK('surface', x + 5, sy, w - 10, sh, 'cell');
    R(dc, snap3(x + 13), snap3(sy + sh / 2 - 2), 4, 4, new Color('#ff4b4b'));
    ptext(dc, strip[0], x + 22, sy + sh / 2, P1, RX.led, { mid: true, maxW: w - 90 });
    ptext(dc, strip[1], x + w - 13, sy + sh / 2, P1, RX.led, { mid: true, align: 'right' });
  }
}
const accentOf = (a) => { const p = primary(a), s = secondary(a); const c = lumOf(s) > lumOf(p) ? s : p; return lumOf(c) < 0.1 ? '#ffffff' : c; };
const firstTeam = (it) => it.teams[0] || null;
async function newsAssets(data, stands, abbrs, keys, wantPhotos) {
  const A = await rotAssets(data, { abbrs: abbrs.filter(Boolean), stands: [stands], keys, kinds: ['fig', 'left'] });
  A.photos = await Promise.all(wantPhotos.map((it) => (it ? newsPhoto(it.img) : null)));
  return A;
}
const newsLogo = (dc, A, abbr, x, y, s) => { const img = abbr ? A.logos[abbr] : A.shield; if (img) dc.drawImageInRect(img, new Rect(x, y, s, s)); };

// 1 Breaking: the video board
async function newsJumbo(data, items) {
  const sz = widgetSize('large');
  const it = items.find((x) => x.img), nx = items.find((x) => x !== it);
  const team = firstTeam(it) || data.club.abbr;
  const A = await newsAssets(data, team, [team, nx && firstTeam(nx)], [], [it]);
  const kind = it.breaking ? 'BREAKING' : 'TOP STORY';
  const { dc, W, H, head } = rotStart(sz, A, kind, `${ageText(it.published)} AGO`, { color: '#ffffff', rule: '#ffffff', stops: [[0, '#a3131f'], [1, '#3a0b14']], dot: true, logos: [firstTeam(it) ? A.logos[team] : null] });
  rBand(dc, A.standsOf[team], HB, 33, W); rBand(dc, A.crowdOf[team], HB + 33, 26, W);
  const top = HB + 59;
  rFill(dc, top, H - top, W);
  fillVertical(dc, 0, top, W, 150, '#141a33', RX.fill, 30);
  const nh = nx ? 46 : 0, hh = 76;
  const bh = H - 10 - nh - (nx ? 6 : 0) - hh - 8 - (top + 8);
  videoBoard(dc, A.photos[0], 22, top + 8, W - 44, bh, [`ESPN · ${kind}`, `${ageText(it.published)} AGO`]);
  const hy = top + 8 + bh + 8;
  rPlate(dc, 10, hy, W - 20, hh);
  const b = fitBlock(it.headline.toUpperCase(), 'cond', W - 20 - 28, hh - 16, 22, 3, 1.05);
  drawBlock(dc, b, 'cond', 24, hy + (hh - b.h) / 2 - 1, W - 48, '#ffffff', 1.05);
  if (nx) {
    const ny = hy + hh + 6;
    rPlate(dc, 10, ny, W - 20, nh);
    const kw = ptext(dc, 'NEXT', 22, ny + nh / 2, P1, RX.gold, { mid: true }).w;
    newsLogo(dc, A, firstTeam(nx), 22 + kw + 9, ny + nh / 2 - 11, 22);
    const tx = 22 + kw + 9 + 22 + 9, tw = W - 10 - 12 - tx;
    const nb = fitBlock(nx.headline, 'cond', tw, nh - 10, 14, 2);
    drawBlock(dc, nb, 'cond', tx, ny + (nh - nb.h) / 2 - 1, tw, '#ffffff');
  }
  head();
  return rotEnd(dc, sz, it.url);
}

// 2 The wire: the top item with its photo, four rows
async function newsWire(data, items) {
  const sz = widgetSize('large');
  const lead = items.find((x) => x.img);
  const top = items.filter((x) => x !== lead).find((x) => x.img) || lead;
  const rows = items.filter((x) => x !== top && x !== lead).slice(0, 4);
  const st = firstTeam(top) || data.club.abbr;
  const A = await newsAssets(data, st, [firstTeam(top), ...rows.map(firstTeam)], [], [top]);
  const today = items.filter((x) => x.breaking && dayNum(new Date(Date.parse(x.published))) === TODAY).length;
  const { dc, W, H, head } = rotStart(sz, A, 'NFL WIRE', today ? `${today} BREAKING TODAY` : 'ESPN');
  rBand(dc, A.standsOf[st], HB, 24, W);
  const y0 = HB + 24;
  rFill(dc, y0, H - y0, W);
  const ty = y0 + 6, th = 94;
  videoBoard(dc, A.photos[0], 12, ty + 2, 146, th - 4, null);
  const px = 166, pw = W - 10 - px;
  rPlate(dc, px, ty, pw, th);
  ptext(dc, `${top.breaking ? 'BREAKING' : 'STORY'} · ${ageText(top.published)} AGO`, px + 12, ty + 12, P1, '#ff8a8a', { maxW: pw - 24 });
  const tb = fitBlock(top.headline, 'cond', pw - 22, th - 30, 15, 4);
  drawBlock(dc, tb, 'cond', px + 11, ty + 24, pw - 22, '#ffffff');
  const ry0 = ty + th + 6, gap = 6, rh = Math.floor((H - 10 - ry0 - gap * (rows.length - 1)) / Math.max(1, rows.length));
  rows.forEach((n, i) => {
    const y = ry0 + i * (rh + gap);
    rPlate(dc, 10, y, W - 20, rh);
    const bg = n.breaking ? RX.out : '#2a3666';
    fillRounded(dc, 22, y + rh / 2 - 12, 24, 24, 4, new Color(bg));
    MARK('surface', 22, y + rh / 2 - 12, 24, 24, 'chip');
    ptext(dc, n.breaking ? '!' : '≡', 34, y + rh / 2, P43, '#ffffff', { align: 'center', mid: true });
    const age = ageText(n.published);
    newsLogo(dc, A, firstTeam(n), W - 22 - 18, y + rh / 2 - 14, 18);
    ptext(dc, age, W - 22, y + rh / 2 + 10, P1, RX.led, { align: 'right', mid: true });
    const tx = 55, tw = W - 22 - 28 - tx;
    const b = fitBlock(n.headline, 'cond', tw, rh - 10, 15, 2);
    drawBlock(dc, b, 'cond', tx, y + (rh - b.h) / 2 - 1, tw, '#ffffff');
  });
  head();
  return rotEnd(dc, sz, top.url);
}

// 3 The front page
async function newsPaper(data, items) {
  const sz = widgetSize('large');
  const lead = items.find((x) => x.img) || items[0];
  const rest = items.filter((x) => x !== lead);
  const [c1, c2, also] = rest;
  const st = firstTeam(lead) || data.club.abbr;
  const A = await newsAssets(data, st, [firstTeam(lead)], [], [lead]);
  const date = dateText(NOW.toISOString());
  const { dc, W, H, head } = rotStart(sz, A, 'FRONT PAGE', date);
  rBand(dc, A.standsOf[st], HB, 22, W);
  const px = 8, py = HB + 22, pw = W - 16, ph = H - 8 - py;
  rFill(dc, py, H - py, W);
  rPlate(dc, px, py, pw, ph, { bg: RX.cream, edge: false, tag: 'paper' });
  const ink = '#1a1424', x0 = px + 12, iw = pw - 24;
  let y = py + 8;
  // masthead
  const mw = textW('NFL WIRE', 26, 'serif') + 8;
  const mx = px + (pw - (28 + 8 + mw)) / 2;
  if (A.shield) dc.drawImageInRect(A.shield, new Rect(mx, y, 28, 28));
  T(dc, 'NFL WIRE', mx + 36, y + 1, mw, 26, { font: NF.serif(26), color: new Color(primary(data.club.abbr)) });
  y += 34;
  R(dc, x0, y, iw, 1, new Color(ink)); R(dc, x0, y + 3, iw, 1, new Color(ink));
  y += 9;
  ptext(dc, `WEEK ${data.week} EDITION`, x0, y + 4, P1, '#3a2f4a', { mid: true });
  ptext(dc, `${date} ${NOW.getFullYear()}`, px + pw / 2, y + 4, P1, '#3a2f4a', { mid: true, align: 'center' });
  ptext(dc, 'ESPN', x0 + iw, y + 4, P1, '#3a2f4a', { mid: true, align: 'right' });
  y += 12;
  R(dc, x0, y, iw, 1, new Color(ink));
  y += 7;
  // the lead
  const phW = Math.round(iw * 0.44), phH = 96;
  R(dc, x0, y, phW, phH, new Color(ink));
  photoBox(dc, A.photos[0], x0 + 2, y + 2, phW - 4, phH - 4, false);
  R(dc, x0 + 2, y + 2, phW - 4, phH - 4, rgba('#f3ead2', 0.12));
  const lx = x0 + phW + 10, lw = iw - phW - 10;
  const alsoH = also ? 36 : 0;
  const colsH = c1 ? 64 : 0;
  const leadH = Math.max(phH, ph - (y - py) - 8 - colsH - alsoH - 6);
  const hb = fitBlock(lead.headline, 'serif', lw, Math.min(leadH * 0.55, 70), 15, 4, 1.1);
  drawBlock(dc, hb, 'serif', lx, y - 2, lw, ink, 1.1);
  if (lead.desc) {
    const db = fitBlock(lead.desc, 'demi', lw, leadH - hb.h - 6, 11, 8, 1.18);
    drawBlock(dc, db, 'demi', lx, y + hb.h + 2, lw, '#4a3f58', 1.18);
  }
  y += leadH + 6;
  if (c1) {
    R(dc, x0, y, iw, 1, new Color(ink));
    const cw = (iw - 25) / 2;
    [c1, c2].filter(Boolean).forEach((c, i) => {
      const cx = x0 + i * (cw + 25);
      if (i) R(dc, cx - 13, y + 8, 1, colsH - 14, rgba(ink, 0.35));
      const cb = fitBlock(c.headline, 'serif', cw, colsH - 26, 12.5, 3, 1.1);
      drawBlock(dc, cb, 'serif', cx, y + 6, cw, ink, 1.1);
      const where = firstTeam(c) ? teamName(firstTeam(c)) : 'NFL';
      ptext(dc, `${ageText(c.published)} AGO · ${where}`, cx, y + 6 + cb.h + 4, P1, '#4a3f58', { maxW: cw });
    });
    y += colsH;
  }
  if (also) {
    const ay = py + ph - 8 - alsoH + 4;
    R(dc, x0, ay - 4, iw, 1, new Color(ink)); R(dc, x0, ay - 1, iw, 1, new Color(ink));
    const kw = ptext(dc, 'ALSO', x0, ay + 9, P1, '#a3131f', { mid: true }).w;
    const ag = `${ageText(also.published)} AGO`, agw = pixW(ag) * P1;
    ptext(dc, ag, x0 + iw, ay + 9, P1, '#3a2f4a', { mid: true, align: 'right' });
    const tw = iw - kw - agw - 20;
    const ab = fitBlock(also.headline, 'serif', tw, alsoH - 6, 12.5, 2, 1.08);
    drawBlock(dc, ab, 'serif', x0 + kw + 10, ay + 2 + (alsoH - 8 - ab.h) / 2 - 3, tw, ink, 1.08);
  }
  head();
  return rotEnd(dc, sz, lead.url);
}

// 4 The players in the story (only when it names players the feed has sprites for)
function storyPlayers(data, items) {
  const espnMap = byEspnId(data);
  const lead = items.find((x) => x.img);
  const pick = (pool) => {
    for (const it of pool) {
      const pl = it.athletes.map((id) => espnMap[id]).filter((p) => p && p.sprites && p.sprites.fig);
      if (pl.length) return { it, pl: pl.slice(0, 2) };
    }
    return null;
  };
  const few = items.filter((x) => x !== lead && x.athletes.length > 0 && x.athletes.length <= 3);
  return pick(few) || pick(items.filter((x) => x.athletes.length <= 3));
}
async function newsPlayer(data, items) {
  const sz = widgetSize('large');
  const { it, pl } = storyPlayers(data, items);
  const team = firstTeam(it) || pl[0].team;
  const A = await newsAssets(data, team, [team, ...pl.map((p) => p.team)], pl.map((p) => p.key), []);
  const acc = accentOf(team);
  const { dc, W, H, head } = rotStart(sz, A, 'IN THE NEWS', `${ageText(it.published)} AGO`, { color: acc, stops: [[0, primary(team)], [1, mixHex(primary(team), '#ffffff', 0.12)]], logos: [A.logos[team]] });
  rBand(dc, A.standsOf[team], HB, 33, W); rBand(dc, A.crowdOf[team], HB + 33, 26, W);
  const top = HB + 59;
  rFill(dc, top, H - top, W);
  const descH = it.desc ? 70 : 0, rowH = 44;
  const boxY = top + 8, boxH = H - 10 - descH - (it.desc ? 8 : 0) - rowH - 8 - boxY;
  const bw = Math.round(W * 0.45);
  const t = newCtx(bw, boxH);
  rTurf(t, A, 0, 0, bw, boxH);
  drawRounded(dc, t.getImage(), 10, boxY, bw, boxH, 6);
  pl.forEach((p, i) => rSprite(dc, sprOf(A, p.key, i === 1 ? 'left' : 'fig'), 10 + bw * (pl.length === 1 ? 0.5 : 0.3 + 0.4 * i), boxY + boxH - 8, boxH >= 112 ? 6 : 3));
  const sx = 10 + bw + 8, sw = W - 10 - sx;
  rPlate(dc, sx, boxY, sw, boxH, { edge: acc });
  ptext(dc, `${it.breaking ? 'BREAKING' : 'STORY'} · ESPN`, sx + 12, boxY + 14, P1, acc, { maxW: sw - 24 });
  const hb = fitBlock(it.headline, 'cond', sw - 24, boxH - 36, 18, 6);
  drawBlock(dc, hb, 'cond', sx + 12, boxY + 28, sw - 24, '#ffffff');
  const ry = boxY + boxH + 8;
  const nw = (bw - 8) / 2;
  pl.forEach((p, i) => {
    const x = 10 + i * (nw + 8), w = pl.length === 1 ? bw : nw;
    rPlate(dc, x, ry, w, rowH, { edge: acc });
    ptext(dc, p.last, x + w / 2, ry + 15, P1, RX.mut, { align: 'center', mid: true, maxW: w - 14 });
    ptext(dc, p.pos, x + w / 2, ry + 30, P43, RX.led, { align: 'center', mid: true });
  });
  rPlate(dc, sx, ry, sw, rowH, { edge: acc });
  rLogo(dc, A, team, sx + 12, ry + 9, 26);
  const rec = recOf(data, team), rw = rec ? pixW(rec) * P43 : 0;
  if (rec) ptext(dc, rec, sx + sw - 12, ry + rowH / 2, P43, RX.mut, { align: 'right', mid: true });
  const nm = teamName(team).toUpperCase(), nmax = sw - 12 - 26 - 8 - rw - 22;
  rBig(dc, nm, sx + 46, ry + rowH / 2 - fitSize(nm, nmax, 20, 'cond', 11) * 0.62, fitSize(nm, nmax, 20, 'cond', 11), '#ffffff', 'left', nmax);
  if (it.desc) {
    const dy = ry + rowH + 8;
    rPlate(dc, 10, dy, W - 20, descH, { edge: acc });
    const db = fitBlock(it.desc, 'demi', W - 20 - 28, descH - 14, 13, 3, 1.2);
    drawBlock(dc, db, 'demi', 24, dy + (descH - db.h) / 2 - 1, W - 48, '#dfe3f2', 1.2);
  }
  head();
  return rotEnd(dc, sz, it.url);
}
const NEWS_FN = { jumbo: newsJumbo, wire: newsWire, paper: newsPaper, player: newsPlayer };
const wantsNews = () => FAMILY === 'large' && (FORCE.news || /\bnews\b/i.test(PARAM));
async function newsLarge(data, ctx) {
  const feed = FORCE.newsFeed || (await getJson(NEWS_URL, 'espn-news', 10 * MIN));
  const items = newsItems(feed);
  if (!items.length) return null;
  const has = { jumbo: items.some((x) => x.img), wire: items.length >= 3 && items.some((x) => x.img), paper: items.length >= 3, player: !!storyPlayers(data, items) };
  const list = ['jumbo', 'wire', 'paper', 'player'].filter((k) => has[k]);
  if (!list.length) return null;
  const m = /\bscreen:([a-z]+)/i.exec(PARAM);
  const pin = FORCE.newsScreen || (m && m[1].toLowerCase());
  const name = pin && list.includes(pin) ? pin : list[mod(Math.floor(NOWMS / ROT_STEP), list.length)];
  ctx.screen = 'news-' + name; ctx.rotAnchor = 0;
  return NEWS_FN[name](data, items);
}

// ---------- Vault: the scoreboard (NFL + NBA), the default look ----------
// Favourites first (the Vikings, the Timberwolves), then the rest by closest pre-game odds. The hero band is the first
// favourite's game today (else the soonest next one); rows below stretch to fill the widget. Scores are read live from ESPN
// at every run; pre-game odds are fetched once per game per day. All times Pacific.
GLYPHS['★'] = ['..#..', '#####', '.###.', '##.##', '#...#'];
const V_LINE = '#1a2238', V_DIM = '#8d93a8', V_FOOT = '#6f7795', V_RED = '#ff8080';
const ptFmt = (ms, o) => new Intl.DateTimeFormat('en-US', Object.assign({ timeZone: PT }, o)).format(new Date(ms)).replace(/ /g, ' ');
const ptClock = (ms) => ptFmt(ms, { hour: 'numeric', minute: '2-digit', hour12: true });
const ptHour = (ms) => parseInt(ptFmt(ms, { hour: 'numeric', hour12: false }), 10) % 24;
const ptWeekday = (ms) => ptFmt(ms, { weekday: 'short' }).toUpperCase();
const ptShort = (ms) => { const t = ptClock(ms); return t.replace(':00 ', ' '); };
const vLift = (c) => (lumOf(c) < 0.015 ? mixHex(c, '#ffffff', 0.22) : c);
const vDark = (c) => mixHex(vLift(c), '#05070f', 0.3);

function vgSide(s, lg) {
  if (lg === 'nfl') return { abbr: s.abbr, name: tm(s.abbr)[0], color: stripColor(s.abbr), rec: s.rec || '', score: s.score, logoUrl: '', logo: null };
  return { abbr: s.abbr, name: s.name, color: s.color, rec: s.record || '', score: s.score, logoUrl: s.logoUrl || '', logo: null };
}
function vgFromNfl(g) {
  return { lg: 'nfl', id: g.id, state: g.state, kick: g.kick, period: g.period, clock: g.clock, detail: g.detail, ot: g.period > 4, tv: g.tv || '',
    rawOdds: g.rawOdds, away: vgSide(g.away, 'nfl'), home: vgSide(g.home, 'nfl'), hp: null };
}
function vgFromNba(g) {
  return { lg: 'nba', id: g.id, state: g.state, kick: +g.kickoff, period: g.period, clock: g.clock, detail: g.detail, ot: g.ot, tv: g.tv || '',
    rawOdds: g.rawOdds, away: vgSide(g.away, 'nba'), home: vgSide(g.home, 'nba'), hp: null };
}
function vgFromSched(e, lg, top) {
  const c = ((e && e.competitions) || [])[0];
  if (!c) return null;
  const side = (ha) => {
    const x = arr(c.competitors).find((k) => k.homeAway === ha);
    if (!x || !x.team) return null;
    const t = x.team, abbr = lg === 'nfl' ? abbrOf(t.abbreviation) : t.abbreviation;
    // the schedule response carries colour and record only for the requested team (its top-level `team`); the rest is filled in by vFillTeams
    const mine = top && top.abbreviation === t.abbreviation;
    const col = lg === 'nfl' ? stripColor(abbr) : mine && top.color ? '#' + top.color : t.color ? '#' + t.color : '';
    const logo = arr(t.logos)[0];
    return { abbr, name: lg === 'nfl' ? tm(abbr)[0] : t.shortDisplayName || t.displayName || abbr, color: col, rec: mine ? top.recordSummary || '' : '',
      score: null, logoUrl: logo ? logo.href : lg === 'nba' ? `https://a.espncdn.com/i/teamlogos/nba/500/${abbr.toLowerCase()}.png` : '', logo: null };
  };
  const away = side('away'), home = side('home');
  if (!away || !home) return null;
  const st = (c.status || e.status || {}).type || {};
  return { lg, id: e.id, state: st.state || 'pre', kick: Date.parse(e.date), period: 0, clock: '', detail: '', ot: false, tv: '', rawOdds: null, away, home, hp: null };
}

// NBA club colours (ESPN's own), the last resort for a team no loaded scoreboard has
const NBA_COL = Object.fromEntries('ATL c8102e,BKN 000000,BOS 008348,CHA 1d1160,CHI ce1141,CLE 860038,DAL 0064b1,DEN 0e2240,DET 1d428a,GS fdb927,HOU ce0e2d,IND 0c2340,LAC 12173f,LAL 552583,MEM 5d76a9,MIA 98002e,MIL 00471b,MIN 266092,NO 0a2240,NY 006bb6,OKC 007ac1,ORL 0077c0,PHI 006bb6,PHX 29127a,POR e03a3e,SA c4ced4,SAC 5a2d81,TOR d91244,UTAH 4e008e,WSH e31837'.split(',').map((x) => x.split(' ')));
// Schedule games lack the opponent's colour and record: take them from any loaded scoreboard row with that team, else the colour map
function vFillTeams(sched, boards) {
  const seen = {};
  boards.forEach((g) => [g.away, g.home].forEach((s) => { const k = g.lg + s.abbr; if (!seen[k]) seen[k] = s; }));
  sched.forEach((g) => [g.away, g.home].forEach((s) => {
    const b = seen[g.lg + s.abbr];
    if (b) { if (!s.color) s.color = b.color; if (!s.rec) s.rec = b.rec; }
    if (!s.color) s.color = '#' + (NBA_COL[s.abbr] || '333333');
  }));
}
// ESPN's team schedule is huge (logos), so only the next few games are kept, for 6 hours
// The NBA side uses the team page instead (~21 KB, its nextEvent): the 1 MB NBA schedule could not even be downloaded
// inside a Home Screen widget without iOS killing it, and only the next game is used (favGame).
// The club's coming games straight from widget.json's `schedule` (already loaded): no request. Fetching ESPN's ~340 KB team
// schedule here is what the Home Screen widget died on every run once its 6-hour cache ran out (Dec 21: stuck at 6:35 PM).
function schedFromFeed(data) {
  const club = data && data.club;
  if (!club || !arr(data.schedule).length) return null;
  const rec = `${club.w}-${club.l}${club.t ? '-' + club.t : ''}`;
  const side = (abbr) => ({ abbr, name: tm(abbr)[0], color: stripColor(abbr), rec: abbr === club.abbr ? rec : '', score: null,
    logoUrl: `https://a.espncdn.com/i/teamlogos/nfl/500/${tm(abbr)[3]}.png`, logo: null });
  return arr(data.schedule).filter((s) => !s.played && s.kickoff && s.opp).slice(0, 6).map((s) => {
    const me = side(club.abbr), opp = side(s.opp);
    return { lg: 'nfl', id: String(s.espn || s.week), state: 'pre', kick: Date.parse(s.kickoff), period: 0, clock: '', detail: '', ot: false, tv: '',
      rawOdds: null, away: s.home ? opp : me, home: s.home ? me : opp, hp: null };
  });
}
async function favSchedule(lg, slug) {
  const p = cachePath((lg === 'nba' ? 'vault-next-' : 'vault-sched-') + lg + '-' + slug);
  if (fm.fileExists(p) && ageOf(p) < 6 * HOUR) { try { return JSON.parse(fm.readString(p)); } catch (e) { /* refetch */ } }
  // Crash breaker: a marker is written before the fetch and removed after. If one is still there, the last attempt was
  // killed by iOS (memory) mid-fetch, so use the old copy for an hour instead of dying on the same fetch every run.
  const mark = p + '.try';
  const stale = () => { if (fm.fileExists(p)) { try { return JSON.parse(fm.readString(p)); } catch (e) { /* none */ } } return []; };
  if (fm.fileExists(mark) && ageOf(mark) < HOUR) { rvlog('sched ' + lg + ': skipped (last fetch died)'); return stale(); }
  try { fm.writeString(mark, '1'); } catch (e) { /* best effort */ }
  const done = () => { try { if (fm.fileExists(mark)) fm.remove(mark); } catch (e) { /* best effort */ } };
  try {
    const r = new Request((lg === 'nfl' ? ESPN : ESPN_NBA) + 'teams/' + slug + (lg === 'nba' ? '' : '/schedule'));
    r.timeoutInterval = 8;
    let text = await r.loadString();
    const team = jsonSlice(text, 'team') || {}, list = [];
    if (lg === 'nba') {
      const top = Object.assign({}, team, { recordSummary: ((arr((team.record || {}).items)[0]) || {}).summary || '' });
      arr(team.nextEvent).forEach((e) => { const g = vgFromSched(e, lg, top); if (g && g.state !== 'post') list.push(g); });
    } else jsonEach(text, 'events', (e) => { const g = vgFromSched(e, lg, team); if (g && g.state !== 'post') list.push(g); return list.length < 6; });
    text = null;
    try { fm.writeString(p, JSON.stringify(list)); } catch (e) { /* best effort */ }
    done();
    return list;
  } catch (e) {
    done();
    return stale();
  }
}

// The JSON value after `"key":` (an object or array) cut out of a big text and parsed alone: ESPN's summary is ~420 KB and
// parsing all of it for one small block is what exhausted the widget's ~30 MB memory limit on busy days.
function jsonSlice(text, key) {
  const at = text.indexOf('"' + key + '"');
  if (at < 0) return null;
  let i = text.indexOf(':', at + key.length + 2) + 1;
  while (text[i] === ' ') i++;
  const open = text[i], close = open === '[' ? ']' : open === '{' ? '}' : null;
  if (!close) return null;
  let depth = 0, inStr = false;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (inStr) { if (ch === '\\') j++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) { try { return JSON.parse(text.slice(i, j + 1)); } catch (e) { return null; } }
  }
  return null;
}
// Each element of the array after `"key":`, parsed one at a time and handed to fn; stops when fn returns false. A 1 MB
// schedule then never exists as one parsed tree (the widget's ~30 MB limit killed runs there on the phone).
function jsonEach(text, key, fn) {
  const at = text.indexOf('"' + key + '"');
  if (at < 0) return;
  let i = text.indexOf('[', at + key.length + 2);
  if (i < 0) return;
  let depth = 0, inStr = false, start = -1;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (inStr) { if (ch === '\\') j++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') { inStr = true; if (depth === 1 && start < 0) start = j; continue; }
    if (ch === '[' || ch === '{') { if (depth === 1 && start < 0) start = j; depth++; continue; }
    if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 1 && start >= 0) { let v; try { v = JSON.parse(text.slice(start, j + 1)); } catch (e) { v = undefined; } start = -1; if (v !== undefined && fn(v) === false) return; }
      if (depth === 0) return;
    }
  }
}
// Pre-game home win probability, once per game per Pacific day. At most SUMMARY_CAP summaries are fetched per run, one at a
// time (the rest use the scoreboard's own line this run and are fetched on a later one), so a first run on a 20-game day
// never holds twenty big responses at once.
const SUMMARY_CAP = 5;
let SUMMARIES = 0;
async function gameOdds(g) {
  const p = cachePath(`vault-odds-${g.lg}-${g.id}-${ptYmd(NOWMS)}`);
  if (fm.fileExists(p)) { try { return JSON.parse(fm.readString(p)).p; } catch (e) { /* refetch */ } }
  let hp = null, ok = false;
  if (SUMMARIES < SUMMARY_CAP) {
    SUMMARIES++;
    try {
      const r = new Request((g.lg === 'nfl' ? ESPN : ESPN_NBA) + 'summary?event=' + g.id);
      r.timeoutInterval = 5;
      let text = await r.loadString();
      ok = true;
      hp = oddsFromSummary({ pickcenter: jsonSlice(text, 'pickcenter'), predictor: jsonSlice(text, 'predictor') });
      text = null;
    } catch (e) { /* the scoreboard's own line */ }
  }
  if (hp == null) hp = oddsFromBoard(g.rawOdds);
  if (ok || hp != null) { try { fm.writeString(p, JSON.stringify({ p: hp })); } catch (e) { /* best effort */ } }
  return hp;
}

const vCloseness = (g) => (g.hp == null ? 1 : Math.abs(g.hp - 0.5));
const vByOdds = (list) => list.slice().sort((a, b) => vCloseness(a) - vCloseness(b) || a.kick - b.kick);
const vOddsText = (g) => (g.hp == null ? '—' : `${g.hp >= 0.5 ? g.home.abbr : g.away.abbr} ${Math.round(Math.max(g.hp, 1 - g.hp) * 100)}%`);
const vToday = (g) => ptDay(g.kick) === ptDay(NOWMS);
function vStatus(g) {
  if (g.state === 'in') {
    if (/half/i.test(g.detail)) return 'HALF';
    return `${g.period > 4 && g.lg === 'nfl' ? 'OT' : g.period > 4 && g.lg === 'nba' ? 'OT' : 'Q' + g.period} ${g.clock}`.toUpperCase();
  }
  if (g.state === 'post') return g.ot ? 'FINAL/OT' : 'FINAL';
  return vToday(g) ? ptClock(g.kick) : `${ptWeekday(g.kick)} ${ptShort(g.kick)}`;
}

// The fav's game today (live or later today), else its next game
function favGame(all, sched, abbr) {
  const mine = all.filter((g) => slInvolves(g, abbr));
  const now = mine.find((g) => g.state === 'in' || vToday(g));
  if (now) return { g: now, today: true };
  const byId = new Map(mine.map((g) => [g.id, g]));
  const cands = mine.filter((g) => g.state === 'pre' && g.kick > NOWMS).concat(sched.filter((g) => slInvolves(g, abbr) && g.kick > NOWMS && !byId.has(g.id)));
  cands.sort((a, b) => a.kick - b.kick);
  return cands[0] ? { g: cands[0], today: false } : null;
}
const vHeroLabel = (f, g) => {
  const name = (f.abbr ? (g.home.abbr === f.abbr ? g.home : g.away).name : '').toUpperCase();
  if (g.state === 'in') return name;
  if (!vToday(g)) return `${name} · NEXT`;
  return `${name} · ${ptHour(g.kick) >= 17 ? 'TONIGHT' : 'TODAY'}`;
};
const vCounts = (rows) => {
  const l = rows.filter((g) => g.state === 'in').length, f = rows.filter((g) => g.state === 'post').length;
  return l || f ? [l ? l + ' LIVE' : '', f ? f + ' FINAL' : ''].filter(Boolean).join(' · ') : rows.length + (rows.length === 1 ? ' GAME' : ' GAMES');
};

async function vaultPlan(data) {
  const club = data ? data.club.abbr : 'MIN';
  const nflB = await loadBoard(15e3); rvlog('plan: nfl board ' + arr(nflB).length);
  const nbaB = await loadNbaBoard(15e3, NOWMS); rvlog('plan: nba board ' + arr(nbaB).length); // one at a time, like the schedules
  const nflSched = schedFromFeed(data) || (await favSchedule('nfl', tm(club)[3])); rvlog('plan: nfl sched ' + nflSched.length);
  const nbaSched = await favSchedule('nba', 'min'); rvlog('plan: nba sched ' + nbaSched.length); // one at a time: the NBA schedule alone is ~1 MB of JSON
  const nflAll = arr(nflB).map(vgFromNfl), nbaAll = arr(nbaB).map(vgFromNba);
  vFillTeams(nflSched, nflAll); vFillTeams(nbaSched, nbaAll);
  const slate = pickSlate(nflAll, nbaAll, NOWMS, club);
  const nbaToday = nbaAll.filter((g) => g.state === 'in' || vToday(g));
  const favN = favGame(nflAll, nflSched, club), favB = favGame(nbaAll, nbaSched, 'MIN');
  if (favN) favN.abbr = club;
  if (favB) favB.abbr = 'MIN';
  const favs = [favN, favB].filter(Boolean);
  const nextUp = nflAll.filter((g) => g.state === 'pre' && g.kick > NOWMS && !vToday(g)).sort((a, b) => a.kick - b.kick).slice(0, 4);
  const pool = new Map();
  [].concat(favs.map((f) => f.g), slate.nfl, nbaToday, nextUp).forEach((g) => pool.set(g.lg + g.id, g));
  rvlog('plan: odds for ' + pool.size);
  for (const g of pool.values()) g.hp = await gameOdds(g); // one at a time: the widget's memory limit is ~30 MB
  rvlog('plan: odds done');
  let heroF = favs.find((f) => f.today) || favs.slice().sort((a, b) => a.g.kick - b.g.kick)[0] || null;
  let hero = heroF ? { g: heroF.g, label: vHeroLabel(heroF, heroF.g), fav: true } : null;
  if (!hero) {
    const g = slate.featured || slate.nextNfl;
    if (!g) return null;
    hero = { g, label: g.state === 'pre' && !vToday(g) ? (g.lg === 'nfl' ? 'NFL' : 'NBA') + ' · NEXT' : (g.lg === 'nfl' ? 'NFL' : 'NBA') + ' · FEATURED', fav: false };
  }
  const pinned = favs.filter((f) => f !== heroF).map((f) => f.g);
  const used = new Set([hero.g].concat(pinned));
  const free = (list) => vByOdds(list.filter((g) => !used.has(g)));
  const groups = [];
  const add = (cap, rows, right) => { if (rows.length) groups.push({ cap, rows, right: right || vCounts(rows) }); };
  if (slate.mode === 'nfl') add('NFL · CLOSEST ODDS FIRST', free(slate.nfl));
  else if (slate.mode === 'nfl+nba') { add('NFL TODAY', free(slate.nfl)); add('NBA TONIGHT · CLOSEST ODDS FIRST', free(nbaToday)); }
  else { add('NBA TONIGHT · CLOSEST ODDS FIRST', free(nbaToday)); add('NFL · NEXT UP', nextUp.filter((g) => !used.has(g)), nextUp.length + ' GAMES'); }
  const shown = [hero.g].concat(pinned, ...groups.map((x) => x.rows));
  return { hero, pinned, groups, shown, all: nflAll.concat(nbaAll, nflSched, nbaSched), club };
}

// ----- drawing -----
async function vLogos(games) {
  const jobs = [];
  for (const g of games) for (const s of [g.away, g.home]) {
    if (s.logo) continue;
    jobs.push((async () => {
      if (g.lg === 'nfl') s.logo = await logoImage(s.abbr);
      else if (s.logoUrl) s.logo = await getImage(`https://a.espncdn.com/combiner/i?img=${s.logoUrl.replace('https://a.espncdn.com', '')}&h=80&w=80`, `logo-nba-${s.abbr}.png`, 30 * 864e5);
    })());
  }
  await Promise.all(jobs);
}
function vLogo(dc, img, x, y, s) {
  if (!img) return;
  const k = Math.min(s / img.size.width, s / img.size.height);
  const w = img.size.width * k, h = img.size.height * k;
  dc.drawImageInRect(img, new Rect(x + (s - w) / 2, y + (s - h) / 2, w, h));
}
function vSplit(dc, a, b, w, h) {
  const ca = vDark(a.color), cb = vDark(b.color);
  R(dc, 0, 0, w, h, new Color(cb));
  const n = Math.ceil(h);
  for (let i = 0; i < n; i++) R(dc, 0, i, w * (0.58 - 0.14 * (i / n)), 1.3, new Color(ca));
}
function vLive(dc, xr, y, size = 1) { // "LIVE" in red, top right
  const wd = pixW('LIVE') * size;
  dc.setFillColor(new Color('#ff4d4d'));
  dc.fillEllipse(new Rect(xr - wd - 8, y + 0.5, 4.5, 4.5));
  pix(dc, 'LIVE', xr - wd, y, size, V_RED);
}
function vMid(g) { // [big, caption]
  const o = vOddsText(g);
  if (g.state === 'pre') return [vToday(g) ? ptClock(g.kick) : `${ptWeekday(g.kick)} ${ptShort(g.kick)}`, (g.tv ? g.tv.toUpperCase() + ' · ' : '') + o];
  return [`${g.away.score == null ? 0 : g.away.score}–${g.home.score == null ? 0 : g.home.score}`, `${g.state === 'in' ? vStatus(g) : vStatus(g)} · ${o}`];
}
function vHero(dc, g, label, w, h, big, stamp) {
  vSplit(dc, g.away, g.home, w, h);
  // no label line over the game (owner: "remove the topmost line"): a live game shows by its red dot and clock under the score
  const tiny = h < 56; // the slim band over a compact grid
  const cy = h / 2 + 1, ls = tiny ? 24 : big ? 34 : 28, [m, cap] = vMid(g);
  const sz = tiny ? 14 : big ? 18 : 16;
  vLogo(dc, g.away.logo, 12, cy - ls / 2, ls);
  vLogo(dc, g.home.logo, w - 12 - ls, cy - ls / 2, ls);
  const tx = 12 + ls + 8, tw = 70;
  T(dc, g.away.abbr, tx, big && !tiny ? cy - 19 : cy - sz * 0.6, tw, sz, { font: dispI(sz) });
  T(dc, g.home.abbr, w - tx - tw, big && !tiny ? cy - 19 : cy - sz * 0.6, tw, sz, { font: dispI(sz), align: 'right' });
  if (big && !tiny) {
    T(dc, g.away.rec, tx, cy + 1, tw, 10, { font: semiF(10), color: rgba('#ffffff', 0.8) });
    T(dc, g.home.rec, w - tx - tw, cy + 1, tw, 10, { font: semiF(10), color: rgba('#ffffff', 0.8), align: 'right' });
  }
  const ms = tiny ? (g.state === 'pre' ? 17 : 22) : g.state === 'pre' ? (big ? 26 : 20) : (big ? 38 : 28);
  T(dc, m, w / 2 - 62, cy - ms * 0.62 - (big ? 4 : 3) + 1.5, 124, ms, { font: dispI(ms), color: rgba('#000000', 0.35), align: 'center' });
  T(dc, m, w / 2 - 62, cy - ms * 0.62 - (big ? 4 : 3), 124, ms, { font: dispI(ms), align: 'center' });
  const cw = pixW(cap), cx = w / 2 - cw / 2, cyy = cy + (tiny ? 11 : big ? 14 : 9);
  let px0 = cx;
  if (g.state === 'in') { dc.setFillColor(new Color('#ff4d4d')); dc.fillEllipse(new Rect(cx - 7, cyy + 0.5, 4.5, 4.5)); }
  pix(dc, cap, px0, cyy, 1, '#e8ebf5');
}
// ----- Banner strips: each game is a tiny This Week banner -----
const V_BG = '#0b1020', V_CELL = '#0a0f1d', V_GOLD_LIVE = '#ffd84a', V_GOLD_FIN = '#c9b98a';
// A club-colour strip that fades into the cell colour by 72% of its width (the colour darkened: 42% club into #05070f)
function vStrip(dc, x, y, w, h, color) {
  const base = mixHex('#05070f', vLift(color), 0.42), n = Math.max(8, Math.ceil(w / 3));
  for (let k = 0; k < n; k++) R(dc, x + (k * w) / n, y, w / n + 0.6, h, new Color(mixHex(base, V_CELL, Math.min(1, k / (n - 1) / 0.72))));
}
// Rounded corners over square strips: a ring in the widget's colour, then the state's border (live red, final light, upcoming default)
function vFrame(dc, g, x, y, w, h, rad) {
  strokeRounded(dc, x - 1.8, y - 1.8, w + 3.6, h + 3.6, rad + 1.8, 3.6, new Color(V_BG));
  const c = g.state === 'in' ? rgba('#ff4d4d', 0.75) : g.state === 'post' ? rgba('#ffffff', 0.35) : new Color('#263052');
  strokeRounded(dc, x + 0.5, y + 0.5, w - 1, h - 1, rad, 1, c);
}
// A score in gold: bright with a soft glow when live, softer once final
function vScore(dc, g, txt, x, y, w, size) {
  const lv = g.state === 'in';
  if (lv) [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.8, -0.8], [0.8, 0.8]].forEach(([dx, dy]) => T(dc, txt, x + dx * 1.3, y + dy * 1.3, w, size, { font: dispI(size), color: rgba('#ffcd28', 0.3), align: 'right' }));
  T(dc, txt, x, y, w, size, { font: dispI(size), color: new Color(lv ? V_GOLD_LIVE : V_GOLD_FIN), align: 'right' });
}
// The status chip: a small dark pill with pixel text (upcoming games add the favourite's chance)
function vChip(dc, g, xr, cy, star) {
  const lv = g.state === 'in', pre = g.state === 'pre';
  const txt = (star ? '★ ' : '') + vStatus(g) + (pre ? ' · ' + vOddsText(g) : ''), wd = pixW(txt) + (lv ? 7 : 0) + 8;
  fillRounded(dc, xr - wd, cy - 5.5, wd, 11, 3, rgba('#05070f', 0.82));
  let tx = xr - wd + 4;
  if (lv) { dc.setFillColor(new Color('#ff4d4d')); dc.fillEllipse(new Rect(tx, cy - 2.2, 4.5, 4.5)); tx += 7; }
  pix(dc, txt, tx, cy - 2.5, 1, lv ? V_RED : '#c8cddc');
}
// A stacked banner (away over home): grid cells and the full-width favourite
function vBanner(dc, g, x, y, w, h, star) {
  const lh = h / 2, ls = Math.max(9, Math.min(15, lh - 3)), fs = Math.max(10, Math.min(15, lh * 0.9)), pre = g.state === 'pre';
  [[g.away, y], [g.home, y + lh]].forEach(([s, yy]) => vStrip(dc, x, yy, w, lh + 0.4, s.color));
  vFrame(dc, g, x, y, w, h, Math.min(7, h / 2));
  [[g.away, y], [g.home, y + lh]].forEach(([s, yy]) => {
    const cy = yy + lh / 2;
    vLogo(dc, s.logo, x + 6, cy - ls / 2, ls);
    T(dc, s.abbr, x + 6 + ls + 4, cy - fs * 0.6, 40, fs, { font: dispI(s.abbr.length > 3 ? fs - 1.5 : fs), color: new Color('#eef0f6') });
    if (!pre) vScore(dc, g, String(s.score == null ? 0 : s.score), x + w - 7 - 30, cy - fs * 0.6, 30, fs);
  });
  vChip(dc, g, x + w - (pre ? 8 : 38), y + h / 2, star);
}
// A one-line banner (away @ home) for the full-row layout; the favourite's chance stays at the right
function vRow(dc, g, x0, x1, y, h, star) {
  const yy = y + 1.5, hh = h - 3, cy = y + h / 2, pre = g.state === 'pre', lv = g.state === 'in', zw = 100;
  vStrip(dc, x0, yy, zw, hh, g.away.color); vStrip(dc, x0 + zw, yy, x1 - x0 - zw, hh, g.home.color);
  vFrame(dc, g, x0, yy, x1 - x0, hh, 7);
  const a0 = x0 + 4, a1 = x1 - 4;
  if (star) pix(dc, '★', a0, cy - 2.7, 1.1, HEX.gold);
  vLogo(dc, g.away.logo, a0 + 12, cy - 8.5, 17);
  vLogo(dc, g.home.logo, a0 + 104, cy - 8.5, 17);
  const ab = (a) => ({ font: dispI(a.length > 3 ? 13 : 15), color: new Color('#eef0f6') });
  T(dc, g.away.abbr, a0 + 32, cy - 9, 40, 15, ab(g.away.abbr));
  T(dc, g.home.abbr, a0 + 124, cy - 9, 40, 15, ab(g.home.abbr));
  if (!pre) {
    vScore(dc, g, String(g.away.score == null ? 0 : g.away.score), a0 + 60, cy - 9, 28, 15);
    vScore(dc, g, String(g.home.score == null ? 0 : g.home.score), a0 + 152, cy - 9, 28, 15);
  }
  T(dc, '@', a0 + 88, cy - 7, 16, 11, { font: boldF(11), color: new Color('#5b6380'), align: 'center' });
  const st = vStatus(g), sr = a1 - 58, sw = pixW(st);
  pixRight(dc, st, sr, cy - 2.5, 1, lv ? V_RED : '#c8cddc');
  if (lv) { dc.setFillColor(new Color('#ff4d4d')); dc.fillEllipse(new Rect(sr - sw - 7, cy - 2, 4.5, 4.5)); }
  T(dc, vOddsText(g), a1 - 56, cy - 7.5, 56, 11, { font: semiF(11), color: C.gold, align: 'right' });
}
function vCap(dc, x0, x1, y, left, right) {
  pix(dc, left, x0, y + 3, 1, HEX.gold);
  pixRight(dc, right, x1, y + 3, 1, V_DIM);
}

// A compact two-column grid of stacked banners; the favourite is a full-width banner above it
async function vaultGrid(plan, dc, w, h, big, stamp) {
  const x0 = 12, x1 = w - 12, g0 = plan.hero.g, gap = 4, cgap = 8, pins = plan.pinned;
  const flat = [].concat(...plan.groups.map((x) => x.rows));
  const minCell = big ? 28 : 23, lo = h - (big ? 24 : 19), pinH = 34;
  let hH = big ? 86 : 50, pinRowH, cellH, gameRows = Math.ceil(flat.length / 2);
  if (big) {
    let avail = lo - (hH + 5) - pins.length * pinH;
    if (avail / gameRows < minCell) { hH = Math.max(52, hH - (gameRows * minCell - avail)); avail = lo - (hH + 5) - pins.length * pinH; } // shrink the hero before dropping a game
    cellH = avail / gameRows; pinRowH = pinH;
  } else {
    const total = Math.max(pins.length + 1, Math.min(pins.length + gameRows, Math.floor((lo - hH - 5) / minCell)));
    gameRows = total - pins.length; cellH = (lo - hH - 5) / total; pinRowH = cellH;
  }
  const shown = flat.slice(0, gameRows * 2), dropped = flat.length - shown.length;
  await vLogos([g0].concat(pins, shown));
  vHero(dc, g0, plan.hero.label, w, hH, big, stamp);
  let y = hH + 5;
  for (const g of pins) { vBanner(dc, g, x0, y, x1 - x0, pinRowH - gap, true); y += pinRowH; }
  const cw = (x1 - x0 - cgap) / 2;
  shown.forEach((g, i) => vBanner(dc, g, x0 + (i % 2) * (cw + cgap), y + Math.floor(i / 2) * cellH, cw, cellH - gap, false));
  pixCenter(dc, stamp, w / 2, h - 14, 1, V_FOOT);
  return { shown: shown.length + 1 + pins.length, total: flat.length + 1 + pins.length };
}
let VGRID = '';
async function vaultWidget(plan) {
  const { w, h } = widgetSize(FAMILY), big = FAMILY === 'large', small = FAMILY === 'small';
  const dc = newCtx(w, h);
  R(dc, 0, 0, w, h, new Color('#0b1020'));
  // the footer: when it was drawn, date and time ("MON DEC 21 · 5:12 PM"), centred (owner: "date and time no need for retrovault")
  const stamp = `${ptFmt(NOWMS, { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '')} · ${ptClock(NOWMS)}`.toUpperCase(), g0 = plan.hero.g;
  const x0 = 12, x1 = w - 12, footH = 14, bottom = h - 9 - 5;
  if (small) {
    await vLogos([g0]);
    const bh = 118;
    vSplit(dc, g0.away, g0.home, w, bh);
    const [m] = vMid(g0), cy = 52, ls = 38;
    vLogo(dc, g0.away.logo, 10, cy - ls / 2, ls); vLogo(dc, g0.home.logo, w - 10 - ls, cy - ls / 2, ls);
    const ms = g0.state === 'pre' ? 14 : 26;
    T(dc, m, w / 2 - 36 + (g0.state === 'pre' ? 0 : 0), cy - ms * 0.62, 72, ms, { font: dispI(ms), align: 'center', color: C.chalk });
    T(dc, g0.away.abbr, 6, cy + 24, ls + 8, 15, { font: dispI(15), align: 'center' });
    T(dc, g0.home.abbr, w - 6 - ls - 8, cy + 24, ls + 8, 15, { font: dispI(15), align: 'center' });
    if (g0.state === 'pre') pixCenter(dc, (g0.tv || '').toUpperCase(), w / 2, cy + 18, 1, '#e8ebf5');
    else pixCenter(dc, vStatus(g0), w / 2, cy + 18, 1, '#e8ebf5');
    T(dc, g0.hp == null ? '—' : `${vOddsText(g0)} to win`, 10, bh + 9, w - 20, 13, { font: semiF(13), color: C.gold, align: 'center' });
    pixCenter(dc, stamp, w / 2, h - 14, 1, V_FOOT);
    return newWidget(w, h, dc, tap(SITE));
  }
  // list items
  const items = plan.pinned.map((g) => ({ t: 'row', g, star: true }));
  if (big) plan.groups.forEach((gr) => { items.push({ t: 'cap', l: gr.cap, r: gr.right }); gr.rows.forEach((g) => items.push({ t: 'row', g })); });
  else plan.groups.forEach((gr) => gr.rows.forEach((g) => items.push({ t: 'row', g })));
  let heroH = big ? 86 : 62;
  const minRow = big ? 27 : 32, capH = 13, top0 = 3;
  let avail = bottom - footH + 4 - heroH - top0 - 4;
  const kept = []; let used = 0, rows = 0, caps = 0;
  const allRows = items.filter((i) => i.t === 'row').length;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.t === 'cap') { if (!items[i + 1] || items[i + 1].t !== 'row') continue; if (used + capH + minRow > avail) break; kept.push(it); used += capH; caps++; continue; }
    if (used + minRow > avail || (!big && rows >= 2)) break;
    kept.push(it); used += minRow; rows++;
  }
  const dropped = allRows - rows;
  if (dropped > 0) { const r = await vaultGrid(plan, dc, w, h, big, stamp); VGRID = r.shown + '/' + r.total; return newWidget(w, h, dc, tap(SITE)); }
  const room = avail - caps * capH;
  const extra = rows ? Math.max(0, Math.min(34, room - rows * 56)) : Math.min(room, 60);
  heroH += extra;
  const rowH = rows ? (room - extra) / rows : 0;
  await vLogos([g0].concat(kept.filter((i) => i.t === 'row').map((i) => i.g)));
  vHero(dc, g0, plan.hero.label, w, heroH, big, stamp);
  let y = heroH + top0 + 2, first = true;
  for (const it of kept) {
    if (it.t === 'cap') { vCap(dc, x0, x1, y, it.l, it.r); y += capH; first = true; continue; }
    vRow(dc, it.g, x0, x1, y, rowH, it.star);
    y += rowH; first = false;
  }
  pixCenter(dc, stamp, w / 2, h - 14, 1, V_FOOT);
  return newWidget(w, h, dc, tap(SITE));
}

async function vaultLock(plan) {
  const g = plan.hero.g, w = new ListWidget();
  w.url = tap(SITE);
  const o = vOddsText(g), st = vStatus(g);
  const score = g.state === 'pre' ? `${g.away.abbr} @ ${g.home.abbr}` : `${g.away.abbr} ${g.away.score || 0}-${g.home.score || 0} ${g.home.abbr}`;
  if (FAMILY === 'accessoryInline') { const t = w.addText(`${score} · ${st}`); t.lineLimit = 1; return w; }
  if (FAMILY === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true; w.setPadding(0, 0, 0, 0);
    const fav = g.hp == null ? null : g.hp >= 0.5 ? g.home.abbr : g.away.abbr;
    const image = g.hp == null ? textRing(g.state === 'pre' ? ptShort(g.kick).split(' ')[0] : String(g.away.score || 0) + '-' + String(g.home.score || 0), g.home.abbr, g.state === 'in' ? 'LIVE' : 'NEXT')
      : gaugeImage(Math.max(g.hp, 1 - g.hp), Math.round(Math.max(g.hp, 1 - g.hp) * 100) + '%', fav);
    const im = w.addImage(image); im.imageSize = new Size(64, 64); im.centerAlignImage();
    return w;
  }
  w.addAccessoryWidgetBackground = false; w.setPadding(2, 4, 2, 4);
  lockText(w, '★ ' + plan.hero.label, Font.boldSystemFont(9.5), 0.75);
  lockText(w, g.state === 'pre' ? score : `${g.away.abbr} ${g.away.score || 0}  ${g.home.abbr} ${g.home.score || 0}`, Font.heavySystemFont(17), 1);
  lockText(w, `${st} · ${o}`, Font.mediumSystemFont(11), 0.85);
  w.addSpacer();
  return w;
}

// Refresh: ~90 s while a shown game is live, 5 min within an hour of a kickoff, else 30-60 min (iOS treats it as a hint)
function vaultRefresh(plan) {
  if (plan.shown.some((g) => g.state === 'in')) return new Date(NOWMS + 90e3);
  const kicks = plan.all.filter((g) => g.state === 'pre' && g.kick > NOWMS).map((g) => g.kick).sort((a, b) => a - b);
  const dt = kicks.length ? kicks[0] - NOWMS : Infinity;
  if (dt <= HOUR) return new Date(NOWMS + Math.max(MIN, Math.min(5 * MIN, dt)));
  return new Date(NOWMS + Math.max(5 * MIN, Math.min(45 * MIN, dt - HOUR + 5 * MIN)));
}
const vaultOn = () => !!FORCE.vault || (!FORCE.mode && !FORCE.screen && !FORCE.style && !FORCE.view && !FORCE.newsScreen && !FORCE.board && !FORCE.summary && !/\b(old|classic|news)\b/i.test(PARAM));
async function vaultBuild() {
  REQ_TIMEOUT = 4;
  const data = await getJson({ path: FEED }, 'widget.json', 30 * MIN);
  rvlog('vault: feed ' + (data ? 'ok' : 'missing'));
  const plan = await vaultPlan(data);
  rvlog('vault: plan ' + (plan ? 'ok' : 'none'));
  REQ_TIMEOUT = 10;
  if (!plan) return null;
  const lock = String(FAMILY).startsWith('accessory');
  await vLogos(lock ? [] : [plan.hero.g]);
  const w = lock ? await vaultLock(plan) : await vaultWidget(plan);
  w.refreshAfterDate = vaultRefresh(plan);
  if (typeof RV_LOG === 'function') RV_LOG({ mode: 'vault', grid: VGRID, refreshMin: Math.round((w.refreshAfterDate.getTime() - NOWMS) / MIN), style: FAMILY, screen: null });
  return w;
}

// ---------- main ----------
async function build() {
  if (vaultOn()) { try { const vw = await vaultBuild(); if (vw) return vw; } catch (e) { REQ_TIMEOUT = 10; if (FORCE.vault) throw e; /* else fall back to the older views */ } }
  const data = await getJson({ path: 'data/nfl/widget.json' }, 'widget.json', 15 * MIN);
  if (!data) return offlineWidget();
  let board = null;
  const club = data.club.abbr;
  const nk = data.next && Date.parse(data.next.kickoff), lk = data.last && Date.parse(data.last.kickoff);
  const windows = arr(data.slate).map((g) => Date.parse(g.kickoff)).concat(nk ? [nk] : []).concat(lk ? [lk] : []);
  const inWindow = windows.some((k) => NOWMS >= k - 30 * MIN && NOWMS <= k + GAME_LEN + FINAL_WINDOW);
  if (FORCE.board || inWindow) board = FORCE.board || (await loadBoard(2 * MIN));
  const ctx = decide(data, board);
  if (ctx.mode === 'live' || ctx.mode === 'final') {
    if (ctx.game) ctx.summary = FORCE.summary || (await loadSummary(ctx.game.id, involves(ctx.game, club) ? 2 * MIN : 5 * MIN));
  }
  const w = await render(data, ctx);
  w.refreshAfterDate = refreshDate(data, ctx);
  if (typeof RV_LOG === 'function') RV_LOG({ mode: ctx.mode, refreshMin: Math.round((w.refreshAfterDate.getTime() - NOWMS) / MIN), style: FAMILY, screen: ctx.screen || null });
  return w;
}
// ---------- offline / no key: the site's error screen (CrashScreen) in miniature ----------
// A night stadium, a jumbotron with bulbs calling the play (TIMEOUT when there's no connection, FLAG when the key is
// missing), the referee's ruling under it, and the yellow flag and the loose ball on the turf. Drawn from primitives only,
// so it works with nothing cached.
const OFF_BALL = ['.....OOOOOO.....', '...OOhhhhhhOO...', '.ObWbbbbbbbbWbO.', 'ObbWbbWbbWbbWbbO', 'ObbWbWWWWWWbWbbO', 'ObbWbbWbbWbbWbbO', '.ObWbbbbbbbbWbO.', '...OObbbbbbOO...', '.....OOOOOO.....'];
const OFF_FLAG = ['......KK......', '.....KKKK.....', 'YYYYYyKKyYYYYY', 'YYYYYYyyYYYYYy', 'YyYYYYYYYYYYYy', 'YYyYYYYYYYYyYY', 'YYYyYYYYYYyYYY', 'YYYYYYYYYYYYYY', '.yyyyyyyyyyyy.'];
const OFF_INK = { O: '#2a140a', b: '#9b5426', h: '#c27a3f', W: '#f6ecd9', Y: '#ffd21f', y: '#d9a300', K: '#3a2a0a' };
function offArt(dc, rows, x, y, px) {
  rows.forEach((row, ry) => [...row].forEach((c, rx) => { if (OFF_INK[c]) R(dc, x + rx * px, y + ry * px, px + 0.05, px + 0.05, new Color(OFF_INK[c])); }));
}
function offlineWidget() {
  const noKey = !TOKEN && !LAN_BASE;
  const word = noKey ? 'FLAG!' : 'TIMEOUT';
  const ruling = noKey ? 'No key on this phone. In Scriptable, run Keychain.set("rv-nfl-token", …) once.' : 'No connection, and nothing saved yet. Play resumes when the phone is back online.';
  const lock = String(FAMILY).startsWith('accessory');
  if (lock) {
    const wd = new ListWidget();
    const t = wd.addText(noKey ? 'RV NFL · Flag: add the key' : 'RV NFL · Timeout: no signal');
    t.font = Font.boldSystemFont(12); t.textColor = Color.white();
    return wd;
  }
  const sz = widgetSize(FAMILY);
  const { w, h } = sz;
  const dc = backgroundCtx(w, h, 'night', 'MIN');
  const small = FAMILY === 'small';
  // floodlight towers in the corners
  for (const tx of [PAD.side, w - PAD.side - 18]) {
    R(dc, tx + 8, 22, 2, small ? 26 : 40, rgba('#3a4466', 1));
    fillRounded(dc, tx, 14, 18, 9, 2, rgba('#20263a', 1));
    for (let i = 0; i < 3; i++) R(dc, tx + 2 + i * 5.5, 16, 3.5, 3.5, rgba('#fff7d6', 0.95));
  }
  // turf band: stripes, yard lines, a chalk sideline
  const turfH = Math.round(h * (small ? 0.3 : 0.27));
  const ty = h - turfH;
  for (let x = 0, i = 0; x < w; x += 22, i++) R(dc, x, ty, 22, turfH, new Color(i % 2 ? '#358a38' : '#2f7d32'));
  for (let x = 11; x < w; x += 44) R(dc, x, ty, 1.5, turfH, rgba('#ffffff', 0.55));
  R(dc, 0, ty, w, 2, rgba('#ffffff', 0.8));
  // the flag and the loose ball on the turf
  const px = small ? 2 : 3;
  offArt(dc, OFF_FLAG, w * 0.24, ty + turfH * 0.38, px);
  offArt(dc, OFF_BALL, w * 0.62, ty + turfH * 0.3, px);
  // the jumbotron
  const bw = Math.min(w - 2 * PAD.side - (small ? 0 : 40), 300), bh = small ? 64 : 84;
  const bx = (w - bw) / 2, by = small ? 30 : 34;
  fillRounded(dc, bx - 3, by - 3, bw + 6, bh + 6, 12, rgba('#2d3550', 1));
  fillRounded(dc, bx, by, bw, bh, 10, rgba('#05070d', 1));
  for (let x = bx + 10; x < bx + bw - 8; x += 9) R(dc, x, by + 5, 3, 3, rgba(HEX.amber, 0.9));
  if (!small) pixCenter(dc, 'RETRO VAULT · LIVE', w / 2, by + 14, 1.2, HEX.dim);
  const wsz = small ? 26 : 38;
  T(dc, word, bx, by + (small ? 16 : 24), bw, wsz, { font: dispI(wsz), color: new Color(noKey ? '#ffd21f' : HEX.live), align: 'center' });
  pixCenter(dc, noKey ? '4TH QTR  0:00  FLAG' : 'NO SIGNAL  0:00  TIMEOUT', w / 2, by + bh - 12, small ? 1 : 1.2, HEX.amber);
  // the stands: rows of fans above the turf, in the club's colours and chalk (deterministic, like the site's crowd)
  const crowdH = small ? 0 : Math.round(h * 0.1);
  if (crowdH) {
    const cy = ty - crowdH;
    R(dc, 0, cy, w, crowdH, new Color('#1b2340'));
    const ink = ['#4F2683', '#FFC62F', '#eef1f8', '#c8946b', '#7a4b2c', '#4F2683'];
    for (let yy = cy + 3, r = 0; yy < ty - 3; yy += 5, r++) for (let xx = 2 + (r % 2) * 3, i = 0; xx < w - 2; xx += 6, i++) R(dc, xx, yy, 3, 3, new Color(ink[(i * 7 + r * 3) % ink.length]));
  }
  // the referee's ruling, wrapped by hand so it never runs off the panel
  if (!small) {
    const ry = by + bh + 12, rw = w - 2 * PAD.side - 12, tw = rw - 20;
    const lines = []; let cur = '';
    for (const word of ruling.split(' ')) { const t = cur ? cur + ' ' + word : word; if (estW(t, 11) > tw && cur) { lines.push(cur); cur = word; } else cur = t; }
    if (cur) lines.push(cur);
    const rh = 14 + lines.length * 15;
    fillRounded(dc, PAD.side + 6, ry - 2, rw, rh + 12, 9, rgba('#080c1a', 0.7));
    pix(dc, "REFEREE'S RULING", PAD.side + 16, ry + 6, 1, HEX.gold);
    lines.forEach((ln, i) => T(dc, ln, PAD.side + 16, ry + 16 + i * 15, tw, 11, { color: C.chalk }));
  }
  finishShell(dc, w, h);
  return newWidget(w, h, dc, null);
}
async function render(data, ctx) {
  const lock = String(FAMILY).startsWith('accessory');
  if (lock && typeof renderLock === 'function') return renderLock(data, ctx);
  if (wantsNews()) { const w = await newsLarge(data, ctx); if (w) return w; }
  if (ctx.mode === 'live') {
    if (FAMILY === 'large') { const st = liveLargeStyle(); return st === 'bug' ? liveLargeBug(data, ctx) : st === 'board' ? liveLargeBoard(data, ctx) : liveLarge(data, ctx); }
    return FAMILY === 'medium' ? liveMedium(data, ctx) : liveSmall(data, ctx);
  }
  if (rotates(data, ctx)) { const w = await rotLarge(data, ctx); if (w) return w; }
  if (ctx.mode === 'slate') {
    // games on now: the 1b bottom line; a Sunday before kickoff: the slate
    if (FAMILY === 'large') return (ctx.live && ctx.live.length) || tickStyle(['slate', 'bottom']) === 'bottom' ? slateLargeBottom(data, ctx) : slateLarge(data, ctx);
    return FAMILY === 'medium' ? slateMedium(data, ctx) : slateSmall(data, ctx);
  }
  if (ctx.mode === 'final' && ctx.game) return FAMILY === 'large' ? finalLarge(data, ctx) : FAMILY === 'medium' ? finalMedium(data, ctx) : finalSmall(data, ctx);
  if (ctx.mode === 'preview' && data.next) return FAMILY === 'large' ? previewLarge(data) : FAMILY === 'medium' ? previewMedium(data) : previewSmall(data);
  if (ctx.mode === 'final' || ctx.mode === 'slate') ctx.mode = 'between';
  return FAMILY === 'large' ? betweenLarge(data, ctx) : FAMILY === 'medium' ? betweenMedium(data, ctx) : betweenSmall(data, ctx);
}
// A widget must never be blank. If a run fails or takes too long (the widget has ~30 MB of memory and a short time budget,
// far less than the app), show the last good picture, else a plain card, and try again in 5 minutes.
function fallbackWidget(why) {
  const wd = new ListWidget();
  wd.setPadding(10, 12, 10, 12);
  wd.refreshAfterDate = new Date(NOWMS + 5 * MIN);
  try {
    const p = cachePath('last-' + FAMILY + '.png');
    if (fm.fileExists(p)) { wd.backgroundImage = fm.readImage(p); wd.setPadding(0, 0, 0, 0); return wd; }
  } catch (e) { /* the plain card */ }
  wd.backgroundColor = new Color('#0b1020');
  const t = wd.addText('RETRO VAULT');
  t.font = Font.boldSystemFont(12); t.textColor = C.gold;
  const u = wd.addText(String(why || 'Updating…').slice(0, 60));
  u.font = Font.systemFont(10); u.textColor = C.dim;
  wd.url = SITE;
  return wd;
}
// Give up on a run after ms (Timer exists in Scriptable; the test harness has none and just waits)
function withDeadline(promise, ms) {
  if (typeof Timer === 'undefined') return promise;
  return new Promise((resolve, reject) => {
    const t = new Timer();
    t.timeInterval = ms;
    t.repeats = false;
    t.schedule(() => reject(new Error('deadline')));
    promise.then((v) => { t.invalidate(); resolve(v); }, (e) => { t.invalidate(); reject(e); });
  });
}
let widget;
try {
  rvlog(`build (screen ${(() => { try { const z = Device.screenSize(); return Math.round(z.width) + 'x' + Math.round(z.height); } catch (e) { return '?'; } })()} scale ${SCALE})`);
  widget = config.runsInWidget ? await withDeadline(build(), 18000) : await build();
  rvlog('built');
} catch (e) {
  if (typeof RV_FAMILY !== 'undefined') throw e; // the test harness wants the failure
  rvlog('FAILED: ' + (e && (e.stack || e.message) || e));
  widget = fallbackWidget(e && e.message);
}
if (config.runsInWidget || typeof RV_FAMILY !== 'undefined') Script.setWidget(widget);
else await widget.presentLarge();
rvlog('set, done');
Script.complete();
