"""Games Scorer: a simple score sheet for card games."""

from __future__ import annotations

import json
from pathlib import Path

from homeassistant.components import frontend, panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.typing import ConfigType

from . import websocket
from .const import (
    CARD_FILE,
    CONF_SHOW_PANEL,
    DEFAULT_SHOW_PANEL,
    DOMAIN,
    PANEL_ELEMENT,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    STATIC_URL,
)
from .store import ScorerStore

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

FRONTEND_DIR = Path(__file__).parent / "frontend"


def _version() -> str:
    manifest = json.loads((Path(__file__).parent / "manifest.json").read_text())
    return manifest["version"]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the static files and the WebSocket API once per run."""
    data = hass.data.setdefault(DOMAIN, {})
    version = await hass.async_add_executor_job(_version)
    data["card_url"] = f"{STATIC_URL}/{CARD_FILE}?v={version}"
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL, str(FRONTEND_DIR), False)]
    )
    websocket.async_register(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Load the games and show the card and panel."""
    data = hass.data.setdefault(DOMAIN, {})
    store = ScorerStore(hass)
    await store.async_load()
    data["store"] = store

    card_url = data["card_url"]
    frontend.add_extra_js_url(hass, card_url)

    if entry.options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL):
        await panel_custom.async_register_panel(
            hass,
            frontend_url_path=PANEL_URL_PATH,
            webcomponent_name=PANEL_ELEMENT,
            sidebar_title=PANEL_TITLE,
            sidebar_icon=PANEL_ICON,
            module_url=card_url,
            require_admin=False,
            config={},
        )
        data["panel"] = True

    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    return True


async def _async_options_updated(hass: HomeAssistant, entry: ConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Remove the card and panel and save the games."""
    data = hass.data.get(DOMAIN, {})
    frontend.remove_extra_js_url(hass, data["card_url"])
    if data.pop("panel", False):
        frontend.async_remove_panel(hass, PANEL_URL_PATH)
    store: ScorerStore | None = data.pop("store", None)
    if store is not None:
        await store.async_flush()
    return True
