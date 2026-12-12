#!/usr/bin/env node
/**
 * The measured layout check for the NFL widget's large rotation and news screens, plus their PNG renders.
 *
 *   node scripts/nfl/widget_harness.mjs <outDir> rot-        # renders the screens (HTML) and their boxes (<id>.boxes.json)
 *   node scripts/nfl/widget_layout.mjs <outDir> [pngDir]      # checks every <id>.boxes.json; PNGs (2x) + contact.png
 *
 * Needs playwright-core with WebKit (not a dependency of the site): RV_PLAYWRIGHT=<folder holding node_modules/playwright-core>.
 * The widget script reports its surfaces (header bar, plates, scoreboard cells, steps, tickets, chips, paper), sprites
 * and pixel text (RV_BOX); system-font text is measured in WebKit from the rendered page. Rules (the owner's):
 *   - every text box sits inside a surface, with padding (3 pt on plates and bars, 1 pt in a cell or chip)
 *   - no text box overlaps a sprite box
 *   - no text within 8 pt of the widget's edge; no surface (other than the header bar and full-width bands) or sprite
 *     within 8 pt of the sides or the bottom
 * Exit code 1 when anything fails.
 */
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const OUT = resolve(process.argv[2] || 'node_modules/.tmp/nfl-widget-preview');
const PNG = process.argv[3] ? resolve(process.argv[3]) : null;
const req = createRequire(process.env.RV_PLAYWRIGHT ? join(resolve(process.env.RV_PLAYWRIGHT), 'x.js') : import.meta.url);
const { webkit } = req('playwright-core');

const LIM = { cell: 1, chip: 1, row: 2 };
const ids = readdirSync(OUT).filter((f) => f.endsWith('.boxes.json')).map((f) => f.slice(0, -11)).sort();
const browser = await webkit.launch();
const page = await (await browser.newContext({ viewport: { width: 500, height: 500 }, deviceScaleFactor: 2 })).newPage();
let fails = 0;
const shots = [];
for (const id of ids) {
  const meta = JSON.parse(readFileSync(join(OUT, id + '.boxes.json'), 'utf8'));
  await page.goto(pathToFileURL(join(OUT, id + '.html')).href);
  await page.waitForTimeout(150);
  const dom = await page.evaluate(() => {
    const wg = document.body.firstElementChild.firstElementChild;
    const W = wg.getBoundingClientRect();
    const root = wg.querySelector('svg');
    const out = [];
    root.querySelectorAll('foreignObject').forEach((fo) => {
      if (fo.closest('svg') !== root) return;
      const div = fo.firstElementChild;
      if (!div || !div.textContent.trim()) return;
      const r = document.createRange();
      r.selectNodeContents(div);
      const b = r.getBoundingClientRect();
      out.push({ kind: 'text', x: b.left - W.left, y: b.top - W.top, w: b.width, h: b.height, tag: div.textContent.trim().slice(0, 40), dom: true });
    });
    return out;
  });
  const boxes = meta.boxes.concat(dom);
  const texts = boxes.filter((b) => b.kind === 'text'), surf = boxes.filter((b) => b.kind === 'surface'), sprites = boxes.filter((b) => b.kind === 'sprite');
  const W = meta.w, H = meta.h;
  const probs = [];
  const f1 = (v) => v.toFixed(1);
  for (const t of texts) {
    // glyph boxes of system fonts carry the line's ascent and descent: trim to the ink (cap height ~ 70% of the box)
    const tb = t.dom ? { x: t.x, y: t.y + t.h * 0.18, w: t.w, h: t.h * 0.66 } : t;
    const edge = Math.min(tb.x, W - tb.x - tb.w, tb.y, H - tb.y - tb.h);
    if (edge < 8) probs.push(`edge ${f1(edge)} pt "${t.tag}"`);
    const cx = tb.x + tb.w / 2, cy = tb.y + tb.h / 2;
    const home = surf.filter((s) => cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
    if (!home) probs.push(`no surface under "${t.tag}"`);
    else {
      const pad = Math.min(tb.x - home.x, home.x + home.w - tb.x - tb.w, tb.y - home.y, home.y + home.h - tb.y - tb.h);
      const lim = LIM[home.tag] != null ? LIM[home.tag] : 3;
      if (pad < lim - 0.01) probs.push(`tight ${f1(pad)} pt "${t.tag}" in ${home.tag}`);
    }
    for (const s of sprites) if (tb.x < s.x + s.w && tb.x + tb.w > s.x && tb.y < s.y + s.h && tb.y + tb.h > s.y) probs.push(`over a sprite "${t.tag}"`);
  }
  for (const b of surf.concat(sprites)) {
    if (b.tag === 'header' || b.tag === 'band' || b.w >= W - 1) continue;
    const d = Math.min(b.x, W - b.x - b.w, H - b.y - b.h);
    if (d < 8 - 0.01) probs.push(`${b.kind === 'sprite' ? 'sprite' : b.tag} ${f1(d)} pt from the edge`);
  }
  const uniq = [...new Set(probs)];
  fails += uniq.length;
  console.log(`${uniq.length ? 'FAIL' : 'ok  '} ${id.padEnd(24)} ${texts.length} texts, ${surf.length} surfaces, ${sprites.length} sprites${uniq.length ? '\n       ' + uniq.join('\n       ') : ''}`);
  if (PNG) {
    mkdirSync(PNG, { recursive: true });
    const el = await page.$('body > div > div');
    const file = join(PNG, id + '.png');
    await el.screenshot({ path: file, omitBackground: true });
    shots.push([id, file]);
  }
}
if (PNG && shots.length) {
  const cells = shots.map(([id, f]) => `<figure style="margin:0;display:flex;flex-direction:column;align-items:center;gap:6px"><img src="${pathToFileURL(f).href}" style="width:364px"><figcaption style="font:600 12px -apple-system;color:#ccd">${id}</figcaption></figure>`).join('');
  writeFileSync(join(PNG, 'contact.html'), `<!doctype html><body style="margin:0;padding:16px;background:#0d0f1c;display:grid;grid-template-columns:repeat(4,364px);gap:18px">${cells}</body>`);
  const rows = Math.ceil(shots.length / 4);
  await page.setViewportSize({ width: 32 + 4 * 364 + 3 * 18, height: 32 + rows * 382 + rows * 24 + (rows - 1) * 18 });
  await page.goto(pathToFileURL(join(PNG, 'contact.html')).href);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(PNG, 'contact.png'), fullPage: true });
}
await browser.close();
console.log(`\n${ids.length} screens checked, ${fails} problems`);
process.exit(fails ? 1 : 0);
