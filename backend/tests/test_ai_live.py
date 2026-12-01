"""Real inference against the local Ollama model. Not mocked.

Run with:  python -m pytest -m live -s
Skipped automatically when Ollama or the configured model is unavailable.
"""

import asyncio
import json

import httpx
import pytest
from PIL import Image, ImageDraw

from ai_engine import AIEngine
from color_engine import ColorEngine
from config import Settings
from schemas import ProfileType, RegionOfInterest

pytestmark = pytest.mark.live


def _sample_image() -> Image.Image:
    """A plain olive-green rectangle (a 'box') centred on a light grey table-like background."""
    image = Image.new("RGB", (640, 480), (215, 215, 210))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((180, 110, 460, 370), radius=24, fill=(128, 128, 0), outline=(90, 90, 0), width=4)
    return image


def test_real_model_returns_valid_personalized_explanation() -> None:
    settings = Settings()
    try:
        tags = httpx.get(f"{settings.ollama_base_url}/api/tags", timeout=3).json()
    except httpx.HTTPError:
        pytest.skip("Ollama is not running")
    if not any(m.get("name") == settings.ollama_model for m in tags.get("models", [])):
        pytest.skip(f"{settings.ollama_model} is not installed")

    engine = ColorEngine.from_file(settings.colors_file, settings.max_image_pixels)
    image = _sample_image()
    color = engine.analyze_image(image, RegionOfInterest(x=0.4, y=0.4, width=0.2, height=0.2))
    assert color.color_id == "hijau_olive"

    async def run():
        ai = AIEngine(settings)
        try:
            return await ai.explain(image, color, ProfileType.deutan)
        finally:
            await ai.close()

    result = asyncio.run(run())
    print("\nLIVE MODEL RESULT:", json.dumps(result.model_dump(exclude={"color"}), ensure_ascii=False, indent=2))
    assert result.color.color_name == "Hijau olive"  # never overridden
    assert result.source == "ai", f"fell back: {result.fallback_reason}"
    assert result.model == settings.ollama_model
    assert "olive" in result.explanation.lower() or "hijau" in result.explanation.lower()
