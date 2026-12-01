import io
import sys
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from color_engine import ColorEngine  # noqa: E402
from config import Settings  # noqa: E402


def image_bytes(image: Image.Image, fmt: str = "PNG", **save_kwargs: object) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt, **save_kwargs)
    return buffer.getvalue()


def solid(rgb: tuple[int, int, int], size: tuple[int, int] = (120, 120)) -> Image.Image:
    return Image.new("RGB", size, rgb)


@pytest.fixture(scope="session")
def settings() -> Settings:
    return Settings(_env_file=None)  # type: ignore[call-arg]


@pytest.fixture(scope="session")
def engine(settings: Settings) -> ColorEngine:
    return ColorEngine.from_file(settings.colors_file, settings.max_image_pixels)


OllamaHandler = Callable[[httpx.Request], httpx.Response]


def mock_ollama_client(handler: OllamaHandler) -> httpx.AsyncClient:
    """An httpx client whose requests never leave the process (test double for Ollama)."""
    return httpx.AsyncClient(base_url="http://ollama.test", transport=httpx.MockTransport(handler))
