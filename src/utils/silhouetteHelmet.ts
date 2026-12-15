import { DEFAULT_HELMET, SHELL_DESIGNS, helmetFor, type Helmet } from '@/components/collection/art/sprite/helmets';
import { helmetWith, homeUniform, kitsOf } from '@/components/collection/art/sprite/uniforms';

/**
 * NFL edition HELMETED SILHOUETTE (gameKitPaint.ts runs it when a sprite job carries `helmet`; GameSprite `helmeted`):
 * a player with no sprite of his own is drawn as the silhouette (a real player's neutral body, his head the blacked-out
 * outline of a game face template). Helmeted, that head is taken off and a front-view helmet drawn in its place, on
 * the sprite's own 64 x 64 pixel grid: the club's shell, crown stripe and facemask, the face opening behind the bars
 * left in the silhouette's own shadow colour, so no face is ever invented (owner's rule).
 *
 * Every save pose faces out (the body template is front-on in all five poses; only the arms and the ball move), so one
 * front view fits every pose and the bust: the helmet is symmetric, so a mirrored figure wears the same one. The head
 * outline is found, not assumed: the opaque pixels above the shoulders (rows above 27) joined to the middle of the head,
 * which keeps a raised arm (pose 3) beside it. The helmet is centred on that head and stands on its last row, the row
 * above the shoulder pads, so it sits on the neck at every body roll (bodyTypes.ts reshapes afterwards, as a piece).
 *
 * Whole pixels only, no randomness: the same player, club and pose always give the same pixels.
 */

type RGB = [number, number, number];

/**
 * The helmet, 15 wide (centred on the head's middle column) x 17 rows (its last row on the head's last row, just above
 * the shoulders). O outline, H shell, l gloss, D shell in shade, N the face opening (shadow), M facemask.
 */
const FRONT = [
  '....OOOOOOO....',
  '..OOHHHHHHHOO..',
  '.OHHHHHHHHHHHO.',
  '.OHllHHHHHHHHO.',
  'OHHlHHHHHHHHHHO',
  'OHHHHHHHHHHHHHO',
  'OHHHHHHHHHHHHHO',
  'OHHHHHHHHHHHHHO',
  'OHHNNNNNNNNNHHO',
  'OHHNNNNNNNNNHHO',
  'ODHMMMMMMMMMHDO',
  'ODHNNNNMNNNNHDO',
  'ODHNNNNMNNNNHDO',
  'ODHMMMMMMMMMHDO',
  '.ODNNNNMNNNNDO.',
  '.ODDMMMMMMMDDO.',
  '..OO.MMMMM.OO..',
];
const HW = 15;
const HH = FRONT.length;
/** The crown stripe runs over these rows (the dome, down to the face opening) */
const STRIPE_ROWS = [1, 7] as const;
/** Shell designs (Bengals tiger stripes, Rams horn) from the 18-wide front view: drop its outer columns and one of the
 * middle pair, so it stays symmetric about the 15-wide shell's middle column */
const DESIGN_COLS = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16];
const DESIGN_TOP = 1;

/** A helmet spec ("Eagles", "Patriots|era", "Training") → the club's helmet as its kit wears it. */
export const helmetOf = (spec: string): Helmet => {
  const [club, era] = spec.split('|');
  if (!club || club === 'Training' || club === 'neutral') return DEFAULT_HELMET;
  const kit = era ? kitsOf(club).era ?? homeUniform(club) : homeUniform(club);
  return helmetWith(helmetFor(club), kit);
};

const lum = ([r, g, b]: RGB) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
const BLACK: RGB = [0, 0, 0];
const WHITE: RGB = [255, 255, 255];

/**
 * Takes the silhouette head off (in place) and draws the helmet in its place. `rgb` parses a CSS colour. Returns false
 * (pixels untouched) when no head is found above the shoulders.
 */
export const helmetize = (px: Uint8ClampedArray, w: number, h: number, hel: Helmet, rgb: (c: string) => RGB): boolean => {
  if (w < 48 || h < 40) return false;
  const NECK = 27;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const solid = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < NECK && px[at(x, y) + 3] > 0;
  // the head: opaque pixels above the shoulders joined to its middle, kept within its own columns (an arm raised beside it stays)
  let seed: [number, number] | null = null;
  for (let d = 0; d < 8 && !seed; d++)
    for (const [x, y] of [[31 - d, 18], [32 + d, 18], [31, 18 - d], [31, 18 + d]] as [number, number][]) if (solid(x, y)) { seed = [x, y]; break; }
  if (!seed) return false;
  const X0 = 22;
  const X1 = 41;
  const seen = new Uint8Array(w * NECK);
  const stack = [seed];
  const head: [number, number][] = [];
  seen[seed[1] * w + seed[0]] = 1;
  while (stack.length) {
    const [x, y] = stack.pop()!;
    head.push([x, y]);
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] as [number, number][]) {
      if (nx < X0 || nx > X1 || !solid(nx, ny) || seen[ny * w + nx]) continue;
      seen[ny * w + nx] = 1;
      stack.push([nx, ny]);
    }
  }
  let lo = w;
  let hi = -1;
  let bottom = -1;
  const votes = new Map<number, number>();
  for (const [x, y] of head) {
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
    bottom = Math.max(bottom, y);
    const i = at(x, y);
    const k = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    votes.set(k, (votes.get(k) ?? 0) + 1);
  }
  // the silhouette's own shadow colour (the head's fill), for the face behind the bars
  const nk = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const night: RGB = [(nk >> 16) & 255, (nk >> 8) & 255, nk & 255];
  for (const [x, y] of head) px[at(x, y) + 3] = 0;

  const shell = rgb(hel.shell);
  const dark = lum(shell) < 0.1;
  // a near-black shell keeps its edge with a lifted outline (else it melts into the shadow and the page)
  const C: Record<string, RGB> = {
    O: dark ? mix(shell, WHITE, 0.3) : mix(shell, BLACK, 0.55),
    H: shell,
    l: mix(shell, WHITE, dark ? 0.3 : 0.5),
    D: dark ? mix(shell, WHITE, 0.12) : mix(shell, BLACK, 0.22),
    N: night,
    // a near-black facemask is drawn in graphite (helmets.ts cageColour): the bars must read over the shadow
    M: lum(rgb(hel.mask)) < 0.12 ? [74, 79, 88] : rgb(hel.mask),
  };
  const left = Math.round((lo + hi) / 2) - (HW - 1) / 2;
  const top = bottom - (HH - 1);
  const cells = FRONT.map((r) => [...r]);
  // crown stripes down the middle of the dome, on shell cells only
  const mid = (HW - 1) / 2;
  const stripe: Array<[number, RGB]> =
    hel.stripe === 'single' ? [[mid, rgb(hel.stripes[0])]]
    : hel.stripe === 'double' ? [[mid - 1, rgb(hel.stripes[0])], [mid + 1, rgb(hel.stripes[0])]]
    : hel.stripe === 'triple' ? [[mid - 1, rgb(hel.stripes[1])], [mid, rgb(hel.stripes[0])], [mid + 1, rgb(hel.stripes[1])]]
    : [];
  const over = new Map<number, RGB>();
  const isShell = (ch: string | undefined) => ch === 'H' || ch === 'l' || ch === 'D';
  for (let j = STRIPE_ROWS[0]; j <= STRIPE_ROWS[1]; j++) for (const [i, c] of stripe) if (isShell(cells[j][i])) over.set(j * HW + i, c);
  if (hel.pattern) {
    const design = SHELL_DESIGNS[hel.pattern].front;
    const c = rgb(hel.colors[0] ?? hel.mask);
    design.forEach((row, j) => DESIGN_COLS.forEach((sx, i) => row[sx] === '1' && isShell(cells[DESIGN_TOP + j]?.[i]) && over.set((DESIGN_TOP + j) * HW + i, c)));
  }
  for (let j = 0; j < HH; j++)
    for (let i = 0; i < HW; i++) {
      const ch = cells[j][i];
      const x = left + i;
      const y = top + j;
      if (ch === '.' || x < 0 || x >= w || y < 0 || y >= h) continue;
      const c = over.get(j * HW + i) ?? C[ch];
      const k = at(x, y);
      [px[k], px[k + 1], px[k + 2], px[k + 3]] = [c[0], c[1], c[2], 255];
    }
  return true;
};
