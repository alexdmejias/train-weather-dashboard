"""Base entity: one device per frame."""

from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN, NAME
from .coordinator import FrameCoordinator


class FrameEntity(CoordinatorEntity[FrameCoordinator]):
    """An entity of a frame."""

    _attr_has_entity_name = True
    needs_adb = False

    def __init__(self, coordinator: FrameCoordinator, key: str) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name=entry.title,
            manufacturer="train-weather-dashboard",
            model=NAME,
            configuration_url=coordinator.frame_url,
        )

    @property
    def available(self) -> bool:
        if self.needs_adb:
            return self.coordinator.adb is not None and self.coordinator.adb_ok
        return True
