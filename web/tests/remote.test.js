// Run: node --test web/tests/*.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

for (const f of ['core', 'defaults', 'remote']) require(`../js/${f}.js`);
const { TWD } = globalThis;
const R = TWD.remote;

function memoryStorage(init) {
  const m = new Map(Object.entries(init || {}));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

test('endpoint(): ?remote wins, and only http(s) or same-site paths are accepted', () => {
  assert.equal(R.endpoint('?remote=/api/train_weather_dashboard/abc/'), '/api/train_weather_dashboard/abc');
  assert.equal(R.endpoint('?remote=https%3A%2F%2Fha.example%2Fapi%2Fx', '/other'), 'https://ha.example/api/x');
  assert.equal(R.endpoint('', '/from/config'), '/from/config');
  assert.equal(R.endpoint('?remote=javascript:alert(1)'), null);
  assert.equal(R.endpoint('?remote=/a"onload="x'), null);
  assert.equal(R.endpoint(''), null);
});

test('resolve(): remembers the address, ?remote=off forgets it', () => {
  const s = memoryStorage();
  s.removeItem = k => s.map.delete(k);
  assert.equal(R.resolve('?remote=/api/x', null, s), '/api/x');
  assert.equal(R.resolve('', null, s), '/api/x');                 // opened without it later
  assert.equal(R.resolve('', '/configured', s), '/configured');   // config.js wins over memory
  assert.equal(R.resolve('?remote=off', null, s), null);
  assert.equal(R.resolve('', null, s), null);
});

test('split() and needsReload(): look settings apply live, the rest reload', () => {
  const a = { display: { style: 'hearth', units: 'celsius' }, subway: { walk_minutes: 4, stations: ['Broadway'] } };
  assert.deepEqual(R.split(a), {
    live: { display: { style: 'hearth' }, subway: { walk_minutes: 4 } },
    rest: { display: { units: 'celsius' }, subway: { stations: ['Broadway'] } },
  });
  // only live settings changed, and key order doesn't matter
  const b = { subway: { stations: ['Broadway'], walk_minutes: 9 }, display: { units: 'celsius', style: 'window' } };
  assert.equal(R.needsReload(a, b), false);
  assert.equal(R.needsReload(a, { display: { units: 'fahrenheit' }, subway: { stations: ['Broadway'] } }), true);
  assert.equal(R.needsReload({}, { display: { style: 'hearth' } }), false);
  assert.equal(R.needsReload({}, { weather: { zip: '10001' } }), true);
});

test('remote settings win over saved ones, URL parameters win over both', () => {
  const store = memoryStorage({ 'train-weather-dashboard:settings': JSON.stringify({ display: { style: 'almanac' } }) });
  const saved = globalThis.localStorage;
  globalThis.localStorage = store;
  try {
    const remote = { display: { style: 'hearth', units: 'celsius' }, subway: { stations: ['Broadway'] } };
    const cfg = TWD.config.load({}, '', remote);
    assert.equal(cfg.display.style, 'hearth');
    assert.equal(cfg.display.units, 'celsius');
    assert.deepEqual(cfg.subway.stations, ['Broadway']);
    assert.equal(TWD.config.load({}, '?style=window', remote).display.style, 'window');
  } finally {
    globalThis.localStorage = saved;
  }
});

test('the cache keeps the last settings', () => {
  const s = memoryStorage();
  assert.deepEqual(R.readCache(s), {});
  R.writeCache(s, { display: { style: 'hearth' } });
  assert.deepEqual(R.readCache(s), { display: { style: 'hearth' } });
  s.setItem('train-weather-dashboard:remote', 'not json');
  assert.deepEqual(R.readCache(s), {});
});

function fakeRemote(responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return { ok: true, status: 200, json: async () => r };
  };
  return { calls, fetch };
}

test('client: applies settings once per revision, runs each command once, and acks before running', async () => {
  const storage = memoryStorage();
  const applied = [], ran = [], overlays = [];
  const reply = { rev: 1, settings: { display: { style: 'hearth' } }, overlay: 0.5, poll: 10,
    commands: [{ id: 5, action: 'next_page' }, { id: 6, action: 'reload' }, { id: 7, action: 'rm -rf' }] };
  const { calls, fetch } = fakeRemote([reply, Object.assign({}, reply, { overlay: 2 })]);
  const c = R.client({
    url: '/api/x', storage, fetch,
    status: () => ({ page: 'overview' }),
    apply: s => applied.push(s),
    overlay: l => overlays.push(l),
    command: a => { ran.push([a, storage.getItem('train-weather-dashboard:remote-ack')]); },
  });
  c.stop();
  await c.poll();
  await c.poll();
  assert.equal(calls[0].url, '/api/x/poll');
  assert.equal(calls[0].init.headers['Content-Type'], 'text/plain');
  assert.deepEqual(calls[0].body, { ack: 0, status: { page: 'overview' }, changes: {} });
  assert.equal(calls[1].body.ack, 7);
  assert.deepEqual(applied, [{ display: { style: 'hearth' } }]);       // rev 1 only once
  assert.deepEqual(ran, [['next_page', '5'], ['reload', '6']]);         // unknown action skipped; acked first
  assert.deepEqual(overlays, [0.5, 0.9]);                               // clamped
  assert.equal(c.state.ok, true);
});

test('client: on-screen choices are sent, and kept if the request fails', async () => {
  const storage = memoryStorage({ 'train-weather-dashboard:remote-ack': '42' });
  const { calls, fetch } = fakeRemote([new Error('offline'), { rev: 2, settings: {}, commands: [{ id: 40, action: 'reload' }] }]);
  const ran = [];
  const c = R.client({ url: 'https://ha/api/x', storage, fetch, status: () => ({}), apply() {}, overlay() {},
    command: a => ran.push(a) });
  c.stop();
  c.change('display', 'style', 'window');
  await c.poll();
  assert.equal(c.state.ok, false);
  c.change('display', 'clock', '24h');
  await c.poll();
  assert.deepEqual(calls[0].body.changes, { display: { style: 'window' } });
  assert.deepEqual(calls[1].body.changes, { display: { style: 'window', clock: '24h' } });
  assert.equal(calls[1].body.ack, 42);
  assert.deepEqual(ran, []);           // id 40 was already done before the page reloaded
});
