"""Train & Weather dashboard: control the photo-frame dashboard from Home Assistant.

- Serves the dashboard at /train_weather_dashboard/app/ and answers its check-ins
  (settings, commands, night dimming) at /api/train_weather_dashboard/<token>/poll.
- Optionally talks to the frame over ADB (Wi-Fi): backlight, a dimming schedule,
  and a watchdog that keeps the dashboard in front and full screen.
"""

from __future__ import annotations

from pathlib import Path

from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from .const import APP_URL, DOMAIN
from .coordinator import FrameCoordinator
from .http import AppIndexView, PollView

PLATFORMS = [
    Platform.BINARY_SENSOR,
    Platform.BUTTON,
    Platform.LIGHT,
    Platform.NUMBER,
    Platform.SELECT,
    Platform.SENSOR,
    Platform.SWITCH,
    Platform.TEXT,
    Platform.TIME,
]

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

type FrameConfigEntry = ConfigEntry[FrameCoordinator]

WWW = Path(__file__).parent / "www"


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the dashboard and its check-in endpoint (once, for all frames)."""
    hass.data.setdefault(DOMAIN, {})
    hass.http.register_view(AppIndexView(WWW / "index.html"))
    hass.http.register_view(PollView())
    await hass.http.async_register_static_paths(
        [StaticPathConfig(APP_URL, str(WWW), cache_headers=False)]
    )
    return True


async def async_setup_entry(hass: HomeAssistant, entry: FrameConfigEntry) -> bool:
    """Set up one frame."""
    coordinator = FrameCoordinator(hass, entry)
    await coordinator.async_load()
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    hass.data[DOMAIN][coordinator.token] = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    return True


async def _async_reload(hass: HomeAssistant, entry: FrameConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: FrameConfigEntry) -> bool:
    """Unload a frame."""
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        coordinator = entry.runtime_data
        hass.data[DOMAIN].pop(coordinator.token, None)
        await coordinator.async_flush()
        if coordinator.adb is not None:
            await coordinator.adb.close()
    return ok
