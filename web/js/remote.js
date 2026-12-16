// Remote control (optional): Home Assistant — or anything that speaks this little
// protocol — can change settings, dim the screen and send commands.
//
// Turned on by ?remote=<endpoint> in the page address (the Home Assistant
// integration gives you the full address), remembered after that. Every few seconds the page POSTs
//   { ack, status, changes }      → <endpoint>/poll
// and gets back
//   { rev, settings, overlay, commands: [{ id, action }], poll }
//
//   settings  a partial config (same shape as config.js) that wins over the
//             file and over the on-screen settings page. Look and timing
//             settings apply at once; the rest (stations, zip, units, …) reload
//             the page. The last copy is kept, so the page starts with it.
//   overlay   0–0.9: how much to darken the screen (night dimming)
//   commands  next_page, prev_page, overview, forecast, alerts, refresh, reload
//   changes   choices made on the on-screen settings page, sent back so the
//             remote stays the one place they live
//
// The request is a "simple" one (text/plain), so a remote on another origin
// needs only an Access-Control-Allow-Origin header, no preflight.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const CACHE = 'train-weather-dashboard:remote';
  const ACK = 'train-weather-dashboard:remote-ack';
  const COMMANDS = ['next_page', 'prev_page', 'overview', 'forecast', 'alerts', 'refresh', 'reload'];

  // settings applied without a reload; anything else reloads the page
  const LIVE = {
    display: ['style', 'season', 'clock', 'page_seconds'],
    effects: ['mode', 'holidays'],
    subway: ['walk_minutes', 'max_rows', 'too_soon'],
  };

  // the remote's address: ?remote=… wins over window.DASHBOARD_REMOTE (config.js)
  function endpoint(search, fallback) {
    const q = new URLSearchParams(search || '');
    const url = String(q.get('remote') || fallback || '').trim();
    if (!/^(https?:\/\/[^\s"'<>]+|\/[^\s"'<>]*)$/i.test(url)) return null;
    return url.replace(/\/+$/, '');
  }

  // endpoint(), also remembered: an installed web app opens its start address,
  // without ?remote. ?remote=off forgets it.
  const SAVED = 'train-weather-dashboard:remote-url';
  function resolve(search, configured, storage) {
    const q = new URLSearchParams(search || '');
    try {
      if (q.get('remote') === 'off') { storage.removeItem(SAVED); return null; }
      const given = endpoint(search);
      if (given) { storage.setItem(SAVED, given); return given; }
      return endpoint('', configured) || endpoint('', storage.getItem(SAVED));
    } catch (e) {          // storage blocked
      return endpoint(search, configured);
    }
  }

  // { live, rest }: the settings split by whether they apply without a reload
  function split(settings) {
    const live = {}, rest = {};
    for (const [sec, values] of Object.entries(settings || {})) {
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
      for (const [key, value] of Object.entries(values)) {
        const into = (LIVE[sec] || []).includes(key) ? live : rest;
        (into[sec] = into[sec] || {})[key] = value;
      }
    }
    return { live, rest };
  }

  // JSON with sorted keys, so two copies of the same settings compare equal
  function stable(v) {
    if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
    if (v && typeof v === 'object') {
      return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v === undefined ? null : v);
  }

  const needsReload = (loaded, incoming) => stable(split(loaded).rest) !== stable(split(incoming).rest);

  function readCache(storage) {
    try {
      const data = JSON.parse(storage.getItem(CACHE) || '{}');
      return data && typeof data.settings === 'object' && data.settings ? data.settings : {};
    } catch (e) {
      return {};
    }
  }
  function writeCache(storage, settings) {
    try { storage.setItem(CACHE, JSON.stringify({ settings })); } catch (e) { /* full or blocked: fine */ }
  }

  // opts: url, storage, fetch, status() → object, apply(settings), overlay(level), command(action)
  function client(opts) {
    const storage = opts.storage;
    let ack = Number(storage.getItem(ACK)) || 0;
    let rev = null, pending = {}, timer = null, every = 10, busy = false, again = false, stopped = false;
    const state = { ok: false, error: null, last: 0 };

    function change(section, key, value) {
      (pending[section] = pending[section] || {})[key] = value;
      soon();
    }
    function soon() {
      if (stopped) return;
      if (busy) { again = true; return; }
      clearTimeout(timer);
      timer = setTimeout(poll, 200);
    }

    async function poll() {
      clearTimeout(timer);
      busy = true;
      const sent = pending;
      pending = {};
      try {
        const res = await opts.fetch(`${opts.url}/poll`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ ack, status: opts.status(), changes: sent }),
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        every = Math.max(3, Math.min(120, Number(data.poll) || 10));
        opts.overlay(Math.max(0, Math.min(0.9, Number(data.overlay) || 0)));
        // commands first: a "reload" must be acknowledged before the page goes away
        for (const c of data.commands || []) {
          if (!(c && Number(c.id) > ack)) continue;
          ack = Number(c.id);
          try { storage.setItem(ACK, String(ack)); } catch (e) { /* keeps the in-memory copy */ }
          if (COMMANDS.includes(c.action)) opts.command(c.action);
        }
        if (data.rev !== rev && data.settings && typeof data.settings === 'object') {
          rev = data.rev;
          opts.apply(data.settings);
        }
        Object.assign(state, { ok: true, error: null, last: Date.now() });
      } catch (e) {
        // keep the unsent choices, unless a newer one for the same setting came in meanwhile
        for (const [sec, values] of Object.entries(sent)) {
          pending[sec] = Object.assign({}, values, pending[sec] || {});
        }
        Object.assign(state, { ok: false, error: String(e && e.message || e) });
        console.warn(`[remote] ${state.error}`);
      } finally {
        busy = false;
        if (!stopped) timer = setTimeout(poll, (again ? 0.2 : state.ok ? every : Math.min(every * 3, 60)) * 1000);
        again = false;
      }
    }

    return {
      change, poll, state,
      start() { stopped = false; timer = setTimeout(poll, 100); },
      stop() { stopped = true; clearTimeout(timer); },
    };
  }

  TWD.remote = { LIVE, COMMANDS, endpoint, resolve, split, stable, needsReload, readCache, writeCache, client };
})(typeof window !== 'undefined' ? window : globalThis);
