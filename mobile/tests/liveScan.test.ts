/** Unit tests for Live Scan: YUV patch sampling, Color Engine on patches, stabilizer, lifecycle rules. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { analyzeImage, buildPalette, type ReferenceColor } from '../services/colorEngine.ts';
import {
  frameRectFromPoints,
  isLimitedRange,
  LIVE_PATCH,
  sampleYuvPatch,
  yuvToRgb,
  type YuvFrame,
} from '../services/liveFrame.ts';
import {
  ACQUIRE_AFTER,
  analysisShouldRun,
  cameraShouldRun,
  createStabilizer,
  liveWarning,
  nextIntervalMs,
  STALE_MS,
  SWITCH_AFTER,
} from '../services/liveScan.ts';
import type { ColorResult } from '../types/index.ts';

const colorsJson = JSON.parse(readFileSync(new URL('../constants/colors.json', import.meta.url), 'utf8')) as { colors: ReferenceColor[] };
const palette = buildPalette(colorsJson.colors);
const FULL = { x: 0, y: 0, width: 1, height: 1 };

type Rgb = [number, number, number];
const hexToRgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

// Forward BT.601 (JFIF) so test frames are built independently of the code under test.
function rgbToYuv([r, g, b]: Rgb, limited = false): Rgb {
  let y = 0.299 * r + 0.587 * g + 0.114 * b;
  let u = -0.168736 * r - 0.331264 * g + 0.5 * b;
  let v = 0.5 * r - 0.418688 * g - 0.081312 * b;
  if (limited) {
    y = 16 + (y * 219) / 255;
    u *= 224 / 255;
    v *= 224 / 255;
  }
  return [Math.round(y), Math.round(u + 128), Math.round(v + 128)];
}

interface FrameOptions {
  width?: number;
  height?: number;
  /** semi-planar (interleaved UV, pixel stride 2) like most phones, or fully planar (stride 1) */
  semiPlanar?: boolean;
  rowPadding?: number;
  limited?: boolean;
  /** color of the pixel at (x, y) */
  at: (x: number, y: number) => Rgb;
}

function makeFrame(o: FrameOptions): YuvFrame {
  const width = o.width ?? 64;
  const height = o.height ?? 48;
  const pad = o.rowPadding ?? 0;
  const semi = o.semiPlanar ?? true;
  const yRow = width + pad;
  const uvPx = semi ? 2 : 1;
  const uvRow = (semi ? width : width / 2) + pad;
  const y = new Uint8Array(yRow * height);
  const u = new Uint8Array(uvRow * (height / 2));
  const v = new Uint8Array(uvRow * (height / 2));
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [yy, uu, vv] = rgbToYuv(o.at(px, py), o.limited);
      y[py * yRow + px] = yy;
      if (py % 2 === 0 && px % 2 === 0) {
        u[(py >> 1) * uvRow + (px >> 1) * uvPx] = uu;
        v[(py >> 1) * uvRow + (px >> 1) * uvPx] = vv;
      }
    }
  }
  return { y, u, v, yRow, uRow: uvRow, vRow: uvRow, yPx: 1, uPx: uvPx, vPx: uvPx, width, height, limitedRange: o.limited ?? false };
}

const wholeFrame = (f: YuvFrame) => ({ left: 0, top: 0, right: f.width, bottom: f.height });
const close = (a: ArrayLike<number>, b: Rgb, tolerance = 3) => {
  for (let i = 0; i < a.length; i += 3) for (let c = 0; c < 3; c++) assert.ok(Math.abs(a[i + c]! - b[c]!) <= tolerance, `px ${i / 3} ch ${c}: ${a[i + c]} vs ${b[c]}`);
};

// ---- conversion ----

test('yuvToRgb round-trips BT.601 full and limited range', () => {
  for (const rgb of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [128, 128, 128], [200, 120, 40], [20, 20, 20]] as Rgb[]) {
    for (const limited of [false, true]) {
      const [y, u, v] = rgbToYuv(rgb, limited);
      const out = [0, 0, 0];
      yuvToRgb(y, u, v, limited, out, 0);
      close(out, rgb, 3);
    }
  }
});

test('limited range is detected from the frame pixel format, everything else is read as full range', () => {
  assert.equal(isLimitedRange('yuv-420-8-bit-video'), true);
  assert.equal(isLimitedRange('yuv-420-8-bit-full'), false);
  assert.equal(isLimitedRange('unknown'), false);
});

test('reading limited-range data as full range would be visibly wrong (so the flag matters)', () => {
  const [y, u, v] = rgbToYuv([255, 255, 255], true);
  const asFull = [0, 0, 0];
  yuvToRgb(y, u, v, false, asFull, 0);
  assert.ok(asFull[0]! < 240);
});

// ---- patch sampling ----

test('solid colors survive sampling for planar and semi-planar chroma, with row padding', () => {
  for (const semiPlanar of [true, false]) {
    for (const rowPadding of [0, 8]) {
      for (const limited of [false, true]) {
        const rgb: Rgb = [180, 60, 40];
        const f = makeFrame({ semiPlanar, rowPadding, limited, at: () => rgb });
        close(sampleYuvPatch(f, wholeFrame(f), LIVE_PATCH), rgb, 4);
      }
    }
  }
});

test('the patch comes from the requested rectangle only', () => {
  const red: Rgb = [200, 30, 30];
  const blue: Rgb = [30, 30, 200];
  const f = makeFrame({ at: (x) => (x < 32 ? red : blue) });
  close(sampleYuvPatch(f, { left: 2, top: 4, right: 26, bottom: 40 }, LIVE_PATCH), red, 4);
  close(sampleYuvPatch(f, { left: 38, top: 4, right: 62, bottom: 40 }, LIVE_PATCH), blue, 4);
});

test('a reticle moved to a new place measures that place', () => {
  const f = makeFrame({ at: (x, y) => (x >= 40 && y >= 24 ? [20, 160, 60] : [220, 220, 220]) });
  close(sampleYuvPatch(f, { left: 44, top: 28, right: 60, bottom: 44 }, LIVE_PATCH), [20, 160, 60], 4);
});

test('a truncated last chroma row does not produce NaN', () => {
  const f = makeFrame({ at: () => [100, 100, 100] });
  const cut = { ...f, u: f.u.subarray(0, f.u.length - 40), v: f.v.subarray(0, f.v.length - 40) };
  const patch = sampleYuvPatch(cut, wholeFrame(cut), LIVE_PATCH);
  assert.ok(patch.every((n) => Number.isFinite(n) && n >= 0 && n <= 255));
});

// ---- reticle -> frame mapping / orientation ----

test('frameRectFromPoints: bounding box of the mapped corners, whatever the rotation', () => {
  const upright = [{ x: 10, y: 20 }, { x: 30, y: 20 }, { x: 30, y: 40 }, { x: 10, y: 40 }];
  // 90 degree rotated order/axes (sensor buffer rotated vs. the screen): same rectangle.
  const rotated = [{ x: 30, y: 20 }, { x: 30, y: 40 }, { x: 10, y: 40 }, { x: 10, y: 20 }];
  const expected = { left: 10, top: 20, right: 30, bottom: 40 };
  assert.deepEqual(frameRectFromPoints(upright, 64, 48), expected);
  assert.deepEqual(frameRectFromPoints(rotated, 64, 48), expected);
});

test('frameRectFromPoints clamps to the buffer and rejects empty or invalid rectangles', () => {
  assert.deepEqual(frameRectFromPoints([{ x: -5, y: -5 }, { x: 20, y: 20 }], 64, 48), { left: 0, top: 0, right: 20, bottom: 20 });
  assert.equal(frameRectFromPoints([{ x: 70, y: 10 }, { x: 90, y: 30 }], 64, 48), null);
  assert.equal(frameRectFromPoints([{ x: 10, y: 10 }, { x: 11, y: 11 }], 64, 48), null);
  assert.equal(frameRectFromPoints([{ x: NaN, y: 1 }], 64, 48), null);
});

// ---- Color Engine on live patches ----

const measure = (patch: number[]) => analyzeImage({ width: LIVE_PATCH, height: LIVE_PATCH, data: Uint8Array.from(patch) }, palette, FULL);

test('controlled solid patches map to their own palette color (end to end YUV -> name)', () => {
  const sample = colorsJson.colors.filter((c) => !['hitam', 'putih'].includes(c.id)).filter((_, i) => i % 3 === 0);
  let checked = 0;
  for (const ref of sample) {
    const rgb = hexToRgb(ref.hex);
    const f = makeFrame({ at: () => rgb });
    const result = measure(sampleYuvPatch(f, wholeFrame(f), LIVE_PATCH));
    // Quantizing through YUV costs a few RGB steps; the nearest palette color must still be the same family-wise.
    assert.ok(result.delta_e < 6, `${ref.id}: delta_e ${result.delta_e}`);
    assert.equal(result.color_id, ref.id, `${ref.id} measured as ${result.color_id}`);
    checked++;
  }
  assert.ok(checked >= 15);
});

test('mixed colors in the reticle are reported as uncertain/poor, not as a confident average', () => {
  const f = makeFrame({ at: (x) => (x < 32 ? [220, 30, 30] : [30, 30, 220]) });
  const result = measure(sampleYuvPatch(f, wholeFrame(f), LIVE_PATCH));
  assert.notEqual(result.quality.level, 'good');
  assert.ok(result.quality.warnings.some((w) => w.code.startsWith('mixed_colors')));
});

test('a dark patch is named but uncertain (never hidden), and blown-out white is not good', () => {
  const dark = measure(sampleYuvPatch(makeFrame({ at: () => [12, 14, 12] }), { left: 0, top: 0, right: 64, bottom: 48 }, LIVE_PATCH));
  assert.equal(dark.quality.level, 'uncertain');
  assert.match(liveWarning(dark) ?? '', /sangat gelap/);
  const blown = measure(sampleYuvPatch(makeFrame({ at: () => [255, 255, 255] }), { left: 0, top: 0, right: 64, bottom: 48 }, LIVE_PATCH));
  assert.equal(blown.quality.level, 'uncertain');
  assert.equal(blown.quality.warnings[0]?.code, 'overexposed_heavy');
  // near-white that is not clipped in every channel is a valid bright color, not glare
  const cream = measure(sampleYuvPatch(makeFrame({ at: () => [255, 255, 240] }), { left: 0, top: 0, right: 64, bottom: 48 }, LIVE_PATCH));
  assert.equal(cream.quality.level, 'good');
});

test('the live patch measurement equals the Color Engine on the same RGB pixels (no second implementation)', () => {
  const rgb: Rgb = [90, 120, 60];
  const patch = new Array<number>(LIVE_PATCH * LIVE_PATCH * 3).fill(0).map((_, i) => rgb[i % 3]!);
  const direct = analyzeImage({ width: LIVE_PATCH, height: LIVE_PATCH, data: Uint8Array.from(patch) }, palette, FULL);
  assert.deepEqual(measure(patch), direct);
  assert.deepEqual(direct.measured_rgb, rgb);
  assert.equal(direct.measured_hex, '#5A783C');
});

// ---- stabilizer ----

function reading(id: string, level: 'good' | 'uncertain' | 'poor' = 'good', rgb: Rgb = [100, 100, 100]): ColorResult {
  const ref = colorsJson.colors.find((c) => c.id === id)!;
  return {
    color_name: ref.name_id,
    color_name_en: ref.name_en,
    color_id: id,
    family: ref.family,
    measured_hex: '#646464',
    measured_rgb: rgb,
    measured_lab: [0, 0, 0],
    reference_hex: ref.hex,
    delta_e: 1,
    alternatives: [],
    quality: {
      level,
      mean_lightness: 50,
      dark_fraction: 0,
      overexposed_fraction: 0,
      color_spread: 1,
      warnings: level === 'poor' ? [{ code: 'too_dark', message: 'gelap' }] : level === 'uncertain' ? [{ code: 'mixed_colors', message: 'campur' }] : [],
    },
    region_of_interest: FULL,
    image_size: [24, 24],
  } as ColorResult;
}

const ids = colorsJson.colors.map((c) => c.id);
const [A, B] = [ids[0]!, ids[10]!];

test('stabilizer: label appears after consecutive readings, not on the first', () => {
  const s = createStabilizer();
  assert.equal(s.push(reading(A), 0).state, 'unavailable');
  for (let i = 1; i < ACQUIRE_AFTER; i++) s.push(reading(A), i * 125);
  const shown = s.push(reading(A), 1000);
  assert.equal(shown.state, 'live');
  assert.equal(shown.result?.color_id, A);
});

test('stabilizer: a single outlier never flips the label; a real change does after SWITCH_AFTER readings', () => {
  const s = createStabilizer();
  let t = 0;
  for (let i = 0; i < 4; i++) s.push(reading(A), (t += 125));
  assert.equal(s.push(reading(B), (t += 125)).result?.color_id, A);
  assert.equal(s.push(reading(A), (t += 125)).result?.color_id, A);
  for (let i = 0; i < SWITCH_AFTER - 1; i++) assert.equal(s.push(reading(B), (t += 125)).result?.color_id, A);
  assert.equal(s.push(reading(B), (t += 125)).result?.color_id, B);
});

test('stabilizer: swatch is the rolling median, so one noisy frame does not move it', () => {
  const s = createStabilizer();
  let last = s.push(reading(A, 'good', [100, 100, 100]), 0);
  for (const rgb of [[102, 100, 98], [100, 101, 100], [160, 100, 100], [101, 99, 100]] as Rgb[]) last = s.push(reading(A, 'good', rgb), 125);
  // window = readings after the label was acquired: R 102,100,160,101 -> median 101.5 -> 102 (the 160 outlier is ignored)
  assert.deepEqual(last.result?.measured_rgb, [102, 100, 100]);
  assert.equal(last.result?.measured_hex, '#666464');
});

test('stabilizer: poor quality clears the name and warns; recovery needs fresh readings', () => {
  const s = createStabilizer();
  for (let i = 0; i < 3; i++) s.push(reading(A), i * 125);
  const poor = s.push(reading(A, 'poor'), 500);
  assert.equal(poor.state, 'poor');
  assert.equal(poor.result, null);
  assert.ok(poor.warning);
  assert.equal(s.push(reading(A), 625).state, 'unavailable');
  assert.equal(s.push(reading(A), 750).state, 'live');
});

test('stabilizer: uncertain readings are labelled uncertain with the live warning', () => {
  const s = createStabilizer();
  s.push(reading(A, 'uncertain'), 0);
  const shown = s.push(reading(A, 'uncertain'), 125);
  assert.equal(shown.state, 'uncertain');
  assert.ok(shown.warning);
});

test('stabilizer: stale labels are cleared, fresh ones are not', () => {
  const s = createStabilizer();
  for (let i = 0; i < 3; i++) s.push(reading(A), i * 125);
  assert.equal(s.tick(250 + STALE_MS - 1), null);
  assert.equal(s.tick(250 + STALE_MS + 1)?.state, 'unavailable');
  assert.equal(s.tick(10_000), null); // already cleared
});

test('stabilizer: clear() (pause/resume, mode switch) forgets everything', () => {
  const s = createStabilizer();
  for (let i = 0; i < 3; i++) s.push(reading(A), i * 125);
  s.clear();
  assert.equal(s.push(reading(A), 1000).state, 'unavailable');
});

// ---- throttle + lifecycle ----

test('adaptive throttle: ~8 Hz when cheap, slower when slow, capped', () => {
  assert.equal(nextIntervalMs(3), 125);
  assert.equal(nextIntervalMs(60), 240);
  assert.equal(nextIntervalMs(900), 500);
});

test('camera lifecycle: runs only when focused, foreground, permitted and a device exists', () => {
  const on = { focused: true, appActive: true, permitted: true, hasDevice: true };
  assert.equal(cameraShouldRun(on), true);
  for (const key of Object.keys(on) as (keyof typeof on)[]) assert.equal(cameraShouldRun({ ...on, [key]: false }), false, key);
});

test('analysis stops on pause and whenever the camera is not running (switch to Focus Scan, background, no permission)', () => {
  assert.equal(analysisShouldRun(true, false), true);
  assert.equal(analysisShouldRun(true, true), false);
  assert.equal(analysisShouldRun(false, false), false);
  // pause then resume
  let paused = false;
  paused = true;
  assert.equal(analysisShouldRun(true, paused), false);
  paused = false;
  assert.equal(analysisShouldRun(true, paused), true);
});

// ---- parity with the Python reference engine (fixtures: backend/tools/export_live_patch_fixtures.py) ----

test('Color Engine on live patches is identical to the Python reference (id, HEX, quality, warnings, delta E)', () => {
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures/parity/live_patches.json', import.meta.url), 'utf8')) as Record<
    string,
    { rgb: number[]; color_id: string; hex: string; level: string; codes: string[]; delta_e: number }
  >;
  const names = Object.keys(fixtures);
  assert.ok(names.length >= 14);
  for (const name of names) {
    const expected = fixtures[name]!;
    const actual = measure(expected.rgb);
    assert.equal(actual.color_id, expected.color_id, `${name}: id`);
    assert.equal(actual.measured_hex, expected.hex, `${name}: hex`);
    assert.equal(actual.quality.level, expected.level, `${name}: level`);
    assert.deepEqual(actual.quality.warnings.map((w) => w.code).sort(), expected.codes, `${name}: warnings`);
    assert.ok(Math.abs(actual.delta_e - expected.delta_e) < 0.011, `${name}: delta_e`);
  }
});
