# Berwarna v2 — Phase 2: core feature expansion

Branch `feature/phase-2-core-expansion`, created from the Phase 1 commit `f287bbc`.

Phase 2 adds four connected features:

- **Color Compare.**
- **My Color Library ("Koleksi").**
- **Digital Color Inspector ("Periksa gambar").**
- **Save and categorize objects.**

Phase 3 items (Smart Color Match, Color DNA, Find My Color, …) are not started.

## 1. Audit findings that shaped the design

- The Color Engine already runs **on the phone** (`services/colorEngine.ts`, parity-tested with
  Python) and exports `deltaE2000` and `rgbU8ToLab`. Comparison reuses them, so **no backend endpoint
  was added** and nothing needs a network. The FastAPI API (legacy reference) is unchanged.
- The scan pipeline (`measureColor`) takes any image URI + normalized ROI. The native decoder applies
  EXIF orientation. Gallery images go through the same function. There is no second color algorithm.
- Persistence was AsyncStorage only. The native module already had `moveFile`, `deleteFile` and
  `listFiles`, so saved images reuse it instead of adding `expo-file-system`.
- History (`berwarna.history.v1`) is metadata only and stays exactly as it was.

## 2. Features

| Feature | Where | Notes |
|---|---|---|
| Digital Color Inspector | `app/inspect.tsx` | System photo picker. The image is re-encoded once as a lossless PNG of ≤1280 px, which applies EXIF orientation. It is shown letterboxed ("contain"), and a tap moves the same `TargetBox` the scanner uses. TalkBack gets "geser kotak" actions. Result → the existing `result.tsx` with `source: 'gallery'`. |
| Color Compare | `app/compare.tsx`, `services/compareColors.ts` | Two slots, Benda A and Benda B, each filled from the camera (`/scanner?target=a`), the gallery (`/inspect?target=a`), the library (`/pick-object`) or the current result. The comparison is deterministic CIEDE2000 on the stored Lab values; Qwen is not used. |
| Koleksi tab | `app/(tabs)/library.tsx` | Replaces the "Riwayat" tab and holds two views, **Koleksi \| Riwayat**, so history is still one tap away. Collection cards show up to three real thumbnails layered. Empty state as in the brief. |
| Collection detail | `app/collection/[id].tsx` | `all`, `none` (Tanpa koleksi) or an ID. Shows the real count, search (when more than 4 objects), a two-column grid, Tambah benda, Ubah nama, and Hapus koleksi (keep the objects, or delete them after a second confirmation). |
| Saved object detail | `app/object/[id].tsx` | Photo with the measured area outlined, measured name/swatch, HEX/RGB/family, date, collection, source, quality warnings, the AI explanation (only if the AI made it), and the note. Actions: Bandingkan warna, Edit benda, Pindahkan koleksi, Hapus benda (with confirmation). |
| Save / edit | `app/save-object.tsx` | Name (pre-filled from the AI object name if there is one, always editable), collection chips with inline "Koleksi baru", an optional note, and a "Benda tersimpan." confirmation with Lihat koleksi / Selesai. The measured color is read-only. AI is never required. |
| Home | `app/(tabs)/home.tsx` | Scanner hero unchanged. Below it: shortcut tiles **Bandingkan** (lavender) and **Dari galeri** (sage), plus a "Koleksi warnamu" preview (real collections or an empty state). "Terakhir dipindai" moved into Koleksi → Riwayat. |
| Result | `app/result.tsx` | Adds Bandingkan (footer) and Simpan ke koleksi (dark button). "Simpan ke riwayat" is the old save, unchanged. Gallery results say "Warna terukur dari gambar", show the digital-image note, and offer "Pilih gambar lain" and "Pindai dengan kamera". |
| Tab bar | `components/TabBar.tsx` | Beranda · Pindai · **Koleksi** · Profil. |

## 3. Comparison

- `deltaE = deltaE2000(a.lab, b.lab)` uses the measured Lab stored at scan time. It is never
  recomputed from a thumbnail.
- `COMPARE_THRESHOLDS = { verySimilar: 3, similar: 10 }` (configurable). ΔE ≤ 3 is "Sangat mirip",
  ≤ 10 is "Mirip, tetapi ada perbedaan", and anything above is "Berbeda". These thresholds are
  prototype heuristics, not clinical values, and the details panel says so.
- If either quality is `poor`, the category is "Belum dapat dibandingkan", with a rescan warning;
  ΔE is still shown in the details. An `uncertain` quality adds a warning but keeps the category.
  Missing data also gives "Belum dapat dibandingkan", with no ΔE.
- The explanation is deterministic Indonesian text. It names both colors (or uses "Keduanya
  bernama …" when the names match), adds "lebih terang/gelap" when |ΔL*| ≥ 8, and never says the
  colors are certainly identical. No percentages are shown.
- The profile only adds an optional note when the two families are a commonly confused pair for
  that profile (the existing `confusionsFor`). It never changes ΔE or the category, and a test
  checks this.

## 4. Data model and storage

New types in `types/index.ts` adapt the brief's suggestions to the existing types: number timestamps
like `HistoryItem`, and quality inside the measurement.

- `ColorMeasurement`: name, hex, rgb, lab, family, quality, warnings. It is copied from `ColorResult`
  and immutable.
- `ColorSubject`: a measurement plus image, ROI, source, AI object name/explanation and scan ID. It
  is passed between scanner, inspector, compare and save.
- `ColorCollection`: id, name, createdAt, updatedAt.
- `SavedObject`: id, collectionId (null = Tanpa koleksi), name, imageUri, roi, color, source,
  originalScanId, scannedAt, aiExplanation, note, createdAt, updatedAt.
- `LibraryData`: `{ version: 1, collections, objects }`, stored under **`berwarna.library.v1`**.

How the data is stored and kept safe:

- **Migration:** this is a new key, so nothing is migrated or rewritten. History, profile and model
  keys are untouched.
- **Validated loading:** `parseLibrary` never throws. It drops malformed records and duplicate IDs,
  and moves objects whose collection is missing into "Tanpa koleksi". It is idempotent, and tests
  cover all of this.
- **Writes:** writes are serialized through one queue (`services/library.ts`), so quick taps can't
  overwrite each other.
- **Images:** a JPEG thumbnail with at most 720 px on its long side, in **`files/objects/<id>.jpg`**
  (app-private, survives restarts and cache clearing; "Hapus AI" only touches `files/models`).
  The image is written first. If that fails, nothing is saved, and if the metadata write fails, the
  new file is removed.
- **Deleting:** deleting an object, or a collection together with its objects, removes the image
  files no other record uses.
- **Privacy:** images are stored only when the user taps **Simpan ke koleksi**. Scans, history and
  AI copies still store no photo.

## 5. Gallery ROI mapping

`services/roi.ts` adds three functions:

- `containRect(container, image)` gives the drawn image rect, excluding the letterbox bars.
- `containBoxToRoi(box, container, image)` is the inverse of the existing `roiToContainBox`.
- `centerBoxInRect` keeps the box on the image, never in the bars, and shrinks it when the image
  is smaller than the box.

Display and analysis use the same re-encoded file, so orientation and dimensions always match.
There is no zoom or pan (left out, per the brief, rather than done badly). The camera's `boxToRoi`
("cover") is unchanged.

## 6. Dependencies and native changes

- `expo-image-picker` ~58.0.10 (via `npx expo install`) provides the Android system photo picker, so
  no runtime media permission is needed. The plugin blocks `RECORD_AUDIO`. The `READ/WRITE_EXTERNAL_STORAGE`
  entries limited to Android 12 and below were already in the manifest.
- Native module: `getObjectsDirectory()` (`files/objects`). `moveFile` now copies between directories,
  so files get normal app-file ownership, and keeps the atomic rename inside one directory.
- Nothing else: no state library, no database, no file-system package, no backend change.

## 7. Tests and QA (2026-12-02, macOS, arm64 emulator `Berwarna_API36`, **emulator only**)

Automated at implementation time (see §8 for the current 60/60) (`npm test`, 57/57 ✅; `npm run typecheck` ✅; `npx expo-doctor` 20/20 ✅; lint is not set up):

- **`compareColors.test.ts`:**
  - identical colors (ΔE 0);
  - Sharma 2005 CIEDE2000 pairs 1, 7 and 17;
  - inclusive thresholds and custom thresholds;
  - similar / different real colors;
  - missing data;
  - poor and uncertain quality;
  - the profile changing only the note;
  - same-name wording.
- **`libraryData.test.ts`:**
  - empty, broken and wrong-shape storage;
  - dropping malformed and duplicate records;
  - orphaned collection references;
  - idempotent parsing;
  - create / rename / move / edit leaving the color untouched;
  - unknown collection rejected;
  - deleting a collection with keep vs delete;
  - image orphan detection.
- **`roi.test.ts`:**
  - letterboxing for landscape, portrait and square images;
  - contain inverse mapping for a 9:20 screenshot;
  - a tap mapping to the correct half of a split image;
  - the box clamped out of the bars;
  - the camera "cover" mapping unchanged.

On the emulator, with controlled images pushed to the device (expected colors known):

| Check | Result |
|---|---|
| EXIF orientation-6 JPEG (stored sideways) | ✅ shown upright; tapping the right half measured #2E8A57 (source #2E8B57, a 1-level JPEG difference) |
| 9:20 "screenshot", letterboxed | ✅ green band measured #27AE60 exactly |
| Square quadrants | ✅ red quadrant → "Merah bata" #C0392B exactly |
| 6000×4000 JPEG | ✅ loads (downscaled to 1280), measured "Ungu" |
| Invalid file / cancelled picker | ✅ Indonesian error / stays on screen |
| Gallery result + on-device AI + digital-image note | ✅ |
| Save with the AI-suggested name, rename, create a collection inline | ✅ thumbnail in `files/objects`, metadata in `berwarna.library.v1` |
| Save while the AI is still running (no suggested name) | ✅ the name must be typed; saving works |
| Compare: saved vs gallery (ΔE 12,0 → Berbeda, matches Node) · saved vs itself (Sangat mirip) · saved vs a black camera photo (Belum dapat dibandingkan + warning) | ✅ |
| Replace one slot only, pick from the collection | ✅ |
| Move object between collections, restart app | ✅ persisted, thumbnails load |
| Delete a collection, keeping its objects | ✅ objects in Tanpa koleksi, colors unchanged |
| Delete an object | ✅ record and image file removed; history key untouched |
| Camera scan → AI → Simpan ke riwayat → restart → Riwayat | ✅ |

The paths not covered at implementation time are re-tested in §8.

**Observation:** at the start of this session the stored scan history from Phase 1 was gone and the
profile had changed to Protan, before any Phase 2 action. Phase 2 code only deletes history through
"Hapus riwayat" after its confirmation. The app was probably used between sessions, but this could
not be proven; the history round-trip above was re-verified.

Screenshots: `docs/screenshots/phase-2/` (emulator).

## 8. QA review (2026-12-02, emulator only)

### Defects found, fixed and re-checked

| # | Severity | Defect (how confirmed) | Fix |
|---|---|---|---|
| 1 | High | A damaged or unreadable library was treated as empty, and the next save **overwrote everything** (reproduced: 4 objects lost). | A failed read now throws instead of caching "empty". Before any write, data the parser would drop is copied to `berwarna.library.v1.backup`. History gets the same copy (`berwarna.history.v1.backup`). |
| 2 | High | Transparent PNGs looked black on screen but were measured as white (reproduced). | New native `flattenOnWhite` runs once on every gallery image, so screen, thumbnail, AI and measurement agree. |
| 3 | Medium | Saving the same result twice created duplicate objects (reproduced). | One scan = one object (`addObject`). The save screen says "Benda ini sudah tersimpan" with "Lihat benda". |
| 4 | Medium | Saving after the preselected collection had been deleted stored a reference to a missing collection (reproduced). Choosing "Batal" in "Tambah benda" also left that collection preselected. | Unknown collection → "Tanpa koleksi". The default is set only when a source is chosen, and cleared on returning to the collection or the tabs. |
| 5 | Medium | Back while a compare slot was being measured closed Compare too (reproduced). | The scanner and inspector do nothing if they are no longer focused. |
| 6 | Medium | The keyboard covered "Simpan benda", the collection chips and the note (seen on device). | `Screen` uses `KeyboardAvoidingView`. |
| 7 | Medium | Privacy texts still said photos are never stored. | Scanner, AI setup and Profil texts now mention the "Simpan ke koleksi" exception. |
| 8 | Medium | The targeting guide almost disappeared on white images (seen on device). | Thicker, darker edges. |
| 9 | Low | Home "Lihat semua" could open the Riwayat view (reproduced). | The route parameter is now the only source of the Koleksi/Riwayat view. |
| 10 | Low | Gallery results told users to tap "Pindai lagi", which isn't the action there. Compare advised "a brighter place" for any poor quality. | Source-aware text. Compare now shows the engine's actual quality reason. |
| 11 | Low | ΔE with 1 decimal could read "3,0" yet fall outside "≤ 3"; compare photos exposed an unlabeled TalkBack node. | 2 decimals; unlabeled photos are not focusable. |

### Verified in this review

- **CIEDE2000:** the app's `rgbU8ToLab` + `deltaE2000` match scikit-image on 22,004 sRGB pairs (max
  difference 2×10⁻¹³, symmetric). A source scan found no hardcoded ΔE values or categories.
- **Gallery ROI:** EXIF orientations 3, 6 and 8, Display P3 (matches ColorSync's sRGB conversion
  exactly: 217, 42, 39), letterboxed landscape / portrait / square, 24 MP and 108 MP.
- **Persistence:** saved objects and thumbnails survive an app restart, a cache trim and a device reboot.
- **AI requests:** one inference for a camera scan followed by compare and save. A double tap on
  "Kenali warna" opens one result; a double tap on "Simpan benda" saves once.
- **Regression:** camera permission denied → grant, capture, result, compare with the camera,
  delete a collection together with its objects, and the labelled template with the AI absent.
- **Font scale 1.5×:** Home and the compare result.
- `npm test` 60/60, typecheck clean, `expo-doctor` 20/20.

### Unresolved (not fixed)

- Android's hardware Back on the compare result leaves Compare; the on-screen arrow returns to the
  two slots.
- `allowBackup="true"` (since before Phase 2): without the AI installed, Android Auto Backup may
  copy the library and thumbnails to the user's Google account. **Product decision needed.**
- Picked and captured images stay in the app cache until Android clears it.
- Leaving a result does not cancel an inference already running (since before Phase 2).
- No linter is configured.

### Still needs a physical phone

Real camera photos and ROI alignment · TalkBack (including the "geser kotak" actions) ·
text-to-speech · real screenshots and HEIC from the phone's gallery · large images on a low-memory
phone · full offline run in airplane mode with a release APK (the debug build needs Metro) ·
small screens.

## 9. Known limitations

- There is no zoom or pan in the inspector. Very small details in large images need a tighter crop
  first.
- Very large photos are decoded in full once by the image manipulator before downscaling. This is
  fine at 24 MP on the emulator; not measured on low-memory phones.
- A collection chosen with "Tambah benda" stays the default for the next save until something is saved.
- A compare result is not stored; only the objects can be saved.
- The compare result screen's hardware-Back behaviour and the other open items are in §8.
- Thumbnails saved before the `moveFile` fix (development builds only) keep the cache group ID. This
  is harmless.

## Rules for future changes
- Color Compare is deterministic: `services/compareColors.ts` (CIEDE2000 on stored Lab, thresholds in
  `COMPARE_THRESHOLDS`). Never call the AI for it; the profile may change wording only.
- Library: pure rules in `services/libraryData.ts` (unit-tested), persistence in `services/library.ts`
  (`berwarna.library.v1`, serialized writes, thumbnails in `files/objects`). Saved measurements are immutable.
- Gallery: `app/inspect.tsx` (system photo picker, PNG ≤1280 px, "contain" ROI via `containBoxToRoi`).
  Scanner and inspector accept `?target=a|b` to fill a compare slot instead of opening the result.
- Screen hand-offs (current photo, compare slots, save draft) live in memory in `services/session.ts`.
- A failed storage read must throw (never cache "empty"); data the parser drops is copied to `*.backup` first. One scan = one saved object; unknown collection → "Tanpa koleksi".
