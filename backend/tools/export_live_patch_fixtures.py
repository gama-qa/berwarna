"""Export 24x24 live-style RGB patches + the Python Color Engine's results for the Live Scan parity test.

mobile/tests/liveScan.test.ts feeds the same patches to the TypeScript engine and compares color id, HEX,
quality level, warning codes and delta E. Run from backend/:  .\\.venv\\Scripts\\python -m tools.export_live_patch_fixtures
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

from color_engine import ColorEngine
from config import get_settings
from schemas import RegionOfInterest

OUT = Path(__file__).resolve().parents[2] / "mobile" / "tests" / "fixtures" / "parity" / "live_patches.json"
SIZE = 24  # LIVE_PATCH in mobile/services/liveFrame.ts


def main() -> None:
    rng = np.random.default_rng(7)

    def solid(rgb: tuple[int, int, int]) -> np.ndarray:
        return np.tile(np.array(rgb, np.uint8), (SIZE, SIZE, 1))

    def noisy(rgb: tuple[int, int, int], sd: float) -> np.ndarray:
        return np.clip(solid(rgb).astype(float) + rng.normal(0, sd, (SIZE, SIZE, 3)), 0, 255).astype(np.uint8)

    def halves(a: tuple[int, int, int], b: tuple[int, int, int]) -> np.ndarray:
        patch = solid(a)
        patch[:, SIZE // 2 :] = b
        return patch

    gradient = np.zeros((SIZE, SIZE, 3), np.uint8)
    for x in range(SIZE):
        gradient[:, x] = (30 + x * 9, 120, 60)

    patches = {
        "solid_red": solid((200, 30, 40)),
        "solid_olive": solid((127, 128, 0)),
        "solid_navy": solid((20, 30, 90)),
        "solid_pink": solid((240, 160, 190)),
        "solid_teal": solid((20, 140, 130)),
        "solid_brown": solid((120, 74, 42)),
        "noisy_green": noisy((60, 150, 70), 6),
        "noisy_grey": noisy((128, 128, 128), 4),
        "mixed_red_blue": halves((220, 30, 30), (30, 30, 220)),
        "mixed_green_yellow": halves((40, 160, 60), (230, 210, 40)),
        "dark": solid((12, 14, 12)),
        "dim": noisy((60, 40, 30), 3),
        "glare": solid((255, 255, 250)),
        "gradient": gradient,
    }
    settings = get_settings()
    engine = ColorEngine.from_file(settings.colors_file, settings.max_image_pixels)
    roi = RegionOfInterest(x=0, y=0, width=1, height=1)
    out = {}
    for name, arr in patches.items():
        r = engine.analyze_image(Image.fromarray(arr, "RGB"), roi)
        out[name] = {
            "rgb": arr.reshape(-1).tolist(),
            "color_id": r.color_id,
            "hex": r.measured_hex,
            "level": str(getattr(r.quality.level, "value", r.quality.level)),
            "codes": sorted(w.code for w in r.quality.warnings),
            "delta_e": round(float(r.delta_e), 2),
        }
    OUT.write_text(json.dumps(out), encoding="utf-8")
    print(f"wrote {len(out)} patches to {OUT}")


if __name__ == "__main__":
    main()
