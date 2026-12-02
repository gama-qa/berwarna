import assert from 'node:assert/strict';
import test from 'node:test';

import { categorize, COMPARE_THRESHOLDS, compareColors } from '../services/compareColors.ts';
import { rgbU8ToLab } from '../services/colorEngine.ts';
import type { ColorMeasurement, QualityLevel } from '../types/index.ts';

function m(lab: [number, number, number], family = 'biru', quality: QualityLevel = 'good', name = 'Biru'): ColorMeasurement {
  return { name, hex: '#000000', rgb: [0, 0, 0], lab, family, quality, warnings: [] };
}

function fromRgb(rgb: [number, number, number], family: string, name: string, quality: QualityLevel = 'good'): ColorMeasurement {
  return { name, hex: '#000000', rgb, lab: rgbU8ToLab(...rgb), family, quality, warnings: [] };
}

test('identical colors: ΔE 0, very similar, never claims they are certainly the same', () => {
  const a = fromRgb([116, 121, 74], 'hijau', 'Hijau zaitun');
  const r = compareColors(a, { ...a }, 'normal');
  assert.equal(r.deltaE, 0);
  assert.equal(r.category, 'very_similar');
  assert.match(r.explanation, /bukan berarti warnanya pasti sama/);
});

test('ΔE matches the Sharma et al. (2005) CIEDE2000 reference pairs', () => {
  // Pairs 1, 7 and 17 of the reference table.
  const cases: [[number, number, number], [number, number, number], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
  ];
  for (const [lab1, lab2, expected] of cases) {
    const r = compareColors(m(lab1), m(lab2), 'normal');
    assert.ok(Math.abs(r.deltaE! - expected) < 1e-4, `${r.deltaE} vs ${expected}`);
  }
});

test('categories follow the thresholds (inclusive upper bounds)', () => {
  assert.equal(categorize(0), 'very_similar');
  assert.equal(categorize(COMPARE_THRESHOLDS.verySimilar), 'very_similar');
  assert.equal(categorize(3.01), 'similar');
  assert.equal(categorize(COMPARE_THRESHOLDS.similar), 'similar');
  assert.equal(categorize(10.01), 'different');
  assert.equal(categorize(5, { verySimilar: 6, similar: 12 }), 'very_similar');
});

test('similar and clearly different real colors', () => {
  const olive = fromRgb([116, 121, 74], 'hijau', 'Hijau zaitun');
  const oliveLighter = fromRgb([126, 130, 82], 'hijau', 'Hijau zaitun');
  const tan = fromRgb([163, 139, 96], 'cokelat', 'Cokelat muda');
  const similar = compareColors(olive, oliveLighter, 'normal');
  assert.equal(similar.category, 'similar');
  const different = compareColors(olive, tan, 'normal');
  assert.equal(different.category, 'different');
  assert.ok(different.deltaE! > 10);
  assert.match(different.explanation, /berbeda/);
  assert.match(different.explanation, /lebih terang/);
});

test('missing color data: uncertain, no ΔE', () => {
  const r = compareColors(m([50, 0, 0]), null, 'deutan');
  assert.equal(r.deltaE, null);
  assert.equal(r.category, 'uncertain');
});

test('poor quality: uncertain with a rescan warning, ΔE still reported', () => {
  const r = compareColors(m([50, 0, 0], 'abu-abu', 'poor'), m([50, 0, 0], 'abu-abu'), 'normal');
  assert.equal(r.category, 'uncertain');
  assert.equal(r.measuredCategory, 'very_similar');
  assert.equal(r.deltaE, 0);
  assert.match(r.warnings[0]!, /benda A buruk/);
  const mixed = compareColors({ ...m([50, 0, 0], 'abu-abu', 'poor'), warnings: ['Area target berisi banyak warna.'] }, m([50, 0, 0]), 'normal');
  assert.match(mixed.warnings[0]!, /banyak warna/);
  assert.doesNotMatch(mixed.explanation, /lebih terang/);
  const uncertain = compareColors(m([50, 0, 0], 'abu-abu', 'uncertain'), m([50, 0, 0], 'abu-abu'), 'normal');
  assert.equal(uncertain.category, 'very_similar');
  assert.match(uncertain.warnings[0]!, /kurang pasti/);
});

test('the profile changes only the note, never ΔE or the category', () => {
  const green = fromRgb([60, 140, 60], 'hijau', 'Hijau');
  const red = fromRgb([170, 50, 40], 'merah', 'Merah');
  const normal = compareColors(green, red, 'normal');
  const deutan = compareColors(green, red, 'deutan');
  assert.equal(normal.deltaE, deutan.deltaE);
  assert.equal(normal.category, deutan.category);
  assert.equal(normal.personalNote, null);
  assert.match(deutan.personalNote!, /deutan/);
  assert.match(deutan.personalNote!, /Pengalaman setiap orang bisa berbeda/);
});

test('same color name with a clear difference is worded without "A hijau, B hijau"', () => {
  const r = compareColors(fromRgb([46, 138, 87], 'hijau', 'Hijau'), fromRgb([39, 174, 96], 'hijau', 'Hijau'), 'normal');
  assert.equal(r.category, 'different');
  assert.ok(Math.abs(r.deltaE! - 11.99) < 0.01);
  assert.match(r.explanation, /Keduanya bernama hijau, tetapi nuansanya cukup berbeda/);
  assert.doesNotMatch(r.explanation, /sedangkan/);
});
