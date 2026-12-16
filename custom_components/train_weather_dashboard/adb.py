"""A small ADB-over-Wi-Fi client for the photo frame (adb-shell, pure Python)."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass
import logging
import os
import re
import shlex

from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

KEY_FILE = ".storage/train_weather_dashboard_adbkey"

KEYCODE_WAKEUP = 224
KEYCODE_SLEEP = 223


class AdbError(Exception):
    """The frame couldn't be reached, or a command failed."""


@dataclass
class FrameState:
    """What the frame reports over ADB."""

    awake: bool | None = None
    brightness: int | None = None
    auto_brightness: bool | None = None
    focus_package: str | None = None
    focus_activity: str | None = None


_FOCUS = re.compile(r"mCurrentFocus=Window\{\S+ (?:u\d+ )?([^\s/}]+)(?:/([^\s}]+))?")


def parse_state(out: str) -> FrameState:
    """Parse the output of STATE_COMMAND."""
    sections: dict[str, str] = {}
    name = None
    for line in out.splitlines():
        line = line.strip()
        if line.startswith("__") and line.endswith("__"):
            name = line.strip("_")
            sections[name] = ""
        elif name:
            sections[name] += line + "\n"
    state = FrameState()
    power = sections.get("POWER", "")
    if m := re.search(r"mWakefulness=(\w+)", power):
        state.awake = m.group(1) == "Awake"
    elif m := re.search(r"Display Power: state=(\w+)", power):
        state.awake = m.group(1) == "ON"
    if (b := sections.get("BRIGHTNESS", "").strip()).isdigit():
        state.brightness = int(b)
    if (mode := sections.get("MODE", "").strip()).isdigit():
        state.auto_brightness = mode == "1"
    if m := _FOCUS.search(sections.get("FOCUS", "")):
        state.focus_package, state.focus_activity = m.group(1), m.group(2)
    return state


# one round trip for everything the integration shows (Android 6 has no `grep -m`)
STATE_COMMAND = (
    "echo __POWER__; dumpsys power | grep -E 'mWakefulness=|Display Power: state='; "
    "echo __BRIGHTNESS__; settings get system screen_brightness; "
    "echo __MODE__; settings get system screen_brightness_mode; "
    "echo __FOCUS__; dumpsys window windows | grep mCurrentFocus"
)


def launch_command(template: str, url: str) -> str:
    """Fill the {url} placeholder of a launch command, shell-quoted."""
    return template.replace("{url}", shlex.quote(url))


def default_launch_template(url: str, browser: str) -> str:
    """How to open the dashboard: as an installed web app when it can be one.

    Firefox only installs web apps from https pages, and its "open web app"
    intent only accepts https; for http, open the address in a normal tab.
    """
    if url.startswith("https://"):
        return f"am start -a mozilla.components.feature.pwa.VIEW_PWA -d {{url}} {browser}"
    return f"am start -a android.intent.action.VIEW -d {{url}} {browser}"


class FrameAdb:
    """Connection to the frame's adbd; reconnects as needed, one command at a time."""

    def __init__(self, hass: HomeAssistant, host: str, port: int) -> None:
        self.hass = hass
        self.host = host
        self.port = port
        self._device = None
        self._signer = None
        self._lock = asyncio.Lock()

    async def _get_signer(self):
        if self._signer is None:
            path = self.hass.config.path(KEY_FILE)
            self._signer = await self.hass.async_add_executor_job(_load_signer, path)
        return self._signer

    async def _connect(self):
        from adb_shell.adb_device_async import AdbDeviceTcpAsync  # noqa: PLC0415

        signer = await self._get_signer()
        device = AdbDeviceTcpAsync(self.host, self.port, default_transport_timeout_s=9.0)
        # adbd that doesn't ask for a key (common on frames) ignores it
        await device.connect(rsa_keys=[signer], auth_timeout_s=15)
        return device

    async def shell(self, command: str, timeout: float = 15) -> str:
        """Run a shell command on the frame and return its output."""
        async with self._lock:
            for attempt in (1, 2):
                try:
                    if self._device is None:
                        self._device = await self._connect()
                    out = await self._device.shell(command, timeout_s=timeout)
                    return out if isinstance(out, str) else out.decode(errors="replace")
                except Exception as err:  # noqa: BLE001 - adb-shell raises many kinds
                    await self._drop()
                    if attempt == 2:
                        raise AdbError(f"{self.host}:{self.port}: {err or type(err).__name__}") from err
                    _LOGGER.debug("ADB command failed, reconnecting: %s", err)
        raise AdbError("unreachable")  # pragma: no cover

    async def _drop(self) -> None:
        if self._device is not None:
            try:
                await self._device.close()
            except Exception:  # noqa: BLE001
                pass
            self._device = None

    async def close(self) -> None:
        """Close the connection."""
        async with self._lock:
            await self._drop()

    async def state(self) -> FrameState:
        """Screen on/off, brightness and the app in front."""
        return parse_state(await self.shell(STATE_COMMAND))

    async def set_brightness(self, level: int) -> None:
        """Set the backlight (1–255), turning off auto brightness."""
        level = max(1, min(255, int(level)))
        await self.shell(
            "settings put system screen_brightness_mode 0; "
            f"settings put system screen_brightness {level}"
        )

    async def wake(self) -> None:
        """Turn the screen on."""
        await self.shell(f"input keyevent {KEYCODE_WAKEUP}")

    async def sleep(self) -> None:
        """Turn the screen off."""
        await self.shell(f"input keyevent {KEYCODE_SLEEP}")

    async def tap(self, x: int, y: int) -> None:
        """Tap the screen at (x, y) pixels."""
        await self.shell(f"input tap {int(x)} {int(y)}")


def _load_signer(path: str):
    """Load the integration's ADB key, creating it on first use."""
    from adb_shell.auth.keygen import keygen  # noqa: PLC0415
    from adb_shell.auth.sign_pythonrsa import PythonRSASigner  # noqa: PLC0415

    if not os.path.isfile(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        keygen(path)
    with open(path, encoding="utf-8") as f:
        priv = f.read()
    with open(path + ".pub", encoding="utf-8") as f:
        pub = f.read()
    return PythonRSASigner(pub, priv)
