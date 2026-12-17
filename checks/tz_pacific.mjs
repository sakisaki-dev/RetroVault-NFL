// Every date and time the site shows is Pacific, whatever zone the device is in (owner: "change everything to PST").
// Bundles src/utils/tz.ts and prints a fixed set of formatted values; run under several TZ settings the output must be identical.
//   node checks/tz_pacific.mjs            (runs itself under America/New_York, Asia/Tokyo, Europe/London, Pacific/Auckland, America/Los_Angeles)
import { execFileSync } from 'node:child_process';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[2] === '--print') {
  const t = await import(process.argv[3]);
  const L = [];
  const add = (k, v) => L.push(`${k} = ${v}`);
  const k1 = t.kickPT('2026-12-18', '20:15'); // Thu night, Eastern 8:15 pm
  add('kick 8:15pm ET', `${k1.ymd} dow${k1.dow} ${k1.timeZ}`);
  const k2 = t.kickPT('2026-11-29', '13:00');
  add('kick Sun 1pm ET (PST)', `${k2.ymd} dow${k2.dow} ${k2.timeZ}`);
  const k3 = t.kickPT('2026-09-13', '20:20'); // DST: PDT
  add('kick SNF in PDT', `${k3.ymd} dow${k3.dow} ${k3.timeZ}`);
  const k4 = t.kickPT('2026-12-18', '23:30'); // late ET kick still same PT day
  add('kick 11:30pm ET', `${k4.ymd} ${k4.timeZ}`);
  const k5 = t.kickPT('2026-12-19', '00:30'); // after midnight ET rolls back a day in PT
  add('kick 12:30am ET Sat', `${k5.ymd} dow${k5.dow} ${k5.timeZ}`);
  add('date-only', t.fmtYmd('2026-12-18', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }));
  add('date-only born', t.fmtYmd('1995-09-17', { month: 'long', day: 'numeric', year: 'numeric' }));
  const inst = Date.UTC(2026, 11, 19, 1, 20); // 5:20 PM PT Dec 18 = Dec 19 01:20 UTC
  add('instant day', t.ptDayKey(inst));
  add('instant fmt', t.fmtPT(inst, { weekday: 'long', month: 'long', day: 'numeric' }) + ' ' + t.fmtTimePT(inst));
  add('instant ptParts', JSON.stringify(t.ptParts(inst)));
  add('midnight in ms', t.msUntilPtMidnight(inst));
  add('summer day', t.ptDayKey(Date.UTC(2026, 6, 4, 6, 59)) + ' ' + t.ptDayKey(Date.UTC(2026, 6, 4, 7, 1)));
  add('winter day', t.ptDayKey(Date.UTC(2026, 11, 4, 7, 59)) + ' ' + t.ptDayKey(Date.UTC(2026, 11, 4, 8, 1)));
  add('bus 8:24 on Dec 18', t.fmtTimePT(t.ptInstant('2026-12-18', 8 * 60 + 24)));
  add('et hour of 8:15pm kick', t.etHour(k1.ms));
  console.log(L.join('\n'));
} else {
  const dir = mkdtempSync(join(tmpdir(), 'tzcheck-'));
  const out = join(dir, 'tz.mjs');
  await build({ entryPoints: [join(root, 'src/utils/tz.ts')], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  const zones = ['America/Los_Angeles', 'America/New_York', 'Asia/Tokyo', 'Europe/London', 'Pacific/Auckland'];
  const outs = zones.map((z) => execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--print', out], { env: { ...process.env, TZ: z }, encoding: 'utf8' }));
  const want = {
    'kick 8:15pm ET': '2026-12-18 dow5 5:15 PM PT',
    'kick Sun 1pm ET (PST)': '2026-11-29 dow0 10:00 AM PT',
    'kick SNF in PDT': '2026-09-13 dow0 5:20 PM PT',
    'kick 12:30am ET Sat': '2026-12-18 dow5 9:30 PM PT',
    'instant day': '2026-12-18',
    'summer day': '2026-07-03 2026-07-04',
    'winter day': '2026-12-03 2026-12-04',
  };
  let bad = 0;
  zones.forEach((z, i) => { if (outs[i] !== outs[0]) { bad++; console.log(`FAIL output under ${z} differs from ${zones[0]}`); } });
  const lines = Object.fromEntries(outs[0].trim().split('\n').map((l) => l.split(' = ')));
  for (const [k, v] of Object.entries(want)) if (lines[k] !== v) { bad++; console.log(`FAIL ${k}: got "${lines[k]}" want "${v}"`); }
  console.log(outs[0]);
  console.log(bad ? `\n${bad} FAILED` : `\nok: identical and Pacific under ${zones.join(', ')}`);
  process.exit(bad ? 1 : 0);
}
