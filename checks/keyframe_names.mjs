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
  const css = readFileSync(f, 'utf8');
  const re = /@keyframes\s+([\w-]+)\s*\{/g;
  let m;
  while ((m = re.exec(css))) {
    let i = re.lastIndex, depth = 1;
    while (depth && i < css.length) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; i++; }
    const body = css.slice(re.lastIndex, i - 1).replace(/\s+/g, '').replace(/var\(--[\w-]+,?/g, 'var(');
    const nested = /@media[^{]*\{[^}]*$/.test(css.slice(Math.max(0, m.index - 400), m.index));
    if (f.includes('screensaver') && nested) continue;
    (defs.get(m[1]) ?? defs.set(m[1], []).get(m[1])).push({ f, body });
  }
}
let bad = 0;
for (const [name, list] of defs) {
  if (new Set(list.map((d) => d.body)).size > 1) { bad++; console.error(`@keyframes ${name} differs in: ${[...new Set(list.map((d) => d.f))].join(', ')}`); }
}
if (bad) process.exit(1);
console.log(`ok ${defs.size} keyframe names, none colliding`);
