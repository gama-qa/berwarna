# Architecture (v0.2: standalone, on-device)

```
Android phone (Berwarna APK, no Expo Go / Metro / laptop needed)
├─ Expo Router screens (TypeScript)
├─ Color Engine          services/colorEngine.ts   (pure TS, parity-tested against Python)
├─ Scan pipeline         services/scan.ts
├─ Model manager         services/modelManager.ts  (install state machine, AsyncStorage)
├─ Local AI              services/localAi.ts       (llama.rn 0.12.9 = llama.cpp, CPU)
│                         └─ files/models/Qwen3VL-2B-Instruct-Q4_K_M.gguf      1,107,409,952 B
│                            files/models/mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf   445,053,216 B
└─ berwarna-native       modules/berwarna-native   (local Expo module, Kotlin)
     downloads (HTTP Range resume) · SHA-256 · storage/RAM info · memory pressure · pixel decode

Internet is used once: downloading the two model files from
huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF at pinned revision 52d6c8ff…, after user consent.
```

The FastAPI backend in `backend/` is **not** used by the app any more. It stays in the repository
as the reference implementation of the Color Engine (the TypeScript port is tested against it) and
as the earlier laptop-based prototype (see `docs/API_SPEC.md`).

## One scan

1. **Scanner** (`app/scanner.tsx`) takes a photo with Expo Camera, downsizes it to at most 1280 px
   with Expo Image Manipulator (which also bakes in orientation) and lets the user tap to move the
   target box. `boxToRoi()` (`services/roi.ts`) turns the box into a normalized region of interest.
2. **Measure** (`services/scan.ts → measureColor`):
   - Kotlin `decodeImageRgb` decodes the JPEG with `BitmapFactory` into sRGB (ICC-tagged images
     are converted), applies EXIF orientation, composites transparency onto white and returns
     packed RGB bytes (base64).
   - `analyzeImage()` (TypeScript) runs the Color Engine. The measured color is shown immediately.
3. **Explain** (`services/scan.ts → explainColor`), independently of step 2:
   - if the model is `ready`: `localAi.explainWithModel()`; otherwise a labelled template with the
     reason (e.g. "AI di perangkat belum dipasang").
   - Any AI failure (load error, timeout, invalid or contradicting output) also returns the
     template with `source: "fallback"`. The measured color never changes.

## Color Engine (`mobile/services/colorEngine.ts`)

A line-by-line port of `backend/color_engine.py`, with the same constants and thresholds:

1. Crop the ROI (Python's round-half-even rounding and clamping).
2. Area-downsample the ROI to ≤160 px and the scene to ≤256 px, reproducing OpenCV `INTER_AREA`
   on uint8 data (integer block average, or fractional coverage weights for non-integer scales).
3. sRGB → CIELAB exactly like `skimage.color.rgb2lab` (D65, 2°; same matrix and constants).
4. Quality statistics: scene mean L*, clipped-highlight fraction (≥253), dark fraction, color
   spread (median Lab distance to the per-channel median).
5. Robust representative: keep pixels within the 70th percentile of distance to the median color,
   average their RGB.
6. CIEDE2000 (same formulation as `skimage.color.deltaE_ciede2000`) against the 62-color palette
   (`constants/colors.json`, byte-identical to `backend/colors.json`); nearest + 3 alternatives.
7. Quality level `good | uncertain | poor` with the same Indonesian warnings. No percentages.

Parity: `backend/tools/export_parity_fixtures.py` renders 18 lossless PNG fixtures and records
the Python results; `mobile/tests/colorEngine.test.ts` decodes the same PNGs and compares. All 18
give identical measured RGB, Lab and ΔE (color spread within 0.01).

Not covered by the parity test: JPEG decoding itself (Android's decoder vs Pillow's libjpeg can
differ by ±1 level on some pixels).

## On-device AI (`mobile/services/localAi.ts`)

- **Runtime:** llama.rn 0.12.9 (llama.cpp with the `qwen3vl` architecture and the
  `qwen3vl_merger` projector). Its prebuilt native libraries ship in the APK for arm64-v8a (CPU
  feature variants, chosen at runtime) and x86_64. Requires the New Architecture, which RN 0.88
  always uses.
- **Model:** Qwen3-VL 2B *Instruct* (non-thinking), so no `{` pre-fill workaround is needed.
- **Conservative settings** (`constants/model.ts → RUNTIME`): CPU only (`n_gpu_layers: 0`), context
  2048 tokens, batch 512, image ≤512 px and ≤256 image tokens, ≤400 answer tokens, temperature 0.2,
  `ctx_shift: false` (required for images), mmap on, 4 threads on 8-core phones.
- **One context, reused:** loaded lazily on the first scan (or during install), kept between
  scans, released on Android memory-pressure events (`onTrimMemory` ≥ RUNNING_LOW) when idle.
- **Serialized:** a promise queue guarantees one inference at a time. Inference runs on llama.rn's
  native threads, never on the JS thread.
- **Timeout:** 150 s, then `stopCompletion()` and a template fallback.
- **Output:** grammar-constrained with `response_format: json_schema` (four fields), then
  validated by `parseModelOutput()` (same rules as the old Pydantic model) and rejected unless the
  explanation mentions the measured color name or family.
- **Prompt:** the system prompt and user prompt are unchanged from the backend (`explainText.ts`).
- The resized image copy for the model is deleted after each inference.

## Model installation (`mobile/services/modelManager.ts`)

States: `not_installed → downloading ⇄ paused → verifying → initializing → ready`, plus `error`.

- **Pinned files:** exact names, sizes and SHA-256 from the Hugging Face API, downloaded from
  `/resolve/<revision>/…` so the content cannot change underneath the app.
- **Download (Kotlin):** streams 256 KB chunks straight to `files/models/<name>.part` (no
  buffering in memory), follows redirects manually so the `Range` header reaches the CDN, checks
  `Content-Range` on resume, `fsync`s before reporting completion. Progress events carry real
  byte counts (every 250 ms); speed and remaining time are computed from them.
- **Storage check** before starting: remaining bytes + 300 MB headroom vs free space.
- **Interruptions:** transient network errors retry 3× with backoff (2 s, 5 s, 10 s), then pause
  with a message and resume automatically when connectivity returns (expo-network). If the app is
  closed, the state is restored as "paused" and resumes from the part file.
- **Verification:** SHA-256 of the part file (native, 1 MB buffer). Mismatch → part deleted, error.
  Match → atomic rename to the final name. Verified files are never downloaded again.
- **Initialization:** load model → init vision projector → check `getMultimodalSupport().vision` →
  self-test: a generated 96×96 red PNG and the question "Apa warna utama gambar ini?" must produce
  an answer. Only then `ready` ("AI siap digunakan."). Init failure keeps the verified files, so
  "Coba lagi" doesn't download again.
- **Removal:** deletes model and part files only. Profile, history and the onboarding flags use
  different AsyncStorage keys and are untouched.

## Navigation

Splash → Onboarding → Screening demo → Profile → **AI Model Setup** → Home.
The setup screen is shown once (flag `berwarna.modelSetupSeen.v1`) and skipped when the model is
already `ready`. Settings (`app/settings.tsx`) has the "AI di Perangkat" section with install,
pause/resume, retry, reinstall and remove (with confirmation).

## Security and privacy

- No server, no account, no analytics. Photos never leave the phone and are not stored.
- The only outbound connection is HTTPS to Hugging Face for the model files; redirects to non-HTTPS
  URLs are refused. Cleartext HTTP is disabled again (it was only needed for the laptop server).
- Model integrity is enforced by pinned SHA-256 checksums before the files are ever loaded.
