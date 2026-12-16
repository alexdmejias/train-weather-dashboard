"""The integration end to end: config flow, entities, the page's check-ins, schedule, watchdog."""

from __future__ import annotations

from datetime import datetime, time
import json
from unittest.mock import patch

from freezegun.api import FrozenDateTimeFactory
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

from custom_components.train_weather_dashboard.adb import (
    FrameState,
    default_launch_template,
    launch_command,
    parse_state,
)
from custom_components.train_weather_dashboard.const import DOMAIN
from custom_components.train_weather_dashboard.coordinator import is_night

TOKEN = "test-token-123"


async def setup_frame(hass: HomeAssistant, **data) -> MockConfigEntry:
    await async_setup_component(hass, "http", {"http": {}})
    hass.config.internal_url = "http://192.168.1.10:8123"
    entry = MockConfigEntry(domain=DOMAIN, title="Kitchen frame", data={"token": TOKEN, **data})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


# ── pure helpers ──────────────────────────────────────────────────────
def test_is_night_across_midnight():
    assert is_night(time(23, 0), time(22, 0), time(7, 0))
    assert is_night(time(6, 59), time(22, 0), time(7, 0))
    assert not is_night(time(7, 0), time(22, 0), time(7, 0))
    assert not is_night(time(12, 0), time(22, 0), time(7, 0))
    assert is_night(time(14, 0), time(13, 0), time(15, 0))
    assert not is_night(time(14, 0), time(9, 0), time(9, 0))


def test_parse_state_android6():
    out = """__POWER__
  mWakefulness=Awake
  Display Power: state=ON
__BRIGHTNESS__
87
__MODE__
0
__FOCUS__
  mCurrentFocus=Window{2f1c7a4 u0 org.mozilla.firefox/mozilla.components.feature.pwa.WebAppActivity}
"""
    s = parse_state(out)
    assert s == FrameState(True, 87, False, "org.mozilla.firefox", "mozilla.components.feature.pwa.WebAppActivity")
    assert parse_state("__POWER__\n mWakefulness=Asleep\n__FOCUS__\n mCurrentFocus=null\n").awake is False
    other = parse_state("__FOCUS__\n  mCurrentFocus=Window{abc u0 com.waophoto.frame/com.waophoto.frame.Main}\n")
    assert other.focus_package == "com.waophoto.frame"


def test_launch_commands_quote_the_url():
    url = "http://ha:8123/train_weather_dashboard/app/index.html?remote=/api/x&a=b"
    cmd = launch_command(default_launch_template(url, "org.mozilla.firefox"), url)
    assert cmd == ("am start -a android.intent.action.VIEW -d "
                   "'http://ha:8123/train_weather_dashboard/app/index.html?remote=/api/x&a=b' org.mozilla.firefox")
    assert "VIEW_PWA" in default_launch_template("https://x/", "org.mozilla.firefox")


# ── config flow ───────────────────────────────────────────────────────
async def test_config_flow_without_adb(hass: HomeAssistant):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] == "form"
    with patch("custom_components.train_weather_dashboard.async_setup_entry", return_value=True):
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {"name": "Hall"})
    assert result["type"] == "create_entry"
    assert result["title"] == "Hall"
    assert len(result["data"]["token"]) >= 20


async def test_config_flow_adb_unreachable(hass: HomeAssistant, fake_adb):
    fake_adb.fail = True
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {"name": "Hall", "adb_host": "192.168.1.50"}
    )
    assert result["type"] == "form"
    assert result["errors"] == {"adb_host": "cannot_connect"}


# ── the page ──────────────────────────────────────────────────────────
async def test_serves_the_dashboard(hass: HomeAssistant, hass_client_no_auth):
    await setup_frame(hass)
    client = await hass_client_no_auth()
    for path in ("/train_weather_dashboard/app/", "/train_weather_dashboard/app/index.html"):
        res = await client.get(path)
        assert res.status == 200, path
        assert "js/remote.js" in await res.text()
    res = await client.get("/train_weather_dashboard/app/js/remote.js")
    assert res.status == 200
    state = hass.states.get("sensor.kitchen_frame_dashboard_address")
    assert state.attributes["url"] == (
        f"http://192.168.1.10:8123/train_weather_dashboard/app/index.html?remote=/api/train_weather_dashboard/{TOKEN}"
    )


async def test_check_in_settings_and_commands(hass: HomeAssistant, hass_client_no_auth):
    await setup_frame(hass)
    client = await hass_client_no_auth()
    url = f"/api/train_weather_dashboard/{TOKEN}/poll"

    assert (await client.post("/api/train_weather_dashboard/wrong/poll", data="{}")).status == 404
    assert (await client.post(url, data="nope")).status == 400

    # before the page checks in, settings are unknown
    assert hass.states.get("select.kitchen_frame_style").state == "unknown"
    assert hass.states.get("binary_sensor.kitchen_frame_dashboard_connected").state == "off"

    status = {"page": "overview", "fullscreen": True, "config": {
        "display": {"style": "classic", "clock": "12h", "page_seconds": 30, "units": "fahrenheit", "season": "auto"},
        "subway": {"walk_minutes": 7, "max_rows": 5, "too_soon": "small", "stations": ["Steinway St", "Broadway"]},
        "weather": {"zip": "11106"}, "effects": {"mode": "on", "holidays": True}}}
    res = await client.post(url, data='{"ack": 0, "status": %s, "changes": {}}' % json.dumps(status),
                            headers={"Content-Type": "text/plain", "Origin": "https://example.github.io"})
    assert res.status == 200
    assert res.headers["Access-Control-Allow-Origin"] == "*"
    body = await res.json()
    assert body["settings"] == {} and body["commands"] == [] and body["overlay"] == 0
    await hass.async_block_till_done()
    # entities show what the page reports
    assert hass.states.get("select.kitchen_frame_style").state == "classic"
    assert hass.states.get("text.kitchen_frame_stations").state == "Steinway St, Broadway"
    assert hass.states.get("binary_sensor.kitchen_frame_dashboard_connected").state == "on"

    # change things from Home Assistant
    await hass.services.async_call("select", "select_option",
                                   {"entity_id": "select.kitchen_frame_style", "option": "hearth"}, blocking=True)
    await hass.services.async_call("text", "set_value",
                                   {"entity_id": "text.kitchen_frame_stations", "value": "Broadway"}, blocking=True)
    await hass.services.async_call("number", "set_value",
                                   {"entity_id": "number.kitchen_frame_walk_to_station", "value": 4}, blocking=True)
    await hass.services.async_call("button", "press", {"entity_id": "button.kitchen_frame_next_screen"}, blocking=True)
    body = await (await client.post(url, data='{"ack": 0}')).json()
    assert body["settings"] == {"display": {"style": "hearth"}, "subway": {"stations": ["Broadway"], "walk_minutes": 4}}
    assert [c["action"] for c in body["commands"]] == ["next_page"]
    rev = body["rev"]

    # the page acks the command; a choice made on the frame comes back
    ack = body["commands"][0]["id"]
    body = await (await client.post(
        url, data='{"ack": %d, "changes": {"display": {"clock": "24h", "style": "bogus"}, "x": {"y": 1}}}' % ack
    )).json()
    assert body["commands"] == []
    assert body["settings"]["display"] == {"style": "hearth", "clock": "24h"}
    assert body["rev"] == rev + 1
    await hass.async_block_till_done()
    assert hass.states.get("select.kitchen_frame_clock").state == "24h"


async def test_settings_survive_a_restart(hass: HomeAssistant, hass_client_no_auth):
    entry = await setup_frame(hass)
    await hass.services.async_call("select", "select_option",
                                   {"entity_id": "select.kitchen_frame_effects", "option": "subtle"}, blocking=True)
    await hass.services.async_call("time", "set_value",
                                   {"entity_id": "time.kitchen_frame_dim_from", "time": "21:30:00"}, blocking=True)
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.states.get("select.kitchen_frame_effects").state == "subtle"
    assert hass.states.get("time.kitchen_frame_dim_from").state == "21:30:00"


async def test_night_overlay(hass: HomeAssistant, hass_client_no_auth, freezer: FrozenDateTimeFactory):
    freezer.move_to(dt_util.as_utc(datetime(2026, 12, 16, 23, 0, tzinfo=dt_util.get_default_time_zone())))
    await setup_frame(hass)
    client = await hass_client_no_auth()
    url = f"/api/train_weather_dashboard/{TOKEN}/poll"
    await hass.services.async_call("number", "set_value",
                                   {"entity_id": "number.kitchen_frame_night_darkening", "value": 60}, blocking=True)
    assert (await (await client.post(url, data="{}")).json())["overlay"] == 0      # schedule off
    await hass.services.async_call("switch", "turn_on",
                                   {"entity_id": "switch.kitchen_frame_dimming_schedule"}, blocking=True)
    assert (await (await client.post(url, data="{}")).json())["overlay"] == 0.6
    assert hass.states.get("switch.kitchen_frame_dimming_schedule").attributes["dimmed_now"] is True
    # no ADB: no backlight, brightness or watchdog entities
    assert hass.states.get("light.kitchen_frame_backlight") is None
    assert hass.states.get("switch.kitchen_frame_kiosk_watchdog") is None


# ── ADB: backlight, schedule, watchdog ────────────────────────────────
async def test_backlight_and_schedule(hass: HomeAssistant, fake_adb, freezer: FrozenDateTimeFactory):
    tz = dt_util.get_default_time_zone()
    freezer.move_to(dt_util.as_utc(datetime(2026, 12, 16, 12, 0, tzinfo=tz)))
    entry = await setup_frame(hass, adb_host="192.168.1.50")
    coordinator = entry.runtime_data
    coordinator.set_watchdog(False)       # the frozen clock jumps hours: the page would look silent
    light = hass.states.get("light.kitchen_frame_backlight")
    assert light.state == "on" and light.attributes["brightness"] == 100

    await hass.services.async_call("light", "turn_on",
                                   {"entity_id": "light.kitchen_frame_backlight", "brightness": 40}, blocking=True)
    assert fake_adb.commands[-2:] == ["wake", "brightness 40"]

    # the schedule sets day brightness at once, then night brightness at the start time
    fake_adb.commands.clear()
    await hass.services.async_call("switch", "turn_on",
                                   {"entity_id": "switch.kitchen_frame_dimming_schedule"}, blocking=True)
    await hass.async_block_till_done()
    await coordinator.async_refresh()
    assert fake_adb.commands == ["brightness 160"]
    await coordinator.async_refresh()
    assert fake_adb.commands == ["brightness 160"]        # only on phase changes

    freezer.move_to(dt_util.as_utc(datetime(2026, 12, 16, 22, 5, tzinfo=tz)))
    await coordinator.async_refresh()
    assert fake_adb.commands[-1] == "brightness 20"

    # night brightness 0 turns the screen off; morning turns it back on
    await hass.services.async_call("number", "set_value",
                                   {"entity_id": "number.kitchen_frame_night_brightness", "value": 0}, blocking=True)
    await hass.async_block_till_done()
    await coordinator.async_refresh()
    assert fake_adb.commands[-1] == "sleep"
    fake_adb.state_value.awake = False
    freezer.move_to(dt_util.as_utc(datetime(2026, 12, 17, 7, 1, tzinfo=tz)))
    await coordinator.async_refresh()
    assert fake_adb.commands[-2:] == ["wake", "brightness 160"]


async def test_watchdog_relaunches_and_restores_full_screen(
    hass: HomeAssistant, fake_adb, hass_client_no_auth, freezer: FrozenDateTimeFactory
):
    entry = await setup_frame(hass, adb_host="192.168.1.50")
    coordinator = entry.runtime_data
    client = await hass_client_no_auth()
    url = f"/api/train_weather_dashboard/{TOKEN}/poll"
    clock = [1000.0]
    with patch("custom_components.train_weather_dashboard.coordinator._time.monotonic", lambda: clock[0]):
        coordinator._started = clock[0]
        coordinator._awake_since = None
        coordinator.page.seen = None
        await client.post(url, data='{"status": {"fullscreen": true}}')

        # the frame's own app takes over: relaunch after a minute, not before
        fake_adb.state_value.focus_package = "com.waophoto.frame"
        fake_adb.commands.clear()
        await coordinator.async_refresh()
        clock[0] += 30
        await client.post(url, data='{"status": {"fullscreen": true}}')
        await coordinator.async_refresh()
        assert fake_adb.commands == []
        clock[0] += 31
        await client.post(url, data='{"status": {"fullscreen": true}}')
        await coordinator.async_refresh()
        assert len(fake_adb.commands) == 1
        assert fake_adb.commands[0].startswith("am start -a android.intent.action.VIEW -d 'http://192.168.1.10:8123/")
        assert "relaunched" in hass.states.get("switch.kitchen_frame_kiosk_watchdog").attributes["last_action"]

        # back in front, but browser bars showing: tap the corner the page reported, a few times at most
        fake_adb.state_value.focus_package = "org.mozilla.firefox"
        fake_adb.commands.clear()
        for _ in range(5):
            clock[0] += 61
            await client.post(url, data='{"status": {"fullscreen": false, "tap": [15, 90]}}')
            await coordinator.async_refresh()
        assert fake_adb.commands == ["tap 15 90"] * 3

        # the page goes quiet: relaunch (cooldown has passed)
        fake_adb.commands.clear()
        clock[0] += 200
        await coordinator.async_refresh()
        assert len(fake_adb.commands) == 1 and fake_adb.commands[0].startswith("am start")

        # screen off on purpose: leave it alone
        fake_adb.commands.clear()
        fake_adb.state_value.awake = False
        clock[0] += 1000
        await coordinator.async_refresh()
        assert fake_adb.commands == []

        # watchdog off: nothing either
        fake_adb.state_value.awake = True
        await hass.services.async_call("switch", "turn_off",
                                       {"entity_id": "switch.kitchen_frame_kiosk_watchdog"}, blocking=True)
        clock[0] += 1000
        await coordinator.async_refresh()
        assert fake_adb.commands == []


async def test_adb_offline_marks_only_adb_entities_unavailable(hass: HomeAssistant, fake_adb):
    entry = await setup_frame(hass, adb_host="192.168.1.50")
    fake_adb.fail = True
    await entry.runtime_data.async_refresh()
    await hass.async_block_till_done()
    assert hass.states.get("light.kitchen_frame_backlight").state == "unavailable"
    assert hass.states.get("button.kitchen_frame_open_dashboard_on_frame").state == "unavailable"
    assert hass.states.get("select.kitchen_frame_style").state != "unavailable"


async def test_harden_and_relaunch_buttons(hass: HomeAssistant, fake_adb):
    await setup_frame(hass, adb_host="192.168.1.50")
    fake_adb.commands.clear()
    await hass.services.async_call("button", "press",
                                   {"entity_id": "button.kitchen_frame_apply_kiosk_settings"}, blocking=True)
    assert "stay_on_while_plugged_in 7" in fake_adb.commands[0]
    assert "deviceidle whitelist +org.mozilla.firefox" in fake_adb.commands[0]
    await hass.services.async_call("button", "press",
                                   {"entity_id": "button.kitchen_frame_open_dashboard_on_frame"}, blocking=True)
    assert fake_adb.commands[1].startswith("am start")


async def test_custom_dashboard_url(hass: HomeAssistant):
    await setup_frame(hass, dashboard_url="https://example.github.io/train-weather-dashboard/")
    url = hass.states.get("sensor.kitchen_frame_dashboard_address").attributes["url"]
    assert url == ("https://example.github.io/train-weather-dashboard/?remote="
                   "http%3A%2F%2F192.168.1.10%3A8123%2Fapi%2Ftrain_weather_dashboard%2F" + TOKEN)
