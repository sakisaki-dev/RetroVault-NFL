// Two @keyframes with one name collide site-wide (the last stylesheet loaded wins), so a page's animation silently
// becomes another page's: the search sheet once played Fantasy's 3px bob instead of its slide up (2026-12-05).
// Fails when a name is defined twice with different bodies (an identical copy, or one inside a media query, is fine).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : p.endsWith('.css') && files.push(p); });
walk('src');
// the screensaver redefines a few of its own keyframes inside media queries on purpose
files.splice(0, files.length, ...files.filter((f) => !f.includes('screensaver/scenes/eightScenes')));
const defs = new Map();
for (const f of files) {
  const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[{}]/g, ' '));
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  const found = [];
  let m;
  while ((m = re.exec(css))) {
    let i = re.lastIndex, depth = 1;
    while (depth && i < css.length) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
    const body = css.slice(re.lastIndex, i - 1).replace(/\s+/g, '').replace(/var\(--[\w-]+,?/g, 'var(');
    const before = css.slice(0, m.index);
    const nested = (before.match(/\{/g) ?? []).length > (before.match(/\}/g) ?? []).length;
    found.push({ name: m[1], body, nested });
  }
  // a copy inside an @media block beside a top-level one in the same file is a deliberate variant (phones, reduced
  // motion), not a collision; a name defined only inside media queries is still compared
  const top = new Set(found.filter((d) => !d.nested).map((d) => d.name));
  for (const d of found) {
    if (d.nested && (top.has(d.name) || f.includes('screensaver'))) continue;
    (defs.get(d.name) ?? defs.set(d.name, []).get(d.name)).push({ f, body: d.body });
  }
}
let bad = 0;
for (const [name, list] of defs) {
  if (new Set(list.map((d) => d.body)).size > 1) { bad++; console.error(`@keyframes ${name} differs in: ${[...new Set(list.map((d) => d.f))].join(', ')}`); }
}
if (bad) process.exit(1);
console.log(`ok ${defs.size} keyframe names, none colliding`);
