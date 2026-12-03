import io

import numpy as np
import pytest
from PIL import Image

from color_engine import ColorEngine, ImageDecodeError, decode_image, rgb_to_hex
from schemas import QualityLevel, RegionOfInterest
from tests.conftest import image_bytes, solid

FULL = RegionOfInterest(x=0, y=0, width=1, height=1)
LEFT = RegionOfInterest(x=0.05, y=0.25, width=0.4, height=0.5)
RIGHT = RegionOfInterest(x=0.55, y=0.25, width=0.4, height=0.5)
TOP = RegionOfInterest(x=0.25, y=0.05, width=0.5, height=0.4)
BOTTOM = RegionOfInterest(x=0.25, y=0.55, width=0.5, height=0.4)


def test_hex_conversion() -> None:
    assert rgb_to_hex((128, 128, 0)) == "#808000"
    assert rgb_to_hex((0, 0, 0)) == "#000000"
    assert rgb_to_hex((255, 255, 255)) == "#FFFFFF"


def test_palette_has_at_least_50_unique_colors(engine: ColorEngine) -> None:
    ids = [c.id for c in engine.palette.colors]
    assert len(ids) >= 50
    assert len(ids) == len(set(ids))
    for color in engine.palette.colors:
        assert rgb_to_hex(color.rgb) == color.hex


def test_every_reference_color_matches_itself(engine: ColorEngine) -> None:
    for ref in engine.palette.colors:
        result = engine.analyze_image(solid(ref.rgb), FULL)
        assert result.measured_rgb == ref.rgb, ref.id
        assert result.measured_hex == ref.hex, ref.id
        assert result.color_id == ref.id, ref.id
        assert result.family == ref.family, ref.id
        assert result.delta_e == pytest.approx(0, abs=0.01)


@pytest.mark.parametrize(
    ("rgb", "family"),
    [
        ((200, 30, 30), "merah"),
        ((30, 160, 60), "hijau"),
        ((20, 40, 160), "biru"),
        ((250, 220, 20), "kuning"),
        ((240, 130, 20), "oranye"),
        ((120, 60, 160), "ungu"),
        ((245, 245, 245), "putih"),
        ((15, 15, 15), "hitam"),
        ((128, 128, 128), "abu-abu"),
        ((110, 70, 40), "cokelat"),
    ],
)
def test_family_matching_for_off_palette_colors(engine: ColorEngine, rgb: tuple[int, int, int], family: str) -> None:
    result = engine.analyze_image(solid(rgb), FULL)
    assert result.family == family


def test_olive_and_navy_variations(engine: ColorEngine) -> None:
    assert engine.analyze_image(solid((125, 125, 5)), FULL).color_id == "hijau_olive"
    assert engine.analyze_image(solid((30, 42, 78)), FULL).color_id == "biru_navy"


def _split_lr(left: tuple[int, int, int], right: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGB", (200, 100), left)
    image.paste(Image.new("RGB", (100, 100), right), (100, 0))
    return image


def test_roi_selects_correct_half(engine: ColorEngine) -> None:
    image = _split_lr((211, 47, 47), (30, 99, 208))
    assert engine.analyze_image(image, LEFT).color_id == "merah"
    assert engine.analyze_image(image, RIGHT).color_id == "biru"


def test_default_roi_is_image_center(engine: ColorEngine) -> None:
    image = Image.new("RGB", (300, 300), (250, 250, 250))
    image.paste(Image.new("RGB", (100, 100), (46, 158, 68)), (100, 100))
    assert engine.analyze_image(image).color_id == "hijau"


def test_exif_orientation_is_normalized(engine: ColorEngine) -> None:
    # Stored 200x100: left red, right blue. EXIF 6 = display rotated 90 deg clockwise,
    # so after normalisation the image is 100x200 with red on top.
    stored = _split_lr((211, 47, 47), (30, 99, 208))
    exif = Image.Exif()
    exif[0x0112] = 6
    data = image_bytes(stored, "JPEG", exif=exif.tobytes(), quality=95)
    decoded = decode_image(data, 40_000_000)
    assert decoded.size == (100, 200)
    assert engine.analyze_image(decoded, TOP).family == "merah"
    assert engine.analyze_image(decoded, BOTTOM).family == "biru"


def test_robust_statistics_ignore_small_specks(engine: ColorEngine) -> None:
    rng = np.random.default_rng(0)
    pixels = np.full((100, 100, 3), (128, 128, 0), dtype=np.uint8)
    noise_mask = rng.random((100, 100)) < 0.08
    pixels[noise_mask] = (250, 250, 250)
    result = engine.analyze_image(Image.fromarray(pixels), FULL)
    assert result.color_id == "hijau_olive"


def test_dark_scene_is_uncertain_not_poor(engine: ColorEngine) -> None:
    # Phase 3I.2: dark pixels cannot prove bad light (a black object is valid), so the color is named but uncertain.
    result = engine.analyze_image(solid((6, 6, 6)), FULL)
    assert result.quality.level == QualityLevel.uncertain
    assert result.family == "hitam"
    assert "too_dark" in {w.code for w in result.quality.warnings}


def test_black_object_in_bright_scene_is_not_flagged_dark(engine: ColorEngine) -> None:
    image = Image.new("RGB", (300, 300), (190, 190, 190))
    image.paste(Image.new("RGB", (100, 100), (20, 20, 20)), (100, 100))
    result = engine.analyze_image(image, RegionOfInterest(x=0.4, y=0.4, width=0.2, height=0.2))
    assert result.family == "hitam"
    assert "too_dark" not in {w.code for w in result.quality.warnings}


def test_overexposed_region_is_uncertain_not_poor(engine: ColorEngine) -> None:
    # White object and glare look identical when every channel is clipped, so this is uncertain, not unusable.
    result = engine.analyze_image(solid((255, 255, 255)), FULL)
    assert result.quality.level == QualityLevel.uncertain
    assert "overexposed_heavy" in {w.code for w in result.quality.warnings}


def test_saturated_primary_is_not_overexposed(engine: ColorEngine) -> None:
    # One clipped channel is a valid saturated color (Phase 3I.2, CA-01), not glare.
    result = engine.analyze_image(solid((255, 0, 0)), FULL)
    assert result.quality.level == QualityLevel.good
    assert result.measured_rgb == (255, 0, 0)


def test_two_colors_never_average_into_an_absent_color(engine: ColorEngine) -> None:
    # 62.5% red / 37.5% blue: the baseline returned an absent purple with 'good' (CA-02).
    image = Image.new("RGB", (160, 160), (185, 54, 48))
    image.paste(Image.new("RGB", (160, 60), (35, 79, 197)), (0, 50))
    result = engine.analyze_image(image, FULL)
    assert result.measured_rgb == (185, 54, 48)
    assert result.quality.level == QualityLevel.uncertain
    assert "mixed_colors" in {w.code for w in result.quality.warnings}


def test_mixed_colors_are_flagged(engine: ColorEngine) -> None:
    rng = np.random.default_rng(1)
    palette = np.array([(211, 47, 47), (30, 99, 208), (255, 214, 0), (46, 158, 68)], dtype=np.uint8)
    pixels = palette[rng.integers(0, 4, size=(120, 120))]
    result = engine.analyze_image(Image.fromarray(pixels), FULL)
    assert result.quality.level in (QualityLevel.uncertain, QualityLevel.poor)
    assert {w.code for w in result.quality.warnings} & {"mixed_colors", "mixed_colors_heavy"}


def test_good_quality_for_clean_mid_tone(engine: ColorEngine) -> None:
    result = engine.analyze_image(solid((46, 158, 68)), FULL)
    assert result.quality.level == QualityLevel.good
    assert result.quality.warnings == []


def test_small_region_warning(engine: ColorEngine) -> None:
    result = engine.analyze_image(solid((46, 158, 68), (40, 40)), RegionOfInterest(x=0.4, y=0.4, width=0.2, height=0.2))
    assert "small_region" in {w.code for w in result.quality.warnings}


def test_invalid_bytes_rejected() -> None:
    with pytest.raises(ImageDecodeError) as exc:
        decode_image(b"not an image at all", 40_000_000)
    assert exc.value.code == "invalid_image"


def test_empty_bytes_rejected() -> None:
    with pytest.raises(ImageDecodeError) as exc:
        decode_image(b"", 40_000_000)
    assert exc.value.code == "empty_image"


def test_unsupported_format_rejected() -> None:
    data = image_bytes(solid((10, 10, 10)), "GIF")
    with pytest.raises(ImageDecodeError) as exc:
        decode_image(data, 40_000_000)
    assert exc.value.code == "unsupported_format"


def test_too_many_pixels_rejected() -> None:
    data = image_bytes(solid((10, 10, 10), (100, 100)))
    with pytest.raises(ImageDecodeError) as exc:
        decode_image(data, 5_000)
    assert exc.value.code == "image_too_large"


def test_truncated_jpeg_rejected() -> None:
    data = image_bytes(solid((200, 30, 30)), "JPEG")
    with pytest.raises(ImageDecodeError):
        decode_image(data[: len(data) // 3], 40_000_000)


def test_png_with_transparency_is_composited(engine: ColorEngine) -> None:
    rgba = Image.new("RGBA", (100, 100), (30, 99, 208, 255))
    data = image_bytes(rgba, "PNG")
    decoded = decode_image(data, 40_000_000)
    assert decoded.mode == "RGB"
    assert engine.analyze_image(decoded, FULL).color_id == "biru"


def test_webp_supported(engine: ColorEngine) -> None:
    buffer = io.BytesIO()
    solid((30, 99, 208)).save(buffer, format="WEBP", lossless=True)
    assert engine.analyze_bytes(buffer.getvalue(), FULL).color_id == "biru"


def test_transparent_pixels_become_white_with_and_without_icc_profile() -> None:
    # CA-05: converting the ICC profile first used to drop the alpha channel, exposing the hidden color.
    from PIL import ImageCms

    rgba = Image.new("RGBA", (32, 32), (0xD0, 0x22, 0x33, 0))
    plain = io.BytesIO()
    rgba.save(plain, format="PNG")
    tagged = io.BytesIO()
    rgba.save(tagged, format="PNG", icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes())
    for data in (plain.getvalue(), tagged.getvalue()):
        decoded = decode_image(data, 4_000_000)
        assert decoded.getpixel((5, 5)) == (255, 255, 255)
