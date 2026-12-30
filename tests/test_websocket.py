"""Scoring through the WebSocket API."""

from pytest_homeassistant_custom_component.common import flush_store

from custom_components.games_scorer.const import DOMAIN
from custom_components.games_scorer.store import ScorerStore


async def _ws(client, msg_id, **data):
    await client.send_json({"id": msg_id, **data})
    return await client.receive_json()


def _values(result, index):
    return [e["value"] for e in result["current"]["players"][index]["entries"]]


async def test_scores_one_at_a_time(hass, setup_entry, hass_ws_client):
    """Matches a paper sheet: players add scores in turn, counts can differ."""
    client = await hass_ws_client(hass)

    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B", "C", "D"])
    assert res["success"]
    a, b, c, d = (p["id"] for p in res["result"]["current"]["players"])

    msg_id = 2
    for player, value in [(a, 1), (b, 2), (c, 2), (d, 1), (a, 3), (b, -2), (a, 5)]:
        res = await _ws(client, msg_id, type=f"{DOMAIN}/add_score", player_id=player, value=value)
        assert res["success"], res
        msg_id += 1

    assert _values(res["result"], 0) == [1, 3, 5]
    assert _values(res["result"], 1) == [2, -2]
    assert _values(res["result"], 3) == [1]
    entry_id = res["result"]["created_id"]
    assert entry_id == res["result"]["current"]["players"][0]["entries"][2]["id"]


async def test_edit_and_delete_score(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]
    first = (await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=4))["result"]["created_id"]
    await _ws(client, 3, type=f"{DOMAIN}/add_score", player_id=a, value=6)

    res = await _ws(client, 4, type=f"{DOMAIN}/set_score", player_id=a, entry_id=first, value=-3)
    assert _values(res["result"], 0) == [-3, 6]

    res = await _ws(client, 5, type=f"{DOMAIN}/delete_score", player_id=a, entry_id=first)
    assert _values(res["result"], 0) == [6]


async def test_players_and_games(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["E", "K"])
    e, k = (p["id"] for p in res["result"]["current"]["players"])
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=e, value=10)

    res = await _ws(client, 3, type=f"{DOMAIN}/rename_player", player_id=k, name="Kel")
    assert res["result"]["current"]["players"][1]["name"] == "Kel"
    res = await _ws(client, 4, type=f"{DOMAIN}/add_player", name="B")
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["E", "Kel", "B"]
    b = res["result"]["current"]["players"][2]["id"]
    res = await _ws(client, 5, type=f"{DOMAIN}/remove_player", player_id=b)
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["E", "Kel"]

    # A new game keeps the old one as a past game, with the same players.
    res = await _ws(client, 6, type=f"{DOMAIN}/new_game")
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["E", "Kel"]
    assert all(p["entries"] == [] for p in res["result"]["current"]["players"])
    assert len(res["result"]["past"]) == 1
    past_id = res["result"]["past"][0]["id"]

    # A game with no scores isn't kept.
    res = await _ws(client, 7, type=f"{DOMAIN}/new_game", players=["A"])
    assert len(res["result"]["past"]) == 1

    res = await _ws(client, 8, type=f"{DOMAIN}/delete_past_game", game_id=past_id)
    assert res["result"]["past"] == []


async def test_bad_input_is_refused(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]

    for i, value in enumerate([1.5, True, None, "3"], start=2):
        res = await _ws(client, i, type=f"{DOMAIN}/add_score", player_id=a, value=value)
        assert not res["success"], value
    res = await _ws(client, 10, type=f"{DOMAIN}/add_score", player_id="nobody", value=1)
    assert res["error"]["code"] == "not_found"
    res = await _ws(client, 11, type=f"{DOMAIN}/add_score", player_id=a, value=10_000_000)
    assert res["error"]["code"] == "invalid_score"
    res = await _ws(client, 12, type=f"{DOMAIN}/rename_player", player_id=a, name="  ")
    assert res["error"]["code"] == "invalid_name"
    res = await _ws(client, 13, type=f"{DOMAIN}/new_game", players=["X" * 13])
    assert res["error"]["code"] == "invalid_name"
    res = await _ws(client, 14, type=f"{DOMAIN}/set_score", player_id=a, entry_id="nope", value=1)
    assert res["error"]["code"] == "not_found"


async def test_subscribe_gets_updates(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/subscribe"})
    res = await client.receive_json()
    assert res["success"]
    event = await client.receive_json()
    assert event["type"] == "event"
    assert event["event"]["current"]["players"] == []

    other = await hass_ws_client(hass)
    await _ws(other, 1, type=f"{DOMAIN}/new_game", players=["Z"])
    event = await client.receive_json()
    assert event["id"] == 1
    assert event["event"]["current"]["players"][0]["name"] == "Z"


async def test_scores_survive_restart(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=42)
    store: ScorerStore = hass.data[DOMAIN]["store"]
    await flush_store(store._store)

    fresh = ScorerStore(hass)
    await fresh.async_load()
    assert fresh.current["players"][0]["entries"][0]["value"] == 42


async def test_old_round_games_are_converted(hass, hass_storage):
    hass_storage[DOMAIN] = {
        "version": 1,
        "key": DOMAIN,
        "data": {
            "current": {
                "id": "g1",
                "created": "2026-12-28T00:00:00+00:00",
                "players": [{"id": "pa", "name": "A"}, {"id": "pb", "name": "B"}],
                "rounds": [
                    {"id": "r1", "scores": {"pa": 1, "pb": None}},
                    {"id": "r2", "scores": {"pa": 3, "pb": 2}},
                ],
            },
            "past": [],
        },
    }
    store = ScorerStore(hass)
    await store.async_load()
    assert "rounds" not in store.current
    assert [e["value"] for e in store.current["players"][0]["entries"]] == [1, 3]
    assert [e["value"] for e in store.current["players"][1]["entries"]] == [2]


async def test_not_loaded(hass, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/get")
    assert not res["success"]


async def test_end_game_and_undo(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B", "C"])
    a, b, c = (p["id"] for p in res["result"]["current"]["players"])
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=10)
    await _ws(client, 3, type=f"{DOMAIN}/add_score", player_id=b, value=10)
    await _ws(client, 4, type=f"{DOMAIN}/add_score", player_id=c, value=3)

    res = await _ws(client, 5, type=f"{DOMAIN}/end_game")
    game = res["result"]["current"]
    assert game["finished_at"]
    assert game["low_wins"] is False
    assert set(game["winners"]) == {a, b}  # a tie shares the win

    # A finished game can't be scored.
    res = await _ws(client, 6, type=f"{DOMAIN}/add_score", player_id=a, value=1)
    assert res["error"]["code"] == "game_finished"
    res = await _ws(client, 7, type=f"{DOMAIN}/end_game")
    assert res["error"]["code"] == "game_finished"

    res = await _ws(client, 8, type=f"{DOMAIN}/undo_end_game")
    game = res["result"]["current"]
    assert "finished_at" not in game and "winners" not in game
    assert _values(res["result"], 0) == [10]

    res = await _ws(client, 9, type=f"{DOMAIN}/end_game", low_wins=True)
    assert res["result"]["current"]["winners"] == [c]
    assert res["result"]["current"]["low_wins"] is True


async def test_end_game_needs_scores(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    res = await _ws(client, 2, type=f"{DOMAIN}/end_game")
    assert res["error"]["code"] == "no_scores"
    res = await _ws(client, 3, type=f"{DOMAIN}/undo_end_game")
    assert res["error"]["code"] == "not_finished"


async def test_load_past_game(hass, setup_entry, hass_ws_client):
    """New game saves the current one; loading swaps it back, nothing is lost."""
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=7)
    first_id = res["result"]["current"]["id"]

    res = await _ws(client, 3, type=f"{DOMAIN}/new_game", players=["B"])
    b = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 4, type=f"{DOMAIN}/add_score", player_id=b, value=3)
    second_id = res["result"]["current"]["id"]

    res = await _ws(client, 5, type=f"{DOMAIN}/load_game", game_id=first_id)
    assert res["result"]["current"]["id"] == first_id
    assert "saved_at" not in res["result"]["current"]
    assert [g["id"] for g in res["result"]["past"]] == [second_id]

    # Scoring carries on in the loaded game.
    res = await _ws(client, 6, type=f"{DOMAIN}/add_score", player_id=a, value=1)
    assert _values(res["result"], 0) == [7, 1]

    res = await _ws(client, 7, type=f"{DOMAIN}/load_game", game_id="nope")
    assert res["error"]["code"] == "not_found"


async def test_load_skips_empty_current_game(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=7)
    first_id = res["result"]["current"]["id"]
    await _ws(client, 3, type=f"{DOMAIN}/new_game")  # empty game now current
    res = await _ws(client, 4, type=f"{DOMAIN}/load_game", game_id=first_id)
    assert res["result"]["past"] == []


async def test_shuffle_turn_order(hass, setup_entry, hass_ws_client):
    """Shuffling changes the order, keeps each player's colour, and stops once scored."""
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B", "C", "D"])
    players = res["result"]["current"]["players"]
    colours = {p["id"]: p["colour"] for p in players}
    assert sorted(colours.values()) == [0, 1, 2, 3]
    order = [p["id"] for p in players]

    res = await _ws(client, 2, type=f"{DOMAIN}/shuffle_players")
    assert res["success"]
    shuffled = res["result"]["current"]["players"]
    assert [p["id"] for p in shuffled] != order
    assert sorted(p["id"] for p in shuffled) == sorted(order)
    assert all(p["colour"] == colours[p["id"]] for p in shuffled)

    res = await _ws(client, 3, type=f"{DOMAIN}/shuffle_players")
    assert res["success"]

    first = shuffled[0]["id"]
    await _ws(client, 4, type=f"{DOMAIN}/add_score", player_id=first, value=5)
    res = await _ws(client, 5, type=f"{DOMAIN}/shuffle_players")
    assert res["error"]["code"] == "has_scores"


async def test_colours_given_and_added(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B"], colours=[3, 1])
    assert [p["colour"] for p in res["result"]["current"]["players"]] == [3, 1]
    res = await _ws(client, 2, type=f"{DOMAIN}/add_player", name="C")
    assert res["result"]["current"]["players"][2]["colour"] == 0
    # Bad colour lists fall back to the usual order.
    res = await _ws(client, 3, type=f"{DOMAIN}/new_game", players=["A", "B"], colours=[1, 1])
    assert [p["colour"] for p in res["result"]["current"]["players"]] == [0, 1]
    # New game with no players keeps everyone's colour.
    await _ws(client, 4, type=f"{DOMAIN}/new_game", players=["X", "Y"], colours=[5, 2])
    res = await _ws(client, 5, type=f"{DOMAIN}/new_game")
    assert [p["colour"] for p in res["result"]["current"]["players"]] == [5, 2]


async def test_shuffle_needs_two_players(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    res = await _ws(client, 2, type=f"{DOMAIN}/shuffle_players")
    assert res["error"]["code"] == "too_few_players"


async def test_game_names(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B"], name="  Rummy  ")
    assert res["result"]["current"]["name"] == "Rummy"
    a = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 2, type=f"{DOMAIN}/add_score", player_id=a, value=5)

    # New game with no name given keeps the same game name.
    res = await _ws(client, 3, type=f"{DOMAIN}/new_game")
    assert res["result"]["current"]["name"] == "Rummy"
    assert res["result"]["past"][0]["name"] == "Rummy"

    # An empty name means unnamed.
    res = await _ws(client, 4, type=f"{DOMAIN}/new_game", players=["A"], name="")
    assert "name" not in res["result"]["current"]

    res = await _ws(client, 5, type=f"{DOMAIN}/rename_game", name="Five Hundred")
    assert res["result"]["current"]["name"] == "Five Hundred"
    res = await _ws(client, 6, type=f"{DOMAIN}/rename_game", name="")
    assert "name" not in res["result"]["current"]
    res = await _ws(client, 7, type=f"{DOMAIN}/rename_game", name="x" * 31)
    assert res["error"]["code"] == "invalid_name"
