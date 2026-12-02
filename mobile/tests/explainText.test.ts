/** Unit tests for the on-device AI prompt, output validation and fallback templates. */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildUserPrompt,
  confusionsFor,
  fallbackTexts,
  mentionsMeasuredColor,
  colorMentionPattern,
  OUTPUT_JSON_SCHEMA,
  outputSchemaFor,
  parseModelOutput,
  SYSTEM_PROMPT,
} from '../services/explainText.ts';
import type { ColorResult, QualityLevel } from '../types/index.ts';

function color(overrides: Partial<ColorResult> = {}, level: QualityLevel = 'good'): ColorResult {
  return {
    color_name: 'Hijau olive',
    color_name_en: 'Olive green',
    color_id: 'olive',
    family: 'hijau',
    measured_hex: '#7F8000',
    measured_rgb: [127, 128, 0],
    measured_lab: [51.87, -12.93, 56.68],
    reference_hex: '#808000',
    delta_e: 0.3,
    alternatives: [],
    quality: {
      level,
      mean_lightness: 50,
      dark_fraction: 0,
      overexposed_fraction: 0,
      color_spread: 1,
      warnings: level === 'good' ? [] : [{ code: 'dim', message: 'Pencahayaan agak redup.' }],
    },
    region_of_interest: { x: 0.35, y: 0.35, width: 0.3, height: 0.3 },
    image_size: [640, 480],
    ...overrides,
  };
}

test('valid JSON output is parsed and trimmed', () => {
  const out = parseModelOutput(
    '{"object_name":" Tas ","explanation":"Tas ini diperkirakan berwarna hijau olive.","personalized_note":"","recommendation":null}',
  );
  assert.equal(out.object_name, 'Tas');
  assert.equal(out.personalized_note, null);
  assert.equal(out.recommendation, null);
});

test('code fences and trailing chatter are tolerated (like raw_decode)', () => {
  const out = parseModelOutput('```json\n{"object_name":null,"explanation":"Berwarna hijau olive."}\n``` thanks');
  assert.equal(out.explanation, 'Berwarna hijau olive.');
  const trailing = parseModelOutput('{"explanation":"Hijau olive {x}."} and more {"a":1}');
  assert.equal(trailing.explanation, 'Hijau olive {x}.');
});

test('malformed outputs are rejected', () => {
  for (const bad of ['', 'no json here', '{"explanation": ""}', '{"object_name":"Tas"}', '[1,2]', '{"explanation": 5}', '{"explanation":"ok","object_name":7}', '{"explanation":"unterminated']) {
    assert.throws(() => parseModelOutput(bad), Error, JSON.stringify(bad));
  }
  assert.throws(() => parseModelOutput(JSON.stringify({ explanation: 'x'.repeat(601) })));
});

test('output must mention the measured color or its family', () => {
  const c = color();
  assert.ok(mentionsMeasuredColor({ object_name: null, explanation: 'Tas ini berwarna Hijau Olive.', personalized_note: null, recommendation: null }, c));
  assert.ok(mentionsMeasuredColor({ object_name: null, explanation: 'Warnanya hijau.', personalized_note: null, recommendation: null }, c));
  assert.ok(!mentionsMeasuredColor({ object_name: null, explanation: 'Tas ini berwarna merah.', personalized_note: null, recommendation: null }, c));
});

test('fallback templates match the Python engine', () => {
  const deutan = fallbackTexts(color(), 'deutan');
  assert.equal(deutan.explanation, 'Objek ini diperkirakan berwarna hijau olive.');
  assert.equal(
    deutan.personalizedNote,
    'Bagi sebagian orang dengan profil deutan, warna hijau olive mungkin sulit dibedakan dari cokelat, oranye atau merah. Pengalaman setiap orang bisa berbeda.',
  );
  assert.equal(deutan.recommendation, null);

  const red = fallbackTexts(color({ color_name: 'Merah marun', family: 'merah' }), 'normal');
  assert.equal(red.explanation, 'Objek ini diperkirakan berwarna merah marun.');
  assert.equal(red.personalizedNote, null);

  const off = fallbackTexts(color({ color_name: 'Teal', family: 'biru' }), 'protan');
  assert.equal(off.explanation, 'Objek ini diperkirakan berwarna teal, yang termasuk kelompok warna biru.');

  assert.match(fallbackTexts(color(), 'unknown').personalizedNote ?? '', /belum diatur/);
  assert.equal(fallbackTexts(color({}, 'uncertain'), 'tritan').recommendation, 'Pencahayaan agak redup.');
});

test('confusions exclude the color itself and are empty for normal vision', () => {
  assert.deepEqual(confusionsFor('protan', 'merah'), ['cokelat', 'hijau tua', 'hitam']);
  assert.deepEqual(confusionsFor('normal', 'merah'), []);
});

test('prompt carries the authoritative color and Indonesian profile text', () => {
  const prompt = buildUserPrompt(color(), 'deutan');
  assert.match(prompt, /"measured_color_name":"Hijau olive"/);
  assert.match(prompt, /kepekaan terhadap cahaya hijau berkurang/);
  assert.match(prompt, /estimated to be "hijau olive"/);
  // Static instructions live in the (cached) system prompt, not in the per-scan message.
  assert.doesNotMatch(prompt, /Return JSON/);
  assert.match(SYSTEM_PROMPT, /Return JSON with these fields/);
  assert.deepEqual([...OUTPUT_JSON_SCHEMA.required].sort(), ['explanation', 'object_name', 'personalized_note', 'recommendation']);
});

test('per-request schema forces null for fields that are already known', () => {
  assert.doesNotMatch(buildUserPrompt(color(), 'deutan'), /user_reported_difficult_with/);
  assert.match(buildUserPrompt(color(), 'deutan', ['Khaki']), /"user_reported_difficult_with":\["Khaki"\]/);
  const withDifficulty = outputSchemaFor(color(), 'normal', ['Khaki']).properties.personalized_note as { type: string; pattern: string };
  assert.equal(withDifficulty.type, 'string');
  assert.ok(new RegExp(withDifficulty.pattern).test('Warna ini sulit dibedakan dari khaki.'));
  assert.ok(!new RegExp(withDifficulty.pattern).test('Warna ini mudah dikenali.'));
  assert.match(buildUserPrompt(color(), 'deutan', ['Khaki']), /"personalized_note" must say the user reported/);
  const normalGood = outputSchemaFor(color(), 'normal');
  assert.deepEqual(normalGood.properties.personalized_note, { type: 'null' });
  assert.deepEqual(normalGood.properties.recommendation, { type: 'null' });
  assert.deepEqual(normalGood.required, OUTPUT_JSON_SCHEMA.required);

  const deutanPoor = outputSchemaFor(color({}, 'poor'), 'deutan');
  assert.deepEqual(deutanPoor.properties.personalized_note, { type: ['string', 'null'] });
  assert.deepEqual(deutanPoor.properties.recommendation, { type: ['string', 'null'] });
});

test('explanation pattern requires the measured color name and keeps JSON strings valid', () => {
  const pattern = colorMentionPattern('Hijau olive');
  assert.equal(pattern, '^[^"\\\\]*[Hh]ijau olive[^"\\\\]*$');
  const re = new RegExp(pattern);
  assert.ok(re.test('Tas ini diperkirakan berwarna hijau olive.'));
  assert.ok(re.test('Hijau olive adalah warna tas ini.'));
  assert.ok(!re.test('Tidak ada objek yang terlihat.'));
  assert.ok(!re.test('Warna "hijau olive".'), 'quotes would break the JSON string');
  const schema = outputSchemaFor(color(), 'deutan');
  assert.equal(schema.properties.explanation.pattern, pattern);
  // Every allowed explanation also passes the existing color check.
  assert.ok(mentionsMeasuredColor({ object_name: null, explanation: 'Hijau olive pada tas.', personalized_note: null, recommendation: null }, color()));
});
