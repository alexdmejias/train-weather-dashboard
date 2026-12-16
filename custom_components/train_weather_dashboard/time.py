"""When the dim period starts and ends."""

from __future__ import annotations

from datetime import time

from homeassistant.components.time import TimeEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    async_add_entities(DimTime(entry.runtime_data, k) for k in ("dim_start", "dim_end"))


class DimTime(FrameEntity, TimeEntity):
    """Start or end of the dim period."""

    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator, key: str) -> None:
        super().__init__(coordinator, key)
        self._field = "start" if key == "dim_start" else "end"

    @property
    def native_value(self) -> time:
        return time.fromisoformat(self.coordinator.schedule[self._field])

    async def async_set_value(self, value: time) -> None:
        self.coordinator.set_schedule(**{self._field: value})
