// Shared helpers: colours, time (in the configured time zone), seeded randomness.
// Every file adds to one global namespace, TWD, so the app runs from plain
// <script> tags (also from file://) and the same files load in Node for tests.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};

  // ── colours ([r, g, b] arrays, like the Python tuples) ─────────────────
  TWD.rgb = function (c, a) {
    if (typeof c === 'string') return c;
    const alpha = a == null ? (c.length > 3 ? c[3] / 255 : 1) : a;
    return alpha >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${+alpha.toFixed(4)})`;
  };
  TWD.mix = (a, b, t) => [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t));
  TWD.hexColor = function (value, fallback) {
    if (!value) return fallback || [120, 132, 156];
    const v = value.replace('#', '');
    return [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16));
  };

  // ── seeded random (scenery and sprites look the same every time) ───────
  TWD.rng = function (seed) {
    let h = 1779033703 ^ String(seed).length;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
    let s = h >>> 0;
    const next = () => {
      s |= 0; s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      random: next,
      uniform: (a, b) => a + (b - a) * next(),
      randint: (a, b) => a + Math.floor(next() * (b - a + 1)),
      randrange: n => Math.floor(next() * n),
      choice: arr => arr[Math.floor(next() * arr.length)],
    };
  };

  // ── time ───────────────────────────────────────────────────────────────
  // Times are epoch milliseconds. They're shown in the configured time zone
  // (New York by default), not the device's: cheap frames often have the
  // wrong zone, and the subway is in New York whatever the frame thinks.
  // TWD.now() also corrects a wrong device clock from the MTA feed's own
  // timestamp (see sources.js).
  const time = TWD.time = {
    zone: null,
    offsetMs: 0,             // added to Date.now() when the device clock is off
    DAYS: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    MONTHS: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
      'October', 'November', 'December'],
  };
  let fmt = null;
  const partsCache = new Map();

  time.setZone = function (zone) {
    time.zone = zone || null;
    fmt = null;
    partsCache.clear();
    if (zone) {
      try {
        fmt = new Intl.DateTimeFormat('en-US', {
          timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
          hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
        });
      } catch (e) {
        console.warn(`[time] unknown time zone ${zone}, using the device's`);
        fmt = null;
      }
    }
  };

  TWD.now = () => Date.now() + time.offsetMs;

  const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  // {year, month 1–12, day, hour, minute, second, weekday 0=Sunday} in the display zone
  time.parts = function (ms) {
    const key = Math.floor(ms / 1000);
    let p = partsCache.get(key);
    if (p) return p;
    if (fmt) {
      const o = {};
      for (const { type, value } of fmt.formatToParts(new Date(key * 1000))) o[type] = value;
      p = { year: +o.year, month: +o.month, day: +o.day, hour: +o.hour % 24, minute: +o.minute,
        second: +o.second, weekday: WD[o.weekday] };
    } else {
      const d = new Date(key * 1000);
      p = { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(),
        minute: d.getMinutes(), second: d.getSeconds(), weekday: d.getDay() };
    }
    if (partsCache.size > 2000) partsCache.clear();
    partsCache.set(key, p);
    return p;
  };

  const pad = n => String(n).padStart(2, '0');
  time.pad = pad;
  // 'YYYY-MM-DD' of the day ``ms`` falls on (display zone)
  time.dayKey = function (ms) {
    const p = time.parts(ms);
    return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  };
  // whole days from day key a to day key b
  time.daysBetween = function (a, b) {
    const t = k => { const [y, m, d] = k.split('-').map(Number); return Date.UTC(y, m - 1, d); };
    return Math.round((t(b) - t(a)) / 86400000);
  };
  // weekday (0 = Sunday) of a 'YYYY-MM-DD' day key
  time.weekdayOf = function (key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  };
  // ms of the given wall-clock time in the display zone (for mock data and schedules)
  time.at = function (dayMs, hour, minute) {
    const p = time.parts(dayMs);
    const guess = Date.UTC(p.year, p.month - 1, p.day, hour, minute || 0);
    // the zone's offset at that moment: wall clock of the guess minus the guess
    const q = time.parts(guess);
    const wall = Date.UTC(q.year, q.month - 1, q.day, q.hour, q.minute, q.second);
    return guess - (wall - guess);
  };

  time.clock = function (ms, h24) {          // "3:05" or "15:05" — no AM/PM (departure rows)
    const p = time.parts(ms);
    return h24 ? `${pad(p.hour)}:${pad(p.minute)}` : `${(p.hour % 12) || 12}:${pad(p.minute)}`;
  };
  time.ampm = ms => (time.parts(ms).hour < 12 ? 'AM' : 'PM');
  time.hourLabel = function (ms, h24) {      // "3 PM" or "15:00"
    const p = time.parts(ms);
    return h24 ? `${pad(p.hour)}:00` : `${(p.hour % 12) || 12} ${p.hour < 12 ? 'AM' : 'PM'}`;
  };
  // '3:30 PM', '3 PM', 'tomorrow 3 PM', 'Tue 3:30 PM' (within a week) or 'Nov 18'
  time.when = function (ms, now, h24) {
    const p = time.parts(ms);
    let clock;
    if (h24) clock = `${pad(p.hour)}:${pad(p.minute)}`;
    else clock = `${(p.hour % 12) || 12}${p.minute ? ':' + pad(p.minute) : ''} ${p.hour < 12 ? 'AM' : 'PM'}`;
    const days = time.daysBetween(time.dayKey(now), time.dayKey(ms));
    if (days === 0) return clock;
    if (days === 1) return `tomorrow ${clock}`;
    if (days > 0 && days < 7) return `${time.DAYS[p.weekday].slice(0, 3)} ${clock}`;
    return `${time.MONTHS[p.month - 1].slice(0, 3)} ${p.day}`;
  };
  time.ago = function (ms, now) {
    const s = (now - ms) / 1000;
    if (s < 90) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    return `${Math.floor(s / 3600)}h ago`;
  };
  time.minutesUntil = (ms, now) => (ms == null ? 0 : Math.floor((ms - now) / 60000));
})(typeof window !== 'undefined' ? window : globalThis);
