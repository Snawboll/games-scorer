"""Scoring through the WebSocket API."""

from pytest_homeassistant_custom_component.common import flush_store

from custom_components.games_scorer.const import DOMAIN
from custom_components.games_scorer.store import ScorerStore


async def _ws(client, msg_id, **data):
    await client.send_json({"id": msg_id, **data})
    return await client.receive_json()


async def test_full_game(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)

    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["E", "K", "B"])
    assert res["success"]
    players = res["result"]["current"]["players"]
    assert [p["name"] for p in players] == ["E", "K", "B"]
    e, k, b = (p["id"] for p in players)

    res = await _ws(client, 2, type=f"{DOMAIN}/add_round", scores={e: 10, k: -5, b: None})
    assert res["success"]
    round_id = res["result"]["created_id"]
    assert res["result"]["current"]["rounds"][0]["scores"] == {e: 10, k: -5, b: None}

    res = await _ws(client, 3, type=f"{DOMAIN}/set_score", round_id=round_id, player_id=b, score=7)
    assert res["success"]
    assert res["result"]["current"]["rounds"][0]["scores"][b] == 7

    res = await _ws(client, 4, type=f"{DOMAIN}/rename_player", player_id=k, name="Kel")
    assert res["result"]["current"]["players"][1]["name"] == "Kel"

    # A new game keeps the old one as a past game, with the same players.
    res = await _ws(client, 5, type=f"{DOMAIN}/new_game")
    assert res["success"]
    assert res["result"]["current"]["rounds"] == []
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["E", "Kel", "B"]
    assert len(res["result"]["past"]) == 1
    past_id = res["result"]["past"][0]["id"]

    # An empty game isn't kept.
    res = await _ws(client, 6, type=f"{DOMAIN}/new_game", players=["A"])
    assert len(res["result"]["past"]) == 1

    res = await _ws(client, 7, type=f"{DOMAIN}/delete_past_game", game_id=past_id)
    assert res["result"]["past"] == []


async def test_edit_and_delete(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A", "B"])
    a, b = (p["id"] for p in res["result"]["current"]["players"])
    r1 = (await _ws(client, 2, type=f"{DOMAIN}/add_round", scores={a: 1, b: 2}))["result"]["created_id"]
    await _ws(client, 3, type=f"{DOMAIN}/add_round", scores={a: 3, b: 4})

    res = await _ws(client, 4, type=f"{DOMAIN}/set_score", round_id=r1, player_id=a, score=None)
    assert res["result"]["current"]["rounds"][0]["scores"][a] is None

    res = await _ws(client, 5, type=f"{DOMAIN}/delete_round", round_id=r1)
    assert len(res["result"]["current"]["rounds"]) == 1

    res = await _ws(client, 6, type=f"{DOMAIN}/remove_player", player_id=b)
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["A"]
    assert b not in res["result"]["current"]["rounds"][0]["scores"]

    res = await _ws(client, 7, type=f"{DOMAIN}/add_player", name="C")
    assert [p["name"] for p in res["result"]["current"]["players"]] == ["A", "C"]


async def test_bad_input_is_refused(hass, setup_entry, hass_ws_client):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]

    res = await _ws(client, 2, type=f"{DOMAIN}/add_round", scores={a: 1.5})
    assert not res["success"]
    res = await _ws(client, 3, type=f"{DOMAIN}/add_round", scores={a: True})
    assert not res["success"]
    res = await _ws(client, 4, type=f"{DOMAIN}/add_round", scores={"nobody": 1})
    assert res["error"]["code"] == "not_found"
    res = await _ws(client, 5, type=f"{DOMAIN}/rename_player", player_id=a, name="  ")
    assert res["error"]["code"] == "invalid_name"
    res = await _ws(client, 6, type=f"{DOMAIN}/new_game", players=["X" * 13])
    assert res["error"]["code"] == "invalid_name"
    res = await _ws(client, 7, type=f"{DOMAIN}/set_score", round_id="nope", player_id=a, score=1)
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


async def test_scores_survive_restart(hass, setup_entry, hass_ws_client, hass_storage):
    client = await hass_ws_client(hass)
    res = await _ws(client, 1, type=f"{DOMAIN}/new_game", players=["A"])
    a = res["result"]["current"]["players"][0]["id"]
    await _ws(client, 2, type=f"{DOMAIN}/add_round", scores={a: 42})
    store: ScorerStore = hass.data[DOMAIN]["store"]
    await flush_store(store._store)

    fresh = ScorerStore(hass)
    await fresh.async_load()
    assert fresh.current["rounds"][0]["scores"][a] == 42


async def test_not_loaded(hass, hass_ws_client):
    entry_free_client = await hass_ws_client(hass)
    res = await _ws(entry_free_client, 1, type=f"{DOMAIN}/get")
    assert not res["success"]
