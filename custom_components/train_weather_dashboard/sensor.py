"""Diagnostics: the address to open on the frame, and (ADB) the app in front."""

from __future__ import annotations

from typing import Any

from homeassistant.components.sensor import SensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    c = entry.runtime_data
    entities: list[SensorEntity] = [DashboardUrl(c)]
    if c.adb is not None:
        entities.append(ForegroundApp(c))
    async_add_entities(entities)


class DashboardUrl(FrameEntity, SensorEntity):
    """The address to open on the frame (also in the attributes, untruncated)."""

    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "dashboard_url")

    @property
    def native_value(self) -> str | None:
        url = self.coordinator.frame_url
        return url[:255] if url else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"url": self.coordinator.frame_url}


class ForegroundApp(FrameEntity, SensorEntity):
    """The app in front on the frame (package name)."""

    needs_adb = True
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "foreground_app")

    @property
    def native_value(self) -> str | None:
        return self.coordinator.data.focus_package

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"activity": self.coordinator.data.focus_activity}
