"""Generate fixed sRGB stimuli, or run the existing Python engine and return its decoded pixels."""
import base64
import json
from pathlib import Path
import struct
import sys
import time

from PIL import Image, ImageCms, ImageDraw, PngImagePlugin, __version__ as pillow_version

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
FIXTURES = HERE / "fixtures"


def save(image, name, **kwargs):
    info = PngImagePlugin.PngInfo()
    info.add(b"sRGB", b"\x00")
    image.save(FIXTURES / f"{name}.png", pnginfo=info, **kwargs)


def generate():
    FIXTURES.mkdir(exist_ok=True)
    samples = json.loads((HERE / "expected-results.json").read_text())["samples"]
    chart = Image.new("RGB", (960, 11 * 78 + 32), "#EEEEEE")
    draw = ImageDraw.Draw(chart)
    draw.text((12, 10), "BERWARNA 3I.1 - sRGB diagnostic chart", fill="#171717")
    for i, sample in enumerate(samples):
        rgb = tuple(sample["rgb"])
        save(Image.new("RGB", (64, 64), rgb), sample["id"])
        x, y = (i % 8) * 120, (i // 8) * 78 + 32
        draw.rectangle((x + 4, y, x + 116, y + 45), fill=rgb)
        draw.text((x + 5, y + 47), sample["id"], fill="#171717")
        draw.text((x + 5, y + 61), sample["hex"], fill="#171717")
    save(chart, "diagnostic-chart")

    def scene(name, size, background, rectangles):
        image = Image.new("RGB", size, background)
        for left, top, right, bottom, color in rectangles:
            image.paste(color, (left, top, right, bottom))
        save(image, name)
        return image

    quad = scene("quadrants", (384, 256), "#B93630", [
        (192, 0, 384, 128, "#2D914D"), (0, 128, 192, 256, "#234FC5"),
        (192, 128, 384, 256, "#D8AF38"),
    ])
    save(quad.transpose(Image.Transpose.ROTATE_270), "quadrants-rotated")
    save(quad.resize((288, 192), Image.Resampling.NEAREST), "quadrants-resized")
    exif = Image.Exif()
    exif[274] = 6
    save(quad, "quadrants-exif6", exif=exif)
    alpha = Image.new("RGBA", (64, 64), (0xD0, 0x22, 0x33, 0))
    save(alpha, "transparent-rgb")
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    # Pin the ICC header creation date so the binary fixture reproduces across runs.
    profile = profile[:24] + struct.pack(">6H", 2026, 12, 3, 0, 0, 0) + profile[36:]
    save(alpha, "transparent-icc", icc_profile=profile)
    scene("split", (320, 320), "#B93630", [(160, 0, 320, 320, "#234FC5")])
    scene("three-regions", (384, 240), "#BA3A34", [
        (120, 0, 264, 240, "#338947"), (264, 0, 384, 240, "#2753BD"),
    ])
    scene("small-patch", (320, 320), "#2649B4", [(153, 153, 167, 167, "#C53937")])
    scene("foreground-background", (320, 320), "#998E86", [(100, 100, 220, 220, "#357E49")])
    scene("shadow-same-surface", (320, 320), "#C7C7C7", [(160, 0, 320, 320, "#353535")])
    scene("shadow-hard-color", (320, 320), "#B63C37", [(160, 0, 320, 320, "#52201D")])
    scene("black-background", (320, 320), "#070707", [(144, 144, 176, 176, "#D54545")])
    scene("glare", (320, 320), "#3E6A8F", [(140, 0, 320, 320, "#FFFFFF")])
    scene("clipped-red-minority", (320, 320), "#FF0000", [(216, 0, 320, 320, "#777777")])
    scene("duplicate-regions", (320, 320), "#B93630", [(100, 0, 220, 320, "#234FC5")])
    scene("grid-boundary-1px", (320, 320), "#B93630", [(159, 0, 320, 320, "#234FC5")])
    gradient = Image.new("RGB", (320, 320))
    gradient.putdata([(v, v, v) for _ in range(320) for v in (round(36 + 180 * x / 319) for x in range(320))])
    save(gradient, "brightness-ramp")
    stripes = Image.new("RGB", (409, 257))
    stripes.putdata([((x * 73 + y * 3) % 256, (x * 29 + y * 17) % 256, (y * 43 + x * 7) % 256)
                     for y in range(257) for x in range(409)])
    save(stripes, "resampling-stress")


def analyze():
    sys.path.insert(0, str(ROOT / "backend"))
    import cv2
    import numpy as np
    import skimage
    from skimage.color import deltaE_ciede2000
    from color_engine import ColorEngine, ROI_ANALYSIS_MAX_SIDE, _downsample_to_float, decode_image
    from schemas import RegionOfInterest

    engine = ColorEngine.from_file(ROOT / "backend/colors.json", 4_000_000)
    rows = []
    images = {}
    for item in json.load(sys.stdin):
        source = item["source"]
        first = source not in images
        if first:
            image = decode_image((FIXTURES / f"{source}.png").read_bytes(), 4_000_000)
            images[source] = image
        image = images[source]
        roi = RegionOfInterest(**item["roi"])
        begin = time.perf_counter()
        result = engine.analyze_image(image, roi)
        ms = (time.perf_counter() - begin) * 1000
        rows.append({
            "id": item["id"], "result": result.model_dump(), "elapsedMs": ms,
            **({"width": image.width, "height": image.height, "data": base64.b64encode(image.tobytes()).decode()} if first else {}),
        })
    sharma = np.loadtxt(HERE / "sharma.txt")
    ramp = images.get("brightness-ramp")
    ramp_downsample = None
    if ramp:
        output = np.round(_downsample_to_float(ramp, ROI_ANALYSIS_MAX_SIDE) * 255).astype(np.uint8)
        height, width = output.shape[:2]
        ramp_downsample = {"width": width, "height": height, "data": base64.b64encode(output.tobytes()).decode()}
    print(json.dumps({
        "versions": {"python": sys.version.split()[0], "pillow": pillow_version,
                     "numpy": np.__version__, "scikitImage": skimage.__version__, "opencv": cv2.__version__},
        "engine": rows,
        "rampDownsample": ramp_downsample,
        "sharma": deltaE_ciede2000(sharma[:, :3], sharma[:, 3:6]).tolist(),
    }))


if sys.argv[1:] == ["--generate"]:
    generate()
else:
    analyze()
