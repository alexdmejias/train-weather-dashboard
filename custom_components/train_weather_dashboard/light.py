"""The frame's backlight (ADB): on/off and brightness."""

from __future__ import annotations

from typing import Any

from homeassistant.components.light import ATTR_BRIGHTNESS, ColorMode, LightEntity
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .adb import AdbError
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    if entry.runtime_data.adb is not None:
        async_add_entities([Backlight(entry.runtime_data)])


class Backlight(FrameEntity, LightEntity):
    """Screen on/off and brightness. The dimming schedule changes it at its start and end times."""

    needs_adb = True
    _attr_color_mode = ColorMode.BRIGHTNESS
    _attr_supported_color_modes = {ColorMode.BRIGHTNESS}

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "backlight")

    @property
    def is_on(self) -> bool | None:
        return self.coordinator.data.awake

    @property
    def brightness(self) -> int | None:
        return self.coordinator.data.brightness

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"auto_brightness": self.coordinator.data.auto_brightness}

    async def async_turn_on(self, **kwargs: Any) -> None:
        try:
            await self.coordinator.set_backlight(True, kwargs.get(ATTR_BRIGHTNESS))
        except AdbError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_turn_off(self, **kwargs: Any) -> None:
        try:
            await self.coordinator.set_backlight(False)
        except AdbError as err:
            raise HomeAssistantError(str(err)) from err
