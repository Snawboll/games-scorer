"""Server-side storage for Games Scorer.

One active game at a time. Starting a new game moves the old one into the
list of past games (newest first). Everything is kept in Home Assistant's
storage so it survives restarts and is shared by every device.
"""

from __future__ import annotations

from collections.abc import Callable
from copy import deepcopy
import random
from typing import Any
import uuid

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import (
    MAX_GAME_NAME_LENGTH,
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


def _clean_game_name(name: Any) -> str:
    """A game's name, like "Rummy". Empty means unnamed."""
    if name is None:
        return ""
    if not isinstance(name, str):
        raise ScorerError("invalid_name", "Game name must be text")
    name = " ".join(name.split())
    if len(name) > MAX_GAME_NAME_LENGTH:
        raise ScorerError(
            "invalid_name", f"Game name can be at most {MAX_GAME_NAME_LENGTH} characters"
        )
    return name


def _new_player(name: Any, colour: int) -> dict[str, Any]:
    """A player. The colour stays with them when the turn order changes."""
    return {"id": _new_id(), "name": _clean_name(name), "colour": colour, "entries": []}


def _new_game(
    names: list[str], colours: list[int] | None = None, game_name: str = ""
) -> dict[str, Any]:
    if colours is None or len(colours) != len(names):
        colours = list(range(len(names)))
    game: dict[str, Any] = {
        "id": _new_id(),
        "created": dt_util.utcnow().isoformat(),
        "players": [_new_player(n, c) for n, c in zip(names, colours, strict=True)],
    }
    if game_name:
        game["name"] = game_name
    return game


def _free_colour(game: dict[str, Any]) -> int:
    used = {p.get("colour") for p in game["players"]}
    colour = 0
    while colour in used:
        colour += 1
    return colour


def _migrate_game(game: dict[str, Any]) -> dict[str, Any]:
    """Turn an early round-based game into per-player score lists."""
    rounds = game.pop("rounds", None)
    for index, player in enumerate(game.get("players", [])):
        player.setdefault("colour", index)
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
    def new_game(
        self,
        names: list[str] | None = None,
        colours: list[int] | None = None,
        game_name: str | None = None,
    ) -> None:
        """Start a new game. Keeps the old one as a past game if it has scores."""
        if game_name is None:
            game_name = self.current.get("name", "")
        game_name = _clean_game_name(game_name)
        if names is None:
            names = [p["name"] for p in self.current["players"]]
            colours = [p.get("colour", i) for i, p in enumerate(self.current["players"])]
        if len(names) > MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        if colours is not None and (
            len(colours) != len(names)
            or len(set(colours)) != len(colours)
            or any(isinstance(c, bool) or not isinstance(c, int) or c < 0 for c in colours)
        ):
            colours = None
        game = _new_game(names, colours, game_name)
        self._save_current_to_past()
        self.current = game
        self._changed()

    def _save_current_to_past(self) -> None:
        """Keep the current game in Past games, unless it has no scores."""
        if _has_scores(self.current):
            self.current["saved_at"] = dt_util.utcnow().isoformat()
            self.past.insert(0, self.current)
            del self.past[MAX_PAST_GAMES:]

    def _check_open(self) -> None:
        if self.current.get("finished_at"):
            raise ScorerError("game_finished", "This game has ended. Undo the end to change it.")

    @callback
    def load_game(self, game_id: str) -> None:
        """Make a past game the current one; the current game is saved first."""
        for game in self.past:
            if game["id"] == game_id:
                break
        else:
            raise ScorerError("not_found", "That past game doesn't exist")
        self.past.remove(game)
        game.pop("saved_at", None)
        self._save_current_to_past()
        self.current = game
        self._changed()

    @callback
    def end_game(self, low_wins: bool) -> list[str]:
        """Finish the game and declare the winner (ties share the win)."""
        self._check_open()
        if not _has_scores(self.current):
            raise ScorerError("no_scores", "Add some scores before ending the game")
        totals = {p["id"]: sum(e["value"] for e in p["entries"]) for p in self.current["players"]}
        best = min(totals.values()) if low_wins else max(totals.values())
        winners = [pid for pid, total in totals.items() if total == best]
        self.current["finished_at"] = dt_util.utcnow().isoformat()
        self.current["low_wins"] = bool(low_wins)
        self.current["winners"] = winners
        self._changed()
        return winners

    @callback
    def undo_end_game(self) -> None:
        """Reopen a finished game exactly as it was."""
        if not self.current.get("finished_at"):
            raise ScorerError("not_finished", "This game hasn't ended")
        self.current.pop("finished_at", None)
        self.current.pop("winners", None)
        self._changed()

    @callback
    def add_player(self, name: str) -> str:
        self._check_open()
        if len(self.current["players"]) >= MAX_PLAYERS:
            raise ScorerError("too_many_players", "Too many players")
        player = _new_player(name, _free_colour(self.current))
        self.current["players"].append(player)
        self._changed()
        return player["id"]

    @callback
    def rename_game(self, game_name: str) -> None:
        """Name (or rename) the current game. Empty clears the name."""
        game_name = _clean_game_name(game_name)
        if game_name:
            self.current["name"] = game_name
        else:
            self.current.pop("name", None)
        self._changed()

    @callback
    def shuffle_players(self) -> None:
        """Randomise the turn order. Only before anyone has scored."""
        self._check_open()
        if _has_scores(self.current):
            raise ScorerError("has_scores", "Turn order can only change before anyone scores")
        players = self.current["players"]
        if len(players) < 2:
            raise ScorerError("too_few_players", "Add another player to shuffle")
        before = [p["id"] for p in players]
        for _ in range(20):
            random.shuffle(players)
            if [p["id"] for p in players] != before:
                break
        self._changed()

    @callback
    def rename_player(self, player_id: str, name: str) -> None:
        self._player(player_id)["name"] = _clean_name(name)
        self._changed()

    @callback
    def remove_player(self, player_id: str) -> None:
        self._check_open()
        self.current["players"].remove(self._player(player_id))
        self._changed()

    @callback
    def add_score(self, player_id: str, value: Any) -> str:
        self._check_open()
        player = self._player(player_id)
        if len(player["entries"]) >= MAX_SCORES:
            raise ScorerError("too_many_scores", "Too many scores")
        entry = {"id": _new_id(), "value": _clean_score(value)}
        player["entries"].append(entry)
        self._changed()
        return entry["id"]

    @callback
    def set_score(self, player_id: str, entry_id: str, value: Any) -> None:
        self._check_open()
        player = self._player(player_id)
        self._entry(player, entry_id)["value"] = _clean_score(value)
        self._changed()

    @callback
    def delete_score(self, player_id: str, entry_id: str) -> None:
        self._check_open()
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
