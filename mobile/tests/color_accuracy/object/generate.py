"""Phase 3I.4 object-scene set `4-v1`: SYNTHETIC illustrations of everyday objects (not photographs), hand-labelled before any run.

Reproduces the owner's reported case (red toy car with black windows and white decals on a brown desk) with a comparable drawing.
`dev` scenes may guide prompt wording; `held-out` scenes are evaluated once. Diagnostic only: drawings are far easier and far less
varied than camera photos, so no number from this set is a claim about real-world accuracy.
Run: backend/.venv/Scripts/python mobile/tests/color_accuracy/object/generate.py
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
OUT = HERE / "scenes"
S = 384
rng = np.random.default_rng(4_4)


def canvas(bg, grain=6, wood=False):
    img = np.zeros((S, S, 3), dtype=np.float64) + np.array(bg, dtype=np.float64)
    if wood:
        y = np.arange(S)[:, None]
        img *= (1 + 0.07 * np.sin(y / 6.0 + rng.random()) + 0.04 * np.sin(y / 2.3))[:, :, None]
    img += rng.normal(0, grain, (S, S, 1)) + rng.normal(0, grain / 2, (S, S, 3))
    return Image.fromarray(np.clip(img, 0, 255).astype(np.uint8))


def shadow(im, box, blur=10, alpha=90):
    layer = Image.new("L", im.size, 0)
    ImageDraw.Draw(layer).ellipse(box, fill=alpha)
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    im.paste(Image.new("RGB", im.size, (20, 15, 10)), mask=layer)


def shade(im, mask_box_fn, base, light=1.0, vertical=0.0):
    pass


def car(bg, body, glass=(20, 20, 24), decal=(245, 245, 245), wood=False, accent=True):
    im = canvas(bg, wood=wood)
    d = ImageDraw.Draw(im)
    shadow(im, (90, 250, 300, 285))
    d.rounded_rectangle((85, 170, 300, 245), 22, fill=body)           # lower body
    d.rounded_rectangle((135, 120, 262, 185), 26, fill=body)          # cabin
    d.polygon([(148, 130), (195, 130), (195, 175), (140, 175)], fill=glass)
    d.polygon([(203, 130), (250, 135), (258, 175), (203, 175)], fill=glass)
    if accent:
        d.rectangle((100, 205, 285, 218), fill=decal)                 # white stripe decal
        d.ellipse((150, 190, 170, 210), fill=decal)
    for cx in (130, 255):
        d.ellipse((cx - 28, 220, cx + 28, 276), fill=(18, 18, 18))
        d.ellipse((cx - 12, 236, cx + 12, 260), fill=(150, 150, 155))
    return im


def garment(bg, color, folds=True, stripes=None):
    im = canvas(bg, grain=4)
    arr = np.asarray(im).astype(np.float64)
    yy, xx = np.mgrid[0:S, 0:S] / S
    mask = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(mask)
    d.polygon([(110, 70), (160, 55), (224, 55), (274, 70), (330, 135), (292, 165), (262, 140), (262, 330), (122, 330), (122, 140), (92, 165), (54, 135)], fill=255)
    m = np.asarray(mask)[:, :, None] / 255.0
    shade_f = 1.0
    if folds:
        shade_f = np.clip(0.8 + 0.17 * np.sin(2 * np.pi * (xx * 2.2 + yy * 0.6)) + 0.1 * np.sin(2 * np.pi * (xx * 5 - yy * 1.5) + 1), 0.45, 1.05)[:, :, None]
    cloth = np.zeros((S, S, 3)) + np.array(color, dtype=np.float64)
    if stripes:
        stripe = ((np.arange(S) // 28) % 2 == 1)[None, :, None]
        cloth = np.where(stripe, np.array(stripes, dtype=np.float64), cloth)
    cloth = cloth * shade_f + rng.normal(0, 3, (S, S, 3))
    arr = arr * (1 - m) + cloth * m
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))


def ball(bg, color, r=20):
    im = canvas(bg, grain=3)
    shadow(im, (170, 218, 215, 232), blur=5, alpha=80)
    d = ImageDraw.Draw(im)
    d.ellipse((192 - r, 192 - r, 192 + r, 192 + r), fill=color)
    d.ellipse((184 - r // 3, 182 - r // 3, 184, 182), fill=tuple(min(255, c + 70) for c in color))
    return im


def cylinder(bg, color, hi=(255, 255, 255), metallic=False, lid=None, label=None, w=96, h=170):
    im = canvas(bg, grain=4)
    x0 = 192 - w // 2
    y0 = 120
    arr = np.asarray(im).astype(np.float64)
    xs = (np.arange(S) - x0) / w
    for x in range(x0, x0 + w):
        t = (x - x0) / w
        f = 0.55 + 0.6 * np.exp(-((t - 0.3) ** 2) / 0.02) if metallic else 0.7 + 0.45 * np.sin(np.pi * t)
        col = np.array(color, dtype=np.float64) * f
        if metallic:
            col = col + 60 * np.exp(-((t - 0.3) ** 2) / 0.005)
        arr[y0:y0 + h, x] = np.clip(col, 0, 255)
    im = Image.fromarray(arr.astype(np.uint8))
    shadow(im, (x0 - 10, y0 + h - 10, x0 + w + 40, y0 + h + 16))
    d = ImageDraw.Draw(im)
    d.ellipse((x0, y0 - 10, x0 + w, y0 + 12), fill=tuple(int(c * 0.85) for c in (lid or color)))
    if label:
        d.rectangle((x0, y0 + 60, x0 + w, y0 + 110), fill=label)
    return im


def book(bg, color, wood=True):
    im = canvas(bg, wood=wood)
    shadow(im, (80, 290, 320, 320))
    d = ImageDraw.Draw(im)
    d.polygon([(95, 110), (290, 100), (305, 290), (110, 300)], fill=color)
    for i in range(4):
        d.rectangle((140, 150 + i * 22, 250 - i * 15, 160 + i * 22), fill=(240, 240, 240))
    return im


def banana(bg):
    im = canvas(bg, grain=3)
    d = ImageDraw.Draw(im)
    d.arc((90, 70, 330, 330), 20, 150, fill=(235, 200, 40), width=58)
    d.ellipse((100, 235, 124, 262), fill=(90, 60, 25))
    d.ellipse((290, 232, 314, 258), fill=(90, 60, 25))
    return im


def mug(bg, color):
    im = cylinder(bg, color, w=110, h=120)
    d = ImageDraw.Draw(im)
    d.arc((255, 160, 315, 235), 270, 90, fill=color, width=14)
    return im


def two(bg, c1, c2):
    a = cylinder(bg, c1, w=80, h=120)
    b = cylinder(bg, c2, w=60, h=190)
    arr = np.asarray(a).copy()
    arr[:, 200:] = np.asarray(b)[:, 200:]
    arr[:, 90:130] = np.asarray(a)[:, 90:130]
    out = Image.fromarray(arr)
    return out


def dark_noisy(im):
    arr = np.asarray(im).astype(np.float64) * 0.28 + rng.normal(0, 9, (S, S, 3))
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.6))


# id, split, factory, truth
SCENES = [
    ("red-car-brown-desk", "dev", lambda: car((128, 84, 54), (205, 28, 36), wood=True), {"object": "mobil mainan", "primary": ["merah"], "secondary": ["hitam", "putih"], "background": "cokelat", "note": "owner's reported case"}),
    ("dark-car-light-floor", "dev", lambda: car((226, 216, 196), (28, 30, 42), glass=(120, 130, 140), accent=False), {"object": "mobil mainan", "primary": ["hitam", "biru"], "secondary": [], "background": "krem"}),
    ("khaki-garment-folds", "dev", lambda: garment((236, 236, 236), (190, 172, 128)), {"object": "baju", "primary": ["krem", "cokelat"], "secondary": [], "background": "putih", "note": "khaki, accept krem/cokelat family words"}),
    ("striped-shirt", "dev", lambda: garment((150, 150, 150), (40, 80, 170), folds=False, stripes=(240, 240, 240)), {"object": "baju", "primary": ["biru", "putih"], "secondary": ["putih", "biru"], "background": "abu-abu", "multicolor": True}),
    ("small-ball-on-table", "dev", lambda: ball((236, 236, 232), (30, 80, 200)), {"object": "bola", "primary": ["biru"], "secondary": [], "background": "putih"}),
    ("silver-can-dark", "dev", lambda: cylinder((30, 30, 34), (170, 172, 176), metallic=True, lid=(200, 200, 204)), {"object": "kaleng", "primary": ["abu-abu"], "secondary": [], "background": "hitam"}),
    ("green-bottle-blue-cloth", "held-out", lambda: cylinder((40, 90, 190), (35, 140, 70), lid=(30, 100, 50), w=70, h=190), {"object": "botol", "primary": ["hijau"], "secondary": [], "background": "biru"}),
    ("gray-mug-beige", "held-out", lambda: mug((214, 196, 166), (128, 130, 134)), {"object": "cangkir", "primary": ["abu-abu"], "secondary": [], "background": "krem"}),
    ("yellow-banana-white", "held-out", lambda: banana((240, 240, 238)), {"object": "pisang", "primary": ["kuning"], "secondary": ["cokelat"], "background": "putih"}),
    ("purple-book-wood", "held-out", lambda: book((120, 80, 52), (110, 50, 150)), {"object": "buku", "primary": ["ungu"], "secondary": ["putih"], "background": "cokelat"}),
    ("white-mug-black", "held-out", lambda: mug((18, 18, 20), (240, 240, 236)), {"object": "cangkir", "primary": ["putih"], "secondary": [], "background": "hitam"}),
    ("red-bottle-green-grass", "held-out", lambda: cylinder((60, 130, 60), (200, 35, 40), lid=(240, 240, 240), label=(240, 240, 240), w=70, h=190), {"object": "botol", "primary": ["merah"], "secondary": ["putih"], "background": "hijau"}),
    ("two-objects", "held-out", lambda: two((226, 220, 205), (200, 40, 48), (40, 130, 70)), {"object": None, "primary": [], "secondary": [], "background": "krem", "ambiguous": True}),
    ("dark-noisy-red-car", "held-out", lambda: dark_noisy(car((128, 84, 54), (205, 28, 36), wood=True)), {"object": "mobil mainan", "primary": ["merah", "cokelat", "hitam"], "secondary": [], "background": "cokelat", "lowQuality": True}),
]

# colors that are really visible in a drawing besides primary/secondary/background (e.g. gray wheel hubs): not counted as invented
EXTRA = {'red-car-brown-desk': ['abu-abu'], 'dark-car-light-floor': ['abu-abu'], 'silver-can-dark': ['putih'], 'yellow-banana-white': ['cokelat'], 'purple-book-wood': ['putih'], 'red-bottle-green-grass': ['putih']}
OUT.mkdir(exist_ok=True)
manifest = {"version": "4-v1", "note": "Synthetic drawings, hand-labelled before any run; diagnostic only.", "scenes": []}
for sid, split, make, truth in SCENES:
    make().save(OUT / f"{sid}.png")
    manifest["scenes"].append({"id": sid, "split": split, "truth": {**truth, "extra": EXTRA.get(sid, [])}})
(HERE / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"{len(SCENES)} scenes -> {OUT}")
