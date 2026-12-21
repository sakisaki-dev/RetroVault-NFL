import { memo, type ReactNode } from 'react';
import type { PackType } from '@/utils/collection';

/*
 * Wrapper skins drawn as one small pixel scene behind the pack's text (an inline SVG, 220 x 340, the pack's own units):
 * playbook, night, fancam and marquee. Each pack type has its own signature element. Static shapes only, no filters; the
 * only motion is opacity (.pr-tw / .pr-tw2 in packRip.css, paused once the pack is torn).
 */
export type MockSkin = 'playbook' | 'night' | 'fancam' | 'marquee';
export const isMockSkin = (s?: string): s is MockSkin => s === 'playbook' || s === 'night' || s === 'fancam' || s === 'marquee';

/** the one-line message above the bottom seal (or the top caption for the playbook) */
export const MOCK_MSG: Record<MockSkin, Record<PackType, string>> = {
  playbook: { standard: 'Practice sheet', premium: 'Wristband card', elite: 'Replay: play action', perfect: 'Championship', holo: 'Trick play', exchange: 'Trade deal' },
  night: { standard: 'Friday night', premium: 'Sold out', elite: 'Playoff night', perfect: 'Champions', holo: 'Laser show', exchange: 'Neutral site' },
  fancam: { standard: 'Crowd cam', premium: 'Kiss cam', elite: 'Dance cam', perfect: 'Champs cam', holo: 'Disco cam', exchange: 'Swap cam' },
  marquee: { standard: 'Saturday 2 pm', premium: 'Sold out', elite: 'Red carpet', perfect: 'Trophy night', holo: 'Rainbow show', exchange: '2 shows, 1 ticket' },
};

/* ---------- tiny helpers ---------- */
const rng = (seed: number) => {
  let s = seed;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
};
const px = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const TIERS: PackType[] = ['standard', 'premium', 'elite', 'perfect', 'holo', 'exchange'];
const RAINBOW = ['#ff6ad5', '#ffd36a', '#6affb0', '#6ad5ff', '#b16aff'];

/** a pixel ring (or disc when ri = 0) as stacked rectangles, `st` units per pixel */
const ring = (cx: number, cy: number, ro: number, ri: number, st: number) => {
  let d = '';
  for (let y = -ro; y < ro; y += st) {
    const yc = y + st / 2;
    const xo = Math.floor(Math.sqrt(Math.max(0, ro * ro - yc * yc)) / st) * st;
    if (xo <= 0) continue;
    const xi = ri > 0 && Math.abs(yc) < ri ? Math.floor(Math.sqrt(ri * ri - yc * yc) / st) * st : 0;
    if (xi > 0) d += px(cx - xo, cy + y, xo - xi, st) + px(cx + xi, cy + y, xo - xi, st);
    else d += px(cx - xo, cy + y, 2 * xo, st);
  }
  return d;
};

/** a pixel sprite: rows of characters, one colour per character */
const Spr = ({ g, x, y, c = 2, m }: { g: string[]; x: number; y: number; c?: number; m: Record<string, string> }) => {
  const by: Record<string, string> = {};
  g.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const k = row[i];
      if (k !== '.' && m[k]) by[k] = (by[k] || '') + px(x + i * c, y + j * c, c, c);
    }
  });
  return (
    <g>
      {Object.keys(by).map((k) => (
        <path key={k} d={by[k]} fill={m[k]} />
      ))}
    </g>
  );
};

/* a 3 x 5 bitmap font for the scoreboards */
const F: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111',
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111', F: '111100110100100',
  G: '011100101101011', H: '101101111101101', I: '111010010010111', K: '101101110101101', L: '100100100100111', M: '101111111101101',
  N: '110101101101101', O: '111101101101111', P: '111101111100100', Q: '111101101111001', R: '110101110101101', S: '011100010001110',
  T: '111010010010010', U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  '-': '000000111000000',
};
const glyphW = (ch: string) => (ch === ' ' ? 2 : ch === ':' ? 1 : 3);
const bitW = (s: string, c: number) => s.split('').reduce((a, ch) => a + (glyphW(ch) + 1) * c, 0) - c;
const bitText = (s: string, x: number, y: number, c: number) => {
  let d = '';
  let cx = x;
  for (const ch of s) {
    if (ch === ':') {
      d += px(cx, y + c, c, c) + px(cx, y + 3 * c, c, c);
    } else if (F[ch]) {
      for (let i = 0; i < 15; i++) if (F[ch][i] === '1') d += px(cx + (i % 3) * c, y + Math.floor(i / 3) * c, c, c);
    }
    cx += (glyphW(ch) + 1) * c;
  }
  return d;
};
const Bits = ({ s, x, y, c, fill, anchor = 'start' }: { s: string; x: number; y: number; c: number; fill: string; anchor?: 'start' | 'middle' | 'end' }) => {
  const w = bitW(s, c);
  const sx = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
  return <path d={bitText(s, Math.round(sx), y, c)} fill={fill} />;
};


const Plate = ({ x = 12, y = 262, w = 196, h = 34, o = 0.55 }: { x?: number; y?: number; w?: number; h?: number; o?: number }) => (
  <path d={`M${x + 3} ${y}h${w - 6}v3h3v${h - 6}h-3v3h${-(w - 6)}v-3h-3v${-(h - 6)}h3z`} fill="#000" opacity={o} />
);
const SPARK = (x: number, y: number, c: string, o = 0.85) => <path d={`M${x} ${y - 5}v10M${x - 5} ${y}h10`} stroke={c} strokeWidth="2" opacity={o} key={`${x}${y}`} />;
const STAR = (x: number, y: number, r: number, fill: string) => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? r * 0.45 : r;
    return `${(x + Math.cos(a) * rr).toFixed(1)},${(y + Math.sin(a) * rr).toFixed(1)}`;
  }).join(' ');
  return <polygon key={`${x}${y}${r}`} points={pts} fill={fill} />;
};

/* ================================================================ PLAYBOOK ================================================================ */
type Pt = [number, number];
interface Route { p: Pt[]; col?: string; dash?: string; w?: number }
interface Play { o: Pt[]; x: Pt[]; r: Route[]; extra?: ReactNode }
const OL: Pt[] = [[72, 284], [91, 284], [110, 284], [129, 284], [148, 284]];
const arrowHead = (a: Pt, b: Pt, col: string, s = 5.5) => {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const t = (k: number, n: number): Pt => [b[0] + Math.cos(ang + k) * n, b[1] + Math.sin(ang + k) * n];
  const l = t(Math.PI - 0.55, s * 1.5);
  const r = t(Math.PI + 0.55, s * 1.5);
  return <polygon points={`${b[0]},${b[1]} ${l[0].toFixed(1)},${l[1].toFixed(1)} ${r[0].toFixed(1)},${r[1].toFixed(1)}`} fill={col} />;
};
const XMark = ({ x, y, col }: { x: number; y: number; col: string }) => <path d={`M${x - 5} ${y - 5}L${x + 5} ${y + 5}M${x + 5} ${y - 5}L${x - 5} ${y + 5}`} stroke={col} strokeWidth="3.2" strokeLinecap="square" fill="none" />;
const OMark = ({ x, y, col, fill }: { x: number; y: number; col: string; fill?: string }) => <rect x={x - 4.4} y={y - 4.4} width="8.8" height="8.8" rx="4.4" stroke={col} strokeWidth="2.6" fill={fill || 'none'} />;

// players and routes stay in the side margins (x < 62 or x > 158) so nothing crosses the icon, the title or the kicker
const PLAYS: Record<PackType, Play> = {
  standard: {
    o: [...OL, [110, 298], [140, 298]],
    x: [[176, 120], [196, 150], [158, 100]],
    r: [{ p: [[140, 298], [184, 298], [184, 96]] }],
  },
  premium: {
    o: [...OL, [110, 298], [22, 284], [198, 284], [44, 292]],
    x: [[34, 112], [186, 104], [52, 150], [170, 150]],
    r: [
      { p: [[22, 284], [22, 160], [52, 130], [70, 130]] },
      { p: [[198, 284], [198, 140], [184, 126]] },
      { p: [[44, 292], [44, 250], [30, 212]], dash: '3 3' },
    ],
  },
  elite: {
    o: [...OL, [110, 298], [128, 298], [18, 284], [34, 292], [202, 284], [186, 292]],
    x: [[26, 100], [60, 120], [194, 100], [162, 120], [50, 150], [170, 150]],
    r: [
      { p: [[128, 298], [110, 290], [110, 270]], dash: '2.5 3', w: 2 },
      { p: [[18, 284], [18, 110], [26, 84]] },
      { p: [[34, 292], [34, 200], [56, 176], [72, 176]] },
      { p: [[202, 284], [202, 110], [194, 84]] },
      { p: [[186, 292], [186, 200], [164, 176], [148, 176]] },
    ],
  },
  perfect: {
    o: [...OL, [110, 298], [16, 284], [38, 292], [182, 292], [204, 284]],
    x: [[30, 98], [60, 108], [160, 108], [190, 98]],
    r: [
      { p: [[16, 284], [16, 90]], col: '#f2c25a' },
      { p: [[38, 292], [38, 120], [54, 96]], col: '#f2c25a' },
      { p: [[182, 292], [182, 120], [166, 96]], col: '#f2c25a' },
      { p: [[204, 284], [204, 90]], col: '#f2c25a' },
    ],
  },
  holo: {
    o: [...OL, [110, 298], [128, 298], [18, 284], [40, 292], [202, 284], [180, 292]],
    x: [[26, 100], [60, 126], [194, 100], [162, 126], [50, 152], [170, 152]],
    r: [
      { p: [[128, 298], [110, 290], [110, 268]], dash: '2.5 3', col: RAINBOW[1], w: 2 },
      { p: [[18, 284], [18, 110], [26, 84]], col: RAINBOW[0] },
      { p: [[40, 292], [40, 200], [60, 176], [74, 176]], col: RAINBOW[3] },
      { p: [[202, 284], [202, 110], [194, 84]], col: RAINBOW[2] },
      { p: [[180, 292], [180, 200], [160, 176], [146, 176]], col: RAINBOW[4] },
    ],
  },
  exchange: {
    o: [],
    x: [],
    r: [
      { p: [[34, 120], [34, 100], [52, 100]], col: '#f2c25a', w: 2.6 },
      { p: [[34, 214], [34, 180], [60, 180], [60, 150]], col: '#f2c25a', w: 2.6 },
      { p: [[186, 214], [186, 180], [160, 180], [160, 150]], col: '#8ff5bd', w: 2.6 },
      { p: [[186, 120], [186, 100], [168, 100]], col: '#8ff5bd', w: 2.6 },
    ],
    extra: (
      <>
        {[[34, 120], [34, 214], [60, 150], [52, 100]].map((p, i) => <OMark key={`a${i}`} x={p[0]} y={p[1]} col="#f2c25a" fill={i < 2 ? '#f2c25a' : undefined} />)}
        {[[186, 120], [186, 214], [160, 150], [168, 100]].map((p, i) => <XMark key={`b${i}`} x={p[0]} y={p[1]} col="#8ff5bd" />)}
      </>
    ),
  },
};
const PB_CHALK: Record<PackType, { chalk: string; line: string }> = {
  standard: { chalk: '#f4f1e4', line: 'rgb(244 241 228 / .1)' },
  premium: { chalk: '#ffe27a', line: 'rgb(255 226 122 / .13)' },
  elite: { chalk: '#ffb199', line: 'rgb(255 177 153 / .13)' },
  perfect: { chalk: '#f2c25a', line: 'rgb(242 194 90 / .14)' },
  holo: { chalk: '#fff', line: 'rgb(255 255 255 / .12)' },
  exchange: { chalk: '#9ee6c0', line: 'rgb(158 230 192 / .14)' },
};
const YARD: Record<PackType, string> = { standard: '10', premium: '20', elite: '30', perfect: '50', holo: '40', exchange: '50' };
const HAND = ['gggg....mmmm', 'ggggggmmmmmm', '.gggwwwwmmm.', '..ggwwwwmm..', '...wwwwww...', '....wwww....'];
const CONE = ['..o..', '.oow.', '.ooo.', 'ooooo'];
const Playbook = ({ type }: { type: PackType }) => {
  const pl = PLAYS[type];
  const ch = PB_CHALK[type].chalk;
  const ln = PB_CHALK[type].line;
  return (
    <>
      <Plate x={12} y={262} w={196} h={34} o={0.62} />
      <Plate x={36} y={39} w={148} h={17} o={0.55} />
      {[84, 118, 152, 186, 220, 254, 288].map((y) => <rect key={y} x="0" y={y} width="220" height="1.4" fill={ln} />)}
      {[100, 232].map((y) => (
        <g key={y} opacity=".45">
          <Bits s={YARD[type]} x={4} y={y} c={3} fill={ch} />
          <Bits s={YARD[type]} x={216} y={y} c={3} fill={ch} anchor="end" />
        </g>
      ))}
      {/* signature: the page the play is drawn on */}
      {type === 'standard' && (
        <>
          <path d="M14 42l20-4 4 9-20 4zM186 38l20 4-4 9-20-4z" fill="#f1e4c4" opacity=".85" />
          <Spr g={CONE} x={8} y={206} c={3} m={{ o: '#ff8a1e', w: '#fff' }} />
          <Spr g={CONE} x={196} y={206} c={3} m={{ o: '#ff8a1e', w: '#fff' }} />
          <path d="M60 236h100" stroke="rgb(255 255 255 / .25)" strokeWidth="2" strokeDasharray="6 4" />
        </>
      )}
      {type === 'premium' && (
        <>
          <path d="M73 58v204M147 58v204M0 96h220M0 134h220M0 172h220M0 210h220" stroke="rgb(255 226 122 / .25)" strokeWidth="1.4" />
          <rect x="0" y="40" width="14" height="260" fill="#141b17" />
          <rect x="206" y="40" width="14" height="260" fill="#141b17" />
          <path d="M14 40v260M206 40v260" stroke="#ffe27a" strokeWidth="1.4" strokeDasharray="4 3" />
          {[['7', 18, 104], ['F', 156, 104], ['X', 80, 142], ['9', 20, 180]].map((c, i) => <Bits key={i} s={String(c[0])} x={Number(c[1]) + 6} y={Number(c[2])} c={2} fill="rgb(255 226 122 / .4)" />)}
          <rect x="14" y="40" width="192" height="260" fill="none" stroke="#ffe27a" strokeWidth="1.4" opacity=".5" />
        </>
      )}
      {type === 'elite' && (
        <>
          <rect x="6" y="38" width="208" height="264" rx="12" fill="none" stroke="#120a28" strokeWidth="12" />
          <rect x="11" y="43" width="198" height="254" rx="8" fill="none" stroke="#d08aff" strokeWidth="2" opacity=".9" />
          <rect x="5" y="37" width="210" height="266" rx="14" fill="none" stroke="#7a3ad0" strokeWidth="1.4" />
          <path d="M18 296h184" stroke="rgb(255 255 255 / .35)" strokeWidth="2.4" />
          <path d="M18 296h110" stroke="#ff6ad5" strokeWidth="2.4" />
          <rect x="125" y="293" width="6" height="6" fill="#fff" />
          <path d="M20 291v8l7-4z" fill="#fff" />
          <circle cx="110" cy="40" r="1.6" fill="#fff" />
        </>
      )}
      {type === 'perfect' && (
        <>
          <rect x="14" y="78" width="192" height="220" fill="none" stroke="#e0b545" strokeWidth="3" />
          <rect x="19" y="83" width="182" height="210" fill="none" stroke="#e0b545" strokeWidth="1.2" opacity=".7" />
          {[[14, 78], [206, 78], [14, 298], [206, 298]].map((p, i) => <rect key={i} x={p[0] - 5} y={p[1] - 5} width="10" height="10" fill="#e0b545" />)}
          <path d="M128 244q8-14 14-2t10 0 8-10 8 4 10-2" stroke="#f2c25a" strokeWidth="2" fill="none" />
          <path d="M126 250h72" stroke="#f2c25a" strokeWidth="1" opacity=".6" />
          <path d={ring(34, 232, 14, 11, 2)} fill="#e0b545" />
          <path d={ring(34, 232, 7, 0, 2)} fill="#e0b545" opacity=".6" />
        </>
      )}
      {type === 'holo' && (
        <>
          <path d="M12 52q8-10 14 0t-6 8-4-8" stroke={RAINBOW[1]} strokeWidth="2.4" fill="none" />
          <path d="M190 52l6 8 6-10 6 10 4-8" stroke={RAINBOW[2]} strokeWidth="2.4" fill="none" />
          <path d="M16 214q-10 14 4 18t10-10-12-6" stroke={RAINBOW[3]} strokeWidth="2.4" fill="none" />
          <path d="M200 206l-8 10h8l-8 12" stroke={RAINBOW[0]} strokeWidth="2.8" fill="none" />
          <circle cx="198" cy="236" r="7" stroke={RAINBOW[4]} strokeWidth="2.2" fill="none" />
          <path d="M195 234h1M200 234h1M194 238q4 3 8 0" stroke={RAINBOW[4]} strokeWidth="1.6" fill="none" />
          {SPARK(26, 150, '#fff')}{SPARK(194, 190, '#fff')}{SPARK(20, 170, RAINBOW[1])}
          {STAR(204, 128, 6, RAINBOW[1])}{STAR(14, 126, 5, RAINBOW[2])}
          <path d="M26 252c6-12 14 8 18-4" stroke={RAINBOW[2]} strokeWidth="2" fill="none" />
        </>
      )}
      {type === 'exchange' && (
        <>
          <rect x="0" y="40" width="110" height="260" fill="#f2c25a" opacity=".07" />
          <rect x="110" y="40" width="110" height="260" fill="#8ff5bd" opacity=".07" />
          <path d="M110 58v204" stroke="rgb(255 255 255 / .35)" strokeWidth="1.6" strokeDasharray="5 4" />
        </>
      )}
      {type === 'exchange' && <Spr g={HAND} x={90} y={41} c={3.4} m={{ g: '#f2c25a', m: '#8ff5bd', w: '#fff' }} />}
      {pl.r.map((r, i) => {
        const col = r.col || ch;
        const n = r.p.length;
        return (
          <g key={i} opacity="0.92">
            <path d={'M' + r.p.map((p) => p.join(' ')).join('L')} stroke={col} strokeWidth={r.w ? r.w + 0.8 : 3.4} strokeDasharray={r.dash} fill="none" />
            {arrowHead(r.p[n - 2], r.p[n - 1], col)}
          </g>
        );
      })}
      {type === 'perfect' && (
        <g>
          <path d="M110 288C34 232 20 150 62 100" stroke="#fff" strokeWidth="2.4" strokeDasharray="2 5" fill="none" opacity=".9" />
          {STAR(62, 94, 9, '#f2c25a')}
        </g>
      )}
      {pl.extra}
      {pl.x.map((p, i) => <XMark key={i} x={p[0]} y={p[1]} col="rgb(255 255 255 / .85)" />)}
      {pl.o.map((p, i) => <OMark key={i} x={p[0]} y={p[1]} col={ch} />)}
    </>
  );
};

/* ================================================================ NIGHT ================================================================ */
const NT: Record<PackType, { light: string; seat: string[]; fill: number; towers: number; turf: string }> = {
  standard: { light: '#ffb347', seat: ['#7a6a5a', '#5a5060', '#a8947c'], fill: 0.18, towers: 2, turf: '#10263e' },
  premium: { light: '#ffd9a0', seat: ['#c89a64', '#e8eefc', '#8aa0c8', '#ffb347'], fill: 0.6, towers: 4, turf: '#0f2a44' },
  elite: { light: '#fff2dc', seat: ['#ffd9a0', '#fff', '#ffb347', '#c88a50'], fill: 1, towers: 4, turf: '#122a46' },
  perfect: { light: '#ffd75a', seat: ['#e0b545', '#fff4c8', '#c8a03a', '#fff'], fill: 1, towers: 4, turf: '#14233a' },
  holo: { light: '#fff', seat: RAINBOW, fill: 0.9, towers: 4, turf: '#0e2640' },
  exchange: { light: '#ffcf8a', seat: ['#ffb347'], fill: 1, towers: 4, turf: '#0e2c40' },
};
const CROWN = ['x...x...x', 'xx..x..xx', 'xxx.x.xxx', 'xxxxxxxxx', 'xxxxxxxxx'];
const Night = ({ type }: { type: PackType }) => {
  const t = NT[type];
  const r = rng(11 + TIERS.indexOf(type) * 7);
  const seats: Record<string, string> = {};
  const add = (x: number, y: number) => {
    if (r() > t.fill) return;
    const c = type === 'exchange' ? (x < 110 ? '#5aa8ff' : '#ffb347') : t.seat[Math.floor(r() * t.seat.length)];
    seats[c] = (seats[c] || '') + px(x, y, 3, 3);
  };
  for (let y = 40; y < 300; y += 5) {
    for (let x = 2; x < 32; x += 5) add(x, y);
    for (let x = 187; x < 218; x += 5) add(x, y);
  }
  for (let x = 36; x < 184; x += 5) add(x, 41);
  const gid = `nt-${type}`;
  const towers: Pt[] = [[20, 52], [200, 52], [20, 290], [200, 290]];
  const lit = t.towers === 2 ? [towers[0], towers[3]] : towers;
  return (
    <>
      <defs>
        <radialGradient id={`${gid}-g`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor={t.light} stopOpacity=".95" />
          <stop offset="1" stopColor={t.light} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${gid}-b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={t.light} stopOpacity=".4" />
          <stop offset="1" stopColor={t.light} stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* the pitch */}
      <rect x="34" y="56" width="152" height="228" fill="#050a14" />
      <rect x="34" y="56" width="152" height="228" fill={t.turf} opacity=".92" />
      {type === 'exchange' && (
        <>
          <rect x="34" y="56" width="76" height="228" fill="#3a78d0" opacity=".32" />
          <rect x="110" y="56" width="76" height="228" fill="#ffb347" opacity=".3" />
        </>
      )}
      {[80, 114, 148, 182, 216, 250].map((y) => <rect key={y} x="36" y={y} width="148" height="17" fill="rgb(255 255 255 / .07)" />)}
      <rect x="36" y="58" width="148" height="224" fill="none" stroke="rgb(255 255 255 / .7)" strokeWidth="1.8" />
      {[80, 114, 148, 182, 216, 250, 282].map((y) => <rect key={y} x="36" y={y} width="148" height="1.2" fill="rgb(255 255 255 / .3)" />)}
      <path d={ring(110, 170, 24, 21, 3)} fill="rgb(255 255 255 / .35)" />
      {Object.keys(seats).map((c) => <path key={c} d={seats[c]} fill={c} opacity=".92" />)}
      {/* signature per night */}
      {type === 'standard' && (
        <>
          {/* the band and the cheer squad on the home sideline */}
          <path d={Array.from({ length: 4 }, (_, j) => Array.from({ length: 6 }, (_, i) => px(40 + i * 5, 100 + j * 5, 3, 3)).join('')).join('')} fill="#d83a3a" />
          <path d={Array.from({ length: 6 }, (_, i) => px(150 + i * 5, 266, 3, 3) + px(150 + i * 5, 271, 3, 3)).join('')} fill="#fff" opacity=".85" />
          <path d="M3 42h30M187 42h30" stroke="#d83a3a" strokeWidth="2" />
        </>
      )}
      {type === 'premium' && (
        <>
          <path d="M20 52L110 170M200 52L110 170M20 290L110 170M200 290L110 170" stroke="rgb(255 255 255 / .35)" strokeWidth="1" />
          <rect x="106" y="166" width="8" height="8" fill="#fff" />
          <rect x="108" y="168" width="4" height="4" fill="#3a78d0" />
        </>
      )}
      {type === 'elite' && (
        <>
          {/* a tifo banner across the home stand */}
          <rect x="2" y="88" width="31" height="164" fill="#6a2ad0" />
          <path d={Array.from({ length: 33 }, (_, i) => px(2, 88 + i * 5, 31, 2)).join('')} fill="#8a4ae0" />
          <Spr g={CROWN} x={4} y={150} c={3.2} m={{ x: '#fff' }} />
          <rect x="2" y="88" width="31" height="164" fill="none" stroke="#fff" strokeWidth="1.4" />
          <path d="M187 88h31v164h-31z" fill="#ff6ad5" opacity=".18" />
        </>
      )}
      {type === 'perfect' && (
        <>
          {[[44, 84, '#f2c25a'], [176, 96, '#fff'], [60, 236, '#fff'], [166, 232, '#f2c25a']].map((b, i) => (
            <g key={i} className={i % 2 ? 'pr-tw' : 'pr-tw2'}>
              {Array.from({ length: 12 }, (_, k) => {
                const a = (k / 12) * Math.PI * 2;
                return [9, 15, 21].map((rr, j) => <rect key={`${k}${j}`} x={Math.round(Number(b[0]) + Math.cos(a) * rr)} y={Math.round(Number(b[1]) + Math.sin(a) * rr)} width="3" height="3" fill={j === 1 ? String(b[2]) : '#fff4c8'} />);
              })}
            </g>
          ))}
          <g>
            {Array.from({ length: 46 }, (_, i) => {
              const q = rng(5 + i);
              return <rect key={i} x={38 + Math.floor(q() * 144)} y={62 + Math.floor(q() * 215)} width={i % 3 ? 2 : 3} height={i % 3 ? 4 : 3} fill={['#f2c25a', '#fff', '#d83a3a'][i % 3]} />;
            })}
          </g>
        </>
      )}
      {type === 'holo' &&
        lit.map((p, i) =>
          Array.from({ length: 4 }, (_, k) => {
            const dx = p[0] < 110 ? 1 : -1;
            const dy = p[1] < 170 ? 1 : -1;
            const ex = p[0] + dx * 170;
            const ey = p[1] + dy * (40 + k * 60);
            return <path key={`${i}${k}`} d={`M${p[0]} ${p[1]}L${ex} ${ey}`} stroke={RAINBOW[(i + k) % 5]} strokeWidth="2.2" opacity=".85" />;
          }),
        )}
      {type === 'exchange' && <path d="M110 40v258" stroke="#fff" strokeWidth="2.4" strokeDasharray="5 4" opacity=".9" />}
      {/* light cones and towers */}
      {type !== 'holo' &&
        lit.map((p, i) => {
          const dx = p[0] < 110 ? 1 : -1;
          const dy = p[1] < 170 ? 1 : -1;
          return <polygon key={i} points={`${p[0]},${p[1]} ${p[0] + dx * 150},${p[1] + dy * 50} ${p[0] + dx * 50},${p[1] + dy * 180}`} fill={`url(#${gid}-b)`} />;
        })}
      {lit.map((p, i) => (
        <g key={i}>
          <circle cx={p[0]} cy={p[1]} r="15" fill={`url(#${gid}-g)`} />
          <path d={px(p[0] - 6, p[1] - 4, 12, 3) + px(p[0] - 6, p[1] + 1, 12, 3)} fill="#fff" />
        </g>
      ))}
      {type === 'elite' && (
        <>
          <g className="pr-tw">{[[190, 90], [204, 140], [196, 200], [10, 70], [24, 260]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h6m-3 -3v6`} stroke="#fff" strokeWidth="2" />)}</g>
          <g className="pr-tw2">{[[200, 110], [190, 170], [200, 236], [18, 120], [8, 280]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h6m-3 -3v6`} stroke="#ffc4ee" strokeWidth="2" />)}</g>
        </>
      )}
      <Plate />
    </>
  );
};

/* ================================================================ FAN CAM ================================================================ */
const HEAD = ['..hhh..', '.hhhhh.', '.seses.', '.sssss.', '..bbb..', '.bbbbb.', 'bbbbbbb'];
const ARMS = ['s.hhh.s', 'shhhhhs', 's.sss.s', 'sbbbbbs', '.bbbbb.', 'bbbbbbb', 'bbbbbbb'];
const DANCER = ['s.hhh.s', 's.sss.s', 'ssbbbss', '..bbb..', '..b.b..', '..b.b..', '.bb.bb.'];
const HEART = ['.hh.hh.', 'hhhhhhh', 'hhhhhhh', '.hhhhh.', '..hhh..', '...h...'];
const LB: Record<PackType, { shirts: string[]; hair: string[]; skin: string; gap: number; cam: string; tint: string }> = {
  standard: { shirts: ['#7a8cb8', '#c08a6a', '#6aa88a', '#d8d0b0'], hair: ['#2a1c14', '#8a5a2a'], skin: '#e0b090', gap: 0.35, cam: '#9ad8ff', tint: 'rgb(10 30 90 / .22)' },
  premium: { shirts: ['#f080aa', '#ffb0cc', '#fff', '#ff6a8a'], hair: ['#2a1c14', '#8a3a2a'], skin: '#f0c0a0', gap: 0.12, cam: '#ff4fb8', tint: 'rgb(90 8 70 / .24)' },
  elite: { shirts: ['#b16aff', '#ff6ad5', '#6ad5ff', '#ffd36a'], hair: ['#fff', '#2a1c14'], skin: '#e8b898', gap: 0.1, cam: '#b66aff', tint: 'rgb(40 10 110 / .26)' },
  perfect: { shirts: ['#f2c25a', '#fff4c8', '#d83a3a', '#fff'], hair: ['#2a1c14', '#e0b545'], skin: '#e8b898', gap: 0.05, cam: '#ffe28a', tint: 'rgb(30 20 80 / .28)' },
  holo: { shirts: RAINBOW, hair: ['#fff', '#ffd36a'], skin: '#f0c8a8', gap: 0.1, cam: '#fff', tint: 'rgb(20 10 90 / .26)' },
  exchange: { shirts: ['#3aa870', '#e6be50'], hair: ['#2a1c14', '#fff'], skin: '#e8b898', gap: 0.05, cam: '#6affd8', tint: 'rgb(0 40 90 / .26)' },
};
const FanCam = ({ type }: { type: PackType }) => {
  const t = LB[type];
  const r = rng(3 + TIERS.indexOf(type) * 13);
  const arms = type === 'perfect' || type === 'elite';
  const g: Record<string, string> = {};
  const add = (k: string, d: string) => (g[k] = (g[k] || '') + d);
  const cell = 2.2;
  for (let row = 0; row < 14; row++) {
    for (let col = 0; col < 12; col++) {
      if (r() < t.gap) continue;
      const x = col * 20 + (row % 2 ? 10 : 0) - 6;
      const y = 44 + row * 19;
      const shirt = type === 'exchange' ? t.shirts[x < 104 ? 0 : 1] : t.shirts[Math.floor(r() * t.shirts.length)];
      const hair = t.hair[Math.floor(r() * t.hair.length)];
      const sk = arms && r() > 0.5 ? ARMS : HEAD;
      sk.forEach((rowS, j) => {
        for (let i = 0; i < rowS.length; i++) {
          const k = rowS[i];
          if (k === '.') continue;
          add(k === 'h' ? hair : k === 's' ? t.skin : k === 'e' ? '#1a1018' : shirt, px(+(x + i * cell).toFixed(1), +(y + j * cell).toFixed(1), cell, cell));
        }
      });
    }
  }
  const gid = `fc-${type}`;
  return (
    <>
      <defs>
        <radialGradient id={`${gid}-v`} cx="50%" cy="50%" r="64%">
          <stop offset="0" stopColor="#000" stopOpacity=".7" />
          <stop offset=".5" stopColor="#000" stopOpacity=".42" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${gid}-sw`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1f9a5a" /><stop offset=".49" stopColor="#1f9a5a" /><stop offset=".51" stopColor="#f2c25a" /><stop offset="1" stopColor="#f2c25a" />
        </linearGradient>
        <pattern id="fc-scan" width="4" height="4" patternUnits="userSpaceOnUse"><rect y="2" width="4" height="1" fill="#000" opacity=".14" /></pattern>
      </defs>
      {Object.keys(g).map((c) => <path key={c} d={g[c]} fill={c} />)}
      <rect x="0" y="0" width="220" height="340" fill={t.tint} />
      {type === 'exchange' && <rect x="0" y="36" width="220" height="268" fill={`url(#${gid}-sw)`} opacity=".5" />}
      <rect x="0" y="0" width="220" height="340" fill={`url(#${gid}-v)`} />
      {/* signature per cam */}
      {type === 'standard' && (
        <>
          <path d="M30 120v14" stroke="#c8a070" strokeWidth="3" />
          <rect x="6" y="96" width="52" height="26" fill="#f4efdc" stroke="#2a2a30" strokeWidth="1.6" />
          <Bits s="HI MOM" x={11} y={104} c={2} fill="#d83a3a" />
        </>
      )}
      {type === 'premium' && (
        <>
          <path d="M110 276C20 214 22 96 68 84q28-4 42 28 14-32 42-28c46 12 44 130-42 192z" fill="none" stroke="#ff9ac0" strokeWidth="5" opacity=".8" />
          <rect x="150" y="84" width="62" height="56" fill="#2a0a1c" opacity=".85" />
          <Spr g={HEAD} x={154} y={104} c={3.4} m={{ h: '#3a2018', s: '#f0c0a0', e: '#1a1018', b: '#ff6a8a' }} />
          <Spr g={HEAD} x={180} y={104} c={3.4} m={{ h: '#d8a030', s: '#f0c0a0', e: '#1a1018', b: '#fff' }} />
          <Spr g={HEART} x={171} y={90} c={2.2} m={{ h: '#ff4a7a' }} />
          <Spr g={HEART} x={18} y={236} c={2.5} m={{ h: '#fff' }} />
        </>
      )}
      {type === 'elite' && (
        <>
          <Spr g={DANCER} x={8} y={92} c={4.4} m={{ h: '#fff', s: '#e8b898', b: '#ff6ad5' }} />
          <Spr g={DANCER} x={180} y={96} c={4.4} m={{ h: '#2a1c14', s: '#e8b898', b: '#6ad5ff' }} />
          <path d="M44 100q8 12 0 26M50 96q12 16 0 34M170 104q-8 12 0 26M164 100q-12 16 0 34M6 140h14M6 150h20M200 150h14M194 160h20" stroke="#fff" strokeWidth="2.2" fill="none" opacity=".85" />
          <g className="pr-tw">{[[60, 70], [150, 76], [196, 70], [26, 200]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h9m-4.5 -4.5v9`} stroke="#fff" strokeWidth="1.8" />)}</g>
          <g className="pr-tw2">{[[40, 220], [172, 214], [100, 70]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h9m-4.5 -4.5v9`} stroke="#ffc4ee" strokeWidth="1.8" />)}</g>
        </>
      )}
      {type === 'perfect' && (
        <>
          <circle cx="110" cy="118" r="60" fill="#f2c25a" opacity=".2" />
          <Spr g={DANCER} x={14} y={88} c={5} m={{ h: '#2a1c14', s: '#e8b898', b: '#f2c25a' }} />
          <Spr g={DANCER} x={170} y={88} c={5} m={{ h: '#e0b545', s: '#e8b898', b: '#d83a3a' }} />
          {Array.from({ length: 50 }, (_, i) => {
            const q = rng(100 + i);
            return <rect key={i} x={Math.floor(q() * 212)} y={40 + Math.floor(q() * 258)} width={i % 2 ? 3 : 2} height={i % 2 ? 2 : 4} fill={['#f2c25a', '#fff', '#e0b545', '#d83a3a'][i % 4]} />;
          })}
        </>
      )}
      {type === 'holo' && (
        <>
          <polygon points="130,46 196,300 140,300" fill="#ff6ad5" opacity=".18" />
          <polygon points="92,46 20,300 70,300" fill="#6ad5ff" opacity=".18" />
          <polygon points="110,46 170,300 110,300" fill="#ffd36a" opacity=".14" />
          <path d="M184 42v26" stroke="#fff" strokeWidth="1.4" />
          <path d={ring(184, 84, 16, 0, 4)} fill="#c8d0e8" />
          {Array.from({ length: 24 }, (_, i) => px(172 + (i % 6) * 4 + 0, 68 + Math.floor(i / 6) * 4, 3, 3)).map((d, i) => <path key={i} d={d} fill={i % 3 ? '#fff' : '#8a96b8'} opacity=".8" />)}
          <path d={ring(184, 84, 16, 14, 2)} fill="#fff" opacity=".8" />
          <g className="pr-tw">{[[160, 64], [212, 96], [150, 108], [196, 120]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h8m-4 -4v8`} stroke="#fff" strokeWidth="2" />)}</g>
          <g className="pr-tw2">{[[170, 124], [204, 70], [40, 120]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1]}h8m-4 -4v8`} stroke="#ffd36a" strokeWidth="2" />)}</g>
        </>
      )}
      {type === 'exchange' && (
        <>
          <path d="M110 40v260" stroke="#fff" strokeWidth="2.4" strokeDasharray="4 4" />
          {[[4, '#1f9a5a', '#fff'], [204, '#f2c25a', '#17171d']].map((s, i) => (
            <g key={i}>
              {Array.from({ length: 12 }, (_, k) => <rect key={k} x={Number(s[0])} y={62 + k * 14} width="12" height="7" fill={k % 2 ? String(s[2]) : String(s[1])} />)}
              <path d={Array.from({ length: 4 }, (_, k) => px(Number(s[0]) + k * 3, 230, 2, 8)).join('')} fill={String(s[1])} />
            </g>
          ))}
          <path d="M92 136h36v-10l16 14-16 14v-10H92zM128 196H92v-10l-16 14 16 14v-10h36z" fill="#fff" opacity=".85" />
        </>
      )}
      <path d="M12 44h14M12 44v14M208 44h-14M208 44v14M12 298h14M12 298v-14M208 298h-14M208 298v-14" stroke={t.cam} strokeWidth="2.4" fill="none" />
      <circle className="pr-tw" cx="22" cy="51" r="3" fill="#ff3a3a" />
      <Bits s="REC" x={29} y={46} c={2} fill={t.cam} />
      <Bits s={`CAM ${TIERS.indexOf(type) + 1}`} x={206} y={46} c={2} fill={t.cam} anchor="end" />
      <rect x="0" y="0" width="220" height="340" fill="url(#fc-scan)" />
      <Plate />
    </>
  );
};

/* ================================================================ MARQUEE ================================================================ */
const MQ: Record<PackType, { edge: string; bulb: string[]; head: string; cols: boolean; chase: number }> = {
  standard: { edge: '#c9a24a', bulb: ['#ffd68a'], head: 'MATINEE', cols: false, chase: 2 },
  premium: { edge: '#e6e0c8', bulb: ['#ffd68a', '#fff2d6'], head: 'NOW SHOWING', cols: true, chase: 3 },
  elite: { edge: '#e8b49a', bulb: ['#ffd68a', '#ffb0c8'], head: 'PREMIERE', cols: true, chase: 4 },
  perfect: { edge: '#ffd75a', bulb: ['#ffd75a', '#fff4c8'], head: 'GRAND FINALE', cols: true, chase: 2 },
  holo: { edge: '#ead7a0', bulb: RAINBOW, head: 'PRISM NIGHT', cols: true, chase: 5 },
  exchange: { edge: '#a8b88a', bulb: ['#ffb347', '#8ff5bd'], head: 'DOUBLE FEATURE', cols: true, chase: 2 },
};
const Marquee = ({ type }: { type: PackType }) => {
  const t = MQ[type];
  const bulbs: ReactNode[] = [];
  let n = 0;
  const put = (x: number, y: number, k: number, big: boolean) => {
    const i = n++;
    const col = t.bulb[i % t.bulb.length];
    bulbs.push(
      <g key={i} className={k % t.chase < t.chase / 2 ? 'pr-tw' : 'pr-tw2'}>
        <circle cx={x} cy={y} r={big ? 5.4 : 4.6} fill={col} opacity=".3" />
        <circle cx={x} cy={y} r={big ? 3.2 : 2.6} fill={col} />
        <circle cx={x - 0.9} cy={y - 0.9} r="1.1" fill="#fff" />
      </g>,
    );
  };
  const sp = 13.4;
  for (let x = 10, k = 0; x <= 210.1; x += sp, k++) { put(x, 44, k, true); put(x, 298, k, true); }
  for (let y = 44 + sp, k = 1; y < 297; y += sp, k++) { put(10, y, k, true); put(210, y, k, true); }
  if (t.cols) for (let y = 70, k = 0; y < 262; y += 16, k++) { put(23, y, k + 1, false); put(197, y, k + 1, false); }
  const TICKET = (x: number, y: number, rot: number, key: string) => (
    <g key={key} transform={`rotate(${rot} ${x + 24} ${y + 10})`}>
      <path d={`M${x} ${y}h48v7a3 3 0 0 0 0 6v7h-48v-7a3 3 0 0 0 0-6z`} fill="#f4e6b8" />
      <path d={`M${x + 36} ${y}v20`} stroke="#8a5a1a" strokeWidth="1" strokeDasharray="2 2" />
      <Bits s="ADMIT" x={x + 4} y={y + 3} c={1.6} fill="#7a1c1c" />
      <Bits s="ONE" x={x + 6} y={y + 12} c={1.6} fill="#7a1c1c" />
    </g>
  );
  return (
    <>
      <rect x="5" y="40" width="210" height="262" fill="none" stroke={t.edge} strokeWidth="2" />
      {/* signature show per pack */}
      {type === 'standard' && TICKET(154, 92, -8, 't')}
      {type === 'premium' && (
        <g fill="#fff" opacity=".9">
          <path d="M34 110h26v-8l16 14-16 14v-8H34z" />
          <path d="M186 110h-26v-8l-16 14 16 14v-8h26z" />
        </g>
      )}
      {type === 'elite' && (
        <>
          <polygon points="40,300 72,300 150,40 118,40" fill="#fff" opacity=".12" />
          <polygon points="180,300 148,300 70,40 102,40" fill="#fff" opacity=".12" />
          <path d="M60 296h100l12 -14h-124z" fill="#b01c2a" />
          <path d="M36 296v-24M184 296v-24" stroke="#e0b545" strokeWidth="3" />
          <rect x="33" y="268" width="6" height="5" fill="#e0b545" /><rect x="181" y="268" width="6" height="5" fill="#e0b545" />
          <path d="M38 274q36 10 72 0t72 0" stroke="#b01c2a" strokeWidth="2.6" fill="none" />
        </>
      )}
      {type === 'perfect' && (
        <>
          <g>
            {Array.from({ length: 16 }, (_, i) => {
              const a = (i / 16) * Math.PI * 2;
              return <polygon key={i} points={`110,120 ${(110 + Math.cos(a - 0.09) * 170).toFixed(0)},${(120 + Math.sin(a - 0.09) * 170).toFixed(0)} ${(110 + Math.cos(a + 0.09) * 170).toFixed(0)},${(120 + Math.sin(a + 0.09) * 170).toFixed(0)}`} fill="#e0b545" opacity=".22" />;
            })}
          </g>
          {STAR(110, 120, 64, 'rgb(224 181 69 / .3)')}
          <path d="M14 46q20 80 4 200M206 46q-20 80-4 200" stroke="#7a1c1c" strokeWidth="9" fill="none" opacity=".85" />
        </>
      )}
      {type === 'holo' && (
        <>
          <polygon points="14,100 36,66 58,100" fill="rgb(255 255 255 / .25)" stroke="#fff" strokeWidth="1.8" />
          <path d="M0 92L28 86" stroke="#fff" strokeWidth="2" />
          {RAINBOW.map((c, i) => <path key={i} d={`M52 94L218 ${52 + i * 18}`} stroke={c} strokeWidth="5" opacity=".38" />)}
          {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={-20 + i * 50} y="40" width="26" height="262" fill={RAINBOW[i]} opacity=".1" transform="skewX(-12)" />)}
        </>
      )}
      {type === 'exchange' && (
        <>
          {TICKET(152, 84, -6, 'a')}
          {TICKET(156, 104, 4, 'b')}
          <path d="M60 120h92v-10l20 14-20 14v-10H60zM160 232H68v-10l-20 14 20 14v-10h92z" fill={t.edge} opacity=".25" />
          <path d="M14 110v100" stroke={t.edge} strokeWidth="2" opacity=".5" />
        </>
      )}
      {bulbs}
      <Bits s={t.head} x={110} y={47} c={2} fill={t.edge} anchor="middle" />
      {(type === 'elite' || type === 'perfect' || type === 'holo') &&
        [[22, 80], [198, 80]].map((p, i) => <path key={i} d={`M${p[0]} ${p[1] - 9}l2.4 6.6 6.6 2.4-6.6 2.4-2.4 6.6-2.4-6.6-6.6-2.4 6.6-2.4z`} fill={type === 'holo' ? RAINBOW[i] : t.edge} />)}
      <Plate x={28} y={262} w={164} h={34} o={0.5} />
    </>
  );
};

const ART: Record<MockSkin, (p: { type: PackType }) => ReactNode> = { playbook: Playbook, night: Night, fancam: FanCam, marquee: Marquee };
export const SkinArt = memo(({ skin, type }: { skin: MockSkin; type: PackType }) => {
  const Art = ART[skin];
  return (
    <svg className="pr-skart" viewBox="0 0 220 340" aria-hidden="true">
      <Art type={type} />
    </svg>
  );
});
SkinArt.displayName = 'SkinArt';
