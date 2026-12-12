/**
 * The site's sprite rules for the widget's pre-scaled sprites (scripts/widget_sprites.py runs this; no pixels here).
 * Reads on stdin {"index": <public/private-sprites/nfl/index.json>, "looks": <public/data/sprites.json>,
 * "jobs": [{"key": "POS:Name", "club": "Eagles", "action": "idle" | "celebrate"}]} and prints on stdout
 * {"palettes": {club: paletteFor(club)}, "picks": [{file, paint, pose, cx, foot, rows, cols} | null]}: exactly what
 * GameSprite.tsx draws as a figure (nflSpriteFor with his role pose and locked skin tone, bodyFor for his body) and
 * the kit table gameKitPaint.ts paints the neutral kit with.
 *
 * A pick whose file is another club's kit (paint "Vikings<Falcons": a quarterback the save drew as a Falcon, now a
 * Viking) can't be painted by the three-colour port in widget_sprites.py, so that script sends those files' pixels back
 * ({"pixels": [{file, w, h, rgba (base64), paint, number, numberClub}]}) and this prints {"pixels": [rgba]}: the site's
 * own kitPixels (repaint, then his real number), exactly what GameSprite.tsx draws.
 */
import { readFileSync } from 'node:fs';
import { NFL_TEAMS } from '@/utils/nflTeams';
import { kitPixels, paletteFor } from '@/utils/gameKitPaint';
import { nflSpriteFor, realNumberOf, registerRealNumbers, type NflSprites, type SpriteAction } from '@/utils/gameSprites';
import { setKitColors, setNumberTables, setSockTemplate, type KitColors } from '@/utils/kitColorTable';
import { bodyFor, rolePose } from '@/config/bodyTypes';

interface Job {
  key: string;
  club?: string;
  action?: SpriteAction;
}
type Look = { skin?: unknown; build?: unknown; height?: unknown };
interface PixelJob {
  file: string;
  w: number;
  h: number;
  rgba: string;
  paint?: string;
  number?: number;
  numberClub?: string;
}
const input = JSON.parse(readFileSync(0, 'utf8')) as {
  index: NflSprites & { kitColors?: KitColors; sockTemplate?: Record<string, string[]> };
  looks: Record<string, Look>;
  numbers?: Record<string, number>;
  jobs?: Job[];
  pixels?: PixelJob[];
};
const looks = input.looks ?? {};
// the kit tables and real numbers, as the site sets them when the sprite index and the league load
setKitColors(input.index.kitColors);
setNumberTables(input.index as Parameters<typeof setNumberTables>[0]);
setSockTemplate(input.index.sockTemplate);
registerRealNumbers(input.numbers);

if (input.pixels) {
  const out = input.pixels.map((j) => {
    const px = new Uint8ClampedArray(Buffer.from(j.rgba, 'base64'));
    kitPixels(px, j.w, j.h, j.file, j.paint, j.number, j.numberClub);
    return Buffer.from(px).toString('base64');
  });
  process.stdout.write(JSON.stringify({ pixels: out })); // no process.exit: it would cut a piped write short
}

const picks = (input.pixels ? [] : input.jobs ?? []).map(({ key, club, action = 'idle' }) => {
  const i = key.indexOf(':');
  const pos = key.slice(0, i);
  const name = key.slice(i + 1);
  const look = looks[name];
  const tone = typeof look?.skin === 'string' ? look.skin : undefined;
  const pick = nflSpriteFor(input.index, key, club, club, action, false, tone, rolePose(pos));
  if (!pick) return null;
  const body = bodyFor(key, look);
  return {
    file: pick.src.slice(pick.src.lastIndexOf('/') + 1),
    paint: pick.paint ?? null,
    number: pick.numberClub ? realNumberOf(key) ?? null : null,
    numberClub: pick.numberClub ?? null,
    pose: pick.pose,
    cx: pick.cx,
    foot: pick.foot,
    rows: body.rows,
    cols: body.cols,
  };
});

const palettes: Record<string, ReturnType<typeof paletteFor>> = {};
for (const t of [...NFL_TEAMS].sort((a, b) => a.name.localeCompare(b.name))) palettes[t.name] = paletteFor(t.name);
if (!input.pixels) process.stdout.write(JSON.stringify({ palettes, picks }));
