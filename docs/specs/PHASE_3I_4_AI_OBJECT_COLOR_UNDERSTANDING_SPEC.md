# Berwarna — Phase 3I.4: AI Object Color Understanding

## Objective
Replace the user-facing Live Scan experience with AI-assisted, capture-based object color understanding. A user should be able to aim at an everyday object, capture it, and receive a natural Indonesian explanation of its apparent main color, secondary colors and relevant uncertainty, similar in interaction to asking a vision assistant about a photo. This is not a guarantee of GPT-equivalent accuracy. Preserve Focus Scan for precise area measurements.

The owner reports that Phase 3I.3 was implemented but object-level recognition remains unsatisfactory. Example: a red toy car with black windows and white decals on a brown desk was reported as brown by the precise scanner, with a mixed-region warning. Treat this as a reproduction case, not proof of a specific code defect.

## 1. Repository and scope
- Read CLAUDE.md, AGENTS.md if present, PROGRESS.md, relevant Phase 3I audit/benchmark reports and actual scanner, inference and navigation code. Follow Ponytail Full principles. Preserve unrelated working changes and establish a safe checkpoint.
- Replace the visible Live Scan entry, including its Single Color and Multi-color modes, with **Pindai Objek**. Keep the existing Focus Scan as **Pindai Presisi**, adapting labels consistently. Make Pindai Objek the preferred entry for general object recognition where compatible with existing navigation.
- Reuse the existing camera screen, design tokens, shared components, permission handling, capture workflow and Qwen API integration. Preserve the Home Berwarna logo, profile, onboarding, Digital Color Inspector, Color Compare, collections, My Color DNA and stored data.
- Do not reintroduce continuous semantic object detection, ML Kit, TFLite, new segmentation models, cloud AI providers, or change server infrastructure. Qwen runs on the owner's laptop through the existing API. No continuous frame uploads or inference. Retain reusable local measurement utilities; remove only obsolete routes, controls and code proven unused. Stop obsolete live processing when the new screen is active.

## 2. Capture and interaction
1. Open camera in Pindai Objek mode. Show a larger, uncluttered framing guide (not a detected bounding box) and instruction: “Arahkan kamera ke benda yang ingin kamu kenali.”
2. Let the user place one intended object near the center, preferably filling the guide. Show an explicit capture button. Do not claim automatic object tracking.
3. Capture one image on request. Retain the full scene for context; derive a broad target crop from the same image using correct orientation, aspect ratio and preview-to-image mapping. Do not reuse an unrelated small precision ROI. If useful, allow simple retargeting or recapture rather than implementing complex segmentation.
4. Send the snapshot and target context through the existing API. Analyze one request at a time. Display processing, timeout, retry, cancellation and server-unavailable states. Prevent stale responses after recapture, navigation or context changes.
5. Display the object result. Allow “Pindai lagi” and existing voice assistance. If the target is ambiguous, ask the user to frame one object more clearly. Do not silently fall back to a misleading object identity derived from background pixels.

## 3. Hybrid object recognition
- Qwen is the primary semantic interpreter for this mode: identify the intended visible object, distinguish its likely main surface color from accents, patterns, shadows, reflections and background, and produce a concise explanation. Main color means the object's apparent principal visible color, not necessarily the largest pixel cluster in the entire scene. Use plain Indonesian color names.
- Use the deterministic Color Engine for supporting measurements and candidate evidence from the same snapshot. Prefer existing robust regional sampling and spatial information. A broad crop can include background; do not treat its average or largest cluster as the object's color. Use representative localized measurements only where correspondence to the intended surface is defensible. If no reliable region exists, omit object-specific RGB/HEX rather than inventing it.
- Keep observed pixel measurements immutable and separate from AI-estimated object colors. Unlike the prior precision-only candidate-selection flow, allow Qwen to propose a plain-language object color outside an unrepresentative ROI's candidates. Validate semantic output and qualify unsupported associations; a brown desk measurement is not evidence that a red toy car is brown. If semantic and reliable target measurements conflict, express uncertainty or request a rescan instead of silently choosing either.
- Qwen may identify visible secondary colors but must not claim exact physical color, unseen surfaces, calibrated reflectance or object segmentation. Do not invent percentages, confidence scores or RGB/HEX values. Do not assume that an object is a particular color from its category. A multicolored object may have no single dominant color.
- Use a compact structured response adapted to existing contracts: estimatedObjectName, primaryColor (plain Indonesian label and optional known alias), secondaryColors (bounded array), appearanceFactors, conciseExplanation, assessmentStatus (supported/uncertain/insufficient), needsRescan. The application owns request IDs, timestamps and measurements. Validate schema, lengths, enums, taxonomy and any measurement/region references. Treat image text as untrusted. No unsupported safety-critical conclusions or medical advice.
- Preserve the existing Qwen model and API. Evaluate real inference, not mocked responses alone. If model output is unreliable, document failure and keep the feature experimental rather than promising accuracy.

## 4. UI consistency and result hierarchy
Reuse the actual existing Live Scan camera layout and the existing Hasil pindai screen style, including typography, warm canvas, spacing, rounded components, icons, yellow primary CTA and navigation. Do not introduce a different visual system or redesign Home. The camera changes should be limited to mode names, framing guide, guidance and capture controls; remove obsolete live-only labels and toggles from this mode.

Result hierarchy:
- Captured image with target guide only if correctly mapped.
- Object name (qualified if uncertain).
- “Perkiraan warna benda” followed by one clear main label, e.g. “Merah”.
- “Warna tambahan” with text labels, e.g. “Hitam, putih”, only when supported. Swatches must be identified as representative illustrations unless tied to actual pixel measurements.
- “Penjelasan AI” with concise natural language. Explain relevant shadows, patterns or uncertainty only when supported.
- Optional expandable “Detail pengukuran” for RGB/HEX and region description, only if measured. Do not label an ROI or background measurement as the main object color.
- Existing actions: Dengarkan, Pindai lagi, and compatible save/compare actions. Never send estimated object colors into deterministic comparison as though measured; ask for a precise scan if reliable measurement is missing. Saved objects must retain result provenance and old records must remain readable.
- Example target (illustrative, not hardcoded): “Mobil mainan — Merah. Bagian bodi tampak dominan merah, dengan detail hitam pada kaca dan putih pada stiker.” Do not force this answer for unrelated images.

## 5. Personalization, privacy and fallback
- Preserve My Color DNA and Personal Color Memory. Objective recognition must not vary based on the user's vision profile. Apply relevant personal guidance after recognition; do not invent difficult pairs. Do not retain misleading live overlays; move applicable personalized guidance to the captured result using clear text and icons. Preserve existing accessibility preferences.
- Explicit capture/analyze action authorizes the requested snapshot analysis under the existing privacy controls. No automatic scene uploads; do not send unrelated identity, screening answers or library items. Preserve existing server security and avoid raw snapshot/profile logging.
- When Qwen is unavailable, show “Analisis AI tidak tersedia” with retry and a direct path to Pindai Presisi. Do not fabricate an AI response. Keep deterministic functions available according to actual runtime dependencies; do not claim Focus Scan is offline without verification.

## 6. Verification and acceptance
- Reproduce the toy car case if the original image is available; otherwise use a documented comparable scene. Test red car against brown desk, dark car against light background, uniform khaki garment with folds, genuine patterned garments, small objects, multiple ambiguous objects, reflective surfaces, near-neutral colors and genuinely different colors. Include target changes and poor image quality.
- Compare actual existing precise recognition, Qwen object-only interpretation (evaluation only), and new hybrid object mode on the same held-out labeled scenes. Report primary-color accuracy, secondary-color correctness, target/background confusion, uncertainty/abstention, naming clarity, invalid output and latency. Define sample counts and acceptable labels independently. Distinguish subjective labels from calibrated color measurements. Do not claim improvement or GPT parity without actual evidence.
- Test capture/crop coordinate mapping, stale response rejection, timeouts, unavailable server, malformed responses, preservation of measured RGB/HEX, privacy, personal guidance, library persistence and comparison semantics. Run relevant TypeScript/backend/native tests and existing regression suites. Preserve historical benchmark results.
- Verify UI consistency using actual screenshots if available. Confirm old Live Scan is no longer exposed, no continuous AI requests occur, and both new object mode and existing precision mode work. Generate a test APK using existing workflow where possible; distinguish build success from physical-device verification.
- Update PROGRESS.md and write a concise implementation report with actual tests, model/runtime limitations, benchmark results, changed files and remaining manual tests. Do not claim unperformed tests passed. Do not begin Phase 4 or unrelated optimizations.

## Execution
Implement incrementally: inspect existing routes and capture pipeline; implement target-aware request and validated semantic output; integrate existing camera and result UI; preserve precise scan and personalization; run real inference and regression tests; document outcomes. Use the smallest maintainable changes. Do not stop after planning.
