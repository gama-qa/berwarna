# Berwarna — engineering notes for Claude

Berwarna is an Android-first accessibility prototype that helps people with color vision deficiency
identify the color of everyday objects (SDG 10). The Product Owner has limited programming experience;
Claude owns technical decisions, implementation, testing and docs.

Since v0.2 the app is **standalone and fully offline**: Color Engine and AI both run on the phone.
The FastAPI backend is no longer a runtime dependency; it remains as the reference implementation
and parity oracle for the Color Engine.

## Development workflow (token-efficient; never at the cost of correctness, accessibility or security)
- Follow Ponytail Full mode. Reuse existing implementations before adding abstractions; no unrelated refactoring.
- Read only files relevant to the task. Search for the symbol first (`grep`), then read just that range. Don't rescan
  the repo, and don't re-read docs that haven't changed this session.
- Edit with targeted edits, not full-file rewrites. Don't install dependencies unless needed (`npx expo install`).
- No subagents or parallel agents unless the task truly needs them.
- Run the targeted test while implementing; run `npm test`, `npm run typecheck` and `npx expo-doctor` at feature milestones.
- Keep terminal and build output short (`| tail`, `grep` for errors), but never hide an actionable error.
- Preserve existing functionality and stored data. Never clear AsyncStorage or uninstall the app to "simplify" a test.
- Update `PROGRESS.md` with a one-line status per feature. Final replies are concise and don't restate the request.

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
- Do not store captured images permanently, except a thumbnail when the user explicitly taps "Simpan ke koleksi"
  (app-private `files/objects`, deleted with the object). History stores metadata only. Resized AI copies are deleted.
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

## Phase rules (details live in the phase docs; read them only when touching that area)
- UI, fonts, tabs, branding, illustrations: `docs/PHASE_1_UI_UX_REVAMP.md` → "Rules for future changes".
  Core: all styling comes from `mobile/constants/theme.ts`; state is never color alone; the scanner guide uses the same `box` as `boxToRoi`.
- Compare, Koleksi, gallery inspector: `docs/PHASE_2_CORE_EXPANSION.md` → "Rules for future changes".
  Core: comparison is deterministic (no AI); saved measurements are immutable; library writes keep a recovery copy.
- Phase 3 revised (live scanner, vision profiling, memory, highlighting): `docs/PHASE_3_PERSONALIZED_LIVE_VISION.md` §10. Core: never output a CVD type/severity; live colors are "perkiraan", capture pipeline is authoritative; capture scanner stays as fallback.
- Scanners (Phase 3I.4): the user-facing Live Scan is GONE. **Pindai Objek** (`app/object-scan.tsx` -> `app/object-result.tsx`, `services/objectColor.ts|objectScan.ts`) is the default entry: ONE capture per tap, ONE Qwen request through `aiSource.runCompletion`, no continuous frames or inference. Qwen is the semantic interpreter of the object and its main color; the Color Engine only supplies supporting regions and a pixel check (a color that is not in the photo is dropped or flagged). A measured region is never shown as the object's color, a desk under the guide is not evidence about the object, and estimated object colors never enter Color Compare. **Pindai Presisi** (`app/scanner.tsx`) keeps measuring a chosen area. The Live Scan *services* below are kept as reusable measurement utilities; there is no live route.
- Former Live Scan (screen `app/live.tsx` removed in 3I.4; services `services/liveFrame.ts|liveScan.ts|liveRegions.ts`; details `docs/PHASE_3_PERSONALIZED_LIVE_VISION.md` §12-13): frames are sampled in the Vision Camera worklet and measured by the unchanged Color Engine; live values are "perkiraan"; there is NO object detector (PO decision), so call results "wilayah warna", never "objek"; no frames are stored; Focus Scan stays reachable; the live AI insight (§15) runs on the phone from ONE snapshot per tap, measures the scene from that snapshot, and never lets model text replace a measured color; keep `LIVE_PERF_LOG` false in releases. Personal guidance (`services/personalGuidance.ts`, §14): deterministic, never changes measured colors, reported pairs (My Color DNA) outrank the qualified profile note, uncertain readings are never highlighted, and its on/off switch is the existing personalization flag (no second setting).
- Measurement quality (`colorEngine.ts` / `backend/color_engine.py`, same algorithm, change both; Phase 3I.2 doc): `poor` means "no dominant color in the target" only. Dark or fully clipped pixels are `uncertain`, never `poor` (a black or white object must still be named); a saturated channel at 255 is not glare; the measured color is always a color present in the target, never an average of two. Changing quality rules means re-exporting the parity fixtures from the Python oracle (`tools/export_parity_fixtures`, `tools/export_live_patch_fixtures`) and running `tests/color_accuracy` before/after (`compare-3i2.ts`); never edit the 3I.1 baseline or its expected values.
- Surface estimate (`services/colorIdentity.ts`, `colorSemantic.ts`; Phase 3I.3 doc): the observed measurement and the estimate are separate things and are labelled so ("Warna terukur" vs "Perkiraan warna benda"; an estimated HEX is never shown as measured). Only Focus Scan camera photos get an estimate, never the gallery/Inspector or Compare. No gray-world, white balance or brightness boost. Qwen may only pick among supplied candidates and stays off (`SEMANTIC_SELECTION_ENABLED`) until a held-out run on the real model shows helped > worsened.
- AI source: every model call goes through `services/aiSource.ts` (`runCompletion`): laptop `POST /v1/ai/complete` first, phone model second, otherwise a labelled template. Never call `localAi` directly from screens. Color measurement never depends on it.
- My Color DNA (`services/colorDna.ts` rules, `services/dna.ts` storage): only user-confirmed pairs; never infer severity or diagnose; context sent to Qwen is limited to pairs for the measured color's exact palette id.

## Commands (Windows, PowerShell)
- Mobile tests: `cd mobile; npm test` · typecheck: `npm run typecheck`
- APK (phones): `cd mobile; powershell -ExecutionPolicy Bypass -File .\build-apk.ps1` -> `..\Berwarna.apk`
- APK (x86_64 emulator): add `-Archs x86_64` -> `..\Berwarna-x86_64.apk`
- The app cannot run in Expo Go any more (native llama.rn + local module). Use the APK or `npx expo run:android`.
- Backend reference tests: `cd backend; .\.venv\Scripts\python -m pytest`
- Add Expo packages with `npx expo install <pkg>` (SDK-compatible versions), never plain npm install.

## Commands (macOS dev machine, zsh)
- Release APK: see README "Build the APK on a Mac" (bump `version`/`android.versionCode` in `app.json` first).
- `export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ANDROID_HOME=~/Library/Android/sdk`
- Run on emulator/phone: `cd mobile && npx expo run:android` (arm64 AVD `Berwarna_API36`; Metro on 8081).
- Model files for dev live in `~/BerwarnaModels` (outside the repo); `mobile/push-model.sh` copies them to
  the device's Download folder for "Pasang dari file di ponsel". Install updates with `adb install -r`
  (never uninstall without "Keep app data") so the model stays.
- Emulator camera captures are black: judge AI recognition quality on a phone only.

## Build notes
- Windows 260-char path limit (`mobile/gradle-short-cxx.init.gradle`, passed by `build-apk.ps1`, also moves CMake build dirs to `C:\cx`; the Nitro libraries fail without it): `build-apk.ps1` builds from a mirror in `%USERPROFILE%\bwb` and
  `plugins/withCmakeObjectPathMax.js` sets `CMAKE_OBJECT_PATH_MAX=255`. Don't remove either.
- npm blocks install scripts by default here; `llama.rn` is approved in package.json `allowScripts`
  (its postinstall downloads SHA-verified prebuilt native libs from the official GitHub release).
- `react-dom` is pinned to exactly the React version Expo SDK 58 uses (19.3.0).

## Expo SDK 58 notes (verified against docs, Dec 2026)
- Image manipulation: `ImageManipulator.manipulate(uri).resize(...).renderAsync()` then `saveAsync(...)`.
- `useCameraPermissions()` returns a tuple; wait for `onCameraReady` before `takePictureAsync`.
- `Stack` no longer accepts `initialRouteName`; route files use `useRouter()`.

Keep `PROGRESS.md` and `docs/` in sync with the code after each phase.
