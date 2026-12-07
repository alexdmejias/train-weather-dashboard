// Seasonal backdrops for the cozy styles (a port of scenery.py), drawn once
// per look into an offscreen canvas.
//   hearth:  warm gradient, lamp glow behind the clock, a few seasonal motifs
//   almanac: paper gradient with faint motifs
//   window:  an evening landscape (sky, hills, trees, a lit house) under frosted cards
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const T = TWD.theme, D = TWD.draw, rgb = TWD.rgb, mix = TWD.mix;
  const TAU = Math.PI * 2;

  const cache = new Map();

  function background() {
    const key = `${T.KEY}|${D.S}`;
    if (!cache.has(key)) {
      if (cache.size > 8) cache.clear();
      cache.set(key, T.STYLE === 'window' ? landscape() : plain());
    }
    return cache.get(key);
  }

  function gradient(ctx, top, bottom, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgb(top));
    g.addColorStop(1, rgb(bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function plain() {
    const { W, H } = T;
    const { canvas, ctx } = D.canvas(W, H);
    gradient(ctx, T.BG_TOP, T.BG_BOTTOM, W, H);
    if (T.STYLE === 'classic') return canvas;
    const dark = T.STYLE !== 'almanac';
    if (dark) D.glow(ctx, 150, 40, 340, T.GLOW, 30, 1.8, 32);    // lamplight behind the clock
    // motifs in the margins nothing is drawn over (edges, card gap, tabs strip)
    const rnd = TWD.rng(T.SEASON);
    const sy = H / 480;
    const spots = [[11, 128], [11, 330], [789, 214], [789, 402], [493, 150], [493, 372],
      [150, H - 10], [600, H - 10], [240, 86], [680, 86]];
    const alpha = dark ? 150 / 255 : 120 / 255;
    spots.forEach(([x, y], i) => {
      const yy = y >= 470 || y === 86 ? y : y * sy;
      motif(ctx, x, yy + rnd.randint(-5, 5), rnd.uniform(6, 7.5), rnd.uniform(0, TAU), T.DECOR[i % T.DECOR.length], alpha);
    });
    return canvas;
  }

  // ── window: an evening landscape ───────────────────────────────────────
  const SCENES = {
    //         sky top,       sky horizon,     far hills,      near hills,      trees
    autumn: [[44, 28, 38], [150, 82, 52], [98, 52, 40], [64, 36, 28], [[196, 84, 40], [222, 134, 52], [150, 58, 36]]],
    winter: [[20, 20, 38], [70, 58, 90], [86, 84, 110], [124, 122, 146], [[34, 48, 52], [40, 58, 60]]],
    spring: [[30, 38, 50], [150, 128, 130], [78, 104, 72], [52, 76, 50], [[236, 170, 182], [246, 200, 206], [210, 140, 160]]],
    summer: [[48, 28, 52], [232, 142, 82], [150, 84, 60], [96, 58, 44], [[70, 96, 52], [88, 112, 58]]],
  };

  function landscape() {
    const { W, H } = T;
    const [skyTop, horizon, far, near, trees] = SCENES[T.SEASON];
    const { canvas, ctx } = D.canvas(W, H);
    gradient(ctx, skyTop, horizon, W, H);
    const rnd = TWD.rng(T.SEASON);
    const sy = H / 480;
    const farBase = 300 * sy, nearBase = 372 * sy;

    if (T.SEASON === 'winter' || T.SEASON === 'spring') {      // a moon in the gap of the header
      D.glow(ctx, 452, 44, 90, [250, 236, 210], 46, 1.8, 32);
      D.circle(ctx, 452, 44, 15, [248, 238, 216]);
    } else {
      D.glow(ctx, 610, 330 * sy, 300, T.GLOW, 60, 1.8, 32);
      D.circle(ctx, 610, 330 * sy, 38, mix([255, 210, 140], horizon, 0.2));
    }
    if (T.SEASON === 'winter') {
      for (let i = 0; i < 60; i++) {
        const x = rnd.randrange(W), y = rnd.randrange(250);
        ctx.fillStyle = rgb(mix(skyTop, [240, 236, 250], rnd.uniform(0.3, 0.8)));
        ctx.fillRect(x, y, 1, 1);
      }
    }
    hill(ctx, far, farBase, 26, 0.9, 1.3);
    hill(ctx, near, nearBase, 34, 2.1, 4.0);
    for (let i = 0; i < 13; i++) {
      const x = rnd.uniform(-20, W + 20);
      tree(ctx, x, ridge(x, nearBase, 34, 2.1, 4.0) + 6, rnd.uniform(26, 44), rnd.choice(trees));
    }
    const hx = 168;
    house(ctx, hx, ridge(hx, farBase, 26, 0.9, 1.3) + 4, mix(far, [20, 12, 10], 0.45));

    for (let i = 0; i < 26; i++) {      // falling things, clear of the header and tabs strip
      const x = rnd.uniform(0, W), y = rnd.uniform(86, H - 30);
      motif(ctx, x, y, rnd.uniform(6, 10), rnd.uniform(0, TAU), rnd.choice(T.DECOR), 170 / 255);
    }
    // gentle vignette so text near the edges stays readable, and a darker floor under the tabs
    for (let i = 0; i < 40; i++) {
      ctx.strokeStyle = rgb([0, 0, 0], 70 * (1 - i / 40) ** 2 / 255);
      ctx.lineWidth = 1;
      ctx.strokeRect(i + 0.5, i + 0.5, W - 2 * i - 1, H - 2 * i - 1);
    }
    const floor = ctx.createLinearGradient(0, H - 70, 0, H);
    for (let s = 0; s <= 8; s++) floor.addColorStop(s / 8, rgb([0, 0, 0], 150 * (s / 8) ** 1.4 / 255));
    ctx.fillStyle = floor;
    ctx.fillRect(0, H - 70, W, 70);
    return canvas;
  }

  function ridge(x, base, amp, f1, f2) {
    const W = T.W;
    return base - amp * (0.6 * Math.sin(x / W * Math.PI * f1 + 0.7) + 0.4 * Math.sin(x / W * Math.PI * f2 + 2.1));
  }

  function hill(ctx, color, base, amp, f1, f2) {
    ctx.fillStyle = rgb(color);
    ctx.beginPath();
    ctx.moveTo(0, T.H);
    for (let x = 0; x <= T.W + 4; x += 4) ctx.lineTo(x, ridge(x, base, amp, f1, f2));
    ctx.lineTo(T.W, T.H);
    ctx.closePath();
    ctx.fill();
  }

  function poly(ctx, pts, color) {
    ctx.fillStyle = rgb(color);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
  }

  function tree(ctx, x, base, h, color) {
    const trunk = mix(color, [30, 20, 16], 0.7);
    ctx.fillStyle = rgb(trunk);
    if (T.SEASON === 'winter') {       // pines with a dusting of snow
      ctx.fillRect(x - h * 0.05, base - h * 0.2, h * 0.1, h * 0.25);
      for (const [w, y] of [[0.55, 0.15], [0.42, 0.42], [0.28, 0.68]]) {
        const top = base - h * (y + 0.38);
        poly(ctx, [[x, top], [x + h * w / 2 + h * 0.08, base - h * y], [x - h * w / 2 - h * 0.08, base - h * y]], color);
        poly(ctx, [[x, top], [x + h * 0.08, top + h * 0.12], [x - h * 0.08, top + h * 0.12]], [226, 224, 236]);
      }
      return;
    }
    ctx.fillRect(x - h * 0.05, base - h * 0.5, h * 0.1, h * 0.55);
    const r = h * 0.3;
    for (const [dx, dy, rr] of [[0, -0.62, 1.0], [-0.22, -0.48, 0.75], [0.22, -0.5, 0.75]]) {
      D.circle(ctx, x + dx * h, base + dy * h, r * rr, color);
    }
  }

  function house(ctx, x, base, color) {
    const w = 26, h = 16;
    ctx.fillStyle = rgb(color);
    ctx.fillRect(x - w / 2, base - h, w, h);
    poly(ctx, [[x - w / 2 - 3, base - h], [x, base - h - 13], [x + w / 2 + 3, base - h]], color);
    ctx.fillStyle = rgb(color);
    ctx.fillRect(x + 5, base - h - 12, 4, 8);     // chimney
    ctx.fillStyle = rgb([255, 208, 120]);
    ctx.fillRect(x - 8, base - h + 4, 6, 6);
    ctx.fillRect(x + 3, base - h + 4, 6, 6);
  }

  // one seasonal motif: leaf (autumn), snowflake (winter), blossom (spring), firefly (summer)
  function motif(ctx, x, y, size, angle, color, alpha) {
    const r = size;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(-angle);
    if (T.SEASON === 'autumn') {
      ctx.beginPath();
      for (let i = 0; i < 24; i++) {
        const t = i / 24 * TAU;
        const w = 0.48 + 0.12 * Math.cos(t * 5);
        const px = Math.cos(t) * r, py = Math.sin(t) * r * w;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = rgb(color);
      ctx.fill();
      ctx.strokeStyle = rgb(mix(color, [40, 20, 10], 0.4));
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-r * 1.1, 0);
      ctx.lineTo(r * 0.8, 0);
      ctx.stroke();
    } else if (T.SEASON === 'winter') {
      ctx.strokeStyle = rgb(color);
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3, dx = Math.cos(a) * r * 0.8, dy = Math.sin(a) * r * 0.8;
        ctx.beginPath();
        ctx.moveTo(-dx, -dy);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      }
      D.circle(ctx, 0, 0, r * 0.18, color);
    } else if (T.SEASON === 'spring') {
      for (let i = 0; i < 5; i++) {
        const a = i * TAU / 5;
        D.circle(ctx, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42, r * 0.34, color);
      }
      D.circle(ctx, 0, 0, r * 0.18, mix(color, [255, 236, 160], 0.7));
    } else {
      D.glow(ctx, 0, 0, r, color, 120, 1.5, 10);
      D.circle(ctx, 0, 0, r * 0.16, [255, 246, 200]);
    }
    ctx.restore();
  }

  TWD.scenery = { background };
})(typeof window !== 'undefined' ? window : globalThis);
