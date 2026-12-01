# Test report — 2026-12-01

Environment:

- Windows 11 Pro, Intel i7-14700, 15.8 GB RAM, **no usable GPU**. The CPU's built-in Intel UHD 770
  graphics is skipped by Ollama, so inference runs on the CPU.
- Python 3.12.10, Node 24.21, Expo SDK 58.1, Ollama 0.40.19, `qwen3-vl:2b` (2.1B parameters,
  Q4_K_M, `vision` capability confirmed through `/api/show`).

Legend:

- ✅ verified: run and observed during this session.
- 🟡 implemented, not verified: needs a physical phone.
- ❌ not done.

## 1. Backend automated tests — ✅ 57 passed

`.\.venv\Scripts\python -m pytest`: **57 passed, 1 deselected** (the live test, see section 2), in 0.9 s.

| Area | Tests | Notes |
|---|---|---|
| RGB/HEX conversion | 1 | |
| Palette integrity | 2 | All 62 colors are unique and their HEX matches their RGB. Every reference color, rendered as a solid image, maps back to itself with ΔE00 = 0. |
| Family matching | 11 | 10 off-palette colors map to the expected family. Olive and navy variations are also checked. |
| Region of interest | 2 | Split red/blue image: the left and right ROIs return the correct color, and the default ROI is the center. |
| Orientation | 1 | A JPEG with EXIF orientation 6 is rotated before the ROI is applied. |
| Robust statistics | 1 | 8% white specks don't change the olive result. |
| Quality warnings | 6 | Too dark becomes `poor`; a black object in a bright scene is *not* flagged as dark; overexposed becomes `poor`; mixed colors are flagged; a clean image is `good`; a tiny ROI gets a warning. |
| Invalid input | 7 | Garbage bytes, empty file, GIF, pixel-bomb limit, truncated JPEG, RGBA PNG, and WEBP. |
| API: scan | 9 | Happy path, default profile, invalid image, profile, and ROI (3 cases), missing image, and an upload over 10 MB. |
| API: AI explain | 14 | **These use a mocked Ollama** (`httpx.MockTransport`), not real inference. Cases: unreachable server, model missing, non-vision model, valid output, pre-fill continuation, malformed output (4 cases), output that contradicts the measured color, timeout, HTTP 500, poor quality, and the `normal` profile. |

## 2. Real local model — ✅ verified (actual inference, not mocked)

`python -m pytest -m live -s`. Input: a synthetic olive-green rounded rectangle on a grey
background, with the deutan profile.

| Run | Result | Latency |
|---|---|---|
| 1st attempt, original code | ❌ fell back with "Respons AI tidak valid". Diagnosed in section 5. | 40 s |
| After the fix | ✅ `source: ai`, object "Bola", explanation "…berwarna hijau olive…" | 12.0 s |
| After the prompt fix, run A | ✅ object "Bingkai", "Bingkai ini terlihat seperti hijau olive.", Indonesian deutan note | 9.1 s |
| After the prompt fix, run B | ✅ object "Bola", "Bola ini terlihat seperti hijau olive." | 7.5 s |

The measured color ("Hijau olive") was never changed by the model.

The object naming for this synthetic shape is weak ("Bola" means ball, "Bingkai" means frame). It
still needs to be judged on real photos.

## 3. End-to-end over HTTP on the LAN — ✅ verified from the laptop

Uvicorn ran on `0.0.0.0:8000`, and requests were sent to `http://192.168.1.68:8000` using the
same multipart form the app sends.

| Request | Result |
|---|---|
| `GET /health` | `status ok`, 62 colors, AI `ready: true` |
| `POST /v1/colors/scan` (JPEG, deutan, ROI) | 200 in **0.02 s**: Hijau olive `#7F8000`, ΔE 0.3, quality `good` |
| `POST /v1/ai/explain` (protan) | 200 in **18.1 s**: `source: ai`, personalized protan note in Indonesian |
| `POST /v1/colors/scan` with a non-image file | 400 `invalid_image`, Indonesian message |
| `/v1/ai/explain` with `OLLAMA_MODEL` set to a model that isn't installed (2nd server, port 8001) | `source: fallback`, color preserved, template tritan note, reason "Model … belum terpasang", 15 ms |

Ollama is confirmed listening on `127.0.0.1:11434` only.

## 4. Mobile app checks

| Check | Status |
|---|---|
| `npx tsc --noEmit` (strict, `noUncheckedIndexedAccess`) | ✅ 0 errors |
| `npx expo export --platform android` (full production bundle) | ✅ built a 2.6 MB Hermes bundle |
| `npx expo-doctor` | ✅ 20/20 checks, after adding the missing `expo-font` peer dependency |
| Metro dev server on the LAN: manifest and Android dev bundle | ✅ the manifest reports "Berwarna", SDK 58.0.0. The 6 MB dev bundle compiled with the `.env.local` server URL inlined. |
| Firewall | ✅ existing inbound Allow rules cover `node.exe` and `python.exe`. The network profile is *Public*, and no rules were changed. |
| `npx expo lint` | ❌ not run. Installing ESLint failed on an npm peer-dependency conflict inside expo-router's dependencies. I didn't force it, and package.json was restored. |

## 4b. Standalone APK build — ✅ built and inspected; 🟡 not yet installed on a phone

`mobile\build-apk.ps1` → `Berwarna.apk`. The final run took 3 min 55 s; the first run took about
30 minutes because Gradle and the Android libraries had to be downloaded.

Inspected with `aapt2` and `apksigner`:

- package `com.berwarna.app`, versionCode 1, targetSdk 36, `arm64-v8a`
- `usesCleartextTraffic=true`
- CAMERA permission, and no RECORD_AUDIO
- signed with the debug certificate
- the JS bundle contains `http://192.168.1.68:8000`

Problems hit during the APK build, and how each was fixed:

1. **npm ERESOLVE.** npm picked `react-dom` 19.3.1, which requires react 19.3.1, while Expo SDK
   58 pins react 19.3.0. Fixed by pinning `react-dom` to exactly 19.3.0. This also unblocks
   installing new packages.
2. **Windows 260-character path limit** in the C++ (Ninja) build.
   - Tried mapping a short drive letter with `subst`: failed, because Node resolves it back to the
     long `C:\…` path.
   - Fix part 1: `build-apk.ps1` mirrors `mobile\` to `%USERPROFILE%\bwb` and builds there.
   - Fix part 2: for the gesture-handler codegen, whose object path is about 320 characters even
     from `C:\`, the config plugin `plugins/withCmakeObjectPathMax.js` sets
     `CMAKE_OBJECT_PATH_MAX=255` so CMake uses hashed object names.
   - A first try with 240 failed: the hashed path needs about 246 characters.

## 5. Issues found and fixed

1. **`qwen3-vl:2b` returned empty content.**
   - Cause: the default tag is the thinking variant (`renderer: qwen3-vl-thinking`). Ollama ignored
     `think: false` and `/no_think`, and the model spent all 400 tokens on reasoning.
   - Fix: pre-fill the assistant turn with `{`, which makes the model answer directly. Covered by
     2 new unit tests and the live test.
2. **The model copied English and jargon into its answer**, such as "Color Engine" and "reduced
   sensitivity to green light".
   - Fix: the profile description is now given to the model in Indonesian, and the prompt tells it
     not to mention technical terms. Re-verified live.
3. **The camera review button had poor contrast:** white text on the pale accent color. It was
   replaced with an outlined button.

## 6. Requires manual verification on a physical phone (🟡)

- Expo Go on Android: launch, onboarding, screening and profile flow, and that the profile
  persists after restarting the app.
- Camera permission prompt, preview, torch, capture, retake, and tap-to-move target box.
- That the ROI mapping matches what is under the box. This uses the `cover` math in
  `services/roi.ts`, and depends on the device's orientation behavior.
- Upload from the phone to the laptop over Wi-Fi.
- Real-object color accuracy under different lighting.
- The Indonesian TTS voice being available on the device.
- TalkBack announcements and large font scaling.
- History: save, list and clear.
