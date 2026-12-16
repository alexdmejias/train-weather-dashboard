// Weather icons drawn in code (a port of icons.py). Each is drawn once per
// size and look into a small offscreen canvas, then reused.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const T = TWD.theme, D = TWD.draw, rgb = TWD.rgb;

  const CONDITIONS = {
    0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
    45: 'Fog', 48: 'Freezing fog',
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
    71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
    80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers',
    95: 'Thunderstorm', 96: 'Thunderstorm', 99: 'Thunderstorm',
  };

  const condition = code => CONDITIONS[code] || '—';

  function kind(code, isDay) {
    if (isDay === undefined) isDay = true;
    if (code === 0) return isDay ? 'clear-day' : 'clear-night';
    if (code === 1 || code === 2) return isDay ? 'partly-day' : 'partly-night';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if (code >= 51 && code <= 57) return 'drizzle';
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'thunder';
    return 'cloudy';
  }

  const cache = new Map();

  function icon(code, isDay, size) {
    const name = kind(code, isDay);
    const key = `${name}|${size}|${T.KEY}|${D.S}`;
    let c = cache.get(key);
    if (!c) {
      if (cache.size > 300) cache.clear();
      c = render(name, size);
      cache.set(key, c);
    }
    return c;
  }

  // draw on a size×size canvas, in a 100×100 unit box
  function render(name, size) {
    const { canvas, ctx } = D.canvas(size, size);
    const k = size / 100;
    const P = (x, y) => [x * k, y * k];
    ctx.lineCap = 'round';
    if (name === 'clear-day') sun(ctx, P(50, 50), 21 * k);
    else if (name === 'clear-night') moon(ctx, P(50, 50), 30 * k);
    else if (name === 'partly-day' || name === 'partly-night') {
      if (name === 'partly-day') sun(ctx, P(37, 37), 15 * k);
      else moon(ctx, P(38, 36), 21 * k);
      cloud(ctx, P(57, 63), 68 * k, T.CLOUD, 4 * k);
    } else if (name === 'cloudy') {
      cloud(ctx, P(63, 42), 60 * k, T.CLOUD_BACK);
      cloud(ctx, P(42, 60), 72 * k, T.CLOUD, 4 * k);
    } else {
      cloud(ctx, P(50, 44), 76 * k, T.CLOUD);
      if (name === 'rain') for (const x of [34, 50, 66]) stroke(ctx, P(x, 68), P(x - 5, 84), 5.5 * k, T.RAIN);
      else if (name === 'drizzle') for (const [x, y] of [[35, 70], [51, 74], [67, 70]]) stroke(ctx, P(x, y), P(x - 2, y + 7), 5 * k, T.RAIN);
      else if (name === 'snow') for (const [x, y] of [[32, 74], [50, 84], [68, 74]]) flake(ctx, P(x, y), 8 * k);
      else if (name === 'thunder') {
        const bolt = [[52, 62], [39, 81], [49, 81], [44, 96], [62, 74], [52, 74], [58, 62]];
        ctx.fillStyle = rgb(T.BOLT);
        ctx.beginPath();
        bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
        ctx.closePath();
        ctx.fill();
      } else if (name === 'fog') {
        stroke(ctx, P(20, 74), P(74, 74), 6 * k, T.CLOUD_BACK);
        stroke(ctx, P(30, 86), P(82, 86), 6 * k, T.CLOUD_BACK);
      }
    }
    return canvas;
  }

  function stroke(ctx, a, b, w, color) {
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }

  function sun(ctx, c, r) {
    D.circle(ctx, c[0], c[1], r, T.SUN);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      stroke(ctx, [c[0] + Math.cos(a) * r * 1.45, c[1] + Math.sin(a) * r * 1.45],
        [c[0] + Math.cos(a) * r * 1.85, c[1] + Math.sin(a) * r * 1.85], r * 0.26, T.SUN);
    }
  }

  function erase(ctx, fn) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    fn();
    ctx.restore();
  }

  function moon(ctx, c, r) {
    D.circle(ctx, c[0], c[1], r, T.MOON);
    erase(ctx, () => D.circle(ctx, c[0] + r * 0.55, c[1] - r * 0.38, r * 0.82, [0, 0, 0]));
  }

  // a cloud of width w whose flat base sits at c.y + 0.2w; ``gap`` first erases a
  // slightly bigger cloud so it stands apart from the sun/moon behind it
  function cloud(ctx, c, w, color, gap) {
    const [cx, cy] = c;
    const parts = [[cx + 0.04 * w, cy - 0.06 * w, 0.25 * w], [cx - 0.25 * w, cy + 0.04 * w, 0.16 * w],
      [cx + 0.32 * w, cy + 0.06 * w, 0.14 * w]];
    const bx = cx - 0.25 * w, bw = 0.57 * w, by = cy + 0.02 * w, bh = 0.18 * w;
    const shape = (pad, col) => {
      ctx.fillStyle = rgb(col);
      ctx.beginPath();
      for (const [px, py, r] of parts) { ctx.moveTo(px + r + pad, py); ctx.arc(px, py, r + pad, 0, Math.PI * 2); }
      ctx.rect(bx - pad, by - pad, bw + 2 * pad, bh + 2 * pad);
      ctx.fill('nonzero');
    };
    if (gap) erase(ctx, () => shape(gap, [0, 0, 0]));
    shape(0, color);
  }

  function flake(ctx, c, r) {
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3 + Math.PI / 2;
      const dx = Math.cos(a) * r, dy = Math.sin(a) * r;
      stroke(ctx, [c[0] - dx, c[1] - dy], [c[0] + dx, c[1] + dy], r * 0.42, T.SNOW);
    }
  }

  TWD.icons = { condition, kind, icon };
})(typeof window !== 'undefined' ? window : globalThis);
