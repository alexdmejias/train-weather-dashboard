"""Dashboard look: style, season, clock, effects, units, trains you'd miss."""

from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .const import CLOCKS, EFFECTS, SEASONS, STYLES, TOO_SOON, UNITS
from .entity import FrameEntity

SELECTS = (
    ("style", "display", "style", STYLES, None),
    ("season", "display", "season", SEASONS, None),
    ("clock", "display", "clock", CLOCKS, EntityCategory.CONFIG),
    ("effects", "effects", "mode", EFFECTS, None),
    ("units", "display", "units", UNITS, EntityCategory.CONFIG),
    ("too_soon", "subway", "too_soon", TOO_SOON, EntityCategory.CONFIG),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(DashboardSelect(entry.runtime_data, *s) for s in SELECTS)


class DashboardSelect(FrameEntity, SelectEntity):
    """A dashboard setting with a few choices."""

    def __init__(self, coordinator, key, section, setting, options, category) -> None:
        super().__init__(coordinator, key)
        self._section, self._setting = section, setting
        self._attr_options = list(options)
        self._attr_entity_category = category

    @property
    def current_option(self) -> str | None:
        value = self.coordinator.value(self._section, self._setting)
        return value if value in self._attr_options else None

    async def async_select_option(self, option: str) -> None:
        self.coordinator.set_setting(self._section, self._setting, option)
