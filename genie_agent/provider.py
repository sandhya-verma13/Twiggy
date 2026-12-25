import os
from dataclasses import dataclass, field
from pathlib import Path
from dotenv import dotenv_values


@dataclass(frozen=True)
class Provider:
    mode: str
    base: str = ""
    model: str = ""
    key: str = field(default="", repr=False)

    @property
    def label(self):
        if self.mode == "ollama":
            return "Ollama / " + self.model
        if self.mode == "local":
            return "Local rules"
        return ("OpenAI" if self.mode == "openai" else "LLM") + " / " + self.model


def provider():
    mode = os.getenv("AGENT_MODE", "auto")
    if mode == "ollama":
        return Provider(
            "ollama",
            "http://127.0.0.1:11434",
            os.getenv("OLLAMA_MODEL") or "qwen3:1.7b",
        )
    if mode == "local":
        return Provider("local")
    if mode == "llm":
        return Provider(
            "llm",
            os.getenv("LLM_BASE_URL", ""),
            os.getenv("LLM_MODEL", ""),
            os.getenv("LLM_API_KEY", ""),
        )
    settings = dotenv_values(
        Path(__file__).resolve().parents[1] / ".env", interpolate=False
    )
    key = (os.getenv("OPENAI_API_KEY") or settings.get("OPENAI_API_KEY") or "").strip()
    if not key:
        return Provider("local")
    model = os.getenv("OPENAI_MODEL") or settings.get("OPENAI_MODEL") or "gpt-4.1-mini"
    return Provider("openai", "https://api.openai.com/v1", model, key)
