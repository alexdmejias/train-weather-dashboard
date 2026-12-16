// Canvas drawing helpers — what pygame gave the Python version. Everything is
// in logical units (an 800-wide canvas); D.S is device pixels per unit, so the
// same layout is crisp on any screen size.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const T = TWD.theme;
  const rgb = TWD.rgb;

  const D = TWD.draw = { S: 1 };

  D.rect = function (x, y, w, h) {
    return {
      x, y, w, h,
      get right() { return this.x + this.w; },
      get bottom() { return this.y + this.h; },
      get cx() { return this.x + this.w / 2; },
      get cy() { return this.y + this.h / 2; },
      contains(px, py) { return px >= this.x && px < this.x + this.w && py >= this.y && py < this.y + this.h; },
    };
  };

  // an offscreen canvas of w×h logical units, already scaled
  D.canvas = function (w, h, scale) {
    const S = scale || D.S;
    const c = G.document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w * S));
    c.height = Math.max(1, Math.ceil(h * S));
    const ctx = c.getContext('2d');
    ctx.scale(S, S);
    c.lw = w;
    c.lh = h;
    return { canvas: c, ctx };
  };
  D.blit = (ctx, c, x, y) => ctx.drawImage(c, x, y, c.lw, c.lh);

  // ── shapes ─────────────────────────────────────────────────────────────
  D.roundPath = function (ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  // rounded rectangle with an optional 1px border (pygame's _panel)
  D.panel = function (ctx, x, y, w, h, radius, fill, border) {
    if (border) {
      ctx.fillStyle = rgb(border);
      D.roundPath(ctx, x, y, w, h, radius);
      ctx.fill();
      if (fill) {
        ctx.fillStyle = rgb(fill);
        D.roundPath(ctx, x + 1, y + 1, w - 2, h - 2, radius - 1);
        ctx.fill();
      }
      return;
    }
    ctx.fillStyle = rgb(fill);
    D.roundPath(ctx, x, y, w, h, radius);
    ctx.fill();
  };

  D.line = function (ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = rgb(color);
    ctx.lineWidth = width || 1;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    // horizontal/vertical 1px lines sit on pixel centres like pygame's
    const o = (width || 1) % 2 ? 0.5 : 0;
    if (y1 === y2) { ctx.moveTo(x1, y1 + o); ctx.lineTo(x2 + 1, y2 + o); } else if (x1 === x2) {
      ctx.moveTo(x1 + o, y1); ctx.lineTo(x2 + o, y2 + 1);
    } else { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    ctx.stroke();
  };

  D.circle = function (ctx, cx, cy, r, color) {
    ctx.fillStyle = rgb(color);
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0.5, r), 0, Math.PI * 2);
    ctx.fill();
  };

  // A soft radial light that matches the Python version's stacked circles:
  // ``steps`` discs, the i-th of radius r·i/steps with alpha strength·(1-i/steps)^power.
  D.glow = function (ctx, cx, cy, radius, color, strength, power, steps) {
    steps = steps || 24;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    const N = 16;
    for (let s = 0; s <= N; s++) {
      const f = s / N;
      let keep = 1;     // composite of every disc that still covers radius f
      for (let i = steps; i >= 1; i--) {
        if (i / steps < f) break;
        keep *= 1 - Math.max(0, strength * (1 - i / steps) ** power) / 255;
      }
      g.addColorStop(f, rgb(color, 1 - keep));
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  };

  // ── text ───────────────────────────────────────────────────────────────
  let probe = null;
  const widths = new Map();
  function measureCtx() {
    if (!probe) probe = G.document.createElement('canvas').getContext('2d');
    return probe;
  }
  D.width = function (s, face, size) {
    const font = T.font(face, size);
    const key = font + '|' + s;
    let w = widths.get(key);
    if (w == null) {
      const ctx = measureCtx();
      ctx.font = font;
      w = ctx.measureText(s).width;
      if (widths.size > 5000) widths.clear();
      widths.set(key, w);
    }
    return w;
  };
  D.height = (face, size) => { const [a, d] = T.metrics(face, size); return a + d; };

  // draw text with its box's top-left at (x, y), like a pygame blit; returns its width.
  // align 'center' / 'right' make x the centre / right edge; valign 'middle' makes y the centre
  D.text = function (ctx, s, face, size, color, x, y, align, valign) {
    const [asc, desc] = T.metrics(face, size);
    const w = D.width(s, face, size);
    if (align === 'center') x -= w / 2;
    else if (align === 'right') x -= w;
    if (valign === 'middle') y -= (asc + desc) / 2;
    ctx.font = T.font(face, size);
    ctx.fillStyle = rgb(color);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillText(s, x, y + asc);
    return w;
  };

  // truncate with an ellipsis to fit max_w
  D.fit = function (s, face, size, maxW) {
    if (D.width(s, face, size) <= maxW) return s;
    while (s && D.width(s + '…', face, size) > maxW) s = s.slice(0, -1);
    return s.trimEnd() + '…';
  };

  // letter-spaced small caps labels
  D.trackedWidth = function (s, face, size, spacing) {
    let w = 0;
    for (const ch of s) w += D.width(ch, face, size);
    return w + spacing * Math.max(0, [...s].length - 1);
  };
  D.tracked = function (ctx, s, face, size, color, spacing, x, y) {
    for (const ch of s) {
      D.text(ctx, ch, face, size, color, x, y);
      x += D.width(ch, face, size) + spacing;
    }
    return D.trackedWidth(s, face, size, spacing);
  };
  D.trackedFit = function (s, face, size, spacing, maxW) {
    while (D.trackedWidth(s, face, size, spacing) > maxW && s.length > 2) s = s.slice(0, -2).trimEnd() + '…';
    return s;
  };

  // ── line badges ────────────────────────────────────────────────────────
  D.badge = function (ctx, label, color, d, diamond, x, y) {
    color = color || T.DEFAULT_LINE;
    ctx.fillStyle = rgb(color);
    ctx.beginPath();
    if (diamond) {
      ctx.moveTo(x + d / 2, y); ctx.lineTo(x + d, y + d / 2); ctx.lineTo(x + d / 2, y + d); ctx.lineTo(x, y + d / 2);
      ctx.closePath();
      ctx.fill();
    } else if (label.length <= 2) {
      ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      D.roundPath(ctx, x, y, d, d, d / 4);
      ctx.fill();
    }
    const lum = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2];
    let size = Math.round(d * (label.length === 1 ? 0.56 : label.length === 2 ? 0.44 : 0.33));
    if (diamond) size = Math.round(size * 0.88);
    const ink = lum > 165 ? [12, 16, 24] : [255, 255, 255];
    D.text(ctx, label.slice(0, 4), 'bold', size, ink, x + d / 2, y + d / 2 + 0.5, 'center', 'middle');
  };

  // rounded warning triangle with an exclamation mark
  D.warnIcon = function (ctx, d, color, x, y) {
    const pts = [[d / 2, d * 0.08], [d * 0.96, d * 0.9], [d * 0.04, d * 0.9]];
    ctx.fillStyle = rgb(color);
    ctx.strokeStyle = rgb(color);
    ctx.lineJoin = 'round';
    ctx.lineWidth = d * 0.12;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    const ink = [20, 16, 10];
    ctx.strokeStyle = rgb(ink);
    ctx.lineWidth = Math.max(1.5, d * 0.1);
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x + d / 2, y + d * 0.38);
    ctx.lineTo(x + d / 2, y + d * 0.62);
    ctx.stroke();
    D.circle(ctx, x + d / 2, y + d * 0.76, d * 0.06, ink);
  };
})(typeof window !== 'undefined' ? window : globalThis);
