// The app: settings, data fetching on a schedule, input (taps, keys), and the
// render loop — what dashboard.py does for the Pi version.
//
//   Tap anywhere          next screen (screens also advance every 30 s)
//   Tap the alert banner  alert details
//   Tap a corner 3×       settings
//   Keys (if any)         see [keys] in js/defaults.js
(function (G) {
  'use strict';
  const TWD = G.TWD;
  const T = TWD.theme, D = TWD.draw, L = TWD.layout, FX = TWD.effects, S = TWD.sources, time = TWD.time;
  const config = TWD.config;

  const BUILD = { label: 'Web dashboard', loaded: Date.now() };
  const q = new URLSearchParams(G.location.search);
  const cfg = config.load(G.DASHBOARD_CONFIG, G.location.search);
  const scenario = q.get('scenario') || (q.has('mock') ? 'normal' : null);
  time.setZone(cfg.display.timezone);

  const disp = cfg.display, sub = cfg.subway;
  const stationLabel = e => (TWD.SUBWAY.stations[e] ? S.stationName(e) : e);
  const names = [...new Set(sub.stations.map(stationLabel))];
  const known = config.knownPlace(cfg);

  const state = {
    now: TWD.now(),
    station: sub.title || names.join(' & '),
    location: disp.location_name || (known ? known[2] : ''),
    place: '',
    clock24: disp.clock === '24h',
    maxRows: sub.max_rows,
    walkMinutes: sub.walk_minutes,
    tooSoon: sub.too_soon,
    multiStation: names.length > 1,
    directions: sub.directions,
    directionLabels: sub.direction_labels,
    page: 0,
    departures: null,
    weather: null,
    weatherVersion: 0,
    subwayAlerts: [],
    weatherAlerts: [],
    updated: {},
    errors: {},
    alertIndex: 0,
    alertOffset: 0,
    toast: null,
    asleep: false,
    pageProgress: null,
    build: BUILD,
    style: disp.style,
    season: disp.season,
    effects: ['on', 'subtle', 'off'].includes(cfg.effects.mode) ? cfg.effects.mode : 'on',
    holidays: !!cfg.effects.holidays,
    specialDates: Object.assign({}, cfg.effects.dates),
    pageSeconds: Number(disp.page_seconds) || 0,
    settingsOpen: false,
    settingsFocus: -1,
    version: 0,
  };
  TWD.state = state;      // handy from the console

  // ── data ───────────────────────────────────────────────────────────────
  let stationIds = null;
  async function near() {
    const [lat, lon, name] = await config.resolvePlace(cfg);
    if (name && !state.location) state.location = name;
    return [lat, lon];
  }
  async function stations() {
    if (!stationIds) {
      let at = null;
      try { at = await near(); } catch (e) { /* names that are unique still resolve */ }
      stationIds = S.resolveStations(sub.stations, at);
    }
    return stationIds;
  }

  const mockNow = () => TWD.now();
  const tasks = {
    trains: [async () => (scenario ? TWD.mock.trains(mockNow(), scenario) : S.fetchTrains(sub, await stations())),
      'departures', sub.refresh_seconds],
    weather: [async () => {
      if (scenario) return TWD.mock.weather(mockNow(), scenario);
      const [lat, lon] = await near();
      return S.fetchWeather(lat, lon, disp.units);
    }, 'weather', cfg.weather.refresh_minutes * 60],
  };
  if (cfg.alerts.subway) {
    tasks.subway_alerts = [async () => (scenario ? TWD.mock.subwayAlerts(mockNow(), scenario)
      : S.fetchSubwayAlerts(await stations(), sub.routes, cfg.alerts.upcoming_hours)), 'subwayAlerts', 120];
  }
  if (cfg.alerts.weather) {
    tasks.weather_alerts = [async () => {
      if (scenario) return TWD.mock.weatherAlerts(mockNow(), scenario);
      const [lat, lon] = await near();
      return S.fetchWeatherAlerts(lat, lon);
    }, 'weatherAlerts', 300];
  }

  const timers = {};
  async function run(name) {
    clearTimeout(timers[name]);
    const [fn, attr, every] = tasks[name];
    let ok = true;
    try {
      const value = await fn();
      state[attr] = value;
      if (attr === 'weather') state.weatherVersion++;
      state.updated[name] = TWD.now();
      delete state.errors[name];
    } catch (e) {          // keep showing the last good data
      ok = false;
      console.warn(`[${name}] ${e && e.message || e}`);
      state.errors[name] = String(e && e.message || e);
    }
    state.version++;
    const wait = ok ? every : Math.min(every, 60);
    timers[name] = setTimeout(() => run(name), wait * 1000);
  }
  const refreshAll = () => Object.keys(tasks).forEach(run);

  // ── screen ─────────────────────────────────────────────────────────────
  const base = G.document.getElementById('base');
  const fx = G.document.getElementById('fx');
  const curtain = G.document.getElementById('curtain');
  let bctx = base.getContext('2d'), fctx = fx.getContext('2d');

  function layout() {
    const vw = G.innerWidth, vh = G.innerHeight;
    // fill the screen: 800 units wide, and as tall as the screen's shape allows
    T.H = Math.max(480, Math.min(600, Math.round(800 * vh / vw)));
    const scale = Math.min(vw / T.W, vh / T.H);
    const cssW = T.W * scale, cssH = T.H * scale;
    const dpr = G.devicePixelRatio || 1;
    D.S = scale * dpr;
    for (const c of [base, fx]) {
      c.width = Math.round(cssW * dpr);
      c.height = Math.round(cssH * dpr);
      c.style.width = `${cssW}px`;
      c.style.height = `${cssH}px`;
      c.style.left = `${(vw - cssW) / 2}px`;
      c.style.top = `${(vh - cssH) / 2}px`;
    }
    bctx = base.getContext('2d');
    fctx = fx.getContext('2d');
    T.KEY = null;          // palette caches depend on the height
    drawn = null;
  }

  let drawn = null;
  function render() {
    state.now = TWD.now();
    bctx.setTransform(D.S, 0, 0, D.S, 0, 0);
    try {
      L.draw(bctx, state);
    } catch (e) {
      console.error(e);
      L.drawError(bctx, e);
    }
  }

  // ── actions ────────────────────────────────────────────────────────────
  let pageStarted = performance.now();
  let settingsIdle = 0;
  const cornerTaps = [];
  const LABELS = { refresh: 'Refreshing', next_alert: 'Next alert' };

  function toast(msg, secs) { state.toast = { msg, until: performance.now() + (secs || 1.5) * 1000 }; }

  function openSettings() {
    state.settingsOpen = true;
    state.settingsFocus = -1;
    settingsIdle = performance.now();
    state.version++;
  }
  function closeSettings(msg) {
    state.settingsOpen = false;
    if (msg) toast(msg, 2);
    state.version++;
  }

  function choose(setting, value) {
    settingsIdle = performance.now();
    if (setting === 'done') { closeSettings(); return; }
    if (setting === 'clock') state.clock24 = value === '24h';
    else if (setting === 'effects') state.effects = value;
    else if (setting === 'page_seconds') state.pageSeconds = value;
    else state[setting] = value;
    FX.preview('', 0);
    config.saveSetting(setting === 'effects' ? 'effects' : 'display', setting === 'effects' ? 'mode' : setting, value);
    state.version++;
  }

  function settingsInput(action) {
    settingsIdle = performance.now();
    const hits = L.SETTINGS_HITS;
    if ((action === 'next_page' || action === 'prev_page') && hits.length) {
      const step = action === 'next_page' ? 1 : -1;
      state.settingsFocus = ((state.settingsFocus + step) % hits.length + hits.length) % hits.length;
    } else if ((action === 'refresh' || action === 'next_alert') && state.settingsFocus >= 0 && state.settingsFocus < hits.length) {
      const [, setting, value] = hits[state.settingsFocus];
      choose(setting, value);
    } else if (['sleep', 'settings', 'overview'].includes(action)) {
      closeSettings();
    }
    state.version++;
  }

  function act(action, label) {
    pageStarted = performance.now();       // any input restarts the auto-advance timer
    const pages = L.pages(state);
    if (state.asleep) { setAsleep(false); return; }
    if (action === 'settings') { openSettings(); return; }
    if (['overview', 'forecast', 'alerts'].includes(action)) {
      if (action === 'alerts' && !pages.includes('alerts')) { toast('No alerts right now', 1.8); return; }
      state.page = pages.indexOf(action);
    } else if (action === 'next_page') state.page = (state.page + 1) % pages.length;
    else if (action === 'prev_page') state.page = (state.page - 1 + pages.length) % pages.length;
    else if (action === 'next_alert') state.alertOffset++;
    else if (action === 'refresh') refreshAll();
    else if (action === 'sleep') { setAsleep(true); return; }
    if (label) toast(label);
    state.version++;
  }

  function setAsleep(on) {
    state.asleep = on;
    curtain.style.display = on ? 'block' : 'none';
    state.version++;
  }

  // ── input ──────────────────────────────────────────────────────────────
  const CORNER = [110, 90];       // each corner's tap zone, in canvas units
  const inCorner = (x, y) => (x < CORNER[0] || x > T.W - CORNER[0]) && (y < CORNER[1] || y > T.H - CORNER[1]);

  function toCanvas(ev) {
    const r = base.getBoundingClientRect();
    return [(ev.clientX - r.left) / r.width * T.W, (ev.clientY - r.top) / r.height * T.H];
  }

  function onTap(ev) {
    ev.preventDefault();
    if (disp.fullscreen_on_tap && !G.document.fullscreenElement && G.document.documentElement.requestFullscreen) {
      G.document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    }
    wakeLock();
    if (state.asleep) { setAsleep(false); return; }
    const [x, y] = toCanvas(ev);
    if (state.settingsOpen) {
      const hit = L.SETTINGS_HITS.find(h => h[0].contains(x, y));
      if (hit) choose(hit[1], hit[2]);
      return;
    }
    const t = performance.now();
    if (inCorner(x, y)) {           // three taps in a corner open settings (corner taps never switch pages)
      const recent = cornerTaps.filter(c => t - c < 1500);
      cornerTaps.length = 0;
      cornerTaps.push(...recent, t);
      if (cornerTaps.length >= 3) { cornerTaps.length = 0; openSettings(); }
      return;
    }
    if (L.BANNER.contains(x, y) && L.pages(state).includes('alerts')) act('alerts');
    else act('next_page');
  }

  const KEY_NAMES = { ' ': 'space', arrowright: 'right', arrowleft: 'left', arrowup: 'up', arrowdown: 'down',
    enter: 'return', audiovolumeup: 'volumeup', audiovolumedown: 'volumedown', audiovolumemute: 'audiomute',
    mediatracknext: 'audionext', mediatrackprevious: 'audioprev', mediaplaypause: 'audioplay' };

  function onKey(ev) {
    let key = (ev.key || '').toLowerCase();
    key = KEY_NAMES[key] || key;
    if (['control', 'shift', 'alt', 'meta'].includes(key)) return;
    // shift only counts for named keys: "shift+1" arrives as "!"
    const mods = [['ctrl', ev.ctrlKey], ['alt', ev.altKey], ['shift', ev.shiftKey && key.length > 1], ['meta', ev.metaKey]]
      .filter(([, on]) => on).map(([m]) => m);
    const name = config.normalizeKey(mods.concat([key]).join('+'));
    const keys = cfg.keys;
    // an exact match wins ("ctrl+c"); otherwise a plain key works with a modifier held
    const action = name in keys ? keys[name] : key in keys ? keys[key] : null;
    if (action == null) { console.info(`[keys] "${name}" isn't mapped — add it under keys in config.js`); return; }
    if (!action) return;
    ev.preventDefault();
    if (state.settingsOpen) settingsInput(action === 'settings' ? 'settings' : action);
    else act(action, LABELS[action]);
  }

  // keep the screen on (where the browser supports it)
  let lock = null;
  async function wakeLock() {
    try {
      if (!lock && G.navigator.wakeLock) {
        lock = await G.navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      }
    } catch (e) { /* not allowed yet: retried on the next tap */ }
  }

  // ── main loop ──────────────────────────────────────────────────────────
  const fps = Math.max(5, Math.min(60, Number(cfg.effects.fps) || 24));
  let fxOn = false, fxWasOn = false, last = performance.now(), fxErrorUntil = 0;

  function tick() {
    const nowT = performance.now();
    let elapsed = (nowT - pageStarted) / 1000;
    if (state.settingsOpen) {
      pageStarted = nowT; elapsed = 0;           // don't flip pages behind the settings
      if (nowT - settingsIdle > 60000) closeSettings();
    }
    const ps = state.pageSeconds;
    if (ps && !state.asleep && elapsed >= ps) {
      state.page = (state.page + 1) % L.pages(state).length;
      pageStarted = nowT; elapsed = 0;
    }
    state.pageProgress = ps ? Math.min(1, elapsed / ps) : null;
    if (state.toast && nowT > state.toast.until) state.toast = null;
    state.alertIndex = Math.floor(Date.now() / 1000 / Math.max(1, cfg.alerts.rotate_seconds)) + state.alertOffset;
    if (state.page >= L.pages(state).length) state.page = 0;   // the alerts page went away

    const now = TWD.now();
    const rotation = state.subwayAlerts.length || state.weatherAlerts.length ? state.alertIndex : 0;
    const key = [state.version, Math.floor(now / 60000), state.page, rotation, state.toast && state.toast.msg,
      state.asleep, ps ? Math.floor(elapsed / 2) : 0, state.settingsFocus, T.H, D.S].join('|');
    if (key !== drawn && !state.asleep) {
      render();
      drawn = key;
    }

    let on = false;
    if (!state.asleep && !state.settingsOpen && nowT > fxErrorUntil) {
      try { on = FX.running(state); } catch (e) { console.error(e); fxErrorUntil = nowT + 60000; }
    }
    if (on && !fxOn) { fxOn = true; last = performance.now(); requestAnimationFrame(frame); }
    if (!on) fxOn = false;
  }

  let lastFrame = 0;
  function frame(t) {
    if (!fxOn) {
      if (fxWasOn) { fctx.setTransform(1, 0, 0, 1, 0, 0); fctx.clearRect(0, 0, fx.width, fx.height); fxWasOn = false; }
      return;
    }
    requestAnimationFrame(frame);
    if (t - lastFrame < 1000 / fps - 4) return;
    lastFrame = t;
    const dt = (t - last) / 1000;
    last = t;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, fx.width, fx.height);
    fctx.setTransform(D.S, 0, 0, D.S, 0, 0);
    try {
      state.now = TWD.now();
      FX.step(fctx, state, dt);
      fxWasOn = true;
    } catch (e) {
      console.error('[effects] paused for a minute', e);
      fxErrorUntil = performance.now() + 60000;
      fxOn = false;
    }
  }

  // reload once a day (picks up a new version, and frees memory on a small frame)
  function scheduleReload() {
    if (!disp.reload_at) return;
    const [h, m] = String(disp.reload_at).split(':').map(Number);
    setInterval(() => {
      const p = time.parts(TWD.now());
      const up = (Date.now() - BUILD.loaded) / 3600000;
      if (p.hour === h && p.minute === (m || 0) && up > 1) G.location.reload();
    }, 30000);
  }

  async function start() {
    await T.loadFonts();
    layout();
    G.addEventListener('resize', () => { layout(); tick(); });
    base.addEventListener('pointerdown', onTap);
    fx.style.pointerEvents = 'none';
    curtain.addEventListener('pointerdown', onTap);
    G.addEventListener('keydown', onKey);
    G.document.addEventListener('visibilitychange', () => { if (!G.document.hidden) { lock = null; wakeLock(); } });
    if (q.get('page')) state.page = Math.max(0, ['overview', 'forecast', 'alerts'].indexOf(q.get('page')));
    if (q.get('effect')) FX.preview(q.get('effect'), Number(q.get('effect_seconds')) || 3600);
    if (q.has('settings')) openSettings();
    const w = cfg.weather;
    state.place = w.latitude != null && w.longitude != null ? `${(+w.latitude).toFixed(3)}, ${(+w.longitude).toFixed(3)}` : `zip ${w.zip}`;
    refreshAll();
    wakeLock();
    scheduleReload();
    tick();
    setInterval(tick, 250);
    G.document.documentElement.dataset.ready = '1';
  }

  start().catch(e => {
    console.error(e);
    layout();
    L.drawError(bctx, e);
  });
})(window);
