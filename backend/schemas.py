"""Pydantic models shared by the API, the Color Engine and the AI engine."""

from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field, field_validator


class ProfileType(str, Enum):
    protan = "protan"
    deutan = "deutan"
    tritan = "tritan"
    normal = "normal"
    unknown = "unknown"


class QualityLevel(str, Enum):
    good = "good"
    uncertain = "uncertain"
    poor = "poor"


class RegionOfInterest(BaseModel):
    """Normalized rectangle (0..1) relative to the orientation-corrected image."""

    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    width: float = Field(gt=0.0, le=1.0)
    height: float = Field(gt=0.0, le=1.0)

    @field_validator("width")
    @classmethod
    def _width_inside(cls, value: float, info) -> float:  # type: ignore[no-untyped-def]
        x = info.data.get("x", 0.0)
        if x + value > 1.0 + 1e-6:
            raise ValueError("x + width must not exceed 1")
        return value

    @field_validator("height")
    @classmethod
    def _height_inside(cls, value: float, info) -> float:  # type: ignore[no-untyped-def]
        y = info.data.get("y", 0.0)
        if y + value > 1.0 + 1e-6:
            raise ValueError("y + height must not exceed 1")
        return value


class ReferenceColor(BaseModel):
    id: str
    name_id: str
    name_en: str
    hex: str
    rgb: tuple[int, int, int]
    family: str


class QualityWarning(BaseModel):
    code: str
    message: str


class ImageQuality(BaseModel):
    level: QualityLevel
    mean_lightness: float
    dark_fraction: float
    overexposed_fraction: float
    color_spread: float
    warnings: list[QualityWarning]


class ColorMatch(BaseModel):
    id: str
    name_id: str
    name_en: str
    hex: str
    family: str
    delta_e: float


class ColorResult(BaseModel):
    color_name: str
    color_name_en: str
    color_id: str
    family: str
    measured_hex: str
    measured_rgb: tuple[int, int, int]
    measured_lab: tuple[float, float, float]
    reference_hex: str
    delta_e: float
    alternatives: list[ColorMatch]
    quality: ImageQuality
    region_of_interest: RegionOfInterest
    image_size: tuple[int, int]


class ScanResponse(BaseModel):
    scan_id: str
    profile_type: ProfileType
    color: ColorResult


class AIModelOutput(BaseModel):
    """Structured JSON the vision model must return."""

    object_name: str | None = Field(default=None, max_length=80)
    explanation: str = Field(min_length=1, max_length=600)
    personalized_note: str | None = Field(default=None, max_length=600)
    recommendation: str | None = Field(default=None, max_length=400)


class ExplainResponse(BaseModel):
    source: Literal["ai", "fallback"]
    model: str | None
    object_name: str | None
    explanation: str
    personalized_note: str | None
    recommendation: str | None
    fallback_reason: str | None
    color: ColorResult
    latency_ms: int


class CompleteResponse(BaseModel):
    content: str
    model: str
    latency_ms: int


class AIStatus(BaseModel):
    ollama_reachable: bool
    model: str
    model_installed: bool
    vision_supported: bool | None
    ready: bool
    detail: str | None


class HealthResponse(BaseModel):
    status: Literal["ok"]
    color_engine: Literal["ok"]
    reference_colors: int
    ai: AIStatus | None


class ErrorBody(BaseModel):
    code: str
    message: str


class ErrorResponse(BaseModel):
    error: ErrorBody
