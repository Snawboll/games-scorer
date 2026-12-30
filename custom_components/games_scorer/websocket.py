"""WebSocket API used by the card and the panel."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .store import ScorerError, ScorerStore



def _score(value: Any) -> int:
    """Accept a whole number. Rejects floats and booleans."""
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
        ws_add_score,
        ws_set_score,
        ws_delete_score,
        ws_delete_past_game,
        ws_load_game,
        ws_end_game,
        ws_undo_end_game,
        ws_shuffle_players,
        ws_rename_game,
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
        vol.Optional("colours"): [int],
        vol.Optional("name"): str,
    }
)
@callback
def ws_new_game(hass, connection, msg) -> None:
    _run(
        hass,
        connection,
        msg,
        lambda s: s.new_game(msg.get("players"), msg.get("colours"), msg.get("name")),
    )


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
        vol.Required("type"): f"{DOMAIN}/add_score",
        vol.Required("player_id"): str,
        vol.Required("value"): SCORE,
    }
)
@callback
def ws_add_score(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.add_score(msg["player_id"], msg["value"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/set_score",
        vol.Required("player_id"): str,
        vol.Required("entry_id"): str,
        vol.Required("value"): SCORE,
    }
)
@callback
def ws_set_score(hass, connection, msg) -> None:
    _run(
        hass,
        connection,
        msg,
        lambda s: s.set_score(msg["player_id"], msg["entry_id"], msg["value"]),
    )


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/delete_score",
        vol.Required("player_id"): str,
        vol.Required("entry_id"): str,
    }
)
@callback
def ws_delete_score(hass, connection, msg) -> None:
    _run(
        hass, connection, msg, lambda s: s.delete_score(msg["player_id"], msg["entry_id"])
    )


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/delete_past_game", vol.Required("game_id"): str}
)
@callback
def ws_delete_past_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.delete_past_game(msg["game_id"]))


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/load_game", vol.Required("game_id"): str}
)
@callback
def ws_load_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.load_game(msg["game_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): f"{DOMAIN}/end_game",
        vol.Optional("low_wins", default=False): bool,
    }
)
@callback
def ws_end_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.end_game(msg["low_wins"]) and None)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/undo_end_game"})
@callback
def ws_undo_end_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.undo_end_game())


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/shuffle_players"})
@callback
def ws_shuffle_players(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.shuffle_players())


@websocket_api.websocket_command(
    {vol.Required("type"): f"{DOMAIN}/rename_game", vol.Required("name"): str}
)
@callback
def ws_rename_game(hass, connection, msg) -> None:
    _run(hass, connection, msg, lambda s: s.rename_game(msg["name"]))
