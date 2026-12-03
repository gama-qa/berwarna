# Berwarna Phase 3I.4 · Pindai Objek (AI object color understanding)

Spec: [specs/PHASE_3I_4_AI_OBJECT_COLOR_UNDERSTANDING_SPEC.md](specs/PHASE_3I_4_AI_OBJECT_COLOR_UNDERSTANDING_SPEC.md). Starts from the uncommitted 3I.2 + 3I.3 working tree (kept as is).

**Verification level:** unit tests + a real-Qwen comparison on **14 synthetic drawings** (not photographs) + an APK build. **No physical-device test was performed**, and no real photograph of the owner's toy car was available. Treat every number below as a diagnostic on easy images, not as real-world accuracy, and not as "GPT parity".

## What changed for the user

- **Live Scan is no longer exposed.** The scan entry (Home button, tab bar) opens **Pindai Objek**; the mode switch on the camera screens is now *Pindai Objek | Pindai Presisi* (Pindai Presisi = the existing Focus Scan, unchanged behaviour, relabelled). `app/live.tsx` and the components/hook only it used (`LiveRegions`, `AiInsightSheet`, `useLiveAi`) were removed; the measurement services stay (they are reused here and are unit-tested). No continuous frame processing or inference exists any more; `react-native-vision-camera` is still a dependency (unused by screens now; removing it needs a native rebuild review, left for later).
- **Pindai Objek** (`app/object-scan.tsx`): same camera, permission and capture code as the precise scanner, a large framing guide (not a detected box), the instruction "Arahkan kamera ke benda yang ingin kamu kenali.", one shutter button. One photo per tap goes to `app/object-result.tsx`.
- **Result** (`app/object-result.tsx`, same Screen/typography/yellow CTA style as *Hasil pindai*): photo, object name (qualified when uncertain), **Perkiraan warna benda** with one main label (+ "Dikenal juga sebagai …"), **Warna tambahan** (text only, no swatches), **Penjelasan AI** with source tag, personal note from My Color DNA only for an exact palette color name, expandable **Detail pengukuran** (measured regions, labelled "bukan warna benda"), actions *Dengarkan*, *Pindai presisi*, *Pindai lagi*. States: loading with *Batal*, **Analisis AI tidak tersedia** with *Coba lagi* and a direct *Pindai presisi*. Save-to-collection and Compare are intentionally **not offered** here: an estimated object color must never enter deterministic comparison; the precise scan is the path for that.
- Privacy copy on the camera permission screen now says one photo is sent per button press, not continuously.

## How recognition works

`services/objectScan.ts` (glue) → `services/objectColor.ts` (pure rules, 10 tests):
1. The Color Engine segments the **same photo** into ≤3 color regions (existing grid segmentation) and a 32-column family histogram of the framing guide. The guide is the one drawn on the preview, mapped to the photo at capture (`photo.roi`).
2. **One** request to Qwen through `aiSource.runCompletion` (laptop first, phone model second): the photo, "the object is near the center", the region list described in words (colors measured, size, position), no percentages. Output is a compact JSON: object name, primary color (label + alias), ≤3 secondary colors, appearance factors, a short explanation, `assessmentStatus` (supported / uncertain / insufficient), `needsRescan`. Qwen may name a color that no measured region has (small objects).
3. Validation: schema, enums, lengths, plain-Indonesian color vocabulary (English words rejected), no digits/%/hex in text, explanation must mention the primary color (otherwise it is dropped).
4. Reconcile (deterministic, never edits a measurement): a **secondary color that is not in the guide's pixels is dropped**; a **primary color that is not in the guide's pixels** makes the answer *uncertain* with a rescan request (naming the measured region that fills the guide if there is one). A region that fills the guide while the model's color *is* present (small object on a big table) is **not** a conflict. A brown desk around a car is not evidence that the car is brown.
5. Stale/cancel: each capture has a request token; leaving, *Batal* or a new capture cancels the AI call and drops late answers. One request at a time.

Backend change (needed for real inference, small and contained): `backend/ai_engine.complete` retries once with a closed `<think></think>` block when a reasoning build (here `qwen3-vl:2b` in Ollama) returns empty text after spending its budget thinking. Before that every call returned 502 (the cause of the "0/16 valid" in the 3I.3 Qwen test). A test covers it; no new provider, route or model.

## Comparison (real inference)

Scenes: `mobile/tests/color_accuracy/object/` (`generate.py`, `manifest.json`; PNGs regenerated, not committed). 14 hand-labelled drawings, labels written before any run: **dev** 6 (used to word the prompt and to find two real defects) and **held-out** 8 (evaluated once, final code). Includes the owner's case (red toy car with black windows and white decals on a brown desk), dark car on a light floor, khaki garment with folds, striped shirt, tiny ball on a big white table, silver can, green bottle on blue cloth, gray mug, banana, purple book on a desk, white mug on black, red bottle on grass, a two-object scene (no single answer is correct) and a dark noisy photo.

Arms: **P** existing precise scan (Focus Scan default box, Color Engine name); **Q** Qwen object-only (no measurements; evaluation only); **H** hybrid Pindai Objek. Runtime: `qwen3-vl:2b` (Ollama 0.40.19, reasoning build, PC CPU) through the project API; the phone's Instruct build was not tested.

| Held-out (7 single-answer scenes + 1 ambiguous) | P precise | Q Qwen only | H hybrid |
|---|---:|---:|---:|
| Primary color correct | 4/7 | 6/7 | **7/7** |
| Answer = background color | 3 | 0 | 0 |
| Invalid / unusable output | – | 1 (non-color label) | 0 |
| Spurious secondary colors | – | 2 | 2 |
| Secondary colors recalled | – | 2/3 | 2/3 |
| Marked uncertain / rescan | – | 0 | 1 (noisy dark car, primary still right) |
| Ambiguous two-object scene: abstained | no | **no** | **no** |
| Latency per request, median | – | 53 s | 42 s |

| Dev (6 scenes, prompt-tuned) | P | Q | H |
|---|---:|---:|---:|
| Primary correct | 4/6 | 6/6 | 6/6 |
| Background answers | 1 | 0 | 0 |
| Spurious secondary colors | – | 3 | **0** (3 dropped by the pixel check) |

The owner's case in this comparable drawing: the precise scan says **Abu-abu** (a mixed red/white/black center); Qwen says **Merah** with white and gray details; the measured brown desk region stays out of the object color. Held-out the precise scan answered with the background color in 3 cases (white for the banana, green for the red bottle, the floor color for the two-object scene) and called the white mug gray.

Honest limits of this evidence:
- 14 synthetic drawings, one model build, small samples: differences of one scene are not significant. H over Q (7/7 vs 6/7) is one invalid output, not a better color judgment; the real gain over P is on object-vs-background.
- **Not solved:** the two-object scene. Both Q and H answered *Merah* as supported; the model does not reliably abstain, and nothing deterministic detects "two equally prominent objects" without a detector (out of scope). Secondary colors are still partly invented (2 spurious on held-out, e.g. a gray the white mug really shows as shading is accepted; the pixel check only removes colors absent from the guide).
- Latency here (≈ 40-55 s) is dominated by a reasoning model on CPU and includes the empty first attempt plus the retry; the owner's laptop/model will differ. No timing from a phone.
- Subjective color words are judged against hand-written acceptable families, not calibrated measurements.

## Tests and build

- `npm test`: 237 mobile tests pass (10 new in `objectColor.test.ts`); `npm run typecheck` passes; backend 69 tests pass (1 new for the think-retry).
- Reproduce: `generate.py`, start the backend (`OLLAMA_MODEL=qwen3-vl:2b uvicorn main:app`), then `node mobile/tests/color_accuracy/object/evaluate.ts --split dev|held-out out.json`. Results kept in `object/results/` (`dev-final.json`, `held-out-final.json`; earlier dev runs are the prompt iterations). Earlier benchmarks are untouched.
- Test APK v0.10.0 (versionCode 16), existing workflow; see the final report for status. Not installed/run on a phone by this phase's tests.

## Remaining manual validation (physical)

1. Real toy car on a brown desk (and a dark car, a khaki garment with folds, a striped shirt, a small object, two objects, a shiny can): record the result screen, the state when the laptop is off (*Analisis AI tidak tersedia* with *Pindai presisi*), and a second capture immediately after the first (no stale answer).
2. Confirm the guide the user sees matches what is analyzed (the framing guide is mapped assuming the preview crops the photo like `cover`; unverified on hardware), orientation, and torch behaviour.
3. Confirm no network traffic between captures (one POST per shutter press).
4. TalkBack read-out of the result and *Dengarkan*.
5. With the real laptop model (not this PC's reasoning build), repeat the 14-scene comparison and, ideally, add real photographs.

## Recommended next step

Collect real photographs of the owner's objects with hand labels, re-run the same comparison on the laptop's actual model, and only then decide whether to keep Pindai Objek as the default entry or label it experimental.
