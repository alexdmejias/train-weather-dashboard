// Settings: built-in defaults, overridden by web/config.js (window.DASHBOARD_CONFIG),
// then by choices made on the on-screen settings page (saved in localStorage),
// then by a remote such as Home Assistant (js/remote.js, last copy kept),
// then by URL parameters (?mock, ?scenario=rain, ?style=hearth, …).
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};

  const DEFAULTS = {
    display: {
      clock: '12h',                 // "12h" or "24h"
      units: 'fahrenheit',          // "fahrenheit" or "celsius"
      location_name: null,          // weather card label; default: neighbourhood of the zip
      timezone: 'America/New_York', // times are shown in this zone, whatever the device says
      page_seconds: 30,             // screens advance on their own this often (0 = never)
      style: 'classic',             // "classic", "hearth", "almanac" or "window"
      season: 'auto',               // cozy palettes: "auto" or "autumn", "winter", "spring", "summer"
      reload_at: '03:30',           // reload the page once a day (picks up updates, frees memory); null = never
      fullscreen_on_tap: true,      // the first tap asks the browser for full screen
    },
    weather: {
      zip: '11106',                 // US zip code …
      latitude: null,               // … or exact coordinates (these win if set)
      longitude: null,
      refresh_minutes: 15,
    },
    subway: {
      stations: ['Steinway St', 'Broadway'],
      directions: ['S', 'N'],       // one column each, left to right
      direction_labels: { S: 'Manhattan', N: 'Queens' },
      routes: [],                   // only these lines, e.g. ["N", "W", "R"]; [] = all
      walk_minutes: 7,              // trains sooner than this can't be caught: 7, or {"Steinway St": 6, "Broadway": 4}
      too_soon: 'small',            // those trains: "small" (the last one, faded) or "hide"
      title: null,                  // departures card title; default: the station names
      max_rows: 5,                  // trains per direction (fewer if they don't fit)
      refresh_seconds: 30,
    },
    keys: {
      // Keyboard / remote → action. Names are KeyboardEvent keys, lower-case
      // ("space", "right", "volumeup", "f13"), optionally with modifiers ("ctrl+c").
      // Actions: next_page, prev_page, overview, forecast, alerts, next_alert,
      // refresh, sleep, settings, or "" to ignore a key.
      space: 'next_page',
      right: 'next_page',
      left: 'prev_page',
      pagedown: 'next_page',
      pageup: 'prev_page',
      volumeup: 'next_page',
      volumedown: 'prev_page',
      audionext: 'next_page',
      audioprev: 'prev_page',
      audioplay: 'refresh',
      audiomute: 'sleep',
      return: 'refresh',
      r: 'refresh',
      s: 'settings',
      escape: 'settings',
      1: 'overview',
      2: 'forecast',
      3: 'alerts',
    },
    effects: {
      mode: 'on',                   // "on", "subtle" (fewer, calmer) or "off"
      fps: 24,                      // frames per second while something is moving
      holidays: true,               // Christmas, Halloween, New Year, 4th of July, Valentine's
      dates: {},                    // { "03-14": "Happy birthday, Sam!", "2027-06-01": "…" }
    },
    alerts: {
      subway: true,
      weather: true,
      upcoming_hours: 12,
      rotate_seconds: 8,
    },
  };

  // what the settings page may change (and saves in localStorage)
  const SETTABLE = { display: ['style', 'season', 'clock', 'page_seconds'], effects: ['mode'] };
  const FREEFORM = ['keys', 'dates', 'direction_labels'];   // merged entry by entry
  const STORE = 'train-weather-dashboard:settings';
  const PLACES = 'train-weather-dashboard:places';

  const clone = o => JSON.parse(JSON.stringify(o));

  function merge(base, override, where, prefix) {
    for (const [key, value] of Object.entries(override || {})) {
      const name = (prefix || '') + key;
      if (!(key in base)) {
        console.warn(`${where}: ignoring unknown setting ${name}`);
      } else if (FREEFORM.includes(key) && value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) base[key][key === 'keys' ? normalizeKey(k) : String(k)] = v;
      } else if (base[key] && typeof base[key] === 'object' && !Array.isArray(base[key]) &&
                 value && typeof value === 'object' && !Array.isArray(value) && key !== 'walk_minutes') {
        merge(base[key], value, where, name + '.');
      } else {
        base[key] = value;
      }
    }
    return base;
  }

  const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'];
  function normalizeKey(name) {   // 'Ctrl + Shift + Page Down' → 'ctrl+shift+pagedown'
    const parts = String(name).split('+').map(p => p.replace(/\s+/g, '').toLowerCase()).filter(Boolean);
    const mods = MODIFIERS.filter(m => parts.includes(m));
    return mods.concat(parts.filter(p => !MODIFIERS.includes(p))).join('+');
  }

  function readSettings() {
    try {
      const data = JSON.parse(G.localStorage.getItem(STORE) || '{}');
      const out = {};
      for (const [sec, keys] of Object.entries(SETTABLE)) {
        if (data[sec] && typeof data[sec] === 'object') {
          for (const k of keys) if (k in data[sec]) (out[sec] = out[sec] || {})[k] = data[sec][k];
        }
      }
      return out;
    } catch (e) {
      return {};
    }
  }

  function saveSetting(section, key, value) {
    const data = readSettings();
    (data[section] = data[section] || {})[key] = value;
    try {
      G.localStorage.setItem(STORE, JSON.stringify(data));
    } catch (e) {
      console.warn(`[settings] couldn't save: ${e}`);
    }
  }

  // URL parameters: ?mock  ?scenario=rain  ?style=hearth  ?season=winter  ?effects=off
  //                 ?clock=24h  ?effect=christmas (preview)  ?page=forecast  ?zip=10001
  function fromUrl(search) {
    const q = new URLSearchParams(search || '');
    const out = {};
    const set = (sec, key, v) => { (out[sec] = out[sec] || {})[key] = v; };
    for (const k of ['style', 'season', 'clock', 'units']) if (q.has(k)) set('display', k, q.get(k));
    if (q.has('page_seconds')) set('display', 'page_seconds', Number(q.get('page_seconds')));
    if (q.has('effects')) set('effects', 'mode', q.get('effects'));
    if (q.has('zip')) set('weather', 'zip', q.get('zip'));
    if (q.has('stations')) set('subway', 'stations', q.get('stations').split(',').map(s => s.trim()));
    return out;
  }

  function load(user, search, remote) {
    const cfg = clone(DEFAULTS);
    merge(cfg, user || {}, 'config.js');
    merge(cfg, readSettings(), 'saved settings');
    merge(cfg, remote || {}, 'remote');
    merge(cfg, fromUrl(search), 'URL');
    return cfg;
  }

  // ── location ───────────────────────────────────────────────────────────
  const KNOWN_ZIPS = { 11106: [40.7621, -73.9319, 'Astoria'] };
  let place = null;

  // [latitude, longitude, neighbourhood] — unknown zips are looked up once
  // (Open-Meteo geocoding) and remembered in localStorage.
  async function resolvePlace(cfg) {
    if (place) return place;
    const w = cfg.weather;
    if (w.latitude != null && w.longitude != null) return (place = [+w.latitude, +w.longitude, '']);
    const zip = String(w.zip).trim();
    if (KNOWN_ZIPS[zip]) return (place = KNOWN_ZIPS[zip]);
    let cache = {};
    try { cache = JSON.parse(G.localStorage.getItem(PLACES) || '{}'); } catch (e) { /* none yet */ }
    if (!cache[zip]) {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(zip)}&count=1&countryCode=US`;
      const data = await TWD.sources.getJson(url);
      const hit = (data.results || [])[0];
      if (!hit) throw new Error(`Couldn't find zip code ${zip} — set weather.latitude/longitude instead`);
      cache[zip] = [hit.latitude, hit.longitude, hit.name || ''];
      try { G.localStorage.setItem(PLACES, JSON.stringify(cache)); } catch (e) { /* fine */ }
    }
    return (place = cache[zip]);
  }

  function knownPlace(cfg) {
    const w = cfg.weather;
    if (w.latitude != null && w.longitude != null) return [+w.latitude, +w.longitude, ''];
    return KNOWN_ZIPS[String(w.zip).trim()] || null;
  }

  function distanceKm(a, b) {
    const r = Math.PI / 180;
    const [lat1, lon1, lat2, lon2] = [a[0] * r, a[1] * r, b[0] * r, b[1] * r];
    const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  TWD.config = { DEFAULTS, SETTABLE, load, merge, normalizeKey, readSettings, saveSetting, resolvePlace,
    knownPlace, distanceKm, KNOWN_ZIPS };
})(typeof window !== 'undefined' ? window : globalThis);
