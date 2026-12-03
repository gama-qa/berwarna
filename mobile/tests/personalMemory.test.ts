/** Unit tests for screening evaluation, the profile record and Personal Color Memory. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { EMPTY_DNA, parseDna, savePair, setIncludeNotes, statementFor } from '../services/colorDna.ts';
import { buildUserPrompt, fallbackTexts, outputSchemaFor, SYSTEM_PROMPT } from '../services/explainText.ts';
import {
  aiContextFor,
  buildMemory,
  evaluateScreening,
  makeMeta,
  parseProfileMeta,
  resolveProfileRecord,
  SCREENING_VERSION,
  type ScreeningAnswer,
} from '../services/personalMemory.ts';
import type { ColorResult, DifficultyColor } from '../types/index.ts';

const olive: DifficultyColor = { colorId: 'hijau-olive', name: 'Hijau olive', hex: '#6B7A2F' };
const khaki: DifficultyColor = { colorId: 'khaki', name: 'Khaki', hex: '#BDB76B' };
const biru: DifficultyColor = { colorId: 'biru', name: 'Biru', hex: '#1E5AA8' };
const ungu: DifficultyColor = { colorId: 'ungu', name: 'Ungu', hex: '#7B3FA0' };

const dnaWith = (...pairs: [DifficultyColor, DifficultyColor, 'difficult' | 'not_difficult'][]) =>
  pairs.reduce((d, [a, b, status], i) => savePair(d, { a, b, status, source: 'manual' }, `p${i}`, 1000 + i), EMPTY_DNA);

// ---- screening ----

const five = (...a: ScreeningAnswer[]) => a;

test('screening: all pairs different -> no_indication', () => {
  assert.equal(evaluateScreening(five('different', 'different', 'different', 'different', 'different'), 5), 'no_indication');
});

test('screening: any "similar" or an unfinished test -> inconclusive', () => {
  assert.equal(evaluateScreening(five('different', 'similar', 'different', 'different', 'different'), 5), 'inconclusive');
  assert.equal(evaluateScreening(five('similar', 'similar', 'similar', 'similar', 'similar'), 5), 'inconclusive');
  assert.equal(evaluateScreening(five('different', 'different'), 5), 'inconclusive');
  assert.equal(evaluateScreening([], 5), 'inconclusive');
});

test('screening never yields a CVD type for any answer pattern', () => {
  for (let mask = 0; mask < 32; mask++) {
    const answers = Array.from({ length: 5 }, (_, i): ScreeningAnswer => (mask & (1 << i) ? 'similar' : 'different'));
    assert.ok(['no_indication', 'inconclusive'].includes(evaluateScreening(answers, 5)));
  }
});

// ---- profile record ----

test('nothing stored and "unknown" read as no profile', () => {
  for (const stored of [null, 'unknown'] as const) {
    const r = resolveProfileRecord(stored, null);
    assert.deepEqual([r.profile, r.source, r.status, r.confirmed], ['unknown', 'unknown', 'none', false]);
  }
});

test('legacy profile string without meta reads as a manual, self-reported, confirmed profile', () => {
  const r = resolveProfileRecord('deutan', null);
  assert.deepEqual([r.profile, r.source, r.status, r.confirmed], ['deutan', 'manual', 'self_reported', true]);
});

test('manual selection and profile correction: latest write wins and source becomes manual', () => {
  const screened = resolveProfileRecord('normal', makeMeta('normal', { source: 'screening', outcome: 'no_indication' }, 5));
  assert.deepEqual([screened.source, screened.status, screened.outcome, screened.screeningVersion], ['screening', 'indicative', 'no_indication', SCREENING_VERSION]);
  const corrected = resolveProfileRecord('protan', makeMeta('protan', { source: 'manual' }, 9));
  assert.deepEqual([corrected.profile, corrected.source, corrected.status, corrected.outcome, corrected.updatedAt], ['protan', 'manual', 'self_reported', undefined, 9]);
});

test('profile meta survives a storage round trip (restart) and is idempotent', () => {
  const meta = makeMeta('normal', { source: 'screening', outcome: 'no_indication' }, 42);
  const raw = JSON.stringify(meta);
  const once = parseProfileMeta(raw, 'normal');
  assert.deepEqual(once, meta);
  assert.deepEqual(parseProfileMeta(JSON.stringify(once), 'normal'), once);
  assert.deepEqual(resolveProfileRecord('normal', once), resolveProfileRecord('normal', meta));
});

test('meta that is malformed, or belongs to another profile, is ignored', () => {
  assert.equal(parseProfileMeta('not json', 'deutan'), null);
  assert.equal(parseProfileMeta('null', 'deutan'), null);
  assert.equal(parseProfileMeta(JSON.stringify({ profile: 'deutan', source: 'cloud', updatedAt: 1 }), 'deutan'), null);
  // half-finished write: meta of the old profile next to a newly stored one
  assert.equal(parseProfileMeta(JSON.stringify(makeMeta('normal', { source: 'screening', outcome: 'no_indication' }, 1)), 'tritan'), null);
  assert.equal(parseProfileMeta(null, 'deutan'), null);
  assert.equal(parseProfileMeta('{"profile":"deutan","source":"manual"}', null), null);
});

// ---- memory + My Color DNA ----

test('memory holds only difficult pairs and mirrors the existing personal-notes switch', () => {
  const dna = dnaWith([olive, khaki, 'difficult'], [biru, ungu, 'not_difficult']);
  const mem = buildMemory(resolveProfileRecord('deutan', null), dna);
  assert.equal(mem.difficultyPairs.length, 1);
  assert.equal(mem.preferences.personalizationEnabled, true);
  assert.equal(buildMemory(resolveProfileRecord('deutan', null), setIncludeNotes(dna, false, 5)).preferences.personalizationEnabled, false);
  assert.equal(mem.updatedAt, dna.updatedAt);
});

test('existing saved DNA is preserved and duplicates are not introduced', () => {
  const raw = JSON.stringify({
    version: 1,
    preferences: { includePersonalNotes: true },
    updatedAt: 7,
    pairs: [
      { id: 'a', colorA: olive, colorB: khaki, status: 'difficult', source: 'manual', createdAt: 1, updatedAt: 2 },
      { id: 'b', colorA: khaki, colorB: olive, status: 'difficult', source: 'scan_feedback', createdAt: 3, updatedAt: 4 },
    ],
  });
  const mem = buildMemory(resolveProfileRecord(null, null), parseDna(raw));
  assert.equal(mem.difficultyPairs.length, 1);
  assert.equal(mem.difficultyPairs[0]!.id, 'a');
});

test('AI context: only partners of the exact measured color, unrelated feedback excluded', () => {
  const dna = dnaWith([olive, khaki, 'difficult'], [biru, ungu, 'difficult']);
  const mem = buildMemory(resolveProfileRecord('deutan', null), dna);
  assert.deepEqual(aiContextFor(mem, 'hijau-olive'), { profile: 'deutan', difficultWith: ['Khaki'] });
  assert.deepEqual(aiContextFor(mem, 'khaki').difficultWith, ['Hijau olive']);
  assert.deepEqual(aiContextFor(mem, 'merah').difficultWith, []);
  assert.ok(!JSON.stringify(aiContextFor(mem, 'hijau-olive')).includes('Biru'));
});

test('AI context is capped, ignores not_difficult pairs and respects disabled personalization', () => {
  const extra: DifficultyColor = { colorId: 'cokelat', name: 'Cokelat', hex: '#7B4A2A' };
  const third: DifficultyColor = { colorId: 'abu', name: 'Abu-abu', hex: '#999999' };
  const dna = dnaWith([olive, khaki, 'difficult'], [olive, extra, 'difficult'], [olive, third, 'difficult'], [olive, biru, 'not_difficult']);
  const mem = buildMemory(resolveProfileRecord('normal', null), dna);
  const names = aiContextFor(mem, 'hijau-olive').difficultWith;
  assert.equal(names.length, 2);
  assert.ok(!names.includes('Biru'));
  const off = buildMemory(resolveProfileRecord('normal', null), setIncludeNotes(dna, false, 99));
  assert.deepEqual(aiContextFor(off, 'hijau-olive'), { profile: 'unknown', difficultWith: [] });
  assert.equal(statementFor(setIncludeNotes(dna, false, 99), olive), null);
});

test('no stale profile: rebuilding after a profile update changes the AI context at once', () => {
  const dna = dnaWith([olive, khaki, 'difficult']);
  assert.equal(aiContextFor(buildMemory(resolveProfileRecord('deutan', null), dna), 'hijau-olive').profile, 'deutan');
  assert.equal(aiContextFor(buildMemory(resolveProfileRecord('tritan', makeMeta('tritan', { source: 'manual' }, 3)), dna), 'hijau-olive').profile, 'tritan');
});

// ---- Qwen request content / fallback ----

const colorResult = {
  color_name: 'Hijau olive',
  color_name_en: 'Olive green',
  color_id: 'hijau-olive',
  family: 'hijau',
  measured_hex: '#6B7A2F',
  measured_rgb: [107, 122, 47],
  measured_lab: [48, -15, 38],
  reference_hex: '#6B7A2F',
  delta_e: 0.3,
  alternatives: [],
  quality: { level: 'good', mean_lightness: 50, dark_fraction: 0, overexposed_fraction: 0, color_spread: 1, warnings: [] },
  region_of_interest: { x: 0.35, y: 0.35, width: 0.3, height: 0.3 },
  image_size: [640, 480],
} as ColorResult;

test('Qwen prompt carries the current profile and only the reported partners', () => {
  const ctx = aiContextFor(buildMemory(resolveProfileRecord('deutan', null), dnaWith([olive, khaki, 'difficult'], [biru, ungu, 'difficult'])), 'hijau-olive');
  const prompt = buildUserPrompt(colorResult, ctx.profile, ctx.difficultWith);
  assert.match(prompt, /deutan/);
  assert.match(prompt, /"user_reported_difficult_with":\["Khaki"\]/);
  assert.ok(!prompt.includes('Ungu'));
  // the schema forces the note to name the reported partner, so Qwen cannot swap in an invented one
  assert.match((outputSchemaFor(colorResult, ctx.profile, ctx.difficultWith).properties.personalized_note as { pattern: string }).pattern, /K|k/);
});

test('with personalization off the prompt has neither the stored profile nor personal feedback', () => {
  const off = aiContextFor(buildMemory(resolveProfileRecord('deutan', null), setIncludeNotes(dnaWith([olive, khaki, 'difficult']), false, 9)), 'hijau-olive');
  assert.doesNotMatch(buildUserPrompt(colorResult, off.profile, off.difficultWith), /deutan|user_reported_difficult_with/);
});

test('system prompt carries the personalization guardrails', () => {
  for (const rule of [/never claim to know exactly/i, /never invent user memories/i, /do not force a personalized warning/i, /never override the measured color/i]) {
    assert.match(SYSTEM_PROMPT, rule);
  }
});

test('Qwen unavailable: the template fallback still works and stays profile-aware, DNA statement is separate', () => {
  assert.match(fallbackTexts(colorResult, 'deutan').personalizedNote ?? '', /deutan/);
  assert.match(statementFor(dnaWith([olive, khaki, 'difficult']), olive) ?? '', /Kamu sebelumnya menandai Hijau olive dan Khaki/);
});
