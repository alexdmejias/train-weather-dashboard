"""Switches: dimming schedule, holiday effects, kiosk watchdog."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    coordinator = entry.runtime_data
    entities: list[SwitchEntity] = [DimScheduleSwitch(coordinator), HolidaysSwitch(coordinator)]
    if coordinator.adb is not None:
        entities.append(WatchdogSwitch(coordinator))
    async_add_entities(entities)


class DimScheduleSwitch(FrameEntity, SwitchEntity):
    """Dim the screen between the dim start and end times."""

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "dim_schedule")

    @property
    def is_on(self) -> bool:
        return bool(self.coordinator.schedule["enabled"])

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"dimmed_now": self.coordinator.is_night()}

    async def async_turn_on(self, **kwargs: Any) -> None:
        self.coordinator.set_schedule(enabled=True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        self.coordinator.set_schedule(enabled=False)


class HolidaysSwitch(FrameEntity, SwitchEntity):
    """Holiday effects (Christmas lights, fireworks, …)."""

    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "holidays")

    @property
    def is_on(self) -> bool | None:
        value = self.coordinator.value("effects", "holidays")
        return value if isinstance(value, bool) else None

    async def async_turn_on(self, **kwargs: Any) -> None:
        self.coordinator.set_setting("effects", "holidays", True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        self.coordinator.set_setting("effects", "holidays", False)


class WatchdogSwitch(FrameEntity, SwitchEntity):
    """Bring the dashboard back when another app takes over or full screen ends."""

    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, coordinator) -> None:
        super().__init__(coordinator, "kiosk_watchdog")

    @property
    def is_on(self) -> bool:
        return self.coordinator.watchdog

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {
            "last_action": self.coordinator.last_action,
            "last_action_at": self.coordinator.last_action_at,
        }

    async def async_turn_on(self, **kwargs: Any) -> None:
        self.coordinator.set_watchdog(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        self.coordinator.set_watchdog(False)
