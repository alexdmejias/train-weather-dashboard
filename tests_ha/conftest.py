"""Fixtures for the Home Assistant integration's tests.

    pip install pytest-homeassistant-custom-component 'adb-shell[async]==0.4.4'
    python -m pytest -c tests_ha/pytest.ini tests_ha
"""

from __future__ import annotations

from pathlib import Path
import sys
from unittest.mock import AsyncMock, patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from custom_components.train_weather_dashboard.adb import FrameState  # noqa: E402


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load custom_components/ in every test."""
    return


class FakeAdb:
    """Stands in for FrameAdb: records commands, reports a settable state."""

    def __init__(self, *args, **kwargs) -> None:
        self.commands: list[str] = []
        self.state_value = FrameState(awake=True, brightness=100, auto_brightness=False,
                                      focus_package="org.mozilla.firefox", focus_activity="x")
        self.fail = False

    async def shell(self, command: str, timeout: float = 15) -> str:
        from custom_components.train_weather_dashboard.adb import AdbError

        if self.fail:
            raise AdbError("unreachable")
        self.commands.append(command)
        return ""

    async def state(self) -> FrameState:
        from custom_components.train_weather_dashboard.adb import AdbError

        if self.fail:
            raise AdbError("unreachable")
        return FrameState(**vars(self.state_value))

    async def set_brightness(self, level: int) -> None:
        await self.shell(f"brightness {level}")

    async def wake(self) -> None:
        await self.shell("wake")

    async def sleep(self) -> None:
        await self.shell("sleep")

    async def tap(self, x: int, y: int) -> None:
        await self.shell(f"tap {x} {y}")

    async def close(self) -> None:
        return


@pytest.fixture
def fake_adb():
    """Patch FrameAdb everywhere with one shared FakeAdb."""
    fake = FakeAdb()
    with (
        patch("custom_components.train_weather_dashboard.coordinator.FrameAdb", return_value=fake),
        patch("custom_components.train_weather_dashboard.config_flow.FrameAdb", return_value=fake),
    ):
        yield fake
