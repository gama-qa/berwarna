"""Deterministic color measurement: decode -> orient -> sRGB -> ROI -> stats -> CIEDE2000 match.

This module is the source of truth for the measured color. The AI model never changes it.
"""

from __future__ import annotations

import io
import json
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageCms, ImageOps, UnidentifiedImageError
from skimage.color import deltaE_ciede2000, rgb2lab

from schemas import (
    ColorMatch,
    ColorResult,
    ImageQuality,
    QualityLevel,
    QualityWarning,
    ReferenceColor,
    RegionOfInterest,
)

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}

# Longest side used for statistics. Box-downsampling also averages away sensor noise.
ROI_ANALYSIS_MAX_SIDE = 160
SCENE_ANALYSIS_MAX_SIDE = 256

# Quality thresholds (CIELAB L* is 0..100).
SCENE_TOO_DARK_L = 15.0
SCENE_DIM_L = 28.0
# A pixel counts as blown out only when ALL channels are >= 253/255 (saturated red 255,0,0 is a valid color, not glare).
CLIP_CHANNEL_VALUE = 253 / 255
OVEREXPOSED_POOR_FRACTION = 0.60
OVEREXPOSED_UNCERTAIN_FRACTION = 0.25
SPREAD_UNCERTAIN = 18.0
SPREAD_POOR = 30.0
MIN_ROI_SIDE_PX = 16
FAR_FROM_REFERENCE_DE = 20.0
INLIER_PERCENTILE = 70.0
# Phase 3I.2: inliers never extend further than this (Lab distance) from the dominant color, so a second color
# cannot be averaged in. SUPPORT_* = share of the ROI close to the measured color.
CLUSTER_RADIUS = 15.0
SUPPORT_UNCERTAIN = 0.75
SUPPORT_POOR = 0.6
# Noisy but single-colored ROIs spread wider than CLUSTER_RADIUS; support is measured within this many spreads.
SUPPORT_SPREAD_FACTOR = 2.5

DEFAULT_ROI = RegionOfInterest(x=0.35, y=0.35, width=0.30, height=0.30)

WARNING_MESSAGES: dict[str, str] = {
    "too_dark": (
        "Area ini sangat gelap. Kalau bendanya memang hitam, hasilnya benar; "
        "kalau karena kurang cahaya, coba pindai ulang di tempat yang lebih terang."
    ),
    "dim": (
        "Area ini cukup gelap, jadi warnanya bisa tampak lebih gelap dari aslinya. "
        "Coba di tempat yang lebih terang untuk memastikan."
    ),
    "overexposed_heavy": (
        "Area target sangat terang. Bisa jadi bendanya memang putih, bisa juga pantulan cahaya. "
        "Hindari pantulan lampu, lalu pindai ulang bila ragu."
    ),
    "overexposed": "Sebagian area target memantulkan cahaya, jadi hasil warna mungkin kurang tepat.",
    "mixed_colors_heavy": (
        "Area target berisi banyak warna berbeda. "
        "Arahkan kotak bidik ke satu bagian warna saja, lalu pindai ulang."
    ),
    "mixed_colors": "Area target berisi beberapa warna. Hasil ini mewakili warna yang paling dominan.",
    "small_region": "Area target terlalu kecil. Dekatkan kamera ke objek.",
    "no_close_reference": (
        "Warna ini berada di antara beberapa warna referensi, jadi namanya hanya perkiraan."
    ),
}


class ImageDecodeError(ValueError):
    """Raised when uploaded bytes are not a supported, safe image."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Palette:
    colors: list[ReferenceColor]
    lab: np.ndarray  # shape (N, 3)

    @classmethod
    def load(cls, path: Path) -> "Palette":
        raw = json.loads(path.read_text(encoding="utf-8"))
        colors = [ReferenceColor(**entry) for entry in raw["colors"]]
        if not colors:
            raise ValueError("Color reference palette is empty")
        rgb = np.array([c.rgb for c in colors], dtype=np.float64) / 255.0
        lab = rgb2lab(rgb.reshape(1, -1, 3)).reshape(-1, 3)
        return cls(colors=colors, lab=lab)


def rgb_to_hex(rgb: tuple[int, int, int]) -> str:
    return "#{:02X}{:02X}{:02X}".format(*rgb)


def decode_image(data: bytes, max_pixels: int) -> Image.Image:
    """Decode safely, apply EXIF orientation, convert to sRGB RGB."""
    if not data:
        raise ImageDecodeError("empty_image", "File gambar kosong.")
    try:
        image = Image.open(io.BytesIO(data))
        image_format = image.format
        width, height = image.size
        if image_format not in ALLOWED_FORMATS:
            raise ImageDecodeError(
                "unsupported_format", "Format gambar tidak didukung. Gunakan JPEG, PNG, atau WEBP."
            )
        if width * height > max_pixels:
            raise ImageDecodeError("image_too_large", "Resolusi gambar terlalu besar.")
        image.load()
    except ImageDecodeError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise ImageDecodeError("invalid_image", "File bukan gambar yang valid atau rusak.") from None

    image = ImageOps.exif_transpose(image) or image

    icc_profile = image.info.get("icc_profile")
    if image.mode not in ("RGB", "RGBA", "L", "LA", "P"):
        image = image.convert("RGB")
    # Flatten transparency onto white BEFORE the ICC conversion: converting first dropped the alpha channel and
    # turned fully transparent pixels into their hidden color (Phase 3I.2, CA-05).
    if image.mode in ("RGBA", "LA", "P"):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        image = background
    if icc_profile:
        try:
            source_profile = ImageCms.ImageCmsProfile(io.BytesIO(icc_profile))
            srgb_profile = ImageCms.createProfile("sRGB")
            image = ImageCms.profileToProfile(
                image.convert("RGB"), source_profile, srgb_profile, outputMode="RGB"
            ) or image
        except (ImageCms.PyCMSError, OSError, ValueError):
            pass  # Assume sRGB when the embedded profile cannot be applied.
    return image.convert("RGB")


def _downsample_to_float(image: Image.Image, max_side: int) -> np.ndarray:
    """RGB float array in 0..1, area-averaged down to `max_side` (also suppresses sensor noise)."""
    pixels = np.asarray(image, dtype=np.uint8)
    height, width = pixels.shape[:2]
    scale = max(width, height) / max_side
    if scale > 1:
        new_size = (max(1, round(width / scale)), max(1, round(height / scale)))
        pixels = cv2.resize(pixels, new_size, interpolation=cv2.INTER_AREA)
    return pixels.astype(np.float64) / 255.0


def crop_roi(image: Image.Image, roi: RegionOfInterest) -> tuple[Image.Image, tuple[int, int]]:
    width, height = image.size
    left = min(width - 1, max(0, int(round(roi.x * width))))
    top = min(height - 1, max(0, int(round(roi.y * height))))
    right = max(left + 1, min(width, int(round((roi.x + roi.width) * width))))
    bottom = max(top + 1, min(height, int(round((roi.y + roi.height) * height))))
    return image.crop((left, top, right, bottom)), (right - left, bottom - top)


class ColorEngine:
    def __init__(self, palette: Palette, max_pixels: int) -> None:
        self.palette = palette
        self.max_pixels = max_pixels

    @classmethod
    def from_file(cls, path: Path, max_pixels: int) -> "ColorEngine":
        return cls(Palette.load(path), max_pixels)

    def analyze_bytes(self, data: bytes, roi: RegionOfInterest | None = None) -> ColorResult:
        image = decode_image(data, self.max_pixels)
        return self.analyze_image(image, roi)

    def analyze_image(self, image: Image.Image, roi: RegionOfInterest | None = None) -> ColorResult:
        roi = roi or DEFAULT_ROI
        roi_image, roi_px = crop_roi(image, roi)

        roi_rgb = _downsample_to_float(roi_image, ROI_ANALYSIS_MAX_SIDE).reshape(-1, 3)
        roi_lab = rgb2lab(roi_rgb.reshape(1, -1, 3)).reshape(-1, 3)

        scene_rgb = _downsample_to_float(image, SCENE_ANALYSIS_MAX_SIDE).reshape(-1, 3)
        scene_lightness = float(rgb2lab(scene_rgb.reshape(1, -1, 3))[..., 0].mean())

        clipped = roi_rgb.min(axis=1) >= CLIP_CHANNEL_VALUE
        overexposed_fraction = float(clipped.mean())
        dark_fraction = float((roi_lab[:, 0] < SCENE_TOO_DARK_L).mean())
        roi_lightness = float(roi_lab[:, 0].mean())

        # Exclude clipped highlights when enough real pixels remain.
        usable = ~clipped if (~clipped).mean() >= 0.30 else np.ones(len(roi_rgb), dtype=bool)
        sample_rgb = roi_rgb[usable]
        sample_lab = roi_lab[usable]

        # Robust representative: keep the pixels closest to the median color, then average them.
        median_lab = np.median(sample_lab, axis=0)
        distances = np.linalg.norm(sample_lab - median_lab, axis=1)
        color_spread = float(np.median(distances))
        threshold = min(float(np.percentile(distances, INLIER_PERCENTILE)), CLUSTER_RADIUS)
        if not (distances <= threshold).any():
            # The median fell between two colors: re-center on the real pixel closest to it, never on an invented mix.
            nearest_pixel = sample_lab[int(np.argmin(distances))]
            distances = np.linalg.norm(sample_lab - nearest_pixel, axis=1)
            color_spread = float(np.median(distances))
            threshold = CLUSTER_RADIUS
        inliers = distances <= threshold
        representative = sample_rgb[inliers].mean(axis=0)
        measured_rgb = tuple(int(v) for v in np.clip(np.round(representative * 255), 0, 255))
        measured_lab = rgb2lab(np.array(measured_rgb, dtype=np.float64).reshape(1, 1, 3) / 255.0)
        measured_lab_flat = measured_lab.reshape(3)
        support_radius = max(CLUSTER_RADIUS, SUPPORT_SPREAD_FACTOR * color_spread)
        support = float((np.linalg.norm(sample_lab - measured_lab_flat, axis=1) <= support_radius).mean())

        # CIEDE2000 nearest reference colors.
        delta = deltaE_ciede2000(
            np.broadcast_to(measured_lab_flat, self.palette.lab.shape), self.palette.lab
        )
        order = np.argsort(delta)
        nearest_index = int(order[0])
        nearest = self.palette.colors[nearest_index]
        nearest_delta = float(delta[nearest_index])

        alternatives: list[ColorMatch] = []
        for index in order[1:4]:
            ref = self.palette.colors[int(index)]
            alternatives.append(
                ColorMatch(
                    id=ref.id,
                    name_id=ref.name_id,
                    name_en=ref.name_en,
                    hex=ref.hex,
                    family=ref.family,
                    delta_e=round(float(delta[int(index)]), 2),
                )
            )

        warnings, level = self._assess_quality(
            scene_lightness=scene_lightness,
            roi_lightness=roi_lightness,
            overexposed_fraction=overexposed_fraction,
            color_spread=color_spread,
            support=support,
            roi_px=roi_px,
            nearest_delta=nearest_delta,
        )

        return ColorResult(
            color_name=nearest.name_id,
            color_name_en=nearest.name_en,
            color_id=nearest.id,
            family=nearest.family,
            measured_hex=rgb_to_hex(measured_rgb),  # type: ignore[arg-type]
            measured_rgb=measured_rgb,  # type: ignore[arg-type]
            measured_lab=tuple(round(float(v), 2) for v in measured_lab_flat),  # type: ignore[arg-type]
            reference_hex=nearest.hex,
            delta_e=round(nearest_delta, 2),
            alternatives=alternatives,
            quality=ImageQuality(
                level=level,
                mean_lightness=round(scene_lightness, 2),
                dark_fraction=round(dark_fraction, 3),
                overexposed_fraction=round(overexposed_fraction, 3),
                color_spread=round(color_spread, 2),
                warnings=warnings,
            ),
            region_of_interest=roi,
            image_size=image.size,
        )

    @staticmethod
    def _assess_quality(
        *,
        scene_lightness: float,
        overexposed_fraction: float,
        color_spread: float,
        roi_px: tuple[int, int],
        nearest_delta: float,
        roi_lightness: float | None = None,
        support: float = 1.0,
    ) -> tuple[list[QualityWarning], QualityLevel]:
        codes: list[tuple[str, QualityLevel]] = []
        # Darkness is only a warning when BOTH the target and the scene are dark: a dark object in a lit scene is
        # just a dark object, and a lit target in a dark scene is measured fine. Dark pixels alone cannot prove
        # bad light, so this is never poor (a black object must still be named).
        lit = max(scene_lightness, scene_lightness if roi_lightness is None else roi_lightness)
        if lit < SCENE_TOO_DARK_L:
            codes.append(("too_dark", QualityLevel.uncertain))
        elif lit < SCENE_DIM_L:
            codes.append(("dim", QualityLevel.uncertain))

        # All-channel clipping cannot tell a white object from glare, so heavy clipping is uncertain, not unusable.
        if overexposed_fraction > OVEREXPOSED_POOR_FRACTION:
            codes.append(("overexposed_heavy", QualityLevel.uncertain))
        elif overexposed_fraction > OVEREXPOSED_UNCERTAIN_FRACTION:
            codes.append(("overexposed", QualityLevel.uncertain))

        if color_spread > SPREAD_POOR or support < SUPPORT_POOR:
            codes.append(("mixed_colors_heavy", QualityLevel.poor))
        elif color_spread > SPREAD_UNCERTAIN or support < SUPPORT_UNCERTAIN:
            codes.append(("mixed_colors", QualityLevel.uncertain))

        if min(roi_px) < MIN_ROI_SIDE_PX:
            codes.append(("small_region", QualityLevel.uncertain))

        if nearest_delta > FAR_FROM_REFERENCE_DE:
            codes.append(("no_close_reference", QualityLevel.uncertain))

        rank = {QualityLevel.good: 0, QualityLevel.uncertain: 1, QualityLevel.poor: 2}
        level = QualityLevel.good
        for _, code_level in codes:
            if rank[code_level] > rank[level]:
                level = code_level
        warnings = [QualityWarning(code=code, message=WARNING_MESSAGES[code]) for code, _ in codes]
        return warnings, level
