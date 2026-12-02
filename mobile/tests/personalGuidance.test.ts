/** Unit tests for the Personal Color Confusion Engine (Phase 3E). */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { analyzeImage, buildPalette, type ReferenceColor } from '../services/colorEngine.ts';
import { EMPTY_DNA, pairStatement, removePair, savePair, setIncludeNotes } from '../services/colorDna.ts';
import type { LiveRegion } from '../services/liveRegions.ts';
import type { LiveLabel } from '../services/liveScan.ts';
import {
  APPROX_MAX_DE,
  APPROX_TIE_DE,
  buildLiveContext,
  createGuidanceTracker,
  evaluateRegions,
  evaluateSingle,
  GUIDANCE_HOLD_MS,
  MAX_GUIDANCE,
  profileMessage,
  similarMessage,
  UNCERTAIN_MESSAGE,
} from '../services/personalGuidance.ts';
import { buildMemory, resolveProfileRecord } from '../services/personalMemory.ts';
import type { ColorResult, DifficultyColor, DnaData, ProfileType } from '../types/index.ts';

const palette = JSON.parse(readFileSync(new URL('../constants/colors.json', import.meta.url), 'utf8')) as { colors: (ReferenceColor & { family: string })[] };
const engine = buildPalette(palette.colors);
const FULL = { x: 0, y: 0, width: 1, height: 1 };
const NOW = 10_000;

const ref = (id: string) => palette.colors.find((c) => c.id === id)!;
const dc = (id: string): DifficultyColor => ({ colorId: id, name: ref(id).name_id, hex: ref(id).hex });

/** A measurement of palette color `id`, built by the real engine from its reference pixels, then pinned to that id. */
function res(id: string, lightness?: number): ColorResult {
  const hex = ref(id).hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const base = analyzeImage({ width: 24, height: 24, data: Uint8Array.from(Array.from({ length: 24 * 24 * 3 }, (_, i) => rgb[i % 3]!)) }, engine, FULL);
  return {
    ...base,
    color_id: id,
    color_name: ref(id).name_id,
    family: ref(id).family,
    ...(lightness === undefined ? {} : { measured_lab: [lightness, base.measured_lab[1], base.measured_lab[2]] as [number, number, number] }),
  };
}

let seq = 0;
function region(color: ColorResult, state: LiveLabel['state'] = 'live', at = NOW, id = `r${++seq}`): LiveRegion {
  return {
    trackingId: id,
    bounds: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 },
    centroid: { x: 0.2, y: 0.2 },
    share: 0.2,
    label: { state, result: state === 'poor' || state === 'unavailable' ? null : color, warning: state === 'poor' ? 'gelap' : null },
    frameTimestamp: at,
  };
}

const dnaOf = (...pairs: [string, string, 'difficult' | 'not_difficult'][]): DnaData =>
  pairs.reduce((d, [a, b, status], i) => savePair(d, { a: dc(a), b: dc(b), status, source: 'manual' }, `p${i}`, 100 + i), EMPTY_DNA);
const memory = (dna: DnaData = EMPTY_DNA, profile: ProfileType | null = null) => buildMemory(resolveProfileRecord(profile, null), dna);

const OLIVE = 'hijau_olive';
const BROWN = 'cokelat';

// ---- reported pairs (My Color DNA) ----

test('exact reported pair -> reported_difficulty for both regions, one shared message, colors untouched', () => {
  const a = region(res(OLIVE));
  const b = region(res(BROWN));
  const before = JSON.stringify([a, b]);
  const [g, ...rest] = evaluateRegions(memory(dnaOf([OLIVE, BROWN, 'difficult'])), [a, b], NOW);
  assert.equal(rest.length, 0);
  assert.equal(g!.level, 'reported_difficulty');
  assert.equal(g!.source, 'my_color_dna');
  assert.equal(g!.match, 'exact');
  assert.deepEqual([...g!.regionIds].sort(), [a.trackingId, b.trackingId].sort());
  // names follow the stored pair order (My Color DNA normalizes it by color id)
  const stored = memory(dnaOf([OLIVE, BROWN, 'difficult'])).difficultyPairs[0]!;
  assert.equal(g!.message, pairStatement(stored.colorA.name, stored.colorB.name));
  assert.match(g!.message, /Kamu sebelumnya menandai .* sebagai warna yang sulit dibedakan/);
  assert.equal(JSON.stringify([a, b]), before, 'measured regions are never modified');
});

test('pair order does not matter (reported as BROWN/OLIVE, measured OLIVE/BROWN and vice versa)', () => {
  const m = memory(dnaOf([BROWN, OLIVE, 'difficult']));
  assert.equal(evaluateRegions(m, [region(res(OLIVE)), region(res(BROWN))], NOW).length, 1);
  assert.equal(evaluateRegions(m, [region(res(BROWN)), region(res(OLIVE))], NOW).length, 1);
});

test('unrelated colors, and no reported pairs at all, keep standard labels (no guidance)', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  assert.deepEqual(evaluateRegions(m, [region(res('biru_navy')), region(res('merah'))], NOW), []);
  assert.deepEqual(evaluateRegions(memory(), [region(res(OLIVE)), region(res(BROWN))], NOW), []);
});

test('two disconnected regions of the same color are not a pair, and a third color joins them in ONE message', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE)), region(res(OLIVE))], NOW), []);
  const regions = [region(res(OLIVE)), region(res(OLIVE)), region(res(BROWN))];
  const out = evaluateRegions(m, regions, NOW);
  assert.equal(out.length, 1, 'one record, one message');
  assert.equal(out[0]!.regionIds.length, 3, 'all regions of the two colors are highlighted');
});

test('a pair marked NOT difficult is never presented as a personal difficulty', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'not_difficult']));
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE)), region(res(BROWN))], NOW), []);
  // the corrected feedback replaces the old one (same pair, newest wins)
  const corrected = savePair(dnaOf([OLIVE, BROWN, 'difficult']), { a: dc(OLIVE), b: dc(BROWN), status: 'not_difficult', source: 'manual' }, 'x', 999);
  assert.deepEqual(evaluateRegions(memory(corrected), [region(res(OLIVE)), region(res(BROWN))], NOW), []);
});

test('a deleted pair stops producing guidance at once', () => {
  const dna = dnaOf([OLIVE, BROWN, 'difficult']);
  assert.equal(evaluateRegions(memory(dna), [region(res(OLIVE)), region(res(BROWN))], NOW).length, 1);
  assert.equal(evaluateRegions(memory(removePair(dna, dna.pairs[0]!.id, 5)), [region(res(OLIVE)), region(res(BROWN))], NOW).length, 0);
});

// ---- approximate matching ----

function nearTie(id: string, nearestId: string, altDelta: number, nearestDelta = 3): ColorResult {
  const c = res(nearestId);
  const alt = ref(id);
  return {
    ...c,
    delta_e: nearestDelta,
    alternatives: [{ id, name_id: alt.name_id, name_en: alt.name_en, hex: alt.hex, family: alt.family, delta_e: altDelta }],
  };
}

test('approximate match: a near-tie runner-up counts, and the wording says "mirip", not "sama"', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  // measured as hijau_army, but hijau_olive is a near tie; the other region is exactly the reported brown
  const out = evaluateRegions(m, [region(nearTie(OLIVE, 'hijau_army', 4.5)), region(res(BROWN))], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.match, 'similar');
  const stored = m.difficultyPairs[0]!;
  assert.equal(out[0]!.message, similarMessage(stored.colorA.name, stored.colorB.name));
  assert.match(out[0]!.message, /mirip dengan/);
});

test('approximate match is conservative: far runner-ups and clear winners do not count', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  const brown = region(res(BROWN));
  assert.equal(evaluateRegions(m, [region(nearTie(OLIVE, 'hijau_army', 3 + APPROX_TIE_DE + 0.5)), brown], NOW).length, 0, 'margin exceeded');
  assert.equal(evaluateRegions(m, [region(nearTie(OLIVE, 'hijau_army', APPROX_MAX_DE + 1, APPROX_MAX_DE)), brown], NOW).length, 0, 'absolutely far');
  assert.equal(evaluateRegions(m, [region(res('hijau_army')), brown], NOW).length, 0, 'whole family is never generalized');
});

test('an explicit "not difficult" record for the two measured colors vetoes an approximate match', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult'], ['hijau_army', BROWN, 'not_difficult']));
  assert.equal(evaluateRegions(m, [region(nearTie(OLIVE, 'hijau_army', 4.5)), region(res(BROWN))], NOW).length, 0);
});

// ---- profile guidance ----

const RED = 'merah';
const GREEN = 'hijau';

test('profile guidance: qualified general note for a chosen deutan profile, only for a current pair of similar lightness', () => {
  const m = memory(EMPTY_DNA, 'deutan');
  const out = evaluateRegions(m, [region(res(RED, 50)), region(res(GREEN, 55))], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.level, 'potential_difficulty');
  assert.equal(out[0]!.source, 'vision_profile');
  assert.equal(out[0]!.message, profileMessage('deutan'));
  assert.match(out[0]!.message, /mungkin sulit dibedakan oleh sebagian pengguna/);
  assert.equal(out[0]!.matchedDifficultyPairId, undefined, 'a general note is not personal feedback');
});

test('profile guidance never fires for one color, for clearly different lightness, or for the same family', () => {
  const m = memory(EMPTY_DNA, 'deutan');
  assert.deepEqual(evaluateRegions(m, [region(res(RED, 50))], NOW), []);
  assert.deepEqual(evaluateRegions(m, [region(res(RED, 35)), region(res(GREEN, 80))], NOW), []);
  assert.deepEqual(evaluateRegions(m, [region(res(GREEN, 50)), region(res('hijau_tua', 52))], NOW), []);
});

test('profile updates take effect immediately; unknown, normal and no-profile give nothing', () => {
  const pair = [region(res(RED, 50)), region(res(GREEN, 55))];
  assert.equal(evaluateRegions(memory(EMPTY_DNA, 'deutan'), pair, NOW).length, 1);
  assert.equal(evaluateRegions(memory(EMPTY_DNA, 'protan'), pair, NOW).length, 1);
  assert.equal(evaluateRegions(memory(EMPTY_DNA, 'tritan'), pair, NOW).length, 0, 'tritan table has no red/green entry');
  for (const p of ['normal', 'unknown', null] as const) assert.deepEqual(evaluateRegions(memory(EMPTY_DNA, p), pair, NOW), [], String(p));
  assert.equal(evaluateRegions(memory(EMPTY_DNA, 'tritan'), [region(res('biru', 50)), region(res(GREEN, 55))], NOW).length, 1);
});

test('reported feedback outranks the general profile note for the same pair, and both can coexist across pairs', () => {
  const m = memory(dnaOf([RED, GREEN, 'difficult']), 'deutan');
  const out = evaluateRegions(m, [region(res(RED, 50)), region(res(GREEN, 55))], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.level, 'reported_difficulty');
});

// ---- personalization switch ----

test('disabled personalization: no guidance of any kind, even with a profile and reported pairs', () => {
  const dna = setIncludeNotes(dnaOf([OLIVE, BROWN, 'difficult']), false, 9);
  const m = memory(dna, 'deutan');
  assert.equal(m.preferences.personalizationEnabled, false);
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE)), region(res(BROWN))], NOW), []);
  assert.deepEqual(evaluateRegions(m, [region(res(RED, 50)), region(res(GREEN, 55))], NOW), []);
  assert.equal(evaluateSingle(m, { state: 'live', result: res(OLIVE), warning: null }, NOW), null);
});

// ---- quality, staleness, limits ----

test('uncertain readings never force a highlight: matched pair becomes an "uncertain" notice with the quality message', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  const out = evaluateRegions(m, [region(res(OLIVE), 'uncertain'), region(res(BROWN))], NOW);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.level, 'uncertain');
  assert.equal(out[0]!.source, 'measurement_quality');
  assert.equal(out[0]!.message, UNCERTAIN_MESSAGE);
});

test('poor, unavailable and stale regions are excluded from evaluation', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE), 'poor'), region(res(BROWN))], NOW), []);
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE), 'unavailable'), region(res(BROWN))], NOW), []);
  assert.deepEqual(evaluateRegions(m, [region(res(OLIVE), 'live', NOW - 5000), region(res(BROWN))], NOW), []);
});

test('several relevant pairs: explicit feedback first, never more than MAX_GUIDANCE records', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult'], ['biru_navy', 'hitam', 'difficult'], [RED, GREEN, 'difficult']));
  const regions = [region(res(OLIVE)), region(res(BROWN)), region(res('biru_navy')), region(res('hitam')), region(res(RED, 50)), region(res(GREEN, 52))];
  const out = evaluateRegions(m, regions, NOW);
  assert.equal(out.length, MAX_GUIDANCE);
  assert.ok(out.every((g) => g.level === 'reported_difficulty'));
  assert.equal(new Set(out.map((g) => g.id)).size, out.length, 'no duplicate messages');
});

// ---- single color ----

test('single color: one short note for a reported color, without implying the other color is visible', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult'], [OLIVE, 'khaki', 'difficult']));
  const g = evaluateSingle(m, { state: 'live', result: res(OLIVE), warning: null }, NOW)!;
  assert.equal(g.level, 'reported_difficulty');
  assert.equal(g.regionIds.length, 0);
  assert.deepEqual(g.colorNames, [dc(OLIVE).name], 'only the measured color is named as measured');
  assert.match(g.message, /^Kamu sebelumnya menandai /);
  assert.ok(!/terdeteksi|terlihat|di depan/.test(g.message));
  assert.equal(evaluateSingle(m, { state: 'live', result: res('biru_navy'), warning: null }, NOW), null);
});

test('single color: nothing for uncertain, poor or unavailable readings', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  for (const state of ['uncertain', 'poor', 'unavailable'] as const) {
    assert.equal(evaluateSingle(m, { state, result: state === 'uncertain' ? res(OLIVE) : null, warning: null }, NOW), null, state);
  }
});

// ---- stability ----

test('guidance tracker: shown after two consecutive evaluations, survives one missed update, vanishes with its regions', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  const regions = (t: number) => [region(res(OLIVE), 'live', t, 'a'), region(res(BROWN), 'live', t, 'b')];
  const tr = createGuidanceTracker();
  assert.equal(tr.update(evaluateRegions(m, regions(1000), 1000), 1000).length, 0, 'one sighting is not enough (no flicker on noise)');
  assert.equal(tr.update(evaluateRegions(m, regions(1330), 1330), 1330).length, 1);
  assert.equal(tr.update([], 1660).length, 1, 'one missed update is tolerated');
  assert.equal(tr.update([], 1330 + GUIDANCE_HOLD_MS + 50).length, 0, 'a vanished region clears the warning');
  assert.equal(tr.tick(9999), null, 'nothing more to clear');
});

test('guidance tracker: tick clears stale guidance when updates stop, and clear() forgets everything', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult']));
  const tr = createGuidanceTracker();
  const g = (t: number) => evaluateRegions(m, [region(res(OLIVE), 'live', t, 'a'), region(res(BROWN), 'live', t, 'b')], t);
  tr.update(g(1000), 1000);
  tr.update(g(1300), 1300);
  assert.equal(tr.tick(1300 + GUIDANCE_HOLD_MS - 1), null);
  assert.deepEqual(tr.tick(1300 + GUIDANCE_HOLD_MS + 1), []);
  tr.update(g(5000), 5000);
  tr.update(g(5300), 5300);
  tr.clear();
  assert.equal(tr.update(g(5600), 5600).length, 0, 'after clear (pause, mode switch) it needs two fresh sightings');
});

// ---- Phase 3F context ----

test('live context for Phase 3F: only relevant pairs, current colors and guidance; nothing else from My Color DNA', () => {
  const dna = dnaOf([OLIVE, BROWN, 'difficult'], ['biru', 'ungu', 'difficult'], ['merah', 'hitam', 'not_difficult']);
  const m = memory(dna, 'deutan');
  const regions = [region(res(OLIVE), 'live', NOW, 'a'), region(res(BROWN), 'live', NOW, 'b'), region(res('hitam'), 'poor', NOW, 'c')];
  const guidance = evaluateRegions(m, regions, NOW);
  const ctx = buildLiveContext(m, regions, guidance, NOW);
  assert.deepEqual(ctx.profile, { type: 'deutan', source: 'manual', status: 'self_reported', confirmed: true });
  assert.equal(ctx.personalizationEnabled, true);
  assert.deepEqual(ctx.colors.map((c) => c.regionId), ['a', 'b']);
  assert.equal(ctx.difficultPairs.length, 1);
  assert.ok(!JSON.stringify(ctx).includes('ungu') && !JSON.stringify(ctx).includes('not_difficult'));
  assert.equal(ctx.guidance.length, 1);
  assert.deepEqual(ctx.qualityWarnings, ['gelap']);
  const off = buildLiveContext(memory(setIncludeNotes(dna, false, 9), 'deutan'), regions, guidance, NOW);
  assert.deepEqual([off.difficultPairs, off.guidance, off.personalizationEnabled], [[], [], false]);
});

test('evaluation is cheap enough to run on every region update (3 regions)', () => {
  const m = memory(dnaOf([OLIVE, BROWN, 'difficult'], ['biru_navy', 'hitam', 'difficult']), 'deutan');
  const regions = [region(res(OLIVE)), region(res(BROWN)), region(res('hitam'))];
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) evaluateRegions(m, regions, NOW);
  const perCall = (performance.now() - t0) / 2000;
  assert.ok(perCall < 0.5, `${perCall.toFixed(4)} ms per evaluation`);
});
