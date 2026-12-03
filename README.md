# Berwarna

Berwarna is an Android prototype that helps people with color vision deficiency identify the
colors of everyday objects (SDG 10).

- The deterministic **Color Engine** runs offline on the phone (TypeScript, parity-tested against the
  original Python engine);
- Qwen runs on a Berwarna server on the laptop by default. The phone can use **Qwen3-VL 2B Instruct**
  through **llama.rn** (llama.cpp) as a backup. Installing that model requires a separate download (~1.55 GB).

What it does: identify the color of an object with the camera or from a photo/screenshot, compare
two colors (CIEDE2000, no AI needed), and keep a personal collection of saved objects with their
measured colors to compare against later.

Basic scanning, gallery inspection, comparison, and collections run independently of the laptop.
Berwarna uses no cloud AI, paid APIs, accounts, or analytics. The app’s interface is in Indonesian.

## AI on the laptop (default)

The app sends photos for AI explanations to this laptop, over the same Wi-Fi, never to the internet.

```bash
ollama pull qwen3.5:4b                 # once; any Ollama vision model works (OLLAMA_MODEL)
backend/run-laptop-server.sh           # prints the address, e.g. http://192.168.1.7:8000
```

First time only: `cd backend && uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python -r requirements.txt`
(the backend needs Python 3.10+). Use **Profil → Koneksi AI → Periksa koneksi** to check the server and model.
If the address changes, use **Pengaturan demo → Ubah alamat server** on the connection screen. That section is
available in development builds and release builds bundled with `EXPO_PUBLIC_BERWARNA_DEMO=1`.
macOS may ask to allow incoming connections for Python. If the laptop cannot be reached and the phone has no AI,
Berwarna can offer the on-device AI download.

## Install on a phone

1. Build the current APK using the steps below and copy it to the phone. The checked-in APKs are earlier builds.
2. Open the APK on the phone and allow "install unknown apps" when asked. With USB debugging on,
   `adb install -r <path-to-apk>` also works.
3. In the current build, open Berwarna and follow the introduction, optional name and avatar setup, then the
   optional color-vision screening. Edit your name and avatar any time from **Profil → Edit profil**.
   Install the optional phone model from **Profil → Koneksi AI → AI di ponsel**. See the
   [Phase 3H implementation notes](docs/PHASE_3H_PERSONAL_PROFILE.md).

Phone requirements:

- Android, 64-bit ARM (arm64-v8a): practically every phone from about 2017 on.
- About **2 GB free storage** (1.55 GB model + 300 MB headroom) for the AI.
- **4 GB RAM or more is recommended** for the AI. With less, the app warns before installing; the
  basic color scan works on any phone.

## Run on a Mac (development)

Needs Node.js 24 and Android Studio (SDK; its bundled JDK is used).

```bash
cd mobile
npm install
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME=~/Library/Android/sdk
npx expo run:android            # builds, installs on the running emulator/phone, uses Metro
./push-model.sh                 # optional: copy the model from ~/BerwarnaModels to the device
```

An arm64 emulator (e.g. a Pixel AVD with the "Google APIs ARM 64 v8a" Android 36 image, 6 GB RAM,
12 GB storage) runs the same arm64 build as phones. The emulator camera returns black frames, so
judge recognition quality on a phone.

## Build the APK on a Mac

```bash
cd mobile
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk
npx expo prebuild -p android --clean --no-install
cd android && ./gradlew assembleRelease      # -> app/build/outputs/apk/release/app-release.apk
cp app/build/outputs/apk/release/app-release.apk ../../Berwarna.apk
```

arm64 only, no Metro needed. It is signed with the template's debug key, so it installs over earlier
builds from the Windows script without uninstalling (same certificate, SHA-256 `fac61745…`).
To include the laptop address editor, run the Gradle command as `EXPO_PUBLIC_BERWARNA_DEMO=1 ./gradlew assembleRelease`.

## Build the APK yourself (Windows)

Needs Node.js 24, Android Studio (SDK + its bundled JDK). No Expo account or cloud build.

```powershell
cd mobile
npm install
powershell -ExecutionPolicy Bypass -File .\build-apk.ps1               # phones  -> ..\Berwarna.apk
powershell -ExecutionPolicy Bypass -File .\build-apk.ps1 -Archs x86_64  # emulator -> ..\Berwarna-x86_64.apk
```

Notes:

- **Why a script:** the project folder path is long and the C++ parts of the build exceed
  Windows' 260-character path limit. The script mirrors `mobile\` to `%USERPROFILE%\bwb`,
  regenerates the native project there (`expo prebuild --clean`), builds, and copies the APK back.
  The plugin `plugins/withCmakeObjectPathMax.js` handles one library whose paths are too long even
  from there.
- First build ≈ 30 min (Gradle and Android libraries download), later builds ≈ 4–7 min.
- `npm install` runs llama.rn's install script (approved in `package.json` → `allowScripts`),
  which downloads its prebuilt native libraries from the official llama.rn GitHub release and
  checks their SHA-256.
- The APK is signed with the debug key from the Expo template: fine for demos and sideloading,
  not for the Play Store.
- The app no longer runs in **Expo Go** (it contains native code: llama.rn and a local module).
  `npx expo start` → web is not supported either.

## Tests

```powershell
cd mobile
npm test              # Color Engine parity with Python (18 fixtures) + prompt/validation/fallback
npm run typecheck     # TypeScript strict (app + tests)

cd ..\backend         # reference implementation (no longer used by the app)
.\.venv\Scripts\python -m pytest
.\.venv\Scripts\python -m tools.export_parity_fixtures   # regenerate parity fixtures
```

Actual results, including the emulator run of the full install and on-device inference, are in
[docs/TEST_REPORT.md](docs/TEST_REPORT.md).

## How the AI model is installed

| | |
|---|---|
| Source | `huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF`, pinned revision `52d6c8ff…` |
| Files | `Qwen3VL-2B-Instruct-Q4_K_M.gguf` (1,107,409,952 B) + `mmproj-Qwen3VL-2B-Instruct-Q8_0.gguf` (445,053,216 B) |
| Integrity | SHA-256 of each file checked before use (downloaded or imported) |
| Location | app-private storage (`files/models`) |
| Progress | real bytes on disk; pause, resume, cancel; resumes after network loss or app restart |
| Ready when | model + vision projector loaded **and** a real image self-test answered |

Removing the AI (**Profil tab → AI di perangkat → Hapus AI**) deletes only the model files;
profile and scan history stay.

### Not downloading the model again

- **Updating the app** (installing a new APK over the old one, `adb install -r`, or
  `npx expo run:android`) keeps the model. Don't uninstall first.
- **Uninstalling:** Android shows **"Keep … of app data"** (the app sets
  `android:hasFragileUserData`). Tick it and the next install finds the model and is ready at once.
- **Files on the phone:** if the app sees complete model files without a saved state, it checks
  them (SHA-256) and prepares them automatically, with no download.
- **"Pasang dari file di ponsel"** (setup screen and Pengaturan): pick the two `.gguf` files from
  the phone's storage (e.g. Download). They are copied into the app and SHA-256-checked; no
  internet needed. Keep them in Download and a reinstall never needs the 1.55 GB download.
- From a Mac/Linux computer, `mobile/push-model.sh` copies the files (default folder
  `~/BerwarnaModels`) to the connected phone's or emulator's Download folder and verifies them.

When the pinned model changes, files of the previous model are deleted automatically.

### Speed

Measured on the emulator (Apple M4 host, 2 inference threads, CPU only; emulator numbers, not
phone numbers): about **30–35 s** for the first AI explanation after the app starts and **~21 s**
for the following ones (previously 32–43 s each). What made it faster:

- the photo for the AI is 384 px / at most 128 image tokens (the color itself is measured at full
  resolution by the Color Engine);
- all static instructions are in the system prompt, which llama.cpp keeps cached between scans
  (prompt per scan: 590 → 219 tokens);
- the JSON grammar forces fields that are known in advance to `null` and requires the explanation
  to contain the measured color name (answers: ~145 → ~50 tokens, and no rejected answers);
- the model is loaded in the background when the app opens, and is no longer released when the
  app is only briefly hidden (e.g. by the file picker).

Gemma 4 E2B (the smallest Gemma with vision, 3.4 GB) was tried as a replacement and was about
2× slower on the same test, so Qwen3-VL 2B stays.

## Troubleshooting

| Problem | What to do |
|---|---|
| "Ruang penyimpanan tidak cukup" | Free about 2 GB, then tap **Periksa lagi**. |
| Download paused with "Koneksi internet terputus" | It resumes by itself when internet returns, from the last position. |
| "AI berhasil diunduh, tetapi belum bisa dijalankan" | The phone probably lacks memory. Close other apps and tap **Coba lagi** (no re-download). The color scan still works. |
| Explanation labelled "Templat otomatis" | The AI isn't installed, timed out, or gave an unusable answer. The measured color is still valid. |
| AI must be downloaded again after reinstalling | Install updates over the old app instead of uninstalling, tick "Keep app data" when uninstalling, or use **Pasang dari file di ponsel**. |
| "Kualitas gambar buruk" | Improve the lighting, avoid reflections, keep a single color inside the box. |

## Project docs

- [docs/PRODUCT_SCOPE.md](docs/PRODUCT_SCOPE.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/TEST_REPORT.md](docs/TEST_REPORT.md)
- [docs/PHASE_2_CORE_EXPANSION.md](docs/PHASE_2_CORE_EXPANSION.md) (Color Compare, Koleksi, gallery inspector, screenshots in `docs/screenshots/phase-2/`)
- [docs/PHASE_1_UI_UX_REVAMP.md](docs/PHASE_1_UI_UX_REVAMP.md) (v2 design system and redesign, screenshots in `docs/screenshots/phase-1/`)
- [docs/API_SPEC.md](docs/API_SPEC.md) (legacy laptop backend)
- [PROGRESS.md](PROGRESS.md)

Berwarna's screening is a demonstration and is **not** a medical diagnosis. Color names are
approximate, and camera colors depend on lighting.
