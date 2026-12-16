// Little moments of delight drawn over the dashboard (a port of effects.py).
// They're drawn on a transparent overlay canvas above the still dashboard, so
// each frame only clears and redraws the moving bits.
//   weather   rain (with splashes), drizzle, snow (settling on the cards), fog,
//             thunder flashes, wind gusts
//   seasons   falling leaves, blossom petals, fireflies, the odd shooting star
//   holidays  Christmas lights, bats, fireworks, hearts, confetti + messages
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const T = TWD.theme, D = TWD.draw, rgb = TWD.rgb, mix = TWD.mix, time = TWD.time;
  const icons = TWD.icons;
  const TAU = Math.PI * 2;

  const PREVIEWS = ['rain', 'snow', 'wind', 'leaves', 'petals', 'fireflies', 'fog', 'thunder', 'christmas',
    'halloween', 'fireworks', 'hearts', 'confetti'];
  const st = { layers: {}, forced: null, plan: [{}, null], msg: null, snowDepth: 0 };
  const mono = () => (G.performance ? G.performance.now() : Date.now()) / 1000;
  const rnd = {
    random: Math.random,
    uniform: (a, b) => a + (b - a) * Math.random(),
    choice: arr => arr[Math.floor(Math.random() * arr.length)],
    randrange: n => Math.floor(Math.random() * n),
  };

  // ── what to play ───────────────────────────────────────────────────────
  function plan(state) {
    const mode = state.effects;
    if (st.forced && mono() < st.forced[1]) return expand(st.forced[0]);
    st.forced = null;
    if (mode === 'off') return {};
    const now = state.now;
    const p = time.parts(now);
    const key = `${Math.floor(now / 60000)}|${state.weatherVersion}|${mode}|${state.style}|${state.season}`;
    if (st.plan[1] === key) return st.plan[0];

    let out = {};
    const w = state.weather;
    if (w) {
      const k = icons.kind(w.code, w.isDay);
      if (['rain', 'drizzle', 'thunder'].includes(k)) {
        out.rain = w.code === 61 || w.code === 80 ? 0.6 : { drizzle: 0.45, rain: 0.9, thunder: 1.0 }[k];
      }
      if (k === 'thunder') out.thunder = 1.0;
      if (k === 'snow') out.snow = [71, 77, 85].includes(w.code) ? 0.6 : 1.0;
      if (k === 'fog') out.fog = 1.0;
      const mph = /km/.test(w.windUnit || 'mph') ? w.wind / 1.609 : w.wind;
      if (mph >= 14) out.wind = Math.min(1, (mph - 10) / 20);
      const season = T.seasonFor(now, state.season);
      const wet = 'rain' in out || 'snow' in out;
      if (season === 'autumn' && !((out.rain || 0) > 0.7)) out.leaves = 'wind' in out ? 0.7 : 0.45;
      if (season === 'spring' && !wet) out.petals = 0.5;
      if (season === 'summer' && !w.isDay && !wet) out.fireflies = 1.0;
      if (k === 'clear-night' || k === 'partly-night') out.shooting_star = 1.0;
    }
    if (state.holidays) for (const [name, val] of Object.entries(holidays(now, w))) out[name] = Math.max(out[name] || 0, val);
    const msg = specialMessage(now, state.specialDates, state.holidays);
    if (msg && p.hour >= 7 && ownDate(now, state.specialDates)) out.confetti = Math.max(out.confetti || 0, 0.35);
    st.msg = msg;
    if (mode === 'subtle') {
      const calm = {};
      for (const [k, v] of Object.entries(out)) if (k !== 'thunder') calm[k] = v * 0.45;
      out = calm;
    }
    st.plan = [out, key];
    return out;
  }

  function expand(name) {
    return ({ thunder: { rain: 1.0, thunder: 1.0, wind: 0.5 }, christmas: { christmas: 1.0, snow: 0.5 },
      halloween: { bats: 1.0, leaves: 0.4 }, wind: { wind: 1.0, leaves: 0.6 },
      fireworks: { fireworks: 1.0, confetti: 0.4 } })[name] || { [name]: 1.0 };
  }

  function holidays(now, w) {
    const { day: d, month: m, hour: h, minute } = time.parts(now);
    const dark = (w && !w.isDay) || h >= 17 || h < 7;
    const out = {};
    if (m === 12 && d <= 26) {
      out.christmas = 1.0;
      if (!(w && icons.kind(w.code) === 'snow')) out.snow = d === 24 || d === 25 ? 0.55 : 0.3;   // a few flurries
    }
    if (m === 10 && d >= 24 && dark) out.bats = d === 31 ? 1.0 : 0.6;
    if ((m === 12 && d === 31 && h === 23 && minute >= 55) || (m === 1 && d === 1 && h === 0)) {
      out.fireworks = 1.0; out.confetti = 0.8;
    }
    if (m === 7 && d === 4 && (h >= 21 || (h === 20 && minute >= 30))) out.fireworks = 0.8;
    if (m === 2 && d === 14) out.hearts = 0.8;
    return out;
  }

  function dateKeys(now) {
    const p = time.parts(now);
    return [`${time.pad(p.month)}-${time.pad(p.day)}`, `${p.year}-${time.pad(p.month)}-${time.pad(p.day)}`];
  }
  const ownDate = (now, dates) => dateKeys(now).some(k => dates && k in dates);

  // a greeting for today: your own dates win over holidays
  function specialMessage(now, dates, builtin) {
    for (const k of dateKeys(now)) if (dates && k in dates) return String(dates[k]);
    if (builtin === false) return null;
    const p = time.parts(now);
    const fixed = { '12-25': 'Merry Christmas!', '12-24': 'Happy Christmas Eve', '1-1': 'Happy New Year!',
      '10-31': 'Happy Halloween!', '2-14': "Happy Valentine's Day", '7-4': 'Happy Fourth of July!',
      '12-31': "Happy New Year's Eve" };
    const k = `${p.month}-${p.day}`;
    if (fixed[k]) return fixed[k];
    if (p.month === 11 && p.weekday === 4 && p.day >= 22 && p.day <= 28) return 'Happy Thanksgiving!';
    return null;
  }

  function preview(name, seconds) {
    st.forced = name ? [name, mono() + (seconds == null ? 20 : seconds)] : null;
    st.plan = [{}, null];
  }

  const showMessage = state => !!st.msg && state.effects !== 'off' && (Date.now() / 1000) % 180 < 9;
  const running = state => Object.keys(plan(state)).length > 0 || Object.keys(st.layers).length > 0 || showMessage(state);

  // ── animation ──────────────────────────────────────────────────────────
  function step(ctx, state, dt) {
    const want = plan(state);
    const layers = st.layers;
    for (const [name, val] of Object.entries(want)) {
      if (!layers[name] && LAYERS[name]) layers[name] = new LAYERS[name]();
      if (layers[name]) layers[name].target = val;
    }
    for (const name of Object.keys(layers)) if (!(name in want)) layers[name].target = 0;
    dt = Math.min(dt, 0.1);
    const env = makeEnv(want, mono());
    for (const name of ORDER) {
      const layer = layers[name];
      if (!layer) continue;
      layer.level += (layer.target - layer.level) * Math.min(1, dt * 0.8);
      layer.update(dt, env);
      layer.draw(ctx, env);
      if (layer.target === 0 && layer.done()) delete layers[name];
    }
    snowCap(ctx, env, dt, 'snow' in want);
    if (showMessage(state)) message(ctx, st.msg);
  }

  function makeEnv(want, t) {
    const w = want.wind || 0;
    const gust = 0.55 + 0.45 * Math.sin(t * 0.37) * Math.sin(t * 0.11 + 1.3);
    const wind = w ? 14 + 260 * w * (0.4 + 0.9 * gust) : 10 * Math.sin(t * 0.2);
    return { wind, t, cards: TWD.layout.CARDS.slice(), W: T.W, H: T.H, dark: T.STYLE !== 'almanac' };
  }

  function message(ctx, msg) {
    const tw = D.width(msg, 'heading', 18);
    const w = tw + 44, h = 42;
    const x = (T.W - w) / 2, y = T.H - 80;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.3)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    D.panel(ctx, x, y, w, h, h / 2, mix(T.CARD_HI, T.ACCENT, 0.18), T.ACCENT);
    ctx.restore();
    D.text(ctx, msg, 'heading', 18, T.TEXT, x + w / 2, y + h / 2, 'center', 'middle');
  }

  // ── layers ─────────────────────────────────────────────────────────────
  const P = o => Object.assign({ x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, s: 0, life: 1e9, age: 0, c: 0, ph: 0, floor: null }, o);

  class Layer {
    constructor() { this.parts = []; this.level = 0; this.target = 0; this.acc = 0; }
    done() { return !this.parts.length; }
    spawnN(dt, perSec) {      // how many to spawn this frame for a steady rate of perSec
      this.acc += perSec * dt * (this.target ? this.level : 0);
      const n = Math.floor(this.acc);
      this.acc -= n;
      return n;
    }
    update() {}
    draw() {}
  }

  const off = (p, env, margin) => {
    margin = margin == null ? 40 : margin;
    return p.y > env.H + margin || p.x < -margin * 3 || p.x > env.W + margin * 3 || p.age > p.life;
  };
  const put = (ctx, img, x, y) => ctx.drawImage(img, x, y, img.lw, img.lh);
  const putC = (ctx, img, x, y) => ctx.drawImage(img, x - img.lw / 2, y - img.lh / 2, img.lw, img.lh);

  class Rain extends Layer {
    update(dt, env) {
      for (let n = this.spawnN(dt, 150); n > 0; n--) {
        const speed = rnd.uniform(560, 760);
        let floor = env.H - rnd.uniform(0, 12), x;
        if (env.cards.length && rnd.random() < 0.35) {       // some land on top of a card
          const c = rnd.choice(env.cards);
          x = rnd.uniform(c.x + 10, c.right - 10);
          floor = c.y;
        } else {
          x = rnd.uniform(-60, env.W + 60);
        }
        this.parts.push(P({ x: x - env.wind * 0.5, y: rnd.uniform(-60, -10), vy: speed, s: rnd.choice([0, 1, 1, 2]), floor }));
      }
      const keep = [];
      for (const p of this.parts) {
        if (p.life < 1e9) { p.age += dt; if (p.age < p.life) keep.push(p); continue; }   // a splash
        p.vx = env.wind * 0.9;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y >= p.floor) keep.push(P({ x: p.x, y: p.floor, life: 0.18 }));
        else if (!off(p, env)) keep.push(p);
      }
      this.parts = keep;
    }
    draw(ctx, env) {
      const ang = Math.round(Math.atan2(env.wind * 0.9, 650) * 180 / Math.PI / 4) * 4;
      for (const p of this.parts) {
        if (p.life < 1e9) { const sp = sprites.splash(); put(ctx, sp, p.x - sp.lw / 2, p.y - sp.lh + 1); } else {
          const d = sprites.drop(ang, p.s);
          put(ctx, d, p.x - d.lw / 2, p.y - d.lh);
        }
      }
    }
  }

  class Snow extends Layer {
    update(dt, env) {
      for (let n = this.spawnN(dt, 34); n > 0; n--) {
        this.parts.push(P({ x: rnd.uniform(-80, env.W + 80), y: rnd.uniform(-20, -4), vy: rnd.uniform(26, 62),
          s: rnd.choice([1, 2, 2, 3, 3, 4]), ph: rnd.uniform(0, 6.3) }));
      }
      for (const p of this.parts) {
        p.ph += dt;
        p.x += (env.wind * (0.5 + p.s * 0.12) + Math.sin(p.ph * 1.3) * 16) * dt;
        p.y += p.vy * (0.7 + p.s * 0.1) * dt;
      }
      this.parts = this.parts.filter(p => !off(p, env));
    }
    draw(ctx) { for (const p of this.parts) putC(ctx, sprites.flake(p.s), p.x, p.y); }
  }

  class Leaves extends Layer {
    get kind() { return 'leaf'; }
    get rate() { return 1.6; }
    update(dt, env) {
      const windy = env.wind > 60;
      for (let n = this.spawnN(dt, this.rate * (windy ? 2.2 : 1)); n > 0; n--) {
        let x, y;
        if (windy && rnd.random() < 0.6) {      // blown in from the side
          [x, y] = env.wind > 0 ? [-30, rnd.uniform(0, env.H * 0.7)] : [env.W + 30, rnd.uniform(0, env.H * 0.7)];
        } else { x = rnd.uniform(-40, env.W + 40); y = -24; }
        this.parts.push(P({ x, y, vy: rnd.uniform(34, 62), a: rnd.uniform(0, 360), va: rnd.uniform(-160, 160),
          s: rnd.choice([0, 1, 2]), c: rnd.randrange(4), ph: rnd.uniform(0, 6.3) }));
      }
      for (const p of this.parts) {
        p.ph += dt;
        const flutter = Math.sin(p.ph * 2.1);
        p.x += (env.wind * 0.95 + flutter * 34) * dt;
        p.y += (p.vy + Math.cos(p.ph * 2.1) * 18) * dt;
        p.a += (p.va + flutter * 60) * dt;
      }
      this.parts = this.parts.filter(p => !off(p, env));
    }
    draw(ctx) {
      for (const p of this.parts) {
        const img = sprites.leaf(this.kind, p.c, p.s);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(-p.a * Math.PI / 180);
        ctx.drawImage(img, -img.lw / 2, -img.lh / 2, img.lw, img.lh);
        ctx.restore();
      }
    }
  }

  class Petals extends Leaves {
    get kind() { return 'petal'; }
    get rate() { return 2.2; }
  }

  class Fireflies extends Layer {
    update(dt, env) {
      const want = this.target ? Math.round(14 * this.level) : 0;
      while (this.parts.length < want) {
        this.parts.push(P({ x: rnd.uniform(20, env.W - 20), y: rnd.uniform(env.H * 0.25, env.H - 20),
          vx: rnd.uniform(-12, 12), vy: rnd.uniform(-8, 8), ph: rnd.uniform(0, 6.3), s: rnd.uniform(0.6, 1.4) }));
      }
      if (this.parts.length > want) this.parts.pop();
      for (const p of this.parts) {
        p.ph += dt * p.s;
        p.vx = Math.max(-16, Math.min(16, p.vx + rnd.uniform(-20, 20) * dt));
        p.vy = Math.max(-12, Math.min(12, p.vy + rnd.uniform(-20, 20) * dt));
        p.x = (((p.x + (p.vx + env.wind * 0.2) * dt) % env.W) + env.W) % env.W;
        p.y = Math.min(env.H - 8, Math.max(60, p.y + p.vy * dt));
      }
    }
    draw(ctx) {
      for (const p of this.parts) {
        const b = Math.max(0, Math.sin(p.ph * 1.7)) ** 2;
        putC(ctx, sprites.glow([214, 236, 120], 9, Math.floor(b * 7)), p.x, p.y);
      }
    }
  }

  class Wind extends Layer {
    update(dt, env) {
      for (let n = this.spawnN(dt, 1.4); n > 0; n--) {
        const left = env.wind >= 0;
        this.parts.push(P({ x: left ? -160 : env.W + 160, y: rnd.uniform(70, env.H - 40),
          vx: (left ? 1 : -1) * rnd.uniform(420, 620), vy: rnd.uniform(-10, 10), life: 3.0, s: rnd.randrange(3) }));
      }
      for (const p of this.parts) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      this.parts = this.parts.filter(p => p.x > -260 && p.x < env.W + 260 && p.age < p.life);
    }
    draw(ctx) {
      for (const p of this.parts) { const img = sprites.wisp(p.s, p.vx < 0); put(ctx, img, p.x - img.lw / 2, p.y); }
    }
  }

  class Fog extends Layer {
    update(dt, env) {
      while (this.parts.length < 5 && this.target) {
        this.parts.push(P({ x: rnd.uniform(-300, env.W), y: rnd.uniform(60, env.H - 60), vx: rnd.uniform(8, 18), s: rnd.randrange(2) }));
      }
      for (const p of this.parts) { p.x += (p.vx + env.wind * 0.3) * dt; if (p.x > env.W + 260) p.x = -560; }
      if (!this.target && this.level < 0.05) this.parts = [];
    }
    draw(ctx) {
      const a = Math.round(this.level * 5);
      if (a <= 0) return;
      for (const p of this.parts) putC(ctx, sprites.fog(p.s, a), p.x, p.y);
    }
  }

  class Thunder extends Layer {
    constructor() { super(); this.next = mono() + rnd.uniform(4, 10); this.flash = []; }
    done() { return !this.flash.length; }
    update(dt, env) {
      const t = env.t;
      if (this.target && t >= this.next) {
        this.flash = [[t, 0.07, 46], [t + 0.16, 0.05, 30], [t + 0.32, 0.12, 60]].slice(0, rnd.choice([2, 3]));
        this.next = t + rnd.uniform(18, 50);
      }
      this.flash = this.flash.filter(f => t < f[0] + f[1]);
    }
    draw(ctx, env) {
      for (const [start, , k] of this.flash) {
        if (start <= env.t) { ctx.fillStyle = `rgba(255,255,248,${(k / 255).toFixed(3)})`; ctx.fillRect(0, 0, env.W, env.H); }
      }
    }
  }

  class ShootingStar extends Layer {
    constructor() { super(); this.next = mono() + rnd.uniform(8, 40); }
    update(dt, env) {
      if (this.target && env.t >= this.next) {
        this.parts.push(P({ x: rnd.uniform(120, env.W - 260), y: rnd.uniform(4, 40), vx: 520, vy: 150, life: 0.9 }));
        this.next = env.t + rnd.uniform(90, 240);
      }
      for (const p of this.parts) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
      this.parts = this.parts.filter(p => p.age < p.life);
    }
    draw(ctx) {
      for (const p of this.parts) {
        const img = sprites.streak();
        ctx.globalAlpha = Math.sin(Math.PI * p.age / p.life);
        put(ctx, img, p.x - img.lw, p.y - img.lh);
        ctx.globalAlpha = 1;
      }
    }
  }

  class Bats extends Layer {
    constructor() { super(); this.acc = 0.95; }     // the first little colony shows up right away
    update(dt, env) {
      for (let n = this.spawnN(dt, 0.3); n > 0; n--) {
        const left = rnd.random() < 0.5;
        const y = rnd.uniform(30, env.H * 0.55);
        const count = rnd.choice([1, 2, 3, 4]);
        for (let i = 0; i < count; i++) {
          this.parts.push(P({ x: left ? -30 - i * 40 : env.W + 30 + i * 40, y: y + rnd.uniform(-24, 24),
            vx: (left ? 1 : -1) * rnd.uniform(110, 170), ph: rnd.uniform(0, 6.3), s: rnd.choice([0, 1]) }));
        }
      }
      for (const p of this.parts) { p.ph += dt; p.x += p.vx * dt; p.y += Math.sin(p.ph * 3) * 26 * dt; }
      this.parts = this.parts.filter(p => p.x > -200 && p.x < env.W + 200);
    }
    draw(ctx) { for (const p of this.parts) putC(ctx, sprites.bat(p.s, Math.floor(p.ph * 9) % 2), p.x, p.y); }
  }

  const SPARK_COLORS = [[255, 214, 110], [255, 110, 90], [130, 220, 120], [120, 180, 255], [255, 150, 220], [255, 255, 230]];

  class Fireworks extends Layer {
    constructor() { super(); this.next = 0; }
    update(dt, env) {
      const t = env.t;
      if (this.target && t >= this.next) {
        this.parts.push(P({ x: rnd.uniform(80, env.W - 80), y: env.H + 4, vx: rnd.uniform(-30, 30), vy: -rnd.uniform(400, 470),
          life: rnd.uniform(1.0, 1.3), c: rnd.randrange(SPARK_COLORS.length), s: -1 }));
        this.next = t + rnd.uniform(0.7, 1.8) / Math.max(0.3, this.level);
      }
      const out = [];
      for (const p of this.parts) {
        p.age += dt;
        if (p.s === -1) {          // rocket
          p.vy += 120 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.age >= p.life) {
            const n = 56;
            for (let i = 0; i < n; i++) {
              const ang = i / n * TAU + rnd.uniform(-0.05, 0.05), sp = rnd.uniform(90, 150);
              out.push(P({ x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: rnd.uniform(1.2, 1.8),
                c: rnd.random() < 0.85 ? p.c : 5, s: 1 }));
            }
            continue;
          }
        } else {
          p.vx *= 1 - 1.2 * dt;
          p.vy = p.vy * (1 - 1.2 * dt) + 70 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.age >= p.life) continue;
        }
        out.push(p);
      }
      this.parts = out;
    }
    draw(ctx) {
      for (const p of this.parts) {
        if (p.s === -1) { putC(ctx, sprites.glow([255, 236, 200], 3, 6), p.x, p.y); continue; }
        const fade = 1 - p.age / p.life;
        if (fade < 0.35 && Math.floor(p.age * 20) % 3 === 0) continue;     // crackle as they die
        const lv = Math.max(1, Math.round(fade * 7));
        for (const [back, dim] of [[0.09, 3], [0.045, 1]]) {
          putC(ctx, sprites.glow(SPARK_COLORS[p.c], 4, Math.max(1, lv - dim)), p.x - p.vx * back, p.y - p.vy * back);
        }
        putC(ctx, sprites.glow(SPARK_COLORS[p.c], 6, lv), p.x, p.y);
      }
    }
  }

  class Hearts extends Layer {
    update(dt, env) {
      for (let n = this.spawnN(dt, 1.4); n > 0; n--) {
        this.parts.push(P({ x: rnd.uniform(20, env.W - 20), y: env.H + 20, vy: -rnd.uniform(26, 44), ph: rnd.uniform(0, 6.3),
          s: rnd.choice([0, 1, 2]), c: rnd.randrange(3) }));
      }
      for (const p of this.parts) { p.ph += dt; p.x += (Math.sin(p.ph * 1.5) * 22 + env.wind * 0.3) * dt; p.y += p.vy * dt; }
      this.parts = this.parts.filter(p => p.y > -30);
    }
    draw(ctx) { for (const p of this.parts) putC(ctx, sprites.heart(p.s, p.c), p.x, p.y); }
  }

  const CONFETTI = [[240, 90, 80], [255, 196, 70], [110, 200, 140], [110, 160, 250], [240, 130, 200], [250, 240, 220]];

  class Confetti extends Layer {
    update(dt, env) {
      for (let n = this.spawnN(dt, 40); n > 0; n--) {
        this.parts.push(P({ x: rnd.uniform(-20, env.W + 20), y: -10, vx: rnd.uniform(-30, 30), vy: rnd.uniform(60, 110),
          ph: rnd.uniform(0, 6.3), va: rnd.uniform(4, 9), c: rnd.randrange(CONFETTI.length), s: rnd.choice([4, 5, 6]) }));
      }
      for (const p of this.parts) {
        p.ph += p.va * dt;
        p.x += (p.vx + env.wind * 0.6 + Math.sin(p.ph * 0.5) * 20) * dt;
        p.y += p.vy * dt;
      }
      this.parts = this.parts.filter(p => !off(p, env));
    }
    draw(ctx) {
      for (const p of this.parts) {
        const h = Math.max(1, Math.round(Math.abs(Math.cos(p.ph)) * p.s * 1.6));
        ctx.fillStyle = rgb(Math.cos(p.ph) > 0 ? CONFETTI[p.c] : mix(CONFETTI[p.c], [0, 0, 0], 0.25));
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s, h);
      }
    }
  }

  const BULBS = [[255, 84, 70], [90, 210, 110], [255, 200, 80], [90, 160, 255], [255, 140, 200]];

  class Christmas extends Layer {      // string lights along the top of each card, twinkling
    done() { return this.level < 0.03; }
    draw(ctx, env) {
      if (this.level < 0.03) return;
      for (const r of env.cards) {
        const [wire, bulbs] = sprites.string(r.w);
        put(ctx, wire, r.x, r.y - 4);
        bulbs.forEach(([bx, by], i) => {
          const ph = (Math.sin(env.t * (1.1 + ((i * 7) % 5) * 0.23) + i * 1.7) + 1) / 2;
          const level = Math.round((0.35 + 0.65 * ph) * this.level * 7);
          const col = BULBS[i % BULBS.length];
          putC(ctx, sprites.glow(col, 9, Math.max(1, level)), r.x + bx, r.y + by);
          const b = sprites.bulb(col);
          put(ctx, b, r.x + bx - b.lw / 2, r.y + by - 3);
        });
      }
    }
  }

  const LAYERS = { fog: Fog, fireflies: Fireflies, shooting_star: ShootingStar, wind: Wind, leaves: Leaves,
    petals: Petals, snow: Snow, rain: Rain, bats: Bats, fireworks: Fireworks, hearts: Hearts, confetti: Confetti,
    christmas: Christmas, thunder: Thunder };
  const ORDER = ['fog', 'shooting_star', 'fireworks', 'fireflies', 'wind', 'bats', 'christmas', 'leaves', 'petals',
    'hearts', 'snow', 'rain', 'confetti', 'thunder'];

  // snow slowly settles on top of the cards while it snows, and melts after
  function snowCap(ctx, env, dt, snowing) {
    st.snowDepth = snowing ? Math.min(7, st.snowDepth + dt / 25) : Math.max(0, st.snowDepth - dt / 10);
    if (st.snowDepth < 0.5) return;
    for (const r of env.cards) {
      const img = sprites.cap(r.w, Math.floor(st.snowDepth));
      put(ctx, img, r.x, r.y - img.lh + 3);
    }
  }

  // ── sprites (drawn once, cached until the look or screen size changes) ──
  const spr = new Map();
  let sprKey = null;
  function cached(key, make) {
    const k = `${T.KEY}|${D.S}`;
    if (sprKey !== k) { spr.clear(); sprKey = k; }
    let v = spr.get(key);
    if (v === undefined) { v = make(); spr.set(key, v); }
    return v;
  }

  const sprites = {
    drop(angle, size) {
      return cached(`drop${angle},${size}`, () => {
        const ln = 16 + size * 5;
        const dx = Math.tan(angle * Math.PI / 180) * ln;
        const w = Math.floor(Math.abs(dx)) + 6;
        const { canvas, ctx } = D.canvas(w, ln + 2);
        const x0 = 3 + (dx < 0 ? Math.abs(dx) : 0);
        ctx.strokeStyle = rgb(mix(T.RAIN, [255, 255, 255], 0.35), (150 + size * 30) / 255);
        ctx.lineWidth = 0.5 + (1 + size * 0.3) * 0.5;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, 1); ctx.lineTo(x0 + dx, ln + 1); ctx.stroke();
        return canvas;
      });
    },
    splash() {
      return cached('splash', () => {
        const { canvas, ctx } = D.canvas(12, 6);
        ctx.strokeStyle = rgb(mix(T.RAIN, [255, 255, 255], 0.35), 170 / 255);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(6, 6, 5, 4, 0, Math.PI + 25 * Math.PI / 180, Math.PI + 155 * Math.PI / 180);
        ctx.stroke();
        return canvas;
      });
    },
    flake(size) {
      return cached(`flake${size}`, () => {
        const d = size * 2 + 6;
        const { canvas, ctx } = D.canvas(d, d);
        const snow = T.STYLE !== 'almanac' ? T.SNOW : [255, 255, 255];
        D.circle(ctx, d / 2, d / 2, size + 2, [...snow, 60]);
        D.circle(ctx, d / 2, d / 2, size * 0.8, [...snow, 235]);
        return canvas;
      });
    },
    leaf(kind, color, size) {
      return cached(`leaf${kind},${color},${size}`, () => {
        const r = kind === 'leaf' ? 9 + size * 2 : 5 + size;
        const d = r * 2 + 4;
        const { canvas, ctx } = D.canvas(d, d);
        const c = d / 2;
        if (kind === 'leaf') {
          const col = LEAF_COLORS[color];
          ctx.fillStyle = rgb(col);
          ctx.beginPath();
          for (let i = 0; i < 28; i++) {
            const a = i / 28 * TAU, w = 0.5 + 0.12 * Math.cos(a * 5);
            const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r * w;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = rgb(mix(col, [60, 30, 12], 0.45));
          ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(c - r * 1.15, c); ctx.lineTo(c + r * 0.8, c); ctx.stroke();
        } else {
          const col = PETAL_COLORS[color];
          ctx.fillStyle = rgb(col);
          ctx.beginPath(); ctx.ellipse(c, c, r, r * 0.62, 0, 0, TAU); ctx.fill();
          ctx.fillStyle = rgb(mix(col, [255, 255, 255], 0.5));
          ctx.beginPath(); ctx.ellipse(c - r * 0.15, c, r * 0.45, r * 0.25, 0, 0, TAU); ctx.fill();
        }
        return canvas;
      });
    },
    // soft dot; level 1–7 is brightness
    glow(color, radius, level) {
      level = Math.max(0, Math.min(7, level));
      return cached(`glow${color},${radius},${level}`, () => {
        const d = radius * 2 + 2;
        const { canvas, ctx } = D.canvas(d, d);
        if (level) {
          D.glow(ctx, d / 2, d / 2, radius, color, 255 * level / 7, 1.6, radius);
          D.circle(ctx, d / 2, d / 2, Math.max(1, radius / 4), [...mix(color, [255, 255, 255], 0.6), Math.round(255 * level / 7)]);
        }
        return canvas;
      });
    },
    wisp(variant, flip) {
      return cached(`wisp${variant},${flip}`, () => {
        const w = 200, h = 26;
        const { canvas, ctx } = D.canvas(w, h);
        const col = T.STYLE !== 'almanac' ? T.TEXT : T.MUTED;
        const f = [1.0, 1.6, 2.3][variant];
        const pts = [];
        for (let x = 0; x < w; x += 4) pts.push([x, h / 2 + Math.sin(x / w * Math.PI * f) * 4 * (x / w)]);
        if (flip) { ctx.translate(w, 0); ctx.scale(-1, 1); }
        ctx.lineWidth = 1.2;
        ctx.lineCap = 'round';
        for (let i = 0; i < pts.length - 1; i++) {
          ctx.strokeStyle = rgb(col, 70 * Math.sin(Math.PI * i / (pts.length - 1)) / 255);
          ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
        }
        return canvas;
      });
    },
    fog(variant, level) {
      return cached(`fog${variant},${level}`, () => {
        const [w, h] = variant === 0 ? [520, 120] : [420, 90];
        const { canvas, ctx } = D.canvas(w, h);
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(1, h / w);
        D.glow(ctx, 0, 0, w / 2, mix(T.CLOUD_BACK, T.TEXT, 0.3), Math.min(5, level) * 9, 1.3, 24);
        ctx.restore();
        return canvas;
      });
    },
    streak() {
      return cached('streak', () => {
        const w = 130, h = 38;
        const { canvas, ctx } = D.canvas(w, h);
        for (let i = 0; i < 40; i++) {
          const f = i / 40;
          D.circle(ctx, f * (w - 4) + 2, f * (h - 4) + 2, Math.max(0.4, f * 1.8), [255, 250, 236, Math.round(230 * f * f)]);
        }
        return canvas;
      });
    },
    bat(size, frame) {
      return cached(`bat${size},${frame}`, () => {
        const [w, h] = size === 0 ? [38, 19] : [50, 25];
        const { canvas, ctx } = D.canvas(w, h);
        const col = mix(T.BG_TOP, T.TEXT, T.STYLE !== 'almanac' ? 0.5 : 0.85);
        const cx = w / 2, cy = h / 2;
        const wy = frame ? -h * 0.35 : h * 0.25;
        ctx.fillStyle = rgb(col);
        for (const sign of [-1, 1]) {
          const pts = [[cx, cy], [cx + sign * w * 0.5, cy + wy], [cx + sign * w * 0.36, cy + wy * 0.2 + h * 0.12],
            [cx + sign * w * 0.22, cy + h * 0.2], [cx + sign * w * 0.1, cy + h * 0.12]];
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          ctx.closePath(); ctx.fill();
        }
        ctx.beginPath(); ctx.ellipse(cx, cy + h * 0.025, w * 0.07, h * 0.275, 0, 0, TAU); ctx.fill();
        return canvas;
      });
    },
    heart(size, color) {
      return cached(`heart${size},${color}`, () => {
        const d = 12 + size * 4;
        const { canvas, ctx } = D.canvas(d, d);
        const col = [[236, 96, 110], [250, 150, 170], [214, 70, 90]][color];
        ctx.globalAlpha = 210 / 255;
        ctx.fillStyle = rgb(col);
        ctx.beginPath();
        ctx.arc(d * 0.3, d * 0.36, d * 0.27, 0, TAU);
        ctx.arc(d * 0.7, d * 0.36, d * 0.27, 0, TAU);
        ctx.moveTo(d * 0.05, d * 0.44); ctx.lineTo(d * 0.95, d * 0.44); ctx.lineTo(d * 0.5, d * 0.92);
        ctx.fill('nonzero');
        return canvas;
      });
    },
    bulb(color) {
      return cached(`bulb${color}`, () => {
        const { canvas, ctx } = D.canvas(6, 9);
        ctx.fillStyle = rgb([70, 74, 60]);
        ctx.fillRect(1.5, 0, 3, 2.5);
        ctx.fillStyle = rgb(color);
        ctx.beginPath(); ctx.ellipse(3, 5.5, 3, 3.5, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = rgb(mix(color, [255, 255, 255], 0.6));
        ctx.beginPath(); ctx.ellipse(2.3, 4.3, 0.8, 1.3, 0, 0, TAU); ctx.fill();
        return canvas;
      });
    },
    // wire + bulb positions for lights draped along the top of a card ``w`` wide
    string(w) {
      return cached(`string${w}`, () => {
        const n = Math.max(2, Math.round((w - 40) / 34));
        const xs = Array.from({ length: n + 1 }, (_, i) => 20 + i * (w - 40) / n);
        const { canvas, ctx } = D.canvas(w, 20);
        ctx.strokeStyle = rgb(T.STYLE !== 'almanac' ? [46, 70, 44] : [70, 96, 64]);
        ctx.lineWidth = 1.5;
        const bulbs = [];
        for (let i = 0; i < xs.length - 1; i++) {
          const a = xs[i], b = xs[i + 1];
          ctx.beginPath();
          for (let j = 0; j <= 12; j++) {
            const f = j / 12, x = a + (b - a) * f, y = 4 + 9 * 4 * f * (1 - f);
            j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.stroke();
          bulbs.push([(a + b) / 2, 12]);
        }
        return [canvas, bulbs];
      });
    },
    cap(width, depth) {
      return cached(`cap${width},${depth}`, () => {
        const h = depth + 6;
        const { canvas, ctx } = D.canvas(width, h);
        const white = [250, 250, 252];
        const shade = mix(white, [150, 160, 190], 0.35);
        const rr = TWD.rng(width);
        ctx.fillStyle = rgb(shade);
        D.roundPath(ctx, 10, h - 4, width - 20, 4, 2);
        ctx.fill();
        for (let x = 14; x < width - 14; x += rr.uniform(6, 12)) D.circle(ctx, x, h - 3, depth * rr.uniform(0.7, 1.15) + 2, white);
        ctx.fillStyle = rgb(white);
        ctx.fillRect(12, h - 5, width - 24, 4);
        return canvas;
      });
    },
  };
  const LEAF_COLORS = [[214, 104, 48], [232, 156, 64], [176, 74, 44], [196, 138, 60]];
  const PETAL_COLORS = [[244, 178, 186], [250, 210, 214], [236, 150, 170], [255, 236, 240]];

  TWD.effects = { PREVIEWS, plan, holidays, specialMessage, preview, running, step };
})(typeof window !== 'undefined' ? window : globalThis);
