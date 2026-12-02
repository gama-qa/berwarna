# Test report — v0.2 on-device AI (2026-12-01)

Legend:

- ✅ verified: run and observed during this session.
- 🟡 implemented, not verified: needs a physical phone.
- ❌ not done.

**Important:** no physical phone was connected (`adb devices` was empty). Device tests ran on an
**Android emulator** on the development PC. Emulator timings are *not* phone timings.

Environment:

- Windows 11 Pro, Intel i7-14700, 15.8 GB RAM. Node 24.21, Expo SDK 58.1, RN 0.88.1, llama.rn 0.12.9.
- Emulator `Berwarna_Test` (created for this test; the user's own AVDs were not touched):
  Android 37.2 Google Play image, x86_64, **16 KB memory pages**, 6 GB RAM, 8 vCPU, WHPX.
- Model: `Qwen/Qwen3-VL-2B-Instruct-GGUF` @ `52d6c8ffea26cc873ac5ad116f8631268d7eb503`
  - `Qwen3VL-2B-Instruct-Q4_K_M.gguf`: 1,107,409,952 B, sha256 `089d75c5…c6c2ae`
  - `mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf`: 445,053,216 B, sha256 `f9a68fab…f82c9c82`
  - Sizes and hashes from the Hugging Face API. HF honours HTTP Range through its CDN redirect
    (checked with curl: `206 Partial Content`).

## 1. Automated tests — ✅

| Suite | Result |
|---|---|
| `mobile: npm test` (Node 24 test runner) | ✅ **60 passed**, 0 failed (2026-12-02: +5 picked-file matching, +2 per-request schema / color pattern; Phase 2: +18 compare, library data, gallery ROI) |
| `mobile: npm run typecheck` (app + tests, strict) | ✅ 0 errors |
| `mobile: npx expo-doctor` | ✅ 20/20 |
| `backend: pytest` (reference implementation, unchanged) | ✅ 57 passed, 1 deselected (live) |

### Color Engine parity (TypeScript vs Python) — ✅ exact

`backend/tools/export_parity_fixtures.py` renders 18 lossless PNG fixtures (8 solid colors,
split image with left/right ROI, olive with 8% specks, a 480×360 noisy image for non-integer area
downsampling, a 1280×960 gradient for the 5× integer path, dark, overexposed, mixed stripes, tiny
ROI, black object in a bright scene) and stores the Python results.

| Measure (18 fixtures) | Max difference |
|---|---|
| Measured RGB | **0** (identical in all 18) |
| Measured Lab | 0 |
| ΔE00 to nearest | 0 |
| Scene mean L* | 0 |
| Color spread | 0.01 |
| Nearest color, 3 alternatives, quality level, warnings | identical |

Also tested: all 62 palette colors map back to themselves with ΔE 0; CIEDE2000 against 4 pairs
of the Sharma et al. (2005) reference table; sRGB→Lab against skimage; the mobile palette file is
identical to `backend/colors.json`.

Not covered: JPEG *decoding* (Android `BitmapFactory` vs Pillow), which can differ by ±1 level.

### AI text logic — ✅

Ported from `ai_engine.py` and checked against the Python output: fallback templates (identical
strings for deutan / normal / off-family / unknown / uncertain cases), output parsing (code
fences, trailing text, 8 malformed cases, length limits), the "must mention the measured color"
guard, and the prompt contents.

## 2. Builds — ✅

| APK | Size | Notes |
|---|---|---|
| `Berwarna.apk` (arm64-v8a, for phones) | **117,221,616 B (111.8 MiB)** | rebuilt with illustrations (+314 KB), 4 min 18 s |
| `Berwarna-x86_64.apk` (emulator only, not kept) | 63 MB | used for the tests below |

Inspected with `aapt2` / `apksigner` / `unzip`: package `com.berwarna.app` 0.2.0 (versionCode 2),
targetSdk 36, `native-code: arm64-v8a`, **no `.gguf` inside**, no LAN IP in the JS bundle,
cleartext HTTP not enabled, CAMERA + INTERNET + network-state permissions, debug signature.
Largest part: llama.rn's 7 arm64 CPU-variant libraries (≈71 MB uncompressed; the loader picks
the best one for the phone's CPU at runtime).

Build issue fixed: the local module needed `import expo.modules.kotlin.functions.Coroutine`.

## 3. Emulator run of the standalone APK — ✅ (emulator, not a phone)

The APK was installed with `adb install` and run with **no Metro, no Expo Go, no backend, no
Ollama**. UI was driven with `adb` taps; screenshots were checked.

| Step | Result |
|---|---|
| Fresh launch | ✅ splash → onboarding; JS bundle loads from the APK |
| Onboarding → manual profile (Deutan) → "Lanjut" | ✅ goes to **AI Model Setup** |
| Setup screen | ✅ title/description as specified; model Qwen3-VL 2B; download **1,55 GB**; free storage **11,01 GB** (real `StatFs`); offline, privacy and Wi-Fi notes; both CTAs |
| Consent | ✅ dialog "Unduh AI sekarang?" with size and source; nothing downloads before "Ya, unduh" |
| Progress | ✅ real bytes, e.g. "25 MB dari 1,55 GB (1%) · 1 MB/detik · sisa sekitar 21 menit"; per-file list |
| Pause / resume | ✅ paused at 159 MB, stayed at 159 MB, resumed at 163 MB (HTTP Range, no restart) |
| Network loss (Wi-Fi + data off) | ✅ paused within ~12 s at 170 MB: "Koneksi internet terputus…"; **auto-resumed** when network returned, continuing from 170 MB |
| App force-stopped mid-download | ✅ relaunch → home shows "Unduhan dijeda (12%)"; resume continued from ~190 MB |
| Basic color scan while AI not installed | ✅ measured color + quality shown, explanation labelled "Templat otomatis" |
| Download complete (≈20 min at ~1 MB/s) → verify | ✅ both SHA-256 matched (otherwise the flow stops with an error) |
| Initialization | ✅ model loaded in **4.5 s** (4 threads), vision projector initialised in **7.8 s** (`image_max_tokens=256`) |
| Multimodal self-test | ✅ test image encoded as an IMAGE chunk; answer returned in **5 s** → "**AI siap digunakan.**" |
| Settings → AI di Perangkat | ✅ "Siap digunakan", 1,55 GB installed, free space, "Bisa dipakai tanpa internet: Ya, sepenuhnya" |
| **Airplane mode** scan with AI | ✅ airplane mode on (`airplane_mode_on=1`, no active network): color shown at once, then explanation tagged **"AI di perangkat · Qwen3-VL 2B"** with an Indonesian deutan note |
| Emulator full reboot (power off/on) | ✅ model still installed and "ready"; no re-download, setup not shown again |
| Remove AI (with confirmation) | ✅ status "Belum dipasang", free space 8,91 → 10,47 GB; profile (Deutan) and history entry kept |

Inference timing on the **emulator** (x86_64 generic llama.cpp build under virtualisation):
467 prompt tokens (163 text + 176 image + 288 text) took 62 s, answer generation ≈ 39 s, total
≈ 101 s. Phones use ARM dotprod/i8mm-optimised variants; real latency must be measured on a phone.

### Illustrations (rebuild, emulator x86_64 build) — ✅

Checked by screenshot after a fresh install: `opening page` on onboarding, `panduan kamera` in home "Cara kerja" and on the camera-permission screen, `contoh hasil deteksi` in home "Contoh hasil" (shown until the first saved scan) and on the empty history screen. All render with transparent backgrounds and are hidden from screen readers (decorative). The arm64 APK cannot start on the emulator (ARM translation can't load React Native's libraries), so the same source was built for x86_64 just for this check.

### Limitation found: emulator camera still-capture is black

The emulator's camera *preview* shows the virtual 3D room, but `takePictureAsync` returns a black
frame with a timestamp, with both the `virtualscene` and `emulated` cameras. So every emulator
scan measured **Hitam #000000**, correctly flagged "Kualitas gambar buruk / terlalu gelap". The
model did read the real captured frame: it named the object "Teks" (the yellow timestamp). But
**color/object recognition on real photos has not been tested on a device.**

## 3b. macOS arm64 emulator: model reuse and speed (2026-12-01/02) — ✅ (emulator, not a phone)

Host: MacBook (Apple M4, 16 GB), AVD Pixel 7, Android 36 Google APIs **arm64-v8a**, 6 GB RAM;
debug build via `npx expo run:android`. The app got 2 inference threads (4-core AVD). Host load
varied (load average 2–8), so times vary between runs; token counts don't.

| Check | Result |
|---|---|
| Files of the previous model deleted when the pinned model changes | ✅ Gemma → Qwen: 3.4 GB removed at startup, `files/models` empty |
| "Pasang dari file di ponsel" (2 files from Download via the system picker) | ✅ Qwen: copied + SHA-256 + init + self-test in **44 s**; Gemma: 55 s |
| Update install (`adb install -r`) | ✅ model kept, status "Siap digunakan" |
| Uninstall with **"Keep 1.56 GB of app data"** ticked, then fresh install | ✅ app removed (0 packages), files kept, opened directly to "Siap digunakan" |
| Model files present but no saved state | ✅ automatically verified, loaded and self-tested at startup; "Siap digunakan" after 22 s, no taps, no network |
| Background preload | ✅ model loaded ~20 s after app start without a scan |

**Speed** (same black emulator photo, Qwen3-VL 2B, llama.cpp timings from the dev log):

| | Prompt tokens | Answer tokens | Wall time |
|---|---|---|---|
| Before (512 px, prompt in user message) | 626 (176 image) / 463 with cached system prompt | 144–154 | 32–43 s (one outlier 86 s under host load) |
| After, first scan after start | 590 (96 image) | 50–79 | 30–35 s |
| After, next scans (system prompt cached) | **219** | **45–54** | **21 s** |
| Gemma 4 E2B (tried, not adopted) | 543 (77 image) | 94 | 73 s (+20 s reload) |

AI answers accepted by the color check: before 2/3 on black photos ("Tidak ada objek…" rejected);
after adding the color-name pattern to the grammar 3/3.

Not verified here: recognition quality on real photos (the emulator camera returns black frames on
this Mac too) and phone latency.

## 3c. v2 Phase 2 (2026-12-02) — ✅ (emulator, not a phone)

57 unit tests (adds comparison, library data, gallery ROI mapping). Device checks with controlled
images (EXIF rotation, letterboxed screenshot, quadrants, 24 MP, invalid file), compare, save, move,
delete and restart persistence: see `docs/PHASE_2_CORE_EXPANSION.md` §7.

QA review (same day): 60/60 tests, 11 defects fixed and re-checked on the emulator, open items in
`docs/PHASE_2_CORE_EXPANSION.md` §8.

## 4. Requirements for a physical phone (🟡)

- Install `Berwarna.apk` on an arm64 phone; repeat the install flow on real Wi-Fi.
- Real inference latency and memory use (record phone model, RAM, seconds per scan).
- Object recognition and color accuracy on real objects in different light.
- Tap-to-move ROI under real photos; EXIF orientation from a real camera.
- Backgrounding during download (Android may stop the process; resume should still work).
- Low-RAM phones (< 4 GB): warning shown, failure handled with "Coba lagi"/basic scan.
- Indonesian TTS voice, TalkBack, large fonts (unchanged from v0.1, still unverified).

## 5. Not tested

- Checksum mismatch on device (logic is implemented and simple; not triggered for real).
- "No space" path on device (needs a nearly full phone).
- Reinstall (= remove + install, both parts tested separately).

---

## Appendix: v0.1 laptop-server results (still valid for `backend/`)

- Backend pytest 57 passed; live Ollama `qwen3-vl:2b` inference 7.5–18 s on this CPU (needed an
  assistant `{` pre-fill because that tag is the thinking variant).
- LAN end-to-end scan 0.02 s, explain 18 s; fallback verified with a missing model.
- v0.1 APK (37.6 MB) talked to the laptop over HTTP; superseded by v0.2.
