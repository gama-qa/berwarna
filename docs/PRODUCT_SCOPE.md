# Product scope — Berwarna prototype

**Problem.** People with color vision deficiency (CVD) often aren't sure of the colors of
everyday objects: clothes, shoes, furniture, packaging, accessories, electronics. That makes
independent choices harder. Berwarna supports **SDG 10 — Reduced Inequalities** by making color
information accessible.

**Prototype goal.** Deliver a working, demonstrable standalone Android app (APK) that runs
entirely on the phone and works offline after a one-time, in-app AI model download. No cloud
inference and no paid APIs. (v0.1 used a laptop server with Ollama; that is no longer required.)

## In scope (P0)

- Splash screen, onboarding, and the screening introduction.
- A **labelled demonstration** screening with manual profile selection: protan, deutan, tritan,
  no known CVD, or unknown. The user can skip it.
- Profile result, persisted in AsyncStorage and changeable later.
- **AI Model Setup** after the profile step: model name, real download size, free storage,
  offline and privacy information, Wi-Fi advice, explicit consent, "Lewati untuk sekarang".
- An install manager with real byte progress, pause/resume/cancel, checksum verification,
  runtime initialization and a multimodal self-test before "AI siap digunakan."
- A dashboard with the scan CTA "Pindai Warna", the profile, how-it-works steps, recent scans,
  and the on-device AI status; Settings with the "AI di Perangkat" section.
- A camera scanner with a target box, torch, capture, retake, and tap-to-move region selection.
- A deterministic on-device Color Engine that returns the color name, HEX, family and quality
  warnings, with or without the AI and without internet.
- An on-device Qwen3-VL 2B Instruct explanation personalized to the user's profile, with a deterministic,
  labelled fallback.
- A result screen where the color name is the most prominent element, with text-to-speech in
  Indonesian.

## In scope (P1, done if time allows)

- Local scan history (metadata only) with a "clear history" action.

## Out of scope

- Authentication, cloud deployment, remote databases, model training, and real-time continuous
  inference.
- Clinical screening. The demonstration doesn't diagnose anyone, and the app shows this
  disclaimer verbatim:

  > Tes ini merupakan simulasi skrining awal dan bukan diagnosis medis. Untuk mengetahui kondisi
  > penglihatan warna secara akurat, konsultasikan dengan tenaga kesehatan profesional.

- Guaranteeing true physical color. Camera color depends on lighting, white balance, and the
  phone's image processing. The app says so on every result.

## Accessibility principles

- Never rely on color alone. Every state has text and an icon.
- WCAG AA contrast: #171717 on #F7F7F4 and #626262 on #F7F7F4 both pass.
- Touch targets are 48 dp or larger, font scaling is supported, and interactive elements have
  `accessibilityLabel`s.
- Live regions announce results to TalkBack.
