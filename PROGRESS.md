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
