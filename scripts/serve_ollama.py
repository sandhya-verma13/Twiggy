"""Run the project-local Windows Ollama installation on loopback."""

import os
import subprocess
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1] / ".local"
    binary = root / "ollama" / "ollama.exe"
    if not binary.is_file():
        raise SystemExit("Extract the Windows AMD64 Ollama ZIP to .local/ollama first.")
    models = root / "models"
    models.mkdir(exist_ok=True)
    env = {
        k: v
        for k, v in os.environ.items()
        if k.upper() not in {"OPENAI_API_KEY", "LLM_API_KEY", "JWT_SECRET", "MONGO_URI"}
    }
    env.update(
        OLLAMA_HOST="127.0.0.1:11434",
        OLLAMA_MODELS=str(models),
        OLLAMA_NO_CLOUD="1",
        OLLAMA_NUM_PARALLEL="1",
        OLLAMA_MAX_LOADED_MODELS="1",
        OLLAMA_CONTEXT_LENGTH="2048",
        OLLAMA_KEEP_ALIVE="5m",
    )
    raise SystemExit(
        subprocess.call([str(binary), "serve"], env=env, cwd=binary.parent)
    )


if __name__ == "__main__":
    main()
