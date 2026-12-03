# Berwarna Phase 3I.1 · Manual accuracy test

Use the existing Berwarna v0.9.0 ARM64 test APK. These procedures preserve the existing installation and data. One recent Android phone is the minimum for the pitch rehearsal. A second phone, preferably a different manufacturer or Android version, helps isolate range and camera behavior.

## Prepare

1. Record APK filename/version, device model, Android version, camera lens and position, room/lighting, distance, angle, torch state, and approximate time. Record the negotiated resolution, pixel format/range, matrix, AE/AWB or exposure metadata if a later diagnostic build reports it. Use “unavailable” for missing metadata.
2. Copy the [diagnostic chart](../mobile/tests/color_accuracy/fixtures/diagnostic-chart.png), [quadrants PNG](../mobile/tests/color_accuracy/fixtures/quadrants.png), [orientation-tagged PNG](../mobile/tests/color_accuracy/fixtures/quadrants-exif6.png), and [red/blue/red PNG](../mobile/tests/color_accuracy/fixtures/duplicate-regions.png) to Downloads or Photos. Keep them as files to preserve the pixels.
3. For a physical test, use a matte calibrated ColorChecker or another target with measured values if available. Record its dataset and specified illuminant. A neutral gray card is helpful for monitoring changes between lighting setups. Everyday objects without verified references provide consistency and naming feedback.
4. If you're photographing the chart displayed on a monitor, record the display and its brightness and label the run “screen-to-camera diagnostic”. Compare center targeting, layout and mode differences. The screenshot HEX is the ground truth only for the direct PNG import.

## Run

| Step | Actions and evidence |
|---|---|
| Digital Color Inspector | Open each PNG from **Dari galeri**. Tap the center of each quadrant and record RGB/HEX, name and quality. Normal image expected colors by reading order are `#B93630`, `#2D914D`, `#234FC5`, `#D8AF38`. With EXIF 6 the order is blue, red, yellow, green. Tap a letterbox margin and check that the reticle moves onto the nearest image edge. Open the red/blue/red fixture and compare a pure patch with a reticle that spans a boundary. |
| Live Single | Under steady neutral light, center a matte patch with margin inside the reticle. Record 10 s of screen video and three settled HEX readings, the name and quality, then switch between two patches three times. Time the switch from the first frame where the target fills the reticle until the label changes. Include navy/black, olive/brown, blue/purple, near-white, and strong red or green. Cover the lens briefly and record when the old label disappears. |
| Live Multi-color | Fill the view with three large matte blocks and toggle **Wilayah**. Count missed, merged or extra regions, and confirm each label point is on its own block. Reframe the scene with a tiny patch, a neutral background and a hard shadow in separate runs. Move the camera in a quick pan and check for labels left on the wrong area. Record a 10 s static segment and count label changes. |
| Focus Scan | From the same tripod position take three photos per condition, adjust the reticle to match the sampled part of Live, and record the measured HEX separately from the AI description. Take one image with a deliberately bright small target against a dark background. Compare results from the same ROI before and after the still preview appears. |
| Repeat under lighting changes | Use diffuse daylight, neutral indoor light, warm indoor light, dim light, then a reflective surface. Let exposure and white balance settle each time. Repeat torch off/on once, including a glare angle. Use one light source at a time for controlled comparisons. |
| Qwen and offline | On the same Wi-Fi as the laptop, verify the model in **Profil → Koneksi AI**. Run one two-color analysis, one poor-light result and one My Color DNA pair, then run the last one with personalization off. Save only the fixture and response required for the audit. Disable the test phone's network temporarily or disconnect the demo endpoint and repeat both Live modes. Restore the network afterward. |

For the first pass, log one row per target/mode/light/repeat. Use the screen recording for label flicker and response delay. Keep screen captures matching the table row so false positives can be reproduced.

```text
Run | device / camera | target + reference type | lighting / torch | mode | ROI or region
repeat | steady HEX | label / quality | switch delay ms | stale delay ms
anchors matched / missed / extras | reference reading (if measured) | notes / evidence
```

If comparing numeric ΔE00 across cameras, define the illuminant, traceable target and comparison method first. Report raw camera repeatability per fixed target and physical-color accuracy as separate results. Subjective naming should use agreed alternate labels and separate ambiguous samples. A physically validated chart run can establish whether matrix/range, white balance, exposure or ROI placement explains a mismatch in the affected phone.

For troubleshooting, prioritize the exact alternate shade, warning code, screenshot, and reproducible light/position. See the [audit findings](PHASE_3I_COLOR_ACCURACY_AUDIT.md) for the proposed fix order.
