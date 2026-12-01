# Berwarna — engineering notes for Claude

Berwarna is an Android-first accessibility prototype that helps people with color vision deficiency
identify the color of everyday objects (SDG 10). The Product Owner has limited programming experience;
Claude owns technical decisions, implementation, testing and docs.

Since v0.2 the app is **standalone and fully offline**: Color Engine and AI both run on the phone.
The FastAPI backend is no longer a runtime dependency; it remains as the reference implementation
and parity oracle for the Color Engine.

## Non-negotiable constraints
- All AI runs on the device: llama.rn (llama.cpp) + Qwen3-VL 2B Instruct GGUF (Q4_K_M) with its
  Q8_0 vision projector, pinned to a Hugging Face revision with SHA-256 checks (`mobile/constants/model.ts`).
  No paid/cloud AI APIs. The only network use is the user-approved model download.
- Model files are never bundled in the APK and never committed (`*.gguf` is gitignored).
- No auth, no cloud deployment, no Supabase/Firebase/remote DB. AsyncStorage + local JSON only.
- No model training or fine-tuning. Free and open-source dependencies only.
- All user-facing text in natural Indonesian.
- Color identification must keep working without the model and without internet (deterministic fallback).
- The Color Engine is the source of truth for the measured color: `mobile/services/colorEngine.ts`
  (port of `backend/color_engine.py`, parity-tested). The AI only names the object and explains; it
  must never override the measured color. Output whose explanation doesn't mention the measured
  color is rejected (`services/explainText.ts`).
- Fallback text must be labelled as a template, never presented as AI output.
- The model is "ready" only after load + vision projector init + a real multimodal self-test.
  Never show fabricated download progress; progress is bytes on disk.
- Screening is a labelled demonstration. Never classify users from it, never claim clinical accuracy.
  The disclaimer text in `mobile/constants/profiles.ts` is required verbatim.
- No fabricated confidence percentages; use quality levels `good | uncertain | poor`.
- Do not store captured images permanently. History stores metadata only. Resized AI copies are deleted.
- Deleting the model must not touch profile or history.
- Reuse model files instead of re-downloading (auto-detect, "Pasang dari file di ponsel", keep data on
  uninstall); imported files pass the same pinned SHA-256 check as downloads.
- Speed: keep static prompt text in `SYSTEM_PROMPT` (KV-cached prefix); per-scan text stays short.
  Gemma 4 E2B was benchmarked and rejected (~2x slower than Qwen3-VL 2B); measure before switching models.
- Never report mocked AI responses as real inference. Emulator results must be labelled as emulator.

## Layout
- `mobile/` Expo SDK 58 + Expo Router (routes in `mobile/app/`), TypeScript strict, custom native build.
  - `services/colorEngine.ts` Color Engine · `services/scan.ts` scan pipeline
  - `services/localAi.ts` llama.rn inference · `services/modelManager.ts` install state machine
  - `services/explainText.ts` prompt, validation, fallback templates
  - `modules/berwarna-native/` local Expo module (Kotlin): resumable downloads, SHA-256, storage,
    device info, memory pressure, image decoding to sRGB pixels
  - `tests/` Node unit tests incl. Python parity fixtures (`tests/fixtures/parity`)
- `backend/` FastAPI reference (Color Engine, Ollama AI engine), `colors.json` palette (62 colors; the
  mobile copy `mobile/constants/colors.json` must stay identical — a test checks it).
  `backend/tools/export_parity_fixtures.py` regenerates the parity fixtures.
- `docs/` product scope, architecture, API spec (legacy backend), test report. `PROGRESS.md` tracks phases.

## UI (v2 Phase 1, `docs/PHASE_1_UI_UX_REVAMP.md`)
- All colors, spacing, radius and type come from `mobile/constants/theme.ts`. Don't hard-code new
  colors. Text on yellow (`primary`) is always `ink`. State is never shown by color alone (icon + text).
- Fonts: `fontFamily: 'Manrope' | 'Inter'` + `fontWeight`. They are native Android font families
  from the `expo-font` plugin in `app.json` (TTFs in `assets/fonts`), so changing them needs a
  native rebuild. Use `type.*` styles rather than raw `fontWeight`.
- Tabs live in `app/(tabs)/` (home, history, settings = "Profil") with `components/TabBar.tsx`.
  "Pindai" pushes `/scanner` on the root stack. Full-screen flows stay on the root stack.
- The scanner guide is drawn on the same `box` that `boxToRoi` maps; never size it separately.
- Illustrations are compositions rendered from `docs/design/illustrations.html` (headless Chrome → WebP).

## Commands (Windows, PowerShell)
- Mobile tests: `cd mobile; npm test` · typecheck: `npm run typecheck`
- APK (phones): `cd mobile; powershell -ExecutionPolicy Bypass -File .\build-apk.ps1` -> `..\Berwarna.apk`
- APK (x86_64 emulator): add `-Archs x86_64` -> `..\Berwarna-x86_64.apk`
- The app cannot run in Expo Go any more (native llama.rn + local module). Use the APK or `npx expo run:android`.
- Backend reference tests: `cd backend; .\.venv\Scripts\python -m pytest`
- Add Expo packages with `npx expo install <pkg>` (SDK-compatible versions), never plain npm install.

## Commands (macOS dev machine, zsh)
- `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk`
- Run on emulator/phone: `cd mobile && npx expo run:android` (arm64 AVD `Berwarna_API36`; Metro on 8081).
- Model files for dev live in `~/BerwarnaModels` (outside the repo); `mobile/push-model.sh` copies them to
  the device's Download folder for "Pasang dari file di ponsel". Install updates with `adb install -r`
  (never uninstall without "Keep app data") so the model stays.
- Emulator camera captures are black: judge AI recognition quality on a phone only.

## Build notes
- Windows 260-char path limit: `build-apk.ps1` builds from a mirror in `%USERPROFILE%\bwb` and
  `plugins/withCmakeObjectPathMax.js` sets `CMAKE_OBJECT_PATH_MAX=255`. Don't remove either.
- npm blocks install scripts by default here; `llama.rn` is approved in package.json `allowScripts`
  (its postinstall downloads SHA-verified prebuilt native libs from the official GitHub release).
- `react-dom` is pinned to exactly the React version Expo SDK 58 uses (19.3.0).

## Expo SDK 58 notes (verified against docs, Dec 2026)
- Image manipulation: `ImageManipulator.manipulate(uri).resize(...).renderAsync()` then `saveAsync(...)`.
- `useCameraPermissions()` returns a tuple; wait for `onCameraReady` before `takePictureAsync`.
- `Stack` no longer accepts `initialRouteName`; route files use `useRouter()`.

Keep `PROGRESS.md` and `docs/` in sync with the code after each phase.
