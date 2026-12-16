"""Set up a frame: a name, and optionally its ADB address and a custom dashboard URL."""

from __future__ import annotations

import secrets
from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.const import CONF_NAME
from homeassistant.core import callback

from .adb import AdbError, FrameAdb
from .const import (
    CONF_ADB_HOST,
    CONF_ADB_PORT,
    CONF_BROWSER_PACKAGE,
    CONF_DASHBOARD_URL,
    CONF_LAUNCH_COMMAND,
    CONF_TOKEN,
    DEFAULT_ADB_PORT,
    DEFAULT_BROWSER_PACKAGE,
    DOMAIN,
)

PORT = vol.All(vol.Coerce(int), vol.Range(min=1, max=65535))


def _clean(user_input: dict[str, Any]) -> dict[str, Any]:
    return {k: v.strip() if isinstance(v, str) else v for k, v in user_input.items()}


async def _check(flow, data: dict[str, Any]) -> dict[str, str]:
    errors: dict[str, str] = {}
    url = data.get(CONF_DASHBOARD_URL)
    if url and not url.startswith(("http://", "https://")):
        errors[CONF_DASHBOARD_URL] = "invalid_url"
    if host := data.get(CONF_ADB_HOST):
        adb = FrameAdb(flow.hass, host, int(data.get(CONF_ADB_PORT) or DEFAULT_ADB_PORT))
        try:
            await adb.state()
        except AdbError:
            errors[CONF_ADB_HOST] = "cannot_connect"
        finally:
            await adb.close()
    return errors


class FrameConfigFlow(ConfigFlow, domain=DOMAIN):
    """Add a frame."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            data = _clean(user_input)
            errors = await _check(self, data)
            if not errors:
                token = secrets.token_urlsafe(18)
                await self.async_set_unique_id(token)
                name = data.pop(CONF_NAME) or "Photo frame"
                return self.async_create_entry(title=name, data={**data, CONF_TOKEN: token})
        schema = vol.Schema({
            vol.Required(CONF_NAME, default="Photo frame"): str,
            vol.Optional(CONF_ADB_HOST): str,
            vol.Optional(CONF_ADB_PORT, default=DEFAULT_ADB_PORT): PORT,
            vol.Optional(CONF_DASHBOARD_URL): str,
        })
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(schema, user_input or {}),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return FrameOptionsFlow()


class FrameOptionsFlow(OptionsFlow):
    """Change a frame's ADB address, dashboard URL, browser and launch command."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            data = _clean(user_input)
            for key in (CONF_ADB_HOST, CONF_DASHBOARD_URL, CONF_LAUNCH_COMMAND):
                data.setdefault(key, "")      # an emptied field means "none"
            errors = await _check(self, data)
            if not errors:
                return self.async_create_entry(data=data)
        current = {**self.config_entry.data, **self.config_entry.options, **(user_input or {})}
        schema = vol.Schema({
            vol.Optional(CONF_ADB_HOST): str,
            vol.Optional(CONF_ADB_PORT, default=DEFAULT_ADB_PORT): PORT,
            vol.Optional(CONF_DASHBOARD_URL): str,
            vol.Optional(CONF_BROWSER_PACKAGE, default=DEFAULT_BROWSER_PACKAGE): str,
            vol.Optional(CONF_LAUNCH_COMMAND): str,
        })
        return self.async_show_form(
            step_id="init",
            data_schema=self.add_suggested_values_to_schema(schema, current),
            errors=errors,
        )
