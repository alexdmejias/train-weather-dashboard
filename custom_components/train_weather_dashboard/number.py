"""Numbers: page timing, walk time, rows, and the dimming levels."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.components.number import NumberEntity, NumberMode
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .entity import FrameEntity


@dataclass(frozen=True)
class Num:
    key: str
    lo: float
    hi: float
    step: float
    unit: str | None = None
    setting: tuple[str, str] | None = None   # a dashboard setting …
    schedule: str | None = None              # … or a schedule value
    adb: bool = False
    category: EntityCategory | None = EntityCategory.CONFIG


NUMBERS = (
    Num("page_seconds", 0, 600, 5, UnitOfTime.SECONDS, setting=("display", "page_seconds"), category=None),
    Num("walk_minutes", 0, 30, 1, UnitOfTime.MINUTES, setting=("subway", "walk_minutes")),
    Num("max_rows", 1, 8, 1, setting=("subway", "max_rows")),
    Num("night_overlay", 0, 90, 5, PERCENTAGE, schedule="night_overlay"),
    Num("day_brightness", 1, 255, 1, schedule="day_brightness", adb=True),
    Num("night_brightness", 0, 255, 1, schedule="night_brightness", adb=True),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    coordinator = entry.runtime_data
    async_add_entities(
        FrameNumber(coordinator, n) for n in NUMBERS if not n.adb or coordinator.adb is not None
    )


class FrameNumber(FrameEntity, NumberEntity):
    """A number setting."""

    _attr_mode = NumberMode.BOX

    def __init__(self, coordinator, desc: Num) -> None:
        super().__init__(coordinator, desc.key)
        self.desc = desc
        self._attr_native_min_value = desc.lo
        self._attr_native_max_value = desc.hi
        self._attr_native_step = desc.step
        self._attr_native_unit_of_measurement = desc.unit
        self._attr_entity_category = desc.category
        if desc.schedule:
            self._attr_mode = NumberMode.SLIDER

    @property
    def native_value(self) -> float | None:
        if self.desc.setting:
            value = self.coordinator.value(*self.desc.setting)
            return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None
        return self.coordinator.schedule[self.desc.schedule]

    async def async_set_native_value(self, value: float) -> None:
        if self.desc.setting:
            self.coordinator.set_setting(*self.desc.setting, int(value))
        else:
            self.coordinator.set_schedule(**{self.desc.schedule: int(value)})
