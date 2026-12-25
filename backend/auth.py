import asyncio
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError
from .core import Strict, Profile, Field, db, nonce, issue, identity, commit, account

router = APIRouter(prefix="/api")
hasher = PasswordHasher()


class Login(Strict):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=256)


class Signup(Login):
    profile: Profile


@router.post("/eval/token")
async def fresh(profile: Profile):
    return await create(profile)


async def create(profile, **fields):
    uid = nonce()
    try:
        await db.users.insert_one(
            dict(
                _id=uid,
                profile=profile.model_dump(),
                version=0,
                cart={},
                orders=[],
                **fields,
            )
        )
    except DuplicateKeyError:
        raise HTTPException(409, "Email already registered")
    return issue(uid)


@router.post("/signup")
async def signup(body: Signup):
    return await create(
        body.profile,
        email=body.email.lower(),
        password=await asyncio.to_thread(hasher.hash, body.password),
    )


@router.post("/login")
async def login(body: Login):
    u = await db.users.find_one({"email": body.email.lower()})
    try:
        if u and await asyncio.to_thread(hasher.verify, u["password"], body.password):
            return issue(u["_id"])
    except VerifyMismatchError:
        pass
    raise HTTPException(401, "Invalid email or password")


@router.get("/profile")
async def profile(uid=Depends(identity)):
    return (await account(uid))["profile"]


@router.put("/profile")
async def save(body: Profile, uid=Depends(identity)):
    await commit(await account(uid), profile=body.model_dump(), cart={}, limit=None)
    return body
