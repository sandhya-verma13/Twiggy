import os
import re
import time
import secrets
from typing import Literal
import jwt
from dotenv import load_dotenv
from fastapi import HTTPException, Header
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pymongo import AsyncMongoClient

load_dotenv()
key = os.environ["JWT_SECRET"]
if len(key) < 32:
    raise RuntimeError("Set a random JWT_SECRET of at least 32 characters")
db = AsyncMongoClient(
    os.getenv("MONGO_URI", "mongodb://127.0.0.1:27017"), serverSelectionTimeoutMS=5000
)[os.getenv("DB_NAME", "twiggy")]
centers = {
    "Bengaluru": (12.9716, 77.5946),
    "Delhi": (28.6139, 77.209),
    "Mumbai": (19.076, 72.8777),
    "Chennai": (13.0827, 80.2707),
    "Hyderabad": (17.385, 78.4867),
    "Pune": (18.5204, 73.8567),
}


def norm(s):
    return re.sub(r"[\s_-]", "", s.lower())


aliases = {
    "peanut": "peanut peanuts groundnut groundnuts",
    "tree_nut": "treenut treenuts almond almonds cashew cashews walnut walnuts pistachio",
    "egg": "egg eggs",
    "dairy": "dairy milk lactose",
    "soy": "soy soya soybean soybeans",
    "shellfish": "shellfish shrimp prawns prawn crab",
    "gluten": "gluten wheat",
}


def allergens(values):
    out = set()
    for v in values:
        a = norm(v)
        if a in ("nut", "nuts"):
            out.update(["tree_nut", "peanut"])
        else:
            match = next((k for k, w in aliases.items() if a in w.split()), None)
            if not match:
                raise ValueError("Unsupported allergen")
            out.add(match)
    return sorted(out)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Profile(Strict):
    diet: Literal["veg", "nonveg", "eggetarian", "jain"]
    city: str
    allergens: list[str] = []
    address: str = Field("", max_length=300)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)
    budget: int | None = Field(None, strict=True, gt=0, le=1000000)

    @field_validator("diet", mode="before")
    @classmethod
    def diet_label(cls, v):
        if not isinstance(v, str):
            raise ValueError("Diet required")
        a = norm(v)
        return {
            "vegetarian": "veg",
            "nonvegetarian": "nonveg",
            "egg": "eggetarian",
        }.get(a, a)

    @field_validator("allergens")
    @classmethod
    def normalize(cls, v):
        return allergens(v)

    @model_validator(mode="after")
    def location(self):
        if self.city not in centers or (self.lat is None) != (self.lng is None):
            raise ValueError("Invalid city or coordinate pair")
        return self


def issue(uid):
    return {
        "token": jwt.encode(
            {"sub": uid, "exp": int(time.time()) + 86400}, key, algorithm="HS256"
        )
    }


def identity(authorization: str = Header("")):
    try:
        scheme, token = authorization.split()
        if scheme.lower() == "bearer":
            return jwt.decode(
                token, key, algorithms=["HS256"], options={"require": ["exp", "sub"]}
            )["sub"]
    except (ValueError, jwt.InvalidTokenError):
        pass
    raise HTTPException(401, "Invalid or expired bearer token")


def check(ok, message):
    if not ok:
        raise HTTPException(409, message)


def nonce():
    return secrets.token_urlsafe(24)


async def account(uid):
    u = await db.users.find_one({"_id": uid}, {"password": 0})
    if not u:
        raise HTTPException(401, "Unknown account")
    return u


async def commit(u, **updates):
    guard = {"_id": u["_id"], "version": u["version"]}
    if u.get("consuming"):
        guard["pending.confirmation_id"] = u["pending"]["confirmation_id"]
        guard["pending.expires_at"] = {"$gt": time.time()}
    result = await db.users.update_one(
        guard,
        {"$set": {"pending": None, "consent": None, **updates}, "$inc": {"version": 1}},
    )
    check(result.modified_count, "State changed. Refresh and retry.")
