"""Text settings: stations and zip code (the page reloads to apply them)."""

from __future__ import annotations

from homeassistant.components.text import TextEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    c = entry.runtime_data
    async_add_entities([
        DashboardText(c, "stations", "subway", "stations", r"[^,]{1,60}(,[^,]{1,60}){0,5}"),
        DashboardText(c, "zip", "weather", "zip", r"\d{5}"),
    ])


class DashboardText(FrameEntity, TextEntity):
    """A text setting. Stations are comma-separated names or ids."""

    _attr_entity_category = EntityCategory.CONFIG
    _attr_native_max = 255

    def __init__(self, coordinator, key, section, setting, pattern) -> None:
        super().__init__(coordinator, key)
        self._section, self._setting = section, setting
        self._attr_pattern = pattern

    @property
    def native_value(self) -> str | None:
        value = self.coordinator.value(self._section, self._setting)
        if isinstance(value, list):
            return ", ".join(str(v) for v in value)
        return None if value is None else str(value)

    async def async_set_value(self, value: str) -> None:
        try:
            self.coordinator.set_setting(self._section, self._setting, value)
        except ValueError as err:
            raise HomeAssistantError(str(err)) from err
