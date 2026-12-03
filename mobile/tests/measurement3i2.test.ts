/**
 * Phase 3I.2 regression tests: each one pins a confirmed audit defect (CA-01 quality false rejection, CA-02 absent
 * color from mixed ROIs, CA-03 stabilizer / tracker coherence). Inputs are synthetic with known truth; expected
 * values are the colors that were put in, never outputs copied from the engine under test.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { analyzeImage, buildPalette, deltaE2000, rgbU8ToLab, type ReferenceColor, type RgbImage } from '../services/colorEngine.ts';
import { createRegionTracker } from '../services/liveRegions.ts';
import { createStabilizer, UNSTABLE_WARNING } from '../services/liveScan.ts';
import type { ColorResult } from '../types/index.ts';

const palette = buildPalette(
  (JSON.parse(readFileSync(new URL('../constants/colors.json', import.meta.url), 'utf8')) as { colors: ReferenceColor[] }).colors,
);
const FULL = { x: 0, y: 0, width: 1, height: 1 };
type Rgb = [number, number, number];

const solid = (rgb: Rgb, w = 40, h = 40): RgbImage => ({
  width: w,
  height: h,
  data: Uint8Array.from({ length: w * h * 3 }, (_, i) => rgb[i % 3]!),
});

/** Rows of two colors: the first `share` of the rows are `a`, the rest `b`. */
function twoColors(a: Rgb, b: Rgb, share: number, size = 40): RgbImage {
  const img = solid(a, size, size);
  for (let y = Math.round(size * share); y < size; y++) for (let x = 0; x < size; x++) img.data.set(b, (y * size + x) * 3);
  return img;
}

// seeded noise (mulberry32 + Box-Muller): reproducible, never Math.random
function gauss(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
}
const de = (a: Rgb, b: Rgb) => deltaE2000(rgbU8ToLab(...a), rgbU8ToLab(...b));

// ---- CA-01: quality must not reject valid digital colors --------------------------------------------

test('CA-01: saturated primaries are measured exactly and are not "overexposed" or poor', () => {
  for (const rgb of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 128, 0], [254, 212, 170]] as Rgb[]) {
    const r = analyzeImage(solid(rgb), palette, FULL);
    assert.deepEqual(r.measured_rgb, rgb);
    assert.equal(r.quality.level, 'good', `${rgb} -> ${r.quality.level} ${r.quality.warnings.map((w) => w.code)}`);
  }
});

test('CA-01: flat black and flat white are named, never "poor"; the ambiguity is stated as uncertain', () => {
  const black = analyzeImage(solid([0, 0, 0]), palette, FULL);
  assert.equal(black.family, 'hitam');
  assert.equal(black.quality.level, 'uncertain');
  assert.equal(black.quality.warnings[0]?.code, 'too_dark');
  const white = analyzeImage(solid([255, 255, 255]), palette, FULL);
  assert.equal(white.family, 'putih');
  assert.equal(white.quality.level, 'uncertain');
  assert.equal(white.quality.warnings[0]?.code, 'overexposed_heavy');
  // no claim about lighting that the pixels cannot prove
  assert.doesNotMatch(white.quality.warnings[0]!.message, /^Area target terlalu terang atau memantulkan/);
});

test('CA-01: a lit target in a dark scene is good; a dark object in a lit scene is not flagged dark', () => {
  const scene = solid([7, 7, 7], 320, 320);
  for (let y = 144; y < 176; y++) for (let x = 144; x < 176; x++) scene.data.set([213, 69, 69], (y * 320 + x) * 3);
  const lit = analyzeImage(scene, palette, { x: 0.45, y: 0.45, width: 0.1, height: 0.1 });
  assert.deepEqual(lit.measured_rgb, [213, 69, 69]);
  assert.equal(lit.quality.level, 'good');

  const room = solid([190, 190, 190], 300, 300);
  for (let y = 100; y < 200; y++) for (let x = 100; x < 200; x++) room.data.set([20, 20, 20], (y * 300 + x) * 3);
  const dark = analyzeImage(room, palette, { x: 0.4, y: 0.4, width: 0.2, height: 0.2 });
  assert.equal(dark.family, 'hitam');
  assert.ok(!dark.quality.warnings.some((w) => w.code === 'too_dark' || w.code === 'dim'));
});

test('CA-01: a glare spot on a surface is still excluded and warned (control, not weakened)', () => {
  const img = solid([62, 106, 143], 100, 100);
  for (let y = 0; y < 100; y++) for (let x = 60; x < 100; x++) img.data.set([255, 255, 255], (y * 100 + x) * 3);
  const r = analyzeImage(img, palette, FULL);
  assert.deepEqual(r.measured_rgb, [62, 106, 143]);
  assert.ok(r.quality.warnings.some((w) => w.code === 'overexposed'));
  assert.equal(r.quality.level, 'uncertain');
});

// ---- CA-02: mixed ROI must never be averaged into an absent color ----------------------------------

test('CA-02: a majority color wins; the minority color is never blended in (62.5/37.5, 85/15, 95/5)', () => {
  const red: Rgb = [185, 54, 48];
  const blue: Rgb = [35, 79, 197];
  for (const share of [0.625, 0.85, 0.95]) {
    const r = analyzeImage(twoColors(red, blue, share), palette, FULL);
    assert.deepEqual(r.measured_rgb, red, `share ${share}`);
  }
  // 62.5% is a clear majority but not a clean reading: it must say so (the baseline said "good", spread 0)
  assert.equal(analyzeImage(twoColors(red, blue, 0.625), palette, FULL).quality.level, 'uncertain');
  assert.equal(analyzeImage(twoColors(red, blue, 0.95), palette, FULL).quality.level, 'good');
});

test('CA-02: with no majority the result is poor and is still one of the colors that are really there', () => {
  const red: Rgb = [185, 54, 48];
  const blue: Rgb = [35, 79, 197];
  const r = analyzeImage(twoColors(red, blue, 0.5), palette, FULL);
  assert.equal(r.quality.level, 'poor');
  assert.ok(de(r.measured_rgb, red) < 1 || de(r.measured_rgb, blue) < 1, `invented color ${r.measured_hex}`);
});

test('CA-02: a red majority that is mostly clipped is no longer measured as gray', () => {
  const img = solid([255, 0, 0], 320, 320);
  for (let y = 0; y < 320; y++) for (let x = 216; x < 320; x++) img.data.set([119, 119, 119], (y * 320 + x) * 3);
  const r = analyzeImage(img, palette, FULL);
  assert.deepEqual(r.measured_rgb, [255, 0, 0]);
});

test('noise and gradients on ONE surface do not trigger a false mixed-color warning (no regression)', () => {
  const g = gauss(11);
  for (const sigma of [3, 6, 10, 15]) {
    const img = solid([197, 31, 48], 24, 24);
    for (let i = 0; i < img.data.length; i++) img.data[i] = Math.max(0, Math.min(255, Math.round(img.data[i]! + g() * sigma)));
    const r = analyzeImage(img, palette, FULL);
    assert.ok(de(r.measured_rgb, [197, 31, 48]) < 2.5, `sigma ${sigma}: ${r.measured_hex}`);
    assert.ok(!r.quality.warnings.some((w) => w.code.startsWith('mixed')), `sigma ${sigma}`);
  }
  const ramp = solid([0, 0, 0], 320, 320);
  for (let y = 0; y < 320; y++) for (let x = 0; x < 320; x++) ramp.data.fill(Math.round(36 + (180 * x) / 319), (y * 320 + x) * 3, (y * 320 + x) * 3 + 3);
  assert.notEqual(analyzeImage(ramp, palette, FULL).quality.level, 'poor');
});

// ---- CA-03: stabilizer and tracker -----------------------------------------------------------------

function reading(rgb: Rgb): ColorResult {
  return analyzeImage(solid(rgb, 24, 24), palette, FULL);
}

test('CA-03: the shown record is coherent: HEX, RGB, Lab and delta E describe the same swatch', () => {
  const red = reading([197, 31, 48]);
  const brighter = reading([209, 39, 56]);
  assert.equal(brighter.color_id, red.color_id, 'fixture premise: both read as the same palette color');
  const s = createStabilizer();
  let shown = s.push(red, 0);
  for (const [i, r] of [red, brighter, red, brighter, brighter].entries()) shown = s.push(r, 125 * (i + 1));
  const out = shown.result!;
  assert.ok(deltaE2000(rgbU8ToLab(...out.measured_rgb), out.measured_lab) < 0.05, 'Lab must follow the displayed RGB');
  assert.equal(out.measured_hex, `#${out.measured_rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`);
  const ref = [1, 3, 5].map((i) => parseInt(out.reference_hex.slice(i, i + 2), 16)) as Rgb;
  assert.ok(Math.abs(out.delta_e - de(out.measured_rgb, ref)) < 0.02, 'delta E must follow the displayed RGB');
});

test('CA-03: alternating names are flagged unstable instead of silently keeping the first name', () => {
  const a = reading([197, 31, 48]);
  const b = reading([60, 90, 200]);
  const s = createStabilizer();
  s.push(a, 0);
  let last = s.push(a, 125); // the label is acquired on a, then the readings start alternating
  assert.equal(last.state, 'live');
  for (let i = 2; i < 14; i++) last = s.push(i % 2 ? b : a, i * 125);
  assert.equal(last.result?.color_id, a.color_id, 'alternation never makes a 3-in-a-row run, so the name stays');
  assert.equal(last.state, 'uncertain');
  assert.equal(last.warning, UNSTABLE_WARNING);
});

test('CA-03: a steady scene and a real switch are not flagged unstable (responsiveness unchanged)', () => {
  const a = reading([197, 31, 48]);
  const b = reading([60, 90, 200]);
  const s = createStabilizer();
  for (let i = 0; i < 8; i++) assert.notEqual(s.push(a, i * 125).warning, UNSTABLE_WARNING);
  let shown = s.push(b, 1000);
  assert.equal(shown.result?.color_id, a.color_id, 'one different reading never flips the label');
  shown = s.push(b, 1125);
  shown = s.push(b, 1250); // third consecutive reading of b
  assert.equal(shown.result?.color_id, b.color_id);
  assert.equal(shown.state, 'live');
});

test('CA-03: a region track that timed out is not revived by a late update at the same place', () => {
  const region = { cells: [0], centroid: { x: 0.25, y: 0.25 }, bounds: { x: 0, y: 0, width: 0.5, height: 0.5 }, share: 0.25 };
  const red = reading([197, 31, 48]);
  const blue = reading([35, 79, 197]);
  const tracker = createRegionTracker();
  tracker.update([{ region, color: red }], 1000);
  const first = tracker.update([{ region, color: red }], 1300)[0]!;
  // 901 ms without any update or tick (> 800 ms stale limit)
  const late = tracker.update([{ region, color: blue }], 2201);
  assert.equal(late.length, 1);
  assert.notEqual(late[0]!.trackingId, first.trackingId, 'a new region, not the expired track');
  assert.notEqual(late[0]!.label.result?.color_id, red.color_id, 'never shows the old red for the new blue');
});
