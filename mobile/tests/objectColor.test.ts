/** Phase 3I.4 Pindai Objek: pure rules (vocabulary, validation, hybrid reconcile). No inference here; see tests/color_accuracy/object for real Qwen runs. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { colorFamilyOfLabel, guideCoverage, reconcile, targetRegion, validateObjectResult, type MeasuredRegion, type ObjectColorResult } from '../services/objectColor.ts';

const answer = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    estimatedObjectName: 'Mobil mainan',
    primaryColor: { label: 'Merah', alias: null },
    secondaryColors: ['Hitam', 'putih'],
    appearanceFactors: ['background'],
    conciseExplanation: 'Bodi mobil tampak dominan merah, dengan detail hitam dan putih.',
    assessmentStatus: 'supported',
    needsRescan: false,
    ...over,
  });

test('color vocabulary: Indonesian color words map to a family, modifiers are ignored, English and non-colors are not accepted', () => {
  assert.equal(colorFamilyOfLabel('Merah'), 'merah');
  assert.equal(colorFamilyOfLabel('biru tua'), 'biru');
  assert.equal(colorFamilyOfLabel('Merah muda'), 'merah muda');
  assert.equal(colorFamilyOfLabel('abu-abu'), 'abu-abu');
  assert.equal(colorFamilyOfLabel('Hijau (olive)'), 'hijau');
  assert.equal(colorFamilyOfLabel('khaki'), 'krem');
  assert.equal(colorFamilyOfLabel('red'), null);
  assert.equal(colorFamilyOfLabel('Warna utama'), null);
});

test('a valid answer is accepted; the model may name a color that no measured region has', () => {
  const r = validateObjectResult(answer());
  assert.ok(r.ok);
  assert.equal(r.value.primary?.family, 'merah');
  assert.deepEqual(r.value.secondary.map((s) => s.family), ['hitam', 'putih']);
  assert.equal(r.explanationDropped, false);
});

test('validation rejects bad enums, non-color labels, English, invented numbers and broken JSON', () => {
  assert.deepEqual(validateObjectResult(answer({ assessmentStatus: 'sangat_yakin' })), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateObjectResult(answer({ appearanceFactors: ['hantu'] })), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateObjectResult(answer({ primaryColor: { label: 'Warna utama', alias: 'merah' } })), { ok: false, reason: 'invalid_color' });
  assert.deepEqual(validateObjectResult(answer({ primaryColor: { label: 'red', alias: null } })), { ok: false, reason: 'english' });
  assert.deepEqual(validateObjectResult(answer({ conciseExplanation: 'Warna merah dengan keyakinan 92%.' })), { ok: false, reason: 'numbers' });
  assert.deepEqual(validateObjectResult(answer({ conciseExplanation: 'Mobil merah, kode #CC1C24.' })), { ok: false, reason: 'numbers' });
  assert.deepEqual(validateObjectResult(answer({ conciseExplanation: 'The car is red.' })), { ok: false, reason: 'english' });
  assert.deepEqual(validateObjectResult(answer({ needsRescan: 'ya' })), { ok: false, reason: 'invalid_field' });
  assert.deepEqual(validateObjectResult('{"estimatedObjectName": "Mobil", "primaryColor": {"label": "Mer'), { ok: false, reason: 'invalid_json' });
  // a supported answer needs a primary color; an insufficient one may have none
  assert.equal(validateObjectResult(answer({ primaryColor: null })).ok, false);
  assert.equal(validateObjectResult(answer({ primaryColor: null, assessmentStatus: 'insufficient', secondaryColors: [] })).ok, true);
});

test('an explanation that does not mention the stated color is dropped, the structured fields stay', () => {
  const r = validateObjectResult(answer({ conciseExplanation: 'Benda ini terlihat jelas di foto.' }));
  assert.ok(r.ok && r.value.explanation === '' && r.explanationDropped);
});

function region(id: string, name: string, family: string, guideCover: number, quality: MeasuredRegion['quality'] = 'good'): MeasuredRegion {
  return { id, name, family, hex: '#000000', rgb: [0, 0, 0], quality, bounds: { x: 0, y: 0, width: 1, height: 1 }, guideCover };
}
const value = (over: Partial<ObjectColorResult> = {}): ObjectColorResult => ({
  estimatedObjectName: 'Mobil mainan', primary: { label: 'Merah', alias: null, family: 'merah' }, secondary: [], factors: [], explanation: 'Bodi merah.', status: 'supported', needsRescan: false, ...over,
});

test('hybrid: a brown desk under the guide is NOT evidence that the red car is brown', () => {
  const desk = region('s1', 'Cokelat', 'cokelat', 0.45); // surrounds the car; the car fills the rest of the guide
  const car = region('s2', 'Merah', 'merah', 0.5);
  const shares = { cokelat: 0.45, merah: 0.5, hitam: 0.03 }; // red really is inside the guide
  const out = reconcile(value(), [desk, car], shares);
  assert.equal(out.conflict, false);
  assert.equal(out.value.status, 'supported');
  assert.equal(targetRegion([desk, car]), null);
});

test('hybrid: a small object on a big table is not demoted just because the table fills the guide', () => {
  const table = region('s1', 'Putih tulang', 'krem', 0.97);
  const out = reconcile(value({ primary: { label: 'Biru', alias: null, family: 'biru' } }), [table], { krem: 0.97, biru: 0.02 });
  assert.equal(out.conflict, false);
  assert.equal(out.value.status, 'supported');
});

test('hybrid: a color that is not in the guide at all, while a measured region fills it, makes the answer uncertain and asks for a rescan', () => {
  const out = reconcile(value(), [region('s1', 'Cokelat', 'cokelat', 0.9)], { cokelat: 1 });
  assert.equal(out.conflict, true);
  assert.equal(out.value.status, 'uncertain');
  assert.equal(out.value.needsRescan, true);
  assert.match(out.notes[0]!, /berbeda dari perkiraan AI/);
});

test('hybrid: agreement, poor measurements and insufficient answers never change the model color', () => {
  assert.equal(reconcile(value(), [region('s1', 'Merah', 'merah', 0.9)], { merah: 1 }).conflict, false);
  assert.equal(reconcile(value(), [region('s1', 'Cokelat', 'cokelat', 0.9, 'poor')], { cokelat: 1 }).notes.some((n) => /berbeda/.test(n)), false);
  const none = reconcile(value({ primary: null, status: 'insufficient' }), []);
  assert.match(none.notes[0]!, /Bidik satu benda/);
});

test('guide coverage uses the real mask, not the bounding box', () => {
  const cols = 10, rows = 10;
  const ring = Array.from({ length: 100 }, (_, i) => i).filter((i) => { const c = i % 10, r = Math.floor(i / 10); return c < 2 || c > 7 || r < 2 || r > 7; });
  const center = Array.from({ length: 100 }, (_, i) => i).filter((i) => !ring.includes(i));
  assert.equal(guideCoverage(ring, cols, rows), 0, 'a frame around the guide covers none of it');
  assert.ok(guideCoverage(center, cols, rows) > 0.7);
});

test('pixel check: a secondary color that is nowhere in the photo is dropped; a primary color that is nowhere in it is not shown as supported', () => {
  const shares = { merah: 0.2, cokelat: 0.7, hitam: 0.02 };
  const out = reconcile(value({ secondary: [{ label: 'Hitam', family: 'hitam' }, { label: 'Hijau muda', family: 'hijau' }] }), [], shares);
  assert.deepEqual(out.value.secondary.map((s) => s.label), ['Hitam']);
  assert.deepEqual(out.droppedSecondary, ['Hijau muda']);
  const ghost = reconcile(value({ primary: { label: 'Kuning', alias: null, family: 'kuning' } }), [], shares);
  assert.equal(ghost.conflict, true);
  assert.equal(ghost.value.status, 'uncertain');
  assert.match(ghost.notes[0]!, /tidak terlihat jelas di dalam kotak bidik/);
  assert.equal(reconcile(value(), [], undefined).conflict, false, 'without a pixel check nothing is dropped');
});
