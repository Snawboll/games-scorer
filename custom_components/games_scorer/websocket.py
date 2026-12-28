"""WebSocket API used by the card and the panel."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .store import ScorerError, ScorerStore



def _score(value: Any) -> int | None:
    """Accept a whole number or None (no score). Rejects floats and booleans."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise vol.Invalid("Score must be a whole number")
    return value


SCORE = _score


def _store(hass: HomeAssistant) -> ScorerStore | None:
    return hass.data.get(DOMAIN, {}).get("store")


@callback
def async_register(hass: HomeAssistant) -> None:
    for handler in (
        ws_subscribe,
        ws_get,
        ws_new_game,
        ws_add_player,
        ws_rename_player,
        ws_remove_player,
        ws_add_round,
        ws_set_score,
        ws_delete_round,
        ws_delete_past_game,
    ):
        websocket_api.async_register_command(hass, handler)


def _run(hass, connection, msg, action) -> None:
    store = _store(hass)
    if store is None:
        connection.send_error(msg["id"], "not_loaded", "Games Scorer isn't set up")
        return
    try:
        result = action(store)
    except ScorerError as err:
        connection.send_error(msg["id"], err.code, err.message)
        return
    payload: dict[str, Any] = store.as_dict()
    if result is not None:
        payload["created_id"] = result
    connection.send_result(msg["id"], payload)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(hass, connection, msg) -> None:
    store = _store(hass)
    if store is None:
        connection.send_error(msg["id"], "not_loaded", "Games Scorer isn't set up")
        return

    @callback
    def forward() -> None:
        connection.send_message(
            websocket_api.event_message(msg["id"], store.as_dict())
        )

    connection.subscriptions[msg["id"]] = store.async_add_listener(forward)
    connection.send_result(msg["id"])
    forward()


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/get"})
@callback
def ws_get(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: None)


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/new_game",
        vol.Optional("players"): [str],
    }
)
@callback
def ws_new_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.new_game(msg.get("players")))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/add_player", vol.Required("name"): str}
)
@callback
def ws_add_player(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.add_player(msg["name"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/rename_player",
        vol.Required("player_id"): str,
        vol.Required("name"): str,
    }
)
@callback
def ws_rename_player(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.rename_player(msg["player_id"], msg["name"]))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/remove_player", vol.Required("player_id"): str}
)
@callback
def ws_remove_player(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.remove_player(msg["player_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/add_round",
        vol.Required("scores"): {str: SCORE},
    }
)
@callback
def ws_add_round(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.add_round(msg["scores"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/set_score",
        vol.Required("round_id"): str,
        vol.Required("player_id"): str,
        vol.Required("score"): SCORE,
    }
)
@callback
def ws_set_score(hass, connection, msg) -> None:
    _run(
        hass,
        connection,
        msg,
        lambda s: s.set_score(msg["round_id"], msg["player_id"], msg["score"]),
    )


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/delete_round", vol.Required("round_id"): str}
)
@callback
def ws_delete_round(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.delete_round(msg["round_id"]))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/delete_past_game", vol.Required("game_id"): str}
)
@callback
def ws_delete_past_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.delete_past_game(msg["game_id"]))
