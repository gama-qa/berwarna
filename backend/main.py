"""Berwarna backend: FastAPI app exposing the Color Engine and the local AI explanation."""

from __future__ import annotations

import json
import time
import uuid
from contextlib import asynccontextmanager
from typing import AsyncIterator

import httpx
from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from ai_engine import AIEngine, AIUnavailable
from color_engine import ColorEngine, ImageDecodeError, decode_image
from config import Settings, get_settings
from schemas import (
    AIStatus,
    CompleteResponse,
    ExplainResponse,
    HealthResponse,
    ProfileType,
    RegionOfInterest,
    ScanResponse,
)


class APIError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


def _error(status_code: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"error": {"code": code, "message": message}})


def create_app(settings: Settings | None = None, ai_client: httpx.AsyncClient | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.color_engine = ColorEngine.from_file(settings.colors_file, settings.max_image_pixels)
        app.state.ai_engine = AIEngine(settings, client=ai_client)
        try:
            yield
        finally:
            await app.state.ai_engine.close()

    app = FastAPI(title="Berwarna API", version="0.1.0", lifespan=lifespan)

    @app.exception_handler(APIError)
    async def _api_error(_: Request, exc: APIError) -> JSONResponse:
        return _error(exc.status_code, exc.code, exc.message)

    @app.exception_handler(RequestValidationError)
    async def _validation_error(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields = sorted({".".join(str(p) for p in err.get("loc", [])[1:]) for err in exc.errors()})
        return _error(422, "invalid_request", f"Input tidak valid: {', '.join(fields) or 'request'}.")

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        return _error(exc.status_code, "http_error", str(exc.detail))

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, __: Exception) -> JSONResponse:
        return _error(500, "internal_error", "Terjadi kesalahan pada server.")

    async def _read_upload(image: UploadFile) -> bytes:
        data = await image.read(settings.max_upload_bytes + 1)
        if len(data) > settings.max_upload_bytes:
            raise APIError(413, "file_too_large", f"Ukuran gambar maksimal {settings.max_upload_mb:g} MB.")
        if not data:
            raise APIError(400, "empty_image", "File gambar kosong.")
        return data

    def _parse_roi(raw: str | None) -> RegionOfInterest | None:
        if raw is None or not raw.strip():
            return None
        try:
            return RegionOfInterest.model_validate(json.loads(raw))
        except (json.JSONDecodeError, ValidationError, TypeError):
            raise APIError(
                422,
                "invalid_region",
                "region_of_interest harus berupa JSON {x, y, width, height} bernilai 0 sampai 1.",
            ) from None

    def _parse_profile(raw: str | None) -> ProfileType:
        if raw is None or not raw.strip():
            return ProfileType.unknown
        try:
            return ProfileType(raw.strip().lower())
        except ValueError:
            raise APIError(
                422, "invalid_profile", "profile_type harus protan, deutan, tritan, normal, atau unknown."
            ) from None

    @app.get("/health", response_model=HealthResponse)
    async def health(request: Request, check_ai: bool = True) -> HealthResponse:
        engine: ColorEngine = request.app.state.color_engine
        ai_status = await request.app.state.ai_engine.status() if check_ai else None
        return HealthResponse(
            status="ok", color_engine="ok", reference_colors=len(engine.palette.colors), ai=ai_status
        )

    @app.get("/v1/ai/status", response_model=AIStatus)
    async def ai_status(request: Request) -> AIStatus:
        return await request.app.state.ai_engine.status(use_cache=False)

    @app.post("/v1/colors/scan", response_model=ScanResponse)
    async def scan_color(
        request: Request,
        image: UploadFile = File(...),
        profile_type: str | None = Form(default=None),
        region_of_interest: str | None = Form(default=None),
    ) -> ScanResponse:
        profile = _parse_profile(profile_type)
        roi = _parse_roi(region_of_interest)
        data = await _read_upload(image)
        engine: ColorEngine = request.app.state.color_engine
        try:
            result = engine.analyze_bytes(data, roi)
        except ImageDecodeError as exc:
            raise APIError(400, exc.code, exc.message) from None
        return ScanResponse(scan_id=uuid.uuid4().hex, profile_type=profile, color=result)

    @app.post("/v1/ai/explain", response_model=ExplainResponse)
    async def explain(
        request: Request,
        image: UploadFile = File(...),
        profile_type: str | None = Form(default=None),
        region_of_interest: str | None = Form(default=None),
    ) -> ExplainResponse:
        profile = _parse_profile(profile_type)
        roi = _parse_roi(region_of_interest)
        data = await _read_upload(image)
        engine: ColorEngine = request.app.state.color_engine
        try:
            decoded = decode_image(data, settings.max_image_pixels)
        except ImageDecodeError as exc:
            raise APIError(400, exc.code, exc.message) from None
        # Re-measure on the server so the AI always receives the authoritative color,
        # never a value supplied by the client.
        color = engine.analyze_image(decoded, roi)
        return await request.app.state.ai_engine.explain(decoded, color, profile)

    @app.post("/v1/ai/complete", response_model=CompleteResponse)
    async def complete(
        request: Request,
        system: str = Form(...),
        text: str = Form(...),
        schema: str = Form(...),
        max_tokens: int = Form(default=300),
        image: UploadFile | None = File(default=None),
    ) -> CompleteResponse:
        """The phone's own prompts (scan explanation, Live analysis, follow-ups) run here when the
        laptop is reachable. The phone measures colors and validates the answer; this only runs the model."""
        if len(system) > 20_000 or len(text) > 20_000 or not 1 <= max_tokens <= 1000:
            raise APIError(422, "invalid_request", "system/text terlalu panjang atau max_tokens di luar 1-1000.")
        try:
            schema_obj = json.loads(schema)
        except json.JSONDecodeError:
            schema_obj = None
        if not isinstance(schema_obj, dict):
            raise APIError(422, "invalid_request", "schema harus berupa objek JSON.")
        decoded = None
        if image is not None:
            try:
                decoded = decode_image(await _read_upload(image), settings.max_image_pixels)
            except ImageDecodeError as exc:
                raise APIError(400, exc.code, exc.message) from None
        started = time.monotonic()
        engine: AIEngine = request.app.state.ai_engine
        try:
            content = await engine.complete(system=system, text=text, schema=schema_obj, max_tokens=max_tokens, image=decoded)
        except AIUnavailable as exc:
            raise APIError(503, "ai_unavailable", str(exc)) from None
        except httpx.TimeoutException:
            raise APIError(504, "ai_timeout", "Analisis AI melebihi batas waktu.") from None
        except (httpx.HTTPError, ValueError):
            raise APIError(502, "ai_failed", "Ollama gagal memproses permintaan.") from None
        return CompleteResponse(
            content=content, model=settings.ollama_model, latency_ms=int((time.monotonic() - started) * 1000)
        )

    return app


app = create_app()
