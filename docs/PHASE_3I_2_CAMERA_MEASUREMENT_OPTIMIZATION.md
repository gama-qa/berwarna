# Berwarna Phase 3I.2 · Camera pipeline and color measurement optimization

Status: **digital fixtures, unit tests and a build are done; physical-device verification is not done** (no phone was attached; see [what remains](#physical-device-verification)).

Source of truth: the Phase 3I.1 [audit](PHASE_3I_COLOR_ACCURACY_AUDIT.md), [baseline](COLOR_ACCURACY_BASELINE.md) and [manual test](COLOR_ACCURACY_MANUAL_TEST.md). They are unchanged historical evidence. The baseline dataset (`3i1-v1`: 83 solid PNGs, 20 chart/spatial/decoder PNGs, `expected-results.json`) and the benchmark runner (`baseline.ts`) were **not touched**; both "before" and "after" below are runs of that same runner.

## What was changed, and why

| Audit ID | Confirmed defect | Root cause (plain words) | Fix | Verified by |
|---|---|---|---|---|
| CA-01 (P0) | 12 of 83 valid flat colors were marked **poor** and hidden in Live: pure red/green/blue/yellow/cyan/orange, peach, white, black ×3, navy-black. A bright red patch in a dark room was also "poor". | The engine called a pixel "blown out" when **any one** channel was ≥ 253, so a saturated red (255, 0, 0) looked like glare. Darkness was judged only on the **whole scene**, and "too dark" and "very bright" were both **unusable** even though a dark pixel cannot tell a black object from bad light. | (1) Blown out = **all three** channels ≥ 253. (2) Darkness warns only when **both** the target and the scene are dark (`max(scene, target)`), so a lit target in a dark room and a dark object in a lit room are not flagged. (3) `too_dark` and `overexposed_heavy` are now **uncertain**, not poor: the color is still named, with a warning that does not claim a cause the pixels cannot prove. | digital fixtures (benchmark), unit tests, Python tests |
| CA-02 (P0) | A 62.5 % red / 37.5 % blue region returned an **absent purple** (`#813F68`) with "good"; an equal split returned `#6E427B`; red at 67.5 % clipped returned gray `#777777`. | The inlier set was "the 70 % of pixels closest to the median". When two colors split the area, that 70 % always reached into the second color and the average landed between them. The spread test measured distance to the median, which is 0 when one color is a majority, so nothing was flagged. | Inliers are capped at **15 ΔE (Lab)** from the dominant color (same radius the region segmenter already uses). If the median fell between two colors, it re-centers on the nearest **real pixel**. A new `support` value (share of the target close to the measured color; the radius widens with noise so a noisy single color is not called mixed) feeds the existing mixed-color warnings: `< 0.75` uncertain, `< 0.6` poor. Result: the measured color is always a color that is really in the target. | experiment, benchmark, unit tests |
| CA-03 (P1) | Swatch RGB/HEX and Lab disagreed by up to 3.63 ΔE00; an expired region track was revived by a late update and kept the old color; alternating names kept the first name as if stable. | The stabilizer replaced only RGB/HEX after taking the median and kept the newest Lab/ΔE; the tracker expired tracks **after** matching; the hysteresis needs 3 in a row, which alternation never gives. | Lab and ΔE00 are recomputed from the displayed RGB (mismatch 3.629 → 0.004 ΔE00). Tracks expire **before** matching. If fewer than 4 of the last 6 readings agree with the shown name, the label becomes **uncertain** with "Warna terbaca berubah-ubah…". Time to switch to a new color is unchanged (250 ms at 125 ms cadence). | benchmark, unit tests |
| CA-05 (P1, backend only) | A fully transparent PNG with an sRGB ICC profile decoded to its hidden color (`#D02233`) instead of white. | The ICC conversion ran before alpha was flattened and dropped the alpha channel. | Flatten onto white first, then apply the ICC profile. | benchmark probe + pytest |

Files: `mobile/services/colorEngine.ts` (`analyzeImage`, `assessQuality`, `WARNING_MESSAGES`), `backend/color_engine.py` (same algorithm, same constants, same messages; `decode_image`), `mobile/services/liveScan.ts` (`createStabilizer`, Live wording), `mobile/services/liveRegions.ts` (`createRegionTracker.update`), `mobile/app/live.tsx` (diagnostic log only). The quality contract is unchanged: same `good | uncertain | poor`, same warning codes, same fields (`overexposed_fraction` now means the share of all-channel-clipped pixels). `mean_lightness` is still the scene's. No API field was added, so the backend API is compatible.

### What was deliberately not changed

- **YUV conversion (CA-09).** The audit found no plane-order, stride or channel-order defect, and the benchmark's synthetic YUV vectors still pass unchanged (24/83 exact, max 1 code, mean ΔE00 0.245). Whether a given phone delivers BT.601 or BT.709, limited or full range is **unmeasured**; Vision Camera exposes no matrix, and its range mapping treats "unknown" as full. Changing the matrix without a measured phone would risk breaking valid streams, so no conversion change was made. Instead Live now logs the stream's pixel format and one raw reading per second in test builds (see below), so one phone run decides it.
- **Coordinate mapping / ROI (CA-10).** All 18 geometry controls (Focus cover, Inspector contain, Live reticle, 8 affine/stride combinations) pass before and after; no geometry code changed. The real PreviewView-to-sensor transform still needs a device run.
- **Small target in a loose reticle / expanded ROI.** `small-patch-in-center` and `large-roi-background` still return the background. The background really is the dominant color of that area (98 % of it); sampling cannot know the user meant the 14 px patch. The existing `small_region` warning and "move closer" guidance remain the answer. These stay as honest limitations.
- Highlight rejection: glare pixels are still excluded when at least 30 % of the target remains (the glare control still returns the surface color with a warning). A white label covering most of a colored target is therefore still reported as the surface color with an "overexposed" warning, not silently.
- Color math, palette, multi-region segmentation, CA-04 (AI validators), CA-06 (palette coverage), CA-07, CA-08 (resampler rounding): out of scope for this phase.

## Controlled sampling experiment

`mobile/tests/color_accuracy/sampling-experiment.ts` (seeded noise, 36 synthetic ROIs of 1,600 pixels: uniform + noise σ 0/3/6, 95/5 to 62.5/37.5 mixes, 50/50, thirds, shading ±10/20/30 %, specular highlight, shadows). Result file: `results-3i2/sampling-experiment.json`.

| Method | Absent-color cases | Mean ΔE00 to the majority color | Max | Worst on uniform noise |
|---|---:|---:|---:|---:|
| A. baseline (median seed, 70th-percentile inliers) | 3 | 0.30 | 6.29 | 0 |
| **B. baseline, inliers capped at 15 (chosen)** | **0** | **0.01** | **0.20** | **0** |
| C. densest real pixel + mean-shift, R = 10 / 15 / 20 | 0 | 0.21 / 0.05 / 0.01 | 4.57 / 1.57 / 0.21 | 0.21 |

B is a one-line change to the existing method and is at least as accurate as the heavier clustering (C), so C was not adopted. Cap values 10, 15, 20 gave the same B result; 15 was kept because it is the radius the region segmenter already uses. A separate noise sweep on the production engine (σ = 3, 6, 10, 15, 20 per channel, 24 × 24 patches, 10 colors × 10 trials) showed no false "mixed colors" up to σ = 15, and 2 of 100 at σ = 20, the same count as before (the first version of `support`, with a fixed radius, did flag σ ≥ 15; that is why the radius widens with the measured spread).

## Before and after

Both runs: unchanged Phase 3I.1 runner and manifest, Windows 11, Node 24, Python 3.12 (`results-3i2/before.json`, `after.json`, `comparison.json`; `node mobile/tests/color_accuracy/compare-3i2.ts before.json after.json`). "Before" = commit `c65d83c` (clean); "after" = the working tree of this phase. Host timings measure function calls only, not device FPS. These are **digital fixtures**: they say nothing about physical camera accuracy.

| Metric | Before | After | Change | Samples / notes |
|---|---:|---:|---:|---|
| Exact RGB, mobile / backend | 83 / 83 | 83 / 83 | 0 | 83 solid PNGs |
| Mean / max RGB channel error | 0 / 0 | 0 / 0 | 0 | 249 channels |
| CIEDE2000 mean / median / p95 | 0 / 0 / 0 | 0 / 0 / 0 | 0 | flat colors have no error to remove |
| Live Single (synthetic YUV): exact RGB, mean ΔE00, p95 | 24, 0.245, 0.596 | 24, 0.245, 0.596 | 0 | conversion intentionally unchanged |
| Family correct (before quality filtering) | 67 / 67 | 67 / 67 | 0 | |
| Accepted name (before quality filtering) | 80 / 83 | 80 / 83 | 0 | the 3 misses (cyan, gold, khaki) are palette-coverage items (CA-06) |
| Quality good / uncertain / **poor** (valid solids) | 65 / 6 / **12** | 72 / 11 / **0** | poor −12 | every solid is a valid flat color |
| Live Single: families / names actually **delivered** (poor hides the label) | 57 / 69 | **67 / 80** | +10 / +11 | of 67 / 83 |
| Probes with an expected color matched | 12 / 16 | **14 / 16** | +2 | `clipped-red-majority`, `transparent-with-srgb-icc` fixed; remaining misses are the two "dominant background" cases above |
| Probes with an expected quality matched | 2 / 3 | **3 / 3** | +1 | `lit-foreground-dark-scene` now good |
| Mixed ROI returns an absent color | `equal-split` `#6E427B`, `duplicate-regions` `#813F68`, `three-regions` `#595F66`, `hard-shadow` `#842E2A`, `neutral-shadow` `#7E7E7E`, `grid-boundary-1px` `#6E437B` | none: every result is a color present in the target | | 6 mixed probes |
| Mobile vs backend identical (rgb/hex/lab/family/quality/warnings) | 106 / 106 / 106 / 107 / 107 / 107 of 107 | same | 0 | |
| Mobile vs backend identical: palette label | 107 / 107 | 106 / 107 | −1 | one exact 50/50 tie (`neutral-shadow`): both engines call it uncertain/poor, but the equally supported color picked can differ because the two resamplers round differently (CA-08) |
| ROI / geometry controls | 18 / 18 | 18 / 18 | 0 | no geometry code changed |
| Spatial multi-color targets found (Live / snapshot) | 15 / 18, 15 / 18 | 15 / 18, 15 / 18 | 0 | extras 3 / 4 unchanged; misses are the by-design limits |
| Swatch RGB vs Lab mismatch (same-name jitter) | 3.629 ΔE00 | 0.004 | −3.625 | |
| Time to switch to a new color | 250 ms | 250 ms | 0 | at 125 ms cadence |
| Alternating names flagged unstable | no | yes | | |
| Expired region track revived | yes | no | | |
| Engine time per measurement (host, median / p95) | 0.59 / 1.30 ms | 0.91 / 1.76 ms | +0.32 / +0.46 | extra pass for target lightness and support; Live Single 0.14 → 0.19 ms. The measured reticle budget on the phone is ~7 ms, so this is small, **but it was not re-measured on a phone** |

Also unchanged and still passing: 34 / 34 published CIEDE2000 pairs, 83 / 83 exact solids, parity of the two engines on 18 parity fixtures and 14 live patches.

Parity fixtures that were regenerated (`mobile/tests/fixtures/parity/manifest.json`, `live_patches.json`; PNGs byte-identical): the **Python engine is the oracle**, so after porting the change identically the oracle's output was re-exported. Exactly these entries changed and nothing else: `solid_navy`, `dark_scene` (poor → uncertain, new `too_dark` text), `overexposed` (poor → uncertain, new text), `mixed_stripes` (invented caramel `#A35728` → real red cluster `#E61E1E`), plus the matching Live patches. Tests that asserted the old contract were updated with the reason in their names (`liveRegions` dark region, `liveScan` dark patch / poor-warning text, Python dark / overexposed tests).

## New regression tests

`mobile/tests/measurement3i2.test.ts` (12 tests) and 3 new Python tests (two more were rewritten for the new contract). Expected values are the inputs put in, never engine output: saturated primaries exact and good; flat black/white named and uncertain; lit target in dark scene good; dark object in lit scene not flagged; glare control still warned; majority color wins at 62.5/85/95 %; no-majority result is poor and still a real color; mostly-clipped red no longer gray; noise σ ≤ 15 and a gradient not flagged mixed; stabilizer record coherent; alternating names flagged; steady scene and a real switch not flagged; expired track not revived; transparent PNG with and without ICC. Full suite: 213 mobile tests and 68 backend tests pass; `npm run typecheck` passes.

## Performance

No change to frame handling, sampling frequency, native code or allocations in the worklet. The only cost is the extra host time in the table. On a phone the reticle (7.1–7.5 /s at 6–8 ms) and regions (3.0–3.2 /s at 14–22 ms) rates measured in Phase 3C/3D remain the reference; **re-measure with the new build** (`[LiveScan] perf` lines in logcat) before claiming no regression.

## Qwen and personalization

Not modified. Qwen still receives the engine's measured colors through the unchanged context pipeline. One consequence to be aware of: dark regions are now `uncertain` instead of `poor`, so the Live AI sheet is no longer blocked for a scene that is only dark objects (it is still blocked when every region is poor). No stored user data (profile, My Color DNA, feedback, collection) is read or migrated.

## Physical-device verification

**Not performed.** No phone was connected to this PC during the phase, and the emulator camera returns black frames, so nothing in the table above is a statement about real camera accuracy. A test APK was built with the existing workflow (v0.9.1, versionCode 14, `LIVE_PERF_LOG` still true). To verify:

1. `adb install -r Berwarna.apk` (keeps data; never uninstall).
2. Follow [COLOR_ACCURACY_MANUAL_TEST.md](COLOR_ACCURACY_MANUAL_TEST.md). New in this build, `adb logcat -s ReactNativeJS` prints once per run `[LiveScan] stream pixelFormat=… limitedRange=…` and once per second `[LiveScan] reading #HEX name q=… warn=… L=… spread=… clip=…`.
3. Settles CA-09: point Live Single at a matte white/gray/black card and a saturated chart patch under steady light. If the pixel format ends with `-video` and black reads far from ~0 or white far from ~255, or hues are consistently shifted, the matrix/range assumption is wrong for that phone. Record it and decide a conversion change from that evidence, not before.
4. Check the intended gains on the phone: a black object and a white object are now **named with an uncertainty note** instead of hidden; a bright saturated object (red cup, green leaf) is "good"; a reticle half on red and half on blue says "banyak warna"/uncertain instead of naming purple; hold between two near names and expect "berubah-ubah".
5. Re-measure frame / reticle / region rates and compare with the Phase 3C/3D numbers.

## Remaining limitations

- Flat white and flat black are `uncertain`, not `good`: a single image cannot separate a white object from clipped glare, or a black object from missing light. Live Single has no scene context (the reticle patch is the whole "image"), so a black object in a bright room is also `uncertain` there; Focus Scan and Inspector, which see the whole photo, do not have this limit. A cheap whole-frame brightness sample from the existing Y plane would remove it; it was not added without a phone to verify it.
- The mixed-color thresholds (`support` < 0.75 uncertain, < 0.6 poor, radius 15, widened to 2.5 × spread) are set from synthetic experiments and the digital benchmark, not from physical captures.
- Highlight exclusion can still choose the surface over a white label that covers most of the target; the warning is shown.
- Palette coverage and acceptable-name agreement (CA-06), AI field-level grounding (CA-04), resampler parity (CA-08) and multi-region algorithm limits (CA-07) are untouched.

## Recommended Phase 3I.3

1. Run the physical protocol on the demo phone and settle CA-09/CA-10 with real readings (this build is ready for it).
2. If Live Single's missing scene context matters in the demo, sample whole-frame lightness from the Y plane and pass it as `sceneLightness`.
3. Then CA-04 (Qwen field-level grounding), because the pitch shows AI, and CA-06 after the owner agrees on acceptable names.
