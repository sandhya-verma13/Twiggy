import asyncio
import json
import httpx
from genie_agent.provider import provider
from genie_agent.chat import model, resolve_local_plan, Plan


def test_streamed_openai_tool(monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "unit-test-only")
    monkeypatch.setenv("AGENT_MODE", "auto")
    monkeypatch.setenv("LLM_BASE_URL", "https://example.invalid")
    config = provider()
    assert config.key not in repr(config)

    def respond(request):
        assert str(request.url) == "https://api.openai.com/v1/chat/completions"
        assert request.headers["authorization"] == "Bearer unit-test-only"
        assert (
            json.loads(request.content)["tool_choice"]["function"]["name"] == "intent"
        )
        events = [
            {
                "choices": [
                    {
                        "delta": {
                            "tool_calls": [
                                {"index": 0, "function": {"arguments": part}}
                            ]
                        }
                    }
                ]
            }
            for part in ['{"action":', '"find","dish":"dosa"}']
        ]
        events.append({"choices": [], "usage": {"total_tokens": 17}})
        return httpx.Response(
            200,
            text="".join("data: " + json.dumps(e) + "\n\n" for e in events)
            + "data: [DONE]\n\n",
        )

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(respond), **kw),
    )

    async def collect():
        user = {
            "profile": {"city": "Pune", "allergens": [], "diet": "veg", "budget": 300},
            "cart": {},
        }
        return [x async for x in model("find dosa", user, [], config)]

    events = asyncio.run(collect())
    assert events[-1][1].dish == "dosa" and events[-2] == (
        "usage",
        {"total_tokens": 17},
    )
    monkeypatch.setenv("AGENT_MODE", "local")
    assert provider().mode == "local"


def test_openai_quota_is_labelled(monkeypatch):
    from genie_agent.provider import Provider

    config = Provider(
        "openai", "https://api.openai.com/v1", "gpt-4.1-mini", "unit-test-only"
    )
    client = httpx.AsyncClient

    def respond(request):
        return httpx.Response(429, json={"error": {"code": "credit_balance_exhausted"}})

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(respond), **kw),
    )

    async def collect():
        user = {
            "profile": {"city": "Pune", "allergens": [], "diet": "veg", "budget": 300},
            "cart": {},
        }
        return [x async for x in model("find dosa", user, [], config)]

    events = asyncio.run(collect())
    assert events[0][0] == "fallback"
    assert events[-1][1].action == "find"


def test_ollama_no_cloud_credentials_and_structured_approval(monkeypatch):
    monkeypatch.setenv("AGENT_MODE", "ollama")
    monkeypatch.setenv("OPENAI_API_KEY", "must-not-send")
    monkeypatch.setenv("LLM_BASE_URL", "https://example.invalid")
    monkeypatch.setenv("OLLAMA_MODEL", "qwen3:1.7b")
    config = provider()
    assert not config.key and config.label == "Ollama / qwen3:1.7b"

    def respond(request):
        assert str(request.url) == "http://127.0.0.1:11434/api/chat"
        assert "authorization" not in request.headers
        assert b"must-not-send" not in request.content
        body = json.loads(request.content)
        assert body["stream"] and body["think"] is False
        assert "place_order" not in body["format"]["properties"]["action"]["enum"]
        entries = [
            {"message": {"content": part}}
            for part in ['{"action":', '"order","dish":"biryani"}']
        ]
        entries.append({"done": True, "prompt_eval_count": 50, "eval_count": 8})
        return httpx.Response(200, text="\n".join(json.dumps(x) for x in entries))

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(respond), **kw),
    )

    async def collect():
        user = {
            "profile": {
                "city": "Mumbai",
                "allergens": [],
                "diet": "nonveg",
                "budget": 500,
            },
            "cart": {},
        }
        return [x async for x in model("chicken biryani for two", user, [], config)]

    events = asyncio.run(collect())
    assert events[-2] == ("usage", {"prompt_tokens": 50, "completion_tokens": 8})
    assert events[-1][1].quantity == 2 and events[-1][1].dish == "chicken biryani"


def test_ollama_disconnected_no_silent_provider_switch(monkeypatch):
    import pytest

    monkeypatch.setenv("AGENT_MODE", "ollama")

    def respond(request):
        assert request.url.host == "127.0.0.1"
        raise httpx.ConnectError("offline")

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: client(transport=httpx.MockTransport(respond), **kw),
    )

    async def collect():
        user = {
            "profile": {"city": "Delhi", "allergens": [], "diet": "veg", "budget": 500},
            "cart": {},
        }
        return [x async for x in model("order dinner", user, [], provider())]

    with pytest.raises(httpx.ConnectError):
        asyncio.run(collect())


def test_no_invented_budget_or_empty_cart_edit():
    assert (
        resolve_local_plan("order dosa", {}, Plan(action="order", budget=100)).budget
        is None
    )
    assert (
        resolve_local_plan("make it two", {}, Plan(action="order", dish="rice")).action
        == "ask"
    )
