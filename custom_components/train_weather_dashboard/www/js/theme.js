// Colours, fonts and spacing — a port of theme.py. ``T.use(style, season)``
// swaps the palette in place; the layout calls it before every frame.
(function (G) {
  'use strict';
  const TWD = G.TWD = G.TWD || {};
  const mix = TWD.mix;

  const T = TWD.theme = {
    W: 800, H: 480,       // logical canvas; H grows to fill taller screens (1280×800 → 800×500)
    PAD: 22, GAP: 14, RADIUS: 18,
    STYLES: {
      classic: 'The original cool, dark look',
      hearth: 'Warm dark cards and lamplight, serif numbers',
      almanac: 'Light paper and ink, like a printed almanac',
      window: 'Frosted cards over a seasonal evening landscape',
    },
    SEASONS: ['autumn', 'winter', 'spring', 'summer'],
    STYLE: 'classic', SEASON: 'autumn', KEY: null,
  };

  const CLASSIC = {
    BG_TOP: [10, 13, 20], BG_BOTTOM: [15, 19, 29], CARD: [21, 26, 38], CARD_HI: [28, 34, 49],
    CARD_BORDER: [35, 42, 58], DIVIDER: [33, 40, 55],
    TEXT: [236, 240, 246], TEXT_SOFT: [196, 203, 216], MUTED: [139, 149, 168], FAINT: [86, 95, 114],
    ACCENT: [110, 168, 254], GOOD: [64, 210, 140], WARN: [245, 182, 66], BAD: [240, 104, 104],
    SUN: [255, 196, 70], MOON: [220, 228, 246], CLOUD: [214, 221, 233], CLOUD_BACK: [139, 151, 172],
    RAIN: [98, 160, 255], SNOW: [232, 240, 252], BOLT: [255, 210, 80],
    TEMP_COLD: [98, 160, 255], TEMP_MILD: [110, 214, 190], TEMP_WARM: [255, 182, 80],
    DEFAULT_LINE: [120, 132, 156],
    TOAST: [44, 52, 70], TOAST_EDGE: [70, 80, 102], GLOW: [255, 196, 70],
    CARD_ALPHA: 255, CARD_SHADOW: 0, DECOR: [],
  };

  const DARK = {
    autumn: {
      BG_TOP: [33, 22, 16], BG_BOTTOM: [22, 15, 11], CARD: [44, 31, 23], CARD_HI: [60, 42, 31],
      CARD_BORDER: [70, 51, 38], DIVIDER: [64, 47, 35], TEXT: [248, 236, 218], TEXT_SOFT: [228, 210, 186],
      MUTED: [180, 154, 126], FAINT: [124, 102, 82], ACCENT: [236, 146, 70], GLOW: [255, 150, 60],
      DECOR: [[214, 104, 48], [232, 156, 64], [176, 74, 44], [196, 138, 60]],
    },
    winter: {
      BG_TOP: [26, 22, 34], BG_BOTTOM: [17, 15, 24], CARD: [38, 33, 48], CARD_HI: [52, 45, 64],
      CARD_BORDER: [62, 55, 76], DIVIDER: [58, 51, 72], TEXT: [246, 240, 230], TEXT_SOFT: [222, 212, 204],
      MUTED: [166, 154, 164], FAINT: [112, 102, 118], ACCENT: [236, 188, 112], BAD: [222, 92, 96],
      GLOW: [255, 186, 100], DECOR: [[236, 232, 240], [210, 204, 222], [196, 72, 82]],
    },
    spring: {
      BG_TOP: [25, 29, 22], BG_BOTTOM: [18, 21, 16], CARD: [36, 42, 32], CARD_HI: [49, 57, 43],
      CARD_BORDER: [60, 70, 52], DIVIDER: [56, 65, 48], TEXT: [246, 242, 228], TEXT_SOFT: [224, 220, 198],
      MUTED: [166, 172, 146], FAINT: [110, 118, 96], ACCENT: [240, 156, 146], GOOD: [150, 204, 120],
      GLOW: [250, 214, 150], DECOR: [[244, 178, 186], [250, 210, 214], [226, 140, 156]],
    },
    summer: {
      BG_TOP: [36, 22, 19], BG_BOTTOM: [24, 15, 14], CARD: [50, 32, 27], CARD_HI: [67, 43, 35],
      CARD_BORDER: [80, 53, 43], DIVIDER: [74, 49, 40], TEXT: [252, 238, 222], TEXT_SOFT: [232, 210, 190],
      MUTED: [192, 156, 134], FAINT: [130, 100, 86], ACCENT: [252, 176, 84], GLOW: [255, 172, 92],
      DECOR: [[255, 222, 120], [255, 200, 96]],
    },
  };
  const DARK_COMMON = {
    GOOD: [156, 196, 110], WARN: [244, 184, 76], BAD: [232, 106, 82],
    SUN: [255, 192, 84], MOON: [246, 234, 206], CLOUD: [226, 214, 200], CLOUD_BACK: [150, 134, 122],
    RAIN: [132, 176, 214], SNOW: [244, 240, 234], BOLT: [255, 206, 90],
    TEMP_COLD: [132, 176, 214], TEMP_MILD: [170, 196, 140], TEMP_WARM: [250, 170, 80],
  };
  const LIGHT = {
    autumn: { BG_TOP: [243, 232, 212], BG_BOTTOM: [235, 220, 194], CARD: [250, 243, 229],
      CARD_HI: [240, 226, 202], CARD_BORDER: [224, 206, 178], DIVIDER: [226, 210, 184],
      TEXT: [54, 37, 26], TEXT_SOFT: [94, 68, 50], MUTED: [130, 105, 84], FAINT: [172, 150, 126],
      ACCENT: [184, 82, 34], DECOR: [[196, 96, 44], [214, 140, 56], [160, 70, 40], [184, 128, 52]] },
    winter: { BG_TOP: [238, 233, 226], BG_BOTTOM: [228, 221, 212], CARD: [249, 246, 241],
      CARD_HI: [236, 230, 222], CARD_BORDER: [216, 208, 198], DIVIDER: [222, 214, 204],
      TEXT: [40, 34, 46], TEXT_SOFT: [78, 68, 82], MUTED: [122, 112, 122], FAINT: [166, 156, 162],
      ACCENT: [162, 46, 56], DECOR: [[150, 162, 186], [186, 194, 210], [162, 46, 56]] },
    spring: { BG_TOP: [240, 238, 222], BG_BOTTOM: [229, 229, 208], CARD: [249, 248, 237],
      CARD_HI: [234, 236, 216], CARD_BORDER: [212, 216, 190], DIVIDER: [218, 222, 198],
      TEXT: [42, 50, 36], TEXT_SOFT: [74, 86, 62], MUTED: [116, 124, 100], FAINT: [160, 166, 142],
      ACCENT: [190, 84, 104], DECOR: [[232, 150, 166], [240, 190, 198], [132, 168, 108]] },
    summer: { BG_TOP: [248, 234, 212], BG_BOTTOM: [240, 220, 190], CARD: [252, 245, 232],
      CARD_HI: [244, 228, 202], CARD_BORDER: [230, 208, 176], DIVIDER: [232, 214, 186],
      TEXT: [62, 36, 24], TEXT_SOFT: [102, 66, 46], MUTED: [140, 104, 80], FAINT: [182, 148, 120],
      ACCENT: [196, 92, 36], DECOR: [[228, 166, 60], [214, 120, 60]] },
  };
  const LIGHT_COMMON = {
    GOOD: [70, 132, 64], WARN: [196, 128, 20], BAD: [186, 58, 48],
    SUN: [238, 160, 40], MOON: [150, 136, 160], CLOUD: [184, 172, 160], CLOUD_BACK: [150, 136, 122],
    RAIN: [70, 120, 172], SNOW: [132, 150, 178], BOLT: [232, 160, 30],
    TEMP_COLD: [84, 132, 182], TEMP_MILD: [120, 160, 100], TEMP_WARM: [220, 132, 52],
    TOAST: [62, 46, 36], TOAST_EDGE: [62, 46, 36], CARD_SHADOW: 26,
  };

  // ── fonts ──────────────────────────────────────────────────────────────
  // Each face is its own family ("TWD-semibold"), so nothing depends on the
  // browser matching weights. Semantic faces ("heading", "display-*") are
  // remapped to Fraunces by the cozy styles.
  const SERIF_FACES = { heading: 'serif-text', 'display-semibold': 'serif-semibold',
    'display-light': 'serif-light', display: 'serif' };
  T.FACE_MAP = { heading: 'semibold' };
  const METRICS = {};       // face → [ascent, descent] per 1px of size

  T.face = f => T.FACE_MAP[f] || f;
  T.font = (face, size) => `${size}px "TWD-${T.face(face)}"`;
  // [ascent, descent] in px — where pygame would put the top of the text box
  T.metrics = function (face, size) {
    const m = METRICS[T.face(face)] || (T.face(face).startsWith('serif') ? [0.978, 0.255] : [0.969, 0.242]);
    return [m[0] * size, m[1] * size];
  };

  T.loadFonts = async function () {
    const data = TWD.FONT_DATA || {};
    if (typeof FontFace === 'undefined' || !G.document) return;
    const probe = G.document.createElement('canvas').getContext('2d');
    await Promise.all(Object.entries(data).map(async ([face, b64]) => {
      try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const ff = new FontFace(`TWD-${face}`, bytes.buffer);
        await ff.load();
        G.document.fonts.add(ff);
        probe.font = `100px "TWD-${face}"`;
        const m = probe.measureText('Hg');
        if (m.fontBoundingBoxAscent) METRICS[face] = [m.fontBoundingBoxAscent / 100, m.fontBoundingBoxDescent / 100];
      } catch (e) {
        console.warn(`[fonts] ${face}: ${e}`);
      }
    }));
  };

  T.seasonFor = function (ms, season) {
    if (T.SEASONS.includes(season)) return season;
    return ['winter', 'spring', 'summer', 'autumn'][Math.floor((TWD.time.parts(ms).month % 12) / 3)];
  };

  T.use = function (style, season) {
    style = T.STYLES[style] ? style : 'classic';
    season = T.SEASONS.includes(season) ? season : 'autumn';
    const key = style + ':' + (style !== 'classic' ? season : '') + ':' + T.H;
    if (key === T.KEY) return false;
    Object.assign(T, CLASSIC);
    if (style === 'almanac') Object.assign(T, LIGHT_COMMON, LIGHT[season]);
    else if (style === 'hearth' || style === 'window') Object.assign(T, DARK_COMMON, DARK[season]);
    T.FACE_MAP = { heading: 'semibold' };
    if (style !== 'classic') {
      Object.assign(T.FACE_MAP, SERIF_FACES);
      if (style !== 'almanac') {
        T.TOAST = mix(T.CARD_HI, T.TEXT, 0.06);
        T.TOAST_EDGE = mix(T.CARD_BORDER, T.TEXT, 0.12);
      }
    }
    if (style === 'window') T.CARD_ALPHA = 178;
    T.STYLE = style;
    T.SEASON = season;
    T.KEY = key;
    return true;
  };

  T.use('classic', 'autumn');
})(typeof window !== 'undefined' ? window : globalThis);
