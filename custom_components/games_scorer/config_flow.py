"""Config flow for Games Scorer."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import (
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlow,
)
from homeassistant.core import callback

from .const import CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL, DOMAIN


class GamesScorerConfigFlow(ConfigFlow, domain=DOMAIN):
    """Set up Games Scorer. There is nothing to configure."""

    VERSION = 1

    async def async_step_user(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(
                title="Games Scorer", data={}, options={CONF_SHOW_PANEL: True}
            )
        return self.async_show_form(step_id="user", data_schema=vol.Schema({}))

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return GamesScorerOptionsFlow()


class GamesScorerOptionsFlow(OptionsFlow):
    """Choose whether the Scores panel shows in the sidebar."""

    async def async_step_init(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        current = self.config_entry.options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL)
        return self.async_show_form(
            step_id="init",
            data_schema=vol.Schema(
                {vol.Required(CONF_SHOW_PANEL, default=current): bool}
            ),
        )
