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
    MAX_ROUNDS,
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


def _clean_score(score: Any) -> int | None:
    if score is None:
        return None
    if isinstance(score, bool) or not isinstance(score, int):
        raise ScorerError("invalid_score", "Score must be a whole number")
    if abs(score) > MAX_SCORE:
        raise ScorerError("invalid_score", "Score is too large")
    return score


def _new_game(names: list[str]) -> dict[str, Any]:
    return {
        "id": _new_id(),
        "created": dt_util.utcnow().isoformat(),
        "players": [{"id": _new_id(), "name": _clean_name(n)} for n in names],
        "rounds": [],
    }


class ScorerStore:
    """Holds the games and saves them."""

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
            self.current = data.get("current") or _new_game([])
            self.past = data.get("past") or []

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

    def _round(self, round_id: str) -> dict[str, Any]:
        for rnd in self.current["rounds"]:
            if rnd["id"] == round_id:
                return rnd
        raise ScorerError("not_found", "That round isn't in this game")

    # ----- changes -----

    @callback
    def new_game(self, names: list[str] | None = None) -> None:
        """Start a new game. Keeps the old one as a past game if it has rounds."""
        if names is None:
            names = [p["name"] for p in self.current["players"]]
        if len(names) > MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        game = _new_game(names)
        if self.current["rounds"]:
            self.current["ended"] = dt_util.utcnow().isoformat()
            self.past.insert(0, self.current)
            del self.past[MAX_PAST_GAMES:]
        self.current = game
        self._changed()

    @callback
    def add_player(self, name: str) -> str:
        if len(self.current["players"]) >= MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        player = {"id": _new_id(), "name": _clean_name(name)}
        self.current["players"].append(player)
        self._changed()
        return player["id"]

    @callback
    def rename_player(self, player_id: str, name: str) -> None:
        self._player(player_id)["name"] = _clean_name(name)
        self._changed()

    @callback
    def remove_player(self, player_id: str) -> None:
        player = self._player(player_id)
        self.current["players"].remove(player)
        for rnd in self.current["rounds"]:
            rnd["scores"].pop(player_id, None)
        self._changed()

    @callback
    def add_round(self, scores: dict[str, Any]) -> str:
        if len(self.current["rounds"]) >= MAX_ROUNDS:
            raise ScorerError("too_many_rounds", "Too many rounds")
        if not self.current["players"]:
            raise ScorerError("no_players", "Add a player first")
        clean: dict[str, int | None] = {}
        for player_id, score in scores.items():
            self._player(player_id)
            clean[player_id] = _clean_score(score)
        rnd = {"id": _new_id(), "scores": clean}
        self.current["rounds"].append(rnd)
        self._changed()
        return rnd["id"]

    @callback
    def set_score(self, round_id: str, player_id: str, score: Any) -> None:
        rnd = self._round(round_id)
        self._player(player_id)
        rnd["scores"][player_id] = _clean_score(score)
        self._changed()

    @callback
    def delete_round(self, round_id: str) -> None:
        self.current["rounds"].remove(self._round(round_id))
        self._changed()

    @callback
    def delete_past_game(self, game_id: str) -> None:
        for game in self.past:
            if game["id"] == game_id:
                self.past.remove(game)
                self._changed()
                return
        raise ScorerError("not_found", "That past game doesn't exist")
