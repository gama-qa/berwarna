# Architecture

```
Phone (Expo Go)  ──Wi-Fi/LAN──▶  FastAPI :8000 (laptop, 0.0.0.0)
                                   ├─ Color Engine (OpenCV/NumPy/Pillow/scikit-image, colors.json)
                                   └─ AI Engine ──localhost──▶ Ollama :11434 (127.0.0.1 only)
                                                                └─ qwen3-vl:2b (vision)
```

## Request flow for one scan

1. **Scanner** (`mobile/app/scanner.tsx`) takes a photo with Expo Camera, downsizes it to at most
   1280 px on the longest side using Expo Image Manipulator (which also bakes in orientation), and
   shows it frozen. The user can tap to move the target box. The box is converted to a normalized
   region of interest (ROI) with `boxToRoi()` (`mobile/services/roi.ts`), taking the `cover`
   scaling and cropping of the preview into account.
2. **Result screen** sends the photo, `profile_type`, and ROI to `POST /v1/colors/scan`. The
   measured color appears as soon as this returns, typically well under a second.
3. Then the result screen sends the same photo to `POST /v1/ai/explain`. The backend re-measures
   the color itself, because it doesn't trust client-supplied color values. It then asks the local
   model for the object name and an Indonesian explanation, and the screen updates when the
   response arrives.
4. If Ollama is down, the model is missing, inference times out, or the output is malformed or
   contradicts the measured color, the backend returns `source: "fallback"` with deterministic
   template text. The app labels this as "Templat otomatis".

## Color Engine (`backend/color_engine.py`)

1. Decode safely with Pillow. It only accepts JPEG, PNG and WEBP, checks the pixel count before
   decoding, and rejects truncated or corrupt files.
2. Normalize EXIF orientation with `ImageOps.exif_transpose`.
3. Convert to sRGB when an ICC profile is embedded, and composite any alpha channel onto white.
4. Crop the ROI using normalized coordinates, then box-downsample it to 160 px or less, which also
   reduces sensor noise.
5. Run the quality statistics:
   - Scene lightness: the mean CIELAB L* of the whole image. This means a black object in a
     bright room is *not* flagged as too dark.
   - Clipped highlights: the fraction of pixels with a channel at 253 or above. They are excluded
     from the color estimate when at least 30% of pixels remain.
   - Color spread: the median CIE76 distance of the ROI's pixels from their median Lab color.
6. Pick a robust representative color: keep the 70% of pixels closest to the median Lab color and
   average their RGB values.
7. Convert RGB to HEX, then RGB to CIELAB (D65).
8. Match with CIEDE2000 against `colors.json` (62 everyday colors in 12 families). Return the
   nearest match plus 3 alternatives.
9. Set the quality level: `good`, `uncertain` or `poor`. Each warning has an Indonesian message.
   No confidence percentages are produced.

## AI Engine (`backend/ai_engine.py`)

- Calls Ollama `/api/chat` with `stream: false` and `temperature` 0.2. `num_predict` is capped
  (default 400), and `keep_alive` defaults to 15m so the model stays loaded between scans.
- **Thinking workaround:** the default `qwen3-vl:2b` tag is the *thinking* variant (Ollama
  reports `renderer: qwen3-vl-thinking`).
  - Ollama ignores `think: false` for this tag, and the `/no_think` switch doesn't work either.
    The model used all 400 tokens on reasoning and returned empty content.
  - The engine therefore pre-fills the assistant turn with `{`. The model then answers with the
    JSON object directly, which took 7.5–18 s on this CPU.
  - The reply is parsed with `json.JSONDecoder.raw_decode`, which tolerates text after the
    closing brace.
  - A JSON-schema `format` is not used together with the pre-fill.
- The image is shrunk to 512 px or less on the longest side before it's sent to the model.
- A semaphore allows only one inference at a time, which matters on a CPU-only laptop.
- The prompt includes the measured name, HEX, family, quality, profile, and the confusions
  typically reported for that profile.
- Output is validated with Pydantic (`AIModelOutput`), and the explanation must mention the
  measured color name or family.
- Status (`/api/tags`, plus `/api/show` for the `vision` capability) is cached for 15 seconds.

## Mobile app (`mobile/`)

- Expo SDK 58 with Expo Router (a `Stack` with no headers), TypeScript strict, StyleSheet only.
- `ProfileProvider` is a React context backed by AsyncStorage. There's no state library.
- `services/session.ts` passes the captured photo between screens in memory only.
- History in AsyncStorage holds metadata only (ID, object, color, HEX, time, explanation), with a
  maximum of 50 entries.
- The server URL comes from `EXPO_PUBLIC_API_BASE_URL`. It can be overridden on the home screen,
  which is useful when the laptop's Wi-Fi IP changes.

## Security notes

- Uvicorn listens on `0.0.0.0:8000` for LAN testing only. Use only a trusted network, and never
  port-forward it.
- Ollama stays on `127.0.0.1`.
- Uploads are capped at 10 MB and are never written to disk.
