# Progress

Legend:

- ✅ done and verified on this machine (emulator where noted).
- 🟡 implemented, needs phone testing.
- ⬜ not started.

| Phase | Status | Notes |
|---|---|---|
| 0. Environment validation | ✅ | Windows 11, Node 24, Python 3.12, Android SDK, emulator with WHPX. |
| 1. Color Engine and backend (v0.1) | ✅ | Python reference: 62 colors, CIEDE2000, ROI, quality levels. 57 tests. |
| 2. Local AI via Ollama (v0.1) | ✅ | Superseded by phase 8; kept as reference. |
| 3–5. Mobile app (v0.1) | ✅ / 🟡 | Onboarding, screening demo, profile, scanner, result, TTS, history. |
| 6. Testing and handover (v0.1) | ✅ | |
| 7. Standalone APK (v0.1, laptop server) | ✅ | Superseded. |
| 8a. Git checkpoint | ✅ | Commit `57e16fc`, tag `checkpoint-pre-ondevice`. |
| 8b. Compatibility check | ✅ | llama.rn 0.12.9 bundles llama.cpp with `qwen3vl` + `qwen3vl_merger`; New Arch (RN 0.88). HF files, sizes, SHA-256 and revision verified; HF CDN supports Range. |
| 8c. On-device Color Engine | ✅ | TypeScript port, **exact parity** with Python on 18 fixtures. |
| 8d. Native module | ✅ | Kotlin: resumable streaming download, SHA-256, storage/RAM, memory pressure, sRGB decode. |
| 8e. Model install flow | ✅ (emulator) | Setup screen after profile, consent, byte progress, pause/resume, auto-resume after network loss, resume after app kill, checksum, init + self-test, "AI siap digunakan." |
| 8f. On-device inference | ✅ (emulator) / 🟡 | Real multimodal inference in airplane mode on the emulator. Phone latency and real-photo quality not yet measured. |
| 8g. Settings "AI di Perangkat" | ✅ (emulator) | Status, size, storage, offline readiness; install/pause/resume/retry/reinstall/remove with confirmation. Removal keeps profile and history. |
| 8h. Standalone arm64 APK | ✅ / 🟡 | `Berwarna.apk`, 117.2 MB (with illustrations), no model inside. Not yet installed on a phone. |
| 8j. Reuse model files | ✅ (emulator) | Auto-detect complete files without saved state (verify + init, no download); "Pasang dari file di ponsel" (system picker, copy + SHA-256 in one pass, 44 s for 1.55 GB on the emulator); `hasFragileUserData` → "Keep app data" on uninstall, verified: uninstall with keep → reinstall → "Siap digunakan" at once; files of previous models are deleted; `push-model.sh` for Mac/Linux. |
| 8k. Inference speed | ✅ (emulator) / 🟡 | Gemma 4 E2B tested and rejected (~2× slower than Qwen3-VL 2B, 3.4 GB). Qwen: 384 px / ≤128 image tokens, static prompt in cached system prompt (590 → 219 prompt tokens per scan), grammar-enforced nulls + measured color in explanation (~145 → ~50 answer tokens, 0/3 rejected vs 1/3), background preload, no release on UI_HIDDEN. Emulator: 32–43 s → 21 s per scan after the first. |
| 8i. Illustrations | ✅ | `opening page` → onboarding; `panduan kamera` → home "Cara kerja" + camera-permission screen; `contoh hasil deteksi` → home "Contoh hasil" (until the first saved scan) + empty history. Bundled as 768 px WebP copies in `mobile/assets/illustrations/` (~100 KB each); the original PNGs stay in `mobile/assets/`. |

| v2 Phase 1. UI/UX revamp | ✅ (emulator) / 🟡 | Branch `feature/phase-1-ui-ux-revamp`. Design system (Manrope/Inter bundled, yellow/ink/canvas tokens), new splash, 3-slide onboarding, home with scanner hero, floating tab bar (Beranda · Pindai · Riwayat · Profil), restyled scanner and result. Logic and data unchanged. See `docs/PHASE_1_UI_UX_REVAMP.md`. TalkBack and phone checks still open. |
| v2 Phase 3a. My Color DNA | ✅ (emulator) / 🟡 | Only this Phase 3 feature so far. User-reported difficult color pairs (`berwarna.dna.v1`, palette colors, A/B normalized, no duplicates), manual add/edit/remove in Profil → My Color DNA, optional skippable feedback after a comparison, "Sering tertukar…" link on scan results, deterministic "Catatan pribadimu" statement, relevant pairs (exact color id, max 2) added to the Qwen prompt, switch to turn personal notes off, clear all (profile, history, library untouched). No scores or inferred severity. 8 new tests plus prompt/schema assertions (68 total). Phone and TalkBack checks open. |
| v2 Phase 3D. Live color regions (no object detector) | 🟡 phone: works, 5-min soak done | Branch `feature/phase-3d-multi-object`, v0.6.2. **PO decision 2026-12-02: no ML detector** (ML Kit = non-FOSS + needs a new Nitro/Kotlin bridge; TFLite/EfficientDet needs a bundled .tflite and could not be downloaded). So: no object detection, no categories, no detector tracking IDs, and the UI never says "objek". "Wilayah warna" toggle in Live Scan: 32-column YUV grid over the view (view orientation via CameraX affine map) → Lab union-find regions (≤3, ≥2.5% of the view) → each measured by the unchanged `analyzeImage` from its own pixels (mask) → IoU tracker + per-region stabilizer, 800 ms stale. Box only for the selected region; label on a cell inside the region; accessible chip list + details; center reticle stays the fallback. 131 Node tests (22 region tests). **Measured on the user's phone (25069PTEBG, charging, static desk scene, 5 min):** frames 29–32/s, reticle 7.1–7.5/s at 6–8 ms, regions 3.0–3.2/s at 18–22 ms, flat over 5 min; app CPU ≈ 0.45–0.83 core; battery temp 39.1→40.8 °C (charging, so thermals/drain NOT representative); PSS 2.9→2.4 GB, dominated by the loaded Qwen model (swapped), Live Scan alone not isolated. Verified on device: select region, Jeda/Lanjutkan, Live↔Focus switch, background releases the camera (client 1→0) and foreground restores it, permission revoked → permission screen, Focus Scan capture + Color Engine result under CameraX 1.7.0-rc02. **Not done/verified:** real object detection (by decision), 10-min run, off-charger thermal/battery, torch, TalkBack, moving camera/objects, partial occlusion, sub-colors inside one region, save/freeze from Live, segmentation thresholds beyond one desk scene (8 / 15 / lightness 0.4 are unvalidated). |
| v2 Phase 3C. Live Scan (real-time color) | 🟡 phone: preview + analysis confirmed, accuracy not yet | Branch `feature/phase-3c-live-scanner`, v0.5.1. New route `live` (Live Scan / Focus Scan switch on both scanners). Vision Camera 5.2.5 frame output (YUV) → worklet samples a 24×24 patch under the reticle (rect mapped through CameraX sensor→buffer matrix, BT.601, limited/full range from `Frame.pixelFormat`) → existing `analyzeImage` → stabilizer (2 to acquire, 3 to switch, median swatch, 1.2 s stale, poor clears) → reticle label, Jeda/Lanjutkan, Bacakan, senter. ~8 Hz, adaptive 125–500 ms. No capture, no AI, no network. 109 Node tests (23 new + Python parity on 14 live patches, identical). **On the user's phone (25069PTEBG, 2026-12-02):** camera opens, status "Langsung", analysis runs and correctly reported a mixed-color reticle; first APK failed ("Kamera tidak dapat dibuka") because a transient `setTorchMode('off')` rejection unmounted the camera (fixed in 0.5.1). Later phone checks (see Phase 3D row): reticle named the wooden desk "Cokelat muda #AF8C73" (swatch visually matches), ~30 fps frames / 7.4 reticle updates/s, Jeda, mode switch, background/foreground, permission screen, Focus Scan under CameraX 1.7.0-rc02 all OK. **Still not verified:** accuracy against a known color card, label stability while moving, torch, TalkBack. Windows build needed `gradle-short-cxx.init.gradle` (CMake dirs moved to `C:\cx`). |
| v2 Phase 3A+3B. Profile outcomes + Personal Color Memory | 🟡 (Node tests only) | Screening now evaluates deterministically (`evaluateScreening`): all 5 pairs "berbeda" → *tidak ada indikasi pada simulasi ini*, otherwise *belum bisa menentukan*; never a type (demo material cannot support it, see doc §11). Result screen: Gunakan hasil ini / Ubah profil / Ulangi tes / Lanjut tanpa profil. Profile string key unchanged; provenance in new `berwarna.profilemeta.v1` (legacy profiles read as manual, no migration). `services/personalMemory.ts` (pure) + `personalContext.ts` (`getPersonalMemory`, `getAiContext`); scan result now gets profile + relevant DNA partners from it. System prompt got 4 personalization guardrails. 85 tests pass (17 new). Typecheck: only 4 pre-existing missing-package errors. Real Qwen inference, TalkBack and restart persistence on a device NOT run. |
| v2 Phase 3 (revised): Personalized Live Vision | 🟡 analysis only | Scope changed: My Color DNA (3a) stays; Decision Assistant, Smart Color Match and Contextual AI Follow-up are postponed. Feasibility report: `docs/PHASE_3_PERSONALIZED_LIVE_VISION.md` (no app code changed, nothing built). Roadmap below. |
| Workflow docs | ✅ | `CLAUDE.md` now has a short token-efficient workflow section; phase-specific rules moved into the phase docs ("Rules for future changes"). No app code changed. |
| v0.3.0 branding + APK | ✅ (emulator) | App icon (`app-icon.png`, adaptive + themed) and logo (`logo-in-app.png`) replace the placeholders. `Berwarna.apk` 118 MB, arm64, release build, same signing key as before. Verified on the emulator in release mode, over the old data. Not yet on a phone. |
| v2 Phase 2. Core expansion | ✅ (emulator) / 🟡 | Branch `feature/phase-2-core-expansion`. Color Compare (CIEDE2000, deterministic), Koleksi tab (collections, saved objects with thumbnails, Riwayat kept inside), gallery inspector (system photo picker, letterboxed ROI, EXIF), save/edit/move/delete. QA review fixed 11 defects; 60 tests. See `docs/PHASE_2_CORE_EXPANSION.md` §8. Not signed off until phone and TalkBack checks pass. |

## Roadmap: Phase 3 revised (details, risks and test matrix in `docs/PHASE_3_PERSONALIZED_LIVE_VISION.md`)

Capture scanner stays untouched as fallback and as the authoritative measurement. Steps are gated in order.

| Step | Feature | Status | Gate |
|---|---|---|---|
| 3.0 | Phone baseline with the current APK (Qwen latency, RAM, capture scanner) | ⬜ | numbers in TEST_REPORT |
| 3.1 | Screening evaluation + honest profile outcomes (`no_indication` / `inconclusive`; **no** protan/deutan/tritan classification possible with the demo material). "Pemetaan kesulitan warna" (per-axis zones) stays a later option | 🟡 code + Node tests done; phone/TalkBack open | tests, TalkBack |
| 3.2 | Persistent Personal Color Memory: one shared read-only view over profile + provenance + My Color DNA; Qwen request reads it; local accessor for the live scanner. Matching to saved objects / recent colors not started | 🟡 code + Node tests done; real Qwen run open | tests, no image stored |
| 3.3 | Live spike: Vision Camera v5 + worklets, YUV patch → Color Engine; CameraX 1.6.0 vs 1.7.0-rc02 clash, 16 KB pages, fps, live-vs-still ΔE | 🟡 works on the phone; fps, live-vs-still ΔE, 16 KB, Focus Scan regression under CameraX 1.7.0-rc02 not measured | go/no-go on Vision Camera |
| 3.4 | Real-time Color Scanner (new `live` route, labelled "perkiraan", auto-fallback to capture) | 🟡 built (v0.5.1); phone test matrix open | phone test matrix |
| 3.5 | Multi-color regions (deterministic Lab clustering + Color Engine) | 🟡 built as the Phase 3D "Wilayah warna" (v0.6.2); colour-card ΔE not done | colour-card ΔE |
| 3.6 | Multi-object detection (fast-tflite; COCO lacks clothing → benchmark first) | ⛔ not adopted (PO decision 2026-12-02: no ML detector) | would need an explicit decision on a bundled .tflite |
| 3.7 | Personalized Color Highlighting (DNA pairs + vision map; never color alone) | ⬜ | a11y review |
| 3.8 | Qwen Live Context Intelligence (on-demand, one in flight, cancellable) | ⬜ | latency + memory on phones |

Open decisions for the Product Owner: (a) allow a bundled ~5 MB `.tflite` despite "no model files in the APK"
(written for the 1.5 GB Qwen); (b) accept the "Pemetaan kesulitan warna" reframing instead of a type test.

## Known gaps / next steps

- [ ] **Run on a physical arm64 phone** (checklist in `docs/TEST_REPORT.md` §4): real latency,
  memory, real-photo recognition, backgrounding during download.
- [ ] Emulator camera still-capture returns black frames, so real-photo color/object recognition
  is only verifiable on a phone.
- [ ] Optional: remove unused template permissions (`SYSTEM_ALERT_WINDOW`, legacy storage) with
  `android.blockedPermissions`, then re-test the camera flow.
- [ ] Optional: a foreground service so downloads survive the app being backgrounded for long.
- [ ] Optional: GPU (OpenCL) offload on Adreno phones after CPU baseline is measured.
- [ ] `expo lint` still not set up.
