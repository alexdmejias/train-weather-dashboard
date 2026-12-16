# Train & Weather dashboard: Home Assistant integration

Controls the [web dashboard](../../web/README.md) on a photo frame from Home
Assistant. It covers the dashboard's look, a dimming schedule and its other
settings, and keeps the dashboard on screen.

- **Without ADB**, the integration controls the page itself:
  - its settings;
  - page commands;
  - night darkening, an overlay drawn by the page.
- **With ADB over Wi-Fi** (the Dragon Touch frames have it on port 5555), it also gets:
  - the real backlight: on/off and brightness;
  - a brightness schedule;
  - a **kiosk watchdog** that brings the dashboard back when something takes it
    off screen.

## Install

- **HACS:** HACS → ⋮ → *Custom repositories* → add this repository as an
  *Integration* → install **Train & Weather dashboard** → restart Home Assistant.
- **By hand:** copy `custom_components/train_weather_dashboard/` into your
  Home Assistant `config/custom_components/`, then restart.

Then go to *Settings → Devices & services → Add integration →
Train & Weather dashboard*:

| Field | |
|---|---|
| Name | e.g. *Kitchen frame* |
| Frame IP address | Optional. Turns on the ADB features. Give the frame a fixed IP in your router. |
| Dashboard page URL | Leave empty: Home Assistant serves the dashboard itself. See [Where the page lives](#where-the-page-lives). |

## Open the dashboard on the frame

The **Dashboard address** sensor (under *Diagnostic*) has the frame's address
in its `url` attribute, for example:

```
http://192.168.1.10:8123/train_weather_dashboard/app/index.html?remote=/api/train_weather_dashboard/<token>
```

If ADB is set up, press **Open dashboard on frame**. Otherwise open the address
in Firefox on the frame once. The page remembers its remote after that.

## Entities

| Entity | What it does |
|---|---|
| Style, Season, Effects, Seconds per screen | The look. Applies within ~10 s. |
| Clock, Temperature units, Walk to station, Trains per direction, Trains you'd miss, Holiday effects | Applies within ~10 s. Units reloads the page. |
| Stations, Zip code | Reloads the page. Stations are comma-separated names or ids from `data/subway.json`. |
| Dimming schedule, Dim from, Dim until | When the frame is dimmed. The period may cross midnight. |
| Night darkening | 0–90 %: the page darkens itself during the dim period. Works without ADB. |
| Day brightness, Night brightness | *ADB.* The backlight (1–255) at each end of the dim period. Night brightness **0 turns the screen off** until the morning. |
| Backlight | *ADB.* Screen on/off and brightness, for your own automations. The schedule sets it again at its next start or end time. |
| Next screen, Refresh data, Reload page | Commands for the page. |
| Open dashboard on frame, Apply kiosk settings | *ADB.* See below. |
| Kiosk watchdog | *ADB.* See below. Its `last_action` attribute says what it last did. |
| Dashboard connected, Full screen, App in front, Dashboard address | Diagnostics. |

Settings you change on the frame's own settings page (tap a corner 3×) are
sent back to Home Assistant, so both stay in sync.

## Keep it on screen (kiosk)

Two different things can knock the dashboard off screen:

1. **Another app comes to the front.** This can be the frame's own photo app
   (some reopen on a schedule or after an update), the screensaver, or Firefox
   restarting.
2. **Full screen ends.** Pages opened over **http** go full screen only with a
   tap (the Fullscreen API), and a reload ends it.
   - The dashboard reloads itself nightly at 03:30.
   - It now skips that reload while it's in tap-to-full-screen mode.

What helps:

- **Apply kiosk settings** (button, once). All of these are reversible:
  - the screen stays on while powered;
  - no screensaver/Daydream;
  - Firefox is exempt from battery standby;
  - Android's status and navigation bars are hidden over Firefox.
- **Kiosk watchdog** (switch, on by default with ADB). Every 30 s it:
  - opens the dashboard again if another app has been in front for a minute,
    or the page has stopped checking in for 2½ minutes (at most once every
    5 minutes);
  - taps a corner of the dashboard if the page reports it isn't full screen.
    The tap brings full screen back and changes nothing else. It tries at
    most 3 times in a row.
  - It leaves the frame alone while the screen is off, and while the switch is
    off (turn it off to use other apps on the frame).
- **Find the culprit:** the history of **App in front** shows which app took
  over. If it's the frame's own app, you can switch it off. This is reversible
  with `pm enable`:

  ```bash
  adb shell pm list packages | grep -i -E 'wao|frame|photo'
  ```

  ```bash
  adb shell pm disable <package>
  ```

- **In Firefox on the frame:** *Settings → Homepage → Opening screen → Last tab*.
  When Firefox is reopened it then shows the dashboard, not its home page.

## Where the page lives

- **Served by Home Assistant (default).** Same origin, nothing else to host. It
  works over plain http on your LAN. Firefox installs a page as a full-screen
  web app (*Add to Home screen*) only over **https**. Over http the page goes
  full screen on the first tap, and the watchdog's tap restores it.
- **GitHub Pages (or any https host).** Set *Dashboard page URL* to its address
  and Home Assistant adds `?remote=<Home Assistant URL>/api/…`. The browser
  blocks an https page from calling an http Home Assistant, so this needs Home
  Assistant on **https** too (e.g. Nabu Casa or your own certificate). Set that
  URL under *Settings → System → Network*.

If your Home Assistant has https on your LAN, either way gives you the
installable full-screen web app.

## How it talks to the page

The page polls `POST /api/train_weather_dashboard/<token>/poll` every 10 s
(protocol in [`web/js/remote.js`](../../web/js/remote.js)):

- **No login:** the frame's browser has no Home Assistant account. The random
  per-frame token in the address is the key.
- **What the token reaches:** that frame's dashboard settings, dimming and page
  commands, nothing else in Home Assistant.
- **If the token leaks:** delete and re-add the integration to get a new one.

## Automation ideas

```yaml
# lights off at bedtime → frame off; morning → back on (needs ADB)
automation:
  - alias: Frame follows the living room
    triggers:
      - trigger: state
        entity_id: light.living_room
    actions:
      - action: "light.turn_{{ trigger.to_state.state }}"
        target:
          entity_id: light.kitchen_frame_backlight
```

## Develop

```bash
python3 tools/sync_ha_web.py            # copy web/ into www/ (CI checks it's current)
```

```bash
pip install pytest-homeassistant-custom-component 'adb-shell[async]==0.4.4'
```

```bash
python -m pytest -c tests_ha/pytest.ini tests_ha
```
