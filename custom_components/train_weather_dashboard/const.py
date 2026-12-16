"""Constants for the Train & Weather dashboard integration."""

from __future__ import annotations

DOMAIN = "train_weather_dashboard"
NAME = "Train & Weather dashboard"

# config entry data / options
CONF_TOKEN = "token"
CONF_ADB_HOST = "adb_host"
CONF_ADB_PORT = "adb_port"
CONF_DASHBOARD_URL = "dashboard_url"
CONF_BROWSER_PACKAGE = "browser_package"
CONF_LAUNCH_COMMAND = "launch_command"

DEFAULT_ADB_PORT = 5555
DEFAULT_BROWSER_PACKAGE = "org.mozilla.firefox"

# where Home Assistant serves the dashboard, and the page's remote endpoint
APP_URL = "/train_weather_dashboard/app"
API_URL = "/api/train_weather_dashboard"

# how often the page polls, and how often the integration checks the frame
PAGE_POLL_SECONDS = 10
UPDATE_SECONDS = 30
# the page counts as connected if it polled this recently
CONNECTED_SECONDS = 45
# commands the page hasn't picked up by then are dropped
COMMAND_TTL_SECONDS = 120

# kiosk watchdog
RELAUNCH_AFTER_SECONDS = 150   # page silent, or another app in front, this long → relaunch
RELAUNCH_COOLDOWN_SECONDS = 300
TAP_COOLDOWN_SECONDS = 60
TAP_MAX_TRIES = 3              # then stop tapping until full screen is seen again

COMMANDS = ("next_page", "prev_page", "overview", "forecast", "alerts", "refresh", "reload")

# Settings the integration may send to the page: (section, key) → validator.
# The page applies look/timing settings at once and reloads for the rest.
STYLES = ["classic", "hearth", "almanac", "window"]
SEASONS = ["auto", "autumn", "winter", "spring", "summer"]
CLOCKS = ["12h", "24h"]
EFFECTS = ["on", "subtle", "off"]
UNITS = ["fahrenheit", "celsius"]
TOO_SOON = ["small", "hide"]

STORAGE_VERSION = 1

# Settings for keeping the frame on the dashboard ("Harden kiosk" button).
# Each is reversible; none touches the vendor's own apps.
HARDEN_COMMANDS = (
    # never sleep while powered (AC, USB, wireless)
    "settings put global stay_on_while_plugged_in 7",
    "settings put system screen_off_timeout 2147483647",
    # no screensaver ("Daydream") taking over the screen
    "settings put secure screensaver_enabled 0",
    "settings put secure screensaver_activate_on_sleep 0",
    "settings put secure screensaver_activate_on_dock 0",
    # keep the browser out of battery-saving standby
    "dumpsys deviceidle whitelist +{browser}",
    # hide Android's status and navigation bars over the browser
    "settings put global policy_control immersive.full={browser}",
)
