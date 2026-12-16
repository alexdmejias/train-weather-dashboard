"""Buttons: page commands, and (ADB) relaunch / kiosk settings."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from . import FrameConfigEntry
from .adb import AdbError
from .entity import FrameEntity

PAGE_BUTTONS = (
    ("next_page", None),
    ("refresh", None),
    ("reload", EntityCategory.CONFIG),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: FrameConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    c = entry.runtime_data
    entities: list[ButtonEntity] = [PageButton(c, k, cat) for k, cat in PAGE_BUTTONS]
    if c.adb is not None:
        entities += [AdbButton(c, "relaunch"), AdbButton(c, "harden")]
    async_add_entities(entities)


class PageButton(FrameEntity, ButtonEntity):
    """Send a command to the page (picked up within a few seconds)."""

    def __init__(self, coordinator, key, category) -> None:
        super().__init__(coordinator, key)
        self._attr_entity_category = category

    async def async_press(self) -> None:
        self.coordinator.send_command(self._attr_translation_key)


class AdbButton(FrameEntity, ButtonEntity):
    """Open the dashboard on the frame, or apply the keep-the-screen-on settings."""

    needs_adb = True
    _attr_entity_category = EntityCategory.CONFIG

    async def async_press(self) -> None:
        try:
            if self._attr_translation_key == "relaunch":
                await self.coordinator.relaunch()
            else:
                await self.coordinator.harden()
        except AdbError as err:
            raise HomeAssistantError(str(err)) from err
        self.coordinator.async_update_listeners()
