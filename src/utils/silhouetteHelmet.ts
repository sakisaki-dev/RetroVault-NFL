/**
 * NFL edition HELMETED SILHOUETTE (gameKitPaint.ts runs it when a sprite job carries `helmet`; GameSprite `helmeted`):
 * a player with no sprite of his own is drawn as the silhouette (a real player's neutral body, his head the blacked-out
 * outline of a game face template). Helmeted, that head is taken off and the game's own helmet put on in its place: the
 * regular sheet's helmet (helmet.png, recoloured to the club by gameSpriteArt.ts helmetImage, the art Four Downs layered
 * on before). The sheet draws it at 3 screen pixels per pixel on a 20 x 20 grid, so it is read back at one pixel per
 * helmet pixel and set into the sprite at one sprite pixel each: the same grid and scale as the body, whole pixels at
 * every size. Its 13-pixel shell is the head's own width (the face templates' heads are 13 wide), so it sits where the
 * head was without widening the figure; its soft ground shadow (the translucent pixels) is left out.
 *
 * Every save pose faces out (only the arms and the ball move), so the front-view helmet fits the bust and every pose;
 * it is symmetric, so a mirrored figure wears the same one. No face is ever drawn: the facemask is the sheet's own.
 */

type Head = { cx: number; bottom: number; night: number };

/** The rows above the shoulder pads: the body template starts at row 27 for every pose (gameKitPaint.ts BODY_TOP). */
const NECK = 27;

/**
 * Takes the silhouette head off (in place): the opaque pixels above the shoulders joined to the middle of the head,
 * kept within its own columns, so an arm raised beside it (pose 3) stays. Returns its middle column and last row, or
 * null when there is no head there.
 */
export const removeHead = (px: Uint8ClampedArray, w: number, h: number): Head | null => {
  if (w < 48 || h < 40) return null;
  const at = (x: number, y: number) => (y * w + x) * 4;
  const solid = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < NECK && px[at(x, y) + 3] > 0;
  let seed: [number, number] | null = null;
  for (let d = 0; d < 8 && !seed; d++)
    for (const [x, y] of [[31 - d, 18], [32 + d, 18], [31, 18 - d], [31, 18 + d]] as [number, number][])
      if (solid(x, y)) {
        seed = [x, y];
        break;
      }
  if (!seed) return null;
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
    px[i + 3] = 0;
  }
  // the silhouette's shadow colour (the head's fill), which also blacked out his neck below it
  const night = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  return { cx: (lo + hi) / 2, bottom, night };
};

/**
 * Sets the helmet (`hp`: the sheet helmet read back at one pixel per helmet pixel, `hw` x `hh`) into the sprite: its
 * solid pixels only (the ground shadow is translucent), centred on the head's middle column, its chin bar on the row
 * below the head's last one, over the top of the neck. The rest of the blacked-out neck between the shoulder pads (the
 * shadow colour, and the dark warm outline the donor's skin had) becomes the jersey's own shade: a neckline in shadow,
 * so no black neck shows under the facemask.
 */
export const placeHelmet = (px: Uint8ClampedArray, w: number, h: number, hp: Uint8ClampedArray, hw: number, hh: number, head: Head) => {
  let lo = hw;
  let hi = -1;
  let bottom = -1;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++)
      if (hp[(y * hw + x) * 4 + 3] === 255) {
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
        bottom = Math.max(bottom, y);
      }
  if (hi < 0) return;
  const dx = Math.round(head.cx - (lo + hi) / 2);
  const dy = head.bottom + 1 - bottom;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      const s = (y * hw + x) * 4;
      if (hp[s + 3] !== 255) continue;
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || tx >= w || ty < 0 || ty >= h) continue;
      const t = (ty * w + tx) * 4;
      px[t] = hp[s];
      px[t + 1] = hp[s + 1];
      px[t + 2] = hp[s + 2];
      px[t + 3] = 255;
    }
  // the neckline: rows below the helmet, between the pads
  const at = (x: number, y: number) => (y * w + x) * 4;
  const votes = new Map<number, number>();
  for (let y = 36; y < 40; y++)
    for (let x = 26; x < 38; x++) {
      const i = at(x, y);
      if (px[i + 3] === 255) votes.set((px[i] << 16) | (px[i + 1] << 8) | px[i + 2], (votes.get((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]) ?? 0) + 1);
    }
  const jk = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
  if (jk === undefined) return;
  const shade = [((jk >> 16) & 255) * 0.55, ((jk >> 8) & 255) * 0.55, (jk & 255) * 0.55].map(Math.round);
  const cx = Math.round(head.cx);
  for (let y = head.bottom + 1; y <= Math.min(h - 1, head.bottom + 3); y++)
    for (let x = cx - 5; x <= cx + 5; x++) {
      const i = at(x, y);
      if (x < 0 || x >= w || px[i + 3] !== 255) continue;
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      const k = (r << 16) | (g << 8) | b;
      const warmDark = r >= b && r + g + b < 120;
      if (k === head.night || warmDark) [px[i], px[i + 1], px[i + 2]] = shade;
    }
};

/** The sheet helmet (drawn at `cell` screen pixels per helmet pixel) read back at one pixel per helmet pixel. */
export const helmetPixels = (full: Uint8ClampedArray, fw: number, fh: number, cell = 3): { px: Uint8ClampedArray; w: number; h: number } => {
  const w = Math.floor(fw / cell);
  const h = Math.floor(fh / cell);
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * cell * fw + x * cell) * 4;
      px.set(full.subarray(s, s + 4), (y * w + x) * 4);
    }
  return { px, w, h };
};
