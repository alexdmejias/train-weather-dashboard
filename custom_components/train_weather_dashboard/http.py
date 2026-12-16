"""HTTP endpoints: the dashboard page, and its check-ins."""

from __future__ import annotations

import hmac
import json
from pathlib import Path

from aiohttp import web

from homeassistant.helpers.http import HomeAssistantView

from .const import API_URL, APP_URL, DOMAIN

MAX_BODY = 64 * 1024

# The page may be served from elsewhere (e.g. GitHub Pages, with an https Home
# Assistant). Its check-in is a "simple" request, so this header is all it needs.
CORS = {"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"}


class AppIndexView(HomeAssistantView):
    """/train_weather_dashboard/app/ → the dashboard page."""

    url = APP_URL + "/"
    name = "train_weather_dashboard:app"
    requires_auth = False

    def __init__(self, index: Path) -> None:
        self._index = index

    async def get(self, request: web.Request) -> web.FileResponse:
        return web.FileResponse(self._index, headers={"Cache-Control": "no-cache"})


class PollView(HomeAssistantView):
    """POST /api/train_weather_dashboard/<token>/poll: the page checks in.

    No Home Assistant login: the frame's browser has none. The token in the
    address (random, per frame) is the key, and all it unlocks is this frame's
    look, dimming and page commands.
    """

    url = API_URL + "/{token}/poll"
    name = "api:train_weather_dashboard:poll"
    requires_auth = False

    async def post(self, request: web.Request, token: str) -> web.Response:
        coordinator = None
        for known, coord in request.app["hass"].data.get(DOMAIN, {}).items():
            if hmac.compare_digest(known.encode(), token.encode()):
                coordinator = coord
        if coordinator is None:
            return web.json_response({"error": "unknown frame"}, status=404, headers=CORS)
        if (request.content_length or 0) > MAX_BODY:
            return web.json_response({"error": "too large"}, status=413, headers=CORS)
        raw = await request.content.read(MAX_BODY + 1)
        if len(raw) > MAX_BODY:
            return web.json_response({"error": "too large"}, status=413, headers=CORS)
        try:
            payload = json.loads(raw.decode() or "{}")
        except (UnicodeDecodeError, ValueError):
            return web.json_response({"error": "not JSON"}, status=400, headers=CORS)
        if not isinstance(payload, dict):
            payload = {}
        return web.json_response(coordinator.handle_poll(payload), headers=CORS)
