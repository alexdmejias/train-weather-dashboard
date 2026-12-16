"""Is the dashboard checking in, and is it full screen?"""

from __future__ import annotations

from typing import Any

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    c = entry.runtime_data
    async_add_entities([Connected(c), Fullscreen(c)])


class Connected(FrameEntity, BinarySensorEntity):
    """The page checked in within the last 45 seconds."""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "connected")

    @property
    def is_on(self) -> bool:
        return self.coordinator.connected

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        status = self.coordinator.page.status or {}
        return {
            "last_seen": self.coordinator.page.seen_at,
            "page": status.get("page"),
            "errors": status.get("errors") or [],
            "screen": status.get("size"),
        }


class Fullscreen(FrameEntity, BinarySensorEntity):
    """The page fills the screen (no browser bars)."""

    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "fullscreen")

    @property
    def is_on(self) -> bool | None:
        if not self.coordinator.connected:
            return None
        value = (self.coordinator.page.status or {}).get("fullscreen")
        return value if isinstance(value, bool) else None
