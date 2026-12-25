import os
import httpx
from contextlib import asynccontextmanager
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


@asynccontextmanager
async def connect(auth):
    async with httpx.AsyncClient(
        headers={"Authorization": auth}, timeout=60, trust_env=False
    ) as http:
        async with streamable_http_client(
            os.getenv("MCP_URL", "http://127.0.0.1:8000/mcp"), http_client=http
        ) as (r, w, _):
            async with ClientSession(r, w) as client:
                await client.initialize()
                yield client
