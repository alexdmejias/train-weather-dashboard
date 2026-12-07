// Everything drawn on screen — a port of layout.py. ``draw(ctx, state)`` is
// the entry point; the state object is built in app.js.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const T = TWD.theme, D = TWD.draw, rgb = TWD.rgb, mix = TWD.mix, time = TWD.time;
  const icons = TWD.icons, scenery = TWD.scenery, S = TWD.sources;
  const R = D.rect;

  const L = TWD.layout = {
    BANNER: R(0, 0, 0, 0),   // where the alert banner was drawn (for taps)
    CARDS: [],               // cards on screen (effects hang lights / settle snow on them)
    SETTINGS_HITS: [],       // settings page: [rect, setting, value] for taps + focus order
  };

  const alertsOf = state => S.orderAlerts(state.weatherAlerts.concat(state.subwayAlerts), state.now);
  L.pages = state => ['overview', 'forecast'].concat(alertsOf(state).length ? ['alerts'] : []);

  L.draw = function (ctx, state) {
    T.use(state.style, T.seasonFor(state.now, state.season));
    D.blit(ctx, scenery.background(), 0, 0);
    L.CARDS.length = 0;
    if (state.settingsOpen) {
      settingsPage(ctx, state);
      if (state.toast) toast(ctx, state.toast.msg);
      return;
    }
    header(ctx, state);
    const top = 92;
    const body = R(T.PAD, top, T.W - 2 * T.PAD, T.H - top - T.PAD - 6);
    const names = L.pages(state);
    const page = names[state.page % names.length];
    if (page === 'forecast') forecastPage(ctx, body, state);
    else if (page === 'alerts') alertsPage(ctx, body, state);
    else departures(ctx, body, state);
    pageTabs(ctx, names, state.page % names.length, state.pageProgress);
    if (state.toast) toast(ctx, state.toast.msg);
  };

  L.drawError = function (ctx, e) {
    ctx.fillStyle = rgb([60, 18, 24]);
    ctx.fillRect(0, 0, T.W, T.H);
    const lines = ['Something went wrong drawing the dashboard', '', String(e && e.stack || e).slice(0, 600)];
    let y = 24;
    for (const line of lines.join('\n').split('\n').slice(0, 14)) {
      D.text(ctx, line.slice(0, 96), 'medium', 15, [255, 230, 230], 24, y);
      y += 22;
    }
  };

  function toast(ctx, msg) {
    const w = D.width(msg, 'semibold', 16) + 36, h = 40;
    const r = R((T.W - w) / 2, T.H - 74, w, h);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    D.panel(ctx, r.x, r.y, w, h, h / 2, T.TOAST, T.TOAST_EDGE);
    ctx.restore();
    D.text(ctx, msg, 'semibold', 16, T.TEXT, r.cx, r.cy, 'center', 'middle');
  }

  // ── header ─────────────────────────────────────────────────────────────
  function header(ctx, state) {
    const p = time.parts(state.now);
    const hm = state.clock24 ? `${time.pad(p.hour)}:${time.pad(p.minute)}` : `${(p.hour % 12) || 12}:${time.pad(p.minute)}`;
    const ampm = state.clock24 ? '' : (p.hour < 12 ? 'AM' : 'PM');
    let x = T.PAD + 2;
    const y = 14;
    x += D.text(ctx, hm, 'display-semibold', 58, T.TEXT, x, y) + 6;
    if (ampm) x += D.text(ctx, ampm, 'semibold', 17, T.MUTED, x, y + 37);
    x += 22;
    D.line(ctx, x - 11, y + 16, x - 11, y + 56, T.DIVIDER);
    const day = time.DAYS[p.weekday], date = `${time.MONTHS[p.month - 1]} ${p.day}`;
    const dw = D.text(ctx, day, 'heading', 19, T.TEXT, x, y + 13);
    const tw = D.text(ctx, date, 'regular', 16, T.MUTED, x, y + 37);

    const alerts = alertsOf(state);
    if (alerts.length) {      // alerts take over the right side of the header
      const left = x + Math.max(dw, tw) + 22;
      alertBanner(ctx, R(left, 18, T.W - T.PAD - left, 58), alerts, state);
      return;
    }
    Object.assign(L.BANNER, { x: 0, y: 0, w: 0, h: 0 });
    const tip = insight(state);      // the one thing worth knowing at a glance
    if (tip) {
      const [code, isDay, msg] = tip;
      const label = `${Math.round(state.weather.temp)}°  ·  ${msg}`;
      const lw = D.width(label, 'medium', 16);
      const w = 16 + 26 + 8 + lw + 18;
      const r = R(T.W - T.PAD - w, 26, w, 42);
      D.panel(ctx, r.x, r.y, r.w, r.h, r.h / 2, T.CARD, T.CARD_BORDER);
      D.blit(ctx, icons.icon(code, isDay, 26), r.x + 14, r.cy - 13);
      D.text(ctx, label, 'medium', 16, T.TEXT, r.x + 14 + 26 + 8, r.cy, null, 'middle');
    }
  }

  function alertBanner(ctx, r, alerts, state) {
    const i = ((state.alertIndex % alerts.length) + alerts.length) % alerts.length;
    const a = alerts[i];
    const [fill, edge, accent] = levelColors(a.level);
    D.panel(ctx, r.x, r.y, r.w, r.h, 14, fill, edge);
    Object.assign(L.BANNER, { x: r.x, y: r.y, w: r.w, h: r.h });
    D.warnIcon(ctx, 22, accent, r.x + 12, r.y + 10);
    const tx = r.x + 44;
    let right = r.right - 14;
    if (alerts.length > 1) {
      const c = `${i + 1}/${alerts.length}`;
      const cw = D.text(ctx, c, 'medium', 12, T.MUTED, right, r.y + 10, 'right');
      right -= cw + 10;
    }
    const prefix = (a.source === 'weather' ? 'Weather · ' : '') + alertWhen(a, state);
    const lines = richLines(a.title, 'semibold', 15, T.TEXT, right - tx, 2);
    if (lines.length === 1) {
      drawRich(ctx, lines[0], tx, r.y + 9);
      D.text(ctx, prefix, 'medium', 13, accent, tx, r.y + 32);
    } else {
      lines.forEach((line, j) => drawRich(ctx, line, tx, r.y + 8 + j * 21));
    }
  }

  function levelColors(level) {     // [fill, border, accent]
    if (T.STYLE !== 'classic') {
      const accent = level === 'severe' ? T.BAD : level === 'warning' ? T.WARN : T.ACCENT;
      return [mix(T.CARD, accent, 0.16), mix(T.CARD, accent, 0.42), accent];
    }
    if (level === 'severe') return [[54, 22, 30], [110, 42, 52], T.BAD];
    if (level === 'warning') return [[48, 38, 20], [98, 76, 34], T.WARN];
    return [[22, 32, 52], [44, 62, 96], T.ACCENT];
  }

  function alertWhen(a, state) {
    const now = state.now;
    if (a.starts && a.starts > now) {
      const until = a.ends ? ` – ${time.when(a.ends, now, state.clock24)}` : '';
      return `From ${time.when(a.starts, now, state.clock24)}${until}`;
    }
    if (a.ends) return `Until ${time.when(a.ends, now, state.clock24)}`;
    return 'Now';
  }

  function insight(state) {
    const w = state.weather;
    if (!w) return null;
    const upcoming = w.hourly.slice(1, 9);     // next ~8 hours
    const wet = upcoming.find(h => h.precipProb >= 50);
    if (wet) {
      const snow = icons.kind(wet.code) === 'snow';
      const word = snow ? 'Snow' : 'Rain';
      if (w.hourly.length && w.hourly[0].precipProb >= 50) {
        return [wet.code, wet.isDay, `${word} continues · bring ${snow ? 'boots' : 'an umbrella'}`];
      }
      return [wet.code, wet.isDay, `${word} likely around ${time.hourLabel(wet.time, state.clock24)}`];
    }
    if (upcoming.length) {
      const temps = upcoming.map(h => h.temp);
      const hi = Math.max(...temps);
      if (hi - w.temp >= 6) {
        const peak = upcoming[temps.indexOf(hi)];
        return [peak.code, peak.isDay, `Warming to ${Math.round(hi)}° by ${time.hourLabel(peak.time, state.clock24)}`];
      }
      const lo = Math.min(...temps);
      if (w.temp - lo >= 6) {
        const dip = upcoming[temps.indexOf(lo)];
        return [dip.code, dip.isDay, `Cooling to ${Math.round(lo)}° by ${time.hourLabel(dip.time, state.clock24)}`];
      }
    }
    return [w.code, w.isDay, 'Dry for the next 8 hours'];
  }

  // ── departures card ────────────────────────────────────────────────────
  function departures(ctx, r, state) {
    card(ctx, r);
    const ix = r.x + 22;
    D.tracked(ctx, D.trackedFit(state.station.toUpperCase(), 'semibold', 12, 1.6, r.w - 160), 'semibold', 12,
      T.MUTED, 1.6, ix, r.y + 18);
    status(ctx, r.right - 22, r.y + 20, state.updated.trains, state.errors.trains, state.now);
    const top = r.y + 46;
    if (state.departures == null) {
      const msg = state.errors.trains ? "Can't reach the MTA · retrying" : 'Loading departures…';
      D.text(ctx, msg, 'medium', 17, T.MUTED, r.cx, top + (r.bottom - top) / 2 - 10, 'center', 'middle');
      return;
    }
    const [soon, ok] = partition(state.departures, state.now, state.walkMinutes);
    const small = state.tooSoon === 'small';
    const dirs = state.directions && state.directions.length ? state.directions : ['S', 'N'];
    const headH = 28, rowH = 48;
    const perCol = Math.max(1, Math.min(state.maxRows, Math.floor((r.bottom - 8 - top - headH) / rowH)));
    const colW = Math.floor((r.w - 16 - T.GAP * (dirs.length - 1)) / dirs.length);
    const troubled = troubledLines(state);

    dirs.forEach((direction, c) => {
      const x = r.x + 8 + c * (colW + T.GAP);
      const label = `TO ${(state.directionLabels[direction] || direction).toUpperCase()}`;
      const lw = D.tracked(ctx, label, 'bold', 11, T.TEXT_SOFT, 1.4, x + 12, top + 8);
      const ty = Math.round(top + 8 + D.height('bold', 11) / 2);
      D.line(ctx, x + 22 + lw, ty, x + colW - 12, ty, T.DIVIDER);
      if (c) {
        const lx = x - T.GAP / 2;
        D.line(ctx, lx, top + 4, lx, r.bottom - 12, T.DIVIDER);
      }
      // "small": the train you'd just miss stays on top, faded; "hide": it's left out
      const missed = small ? soon.filter(d => d.direction === direction).slice(-1) : [];
      const trains = missed.concat(ok.filter(d => d.direction === direction)).slice(0, perCol);
      let y = top + headH;
      if (!trains.length) {
        D.text(ctx, 'No upcoming trains', 'regular', 15, T.FAINT, x + 12, y + 6);
        return;
      }
      trains.forEach((d, i) => {
        const row = R(x, y, colW, rowH - 4);
        if (i === missed.length) D.panel(ctx, row.x, row.y, row.w, row.h, 12, T.CARD_HI);   // the next you can catch
        else if (i) D.line(ctx, row.x + 12, row.y - 2, row.right - 12, row.y - 2, T.DIVIDER);
        departureRow(ctx, row, d, state, troubled, missed.includes(d));
        y += rowH;
      });
    });
  }

  function departureRow(ctx, row, d, state, troubled, faded) {
    const mins = time.minutesUntil(d.departAt, state.now);
    const dim = d.cancelled;
    const bd = 30, destSize = 18, subSize = 14;
    const bx = row.x + 12, by = row.cy - bd / 2;
    D.badge(ctx, d.line, TWD.hexColor(d.color, T.DEFAULT_LINE), bd, d.express, bx, by);
    if (troubled.has(d.line)) {        // amber dot: this line has a current service alert
      D.circle(ctx, bx + bd - 3, by + 3, 7, T.CARD);
      D.circle(ctx, bx + bd - 3, by + 3, 5, T.WARN);
    }
    const tx = row.x + 12 + bd + 14;
    const rightW = 92;
    D.text(ctx, D.fit(d.destination, 'semibold', destSize, row.right - rightW - tx), 'semibold', destSize,
      dim || faded ? T.FAINT : T.TEXT, tx, row.y + 3);

    let parts = [];
    if (state.multiStation && d.station) parts.push([d.station, T.TEXT_SOFT]);
    if (d.cancelled) parts.push(['Cancelled', T.BAD]);
    else if (d.delayMin != null) parts.push(d.delayMin >= 2 ? [`${d.delayMin} min late`, T.WARN] : ['On time', T.GOOD]);
    if (d.express) parts.push(['Express', T.TEXT_SOFT]);
    if (d.platform) parts.push([`Track ${d.platform}`, T.MUTED]);
    if (d.departAt) parts.push([`Arrives ${time.clock(d.departAt, state.clock24)}`, T.MUTED]);
    if (faded) parts = [['Too soon to make', T.FAINT]].concat(parts.map(([t]) => [t, T.FAINT]));
    let x = tx;
    const y = row.y + 24, limit = row.right - rightW;
    const dotW = D.width('·', 'regular', subSize);
    for (let j = 0; j < parts.length; j++) {
      const [txt, col] = parts[j];
      const face = col !== T.MUTED ? 'medium' : 'regular';
      const w = D.width(txt, face, subSize);
      const gap = j ? 12 + dotW : 0;
      if (x + gap + w > limit) break;          // narrow row: drop what doesn't fit
      if (j) D.text(ctx, '·', 'regular', subSize, T.FAINT, x + 6, y);
      x += gap;
      x += D.text(ctx, txt, face, subSize, col, x, y);
    }

    const rx = row.right - 14;
    if (mins <= 0 && !dim) {
      D.text(ctx, 'Now', 'display-semibold', 24, T.ACCENT, rx, row.cy, 'right', 'middle');
    } else {
      const uw = D.width('min', 'medium', 14);
      const ux = rx - uw;
      const num = String(mins);
      const nw = D.width(num, 'display-semibold', 28);
      const nx = ux - 5 - nw;
      const nh = D.height('display-semibold', 28);
      const ny = row.cy - nh / 2;
      D.text(ctx, num, 'display-semibold', 28, dim || faded ? T.FAINT : T.TEXT, nx, ny);
      D.text(ctx, 'min', 'medium', 14, dim ? T.FAINT : T.MUTED, ux, ny + nh - D.height('medium', 14) - 5);
      if (dim) D.line(ctx, nx - 3, row.cy, rx + 2, row.cy, T.FAINT, 2);
    }
  }

  function troubledLines(state) {
    const out = new Set();
    for (const a of state.subwayAlerts) if (S.active(a, state.now)) for (const r of a.routes) out.add(r);
    return out;
  }

  // [too soon to make, can still make] — each soonest first, departed trains dropped
  function partition(deps, now, walkMinutes) {
    const walk = d => (walkMinutes && typeof walkMinutes === 'object' ? walkMinutes[d.station] || 0 : walkMinutes || 0);
    const live = deps.filter(d => d.departAt).sort((a, b) => a.departAt - b.departAt);
    const soon = live.filter(d => { const m = time.minutesUntil(d.departAt, now); return m >= 0 && m < walk(d); });
    const keep = live.filter(d => time.minutesUntil(d.departAt, now) >= walk(d));
    return [soon, keep];
  }
  L.partition = partition;

  // ── forecast page ──────────────────────────────────────────────────────
  function forecastPage(ctx, r, state) {
    const split = r.x + 500;
    today(ctx, R(r.x, r.y, split - r.x, r.h), state);
    nextDays(ctx, R(split + T.GAP, r.y, r.right - split - T.GAP, r.h), state);
  }

  function today(ctx, r, state) {
    card(ctx, r);
    const ix = r.x + 22;
    const head = 'TODAY' + (state.location ? `  ·  ${state.location.toUpperCase()}` : '');
    D.tracked(ctx, head, 'semibold', 12, T.MUTED, 1.6, ix, r.y + 18);
    const w = state.weather;
    if (!w) {
      const msg = state.errors.weather ? 'Forecast offline · retrying' : 'Loading forecast…';
      D.text(ctx, msg, 'medium', 16, T.MUTED, r.cx, r.cy, 'center', 'middle');
      return;
    }
    const wa = S.orderAlerts(state.weatherAlerts, state.now).filter(a => S.active(a, state.now));
    if (wa.length) {
      const accent = levelColors(wa[0].level)[2];
      const label = D.fit(wa[0].title, 'semibold', 12, r.w - 230);
      const lx = r.right - 20 - D.width(label, 'semibold', 12);
      D.text(ctx, label, 'semibold', 12, accent, lx, r.y + 18);
      D.warnIcon(ctx, 14, accent, lx - 19, r.y + 18);
    } else {
      status(ctx, r.right - 22, r.y + 20, state.updated.weather, state.errors.weather, state.now, true);
    }

    // now: icon, big temperature, condition + high/low
    const y0 = r.y + 40;
    const sunny = w.isDay && /^(clear|partly)/.test(icons.kind(w.code));
    D.glow(ctx, ix - 30 + 68, y0 - 12 + 68, 68, sunny ? T.SUN : T.ACCENT, 26, 1.6, 24);
    D.blit(ctx, icons.icon(w.code, w.isDay, 76), ix - 6, y0);
    const temp = String(Math.round(w.temp));
    const tx = ix + 86;
    const tw = D.text(ctx, temp, 'display-light', 64, T.TEXT, tx, y0 - 2);
    D.text(ctx, '°', 'display-light', 38, T.MUTED, tx + tw - 2, y0 + 4);
    const cx = tx + tw + 34;
    D.text(ctx, D.fit(icons.condition(w.code), 'heading', 19, r.right - 22 - cx), 'heading', 19, T.TEXT, cx, y0 + 12);
    D.text(ctx, `H ${Math.round(w.high)}°   L ${Math.round(w.low)}°`, 'regular', 15, T.MUTED, cx, y0 + 40);

    const stats = [
      ['FEELS LIKE', `${Math.round(w.feelsLike)}°`],
      ['WIND', `${Math.round(w.wind)} ${w.windUnit}` + (w.windDir != null ? ` ${compass(w.windDir)}` : '')],
      ['HUMIDITY', w.humidity != null ? `${Math.round(w.humidity)}%` : '–'],
      ['RAIN TODAY', w.precipProb != null ? `${w.precipProb}%` : '–'],
      ['UV INDEX', uv(w.uvMax)],
      ['DAYLIGHT', w.sunrise && w.sunset ? `${time.clock(w.sunrise, state.clock24)} – ${time.clock(w.sunset, state.clock24)}` : '–'],
    ];
    const gy = r.y + 124;
    const cellW = Math.floor((r.w - 44) / 3);
    stats.forEach(([label, value], i) => {
      const x = ix + (i % 3) * cellW, y = gy + Math.floor(i / 3) * 46;
      D.tracked(ctx, label, 'semibold', 10, T.FAINT, 1.2, x, y);
      D.text(ctx, D.fit(value, 'semibold', 17, cellW - 12), 'semibold', 17, T.TEXT_SOFT, x, y + 15);
    });

    // the next few hours
    const div = gy + 92;
    D.line(ctx, ix, div, r.right - 22, div, T.DIVIDER);
    const hours = w.hourly.length > 6 ? w.hourly.slice(1, 7) : w.hourly.slice(0, 6);
    if (!hours.length) return;
    const y = div + 10 + Math.max(0, (r.bottom - div - 118) / 2);   // centred in any extra height
    const colW = (r.w - 24) / hours.length;
    hours.forEach((h, i) => {
      const hx = Math.round(r.x + 12 + colW * (i + 0.5));
      D.text(ctx, time.hourLabel(h.time, state.clock24), 'medium', 13, T.MUTED, hx, y, 'center');
      D.blit(ctx, icons.icon(h.code, h.isDay, 36), hx - 18, y + 20);
      D.text(ctx, `${Math.round(h.temp)}°`, 'semibold', 17, T.TEXT, hx + 3, y + 60, 'center');
      if (h.precipProb >= 20) D.text(ctx, `${h.precipProb}%`, 'semibold', 12, T.RAIN, hx, y + 82, 'center');
    });
  }

  function nextDays(ctx, r, state) {
    card(ctx, r);
    const ix = r.x + 20;
    D.tracked(ctx, 'NEXT DAYS', 'semibold', 12, T.MUTED, 1.6, ix, r.y + 18);
    const w = state.weather;
    const days = w ? w.daily.slice(1, 4) : [];
    if (!days.length) return;
    const top = r.y + 44;
    const rowH = Math.floor((r.bottom - top - 8) / days.length);
    days.forEach((d, i) => {
      const y = top + i * rowH, cy = y + rowH / 2;
      if (i) D.line(ctx, ix, y, r.right - 20, y, T.DIVIDER);
      const name = i === 0 ? 'Tomorrow' : time.DAYS[time.weekdayOf(d.day)];
      D.text(ctx, name, 'heading', 18, T.TEXT, ix, cy - 30);
      D.text(ctx, D.fit(icons.condition(d.code), 'regular', 14, r.w - 110), 'regular', 14, T.MUTED, ix, cy - 5);
      if (d.precipProb >= 20) D.text(ctx, `${d.precipProb}% chance`, 'semibold', 13, T.RAIN, ix, cy + 15);
      D.blit(ctx, icons.icon(d.code, true, 40), r.right - 20 - 40, cy - 36);
      const lo = `${Math.round(d.low)}°`;
      const low = D.text(ctx, lo, 'medium', 15, T.MUTED, r.right - 20, cy + 10, 'right');
      D.text(ctx, `${Math.round(d.high)}°`, 'semibold', 17, T.TEXT, r.right - 20 - low - 8, cy + 8, 'right');
    });
  }

  const compass = deg => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
  function uv(v) {
    if (v == null) return '–';
    const level = v < 3 ? 'Low' : v < 6 ? 'Moderate' : v < 8 ? 'High' : 'Very high';
    return `${Math.round(v)} · ${level}`;
  }

  // ── alerts page ────────────────────────────────────────────────────────
  function alertsPage(ctx, r, state) {
    card(ctx, r);
    const ix = r.x + 22;
    D.tracked(ctx, 'ALERTS', 'semibold', 12, T.MUTED, 1.6, ix, r.y + 18);
    const alerts = alertsOf(state);
    let y = r.y + 44;
    const bottom = r.bottom - 14;
    let shown = 0;
    for (const a of alerts) {
      const accent = levelColors(a.level)[2];
      const title = richLines(a.title, 'semibold', 17, T.TEXT, r.w - 90, 2);
      const body = a.body ? richLines(a.body, 'regular', 14, T.MUTED, r.w - 90, 2) : [];
      const h = 8 + title.length * 23 + 20 + body.length * 19 + 10;
      if (y + h > bottom && shown) {
        D.text(ctx, `+${alerts.length - shown} more`, 'medium', 14, T.MUTED, r.right - 22, r.y + 18, 'right');
        break;
      }
      if (shown) D.line(ctx, ix, y, r.right - 22, y, T.DIVIDER);
      D.warnIcon(ctx, 24, accent, ix, y + 10);
      const tx = ix + 40;
      let ty = y + 8;
      for (const line of title) { drawRich(ctx, line, tx, ty); ty += 23; }
      const src = a.source === 'weather' ? 'Weather alert' : 'Subway';
      D.text(ctx, `${src} · ${alertWhen(a, state)}`, 'medium', 13, accent, tx, ty + 1);
      ty += 20;
      for (const line of body) { drawRich(ctx, line, tx, ty); ty += 19; }
      y += h;
      shown++;
    }
  }

  // ── rich text: words + inline line badges ("[N] trains are delayed") ──
  function routeBadgeColor(name) {
    const routes = TWD.SUBWAY.routes;
    const info = routes[name] || Object.values(routes).find(v => v.name === name);
    return info ? TWD.hexColor(info.color) : null;
  }

  // [kind, value, glued]: kind 't' = word, 'b' = line badge; glued = no space before it ("[R].")
  function richTokens(text) {
    const out = [];
    const words = chunk => {
      chunk.split(/\s+/).filter(Boolean).forEach((w, j) => {
        out.push(['t', w, j === 0 && out.length > 0 && !/^\s/.test(chunk)]);
      });
    };
    const re = /\[([^\]]+)\]/g;
    let pos = 0, m;
    while ((m = re.exec(text))) {
      words(text.slice(pos, m.index));
      const inner = m[1].trim();
      if (routeBadgeColor(inner)) out.push(['b', inner, false]);
      else if (/shuttle bus/i.test(inner)) out.push(['t', 'shuttle bus', false]);
      else if (!/accessibility/i.test(inner)) words(inner);
      pos = re.lastIndex;
    }
    words(text.slice(pos));
    return out;
  }

  // pieces: {kind, value, w, face, size, color} grouped (glued pieces share a group)
  function richLines(text, face, size, color, maxW, maxLines) {
    const space = D.width(' ', face, size);
    const bd = Math.round(size * 1.15);
    const lines = [];
    let cur = [], w = 0;
    for (const [kind, val, glued] of richTokens(text)) {
      const piece = kind === 'b' ? { kind, val, w: bd, bd } : { kind, val, w: D.width(val, face, size), face, size, color };
      if (glued && cur.length) {       // stick to the previous piece
        const last = cur[cur.length - 1];
        last.group = (last.group || [Object.assign({}, last)]).concat([piece]);
        last.w += piece.w + 1;
        w += piece.w + 1;
        continue;
      }
      let pw = piece.w + (cur.length ? space : 0);
      if (cur.length && w + pw > maxW) {
        lines.push(cur);
        if (lines.length === maxLines) {
          const lastLine = lines[lines.length - 1];
          const ell = { kind: 't', val: '…', w: D.width('…', face, size), face, size, color };
          while (lastLine.length && lastLine.reduce((s, p) => s + p.w + space, 0) + ell.w > maxW) lastLine.pop();
          lastLine.push(ell);
          return lines;
        }
        cur = [];
        w = 0;
        pw = piece.w;
      }
      cur.push(piece);
      w += pw;
    }
    if (cur.length) lines.push(cur);
    return lines;
  }

  function drawPiece(ctx, p, x, y, h) {
    if (p.group) {
      let gx = x;
      for (const q of p.group) { drawPiece(ctx, q, gx, y, h); gx += q.w + 1; }
      return;
    }
    if (p.kind === 'b') D.badge(ctx, p.val, routeBadgeColor(p.val), p.bd, false, x, y + (h - p.bd) / 2);
    else D.text(ctx, p.val, p.face, p.size, p.color, x, y + (h - D.height(p.face, p.size)) / 2);
  }

  function drawRich(ctx, pieces, x, y) {
    if (!pieces.length) return;
    const heightOf = p => (p.group ? Math.max(...p.group.map(heightOf)) : p.kind === 'b' ? p.bd : D.height(p.face, p.size));
    const h = Math.max(...pieces.map(heightOf));
    for (const p of pieces) {
      drawPiece(ctx, p, x, y, h);
      x += p.w + 4;
    }
  }

  // ── small widgets ──────────────────────────────────────────────────────
  function status(ctx, right, y, updated, error, now, compact) {
    let color, msg;
    if (error && updated) { color = T.WARN; msg = `Offline · ${time.ago(updated, now)}`; } else if (error) {
      color = T.BAD; msg = 'Offline';
    } else if (updated) { color = T.GOOD; msg = 'Live'; } else { color = T.FAINT; msg = 'Connecting'; }
    if (compact && error) msg = 'Offline';
    const w = D.text(ctx, msg, 'medium', 13, T.MUTED, right, y - 1, 'right');
    D.circle(ctx, right - w - 10, y + D.height('medium', 13) / 2 - 1, 4, color);
  }

  const TAB_LABELS = { overview: 'Departures', forecast: 'Forecast', alerts: 'Alerts' };

  function pageTabs(ctx, names, current, progress) {
    const y = T.H - 22;
    const labels = names.map((n, i) => [TAB_LABELS[n] || n, i === current ? 'semibold' : 'medium']);
    const widths = labels.map(([s, f]) => D.width(s, f, 12));
    const gap = 22;
    let x = (T.W - widths.reduce((a, b) => a + b, 0) - gap * (labels.length - 1)) / 2;
    const lh = D.height('medium', 12);
    labels.forEach(([s, f], i) => {
      D.text(ctx, s, f, 12, i === current ? T.TEXT : T.FAINT, x, y);
      if (i === current) {     // countdown to the next auto-advance, filling under the active tab
        D.panel(ctx, x, y + lh + 1, widths[i], 2, 1, T.CARD_BORDER);
        if (progress != null) D.panel(ctx, x, y + lh + 1, Math.max(2, widths[i] * progress), 2, 1, T.ACCENT);
      }
      if (i < labels.length - 1) D.text(ctx, '·', 'medium', 12, T.FAINT, x + widths[i] + gap / 2, y, 'center');
      x += widths[i] + gap;
    });
    // hint, bottom right: tap anywhere for the next screen
    D.text(ctx, 'tap for next', 'medium', 12, T.FAINT, T.W - T.PAD, y, 'right');
  }

  // A content card: solid, frosted (window style) or paper with a soft shadow (almanac)
  const cardCache = new Map();
  function card(ctx, r) {
    L.CARDS.push(R(r.x, r.y, r.w, r.h));
    const key = `${r.x},${r.y},${r.w},${r.h}|${T.KEY}|${D.S}`;
    let img = cardCache.get(key);
    if (!img) {
      if (cardCache.size > 40) cardCache.clear();
      const pad = 12;
      const { canvas, ctx: c } = D.canvas(r.w + 2 * pad, r.h + 2 * pad);
      c.translate(pad, pad);
      if (T.CARD_SHADOW) {
        c.save();
        c.shadowColor = rgb([60, 40, 20], T.CARD_SHADOW * 2.2 / 255);
        c.shadowBlur = 10 * D.S;
        c.shadowOffsetY = 3 * D.S;
        D.panel(c, 0, 0, r.w, r.h, T.RADIUS, T.CARD, T.CARD_BORDER);
        c.restore();
      } else if (T.CARD_ALPHA < 255) {
        // frosted glass: a blurred copy of the scenery behind, tinted with the card colour
        const bg = scenery.background();
        const sw = Math.max(1, Math.round(r.w / 24)), sh = Math.max(1, Math.round(r.h / 24));
        const tiny = G.document.createElement('canvas');
        tiny.width = sw; tiny.height = sh;
        const tc = tiny.getContext('2d');
        tc.imageSmoothingQuality = 'high';
        tc.drawImage(bg, r.x * D.S, r.y * D.S, r.w * D.S, r.h * D.S, 0, 0, sw, sh);
        c.save();
        D.roundPath(c, 0, 0, r.w, r.h, T.RADIUS);
        c.clip();
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
        c.drawImage(tiny, 0, 0, r.w, r.h);
        c.fillStyle = rgb(T.CARD, T.CARD_ALPHA / 255);
        c.fillRect(0, 0, r.w, r.h);
        c.restore();
        c.strokeStyle = rgb(T.CARD_BORDER);
        c.lineWidth = 1;
        D.roundPath(c, 0.5, 0.5, r.w - 1, r.h - 1, T.RADIUS - 0.5);
        c.stroke();
      } else {
        D.panel(c, 0, 0, r.w, r.h, T.RADIUS, T.CARD, T.CARD_BORDER);
      }
      img = canvas;
      img.pad = pad;
      cardCache.set(key, img);
    }
    D.blit(ctx, img, r.x - img.pad, r.y - img.pad);
  }

  // ── settings page ──────────────────────────────────────────────────────
  const SETTINGS_ROWS = [
    ['style', 'Look', [['classic', 'Classic'], ['hearth', 'Hearth'], ['almanac', 'Almanac'], ['window', 'Window']]],
    ['season', 'Season', [['auto', 'Auto'], ['autumn', 'Autumn'], ['winter', 'Winter'], ['spring', 'Spring'], ['summer', 'Summer']]],
    ['effects', 'Effects', [['on', 'On'], ['subtle', 'Subtle'], ['off', 'Off']]],
    ['clock', 'Clock', [['12h', '12-hour'], ['24h', '24-hour']]],
    ['page_seconds', 'Auto-advance', [[0, 'Off'], [15, '15 s'], [30, '30 s'], [60, '1 min']]],
  ];
  L.SETTINGS_ROWS = SETTINGS_ROWS;

  L.settingValue = function (state, key) {
    if (key === 'clock') return state.clock24 ? '24h' : '12h';
    if (key === 'page_seconds') return state.pageSeconds;
    return state[key];
  };

  function settingsPage(ctx, state) {
    const hits = L.SETTINGS_HITS;
    hits.length = 0;
    const focus = state.settingsFocus;
    const size = 19;
    const chip = (r, label, selected, idx, primary) => {
      const on = selected || primary;
      if (idx === focus) D.panel(ctx, r.x - 4, r.y - 4, r.w + 8, r.h + 8, (r.h + 8) / 2, T.TEXT);
      D.panel(ctx, r.x, r.y, r.w, r.h, r.h / 2, on ? T.ACCENT : T.CARD_HI, on ? null : T.CARD_BORDER);
      D.text(ctx, label, on ? 'semibold' : 'medium', size, on ? T.BG_BOTTOM : T.TEXT, r.cx, r.cy, 'center', 'middle');
    };
    const x = T.PAD + 2;
    D.text(ctx, 'Settings', 'heading', 36, T.TEXT, x, 14);
    D.text(ctx, 'Changes save as you tap', 'regular', 16, T.MUTED, x + 2, 58);
    const done = R(T.W - T.PAD - 124, 22, 124, 52);
    hits.push([done, 'done', null]);
    chip(done, 'Done', false, 0, true);
    buildStatus(ctx, done.x - 24, state);

    const body = R(T.PAD, 88, T.W - 2 * T.PAD, T.H - 88 - T.PAD - 4);
    card(ctx, body);
    L.CARDS.length = 0;        // no lights or snow on top of the settings
    const rowH = Math.floor((body.h - 8) / SETTINGS_ROWS.length);
    const lx = body.x + 22, ox = body.x + 176, right = body.right - 16;
    const cols = 5, gap = 10;
    const colW = Math.floor((right - ox - gap * (cols - 1)) / cols);
    const chipH = Math.min(52, rowH - 16);
    SETTINGS_ROWS.forEach(([key, label, options], i) => {
      const top = body.y + 4 + i * rowH, cy = top + rowH / 2;
      if (i) D.line(ctx, lx, top, body.right - 22, top, T.DIVIDER);
      D.text(ctx, label, 'heading', size + 1, T.TEXT, lx, cy, null, 'middle');
      const current = L.settingValue(state, key);
      options.forEach(([value, olabel], j) => {
        const r = R(ox + j * (colW + gap), cy - chipH / 2, colW, chipH);
        hits.push([r, key, value]);
        chip(r, olabel, value === current, hits.length - 1);
      });
    });
    D.text(ctx, 'Tap any corner 3 times to open settings', 'regular', 13, T.FAINT, T.W / 2, T.H - 20, 'center');
  }

  function buildStatus(ctx, right, state) {
    const b = state.build || {};
    const top = b.label || 'Web dashboard';
    const bits = [];
    if (state.place) bits.push(state.place);
    bits.push(`loaded ${time.ago(b.loaded || state.now, state.now)}`);
    const w1 = D.text(ctx, top, 'semibold', 15, T.TEXT, right, 28, 'right');
    D.text(ctx, bits.join('  ·  '), 'regular', 13, T.MUTED, right, 50, 'right');
    D.circle(ctx, right - w1 - 10, 28 + D.height('semibold', 15) / 2, 5, T.GOOD);
  }
})(typeof window !== 'undefined' ? window : globalThis);
