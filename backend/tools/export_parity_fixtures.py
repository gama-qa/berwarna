"""Export image fixtures + expected Color Engine results for the mobile (TypeScript) parity test.

The Python Color Engine is the reference implementation. This script renders deterministic test
images as lossless PNG, runs `ColorEngine.analyze_bytes` on them and writes a manifest with the
expected results. `mobile/tests/colorEngine.test.ts` decodes the same PNG files and checks that
the on-device TypeScript engine produces the same color, quality level and warnings.

Run from backend/:  .\\.venv\\Scripts\\python -m tools.export_parity_fixtures
"""

from __future__ import annotations

import io
import json
from pathlib import Path

import numpy as np
from PIL import Image

from color_engine import ColorEngine
from config import get_settings
from schemas import RegionOfInterest

OUT_DIR = Path(__file__).resolve().parents[2] / "mobile" / "tests" / "fixtures" / "parity"


def solid(width: int, height: int, rgb: tuple[int, int, int]) -> np.ndarray:
    return np.tile(np.array(rgb, dtype=np.uint8), (height, width, 1))


def build_fixtures() -> list[tuple[str, np.ndarray, dict | None]]:
    rng = np.random.default_rng(20261201)
    fixtures: list[tuple[str, np.ndarray, dict | None]] = []

    # Plain colors, on and off the reference palette.
    for name, rgb in {
        "solid_red": (200, 30, 40),
        "solid_olive": (127, 128, 0),
        "solid_navy": (20, 30, 90),
        "solid_pink": (240, 160, 190),
        "solid_beige": (225, 210, 180),
        "solid_grey": (128, 128, 128),
        "solid_teal": (0, 128, 128),
        "solid_brown": (120, 70, 30),
    }.items():
        fixtures.append((name, solid(64, 48, rgb), None))

    # Left/right ROI on a split image.
    split = solid(200, 100, (220, 20, 30))
    split[:, 100:] = (20, 40, 200)
    fixtures.append(("split_left", split, {"x": 0.05, "y": 0.2, "width": 0.4, "height": 0.6}))
    fixtures.append(("split_right", split, {"x": 0.55, "y": 0.2, "width": 0.4, "height": 0.6}))

    # Olive with 8% white specks (robust statistics).
    specks = solid(300, 300, (110, 120, 40))
    mask = rng.random((300, 300)) < 0.08
    specks[mask] = (255, 255, 255)
    fixtures.append(("olive_specks", specks, None))

    # Noisy large image: non-integer area downsampling for both ROI and scene.
    noisy = np.clip(rng.normal((60, 110, 170), 12, (360, 480, 3)), 0, 255).astype(np.uint8)
    fixtures.append(("noisy_blue_large", noisy, {"x": 0.25, "y": 0.2, "width": 0.4, "height": 0.45}))

    # 1280x960 gradient: integer (5x) scene downsampling, fractional ROI downsampling.
    yy, xx = np.mgrid[0:960, 0:1280]
    gradient = np.stack(
        [(xx / 1279 * 200 + 30), (yy / 959 * 120 + 60), np.full_like(xx, 90, dtype=np.float64)], axis=-1
    ).astype(np.uint8)
    fixtures.append(("gradient_1280", gradient, None))

    # Quality cases.
    fixtures.append(("dark_scene", solid(160, 120, (18, 18, 24)), None))
    over = solid(160, 120, (200, 200, 200))
    over[30:90, 40:120] = (254, 254, 254)
    fixtures.append(("overexposed", over, None))
    stripes = solid(200, 200, (230, 30, 30))
    for x in range(0, 200, 10):
        stripes[:, x : x + 5] = (30, 200, 60) if (x // 10) % 2 else (30, 60, 220)
    fixtures.append(("mixed_stripes", stripes, None))
    fixtures.append(("tiny_roi", solid(400, 300, (250, 200, 20)), {"x": 0.5, "y": 0.5, "width": 0.02, "height": 0.02}))
    black_obj = solid(300, 300, (235, 235, 230))
    black_obj[90:210, 90:210] = (15, 15, 15)
    fixtures.append(("black_object_bright_scene", black_obj, None))
    return fixtures


def main() -> None:
    settings = get_settings()
    engine = ColorEngine.from_file(settings.colors_file, settings.max_image_pixels)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest = []
    for name, pixels, roi in build_fixtures():
        buffer = io.BytesIO()
        Image.fromarray(pixels, "RGB").save(buffer, format="PNG", optimize=True)
        data = buffer.getvalue()
        (OUT_DIR / f"{name}.png").write_bytes(data)
        result = engine.analyze_bytes(data, RegionOfInterest(**roi) if roi else None)
        manifest.append({"name": name, "file": f"{name}.png", "roi": roi, "expected": result.model_dump(mode="json")})
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
    total = sum(p.stat().st_size for p in OUT_DIR.glob("*.png"))
    print(f"wrote {len(manifest)} fixtures to {OUT_DIR} ({total / 1024:.0f} KiB of PNG)")


if __name__ == "__main__":
    main()
