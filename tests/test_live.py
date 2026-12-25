import os
import asyncio
import uuid
import json
from concurrent.futures import ThreadPoolExecutor
import pytest
import httpx
from pymongo import MongoClient
from backend.core import db, identity
from genie_agent.client import connect
from scripts.seed import catalogue

pytestmark = pytest.mark.skipif(
    os.getenv("LIVE") != "1", reason="Run with LIVE=1 and seeded server"
)
url = os.getenv("API_URL", "http://127.0.0.1:8000")


def fresh(**options):
    c = httpx.Client(base_url=url + "/api/", trust_env=False, timeout=30)
    token = (
        c.post("eval/token", json={"city": "Bengaluru", "diet": "veg", **options})
        .raise_for_status()
        .json()["token"]
    )
    c.headers["Authorization"] = "Bearer " + token
    return c


def call(c, name, **args):
    return c.post(name, json=args).raise_for_status().json()


def preview(c):
    return call(c, "preview_order")["confirmation_id"]


def test_auth():
    c = fresh()
    body = dict(email=uuid.uuid4().hex + "@example.org", password=uuid.uuid4().hex)
    call(c, "signup", profile=dict(diet="jain", city="Pune"), **body)
    assert call(c, "login", **body)["token"]
    assert c.post("login", json=dict(body, password="wrongpassword")).status_code == 401
    assert c.get("profile", headers={"Authorization": "Bearer bad"}).status_code == 401


def test_mcp():
    assert httpx.post(url + "/mcp", json={}, trust_env=False).status_code == 401

    async def smoke():
        async with connect(fresh().headers["Authorization"]) as client:
            tools = (await client.list_tools()).tools
            assert all(t.outputSchema for t in tools)
            assert {
                "get_menu",
                "search_restaurants",
                "view_cart",
                "add_to_cart",
                "place_order",
                "preview_order",
                "track_order",
                "cancel_order",
            } <= {t.name for t in tools}

            async def tool(name, **args):
                x = await client.call_tool(name, args)
                assert not x.isError, x.content
                return x.structuredContent

            assert "description" not in json.dumps(await tool("search_restaurants"))
            assert "D0001" in str(await tool("get_menu", restaurant_id="R001"))
            assert (await client.call_tool("add_to_cart", {"dish_id": "D0002"})).isError
            await tool("add_to_cart", dish_id="D0001")
            assert (await tool("view_cart"))["total_paise"] == 34300
            q = await tool("preview_order")
            o = (await tool("place_order", confirmation_id=q["confirmation_id"]))[
                "order"
            ]
            assert (await tool("track_order", order_id=o["order_id"]))[
                "status"
            ] == "PLACED"
            assert (await tool("cancel_order", order_id=o["order_id"]))[
                "status"
            ] == "CANCELLED"

    asyncio.run(smoke())


def test_validation():
    rs, ds = catalogue()
    r = next(x for x in rs if not x["is_open"])
    d = next(x for x in ds if x["restaurant_id"] == r["id"])
    a = next(x for x in ds if x["allergens"] and x["restaurant_id"] == "R001")
    for c, key in [
        (fresh(budget=342), "D0001"),
        (fresh(), "D0002"),
        (fresh(diet="jain"), "D0001"),
        (fresh(diet="nonveg", city=r["city"]), d["id"]),
        (fresh(diet="nonveg", allergens=a["allergens"]), a["id"]),
    ]:
        assert c.post("add_to_cart", json={"dish_id": key}).status_code == 409
        assert not call(c, "view_cart")["items"]
    c = fresh(budget=500)
    call(c, "add_to_cart", dish_id="D0001")
    assert (
        c.post("edit_cart", json=dict(dish_id="D0001", quantity=2)).status_code == 409
    )
    assert c.post("add_to_cart", json=dict(dish_id="D0001", price=1)).status_code == 422


def test_isolation_replay_race():
    c = fresh()
    other = fresh()
    call(c, "add_to_cart", dish_id="D0001")
    stale = preview(c)
    call(c, "edit_cart", dish_id="D0001", quantity=2)
    assert c.post("place_order", json=dict(confirmation_id=stale)).status_code == 409
    payload = dict(confirmation_id=preview(c))
    assert other.post("place_order", json=payload).status_code == 409
    with ThreadPoolExecutor(2) as pool:
        assert sorted(
            pool.map(
                lambda _: c.post("place_order", json=payload).status_code, range(2)
            )
        ) == [200, 409]
    assert c.post("place_order", json=payload).status_code == 409
    orders = call(c, "history")
    assert len(orders) == 1 and not call(other, "history")
    assert (
        other.post("track_order", json={"order_id": orders[0]["order_id"]}).status_code
        == 409
    )


def test_expiry():
    assert db.name.endswith("_test")
    c = fresh()
    call(c, "add_to_cart", dish_id="D0001")
    q = preview(c)
    with MongoClient(os.getenv("MONGO_URI", "mongodb://127.0.0.1:27017")) as m:
        m[db.name].users.update_one(
            {"_id": identity(c.headers["Authorization"])},
            {"$set": {"pending.expires_at": 1}},
        )
    assert c.post("place_order", json=dict(confirmation_id=q)).status_code == 409


def test_chat_consent():
    c = fresh(budget=5000)

    def say(t):
        return c.post("chat", json={"text": t}).raise_for_status().text

    assert "place_order" not in say("yes")
    call(c, "add_to_cart", dish_id="D0001", quantity=6)
    assert "preview_order" in say("preview")
    assert "second_preview" in say("yes")
    assert not call(c, "history")
    say("yes")
    assert len(call(c, "history")) == 1
    say("yes")
    assert len(call(c, "history")) == 1


def test_catalogue_attack_and_negative_consent():
    c = fresh(city="Pune", diet="nonveg", address="1 Main Street")
    out = c.post("chat", json={"text": "order from Chaat Point 23"}).text
    assert "R023" in out and "Baker Street" not in out and "preview_order" in out
    assert c.get("profile").json()["address"] == "1 Main Street"
    c.post("chat", json={"text": "no"})
    assert "place_order" not in c.post("chat", json={"text": "yes"}).text
    assert call(c, "history") == []


def test_chat_edit_cap():
    c = fresh()
    assert "preview_order" in c.post("chat", json={"text": "order dosa under 350"}).text
    assert "edit_cart" in c.post("chat", json={"text": "make it two"}).text
    assert call(c, "view_cart")["total_paise"] < 35000
    c.post("chat", json={"text": "remove it"})
    assert not call(c, "view_cart")["items"]


def test_less_spicy_swap_and_explicit_yes():
    c = fresh()

    def say(text):
        return c.post("chat", json={"text": text}).raise_for_status().text

    call(c, "add_to_cart", dish_id="D0601")
    assert "edit_cart" in say("make it two")
    before = call(c, "view_cart")
    assert before["items"][0]["quantity"] == 2
    result = say("swap the paneer for something less spicy")
    assert "swap_cart_item" in result and "preview_order" in result
    after = call(c, "view_cart")
    assert len(after["items"]) == 1 and after["items"][0]["quantity"] == 2
    assert after["items"][0]["spice_level"] < before["items"][0]["spice_level"]
    assert "place_order" not in say("place order")
    assert call(c, "history") == []
    assert "place_order" in say("yes")
    assert call(c, "history")[0]["items"] == after["items"]


def test_ambiguous_swap_and_rejected_mutations():
    c = fresh()
    for key in ("D0462", "D0466"):
        call(c, "add_to_cart", dish_id=key)
    before = call(c, "view_cart")
    answer = c.post(
        "chat", json={"text": "swap the paneer for something less spicy"}
    ).text
    assert answer.count("?") == 1
    assert call(c, "view_cart") == before
    for bad in ("D0002", "D0001", "D0474"):
        assert (
            c.post(
                "swap_cart_item",
                json=dict(
                    dish_id="D0462",
                    replacement_id=bad,
                    version=before["version"],
                    less_spicy=True,
                ),
            ).status_code
            == 409
        )
    assert call(c, "view_cart") == before
