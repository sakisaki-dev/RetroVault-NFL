#!/usr/bin/env node
/**
 * Tests the widget's NBA scoreboard normaliser and pickSlate (public/widgets/rv-nfl-widget.js, between the
 * <slate-logic> markers). Fixture: scripts/nfl/widget_fixtures/scoreboard_nba.json (ESPN's real NBA board, 2026-12-20).
 *   node scripts/nfl/widget_slate_test.mjs
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
process.env.TZ = 'America/Los_Angeles';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = readFileSync(join(ROOT, 'public/widgets/rv-nfl-widget.js'), 'utf8');
const block = /\/\/ <slate-logic>([\s\S]*?)\/\/ <\/slate-logic>/.exec(src)[1];
const NBA = JSON.parse(readFileSync(join(ROOT, 'scripts/nfl/widget_fixtures/scoreboard_nba.json'), 'utf8'));
const urls = [];
// the widget's getEvents, through its cache round trip (the cached list is JSON, so revive must restore Dates)
const getEvents = async (u, key, maxAge, norm, revive) => {
  urls.push(u);
  const l = JSON.parse(JSON.stringify(NBA.events.map(norm).filter(Boolean)));
  return revive ? l.map(revive) : l;
};
const arr = (x) => (Array.isArray(x) ? x : []);
const eNum = (x) => { const n = parseFloat(x); return isNaN(n) ? null : n; };
const { normNbaGame, loadNbaBoard, pickSlate, ptYmd } = new Function('getEvents', 'arr', 'eNum',
  block + '\nreturn { normNbaGame, loadNbaBoard, pickSlate, ptYmd };')(getEvents, arr, eNum);

const oblock = /\/\/ <odds-logic>([\s\S]*?)\/\/ <\/odds-logic>/.exec(src)[1];
const { mlProb, oddsFromSummary, oddsFromBoard } = new Function('arr', oblock + '\nreturn { mlProb, oddsFromSummary, oddsFromBoard };')(arr);
let n = 0;
const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const NOW = Date.parse('2026-12-20T21:00:00Z'); // 1 pm Pacific, Sunday
const nfl = (id, state, kickIso, home, away, hs = 0, as = 0) => ({ id, state, kick: Date.parse(kickIso), home: { abbr: home, score: hs }, away: { abbr: away, score: as } });

await t('Pacific date is the ESPN date, not UTC', () => {
  assert.equal(ptYmd(Date.parse('2026-12-21T03:00:00Z')), '20261220'); // 7 pm Pacific
  assert.equal(ptYmd(Date.parse('2026-12-20T07:59:00Z')), '20261219');
});
let games;
await t('loadNbaBoard asks for the Pacific day and normalises every event', async () => {
  games = await loadNbaBoard(0, NOW);
  assert.ok(urls[0].endsWith('basketball/nba/scoreboard?dates=20261220'));
  assert.equal(games.length, NBA.events.length);
});
await t('normalised shape', () => {
  const g = games[0];
  for (const s of [g.away, g.home]) {
    assert.ok(s.abbr && s.name && /^#[0-9a-f]{6}$/i.test(s.color) && typeof s.record === 'string' && typeof s.logoUrl === 'string');
  }
  assert.ok(['pre', 'in', 'post'].includes(g.state));
  assert.ok(g.kickoff instanceof Date && !isNaN(g.kickoff));
  assert.equal(typeof g.period, 'number');
  assert.equal(g.ot, g.period > 4);
  const live = games.find((x) => x.state === 'in'), pre = games.find((x) => x.state === 'pre');
  assert.ok(live.clock && live.home.score != null);
  assert.equal(pre.clock, '');
  assert.ok(games.some((x) => x.tv));
});
const nbaNow = Date.parse('2026-12-20T23:30:00Z');
await t('nba mode: no NFL game today, next NFL game for the footer', () => {
  const nflG = [nfl('a', 'post', '2026-12-14T01:15:00Z', 'MIN', 'CHI'), nfl('b', 'pre', '2026-12-22T01:15:00Z', 'DAL', 'PHI'), nfl('c', 'pre', '2026-12-28T01:15:00Z', 'KC', 'DEN')];
  const r = pickSlate(nflG, games, nbaNow, 'MIN');
  assert.equal(r.mode, 'nba');
  assert.equal(r.nfl.length, 0);
  assert.equal(r.nextNfl.id, 'b');
  assert.equal(r.nba.length, games.length);
  // live first, then upcoming by time
  const states = r.nba.map((g) => g.state).join('');
  assert.match(states, /^(in)+(pre)+$/);
  const pres = r.nba.filter((g) => g.state === 'pre').map((g) => +g.kickoff);
  assert.deepEqual(pres, pres.slice().sort((a, b) => a - b));
  // featured: the live game with the smallest margin
  const live = r.nba.filter((g) => g.state === 'in'), min = Math.min(...live.map((g) => Math.abs(g.home.score - g.away.score)));
  assert.equal(Math.abs(r.featured.home.score - r.featured.away.score), min);
  assert.equal(r.featured.state, 'in');
});
await t('nba mode: nothing live, featured is the next game', () => {
  const pre = games.filter((g) => g.state === 'pre');
  const r = pickSlate([], pre, Date.parse('2026-12-20T15:00:00Z'), null);
  assert.equal(r.mode, 'nba');
  assert.equal(r.featured, pre.slice().sort((a, b) => a.kickoff - b.kickoff)[0]);
  assert.equal(r.nextNfl, null);
});
await t('nfl+nba mode: exactly one NFL game today (Thursday night)', () => {
  const g = nfl('t', 'pre', '2026-12-26T01:15:00Z', 'LAR', 'SEA'); // 5:15 pm Pacific, Dec 25
  const r = pickSlate([g, nfl('later', 'pre', '2026-12-28T18:00:00Z', 'KC', 'DEN')], games, Date.parse('2026-12-25T20:00:00Z'), 'MIN');
  assert.equal(r.mode, 'nfl+nba');
  assert.equal(r.featured, g);
  assert.deepEqual(r.nfl, [g]);
  assert.equal(r.nextNfl.id, 'later');
  const live = pickSlate([nfl('x', 'in', '2026-12-20T18:00:00Z', 'MIN', 'GB', 7, 3)], games, NOW, 'MIN');
  assert.equal(live.mode, 'nfl+nba');
  assert.equal(live.nba.length, games.length);
});
await t('nfl mode: a busy slate, sorted, followed club featured', () => {
  const slate = [
    nfl('fin', 'post', '2026-12-20T18:00:00Z', 'NE', 'NYJ', 20, 10),
    nfl('pre2', 'pre', '2026-12-21T01:20:00Z', 'DAL', 'PHI'),
    nfl('close', 'in', '2026-12-20T18:00:00Z', 'KC', 'DEN', 17, 16),
    nfl('mine', 'pre', '2026-12-21T01:25:00Z', 'MIN', 'GB'),
    nfl('blow', 'in', '2026-12-20T18:00:00Z', 'BUF', 'MIA', 35, 3),
    nfl('pre1', 'pre', '2026-12-20T21:05:00Z', 'SF', 'SEA'),
  ];
  let r = pickSlate(slate, games, NOW, 'MIN');
  assert.equal(r.mode, 'nfl');
  assert.deepEqual(r.nfl.map((g) => g.id), ['close', 'blow', 'pre1', 'pre2', 'mine', 'fin']);
  assert.equal(r.nba.length, 0);
  assert.equal(r.featured.id, 'mine');
  r = pickSlate(slate, games, NOW, 'XXX');
  assert.equal(r.featured.id, 'close'); // no followed club: the closest live game
  r = pickSlate(slate.filter((g) => g.state !== 'in'), games, NOW, 'XXX');
  assert.equal(r.featured.id, 'pre1'); // nothing live: the next game
});
await t('a live NFL game from last night still counts as on', () => {
  const r = pickSlate([nfl('late', 'in', '2026-12-21T05:00:00Z', 'SEA', 'SF', 10, 7), nfl('l2', 'in', '2026-12-21T05:00:00Z', 'LV', 'LAC', 3, 6)], games, Date.parse('2026-12-21T08:00:00Z'), null);
  assert.equal(r.mode, 'nfl');
});
await t('odds: de-vigged moneyline, predictor fallback, scoreboard line, none', () => {
  assert.ok(Math.abs(mlProb(-150, 130) - 0.6 / (0.6 + 100 / 230)) < 1e-4);
  assert.ok(Math.abs(mlProb(-110, -110) - 0.5) < 1e-9);
  const pc = { pickcenter: [{ homeTeamOdds: { moneyLine: -200 }, awayTeamOdds: { moneyLine: 170 } }], predictor: { homeTeam: { gameProjection: '40' } } };
  assert.ok(oddsFromSummary(pc) > 0.6);
  assert.equal(oddsFromSummary({ predictor: { homeTeam: { gameProjection: '62.5' } } }), 0.625);
  assert.equal(oddsFromSummary({}), null);
  assert.ok(oddsFromBoard({ homeTeamOdds: { moneyLine: 120 }, awayTeamOdds: { moneyLine: -140 } }) < 0.5);
  assert.ok(oddsFromBoard({ moneyline: { home: { close: { odds: '-300' } }, away: { close: { odds: '+250' } } } }) > 0.7);
  assert.equal(oddsFromBoard(null), null);
});
console.log(`\n${n} tests passed`);
