# Berwarna v2 — Phase 1: UI/UX revamp

Branch `feature/phase-1-ui-ux-revamp` (checkpoint commit `34b0c47` holds the pre-revamp state).
Scope: visual identity, layout, navigation and accessibility only. **No new features, no change to
the Color Engine, AI inference, model install, storage keys or persisted data.**

## 1. Audit (before)

- Expo SDK 58, RN 0.88, Expo Router 58 (flat `Stack`), TypeScript strict, custom native build.
- Screens: splash (`index`), onboarding, screening (demo), profile, model-setup, home, scanner,
  result, history, settings. Styling: `StyleSheet` + `constants/theme.ts`. Icons: Ionicons.
- Fonts: system Roboto + Noto Serif. No bottom navigation (header icons on home).
- Business logic boundaries kept untouched: `services/*` (colorEngine, scan, localAi, modelManager,
  explainText, roi, storage, session, speech), `modules/berwarna-native`, `backend/`.
- No Readly/Pinterest reference image was available in the repo or the conversation; the direction
  was taken from the written brief.

## 2. Design system (`mobile/constants/theme.ts`)

| Token | Value | Note (WCAG ratio on canvas) |
|---|---|---|
| canvas / surface | `#F4F3EF` / `#FFFFFF` | |
| ink | `#191919` | 15.8:1 |
| textSecondary / textMuted | `#595959` / `#6B6B6B` | 6.3:1 / 4.8:1 |
| primary / pressed / primaryText | `#F6C344` / `#E8B435` / `#191919` | ink on yellow 10.7:1. Grey on yellow is 4.27:1, so never used. |
| sage, lavender, sky, peach | decorative only | never the sole carrier of meaning |
| error / success | `#A82D35` / `#356749` | 6.1:1 / 5.9:1, always with icon + text |
| warningSurface | `#FBE7D8` | ink 14.7:1, error 5.7:1 |
| border | `#DADAD5` | 1.26:1, decorative divider only |

- Spacing 4·8·12·16·20·24·32·40·48·64 (`xs … huge`), screen padding 24.
- Radius: 10 small, 16 inputs, 24 cards, 28 hero, pill buttons.
- Type: **Manrope** 700/800 (display 36, hero 32, title 28, section 22, heading 18) and **Inter**
  400–700 (body 16, caption 14, label 13, button 16). Fonts are bundled in `mobile/assets/fonts`
  (SIL OFL, licences included) and linked natively by the `expo-font` config plugin as the Android
  font families `Manrope` and `Inter`, so `fontWeight` picks the face and nothing loads at runtime.
  System font scaling is on; only the wordmark and tab labels cap it at 1.3×.
- Buttons (`components/Button.tsx`): `primary` yellow, `dark` (on yellow surfaces), `secondary`,
  `ghost`, `inverse` (camera). 56 dp tall, pressed = darker + 0.98 scale, disabled = 45 % opacity
  + `accessibilityState`.

## 3. Assets

| File | What |
|---|---|
| `assets/illustrations/onboarding-everyday.webp` | Existing "opening page" drawing + translucent acrylic swatches |
| `assets/illustrations/onboarding-scan.webp` | Existing "panduan kamera" + white "Oranye" color chip |
| `assets/illustrations/onboarding-personal.webp` | Fanned translucent cards, each with a shape symbol (●▲■◆) |
| `assets/illustrations/home-hero.webp` | Existing mug + viewfinder corners + acrylic layers |
| `assets/illustrations/splash-glow.webp` | Blurred yellow/peach/lavender/sky glow for the splash |
| `assets/splash-wordmark.png` | (Replaced after Phase 2 by `logo-in-app.png`, the final logo.) |
| `assets/fonts/*.ttf` | Manrope 700/800, Inter 400/500/600/700 |

No image-generation model was used. The new images are **compositions**: the three existing flat
illustrations are layered with CSS shapes (tint + backdrop blur + edge highlight + soft shadow).
They are rendered to PNG with headless Chrome and converted to 800 px WebP (57–110 KB each). The
source is `docs/design/illustrations.html`. To re-render one, open it with `#onb1`, `#onb2`,
`#onb3`, `#hero`, `#glow` or `#wordmark` and screenshot it at 2× with a transparent background
(Chrome `--headless --default-background-color=00000000`). The flat drawings are 2D, so the
"editorial 3D" look is only approximated.

## 4. Screens

| Screen | Change |
|---|---|
| Splash (`app/index.tsx` + native) | Native splash = canvas + same wordmark at the same position (via `expo-splash-screen`); JS splash fades in the pastel glow. **Removed the old artificial 1.2 s wait.** Routing logic unchanged. |
| Onboarding | Three slides (copy from the brief), progress dots, back, "Lewati", pinned CTA, 260 ms fade (off with reduced motion). Same `berwarna.onboarded.v1` flag, so existing users never see it again. |
| Screening | Visual only: step dots, sentence-case labels, both answers given equal (secondary) styling so neither looks "correct". Plates, colors, aspect ratio, copy, disclaimer and logic untouched. |
| Profile | Option cards: selected = 2 px ink outline + filled radio + `accessibilityState`. |
| Home | Wordmark + profile chip; eyebrow + display headline; yellow scanner hero with dark "Pindai warna"; real recent scans (max 3) or an honest empty state; compact AI status row. Removed "Cara kerja" and "Contoh hasil" (scanner shows its own hint). |
| Scanner | Rounded viewport, translucent round controls, viewfinder corners + outline + center dot drawn on **exactly the same `box`** that `boxToRoi` uses (ROI maths untouched), "Menyiapkan kamera…" state, error with icon, shutter labelled "Ambil foto", review CTA "Kenali warna". |
| Result | Photo (280 dp) with the measured swatch overlapping it; big color name; quality warning (icon + text, only when not "good") placed **before** the explanation (deliberate: users must know the measurement is uncertain before they rely on it); "Penjelasan untukmu" card with the existing AI/template source tag and fallback notice; collapsible "Detail warna" (HEX, RGB, family, alternatives, quality); footer Dengarkan · Simpan · **Pindai lagi**. |
| History | Now a tab; card rows with swatch, color name, object, date, explanation, HEX. |
| Profil tab (`settings.tsx`) | Profile card + "Ubah profil", AI card (all install actions unchanged), about text. |
| Model setup | Token update only. |

## 5. Navigation

`app/(tabs)/` (Expo Router group, URLs unchanged: `/home`, `/history`, `/settings`) with a custom
floating pill bar `components/TabBar.tsx`: **Beranda · Pindai · Riwayat · Profil**. "Pindai" is
not a tab: it pushes `/scanner` on the root stack, so the bar never shows over the camera,
onboarding, screening, result or setup. Active tab = dark pill + filled icon + white label +
`selected` state. The bar is laid out below the scene (not absolutely positioned), so it cannot
cover content. Tabs keep screens mounted.

## 6. Dependency changes

- Added `expo-splash-screen` (~58.0.15, via `npx expo install`).
- Fonts were installed from `@expo-google-fonts/*` only to copy the TTFs, then uninstalled.
- No animation, styling or SVG library was added (only RN `Animated`).

## 7. QA (2026-12-02, macOS, arm64 emulator `Berwarna_API36`, **emulator only**)

| Check | Result |
|---|---|
| `npm run typecheck` | ✅ 0 errors |
| `npm test` | ✅ 39/39 |
| `npx expo-doctor` | ✅ 20/20 |
| Lint | not set up in this project (`expo lint` not configured) |
| Debug build + `adb install -r` (data kept) | ✅ existing profile, model ("Siap digunakan") and history survived the update |
| Cold start: native splash → JS splash → home | ✅ |
| Onboarding 3 slides, back, skip (via deep link; stored flag unchanged) | ✅ rendered |
| Screening intro + demo, profile select | ✅ rendered |
| Tabs: Beranda/Riwayat/Profil switch, Pindai opens scanner | ✅ |
| Scanner: permission granted, camera ready, capture, review, "Kenali warna" | ✅ (emulator capture is a black frame) |
| Result: Color Engine result, poor-quality warning, real on-device AI explanation (Qwen3-VL 2B), source tag, details, Simpan → appears on home + history | ✅ (emulator) |
| Fallback text (AI unavailable) | not re-run: logic unchanged, layout shares the same component |
| Text-to-speech | button rendered; audio not verified on the emulator |
| Font scale 1.3× (home) | ✅ no overlap; long profile name wraps to 2 lines |
| CVD simulation (Machado 2009, protan/deutan/tritan, severity 1) on home + result | ✅ hierarchy, active tab and warnings stay distinct (`docs/screenshots/phase-1/16-cvd-simulation.webp`) |
| TalkBack walkthrough | ❌ not done |
| Physical phone | ❌ not done |

Screenshots: `docs/screenshots/phase-1/` (emulator).

## 8. Known limitations

- The illustrations are compositions of the existing flat drawings, not new 3D renders.
- The Android font families are set up for Android only; on iOS the family names would need the
  file names (the app is Android-first).
- No haptics: no haptics library is installed, and adding one was out of scope.
- No swipe gesture on onboarding (buttons only); this keeps each slide scrollable at large font sizes.
- The yellow button fill is 1.5:1 against the canvas. The label (10.7:1) identifies the button,
  not its outline.

## 9. Manual verification still needed (phone)

1. Fresh install: onboarding → screening → profile → model setup → home.
2. Real photos: color result, AI explanation, uncertain/poor warnings, "Pindai lagi".
3. AI unavailable (remove the AI in Profil): the template label and "Pasang AI di perangkat" link.
4. Text-to-speech audio with an Indonesian voice.
5. TalkBack: reading order on home/result, tab bar roles, the scanner "Ambil foto" control.
6. Small screen (≤ 360 dp wide) and font scale 1.5×+.
7. Release APK via `build-apk.ps1` (Windows) to confirm the splash and fonts in a release build.

## Rules for future changes
- All colors, spacing, radius and type come from `mobile/constants/theme.ts`. Don't hard-code new
  colors. Text on yellow (`primary`) is always `ink`. State is never shown by color alone (icon + text).
- Fonts: `fontFamily: 'Manrope' | 'Inter'` + `fontWeight`. They are native Android font families
  from the `expo-font` plugin in `app.json` (TTFs in `assets/fonts`), so changing them needs a
  native rebuild. Use `type.*` styles rather than raw `fontWeight`.
- Tabs live in `app/(tabs)/` (home, library = "Koleksi" with Koleksi|Riwayat, settings = "Profil") with `components/TabBar.tsx`.
  "Pindai" pushes `/scanner` on the root stack. Full-screen flows stay on the root stack.
- The scanner guide is drawn on the same `box` that `boxToRoi` maps; never size it separately.
- Branding: `assets/app-icon.png` (app icon), `assets/logo-in-app.png` (in-app logo via `components/Wordmark.tsx`
  and the native splash). The adaptive icon is `android-icon-foreground.png` (the icon scaled to the safe zone) on
  `#F6C344`, plus `android-icon-monochrome.png`; regenerate both if `app-icon.png` changes.
- Illustrations are compositions rendered from `docs/design/illustrations.html` (headless Chrome → WebP).
