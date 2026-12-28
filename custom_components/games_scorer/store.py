"""Server-side storage for Games Scorer.

One active game at a time. Starting a new game moves the old one into the
list of past games (newest first). Everything is kept in Home Assistant's
storage so it survives restarts and is shared by every device.
"""

from __future__ import annotations

from collections.abc import Callable
from copy import deepcopy
from typing import Any
import uuid

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (
    MAX_NAME_LENGTH,
    MAX_PAST_GAMES,
    MAX_PLAYERS,
    MAX_SCORES,
    MAX_SCORE,
    STORAGE_KEY,
    STORAGE_VERSION,
)


class ScorerError(Exception):
    """Raised when a request can't be applied."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _new_id() -> str:
    return uuid.uuid4().hex[:12]


def _clean_name(name: Any) -> str:
    if not isinstance(name, str):
        raise ScorerError("invalid_name", "Name must be text")
    name = name.strip()
    if not name:
        raise ScorerError("invalid_name", "Name can't be empty")
    if len(name) > MAX_NAME_LENGTH:
        raise ScorerError(
            "invalid_name", f"Name can be at most {MAX_NAME_LENGTH} characters"
        )
    return name


def _clean_score(score: Any) -> int:
    if isinstance(score, bool) or not isinstance(score, int):
        raise ScorerError("invalid_score", "Score must be a whole number")
    if abs(score) > MAX_SCORE:
        raise ScorerError("invalid_score", "Score is too large")
    return score


def _new_player(name: Any) -> dict[str, Any]:
    return {"id": _new_id(), "name": _clean_name(name), "entries": []}


def _new_game(names: list[str]) -> dict[str, Any]:
    return {
        "id": _new_id(),
        "created": dt_util.utcnow().isoformat(),
        "players": [_new_player(n) for n in names],
    }


def _migrate_game(game: dict[str, Any]) -> dict[str, Any]:
    """Turn an early round-based game into per-player score lists."""
    rounds = game.pop("rounds", None)
    for player in game.get("players", []):
        if "entries" not in player:
            player["entries"] = [
                {"id": _new_id(), "value": rnd["scores"][player["id"]]}
                for rnd in rounds or []
                if isinstance(rnd.get("scores", {}).get(player["id"]), int)
            ]
    return game


def _has_scores(game: dict[str, Any]) -> bool:
    return any(p["entries"] for p in game["players"])


class ScorerStore:
    """Holds the games and saves them.

    Each player has their own list of scores, added one at a time as they
    take their turn (like a Scrabble score sheet), so players can have
    different numbers of scores.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(
            hass, STORAGE_VERSION, STORAGE_KEY
        )
        self.current: dict[str, Any] = _new_game([])
        self.past: list[dict[str, Any]] = []
        self._listeners: list[Callable[[], None]] = []

    async def async_load(self) -> None:
        data = await self._store.async_load()
        if data:
            self.current = _migrate_game(data.get("current") or _new_game([]))
            self.past = [_migrate_game(g) for g in data.get("past") or []]

    @callback
    def async_add_listener(self, listener: Callable[[], None]) -> Callable[[], None]:
        self._listeners.append(listener)

        @callback
        def remove() -> None:
            if listener in self._listeners:
                self._listeners.remove(listener)

        return remove

    def as_dict(self) -> dict[str, Any]:
        return {"current": deepcopy(self.current), "past": deepcopy(self.past)}

    @callback
    def _changed(self) -> None:
        self._store.async_delay_save(
            lambda: {"current": self.current, "past": self.past}, 1
        )
        for listener in list(self._listeners):
            listener()

    async def async_flush(self) -> None:
        await self._store.async_save({"current": self.current, "past": self.past})

    # ----- lookups -----

    def _player(self, player_id: str) -> dict[str, Any]:
        for player in self.current["players"]:
            if player["id"] == player_id:
                return player
        raise ScorerError("not_found", "That player isn't in this game")

    def _entry(self, player: dict[str, Any], entry_id: str) -> dict[str, Any]:
        for entry in player["entries"]:
            if entry["id"] == entry_id:
                return entry
        raise ScorerError("not_found", "That score isn't in this game")

    # ----- changes -----

    @callback
    def new_game(self, names: list[str] | None = None) -> None:
        """Start a new game. Keeps the old one as a past game if it has scores."""
        if names is None:
            names = [p["name"] for p in self.current["players"]]
        if len(names) > MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        game = _new_game(names)
        if _has_scores(self.current):
            self.current["ended"] = dt_util.utcnow().isoformat()
            self.past.insert(0, self.current)
            del self.past[MAX_PAST_GAMES:]
        self.current = game
        self._changed()

    @callback
    def add_player(self, name: str) -> str:
        if len(self.current["players"]) >= MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        player = _new_player(name)
        self.current["players"].append(player)
        self._changed()
        return player["id"]

    @callback
    def rename_player(self, player_id: str, name: str) -> None:
        self._player(player_id)["name"] = _clean_name(name)
        self._changed()

    @callback
    def remove_player(self, player_id: str) -> None:
        self.current["players"].remove(self._player(player_id))
        self._changed()

    @callback
    def add_score(self, player_id: str, value: Any) -> str:
        player = self._player(player_id)
        if len(player["entries"]) >= MAX_SCORES:
            raise ScorerError("too_many_scores", "Too many scores")
        entry = {"id": _new_id(), "value": _clean_score(value)}
        player["entries"].append(entry)
        self._changed()
        return entry["id"]

    @callback
    def set_score(self, player_id: str, entry_id: str, value: Any) -> None:
        player = self._player(player_id)
        self._entry(player, entry_id)["value"] = _clean_score(value)
        self._changed()

    @callback
    def delete_score(self, player_id: str, entry_id: str) -> None:
        player = self._player(player_id)
        player["entries"].remove(self._entry(player, entry_id))
        self._changed()

    @callback
    def delete_past_game(self, game_id: str) -> None:
        for game in self.past:
            if game["id"] == game_id:
                self.past.remove(game)
                self._changed()
                return
        raise ScorerError("not_found", "That past game doesn't exist")
