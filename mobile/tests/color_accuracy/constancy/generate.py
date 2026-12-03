"""Phase 3I.3 constancy dataset `3i3-v1`: synthetic surfaces under exposure / fold / shadow / cast variation.

Diagnostic only (NOT physical-camera validation). Surface colors and acceptable labels were written by hand BEFORE any
engine was run on them; the split is fixed here and never revisited:
  dev       -> may be used to choose thresholds
  held-out  -> evaluated once, never tuned on
Run:  backend/.venv/Scripts/python mobile/tests/color_accuracy/constancy/generate.py   (deterministic; rewrites PNGs + manifest)
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
OUT = HERE / "scenes"
SIZE = 192

# id: (rgb of the surface in good light, family, acceptable Indonesian names, split)
SURFACES = {
    "khaki-cloth": ((190, 172, 128), "krem", ["Khaki", "Beige"], "dev"),
    "beige-sofa": ((214, 196, 166), "krem", ["Beige", "Krem"], "dev"),
    "cream-wall": ((238, 226, 196), "krem", ["Krem", "Putih tulang"], "dev"),
    "olive-jacket": ((112, 112, 52), "hijau", ["Hijau olive", "Hijau army"], "dev"),
    "navy-shirt": ((32, 42, 84), "biru", ["Biru navy", "Biru tua"], "dev"),
    "brown-leather": ((124, 78, 48), "cokelat", ["Cokelat", "Cokelat karamel"], "dev"),
    "gray-shirt": ((138, 138, 140), "abu-abu", ["Abu-abu"], "dev"),
    "purple-bag": ((126, 70, 160), "ungu", ["Ungu"], "dev"),
    "sage-towel": ((156, 172, 138), "hijau", ["Hijau sage"], "dev"),
    "black-pants": ((22, 22, 24), "hitam", ["Hitam", "Abu-abu arang"], "dev"),
    "white-paper": ((240, 240, 236), "putih", ["Putih", "Putih tulang"], "dev"),
    "red-cup": ((200, 40, 48), "merah", ["Merah", "Merah crimson"], "dev"),
    "khaki-trousers": ((178, 160, 116), "krem", ["Khaki", "Beige"], "held-out"),
    "tan-bag": ((196, 160, 110), "cokelat", ["Cokelat camel", "Cokelat muda"], "held-out"),
    "olive-drab": ((96, 102, 54), "hijau", ["Hijau army", "Hijau olive"], "held-out"),
    "denim": ((62, 92, 138), "biru", ["Biru denim", "Biru"], "held-out"),
    "dark-brown": ((72, 46, 32), "cokelat", ["Cokelat tua", "Cokelat"], "held-out"),
    "light-brown": ((176, 128, 92), "cokelat", ["Cokelat muda", "Cokelat karamel"], "held-out"),
    "royal-blue": ((36, 88, 200), "biru", ["Biru", "Biru elektrik"], "held-out"),
    "maroon": ((112, 28, 44), "merah", ["Merah marun", "Merah burgundi", "Merah tua"], "held-out"),
    "mint": ((150, 220, 190), "hijau", ["Hijau mint"], "held-out"),
    "lilac": ((196, 160, 200), "ungu", ["Ungu lilac", "Ungu lavender"], "held-out"),
    "charcoal": ((52, 54, 58), "abu-abu", ["Abu-abu tua", "Abu-abu arang"], "held-out"),
    "cream-shirt": ((234, 222, 190), "krem", ["Krem", "Putih tulang"], "held-out"),
    "white-shirt": ((248, 248, 246), "putih", ["Putih", "Putih tulang"], "held-out"),
}
# genuinely different pairs that must NOT be merged (within one split)
PAIRS = {
    "dev": [("olive-jacket", "brown-leather"), ("navy-shirt", "black-pants"), ("cream-wall", "white-paper"),
            ("khaki-cloth", "brown-leather"), ("gray-shirt", "sage-towel"), ("navy-shirt", "purple-bag")],
    "held-out": [("olive-drab", "dark-brown"), ("denim", "charcoal"), ("cream-shirt", "white-shirt"),
                 ("dark-brown", "light-brown"), ("royal-blue", "lilac"), ("khaki-trousers", "tan-bag")],
}

rng = np.random.default_rng(3_1_3)
yy, xx = np.mgrid[0:SIZE, 0:SIZE] / SIZE


def to_linear(c):
    c = np.asarray(c, dtype=np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.clip(np.round(np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055) * 255), 0, 255).astype(np.uint8)


def render(rgb, shade, cast=(1.0, 1.0, 1.0), sigma=2.0):
    """Multiplicative shading in linear light (what folds and shadows do), then sensor-like noise."""
    lin = to_linear(rgb)[None, None, :] * np.asarray(cast)[None, None, :] * shade[:, :, None]
    lin = lin * (1 + rng.normal(0, 0.015, (SIZE, SIZE, 1)))
    img = to_srgb(lin).astype(np.float64) + rng.normal(0, sigma, (SIZE, SIZE, 3))
    return np.clip(np.round(img), 0, 255).astype(np.uint8)


def save(name, arr):
    OUT.mkdir(exist_ok=True)
    Image.fromarray(arr).save(OUT / f"{name}.png")


flat = np.ones((SIZE, SIZE))
fold = np.clip(0.74 + 0.20 * np.sin(2 * np.pi * (xx * 1.3 + yy * 0.45)) + 0.11 * np.sin(2 * np.pi * (xx * 3.1 - yy * 1.2) + 1.0), 0.42, 1.05)
shadow = np.where(xx + 0.25 * yy > 0.62, 0.5, 1.0)
shadow = np.minimum(shadow, 1.0)
CENTER = {"x": 0.35, "y": 0.35, "width": 0.3, "height": 0.3}
WIDE = {"x": 0.2, "y": 0.2, "width": 0.6, "height": 0.6}
FULL = {"x": 0, "y": 0, "width": 1, "height": 1}

scenes = []
for sid, (rgb, family, names, split) in SURFACES.items():
    variants = [
        ("exposure_055", dict(shade=flat * 0.55), CENTER), ("exposure_075", dict(shade=flat * 0.75), CENTER),
        ("exposure_100", dict(shade=flat), CENTER), ("exposure_115", dict(shade=flat * 1.15), CENTER),
        ("fold", dict(shade=fold), WIDE), ("shadow_edge", dict(shade=shadow), FULL),
        ("cast_warm", dict(shade=flat, cast=(1.08, 1.0, 0.92)), CENTER), ("cast_cool", dict(shade=flat, cast=(0.93, 1.0, 1.07)), CENTER),
    ]
    for variant, kw, roi in variants:
        name = f"{sid}__{variant}"
        save(name, render(rgb, **kw))
        scenes.append({"id": name, "surface": sid, "variant": variant, "kind": "surface", "roi": roi, "split": split})
for split, pairs in PAIRS.items():
    for a, b in pairs:
        arr = render(SURFACES[a][0], flat)
        stripe = (np.arange(SIZE)[None, :] // 24) % 2 == 1
        arr = np.where(stripe[:, :, None], render(SURFACES[b][0], flat), arr)
        name = f"pattern__{a}__{b}"
        save(name, arr)
        scenes.append({"id": name, "surface": None, "variant": "pattern", "kind": "pattern", "pair": [a, b], "roi": FULL, "split": split})

manifest = {
    "version": "3i3-v1",
    "note": "Synthetic, diagnostic only. Labels hand-written before any engine run. Split fixed; held-out never tuned on.",
    "surfaces": {k: {"rgb": list(v[0]), "family": v[1], "acceptableNames": v[2], "split": v[3]} for k, v in SURFACES.items()},
    "pairs": {k: [list(p) for p in v] for k, v in PAIRS.items()},
    "scenes": scenes,
}
(HERE / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
print(f"{len(scenes)} scenes -> {OUT}")
