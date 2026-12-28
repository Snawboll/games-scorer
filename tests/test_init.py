"""Setup, panel and card loading."""

from homeassistant.components import frontend
from homeassistant.config_entries import ConfigEntryState
from homeassistant.data_entry_flow import FlowResultType

from custom_components.games_scorer.const import DOMAIN, PANEL_URL_PATH


async def test_setup_registers_panel_and_card(hass, setup_entry):
    assert setup_entry.state is ConfigEntryState.LOADED
    assert PANEL_URL_PATH in hass.data[frontend.DATA_PANELS]
    card_url = hass.data[DOMAIN]["card_url"]
    assert card_url.startswith("/games_scorer_static/games-scorer-card.js?v=")
    assert card_url in hass.data[frontend.DATA_EXTRA_MODULE_URL].urls


async def test_card_file_is_served(hass, setup_entry, hass_client):
    client = await hass_client()
    resp = await client.get("/games_scorer_static/games-scorer-card.js")
    assert resp.status == 200
    text = await resp.text()
    assert "games-scorer-card" in text


async def test_unload_removes_panel_and_card(hass, setup_entry):
    card_url = hass.data[DOMAIN]["card_url"]
    assert await hass.config_entries.async_unload(setup_entry.entry_id)
    await hass.async_block_till_done()
    assert PANEL_URL_PATH not in hass.data[frontend.DATA_PANELS]
    assert card_url not in hass.data[frontend.DATA_EXTRA_MODULE_URL].urls


async def test_options_hide_panel(hass, setup_entry):
    result = await hass.config_entries.options.async_init(setup_entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"show_panel": False}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert setup_entry.state is ConfigEntryState.LOADED
    assert PANEL_URL_PATH not in hass.data[frontend.DATA_PANELS]


async def test_config_flow_single_instance(hass):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] is FlowResultType.FORM
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "single_instance_allowed"
