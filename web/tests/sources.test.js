// Run: node --test web/tests
// The fixtures were encoded with Google's gtfs-realtime-bindings, so the
// decoder is checked against the reference encoder.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

for (const f of ['core', 'defaults', 'data-subway', 'gtfsrt', 'sources', 'mock']) require(`../js/${f}.js`);
const { TWD } = globalThis;
const S = TWD.sources;
TWD.time.setZone('America/New_York');

const T0 = 1800000000 * 1000;                  // the fixtures' "now"
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name));
const OURS = ['G19', 'R05'];                   // Steinway St, Broadway (Astoria)

test('resolves station names to ids, nearest wins for shared names', () => {
  assert.deepEqual(S.resolveStations(['Steinway St', 'Broadway'], [40.7621, -73.9319]), OURS);
  assert.deepEqual(S.resolveStations(['G19']), ['G19']);
  assert.throws(() => S.resolveStations(['Nowhere Av']), /No subway station/);
  assert.throws(() => S.resolveStations(['Broadway']), /matches several stations/);
});

test('only the feeds for lines at our stations are fetched', () => {
  const feeds = S.feedsFor(OURS);
  assert.ok(feeds.every(u => u.startsWith('https://api-endpoint.mta.info/')));
  assert.ok(feeds.some(u => u.endsWith('-nqrw')));
  assert.ok(!feeds.some(u => u.endsWith('-l')));
  assert.deepEqual(S.feedsFor(OURS, ['N']).map(u => u.split('%2Fgtfs')[1]), ['-nqrw']);
});

test('decodes trip updates into departures', () => {
  const { departures, timestamp } = S.parseTrains(fixture('trips.pb'), OURS, ['S', 'N'], [], T0);
  assert.equal(timestamp, T0);
  const got = departures.map(d => [d.line, d.station, d.direction, d.destination, (d.departAt - T0) / 1000]);
  assert.deepEqual(got, [
    ['R', 'Steinway St', 'S', 'Bay Ridge-95 St', 330],     // departure time wins over arrival
    ['W', 'Broadway', 'N', 'Astoria-Ditmars Blvd', 900],   // arrival time when there's no departure
  ]);
  assert.equal(departures[0].color, TWD.SUBWAY.routes.R.color);
});

test('direction and route filters', () => {
  const south = S.parseTrains(fixture('trips.pb'), OURS, ['S'], [], T0).departures;
  assert.deepEqual(south.map(d => d.line), ['R']);
  const onlyW = S.parseTrains(fixture('trips.pb'), OURS, ['S', 'N'], ['W'], T0).departures;
  assert.deepEqual(onlyW.map(d => d.line), ['W']);
});

test('subway alerts: our lines and stations, current or soon, deduplicated', () => {
  const alerts = S.parseSubwayAlerts(fixture('alerts.pb'), OURS, [], 12, T0);
  assert.deepEqual(alerts.map(a => [a.title, a.level, a.routes]), [
    ['[N] and [W] trains are delayed', 'warning', ['N', 'W']],   // plain text, not the HTML variant
    ['Planned work on the [R]', 'info', ['R']],
    ['Elevator out at Steinway St', 'warning', []],
  ]);
  assert.equal(alerts[1].starts, T0 + 3 * 3600000);
  assert.equal(S.parseSubwayAlerts(fixture('alerts.pb'), OURS, [], 2, T0).length, 2);  // planned work beyond 2 h
});

test('NWS alerts', () => {
  const now = Date.parse('2027-01-15T12:00:00Z');
  const data = { features: [
    { properties: { status: 'Actual', messageType: 'Alert', event: 'Winter Storm Warning', severity: 'Severe',
      description: 'Heavy  snow.', instruction: 'Stay home.', onset: '2027-01-15T10:00:00-05:00',
      ends: '2027-01-16T10:00:00-05:00' } },
    { properties: { status: 'Actual', messageType: 'Cancel', event: 'Cancelled thing' } },
    { properties: { status: 'Test', event: 'A test' } },
    { properties: { status: 'Actual', event: 'Old advisory', severity: 'Minor', ends: '2027-01-15T06:00:00-05:00' } },
  ] };
  const out = S.parseNws(data, now);
  assert.deepEqual(out.map(a => [a.title, a.level, a.body]), [['Winter Storm Warning', 'severe', 'Heavy snow. Stay home.']]);
});

test('alert order: severe weather, current problems, then upcoming', () => {
  const now = T0;
  const a = (title, level, source, starts) => ({ title, level, source, starts: starts || null, ends: null, routes: [] });
  const ordered = S.orderAlerts([a('later', 'info', 'subway', now + 3600000), a('delay', 'warning', 'subway'),
    a('storm', 'severe', 'weather'), a('advisory', 'warning', 'weather')], now);
  assert.deepEqual(ordered.map(x => x.title), ['storm', 'advisory', 'delay', 'later']);
});

test('weather parsing: local times, past hours dropped', () => {
  const data = {
    utc_offset_seconds: -18000, timezone: 'America/New_York',
    current_units: { wind_speed_10m: 'mp/h' },
    current: { temperature_2m: 40.2, apparent_temperature: 35, weather_code: 3, is_day: 1, wind_speed_10m: 12,
      wind_direction_10m: 270, relative_humidity_2m: 60 },
    hourly: { time: ['2027-01-15T01:00', '2027-01-15T02:00', '2027-01-15T03:00', '2027-01-15T04:00'],
      temperature_2m: [30, 31, 32, 33], weather_code: [0, 1, 2, 3], precipitation_probability: [0, null, 10, 20],
      is_day: [0, 0, 0, 0] },
    daily: { time: ['2027-01-15', '2027-01-16'], weather_code: [3, 61], temperature_2m_max: [45, 50],
      temperature_2m_min: [30, 35], precipitation_probability_max: [10, 80], uv_index_max: [2, 1],
      sunrise: ['2027-01-15T07:15', '2027-01-16T07:14'], sunset: ['2027-01-15T16:50', '2027-01-16T16:51'] },
  };
  const now = Date.parse('2027-01-15T07:30:00Z');      // 2:30 AM in New York
  const w = S.parseWeather(data, now);
  assert.deepEqual(w.hourly.map(h => TWD.time.hourLabel(h.time, false)), ['2 AM', '3 AM', '4 AM']);
  assert.equal(w.hourly[0].precipProb, 0);
  assert.equal(w.windUnit, 'mph');
  assert.equal(w.high, 45);
  assert.equal(TWD.time.clock(w.sunrise, false), '7:15');
  assert.equal(w.daily[1].day, '2027-01-16');
});

test('clock correction from the feed timestamp', () => {
  const real = Date.now;
  try {
    Date.now = () => T0 - 5 * 365 * 86400000;      // device thinks it's five years ago
    S.correctClock(T0);
    assert.ok(Math.abs(TWD.now() - T0) < 1000);
    Date.now = () => T0 + 30000;                   // close enough: no correction
    S.correctClock(T0);
    assert.equal(TWD.time.offsetMs, 0);
  } finally {
    Date.now = real;
    TWD.time.offsetMs = 0;
  }
});

test('mock scenarios all produce data', () => {
  const now = T0;
  for (const s of TWD.mock.SCENARIOS) {
    assert.ok(TWD.mock.trains(now, s).length > 0, s);
    const w = TWD.mock.weather(now, s);
    assert.ok(w.hourly.length >= 20 && w.daily.length === 7, s);
  }
  assert.equal(TWD.mock.subwayAlerts(now, 'alerts').length, 2);
});
