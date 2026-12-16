// Data sources — all free, no API keys, and all allow requests straight from a
// browser (CORS), so the dashboard needs no server of its own:
//   * NYC Subway departures + service alerts: MTA GTFS-realtime feeds
//   * Weather: Open-Meteo        * Weather alerts: National Weather Service
// Shapes match sources/models.py, with times as epoch milliseconds.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const time = TWD.time;

  // ── fetching ───────────────────────────────────────────────────────────
  async function get(url, opts, timeoutMs) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), timeoutMs || 20000);
    try {
      const r = await fetch(url, Object.assign({ cache: 'no-store', signal: ctl && ctl.signal }, opts || {}));
      if (!r.ok) throw new Error(`HTTP ${r.status} from ${new URL(url).host}`);
      return r;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error(`timed out: ${new URL(url).host}`);
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const getJson = async (url, opts) => (await get(url, opts)).json();
  const getBytes = async url => new Uint8Array(await (await get(url)).arrayBuffer());

  // ── subway ─────────────────────────────────────────────────────────────
  const BASE = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fgtfs';
  const FEEDS = {
    '': ['1', '2', '3', '4', '5', '6', '6X', '7', '7X', 'GS'],
    '-ace': ['A', 'C', 'E', 'H', 'FS'],
    '-bdfm': ['B', 'D', 'F', 'FX', 'M'],
    '-g': ['G'],
    '-jz': ['J', 'Z'],
    '-nqrw': ['N', 'Q', 'R', 'W'],
    '-l': ['L'],
    '-si': ['SI'],
  };
  const FEED_FOR_ROUTE = {};
  for (const [suffix, routes] of Object.entries(FEEDS)) for (const r of routes) FEED_FOR_ROUTE[r] = BASE + suffix;

  const data = () => TWD.SUBWAY;
  const stripX = r => (r.endsWith('X') ? r.slice(0, -1) : r);

  function stationName(stopId) {
    const st = data().stations;
    const s = st[stopId.replace(/[NS]$/, '')] || st[stopId];
    return s ? s.name : stopId;
  }

  const norm = name => name.toLowerCase().replace(/–/g, '-').replace(/street/g, 'st').replace(/avenue/g, 'av')
    .split(/\s+/).filter(Boolean).join(' ');

  // station names and/or ids → ids; a name used by several stations picks the one nearest ``near``
  function resolveStations(entries, near) {
    const stations = data().stations;
    const dist = TWD.config.distanceKm;
    const ids = [];
    for (const entry of entries) {
      if (stations[entry]) { if (!ids.includes(entry)) ids.push(entry); continue; }
      const key = norm(entry);
      let matches = Object.keys(stations).filter(sid => norm(stations[sid].name) === key);
      if (!matches.length) throw new Error(`No subway station called "${entry}"`);
      if (matches.length > 1) {
        if (!near) throw new Error(`"${entry}" matches several stations (${matches.join(', ')}) — use an id`);
        const at = sid => [stations[sid].lat, stations[sid].lon];
        matches.sort((a, b) => dist(near, at(a)) - dist(near, at(b)));
        const best = at(matches[0]);
        matches = matches.filter(sid => dist(best, at(sid)) < 0.3);   // a complex keeps every id
      }
      for (const m of matches) if (!ids.includes(m)) ids.push(m);
    }
    return ids;
  }

  function feedsFor(stations, routes) {
    const served = new Set();
    for (const s of stations) {
      if (!data().stations[s]) throw new Error(`Unknown station id ${s}`);
      for (const r of data().stations[s].routes) served.add(r);
    }
    let list = [...served];
    if (routes && routes.length) list = list.filter(r => routes.includes(stripX(r)) || routes.includes(r));
    return [...new Set(list.filter(r => FEED_FOR_ROUTE[r]).map(r => FEED_FOR_ROUTE[r]))].sort();
  }

  function lineLabel(route) {
    const info = data().routes[route] || {};
    const label = info.name || route;
    return route.endsWith('X') && label.endsWith('X') ? label.slice(0, -1) : label;
  }

  // one GTFS-rt feed → departures from ``stations`` (ids); also returns the feed's clock
  function parseTrains(buf, stations, directions, routes, now) {
    const feed = TWD.gtfsrt.decode(buf);
    now = now == null ? TWD.now() : now;
    const want = new Set();
    for (const s of stations) for (const d of (directions && directions.length ? directions : ['N', 'S'])) want.add(s + d);
    const info = data().routes;
    const out = [];
    for (const ent of feed.entity) {
      const tu = ent.trip_update;
      if (!tu) continue;
      const route = tu.trip.route_id;
      if (routes && routes.length && !routes.includes(route) && !routes.includes(stripX(route))) continue;
      const stus = tu.stop_time_update;
      if (!stus.length) continue;
      const terminal = stus[stus.length - 1].stop_id;
      for (const stu of stus) {
        if (!want.has(stu.stop_id)) continue;
        const ev = stu.departure && stu.departure.time ? stu.departure : stu.arrival;
        if (!ev || !ev.time) continue;
        const at = ev.time * 1000;
        if (at < now || stu.stop_id === terminal) continue;   // past trains and trains ending here
        out.push({
          line: lineLabel(route),
          destination: stationName(terminal),
          departAt: at,
          delayMin: null,            // the MTA feed doesn't report lateness
          platform: null,
          cancelled: false,
          color: (info[route] || {}).color || null,
          express: route.endsWith('X'),
          station: stationName(stu.stop_id),
          direction: stu.stop_id.slice(-1),
        });
      }
    }
    return { departures: out, timestamp: feed.timestamp * 1000 };
  }

  async function fetchTrains(opts, stationIds) {
    const urls = feedsFor(stationIds, opts.routes);
    const blobs = await Promise.all(urls.map(getBytes));
    let deps = [], stamp = 0;
    for (const b of blobs) {
      const r = parseTrains(b, stationIds, opts.directions, opts.routes);
      deps = deps.concat(r.departures);
      stamp = Math.max(stamp, r.timestamp);
    }
    correctClock(stamp);
    return deps;
  }

  // Cheap frames often boot with a wrong clock (even years off). The feed says
  // when it was generated — normally seconds ago — so if the device disagrees
  // by more than two minutes, trust the feed.
  function correctClock(feedMs) {
    if (!feedMs) return;
    const diff = feedMs - Date.now();
    if (Math.abs(diff) > 120000) {
      if (Math.abs(diff - time.offsetMs) > 60000) {
        console.warn(`[clock] device clock is off by ${Math.round(diff / 1000)} s — correcting from the MTA feed`);
      }
      time.offsetMs = diff;
    } else {
      time.offsetMs = 0;
    }
  }

  // ── weather ────────────────────────────────────────────────────────────
  const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';

  async function fetchWeather(lat, lon, units) {
    const imperial = units !== 'celsius';
    const q = new URLSearchParams({
      latitude: lat, longitude: lon,
      current: 'temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m,wind_direction_10m,' +
        'relative_humidity_2m',
      hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,' +
        'sunrise,sunset',
      forecast_days: 7,
      timezone: 'auto',
      temperature_unit: imperial ? 'fahrenheit' : 'celsius',
      wind_speed_unit: imperial ? 'mph' : 'kmh',
    });
    return parseWeather(await getJson(`${WEATHER_API}?${q}`));
  }

  // "2026-12-07T15:00" at a UTC offset → epoch ms
  function localToMs(s, offsetSec) {
    const m = /^(\d+)-(\d+)-(\d+)(?:T(\d+):(\d+))?/.exec(s);
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) - offsetSec * 1000;
  }

  function parseWeather(d, now) {
    now = now == null ? TWD.now() : now;
    const off = d.utc_offset_seconds || 0;
    const cur = d.current, hourly = d.hourly, daily = d.daily;
    const hours = [];
    hourly.time.forEach((t, i) => {
      const ts = localToMs(t, off);
      if (ts + 3600000 <= now) return;            // already past
      hours.push({ time: ts, temp: hourly.temperature_2m[i], code: hourly.weather_code[i],
        precipProb: hourly.precipitation_probability[i] || 0, isDay: !!hourly.is_day[i] });
    });
    const days = daily.time.map((day, i) => ({
      day, code: daily.weather_code[i], high: daily.temperature_2m_max[i], low: daily.temperature_2m_min[i],
      precipProb: daily.precipitation_probability_max[i] || 0,
    }));
    const today = key => (daily[key] || [null])[0];
    const clock = v => (v ? localToMs(v, off) : null);
    const units = d.current_units || {};
    return {
      temp: cur.temperature_2m,
      feelsLike: cur.apparent_temperature,
      code: cur.weather_code,
      isDay: !!cur.is_day,
      wind: cur.wind_speed_10m,
      high: days.length ? days[0].high : cur.temperature_2m,
      low: days.length ? days[0].low : cur.temperature_2m,
      hourly: hours,
      daily: days,
      windUnit: (units.wind_speed_10m || 'mph').replace('mp/h', 'mph'),
      humidity: cur.relative_humidity_2m == null ? null : cur.relative_humidity_2m,
      windDir: cur.wind_direction_10m == null ? null : cur.wind_direction_10m,
      uvMax: today('uv_index_max'),
      sunrise: clock(today('sunrise')),
      sunset: clock(today('sunset')),
      precipProb: days.length ? days[0].precipProb : null,
      timezone: d.timezone || null,
    };
  }

  // ── alerts ─────────────────────────────────────────────────────────────
  const SUBWAY_ALERTS = 'https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/camsys%2Fsubway-alerts';
  const NWS = 'https://api.weather.gov/alerts/active';
  const LEVEL_ORDER = { severe: 0, warning: 1, info: 2 };

  const active = (a, now) => (a.starts == null || a.starts <= now) && (a.ends == null || now < a.ends);

  async function fetchSubwayAlerts(stationIds, routeFilter, upcomingHours) {
    return parseSubwayAlerts(await getBytes(SUBWAY_ALERTS), stationIds, routeFilter, upcomingHours);
  }

  function parseSubwayAlerts(buf, stationIds, routeFilter, upcomingHours, now) {
    now = now == null ? TWD.now() : now;
    const horizon = now + (upcomingHours == null ? 12 : upcomingHours) * 3600000;
    const routes = data().routes;
    let ours = new Set();
    for (const sid of stationIds) for (const r of ((data().stations[sid] || {}).routes || [])) ours.add(r);
    if (routeFilter && routeFilter.length) ours = new Set([...ours].filter(r => routeFilter.includes(r) || routeFilter.includes(stripX(r))));
    const out = [];
    for (const ent of TWD.gtfsrt.decode(buf).entity) {
      const a = ent.alert;
      if (!a) continue;
      const affected = new Set();
      let hitsStation = false;
      for (const ie of a.informed_entity) {
        if (ie.route_id && ours.has(ie.route_id)) affected.add(lineLabel(ie.route_id));
        if (ie.stop_id && stationIds.includes(ie.stop_id.replace(/[NS]$/, ''))) hitsStation = true;
      }
      if (!affected.size && !hitsStation) continue;
      const period = relevantPeriod(a.active_period, now, horizon);
      if (!period) continue;
      const [starts, ends] = period;
      const title = translation(a.header_text);
      if (!title) continue;
      out.push({
        source: 'subway', title, body: translation(a.description_text),
        level: starts == null || starts <= now ? 'warning' : 'info',
        routes: [...affected].sort(routeSort), starts, ends,
      });
    }
    return dedupe(out);
  }

  // [starts, ends] of the current/next period (null = open end), or false if not relevant
  function relevantPeriod(periods, now, horizon) {
    if (!periods.length) return [null, null];
    let best = null;
    for (const p of periods) {
      const s = p.start ? p.start * 1000 : null;
      const e = p.end ? p.end * 1000 : null;
      if (e != null && e <= now) continue;
      if (s != null && s > horizon) continue;
      if (best === null || (s == null ? now : s) < (best[0] == null ? now : best[0])) best = [s, e];
    }
    return best || false;
  }

  function translation(ts) {
    const plain = ts.filter(t => t.language === '' || t.language === 'en');
    const text = plain.length ? plain[0].text : (ts.length ? ts[0].text : '');
    return text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function routeSort(a, b) {
    const da = /^\d+$/.test(a), db = /^\d+$/.test(b);
    if (da !== db) return da ? -1 : 1;
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function dedupe(alerts) {
    const seen = new Set();
    return alerts.filter(a => (seen.has(a.title) ? false : (seen.add(a.title), true)));
  }

  async function fetchWeatherAlerts(lat, lon) {
    const url = `${NWS}?point=${lat.toFixed(4)},${lon.toFixed(4)}`;
    return parseNws(await getJson(url, { headers: { Accept: 'application/geo+json' } }));
  }

  function parseNws(d, now) {
    now = now == null ? TWD.now() : now;
    const iso = s => (s ? Date.parse(s) : null);
    const out = [];
    for (const f of d.features || []) {
      const p = f.properties || {};
      if (p.status !== 'Actual' || p.messageType === 'Cancel') continue;
      const ends = iso(p.ends) || iso(p.expires);
      if (ends && ends <= now) continue;
      const sev = p.severity || 'Unknown';
      const level = sev === 'Extreme' || sev === 'Severe' ? 'severe' : sev === 'Moderate' ? 'warning' : 'info';
      out.push({
        source: 'weather', title: p.event || p.headline || 'Weather alert',
        body: [p.description, p.instruction].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
        level, routes: [], starts: iso(p.onset) || iso(p.effective), ends,
      });
    }
    return dedupe(out);
  }

  // most important first: severe weather, then current problems, then upcoming
  function orderAlerts(alerts, now) {
    const key = a => [LEVEL_ORDER[a.level] == null ? 3 : LEVEL_ORDER[a.level], active(a, now) ? 0 : 1,
      a.source !== 'weather' ? 1 : 0];
    return alerts.map((a, i) => [key(a), i, a]).sort((x, y) => {
      for (let k = 0; k < 3; k++) if (x[0][k] !== y[0][k]) return x[0][k] - y[0][k];
      return x[1] - y[1];
    }).map(x => x[2]);
  }

  TWD.sources = {
    get, getJson, getBytes, FEEDS, FEED_FOR_ROUTE, stationName, resolveStations, feedsFor, parseTrains,
    fetchTrains, correctClock, fetchWeather, parseWeather, fetchSubwayAlerts, parseSubwayAlerts,
    fetchWeatherAlerts, parseNws, orderAlerts, active, lineLabel,
  };
})(typeof window !== 'undefined' ? window : globalThis);
