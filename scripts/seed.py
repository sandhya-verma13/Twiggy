from functools import cache
import asyncio
import json
from pathlib import Path
from collections import Counter
from pymongo import ReplaceOne
from backend.core import db, centers, allergens


def catalogue():
    def read(name):
        return json.loads(
            (Path(__file__).parents[1] / "datasets" / (name + ".json")).read_text(
                encoding="utf8"
            )
        )

    rs, ds = read("restaurants"), read("dishes")
    for rows, prefix, count, width in [(rs, "R", 120, 3), (ds, "D", 3000, 4)]:
        if len(rows) != count or {x["id"] for x in rows} != {
            f"{prefix}{i:0{width}}" for i in range(1, count + 1)
        }:
            raise ValueError("Invalid IDs")
    if Counter(d["restaurant_id"] for d in ds) != {r["id"]: 25 for r in rs} or set(
        centers
    ) != {r["city"] for r in rs}:
        raise ValueError("Invalid restaurant references")
    for d in ds:
        price = d.pop("price")
        if (
            type(price) is not int
            or price <= 0
            or d["veg_type"] not in ("veg", "egg", "nonveg")
        ):
            raise ValueError(d["id"])
        d["price_paise"] = price * 100
        d["allergens"] = allergens(d["allergens"])
    return rs, ds


async def seed():
    rs, ds = catalogue()
    await db.users.create_index("email", unique=True, sparse=True)
    await db.conversations.create_index([("uid", 1), ("created", 1)])
    await db.restaurants.create_index("city")
    await db.dishes.create_index("restaurant_id")
    for col, rows in [(db.restaurants, rs), (db.dishes, ds)]:
        await col.bulk_write(
            [
                ReplaceOne({"_id": r["id"]}, dict(_id=r["id"], **r), upsert=True)
                for r in rows
            ]
        )
        if await col.count_documents({}) != len(rows):
            raise RuntimeError("Unexpected catalogue records")
        print(col.name, len(rows))


if __name__ == "__main__":
    asyncio.run(seed())


@cache
def dish_names():
    _, dishes = catalogue()
    return sorted({d["name"].lower() for d in dishes}, key=len, reverse=True)
