/**
 * Parity test: the on-device TypeScript Color Engine vs the reference Python engine.
 *
 * Fixtures and expected results come from backend/tools/export_parity_fixtures.py. Both engines
 * read identical pixels (lossless PNG), so any difference is in the analysis math itself.
 *
 * Run: npm test   (Node 24 runs TypeScript directly)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

import type { ColorResult, RegionOfInterest } from '../types/index.ts';
import {
  analyzeImage,
  base64ToBytes,
  buildPalette,
  deltaE2000,
  downsampleArea,
  type ReferenceColor,
  type RgbImage,
  rgbU8ToLab,
  roundHalfEven,
} from '../services/colorEngine.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = join(here, 'fixtures', 'parity');
const palette = buildPalette(
  (JSON.parse(readFileSync(join(here, '..', 'constants', 'colors.json'), 'utf8')) as { colors: ReferenceColor[] }).colors,
);

/** Minimal PNG decoder: 8-bit RGB, non-interlaced (what PIL writes for our fixtures). */
function decodePng(buffer: Buffer): RgbImage {
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const kind = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (kind === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8, 'bit depth');
      assert.equal(data[9], 2, 'color type RGB');
      assert.equal(data[12], 0, 'non-interlaced');
    } else if (kind === 'IDAT') {
      idat.push(data);
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 3;
  const out = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= 3 ? out[y * stride + x - 3]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= 3 && y > 0 ? out[(y - 1) * stride + x - 3]! : 0;
      let predictor = 0;
      if (filter === 1) predictor = a;
      else if (filter === 2) predictor = b;
      else if (filter === 3) predictor = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (line[x]! + predictor) & 0xff;
    }
  }
  return { width, height, data: out };
}

interface Fixture {
  name: string;
  file: string;
  roi: RegionOfInterest | null;
  expected: ColorResult;
}

const fixtures = JSON.parse(readFileSync(join(fixtureDir, 'manifest.json'), 'utf8')) as Fixture[];

test('palette matches the backend palette (62 colors)', () => {
  const backend = readFileSync(join(here, '..', '..', 'backend', 'colors.json'), 'utf8');
  const mobile = readFileSync(join(here, '..', 'constants', 'colors.json'), 'utf8');
  assert.deepEqual(JSON.parse(mobile), JSON.parse(backend));
  assert.equal(palette.colors.length, 62);
});

test('every reference color maps back to itself with ΔE 0', () => {
  for (const color of palette.colors) {
    const image: RgbImage = { width: 32, height: 32, data: new Uint8Array(32 * 32 * 3) };
    for (let i = 0; i < 32 * 32; i++) image.data.set(color.rgb, i * 3);
    const result = analyzeImage(image, palette);
    assert.equal(result.color_id, color.id, color.id);
    assert.equal(result.delta_e, 0);
  }
});

test('round half to even matches Python', () => {
  assert.deepEqual([0.5, 1.5, 2.5, -0.5, 2.4, 2.6].map(roundHalfEven), [0, 2, 2, 0, 2, 3]);
});

test('CIEDE2000 matches the Sharma et al. reference pairs', () => {
  // Pairs 1, 7, 17 and 25 from Sharma, Wu & Dalal (2005), Table 1.
  const cases: [number[], number[], number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 0, 0], [50, -1, 2], 2.3669],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
    [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  ];
  for (const [a, b, expected] of cases) assert.ok(Math.abs(deltaE2000(a, b) - expected) < 1e-4, `${expected}`);
});

test('sRGB -> Lab matches skimage for primaries', () => {
  const [L, a, b] = rgbU8ToLab(255, 0, 0);
  assert.ok(Math.abs(L - 53.2408) < 1e-3 && Math.abs(a - 80.0925) < 1e-3 && Math.abs(b - 67.2032) < 1e-3);
});

test('area downsampling averages blocks and keeps size rules', () => {
  const image: RgbImage = { width: 320, height: 240, data: new Uint8Array(320 * 240 * 3).fill(100) };
  const small = downsampleArea(image, 160);
  assert.equal(small.width, 160);
  assert.equal(small.height, 120);
  assert.ok(small.data.every((v) => v === 100));
  assert.equal(downsampleArea(image, 400), image);
});

test('base64 decoder', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253]);
  assert.deepEqual(base64ToBytes(Buffer.from(bytes).toString('base64')), bytes);
});

for (const fixture of fixtures) {
  test(`parity with Python engine: ${fixture.name}`, () => {
    const image = decodePng(readFileSync(join(fixtureDir, fixture.file)));
    const actual = analyzeImage(image, palette, fixture.roi);
    const expected = fixture.expected;

    assert.equal(actual.color_id, expected.color_id, 'nearest reference color');
    assert.equal(actual.family, expected.family);
    assert.deepEqual(actual.image_size, expected.image_size);
    actual.measured_rgb.forEach((v, i) => assert.ok(Math.abs(v - expected.measured_rgb[i]!) <= 1, `rgb[${i}] ${v} vs ${expected.measured_rgb[i]}`));
    actual.measured_lab.forEach((v, i) => assert.ok(Math.abs(v - expected.measured_lab[i]!) <= 0.5, `lab[${i}] ${v} vs ${expected.measured_lab[i]}`));
    assert.ok(Math.abs(actual.delta_e - expected.delta_e) <= 0.5, `ΔE ${actual.delta_e} vs ${expected.delta_e}`);
    assert.deepEqual(actual.alternatives.map((a) => a.id), expected.alternatives.map((a) => a.id), 'alternatives');

    assert.equal(actual.quality.level, expected.quality.level, 'quality level');
    assert.deepEqual(actual.quality.warnings, expected.quality.warnings, 'warnings');
    assert.ok(Math.abs(actual.quality.mean_lightness - expected.quality.mean_lightness) <= 0.1, 'mean lightness');
    assert.ok(Math.abs(actual.quality.color_spread - expected.quality.color_spread) <= 0.5, 'color spread');
    assert.ok(Math.abs(actual.quality.overexposed_fraction - expected.quality.overexposed_fraction) <= 0.005, 'overexposed');
    assert.ok(Math.abs(actual.quality.dark_fraction - expected.quality.dark_fraction) <= 0.005, 'dark');
  });
}
