# Berwarna Phase 3I.3 · Color constancy and hybrid recognition

Spec: [specs/PHASE_3I_3_COLOR_CONSTANCY_SPEC.md](specs/PHASE_3I_3_COLOR_CONSTANCY_SPEC.md). Builds on [Phase 3I.2](PHASE_3I_2_CAMERA_MEASUREMENT_OPTIMIZATION.md) (uncommitted when this phase started; its working tree was kept as is and a patch of it saved outside the repo as the checkpoint).

**Verification level, stated once:** everything below is **digital and synthetic** (diagnostic scenes, unit tests, one local Qwen run). **No physical-device test was performed** (no phone attached). Qwen's contribution is **not demonstrated** (see C). Do not read any number here as physical-camera accuracy.

## The failure, reproduced

Dataset `3i3-v1` (`mobile/tests/color_accuracy/constancy/`, `generate.py` + `manifest.json`; the PNGs are regenerated, not committed): 25 hand-labelled surfaces × 8 conditions (exposure ×0.55 / 0.75 / 1 / 1.15, fabric folds, a hard shadow edge, warm and cool cast), plus 12 striped scenes of two genuinely different surfaces. Surface colors and acceptable names were written **before** any engine ran. **Dev** (12 surfaces, may be used to set thresholds) and **held-out** (13 surfaces, evaluated once with frozen thresholds) are fixed in the manifest. Synthetic shading multiplies linear light, which is what folds and shadows do; it is a diagnostic, not a camera model.

Path A (Phase 3I.2 engine) on dev: the khaki cloth is named *Cokelat camel* in 4 of its 6 lighting conditions; the beige sofa *Khaki*; the cream wall *Khaki* or *Beige*; white paper *Abu-abu muda* in every shaded condition. Name consistency across conditions 0.75 (dev) / 0.72 (held-out); 9 wrong family names stated confidently in each split.

## What was built

| File | Role |
|---|---|
| `mobile/services/colorIdentity.ts` | `recognizeSurface` (observed vs estimate), bounded candidates, Indonesian display names, `describeEstimate` (UI copy). Pure, Focus Scan only. |
| `mobile/services/colorSemantic.ts` | Qwen prompt, JSON schema (candidate-id enum), field-by-field validator, deterministic hybrid rule `applyAssessment`. Pure. `SEMANTIC_SELECTION_ENABLED = false`. |
| `mobile/components/SurfaceEstimateCard.tsx`, `app/result.tsx`, `services/scan.ts`, `types/index.ts` | Focus Scan integration (optional `recognition` next to the unchanged `color`). |
| `tests/colorIdentity.test.ts` (14 tests), `tests/color_accuracy/constancy/{evaluate,qwen,png}.ts` | tests and the A/B/C evaluation. |

The 3I.2 measurement (`colorEngine.ts`), quality contract, reference IDs, saved records and Color Compare are untouched. `ScanResponse.recognition` is optional; nothing reads it except the new card.

### Method (B), and why only this

Assumption, checked against the target area itself: a fold or shadow **multiplies** the light on a surface, which keeps the rg-chromaticity of its linear-RGB pixels and changes only brightness.

1. **Evidence inside the ROI.** Pixels (clipped ones excluded) whose chromaticity is within 0.03 of the observed color, covering ≥ 60 % of the target, with a luminance spread (q90/q10) ≥ 1.4 → one surface under uneven light. The **lit reference** is the mean of that set's brightest quartile; its nearest reference color is the estimate (`supported`, with an estimated HEX that is labelled as an estimate, never as measured).
2. **No such evidence.** Brighter palette colors of the same chromaticity (observed/reference luminance 0.4–1.0, at most 2 plus the measured one) are listed only as candidates. If they stay in the same color family the family is kept and the specific name left open; if they would change the family the result is **"Warna belum dapat dipastikan"** with the candidates and a rescan hint.
3. **Never corrected:** poor or mixed-color measurements (unavailable), targets whose pixels are not mostly one color (patterns and blends of similar colors, unavailable), very dark colors (L* < 15; kept as measured), clipped pixels. No gray-world, fixed white balance, brightness or saturation boost, and no hard-coded beige/khaki/brown mapping: the candidates come from the 62-color palette by chromaticity and luminance only.
4. Digital Inspector (gallery) and Color Compare never run it; objective recognition does not read the vision profile or My Color DNA.

Thresholds were set with dev scenes only (one adjustment: minimum shade 0.5 → 0.4). Cost: 12–19 ms on a 1,280 px photo on the PC (analyzeImage is 49 ms there); not measured on a phone. Live Scan is untouched (no per-frame cost).

## Results: A vs B (digital, synthetic)

Coverage and accuracy are reported together; abstentions are never dropped ("all" counts an abstention as wrong).

| Metric | Dev A | Dev B | Held-out A | Held-out B |
|---|---:|---:|---:|---:|
| Scenes (surface) | 96 | 96 | 104 | 104 |
| Family: coverage | 100 % | 93.8 % | 100 % | 97.1 % |
| Family: accuracy among answered | 90.6 % (87/96) | **100 % (90/90)** | 91.3 % (95/104) | **96.0 % (97/101)** |
| Family: accuracy, abstention = wrong | 90.6 % | 93.8 % | 91.3 % | **93.3 %** |
| Specific name: coverage | 100 % | 71.9 % | 100 % | 85.6 % |
| Specific name: accuracy among answered | 75.0 % (72/96) | **100 % (69/69)** | 78.8 % (82/104) | **95.5 % (85/89)** |
| Specific name: accuracy, abstention = wrong | 75.0 % | 71.9 % | 78.8 % | **81.7 %** |
| Wrong family stated | 9 | **0** | 9 | **4** |
| Abstained (ambiguous or unavailable) | 0 | 6 | 0 | 3 |
| Cross-condition consistency, family / name | 0.93 / 0.75 | **1.00 / 0.91** | 0.95 / 0.72 | **0.96 / 0.96** |
| Different-color pairs merged (of 12) | 0 | 0 | 1 | 2 † |
| Two-surface stripes given one confident color (of 6) | 6 | 1 | 5 | 1 |

† The second held-out "merge" is a hedge, not a claim: *dark-brown* named "Cokelat tua" vs *light-brown* answered only at family level ("cokelat") at 0.75 exposure. The one real merge (khaki trousers and tan bag, both "Cokelat camel") is identical in A. Remaining stripe case: cream vs white (about 12 ΔE apart, inside the engine's color-cluster radius).

Honest reading: B mainly **stops confident wrong answers and makes the answer stable across light**, at the price of saying "less" (name coverage 72–86 %). On dev, name accuracy with abstention counted as wrong is slightly lower than A (71.9 vs 75.0); on held-out it is higher (81.7 vs 78.8). Remaining held-out errors are mostly **palette coverage, not light**: the khaki trousers (178,160,116) are closer to the palette's *Cokelat camel* than to *Khaki* in every condition, and white in the shade (white shirt, 0.55) is a legitimate gray; B reports those as measured or ambiguous. That is Phase 3I.4 territory (palette and naming), not something to force here.

Fold and shadow-edge scenes are where the estimate is *supported*: it recovers the lit color from the same ROI. Uniform dim light (exposure ×0.55 over the whole target) carries no evidence of shading, so B does **not** lighten it: it says the family (or that it is unsure) instead.

## C: Qwen semantic assessment (not demonstrated)

Runtime: the only installed Qwen is `qwen3-vl:2b` in Ollama 0.40.19 on this PC (CPU), a reasoning ("thinking") build. The phone ships the Instruct GGUF, which was **not** tested here. For each split, the first 8 cases where B is ambiguous (cross-family doubts first; 27 dev and 15 held-out cases exist) were sent with the scene image, the observed values, the candidate list and the validated schema, using the same payload as `backend/ai_engine.complete`.

| | Dev | Held-out |
|---|---:|---:|
| Asked | 8 | 8 |
| Valid structured answer | 0 | 0 |
| Helped / unchanged / worsened / correctly abstained | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |
| Invalid (empty content, token budget spent on hidden reasoning) | 8 | 8 |
| Latency per call | ~65–80 s | ~77–78 s |

Two earlier attempts: through the backend (`/v1/ai/complete`, 1,000-token cap) 3 of 3 calls returned HTTP 502 for the same reason; a 3,000-token direct call returned empty after 209 s. Only a hand-run 900-token probe produced a valid answer (picked *khaki*, English text), one sample, not evidence. A text-only probe shows the model spends its whole budget reasoning even with `think:false`. Raw logs: `results/dev-C.log`, `results/held-out-C.json/.log`. (A script argument bug overwrote `dev-C.json` with the held-out run; the dev log has every line.)

**Conclusion.** No claim that Qwen improves recognition. Therefore `SEMANTIC_SELECTION_ENABLED = false`, and the app does **not** call Qwen for color identity: the existing explanation call (3F/Focus) is unchanged and nothing is ever overwritten. What is done and tested without inference: the prompt, schema with candidate-id enum, validation (enums, candidate ids, lengths, request/scene association, stale rejection, English text dropped), and the hybrid rule: a reliable local result is never replaced; an ambiguous one may take a valid, supported candidate only when selection is enabled and the quality is not poor; disagreement or `needsRescan` only adds a rescan hint; the measurement is never touched. Next step to settle it: run `constancy/qwen.ts` against the Instruct model (phone via llama.rn, or an Instruct build on the laptop) and enable selection only if helped > worsened on held-out.

## UI (Focus Scan, camera photos only)

Under the unchanged "Warna terukur" block, only when it adds information:
- supported estimate: **Perkiraan warna benda**, the name (e.g. *Beige kekuningan (khaki)*), the evidence sentence, and `HEX terukur … · RGB terukur …`; if a lit part was measured, `HEX perkiraan bagian terang: …` (separate line, labelled as an estimate);
- ambiguous across families: **Warna belum dapat dipastikan.** with the candidates and "arahkan kotak bidik ke bagian yang lebih terang";
- otherwise nothing: "Warna terukur" stands alone. No percentages, one label, same design tokens, accessible label contains the same text.

## Tests and build

- `npm test`: 227 mobile tests pass (213 + 14 new); `npm run typecheck` passes; backend 68 pass (unchanged code).
- A/B reproduce: `backend/.venv/Scripts/python mobile/tests/color_accuracy/constancy/generate.py`, then `node mobile/tests/color_accuracy/constancy/evaluate.ts --split dev|held-out out.json`. Results saved in `constancy/results/` (the 3I.1 and 3I.2 baselines are untouched).
- Test APK v0.9.2 (versionCode 15) built with the existing workflow (`LIVE_PERF_LOG` still true); see the final report for status. **Not installed or run on a phone.**

## Remaining manual validation (physical)

1. Same garment (flat, folded, partly shadowed) and two different garments as negative controls, steady light, **Focus Scan** with the box on a folded/shadowed area and on the bright area. Record observed HEX, estimate, whether the estimate card appears, latency.
2. Check the card never appears for gallery images (Digital Inspector) and that "Warna terukur" is always present and unchanged.
3. Confirm the ~15 ms estimate cost is not noticeable and re-run the Phase 3C/3D rate checks (Live is unchanged).
4. Qwen: with the Instruct model, run the C benchmark and the 3F Live AI flow.

## Limitations

- Synthetic scenes only; shading is multiplicative and noise is Gaussian. Real fabric texture, colored light and camera processing may lower the share of "same chromaticity" pixels and increase abstentions (safe direction), or break the shading assumption (unmeasured).
- Whole-target underexposure without any lit part is not corrected (by design).
- Similar-color stripes within ~12 ΔE are still merged by the 3I.2 engine's color-cluster radius.
- Palette coverage and naming (khaki vs camel, white in shade vs gray) are untouched.
- Live Scan does not show the estimate (kept light; no per-frame cost).

## Recommended Phase 3I.4

Palette/naming coverage with agreed acceptable names (khaki/camel/taupe/off-white boundaries, a cyan reference), using this dataset's held-out split as the regression gate; then, if wanted, a Live Single estimate from the same evidence on tap.
