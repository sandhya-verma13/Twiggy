import asyncio
import os
from fastapi.middleware.cors import CORSMiddleware
import json
import inspect
import re
from fastapi import Query
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request, Depends
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import create_model
from .auth import router
from .commerce import operations, bearer, history, safe, limit
from .core import account
from .core import identity, Strict, db
from mcp_server.server import server, transport
from genie_agent.chat import stream, Message
from genie_agent.provider import provider


@asynccontextmanager
async def lifespan(app):
    await db.users.create_index("email", unique=True, sparse=True)
    async with server.session_manager.run():
        yield


app = FastAPI(lifespan=lifespan)
app.include_router(router)


@app.exception_handler(RequestValidationError)
async def invalid(request: Request, exc: RequestValidationError):
    return JSONResponse(
        {"detail": [{"loc": list(e["loc"]), "msg": e["msg"]} for e in exc.errors()]},
        422,
    )


class Gate:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        auth = Request(scope).headers.get("authorization", "")
        if scope["path"].startswith("/mcp"):
            try:
                identity(auth)
            except HTTPException:
                return await JSONResponse(
                    {"detail": "Bearer required"},
                    401,
                    headers={"WWW-Authenticate": "Bearer"},
                )(scope, receive, send)
        token = bearer.set(auth)
        try:
            await self.app(scope, receive, send)
        finally:
            bearer.reset(token)


app.add_middleware(Gate)

origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("FRONTEND_ORIGINS", "").split(",")
    if origin.strip()
]
if origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Authorization", "Content-Type"],
    )


@app.get("/healthz")
async def health():
    await db.command("ping")
    return {"status": "ok"}


def register(fn):
    sig = inspect.signature(fn)
    args = create_model(
        fn.__name__ + "Input",
        __base__=Strict,
        **{
            k: (
                p.annotation,
                ... if p.default is inspect.Parameter.empty else p.default,
            )
            for k, p in sig.parameters.items()
        },
    )

    async def endpoint(body: args):
        return await fn(**body.model_dump())

    app.post(
        "/api/" + fn.__name__, response_model=sig.return_annotation, name=fn.__name__
    )(endpoint)


for fn in operations:
    register(fn)


@app.get("/api/conversation")
async def conversation(uid=Depends(identity)):
    rows = (
        await db.conversations.find({"uid": uid}, {"_id": 0, "uid": 0})
        .sort("created", -1)
        .limit(40)
        .to_list()
    )
    return rows[::-1]


@app.get("/api/catalogue")
async def catalogue(
    uid=Depends(identity),
    page: int = Query(1, ge=1, le=10000),
    q: str = Query("", max_length=80),
    city: str = Query("", max_length=50),
):
    """Browse the full catalogue without relaxing checkout restrictions."""
    user = await account(uid)
    profile = user["profile"]
    restaurants = {
        r["_id"]: r
        async for r in db.restaurants.find({}, {"city": 1, "name": 1, "is_open": 1})
    }
    query = {}
    if city:
        query["restaurant_id"] = {
            "$in": [key for key, r in restaurants.items() if r["city"] == city]
        }
    term = q.strip().casefold()
    if term:
        pattern = {"$regex": re.escape(term), "$options": "i"}
        matching = [
            key
            for key, r in restaurants.items()
            if term in r["name"].casefold() or term in key.casefold()
        ]
        query["$or"] = [
            {"name": pattern},
            {"id": pattern},
            {"restaurant_id": {"$in": matching}},
        ]
    size = 24
    entries = []
    async for d in (
        db.dishes.find(query, {"_id": 0})
        .sort("_id", 1)
        .skip((page - 1) * size)
        .limit(size)
    ):
        r = restaurants[d["restaurant_id"]]
        reasons = []
        if not safe(profile, d):
            reasons.append("Diet or allergy restriction")
        if r["city"] != profile["city"]:
            reasons.append("Outside delivery city")
        if not r["is_open"]:
            reasons.append("Closed")
        if limit(user) and d["price_paise"] > 100 * limit(user):
            reasons.append("Over budget")
        entries.append(dict(**d, restaurant=r["name"], city=r["city"], reasons=reasons))
    return {
        "items": entries,
        "cities": sorted({r["city"] for r in restaurants.values()}),
        "total": await db.dishes.count_documents(query),
        "size": size,
    }


@app.get("/api/agent")
async def agent(uid=Depends(identity)):
    return {"label": provider().label}


@app.post("/api/chat")
async def chat(body: Message, uid=Depends(identity)):
    return StreamingResponse(
        stream(uid, bearer.get(), body.text),
        media_type="text/event-stream",
        headers={"X-Accel-Buffering": "no", "Cache-Control": "no-cache"},
    )


@app.get("/api/events")
async def events(uid=Depends(identity)):
    async def updates():
        last = ""
        while True:
            payload = json.dumps([o.model_dump() for o in await history()])
            yield "data: " + payload + "\n\n" if payload != last else ": ping\n\n"
            last = payload
            await asyncio.sleep(3)

    return StreamingResponse(
        updates(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


app.mount("/", transport)
