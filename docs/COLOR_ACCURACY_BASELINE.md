# Berwarna Phase 3I.1 · Color accuracy baseline

Measured on 3 December 2026. The audit used base commit `4fe59fc4abd71a39cd2f460a9015aadc55526ce3`. The starting checkout had 37 modified tracked paths and 15 untracked entries. The [starting worktree](../mobile/tests/color_accuracy/baseline-worktree.txt) and [source and fixture hashes](../mobile/tests/color_accuracy/baseline-results.json) identify the actual working build.

## Reproduce

From the repository root, with the existing mobile dependencies, Node 24 and the backend Python environment installed:

```bash
node mobile/tests/color_accuracy/baseline.ts /tmp/berwarna-baseline.json
node mobile/tests/color_accuracy/grounding.ts /tmp/berwarna-grounding.json
(cd mobile && npm test && npm run typecheck)
(cd backend && .venv/bin/python -m pytest -q)
```

The second command needs the running local Berwarna backend and its configured Ollama model. It accepts `BERWARNA_BENCH_URL` for a loopback port and uploads only audit images. Both runners accept `PYTHON` if the backend executable is outside `backend/.venv`. The checked-in PNGs are the frozen inputs. Regenerate them only when preparing a new dataset version using `backend/.venv/bin/python mobile/tests/color_accuracy/fixtures.py --generate`.

The run used macOS 26.5.1 (Darwin 25.5.0, ARM64), Node 24.15.0, Python 3.12.16, Pillow 13.0.0, NumPy 2.5.5, scikit-image 0.26.0 and OpenCV 5.1.0. The live endpoint reported Qwen 3.5 4B with vision support. ADB listed the Android 36 emulator and zero physical phones.

## Dataset and scoring

Dataset `3i1-v1` includes 83 solid 64 × 64 sRGB samples and 20 chart, spatial and decoder PNGs. Fixture and manifest hashes are in [baseline-results.json](../mobile/tests/color_accuracy/baseline-results.json). The [manifest](../mobile/tests/color_accuracy/expected-results.json) defines RGB, HEX, and provisional Indonesian acceptable names by hand before running the classifiers. Family score uses 67 samples with an assigned family. The 16 marked boundaries, including cyan, have explicit acceptable names and are included in naming, pixel and quality totals. They have no family vote. The vocabulary and shades were selected by one reviewer, so use a separately labeled, held-out sample set before making an accuracy claim or adopting these thresholds as a release gate.

| Metric | Mobile RGB engine | Python RGB engine | Live Single, synthetic YUV |
|---|---:|---:|---:|
| Exact RGB | 83/83 | 83/83 | 24/83 |
| Mean / max absolute channel error (249 channels per mode) | 0 / 0 | 0 / 0 | 0.281 / 1 |
| ΔE00 mean / median / p95 / max (83 samples) | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 | 0.245 / 0.235 / 0.596 / 1.128 |
| Correct family before quality filtering | 67/67 | 67/67 | 67/67 |
| Accepted name before quality filtering | 80/83 | 80/83 | 80/83 |
| Accepted name on ambiguous cases alone | 13/16 | 13/16 | 13/16 |
| Good / uncertain / poor | 65 / 6 / 12 | 65 / 6 / 12 | 65 / 6 / 12 |
| Host processing median / p95 (ms) | 0.707 / 1.639 | 1.404 / 1.600 | 0.173 / 0.374 |

Exact means all three channels equal input bytes. Error ΔE00 compares the expected and output RGB in an independent W3C-derived D65 Lab space. P95 uses nearest rank. A confidence or quality flag never removes a sample from the pixel or naming denominators. Live Single included two controlled pushes into the production stabilizer. Counting a suppressed label as undelivered gives **57/67 families and 69/83 accepted names**. Host timing measures function calls, excluding input decode and fixture encoding. Live Single timing includes unpacking the patch and both stabilizer pushes. These timings measure neither device FPS nor shutter-to-result latency.

The three name misses occurred in the boundary set across all paths. `#00FFFF` returned **Hijau mint**, `#D7B468` returned **Kuning emas**, and `#B1A49A` returned **Khaki**. The machine results give each sample's actual Lab, reference ID/HEX and distance, quality, warnings, runtime, and failed criteria. Reference distance to the palette is a different metric from pixel-error ΔE00.

## Math, parity, ROI and sampling

- Independent sRGB/D65 comparison over the solids found max Lab component error **0.01205** for full-precision mobile and **0.011112** for Python's rounded reported Lab. Both engines passed **34/34** published CIEDE2000 pairs within 0.0001 of the authors' four-decimal results. Worst absolute error was 0.0000495 for both. [W3C color conversion reference](https://www.w3.org/TR/css-color-4/#color-conversion-code) · [Sharma, Wu and Dalal published test data](https://www.hajim.rochester.edu/ece/sites/gsharma/ciede2000/)
- For **107 identical decoded byte inputs** (83 solid and 24 probes), RGB, HEX, reported LAB and nearest-reference ΔE00 matched in 106. Palette ID follows the identical order and label in the machine results. Family, name, quality level and warning codes matched in 107. The brightness ramp gave mobile `#808080` and Python `#828282`, nearest distance 3.66 vs 2.90. The 160 px ROI buffers differed in 22,080 of 76,800 channel bytes by at most one code. Feeding both buffers to the same TS engine reproduced the full two-code representative difference. The transparency probes exercise Python decoding first and then share its decoded bytes with both engines. The expected-color check detects lost alpha before parity is evaluated.
- Geometric controls passed **2/2 Focus cover**, **5/5 Inspector contain** (including y-letterbox clamp, rotated/resized PNG, and Python-applied EXIF 6), and **3/3 Live reticle**. All seven still-image controls matched independently calculated crop bounds exactly. Eight synthetic affine/stride combinations (rotation, mirror, crop and identity in planar-limited and padded-semiplanar-full layouts) passed all 32 quadrant matches within 2 RGB codes per channel. This verifies the app's sampling functions given mapped points. The actual PreviewView-to-sensor transform and Android image-import native decode still require device runs.
- An isolated **14 px** target measured correctly in a 12 px tight ROI with `small_region`. The same target centered inside a 96 px reticle disappeared into a blue background and returned `good`. Expanding a correct green foreground ROI to the whole frame returned the background as `good`. Equal red/blue split returned the absent intermediate `#6E427B` with `mixed_colors_heavy`. Red/blue/red with 62.5% red returned `#813F68` with spread 0 and `good`. A bright red patch in a dark scene measured exact RGB and was marked `too_dark` even though no ROI pixels were dark.
- The known BT.601 full and limited tests had max 1 code per channel across 9 inputs each. With BT.601 limited data interpreted as full, max error was 20 and black/white became 16/235. BT.709 limited data processed with BT.601 reached 22, where pure red became [233, 0, 2]. The dataset does not establish the matrix or range on any phone. [ITU-R BT.601](https://www.itu.int/rec/R-REC-BT.601/en) · [ITU-R BT.709](https://www.itu.int/dms_pubrec/itu-r/rec/bt/R-REC-BT.709-6-201506-I%21%21PDF-E.pdf#page=6)
- Color Compare reused measured Lab and the published-pair engine. Controlled end-to-end comparisons returned 0 for a repeated sample, 8.05 for beige/cream (`similar`), 22.87 for olive/wood (`different`), and 18.33 for navy/black with category `uncertain` because the black input was marked `poor`. Categories are product heuristics.

## Regions, anchors and time

A spatial match requires a distinct expected target, its anchor inside the target, bounding-box IoU ≥ 0.75, and every RGB channel within 2 codes. Expected targets cover eight scenes including four quadrants, a small patch, a foreground-only test, and a one-surface shadow challenge. These explicit task expectations make the product cap and semantic limits visible. Live supplied a synthetic padded YUV frame and production block sampling. Snapshot used the production still RGB sampler.

| Spatial check | Live Multi-color | Snapshot Multi-color |
|---|---:|---:|
| Targets found | 15/18 | 15/18 |
| Missed targets | 3 | 3 |
| Extra candidates vs task expectations | 3 | 4 |
| Live anchors inside their own segmentation mask | 18/18 | — |
| Host median / max for 8 samples (ms) | 0.917 / 3.074 | 1.462 / 3.712 |

Both paths missed the fourth quadrant by design, the 14 px patch under the area floor, and the full synthetic shadowed-surface target, which was split into two gray regions. Both surfaced an extra background candidate. The snapshot path also reported an extra full-height narrow strip for a one-pixel boundary offset due to RGB block averaging. Live recovered all three disconnected regions in red/blue/red even though the full ROI averaged them.

At simulated 125 ms reticle cadence, startup took two readings (125 ms from first input) and the abrupt switch took three consecutives (250 ms from first new input). A static 12-reading sequence and same-name jitter had zero label changes. Alternating colors held the first label for all subsequent readings. One `poor` reading cleared immediately and reacquisition took two new readings. The pure stabilizer returned stale after 1,200 ms of no readings, evaluated at 1,201 ms. The screen checks on a 400 ms interval. Same-label history produced **3.629 ΔE00** mismatch between the swatch RGB and returned Lab on this fixture. Region tracks normally expire after 800 ms. Without an intervening tick, a same-position update at 901 ms reused the expired ID and kept the previous color. Live's intervals are nominal 125–500 ms for the reticle and 300–1,000 ms for regions. Physical frame, UI and thermal rates remain open.

## Real Qwen baseline

All 10 synthetic requests (8 Live and 2 Focus) returned HTTP 200 and passed the existing parser/validator. Median client response **11.61 s**, range **8.17–23.67 s**. Live replaced two summaries with a deterministic summary and removed one DNA paragraph. Two forced attachment/measurement conflicts preserved the measured color in the generated descriptions. The all-poor fixture bypassed the UI gate as a validator control. The sample also contained unsupported prose, a guessed object and truncated fields, reviewed in the audit. Inspect raw and post-validator text in [grounding-results.json](../mobile/tests/color_accuracy/grounding-results.json). These requests used the real server, same prompts, schemas and validators, and fixture PNG uploads. Phone JPEG preparation, camera interaction, fallback inference on the phone, and screenshot-to-request latency remain open.

## Verification

Fixture regeneration reproduced all 103 PNGs byte for byte. A second baseline run reproduced all non-timing results. TypeScript and targeted Expo ESLint passed on the audit code. The existing suites passed 201 mobile tests and 65 default backend tests. Backend pytest deselected one live-marked test and reported the existing Pydantic field-name warning. The real ten-request grounding benchmark ran separately. Full-worktree ESLint reported 17 existing errors and Expo Doctor reported 19/20 checks, with the package-version check flagging the installed `react-native-worklets`, `expo` and `expo-router` versions. The available emulator is outside the physical-device denominator. Refer to [manual testing](COLOR_ACCURACY_MANUAL_TEST.md) for the next run.
