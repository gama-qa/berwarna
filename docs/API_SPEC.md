# API specification

> **v0.9:** the app calls **`POST /v1/ai/complete`** (below) and `GET /health` when the laptop is reachable;
> that is the default place the AI runs. The other endpoints are the v0.1 contract and are not used by the app.
> Color measurement always stays on the phone (see ARCHITECTURE.md); the backend is also the Color Engine reference.
> Phase 2 (Color Compare, gallery inspector, Koleksi) added **no endpoint**: comparison runs on the
> phone with the same CIEDE2000 (`mobile/services/compareColors.ts`).

Base URL: `http://<laptop-ip>:8000`. Every error response has the same shape:

```json
{ "error": { "code": "invalid_image", "message": "File bukan gambar yang valid atau rusak." } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `invalid_image`, `empty_image`, `unsupported_format`, `image_too_large` | The image can't be decoded or isn't allowed |
| 413 | `file_too_large` | The upload is larger than `MAX_UPLOAD_MB` (default 10) |
| 422 | `invalid_profile`, `invalid_region`, `invalid_request` | A parameter is wrong or missing |
| 500 | `internal_error` | An unexpected server error |

## GET /health

Query parameter `check_ai` (default `true`) controls whether Ollama is also checked.

```json
{ "status": "ok", "color_engine": "ok", "reference_colors": 62,
  "ai": { "ollama_reachable": true, "model": "qwen3-vl:2b", "model_installed": true,
          "vision_supported": true, "ready": true, "detail": null } }
```

## GET /v1/ai/status

Returns the `ai` object shown above, without using the cache. `ready` is false when Ollama can't
be reached, when the model isn't installed, or when the model doesn't report the `vision`
capability.

## POST /v1/colors/scan

Accepts `multipart/form-data` with these fields:

- `image` (required): a JPEG, PNG or WEBP file, 10 MB or smaller.
- `profile_type`: one of `protan`, `deutan`, `tritan`, `normal` or `unknown`. Defaults to `unknown`.
- `region_of_interest`: a JSON string `{"x":0.35,"y":0.35,"width":0.3,"height":0.3}`. Values are
  normalized from 0 to 1 against the orientation-corrected image, and `x+width` and `y+height`
  must not exceed 1. When the field is omitted, the centered 30% square is used.

This endpoint is deterministic and never waits for AI. Example response:

```json
{
  "scan_id": "9f…",
  "profile_type": "deutan",
  "color": {
    "color_name": "Hijau olive", "color_name_en": "Olive green", "color_id": "hijau_olive",
    "family": "hijau", "measured_hex": "#7D7D05", "measured_rgb": [125,125,5],
    "measured_lab": [51.6,-12.3,55.8], "reference_hex": "#808000", "delta_e": 0.9,
    "alternatives": [{ "id": "kuning_mustard", "name_id": "Kuning mustard", "hex": "#D4A21B",
                       "family": "kuning", "name_en": "Mustard yellow", "delta_e": 14.2 }],
    "quality": { "level": "good", "mean_lightness": 51.6, "dark_fraction": 0.0,
                 "overexposed_fraction": 0.0, "color_spread": 0.0, "warnings": [] },
    "region_of_interest": { "x":0.35, "y":0.35, "width":0.3, "height":0.3 },
    "image_size": [960, 1280]
  }
}
```

The numbers above are illustrative. `delta_e` is the CIEDE2000 distance to the reference color.
It is a measurement, not a confidence score.

## POST /v1/ai/complete

Runs the phone's own prompt on the laptop's Ollama model. The phone measures the color and validates the
answer; the server only runs the model. `multipart/form-data`:

- `system`, `text` (required, each at most 20 000 characters): the prompts.
- `schema` (required): a JSON object (JSON Schema); passed to Ollama as `format`, so the answer matches it.
- `max_tokens`: 1 to 1000, default 300.
- `image` (optional): JPEG/PNG/WEBP, resized to `AI_IMAGE_MAX_SIDE` before it reaches the model.

```json
{ "content": "{\"object_name\": \"Tas\", ...}", "model": "qwen3.5:4b", "latency_ms": 22318 }
```

Errors use the common error shape: `422 invalid_request`, `400` image errors, `503 ai_unavailable`
(Ollama or its vision model is not usable), `504 ai_timeout`, `502 ai_failed`. The server stores nothing.

## POST /v1/ai/explain

Takes the same form fields as `/v1/colors/scan`.

The backend **re-measures** the color from the uploaded image instead of accepting color values
from the client. This guarantees that the model is always given the authoritative Color Engine
result.

```json
{
  "source": "ai",
  "model": "qwen3-vl:2b",
  "object_name": "Tas",
  "explanation": "Tas ini diperkirakan berwarna hijau olive.",
  "personalized_note": "Bagi sebagian pengguna deutan, warna ini mungkin mirip cokelat atau khaki.",
  "recommendation": null,
  "fallback_reason": null,
  "color": { "…": "same ColorResult as /v1/colors/scan" },
  "latency_ms": 18000
}
```

When AI isn't available, or its output is rejected, the response has `source: "fallback"`,
`model: null` and `object_name: null`, and `fallback_reason` holds an Indonesian reason. The
explanation text then comes from the local templates in `ai_engine.fallback_texts`.
