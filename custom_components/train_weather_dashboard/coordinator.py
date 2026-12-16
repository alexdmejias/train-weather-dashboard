"""The frame: dashboard settings, the page's check-ins, dimming schedule and kiosk watchdog."""

from __future__ import annotations

from collections.abc import Callable
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, time, timedelta
import logging
import time as _time
from typing import Any
from urllib.parse import quote

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.network import NoURLAvailableError, get_url
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator
from homeassistant.util import dt as dt_util

from .adb import AdbError, FrameAdb, FrameState, default_launch_template, launch_command
from .const import (
    API_URL,
    APP_URL,
    CLOCKS,
    COMMAND_TTL_SECONDS,
    COMMANDS,
    CONF_ADB_HOST,
    CONF_ADB_PORT,
    CONF_BROWSER_PACKAGE,
    CONF_DASHBOARD_URL,
    CONF_LAUNCH_COMMAND,
    CONF_TOKEN,
    CONNECTED_SECONDS,
    DEFAULT_ADB_PORT,
    DEFAULT_BROWSER_PACKAGE,
    DOMAIN,
    EFFECTS,
    HARDEN_COMMANDS,
    PAGE_POLL_SECONDS,
    RELAUNCH_AFTER_SECONDS,
    RELAUNCH_COOLDOWN_SECONDS,
    SEASONS,
    STORAGE_VERSION,
    STYLES,
    TAP_COOLDOWN_SECONDS,
    TAP_MAX_TRIES,
    TOO_SOON,
    UNITS,
    UPDATE_SECONDS,
)

_LOGGER = logging.getLogger(__name__)

# another app in front this long → bring the dashboard back
AWAY_SECONDS = 60


def _choice(options: list[str]) -> Callable[[Any], str]:
    def check(value: Any) -> str:
        if value not in options:
            raise ValueError(f"{value!r} is not one of {options}")
        return value

    return check


def _int(lo: int, hi: int) -> Callable[[Any], int]:
    def check(value: Any) -> int:
        if isinstance(value, bool):
            raise ValueError("not a number")
        number = int(float(value))
        if not lo <= number <= hi:
            raise ValueError(f"{number} is outside {lo}–{hi}")
        return number

    return check


def _bool(value: Any) -> bool:
    if not isinstance(value, bool):
        raise ValueError("not true/false")
    return value


def _text(max_len: int) -> Callable[[Any], str]:
    def check(value: Any) -> str:
        value = str(value).strip()
        if not value or len(value) > max_len:
            raise ValueError("empty or too long")
        return value

    return check


def _stations(value: Any) -> list[str]:
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        raise ValueError("not a list of stations")
    names = [str(v).strip() for v in value if str(v).strip()]
    if not names or len(names) > 6 or any(len(n) > 60 for n in names):
        raise ValueError("1–6 station names or ids")
    return names


# dashboard settings Home Assistant may set: (section, key) → validator.
# Same names as the dashboard's config.js.
SETTINGS: dict[tuple[str, str], Callable[[Any], Any]] = {
    ("display", "style"): _choice(STYLES),
    ("display", "season"): _choice(SEASONS),
    ("display", "clock"): _choice(CLOCKS),
    ("display", "page_seconds"): _int(0, 3600),
    ("display", "units"): _choice(UNITS),
    ("effects", "mode"): _choice(EFFECTS),
    ("effects", "holidays"): _bool,
    ("subway", "walk_minutes"): _int(0, 60),
    ("subway", "max_rows"): _int(1, 10),
    ("subway", "too_soon"): _choice(TOO_SOON),
    ("subway", "stations"): _stations,
    ("weather", "zip"): _text(10),
}

DEFAULT_SCHEDULE = {
    "enabled": False,
    "start": "22:00:00",
    "end": "07:00:00",
    "day_brightness": 160,
    "night_brightness": 20,
    "night_overlay": 0,
}


def is_night(now: time, start: time, end: time) -> bool:
    """Whether `now` falls in the dim period [start, end), which may cross midnight."""
    if start == end:
        return False
    if start < end:
        return start <= now < end
    return now >= start or now < end


@dataclass
class PageStatus:
    """The dashboard page's last check-in."""

    seen: float | None = None          # monotonic
    seen_at: datetime | None = None    # wall clock, for display
    status: dict | None = None


class FrameCoordinator(DataUpdateCoordinator[FrameState]):
    """One photo frame running the dashboard."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=f"{DOMAIN} {entry.title}",
            update_interval=timedelta(seconds=UPDATE_SECONDS),
            always_update=False,
        )
        conf = {**entry.data, **entry.options}
        self.token: str = entry.data[CONF_TOKEN]
        host = conf.get(CONF_ADB_HOST)
        self.adb = FrameAdb(hass, host, int(conf.get(CONF_ADB_PORT) or DEFAULT_ADB_PORT)) if host else None
        self.adb_ok = False
        self.adb_error: str | None = None
        self.browser: str = conf.get(CONF_BROWSER_PACKAGE) or DEFAULT_BROWSER_PACKAGE
        self.custom_url: str | None = conf.get(CONF_DASHBOARD_URL) or None
        self.launch_template: str | None = conf.get(CONF_LAUNCH_COMMAND) or None

        self._store: Store[dict] = Store(hass, STORAGE_VERSION, f"{DOMAIN}.{entry.entry_id}")
        self.settings: dict[str, dict[str, Any]] = {}
        self.schedule: dict[str, Any] = dict(DEFAULT_SCHEDULE)
        self.watchdog = self.adb is not None
        self.rev = 1

        self.page = PageStatus()
        self.commands: list[dict] = []
        self._last_command_id = 0
        self._started = _time.monotonic()
        self._applied_phase: str | None = None
        self._away_since: float | None = None
        self._awake_since: float | None = None
        self._last_relaunch: float | None = None
        self._last_tap: float | None = None
        self._tap_tries = 0
        self.last_action: str | None = None
        self.last_action_at: datetime | None = None
        self._snapshot: tuple | None = None

    # ── storage ────────────────────────────────────────────────────────
    async def async_load(self) -> None:
        """Load saved settings."""
        data = await self._store.async_load() or {}
        self.settings = data.get("settings") or {}
        self.schedule = {**DEFAULT_SCHEDULE, **(data.get("schedule") or {})}
        self.watchdog = bool(data.get("watchdog", self.adb is not None))
        self.rev = int(data.get("rev", 1))

    def _data(self) -> dict:
        return {"settings": self.settings, "schedule": self.schedule, "watchdog": self.watchdog, "rev": self.rev}

    def _save(self) -> None:
        self._store.async_delay_save(self._data, 1)

    async def async_flush(self) -> None:
        """Write pending changes now (before an unload or reload)."""
        await self._store.async_save(self._data())

    # ── dashboard settings ─────────────────────────────────────────────
    def value(self, section: str, key: str) -> Any:
        """A setting: Home Assistant's own value, else what the page reports."""
        if key in self.settings.get(section, {}):
            return self.settings[section][key]
        reported = ((self.page.status or {}).get("config") or {}).get(section) or {}
        return reported.get(key)

    def _set(self, section: str, key: str, value: Any) -> bool:
        value = SETTINGS[(section, key)](value)
        if self.settings.get(section, {}).get(key) == value:
            return False
        self.settings.setdefault(section, {})[key] = value
        return True

    def set_setting(self, section: str, key: str, value: Any) -> None:
        """Change a dashboard setting; the page picks it up on its next check-in."""
        if self._set(section, key, value):
            self.rev += 1
            self._save()
        self.async_update_listeners()

    def clear_settings(self) -> None:
        """Forget all settings set from Home Assistant (the page's own apply again)."""
        self.settings = {}
        self.rev += 1
        self._save()
        self.async_update_listeners()

    # ── commands for the page ──────────────────────────────────────────
    def send_command(self, action: str) -> None:
        """Queue a command for the page (next_page, refresh, reload, …)."""
        if action not in COMMANDS:
            raise ValueError(f"unknown command {action}")
        cid = max(int(_time.time() * 1000), self._last_command_id + 1)
        self._last_command_id = cid
        self.commands.append({"id": cid, "action": action, "at": _time.monotonic()})

    # ── schedule ───────────────────────────────────────────────────────
    @staticmethod
    def _parse_time(value: str) -> time:
        return time.fromisoformat(value)

    def is_night(self, now: datetime | None = None) -> bool:
        """Whether the dim period is on now (in Home Assistant's time zone)."""
        if not self.schedule["enabled"]:
            return False
        now = now or dt_util.now()
        return is_night(
            now.time().replace(tzinfo=None),
            self._parse_time(self.schedule["start"]),
            self._parse_time(self.schedule["end"]),
        )

    @property
    def overlay(self) -> float:
        """How much the page darkens itself right now (0–0.9)."""
        return min(0.9, self.schedule["night_overlay"] / 100) if self.is_night() else 0.0

    def set_schedule(self, **changes: Any) -> None:
        """Change the dimming schedule; applies on the next check."""
        for key, value in changes.items():
            if key not in DEFAULT_SCHEDULE:
                raise ValueError(key)
            if isinstance(value, time):
                value = value.replace(microsecond=0).isoformat()
            self.schedule[key] = value
        self._applied_phase = None       # re-apply brightness now
        self._save()
        self.async_update_listeners()
        self.hass.async_create_task(self.async_request_refresh())

    def set_watchdog(self, on: bool) -> None:
        """Turn the kiosk watchdog on or off."""
        self.watchdog = on
        self._away_since = None
        self._tap_tries = 0
        self._save()
        self.async_update_listeners()

    # ── the page's check-ins ───────────────────────────────────────────
    @property
    def connected(self) -> bool:
        """Whether the page checked in recently."""
        return self.page.seen is not None and _time.monotonic() - self.page.seen < CONNECTED_SECONDS

    @property
    def remote_path(self) -> str:
        return f"{API_URL}/{self.token}"

    def _base_url(self) -> str | None:
        try:
            return get_url(self.hass, prefer_external=False)
        except NoURLAvailableError:
            return None

    @property
    def frame_url(self) -> str | None:
        """The address to open on the frame."""
        if self.custom_url:
            base = self._base_url()
            if not base:
                return None
            sep = "&" if "?" in self.custom_url else "?"
            return f"{self.custom_url}{sep}remote={quote(base + self.remote_path, safe='')}"
        base = self._base_url()
        return f"{base}{APP_URL}/index.html?remote={self.remote_path}" if base else None

    def handle_poll(self, payload: dict) -> dict:
        """A check-in from the page: record its status, take its changes, answer."""
        now = _time.monotonic()
        status = payload.get("status")
        self.page = PageStatus(now, dt_util.utcnow(), status if isinstance(status, dict) else {})

        changed = False
        changes = payload.get("changes")
        if isinstance(changes, dict):
            for section, values in changes.items():
                if not isinstance(values, dict):
                    continue
                for key, value in values.items():
                    if (section, key) not in SETTINGS:
                        continue
                    try:
                        changed |= self._set(section, key, value)
                    except (TypeError, ValueError) as err:
                        _LOGGER.debug("Ignoring %s.%s=%r from the page: %s", section, key, value, err)
        if changed:
            self.rev += 1
            self._save()

        try:
            ack = int(payload.get("ack") or 0)
        except (TypeError, ValueError):
            ack = 0
        self.commands = [
            c for c in self.commands if c["id"] > ack and now - c["at"] < COMMAND_TTL_SECONDS
        ]

        if status := self.page.status:
            if status.get("fullscreen"):
                self._tap_tries = 0
        snapshot = (changed, self.page.status.get("fullscreen"), self.page.status.get("page"),
                    repr(self.page.status.get("config")), tuple(self.page.status.get("errors") or ()))
        if changed or snapshot != self._snapshot or len(self.commands):
            self._snapshot = snapshot
            self.async_update_listeners()

        return {
            "rev": self.rev,
            "settings": deepcopy(self.settings),
            "overlay": round(self.overlay, 2),
            "commands": [{"id": c["id"], "action": c["action"]} for c in self.commands],
            "poll": PAGE_POLL_SECONDS,
        }

    # ── ADB: backlight, schedule, watchdog ─────────────────────────────
    async def _async_update_data(self) -> FrameState:
        if self.adb is None:
            return FrameState()
        try:
            state = await self.adb.state()
            self.adb_ok, self.adb_error = True, None
        except AdbError as err:
            if self.adb_ok or self.adb_error is None:
                _LOGGER.warning("Can't reach the frame over ADB: %s", err)
            self.adb_ok, self.adb_error = False, str(err)
            return FrameState()
        try:
            state = await self._apply_schedule(state)
            await self._watchdog(state)
        except AdbError as err:
            _LOGGER.warning("ADB command failed: %s", err)
        return state

    async def _apply_schedule(self, state: FrameState) -> FrameState:
        """Set the backlight when the schedule changes phase (manual changes last until then)."""
        if not self.schedule["enabled"]:
            self._applied_phase = None
            return state
        night = self.is_night()
        phase = "night" if night else "day"
        if phase == self._applied_phase:
            return state
        level = int(self.schedule["night_brightness" if night else "day_brightness"])
        if level <= 0:
            if state.awake is not False:
                await self.adb.sleep()
            state.awake = False
        else:
            if state.awake is False:
                await self.adb.wake()
            await self.adb.set_brightness(level)
            state.awake, state.brightness, state.auto_brightness = True, level, False
        self._applied_phase = phase
        self._note(f"{phase}: brightness {level}" if level > 0 else f"{phase}: screen off")
        return state

    async def _watchdog(self, state: FrameState) -> None:
        """Keep the dashboard in front and full screen."""
        now = _time.monotonic()
        if state.awake is False:
            self._awake_since = None
        elif self._awake_since is None:
            self._awake_since = now
        if not self.watchdog or state.awake is False:
            self._away_since = None
            return
        pkg = state.focus_package
        if pkg is None or pkg == self.browser:
            self._away_since = None
        elif self._away_since is None:
            self._away_since = now

        # silence counts from the last check-in, HA's start or the screen waking, whichever is latest
        last_seen = max(self.page.seen or self._started, self._started, self._awake_since or 0)
        away = self._away_since is not None and now - self._away_since >= AWAY_SECONDS
        silent = now - last_seen >= RELAUNCH_AFTER_SECONDS
        cooled = self._last_relaunch is None or now - self._last_relaunch >= RELAUNCH_COOLDOWN_SECONDS
        if (away or silent) and cooled:
            why = f"{pkg} was in front" if away else "the dashboard stopped checking in"
            await self.relaunch(reason=why)
            return

        status = self.page.status or {}
        tap = status.get("tap")
        if (
            self.connected
            and pkg == self.browser
            and status.get("fullscreen") is False
            and isinstance(tap, list) and len(tap) == 2
            and self._tap_tries < TAP_MAX_TRIES
            and (self._last_tap is None or now - self._last_tap >= TAP_COOLDOWN_SECONDS)
        ):
            self._last_tap = now
            self._tap_tries += 1
            await self.adb.tap(int(tap[0]), int(tap[1]))
            self._note("tapped to restore full screen")

    async def relaunch(self, reason: str = "asked") -> None:
        """Open the dashboard on the frame."""
        if self.adb is None:
            raise AdbError("ADB isn't set up for this frame")
        url = self.frame_url
        if not url:
            raise AdbError("No Home Assistant URL: set one in Settings → System → Network")
        self._last_relaunch = _time.monotonic()
        self._away_since = None
        template = self.launch_template or default_launch_template(url, self.browser)
        await self.adb.shell(launch_command(template, url))
        self._note(f"relaunched ({reason})")

    async def harden(self) -> None:
        """Apply the keep-the-screen-on settings."""
        if self.adb is None:
            raise AdbError("ADB isn't set up for this frame")
        await self.adb.shell("; ".join(c.format(browser=self.browser) for c in HARDEN_COMMANDS))
        self._note("applied kiosk settings")

    async def set_backlight(self, on: bool, brightness: int | None = None) -> None:
        """Turn the screen on/off and set its brightness."""
        if self.adb is None:
            raise AdbError("ADB isn't set up for this frame")
        if on:
            await self.adb.wake()
            if brightness is not None:
                await self.adb.set_brightness(brightness)
        else:
            await self.adb.sleep()
        await self.async_request_refresh()

    def _note(self, what: str) -> None:
        _LOGGER.info("%s: %s", self.config_entry.title, what)
        self.last_action, self.last_action_at = what, dt_util.utcnow()
        self.async_update_listeners()

    async def async_shutdown(self) -> None:
        await super().async_shutdown()
        await self.async_flush()
        if self.adb is not None:
            await self.adb.close()
