import math
import time
from contextvars import ContextVar
from typing import Annotated
from pydantic import BaseModel, Field
from .core import db, account, commit, check, nonce, centers, identity

bearer = ContextVar("bearer", default="")


async def current():
    return await account(identity(bearer.get()))


Qty = Annotated[int, Field(ge=1, le=50, strict=True)]
Money = Annotated[int, Field(gt=0, strict=True)]


class Dish(BaseModel):
    id: str
    restaurant_id: str
    name: str
    price_paise: int
    veg_type: str
    jain_friendly: bool
    allergens: list[str]
    spice_level: int
    rating: float
    eta_minutes: int
    quantity: int = 1


class Restaurant(BaseModel):
    id: str
    name: str
    cuisine: str
    rating: float
    price_band: int
    is_open: bool
    eta_minutes: int
    from_paise: int
    match: Dish


class Cart(BaseModel):
    items: list[Dish]
    total_paise: int
    eta_minutes: int
    version: int
    budget_inr: int | None


class Preview(Cart):
    confirmation_id: str
    expires_at: float
    extra_required: bool


class Order(Cart):
    order_id: str
    created: float
    status: str
    address: str
    city: str


class Checkout(BaseModel):
    order: Order | None = None
    second_preview: Preview | None = None


def safe(p, d):
    kind = d["veg_type"]
    if (
        kind
        not in {
            "veg": {"veg"},
            "jain": {"veg"},
            "eggetarian": {"veg", "egg"},
            "nonveg": {"veg", "egg", "nonveg"},
        }[p["diet"]]
    ):
        return False
    if p["diet"] == "jain" and not d["jain_friendly"]:
        return False
    hazards = set(d["allergens"])
    if kind == "egg":
        hazards.add("egg")
    for word, label in [
        ("peanut", "peanut"),
        ("prawn", "shellfish"),
        ("crab", "shellfish"),
        ("paneer", "dairy"),
        ("butter", "dairy"),
        ("egg ", "egg"),
    ]:
        if word in d["name"].lower():
            hazards.add(label)
    return not hazards.intersection(p["allergens"])


def travel(p, r):
    lat, lng = centers[p["city"]] if p["lat"] is None else (p["lat"], p["lng"])
    a, b, c, d = map(math.radians, [lat, lng, r["lat"], r["lng"]])
    h = (
        math.sin((a - c) / 2) ** 2
        + math.cos(a) * math.cos(c) * math.sin((b - d) / 2) ** 2
    )
    return math.ceil(2 * 6371 * math.asin(min(1, math.sqrt(h))) * 60 / 25)


def cap(*values):
    return min((v for v in values if v is not None), default=None)


def limit(u):
    return cap(u["profile"]["budget"], u.get("limit"))


async def search_restaurants(
    cuisine: str = "",
    veg: bool = False,
    max_price: Money | None = None,
    min_rating: float = 0,
    max_eta: int = 600,
    dish: str = "",
    name: str = "",
    min_spice: int = 1,
    include_closed: bool = False,
) -> list[Restaurant]:
    """Search local restaurants. max_price in INR, max_eta minutes. match is the cheapest eligible dish."""
    u = await current()
    p = u["profile"]
    result = []
    async for r in db.restaurants.find({"city": p["city"]}, {"description": 0}):
        if (
            not (r["is_open"] or include_closed)
            or cuisine.lower() not in r["cuisine"].lower()
            or name.lower() not in r["name"].lower()
            or r["rating"] < min_rating
        ):
            continue
        choices = [
            x
            for x in await menu(u, r)
            if (not veg or x.veg_type == "veg")
            and (not max_price or x.price_paise <= 100 * max_price)
            and x.eta_minutes <= max_eta
            and dish.lower() in x.name.lower()
            and x.spice_level >= min_spice
        ]
        if choices:
            x = min(choices, key=lambda x: x.price_paise)
            result.append(
                Restaurant(
                    **r, match=x, from_paise=x.price_paise, eta_minutes=x.eta_minutes
                )
            )
    return sorted(result, key=lambda r: -r.rating)


async def menu(u, r):
    p = u["profile"]
    minutes = travel(p, r)
    return [
        Dish(**d, eta_minutes=d["prep_minutes"] + minutes)
        async for d in db.dishes.find({"restaurant_id": r["id"]})
        if safe(p, d) and (not limit(u) or d["price_paise"] <= limit(u) * 100)
    ]


async def restaurant(u, rid):
    r = await db.restaurants.find_one(
        {"_id": rid, "city": u["profile"]["city"]}, {"description": 0}
    )
    check(r, "Restaurant outside delivery area or unknown")
    return r


async def get_menu(restaurant_id: str) -> list[Dish]:
    """Profile-compatible dishes. Check opening status in search."""
    u = await current()
    return await menu(u, await restaurant(u, restaurant_id))


async def quote(u):
    items = []
    rid = None
    for key, n in u["cart"].items():
        d = await db.dishes.find_one({"_id": key})
        check(d and 1 <= n <= 50, "Unknown dish or invalid quantity")
        check(safe(u["profile"], d), "Diet or allergen conflict")
        check(not rid or rid == d["restaurant_id"], "One restaurant per cart")
        rid = d["restaurant_id"]
        r = await restaurant(u, rid)
        check(r["is_open"], "Restaurant closed")
        items.append(
            Dish(
                **d, quantity=n, eta_minutes=d["prep_minutes"] + travel(u["profile"], r)
            )
        )
    total = sum(i.price_paise * i.quantity for i in items)
    check(not limit(u) or total <= 100 * limit(u), "Cart exceeds budget")
    return Cart(
        items=items,
        total_paise=total,
        eta_minutes=max((i.eta_minutes for i in items), default=0),
        version=u["version"],
        budget_inr=limit(u),
    )


async def view_cart() -> Cart:
    return await quote(await current())


async def mutate(dish_id, n, add=False, budget=None):
    u = await current()
    if not add:
        check(dish_id in u["cart"], "Dish missing")
    if n:
        u["cart"][dish_id] = n + (u["cart"].get(dish_id, 0) if add else 0)
    else:
        del u["cart"][dish_id]
    u["limit"] = cap(u.get("limit"), budget) if u["cart"] else None
    cart = await quote(u)
    await commit(u, cart=u["cart"], limit=u["limit"])
    cart.version += 1
    return cart


async def add_to_cart(
    dish_id: str, quantity: Qty = 1, budget_inr: Money | None = None
) -> Cart:
    """Add units. budget_inr tightens the whole cart cap until empty."""
    return await mutate(dish_id, quantity, True, budget_inr)


async def edit_cart(
    dish_id: str, quantity: Qty, budget_inr: Money | None = None
) -> Cart:
    return await mutate(dish_id, quantity, budget=budget_inr)


async def swap_cart_item(
    dish_id: str,
    replacement_id: str,
    version: int,
    less_spicy: bool = False,
    budget_inr: Money | None = None,
) -> Cart:
    """Replace one cart line at the current cart version, preserving quantity."""
    u = await current()
    check(u["version"] == version, "Cart changed. Review the cart again.")
    check(
        dish_id in u["cart"] and replacement_id not in u["cart"],
        "Select a different dish",
    )
    before = await quote(u)
    old = next(i for i in before.items if i.id == dish_id)
    u["cart"][replacement_id] = u["cart"].pop(dish_id)
    u["limit"] = cap(u.get("limit"), budget_inr)
    after = await quote(u)
    new = next(i for i in after.items if i.id == replacement_id)
    check(old.restaurant_id == new.restaurant_id, "Use the same restaurant")
    check(
        not less_spicy or new.spice_level < old.spice_level,
        "Replacement must be less spicy",
    )
    await commit(u, cart=u["cart"], limit=u["limit"])
    after.version += 1
    return after


async def remove_from_cart(dish_id: str) -> Cart:
    return await mutate(dish_id, 0)


async def clear_cart() -> Cart:
    u = await current()
    await commit(u, cart={}, limit=None)
    return await view_cart()


async def prepare(u, c, second=False):
    check(c.items, "Empty cart")
    c.version += 1
    preview = Preview(
        **c.model_dump(),
        confirmation_id=nonce(),
        expires_at=time.time() + 300,
        extra_required=c.total_paise > 200000 and not second,
    )
    await commit(u, pending=preview.model_dump(), limit=u.get("limit"))
    return preview


async def preview_order(budget_inr: Money | None = None) -> Preview:
    u = await current()
    u["limit"] = cap(u.get("limit"), budget_inr)
    return await prepare(u, await quote(u))


async def place_order(confirmation_id: str) -> Checkout:
    """Call after explicit consent. If second_preview returned ask again before using new id."""
    u = await current()
    pending = u.get("pending")
    check(
        pending and pending["confirmation_id"] == confirmation_id,
        "Invalid or used confirmation",
    )
    c = await quote(u)
    check(
        c.model_dump() == Cart.model_validate(pending).model_dump()
        and pending["expires_at"] > time.time(),
        "Expired or changed quote",
    )
    u["consuming"] = True
    if pending["extra_required"]:
        return Checkout(second_preview=await prepare(u, c, True))
    order = Order(
        **c.model_dump(),
        order_id=nonce(),
        created=time.time(),
        status="PLACED",
        address=u["profile"]["address"],
        city=u["profile"]["city"],
    )
    await commit(u, cart={}, limit=None, orders=u["orders"] + [order.model_dump()])
    return Checkout(order=order)


def status(o):
    if o["status"] != "CANCELLED":
        o["status"] = [
            "PLACED",
            "ACCEPTED",
            "PREPARING",
            "OUT_FOR_DELIVERY",
            "DELIVERED",
        ][sum(time.time() - o["created"] >= s for s in (10, 25, 60, 120))]
    return Order(**o)


async def history() -> list[Order]:
    return [status(o) for o in reversed((await current())["orders"])]


def find(u, key):
    o = next((o for o in u["orders"] if o["order_id"] == key), None)
    check(o, "Unknown order")
    return o


async def track_order(order_id: str) -> Order:
    return status(find(await current(), order_id))


async def cancel_order(order_id: str) -> Order:
    u = await current()
    o = find(u, order_id)
    check(status(o).status in ("PLACED", "ACCEPTED"), "Too late to cancel")
    o["status"] = "CANCELLED"
    await commit(u, orders=u["orders"])
    return status(o)


operations = [
    search_restaurants,
    get_menu,
    add_to_cart,
    edit_cart,
    swap_cart_item,
    remove_from_cart,
    clear_cart,
    view_cart,
    preview_order,
    place_order,
    track_order,
    cancel_order,
    history,
]
