// Run: node --test web/tests
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

for (const f of ['core', 'defaults']) require(`../js/${f}.js`);
const { TWD } = globalThis;
const time = TWD.time;
time.setZone('America/New_York');

const NY = s => Date.parse(s);   // ISO strings with offsets

test('times are shown in the configured zone', () => {
  const t = NY('2027-07-04T21:05:00-04:00');
  assert.equal(time.clock(t, false), '9:05');
  assert.equal(time.clock(t, true), '21:05');
  assert.equal(time.hourLabel(t, false), '9 PM');
  assert.equal(time.dayKey(t), '2027-07-04');
  assert.equal(time.parts(t).weekday, 0);       // a Sunday
  assert.equal(time.hourLabel(NY('2027-07-04T00:30:00-04:00'), false), '12 AM');
});

test('when(): today, tomorrow, this week, later', () => {
  const now = NY('2027-01-15T09:00:00-05:00');   // Friday
  assert.equal(time.when(NY('2027-01-15T15:00:00-05:00'), now, false), '3 PM');
  assert.equal(time.when(NY('2027-01-15T15:30:00-05:00'), now, false), '3:30 PM');
  assert.equal(time.when(NY('2027-01-16T07:00:00-05:00'), now, false), 'tomorrow 7 AM');
  assert.equal(time.when(NY('2027-01-19T07:00:00-05:00'), now, true), 'Tue 07:00');
  assert.equal(time.when(NY('2027-02-02T07:00:00-05:00'), now, false), 'Feb 2');
});

test('time.at() finds a wall-clock time across DST', () => {
  const summer = NY('2027-07-04T12:00:00-04:00');
  assert.equal(time.at(summer, 15, 30), NY('2027-07-04T15:30:00-04:00'));
  const winter = NY('2027-01-04T12:00:00-05:00');
  assert.equal(time.at(winter, 8, 0), NY('2027-01-04T08:00:00-05:00'));
});

test('ago() and minutesUntil()', () => {
  const now = 1e12;
  assert.equal(time.ago(now - 30000, now), 'just now');
  assert.equal(time.ago(now - 5 * 60000, now), '5m ago');
  assert.equal(time.ago(now - 3 * 3600000, now), '3h ago');
  assert.equal(time.minutesUntil(now + 119000, now), 1);
  assert.equal(time.minutesUntil(now - 1000, now), -1);
});

test('config: defaults, overrides and free-form tables', () => {
  const cfg = TWD.config.load({
    subway: { stations: ['G19'], walk_minutes: { 'Steinway St': 4 }, direction_labels: { N: 'Astoria' } },
    keys: { 'Ctrl + C': 'next_page' },
    bogus: { x: 1 },
  }, '?style=hearth&effects=off');
  assert.deepEqual(cfg.subway.stations, ['G19']);
  assert.deepEqual(cfg.subway.walk_minutes, { 'Steinway St': 4 });
  assert.deepEqual(cfg.subway.direction_labels, { S: 'Manhattan', N: 'Astoria' });
  assert.equal(cfg.keys['ctrl+c'], 'next_page');
  assert.equal(cfg.keys.space, 'next_page');
  assert.equal(cfg.display.style, 'hearth');
  assert.equal(cfg.effects.mode, 'off');
  assert.equal(cfg.display.clock, '12h');
});

test('seeded random is repeatable', () => {
  const a = TWD.rng('autumn'), b = TWD.rng('autumn');
  const xs = [a.random(), a.random(), a.uniform(5, 6)];
  assert.deepEqual(xs, [b.random(), b.random(), b.uniform(5, 6)]);
  assert.ok(xs.every(x => x >= 0 && x < 6));
});
