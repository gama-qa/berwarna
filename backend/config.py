"""Runtime configuration, loaded from environment variables or backend/.env."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Local Ollama server. Keep it bound to localhost; only this backend talks to it.
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen3-vl:2b"
    ollama_timeout_seconds: float = 120.0
    # How long Ollama keeps the model loaded in memory between requests.
    ollama_keep_alive: str = "15m"
    # Upper bound on generated tokens, to keep CPU inference short.
    ollama_max_tokens: int = 400

    # Upload limits.
    max_upload_mb: float = 10.0
    max_image_pixels: int = 40_000_000

    # Image size sent to the vision model (longest side, in pixels).
    ai_image_max_side: int = 512

    colors_file: Path = BACKEND_DIR / "colors.json"

    @property
    def max_upload_bytes(self) -> int:
        return int(self.max_upload_mb * 1024 * 1024)


@lru_cache
def get_settings() -> Settings:
    return Settings()
