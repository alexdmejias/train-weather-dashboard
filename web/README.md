# Web version (standalone)

The same dashboard (departures, forecast, alerts, the four looks, effects
and the settings page) rewritten as a plain web page. It needs **no server
and no build step**. The browser fetches the MTA, Open-Meteo and National
Weather Service feeds directly; all three allow that. Made for Android photo
frames such as the Dragon Touch Modern10 Charm (1280×800, Firefox), and it
runs in any modern browser.

```
web/
  index.html      the page
  config.js       your settings (stations, zip, look…), all optional
  js/             the app: plain scripts, loaded in order by index.html
  tests/          node --test web/tests/*.test.js
  tools/          screenshot.js (renders every screen with mock data)
```

## Try it

Open `web/index.html` in a browser. It works straight from disk. Add
`?mock` for fake data, or `?scenario=rain` (also `evening`, `night`, `snow`,
`alerts`).

Other URL parameters: `?style=hearth` · `?season=winter` · `?clock=24h` ·
`?effects=off` · `?page=forecast` · `?effect=christmas` (preview an effect) ·
`?settings` · `?zip=10001` · `?stations=Steinway St,Broadway`.

## Configure

Edit `config.js`. Every option is listed there, commented out, and the
defaults are in `js/defaults.js`. They're the same options as `config.toml`
for the Pi. The settings page (**tap any corner 3 times**) changes look,
season, effects, clock and auto-advance. It saves them in the browser, and
saved choices win over `config.js`.

Times are shown in `display.timezone` (New York by default), not the
device's zone. If the frame's clock is wrong, the app corrects it using the
MTA feed's own timestamp.

## Put it on the frame

The frame needs a modern browser. On the Modern10 Charm the built-in WebView
(Chrome 44) is too old, so use Firefox, as in the
[photo-frame-dashboard guide](https://github.com/wesbos/photo-frame-dashboard/blob/main/docs/dragontouch-modern10-charm.md)
(Firefox ARMv7 plus a launcher, over the frame's root ADB on port 5555).

Then either:

- **Host it** (recommended). `.github/workflows/pages.yml` publishes `web/`
  to GitHub Pages whenever the default branch changes it. Turn that on once:
  Settings → Pages → Source: **GitHub Actions**. Open the URL in Firefox,
  then use menu → **Add to Home screen**. The shortcut opens full screen with
  no browser bar (from `manifest.webmanifest`). Keeping the screen awake also
  needs https. The frame picks up new versions at the nightly reload
  (`display.reload_at`, 03:30). Any other static host works too.
- **Copy it to the frame**, so it runs with no host at all. You won't get the
  full-screen shortcut or the screen wake lock this way:

  ```bash
  adb connect <frame-ip>:5555
  ```

  ```bash
  adb push web /sdcard/dashboard
  ```

  Then open `file:///sdcard/dashboard/index.html` in Firefox. If Firefox can't
  read the file, grant it storage access:
  `adb shell pm grant org.mozilla.firefox android.permission.READ_EXTERNAL_STORAGE`.

The first tap asks for full screen, and the app keeps the screen awake where
the browser allows it.

## Control it from Home Assistant

The [Home Assistant integration](../custom_components/train_weather_dashboard/README.md)
serves this page and controls it:

- the look and the other settings;
- night dimming;
- page commands;
- with ADB, the backlight on a schedule and a watchdog that keeps the
  dashboard in front and full screen.

The page talks to it through `?remote=…` in its address (see `js/remote.js`).

## Develop

```bash
node --test web/tests/*.test.js
```

```bash
node web/tools/screenshot.js /tmp/shots       # needs Playwright + Chromium
```

The station data and the fonts are embedded as scripts so the page works
from `file://`. After `tools/build_stations.py` or a font change, rebuild them:

```bash
python3 tools/build_web_assets.py              # needs: pip install fonttools brotli
```

How it maps to the Python version: `sources/*` → `js/sources.js` (with
`js/gtfsrt.js`, a small protobuf decoder), `theme.py` → `js/theme.js`,
`icons.py` → `js/icons.js`, `scenery.py` → `js/scenery.js`, `layout.py` →
`js/layout.js`, `effects.py` → `js/effects.js`, `dashboard.py` → `js/app.js`.
The canvas is 800 units wide, like the Pi's screen, and grows taller to fill
the frame (800×500 on a 1280×800 panel). It's drawn at the screen's full
resolution, so text stays sharp. Effects animate on a second canvas on top,
so the dashboard itself is redrawn only when something changes.
