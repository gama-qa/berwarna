/**
 * Phase 3I.3 tests: surface estimate (services/colorIdentity.ts) and the Qwen hybrid validator (services/colorSemantic.ts).
 * Pure: no inference. Scenes are synthetic with a known true surface color; expected values are those inputs, never engine output.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { analyzeImage, buildPalette, type ReferenceColor, type RgbImage } from '../services/colorEngine.ts';
import { describeEstimate, recognizeSurface } from '../services/colorIdentity.ts';
import { applyAssessment, buildSemanticRequest, validateAssessment, type SemanticColorAssessment } from '../services/colorSemantic.ts';

const palette = buildPalette(
  (JSON.parse(readFileSync(new URL('../constants/colors.json', import.meta.url), 'utf8')) as { colors: ReferenceColor[] }).colors,
);
const FULL = { x: 0, y: 0, width: 1, height: 1 };
type Rgb = [number, number, number];

const toLinear = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4;
const toSrgb = (v: number) => Math.round(Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);

/** A surface of `rgb` lit by `shade(x, y)` (a multiplication in linear light, what folds and shadows do), with tiny deterministic texture. */
function lit(rgb: Rgb, shade: (x: number, y: number) => number, size = 96): RgbImage {
  const data = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const s = shade(x / size, y / size);
      const jitter = 1 + (((x * 7 + y * 13) % 5) - 2) * 0.004;
      for (let c = 0; c < 3; c++) data[(y * size + x) * 3 + c] = toSrgb(toLinear(rgb[c]!) * s * jitter);
    }
  return { width: size, height: size, data };
}
const recognize = (img: RgbImage, roi = FULL) => recognizeSurface(img, palette, roi, analyzeImage(img, palette, roi));

const KHAKI: Rgb = [190, 172, 128];

test('folds: a target with bright and dark parts of the SAME chromaticity is estimated from its bright part', () => {
  const img = lit(KHAKI, (x, y) => 0.74 + 0.2 * Math.sin(2 * Math.PI * (x * 1.3 + y * 0.45)) + 0.11 * Math.sin(2 * Math.PI * (x * 3.1 - y * 1.2) + 1));
  const rec = recognize(img);
  assert.equal(rec.surfaceEstimate.status, 'supported');
  assert.equal(rec.surfaceEstimate.colorFamily, 'krem');
  assert.ok(rec.surfaceEstimate.estimatedHex, 'a lit part was measured, so an estimated HEX exists');
  // the estimate is close to the true lit surface, and clearly lighter than what was observed on average
  const [er, eg, eb] = rec.surfaceEstimate.estimatedRgb!;
  assert.ok(Math.abs(er - 190) <= 22 && Math.abs(eg - 172) <= 22 && Math.abs(eb - 128) <= 22, `${rec.surfaceEstimate.estimatedHex}`);
});

test('the observed measurement is never altered by the estimate', () => {
  const img = lit(KHAKI, (x) => 0.5 + 0.5 * x);
  const color = analyzeImage(img, palette, FULL);
  const before = JSON.stringify(color);
  const rec = recognizeSurface(img, palette, FULL, color);
  assert.equal(JSON.stringify(color), before);
  assert.deepEqual(rec.observed.measured_rgb, color.measured_rgb);
  assert.equal(rec.observed.measured_hex, color.measured_hex);
});

test('uniform dim light gives no evidence: no estimated HEX, and a cross-family doubt is stated instead of a confident name', () => {
  const rec = recognize(lit(KHAKI, () => 0.55));
  assert.equal(rec.surfaceEstimate.estimatedHex, undefined);
  assert.notEqual(rec.surfaceEstimate.status, 'unavailable');
  if (rec.surfaceEstimate.status === 'uncertain') assert.ok(rec.candidates.length >= 2 && rec.candidates.length <= 3);
  assert.ok(rec.candidates.length <= 3);
});

test('an evenly lit genuine color is kept as measured (no correction, no invented shadow)', () => {
  for (const rgb of [[124, 78, 48], [32, 42, 84], [200, 40, 48]] as Rgb[]) {
    const rec = recognize(lit(rgb, () => 1));
    assert.equal(rec.surfaceEstimate.estimatedHex, undefined, `${rgb}`);
    assert.equal(rec.surfaceEstimate.method, 'local_estimation');
  }
});

test('near-black stays near-black: nothing is lightened', () => {
  const rec = recognize(lit([22, 22, 24], () => 1));
  assert.equal(rec.surfaceEstimate.status, 'supported');
  assert.equal(rec.surfaceEstimate.estimatedHex, undefined);
  assert.equal(rec.surfaceEstimate.colorFamily, 'hitam');
});

test('genuine multi-color and similar-color patterns are not merged into one color', () => {
  const stripe = (a: Rgb, b: Rgb): RgbImage => {
    const x = lit(a, () => 1);
    const y = lit(b, () => 1);
    const out = new Uint8Array(x.data);
    for (let row = 0; row < 96; row++) for (let col = 0; col < 96; col++) if (Math.floor(col / 12) % 2) for (let c = 0; c < 3; c++) out[(row * 96 + col) * 3 + c] = y.data[(row * 96 + col) * 3 + c]!;
    return { width: 96, height: 96, data: out };
  };
  assert.equal(recognize(stripe([200, 40, 48], [36, 88, 200])).surfaceEstimate.status, 'unavailable'); // engine: mixed colors
  assert.equal(recognize(stripe([112, 112, 52], [124, 78, 48])).surfaceEstimate.status, 'unavailable'); // similar colors
});

test('copy: an estimate is always labelled apart from the measurement; nothing is shown when there is nothing to add', () => {
  const folded = recognize(lit(KHAKI, (x, y) => 0.74 + 0.2 * Math.sin(2 * Math.PI * (x * 1.3 + y * 0.45)) + 0.11 * Math.sin(2 * Math.PI * (x * 3.1 - y * 1.2) + 1)));
  const copy = describeEstimate(folded)!;
  assert.equal(copy.title, 'Perkiraan warna benda');
  assert.match(copy.measured, /^HEX terukur: #[0-9A-F]{6} · RGB terukur: \d+, \d+, \d+$/);
  assert.match(copy.estimatedHex ?? '', /^#[0-9A-F]{6}$/);
  assert.equal(describeEstimate(undefined), null);
  assert.equal(describeEstimate(recognize(lit([124, 78, 48], () => 1))), null);
});

// ---- Qwen assessment and the hybrid validator ---------------------------------------------------------

function ambiguous() {
  const rec = recognize(lit(KHAKI, () => 0.55));
  assert.equal(rec.surfaceEstimate.status, 'uncertain', 'fixture premise');
  return rec;
}
const now = { requestId: 'r1', sceneId: 's1' };
const answer = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ selectedCandidateId: null, assessment: 'ambiguous', possibleFactors: ['shadow'], explanation: 'Bagian ini tampak terkena bayangan.', needsRescan: false, ...over });

test('assessment validation: enums, candidate ids, lengths and request/scene association are all enforced', () => {
  const rec = ambiguous();
  const req = buildSemanticRequest(rec, 'r1', 's1');
  const id = req.candidates[1]!.id;
  assert.equal(validateAssessment(answer({ selectedCandidateId: id, assessment: 'supports_candidate' }), req, now).ok, true);
  assert.deepEqual(validateAssessment(answer({ selectedCandidateId: 'merah_marun_palsu' }), req, now), { ok: false, reason: 'unknown_candidate' });
  assert.deepEqual(validateAssessment(answer({ assessment: 'sangat_yakin' }), req, now), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateAssessment(answer({ possibleFactors: ['hantu'] }), req, now), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateAssessment(answer({ explanation: 'x'.repeat(300) }), req, now), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateAssessment('bukan json', req, now), { ok: false, reason: 'invalid_json' });
  assert.deepEqual(validateAssessment(answer(), req, { requestId: 'r2', sceneId: 's1' }), { ok: false, reason: 'stale' });
  assert.deepEqual(validateAssessment(answer(), req, { requestId: 'r1', sceneId: 's2' }), { ok: false, reason: 'stale' });
});

test('an English explanation is dropped (the app speaks Indonesian) but the structured fields still count', () => {
  const rec = ambiguous();
  const req = buildSemanticRequest(rec, 'r1', 's1');
  const checked = validateAssessment(answer({ explanation: 'The image appears to be a light brown fabric.' }), req, now);
  assert.ok(checked.ok && checked.value.explanation === '');
});

function valid(over: Partial<SemanticColorAssessment> = {}): SemanticColorAssessment {
  return { selectedCandidateId: null, assessment: 'ambiguous', possibleFactors: [], explanation: 'Mungkin bayangan.', needsRescan: false, ...over };
}

test('hybrid: a reliable local result is never replaced; Qwen only explains', () => {
  const supported = recognize(lit([124, 78, 48], () => 1));
  const out = applyAssessment(supported, valid({ selectedCandidateId: 'khaki', assessment: 'supports_candidate' }), true);
  assert.equal(out.effect, 'unchanged');
  assert.equal(out.recognition, supported);
});

test('hybrid: with selection OFF (the default) a valid pick does not change the result', () => {
  const rec = ambiguous();
  const pick = rec.candidates[1]!.id;
  const out = applyAssessment(rec, valid({ selectedCandidateId: pick, assessment: 'supports_candidate' }));
  assert.equal(out.effect, 'unchanged');
  assert.equal(out.recognition.surfaceEstimate.status, 'uncertain');
});

test('hybrid: with selection ON, a valid supported candidate settles an ambiguous result but never touches the measurement', () => {
  const rec = ambiguous();
  const pick = rec.candidates[1]!;
  const out = applyAssessment(rec, valid({ selectedCandidateId: pick.id, assessment: 'supports_candidate' }), true);
  assert.equal(out.effect, 'selected');
  assert.equal(out.recognition.surfaceEstimate.specificName, pick.specificName);
  assert.equal(out.recognition.surfaceEstimate.method, 'hybrid_context');
  assert.deepEqual(out.recognition.observed, rec.observed);
});

test('hybrid: abstention, disagreement, rescan hints and unknown picks keep the local result and add a rescan hint', () => {
  const rec = ambiguous();
  for (const a of [valid(), valid({ assessment: 'possible_material_variation', selectedCandidateId: rec.candidates[1]!.id }), valid({ needsRescan: true, selectedCandidateId: rec.candidates[1]!.id, assessment: 'supports_candidate' })]) {
    const out = applyAssessment(rec, a, true);
    assert.equal(out.effect, 'rescan');
    assert.equal(out.recognition.surfaceEstimate.status, 'uncertain');
  }
  assert.equal(applyAssessment(rec, null, true).effect, 'unchanged');
});

test('hybrid: a poor measurement is never rescued by Qwen', () => {
  const mixed = recognize(lit([200, 40, 48], (x) => (x < 0.5 ? 1 : 0.2)));
  const out = applyAssessment({ ...mixed, surfaceEstimate: { ...mixed.surfaceEstimate, status: 'uncertain' }, observed: { ...mixed.observed, quality: { ...mixed.observed.quality, level: 'poor' } } }, valid({ selectedCandidateId: mixed.candidates[0]!.id, assessment: 'supports_candidate' }), true);
  assert.notEqual(out.effect, 'selected');
});
