/** Frozen digital accuracy baseline. Run from the repo root; reports failures without tuning the engine. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { machine, release } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeImage, buildPalette, deltaE2000, downsampleArea, rgbU8ToLab, roiToCropBox, type ReferenceColor, type RgbImage } from '../../services/colorEngine.ts';
import { compareColors, measurementFromResult } from '../../services/compareColors.ts';
import { frameRectFromPoints, isLimitedRange, LIVE_PATCH, sampleYuvGrid, sampleYuvPatch, yuvToRgb, type YuvFrame } from '../../services/liveFrame.ts';
import { buildLiveAiContext, configureColorVocabulary, measureScene, validateInsight } from '../../services/liveAiCore.ts';
import { createRegionTracker, gridRows, measureRegion, segmentGrid, type Region } from '../../services/liveRegions.ts';
import { createStabilizer, nextGridIntervalMs, nextIntervalMs } from '../../services/liveScan.ts';
import { mentionsMeasuredColor, parseModelOutput } from '../../services/explainText.ts';
import { buildMemory, resolveProfileRecord } from '../../services/personalMemory.ts';
import { boxToRoi, centerBoxInRect, containBoxToRoi, containRect } from '../../services/roi.ts';
import type { ColorResult, RegionOfInterest } from '../../types/index.ts';

type RGB = [number, number, number];
type Sample = { id: string; hex: string; rgb: RGB; family: string | null; acceptableNames: string[] };
type Probe = { id: string; source: string; roi: RegionOfInterest; purpose: string; expectedHex?: string; expectedQuality?: string; expectedCrop?: number[] };
type PythonRow = { id: string; result: ColorResult; elapsedMs: number; width?: number; height?: number; data?: string };
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const outFile = process.argv[2] ?? '/tmp/berwarna-color-baseline.json';
const read = (name: string) => readFileSync(join(here, name), 'utf8');
const digest = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
const manifest = JSON.parse(read('expected-results.json')) as { version: string; samples: Sample[] };
const mobilePalette = readFileSync(join(root, 'mobile/constants/colors.json'));
const backendPalette = readFileSync(join(root, 'backend/colors.json'));
const refs = (JSON.parse(mobilePalette.toString()) as { colors: ReferenceColor[] }).colors;
const palette = buildPalette(refs);
const full = { x: 0, y: 0, width: 1, height: 1 };
const center = { x: 0.35, y: 0.35, width: 0.3, height: 0.3 };
const screen = { width: 240, height: 240 };
const quad = { width: 384, height: 256 };
const rotated = { width: 256, height: 384 };
const rgb = (hex: string) => [...Buffer.from(hex.replace('#', ''), 'hex')] as RGB;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const round = (value: number) => Number(value.toFixed(6));
const clamp = (value: number) => Math.max(0, Math.min(255, Math.round(value)));
const stats = (data: number[]) => {
  if (!data.length) return null;
  const values = [...data].sort((a, b) => a - b);
  const median = (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2;
  return { n: values.length, mean: round(values.reduce((sum, v) => sum + v, 0) / values.length),
    median: round(median), p95: round(values[Math.ceil(values.length * 0.95) - 1]!), max: round(values.at(-1)!) };
};

// Independent sRGB XYZ matrix and white derived from the W3C primaries/white. Apply CIE Lab at D65,
// before CSS Lab's D65→D50 adaptation. This is solely a reference, never used for classification.
function referenceLab(color: RGB): RGB {
  const matrix = [
    [506752 / 1228815, 87881 / 245763, 12673 / 70218],
    [87098 / 409605, 175762 / 245763, 12673 / 175545],
    [7918 / 409605, 87881 / 737289, 1001167 / 1053270],
  ];
  const linear = color.map((byte) => {
    const v = byte / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const white = [0.3127 / 0.3290, 1, (1 - 0.3127 - 0.3290) / 0.3290];
  const [x, y, z] = matrix.map((row, i) => {
    const t = row.reduce((s, value, j) => s + value * linear[j]!, 0) / white[i]!;
    return t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29;
  }) as RGB;
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const probes: Probe[] = [
  // In a 240-square view, a 384x256 image covers at 360x240 (60 px crop each side),
  // or contains at 240x160 (40 px letterbox above/below). For 256x384 the bars are horizontal offsets.
  { id: 'cover-top-left', source: 'quadrants', roi: boxToRoi({ x: 20, y: 24, size: 38 }, screen, quad), purpose: 'focus-cover', expectedHex: '#B93630', expectedCrop: [85, 26, 126, 66] },
  { id: 'cover-bottom-right', source: 'quadrants', roi: boxToRoi({ x: 172, y: 171, size: 38 }, screen, quad), purpose: 'focus-cover', expectedHex: '#D8AF38', expectedCrop: [247, 182, 288, 223] },
  { id: 'contain-bottom-left', source: 'quadrants', roi: containBoxToRoi({ x: 20, y: 148, size: 37 }, screen, quad), purpose: 'inspector-contain', expectedHex: '#234FC5', expectedCrop: [32, 173, 91, 232] },
  { id: 'contain-tap-letterbox', source: 'quadrants', roi: containBoxToRoi(centerBoxInRect(176, 0, 40, containRect(screen, quad)), screen, quad), purpose: 'inspector-contain', expectedHex: '#2D914D', expectedCrop: [250, 0, 314, 64] },
  { id: 'contain-rotated-top-left', source: 'quadrants-rotated', roi: containBoxToRoi({ x: 47, y: 22, size: 40 }, screen, rotated), purpose: 'inspector-contain', expectedHex: '#234FC5', expectedCrop: [11, 35, 75, 99] },
  { id: 'contain-exif6-top-left', source: 'quadrants-exif6', roi: containBoxToRoi({ x: 47, y: 22, size: 40 }, screen, rotated), purpose: 'inspector-contain', expectedHex: '#234FC5', expectedCrop: [11, 35, 75, 99] },
  { id: 'contain-resized-bottom-left', source: 'quadrants-resized', roi: containBoxToRoi({ x: 20, y: 148, size: 37 }, screen, { width: 288, height: 192 }), purpose: 'inspector-contain', expectedHex: '#234FC5', expectedCrop: [24, 130, 68, 174] },
  { id: 'transparent-without-icc', source: 'transparent-rgb', roi: full, purpose: 'python-decoder-alpha', expectedHex: '#FFFFFF' },
  { id: 'transparent-with-srgb-icc', source: 'transparent-icc', roi: full, purpose: 'python-decoder-alpha', expectedHex: '#FFFFFF' },
  { id: 'equal-split', source: 'split', roi: full, purpose: 'mixture', expectedQuality: 'poor' },
  { id: 'small-patch-tight', source: 'small-patch', roi: { x: 154 / 320, y: 154 / 320, width: 12 / 320, height: 12 / 320 }, purpose: 'small-roi', expectedHex: '#C53937', expectedQuality: 'uncertain' },
  { id: 'small-patch-in-center', source: 'small-patch', roi: center, purpose: 'contamination', expectedHex: '#C53937' },
  { id: 'isolated-foreground', source: 'foreground-background', roi: center, purpose: 'roi-isolation', expectedHex: '#357E49' },
  { id: 'large-roi-background', source: 'foreground-background', roi: full, purpose: 'contamination', expectedHex: '#357E49' },
  { id: 'lit-foreground-dark-scene', source: 'black-background', roi: { x: 0.46, y: 0.46, width: 0.08, height: 0.08 }, purpose: 'scene-lightness', expectedHex: '#D54545', expectedQuality: 'good' },
  { id: 'glare-with-unclipped-pixels', source: 'glare', roi: full, purpose: 'clipping', expectedHex: '#3E6A8F' },
  { id: 'clipped-red-majority', source: 'clipped-red-minority', roi: full, purpose: 'clipping', expectedHex: '#FF0000' },
  { id: 'synthetic-brightness-ramp', source: 'brightness-ramp', roi: full, purpose: 'gradient' },
  { id: 'hard-shadow', source: 'shadow-hard-color', roi: full, purpose: 'shadows' },
  { id: 'resampling-stress', source: 'resampling-stress', roi: full, purpose: 'resampling' },
  { id: 'three-regions', source: 'three-regions', roi: full, purpose: 'grid-input' },
  { id: 'neutral-shadow', source: 'shadow-same-surface', roi: full, purpose: 'grid-input' },
  { id: 'duplicate-regions', source: 'duplicate-regions', roi: full, purpose: 'grid-input' },
  { id: 'grid-boundary-1px', source: 'grid-boundary-1px', roi: full, purpose: 'grid-input' },
];

const jobs = [...manifest.samples.map((s) => ({ id: s.id, source: s.id, roi: full })), ...probes];
const py = JSON.parse(execFileSync(process.env.PYTHON ?? join(root, 'backend/.venv/bin/python'), [join(here, 'fixtures.py')], {
  input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 24_000_000,
})) as { versions: Record<string, string>; engine: PythonRow[]; sharma: number[]; rampDownsample: { data: string; width: number; height: number } };
const images = new Map<string, RgbImage>();
for (const [i, row] of py.engine.entries()) {
  if (row.data && row.width && row.height) images.set(jobs[i]!.source, { width: row.width, height: row.height, data: Buffer.from(row.data, 'base64') });
}
function image(id: string): RgbImage {
  const value = images.get(id);
  if (!value) throw new Error(`Missing decoded fixture: ${id}`);
  return value;
}

function summarize(c: ColorResult) {
  return { rgb: c.measured_rgb, hex: c.measured_hex, lab: c.measured_lab, family: c.family, label: c.color_name,
    id: c.color_id, referenceHex: c.reference_hex, nearestDeltaE: c.delta_e, quality: c.quality.level,
    warnings: c.quality.warnings.map((w) => w.code), lightness: c.quality.mean_lightness, darkFraction: c.quality.dark_fraction,
    clippedFraction: c.quality.overexposed_fraction, spread: c.quality.color_spread,
    alternatives: c.alternatives.map((a) => ({ id: a.id, deltaE: a.delta_e })) };
}
function mobile(img: RgbImage, roi: RegionOfInterest) {
  const start = performance.now();
  const result = analyzeImage(img, palette, roi);
  return { elapsedMs: round(performance.now() - start), result };
}

// Independent forward Y'CbCr encoding from Y'=KrR'+KgG'+KbB', with the named matrix and quantization.
// RGB stimuli are the expectations; YUV values are never obtained from the conversion under test.
function encodeYuv([r, g, b]: RGB, limited: boolean, matrix: '601' | '709' = '601'): RGB {
  const [kr, kb] = matrix === '601' ? [0.299, 0.114] : [0.2126, 0.0722];
  const y = kr * r + (1 - kr - kb) * g + kb * b;
  const cb = (b - y) / (2 * (1 - kb));
  const cr = (r - y) / (2 * (1 - kr));
  return [clamp(limited ? 16 + y * 219 / 255 : y),
    clamp(128 + cb * (limited ? 224 / 255 : 1)), clamp(128 + cr * (limited ? 224 / 255 : 1))];
}

function yuvFrame(img: RgbImage, limited = false, stride = 2): YuvFrame {
  const { width, height, data } = img;
  if (width % 2 || height % 2) throw new Error('Audit 4:2:0 fixture must have even sides');
  const yRow = width + 7;
  const cRow = (width / 2) * stride + 8;
  const frame = { width, height, yRow, uRow: cRow, vRow: cRow, yPx: 1, uPx: stride, vPx: stride,
    y: new Uint8Array(yRow * height), u: new Uint8Array(cRow * height / 2),
    v: new Uint8Array(cRow * height / 2), limitedRange: limited };
  const encoded = new Map<number, RGB>();
  for (let yy = 0; yy < height; yy++) {
    for (let xx = 0; xx < width; xx++) {
      const i = (yy * width + xx) * 3;
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      const key = (r << 16) | (g << 8) | b;
      let tuple = encoded.get(key);
      if (!tuple) {
        tuple = encodeYuv([r, g, b], limited);
        encoded.set(key, tuple);
      }
      frame.y[yy * yRow + xx] = tuple[0];
      if (yy % 2 === 0 && xx % 2 === 0) {
        const p = (yy / 2) * cRow + (xx / 2) * stride;
        frame.u[p] = tuple[1];
        frame.v[p] = tuple[2];
      }
    }
  }
  return frame;
}

function patch(frame: YuvFrame, rect = { left: 0, top: 0, right: frame.width, bottom: frame.height }) {
  const data = Uint8Array.from(sampleYuvPatch(frame, rect, LIVE_PATCH));
  return { data, width: LIVE_PATCH, height: LIVE_PATCH };
}

function score(result: ColorResult, sample: Sample) {
  const channelError = result.measured_rgb.map((v, i) => Math.abs(v - sample.rgb[i]!));
  const familyPass = sample.family === null ? null : result.family === sample.family;
  const namePass = sample.acceptableNames.includes(result.color_name);
  const rgbPass = channelError.every((d) => d === 0);
  return {
    ...summarize(result), channelError, rgbPass, familyPass, namePass,
    rgbDeltaE: round(deltaE2000(referenceLab(sample.rgb), referenceLab(result.measured_rgb))),
    failed: [...(!rgbPass ? ['RGB'] : []), ...(familyPass === false ? ['family'] : []), ...(!namePass ? ['name'] : [])],
  };
}

const solidRows = manifest.samples.map((sample, i) => {
  const img = image(sample.id);
  if (img.data.some((v, j) => v !== sample.rgb[j % 3])) throw new Error(`Fixture bytes differ from manifest: ${sample.id}`);
  const measured = mobile(img, full);
  const backend = py.engine[i]!;
  const frame = yuvFrame(img);
  const start = performance.now();
  const liveResult = analyzeImage(patch(frame), palette, full);
  const stabilizer = createStabilizer();
  stabilizer.push(liveResult, 1000);
  const shown = stabilizer.push(liveResult, 1125);
  const liveMs = performance.now() - start;
  return {
    sample, fixture: `fixtures/${sample.id}.png`, expectedLab: referenceLab(sample.rgb).map(round),
    rawLab: rgbU8ToLab(...sample.rgb).map(round),
    mobile: { ...score(measured.result, sample), elapsedMs: measured.elapsedMs },
    backend: { ...score(backend.result, sample), elapsedMs: round(backend.elapsedMs) },
    liveSingle: { ...score(liveResult, sample), shown: shown.state, elapsedMs: round(liveMs) },
  };
});

const probeResults = probes.map((probe, i) => {
  const img = image(probe.source);
  const actual = mobile(img, probe.roi);
  const pyRow = py.engine[manifest.samples.length + i]!;
  const expectedRgb = probe.expectedHex ? rgb(probe.expectedHex) : null;
  const actualCrop = roiToCropBox(img.width, img.height, probe.roi);
  return {
    ...probe, expectedRgb, actualCrop,
    cropPass: probe.expectedCrop ? same(probe.expectedCrop, [actualCrop.left, actualCrop.top, actualCrop.right, actualCrop.bottom]) : null,
    mobile: { ...summarize(actual.result), elapsedMs: actual.elapsedMs },
    backend: { ...summarize(pyRow.result), elapsedMs: round(pyRow.elapsedMs) },
    rgbDeltaE: expectedRgb ? round(deltaE2000(referenceLab(expectedRgb), referenceLab(actual.result.measured_rgb))) : null,
    rgbPass: expectedRgb ? same(expectedRgb, actual.result.measured_rgb) : null,
    qualityPass: probe.expectedQuality ? probe.expectedQuality === actual.result.quality.level : null,
  };
});

const sharma = read('sharma.txt').trim().split('\n').map((s, i) => {
  const v = s.split(/\s+/).map(Number);
  const a = v.slice(0, 3) as RGB;
  const b = v.slice(3, 6) as RGB;
  const expected = v[6]!;
  const actual = deltaE2000(a, b);
  const specimen = (lab: RGB) => ({ name: 'reference', family: 'reference', hex: '#000000', rgb: [0, 0, 0] as RGB, lab, quality: 'good' as const, warnings: [] });
  const compare = compareColors(specimen(a), specimen(b), 'unknown');
  const backend = py.sharma[i]!;
  return { pair: i + 1, a, b, expected, actual, backend, compare: compare.deltaE, category: compare.category,
    mobileError: Math.abs(actual - expected), backendError: Math.abs(backend - expected),
    mobilePass: Math.abs(actual - expected) <= 0.0001, backendPass: Math.abs(backend - expected) <= 0.0001 };
});

const yuvInputs = ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#00FFFF', '#8C5557', '#195574'];
const yuvVectors = [
  { matrix: '601', encodedLimited: false, readAs: 'yuv-420-8-bit-full' },
  { matrix: '601', encodedLimited: true, readAs: 'yuv-420-8-bit-video' },
  { matrix: '601', encodedLimited: true, readAs: 'unknown' },
  { matrix: '709', encodedLimited: true, readAs: 'yuv-420-8-bit-video' },
].flatMap((format) => yuvInputs.map((hex) => {
  const expected = rgb(hex);
  const yuv = encodeYuv(expected, format.encodedLimited, format.matrix as '601' | '709');
  const measured: number[] = [];
  yuvToRgb(...yuv, isLimitedRange(format.readAs), measured, 0);
  return { ...format, hex, yuv, expected, measured, maxChannelError: Math.max(...expected.map((v, i) => Math.abs(v - measured[i]!))) };
}));

// CameraX's output affine points are supplied explicitly. This exercises app math, not CameraX's
// production preview-to-sensor mapping, AE/AWB, or a particular camera HAL.
const quadFrame = yuvFrame(image('quadrants'));
const affineInputs = [
  { id: 'straight', p: [[0, 0], [384, 0], [0, 256]], expected: ['#B93630', '#2D914D', '#234FC5', '#D8AF38'] },
  { id: 'rotated-90', p: [[0, 256], [0, 0], [384, 256]], expected: ['#234FC5', '#B93630', '#D8AF38', '#2D914D'] },
  { id: 'mirrored', p: [[384, 0], [0, 0], [384, 256]], expected: ['#2D914D', '#B93630', '#D8AF38', '#234FC5'] },
  { id: 'cropped', p: [[96, 32], [288, 32], [96, 224]], expected: ['#B93630', '#2D914D', '#234FC5', '#D8AF38'] },
];
const point = ([x, y]: number[]) => ({ x: x!, y: y! });
const tolerance = (measured: number[], expected: string) => Math.max(...measured.map((v, i) => Math.abs(v - rgb(expected)[i]!))) <= 2;
const affine = affineInputs.flatMap((p) => [1, 2].map((stride) => {
  const frame = stride === 1 ? yuvFrame(image('quadrants'), true, 1) : quadFrame;
  const [a, b, c] = p.p.map(point);
  const cells = sampleYuvGrid(frame, a!, b!, c!, 2, 2);
  const measured = p.expected.map((_, i) => cells.slice(i * 3, i * 3 + 3));
  return { ...p, stride, limited: frame.limitedRange, measured, pass: measured.every((v, i) => tolerance(v, p.expected[i]!)) };
}));
const reticleCases = [
  { id: 'translated-reticle', p: [[220, 28], [280, 28], [280, 80], [220, 80]], expected: '#2D914D' },
  { id: 'rotated-corner-order', p: [[280, 28], [280, 80], [220, 80], [220, 28]], expected: '#2D914D' },
  { id: 'center-on-centered-patch', p: [[125, 125], [195, 125], [195, 195], [125, 195]], expected: '#357E49', fixture: 'foreground-background' },
];
const liveRoi = reticleCases.map((c) => {
  const frame = c.fixture ? yuvFrame(image(c.fixture)) : quadFrame;
  const rect = frameRectFromPoints(c.p.map(point), frame.width, frame.height);
  if (!rect) throw new Error('Fixture does not map onto frame');
  const actual = summarize(analyzeImage(patch(frame, rect), palette, full));
  return { ...c, rect, actual, pass: tolerance(actual.rgb, c.expected) };
});

type Target = [left: number, top: number, right: number, bottom: number, hex: string];
const spatialCases: { source: string; targets: Target[]; note?: string }[] = [
  { source: 'split', targets: [[0, 0, .5, 1, '#B93630'], [.5, 0, 1, 1, '#234FC5']] },
  { source: 'grid-boundary-1px', targets: [[0, 0, 159/320, 1, '#B93630'], [159/320, 0, 1, 1, '#234FC5']] },
  { source: 'three-regions', targets: [[0, 0, .3125, 1, '#BA3A34'], [.3125, 0, .6875, 1, '#338947'], [.6875, 0, 1, 1, '#2753BD']] },
  { source: 'quadrants', targets: [[0, 0, .5, .5, '#B93630'], [.5, 0, 1, .5, '#2D914D'], [0, .5, .5, 1, '#234FC5'], [.5, .5, 1, 1, '#D8AF38']], note: 'four visible regions; product limit three' },
  { source: 'small-patch', targets: [[0, 0, 1, 1, '#2649B4'], [153/320, 153/320, 167/320, 167/320, '#C53937']], note: 'small foreground below grid area floor' },
  { source: 'foreground-background', targets: [[100/320, 100/320, 220/320, 220/320, '#357E49']], note: 'foreground only is the target; background is a valid color region but extra for this task' },
  { source: 'shadow-same-surface', targets: [[0, 0, 1, 1, '#C7C7C7']], note: 'one physical surface in synthetic shadow; outline spans both visible tones' },
  { source: 'duplicate-regions', targets: [[0, 0, .3125, 1, '#B93630'], [.3125, 0, .6875, 1, '#234FC5'], [.6875, 0, 1, 1, '#B93630']], note: 'same color on spatially distinct regions' },
];

function evaluateRegions(c: typeof spatialCases[number], regions: { bounds?: Region['bounds']; anchor?: Region['centroid']; result: ColorResult }[]) {
  const used = new Set<number>();
  const matches = regions.map(({ bounds, anchor, result }) => {
    let index = -1;
    let overlap = 0;
    for (const [i, [l, t, r, b, color]] of c.targets.entries()) {
      if (!bounds || !anchor || used.has(i) || !tolerance(result.measured_rgb, color)) continue;
      if (anchor.x < l || anchor.x >= r || anchor.y < t || anchor.y >= b) continue;
      const w = Math.max(0, Math.min(r, bounds.x + bounds.width) - Math.max(l, bounds.x));
      const h = Math.max(0, Math.min(b, bounds.y + bounds.height) - Math.max(t, bounds.y));
      const iou = w * h / ((r - l) * (b - t) + bounds.width * bounds.height - w * h);
      if (iou >= .75 && iou > overlap) [index, overlap] = [i, iou];
    }
    if (index >= 0) used.add(index);
    return { bounds, anchor, result: summarize(result), target: index >= 0 ? index : null, iou: round(overlap) };
  });
  return { found: matches, matched: used.size, missed: c.targets.length - used.size, extra: regions.length - used.size };
}

const spatial = spatialCases.map((c) => {
  const src = image(c.source);
  const frame = yuvFrame(src);
  const cols = 32;
  const rows = gridRows(cols, src.height / src.width);
  const t0 = performance.now();
  const grid = sampleYuvGrid(frame, { x: 0, y: 0 }, { x: src.width, y: 0 }, { x: 0, y: src.height }, cols, rows);
  const labels = segmentGrid(grid, cols, rows).map((r) => ({
    bounds: r.bounds, anchor: r.centroid, result: measureRegion(grid, r, palette),
    anchorInMask: r.cells.includes(Math.floor(r.centroid.y * rows) * cols + Math.floor(r.centroid.x * cols)),
  }));
  const liveMs = performance.now() - t0;
  const t1 = performance.now();
  const still = measureScene(src, 'multi', palette, center);
  return { ...c, cols, rows, live: { elapsedMs: round(liveMs), anchorsInMask: labels.filter((r) => r.anchorInMask).length,
    ...evaluateRegions(c, labels) }, snapshot: { elapsedMs: round(performance.now() - t1), ...evaluateRegions(c, still) } };
});

const byName = (name: string) => analyzeImage(image(name), palette, full);
const red = byName('red-classic');
const blue = byName('blue-royal');
const jitter = byName('red-signal');
const dark = byName('black-true');
const rootTick = 1000;
const interval = 125;
function sequence(inputs: ColorResult[]) {
  const smooth = createStabilizer();
  const rows = inputs.map((input, i) => {
    const now = rootTick + i * interval;
    const value = smooth.push(input, now);
    return { now, input: input.color_id, inputHex: input.measured_hex, state: value.state,
      output: value.result?.color_id ?? null, hex: value.result?.measured_hex ?? null, lab: value.result?.measured_lab ?? null,
      rgbLabDifference: value.result ? round(deltaE2000(rgbU8ToLab(...value.result.measured_rgb), value.result.measured_lab)) : null };
  });
  const last = rows.at(-1)!.now;
  return { rows, changes: rows.filter((r, i) => i > 0 && r.output && rows[i - 1]!.output && r.output !== rows[i - 1]!.output).length,
    staleAt1200: smooth.tick(last + 1200)?.state ?? null, staleAt1201: smooth.tick(last + 1201)?.state ?? null };
}

const brighterRed = (() => {
  for (const delta of [12, 8, 4, -4]) {
    const color = Uint8Array.from(red.measured_rgb.map((v) => clamp(v + delta)));
    const candidate = analyzeImage({ width: 24, height: 24, data: Uint8Array.from({ length: 24 * 24 * 3 }, (_, i) => color[i % 3]!) }, palette, full);
    if (candidate.color_id === red.color_id && candidate.measured_hex !== red.measured_hex) return candidate;
  }
  throw new Error('Missing same-label perturbation');
})();
const region: Region = { cells: [0], centroid: { x: .25, y: .25 }, bounds: { x: 0, y: 0, width: .5, height: .5 }, share: .25 };
const tracker = createRegionTracker();
tracker.update([{ region, color: red }], 1000);
const acquired = tracker.update([{ region, color: red }], 1300);
const noMatch = tracker.update([], 1600);
const resurrected = tracker.update([{ region, color: blue }], 2201);
const cleanTrack = createRegionTracker();
cleanTrack.update([{ region, color: red }], 1000);
cleanTrack.update([{ region, color: red }], 1300);
const regularExpiry = cleanTrack.tick(2101);
const stability = {
  interval, nominalReticleMs: nextIntervalMs(0), nominalGridMs: nextGridIntervalMs(0),
  static: sequence(Array<ColorResult>(12).fill(red)), sameLabelJitter: sequence([red, red, brighterRed, red, red, brighterRed, red]),
  abrupt: sequence([red, red, red, blue, blue, blue, blue]),
  alternating: sequence([red, red, blue, red, blue, red, blue, red, blue, red]),
  invalid: sequence([red, red, dark, red, red]), thresholdOscillation: sequence([red, red, jitter, red, jitter, red, jitter]),
  regions: { acquired, noMatch, resurrected, regularExpiry, noTickGapMs: 901 },
};

configureColorVocabulary(refs);
const three = image('three-regions');
const ctx = buildLiveAiContext({
  requestId: 'validator-probe', now: 1000, capturedAt: 1000, mode: 'multi', hasImage: true,
  regions: measureScene(three, 'multi', palette, center),
  memory: buildMemory(resolveProfileRecord('unknown', null), { version: 1, pairs: [], preferences: { includePersonalNotes: false }, updatedAt: 0 }),
});
const regionA = ctx.regions[0]!;
const regionB = ctx.regions[1]!;
const crossed = { summary: `Warna terukur ${regionA.colorName}.`, visual_context: null, personal_guidance: null,
  region_explanations: [{ region_id: regionA.regionId, estimated_object_name: null, explanation: `Wilayah ini ${regionB.colorName} ${regionB.hex}.` }] };
const falseFocus = { object_name: null, explanation: `Warna bukan ${red.color_name}, melainkan biru #1234AB.`, personalized_note: null, recommendation: null };
const validatorProbes = {
  live: { atlas: ctx.regions, raw: crossed, accepted: validateInsight(JSON.stringify(crossed), ctx) },
  focus: { color: summarize(red), raw: falseFocus, accepted: mentionsMeasuredColor(parseModelOutput(JSON.stringify(falseFocus)), red) },
};

function aggregate(mode: 'mobile' | 'backend' | 'liveSingle') {
  const values = solidRows.map((r) => r[mode]);
  const confusion: Record<string, Record<string, number>> = {};
  const families: Record<string, { n: number; correct: number }> = {};
  solidRows.forEach(({ sample, [mode]: r }) => {
    if (!sample.family) return;
    const family = families[sample.family] ??= { n: 0, correct: 0 };
    family.n++;
    if (r.familyPass) family.correct++;
    const row = confusion[sample.family] ??= {};
    row[r.family] = (row[r.family] ?? 0) + 1;
  });
  return { samples: values.length, exactRgb: values.filter((v) => v.rgbPass).length,
    rgbChannelError: stats(values.flatMap((v) => v.channelError)), deltaE00: stats(values.map((v) => v.rgbDeltaE)),
    family: { n: values.filter((v) => v.familyPass !== null).length, correct: values.filter((v) => v.familyPass).length, families, confusion },
    names: { n: values.length, correct: values.filter((v) => v.namePass).length,
      boundary: { n: solidRows.filter((v) => !v.sample.family).length, correct: solidRows.filter((v) => !v.sample.family && v[mode].namePass).length } },
    quality: Object.fromEntries(['good', 'uncertain', 'poor'].map((q) => [q, values.filter((v) => v.quality === q).length])),
    latencyMs: stats(values.map((v) => v.elapsedMs)) };
}
const parityFields = ['rgb', 'hex', 'lab', 'family', 'label', 'quality', 'warnings', 'nearestDeltaE'] as const;
const parity = [...solidRows.map((s) => ({ id: s.sample.id, mobile: s.mobile, backend: s.backend })),
  ...probeResults].map((s) => ({ id: s.id, different: parityFields.filter((p) => !same(s.mobile[p], s.backend[p])) }));

const colorPairs = refs.flatMap((a, i) => refs.slice(i + 1).map((b) => ({ a: a.name_id, b: b.name_id, familyA: a.family,
  familyB: b.family, deltaE: round(deltaE2000(rgbU8ToLab(...a.rgb), rgbU8ToLab(...b.rgb))) })));
const paletteAudit = {
  mobileHash: digest(mobilePalette), backendHash: digest(backendPalette), byteIdentical: mobilePalette.equals(backendPalette),
  count: refs.length, families: Object.fromEntries([...new Set(refs.map((r) => r.family))].map((family) => [family, refs.filter((r) => r.family === family).length])),
  duplicateHex: refs.filter((r, i) => refs.findIndex((q) => q.hex.toUpperCase() === r.hex.toUpperCase()) < i),
  duplicateNames: refs.filter((r, i) => refs.findIndex((q) => q.name_id.toLowerCase() === r.name_id.toLowerCase()) < i),
  nearPairsUnder6: colorPairs.filter((p) => p.deltaE < 6).sort((a, b) => a.deltaE - b.deltaE),
  lightnessBins: [0, 20, 40, 60, 80].map((floor) => ({ floor, count: refs.filter((r) => {
    const l = rgbU8ToLab(...r.rgb)[0];
    return l >= floor && l < floor + 20;
  }).length })),
  chromaBins: [0, 10, 30, 60, 90].map((floor, i, bins) => ({ floor, count: refs.filter((r) => {
    const [, a, b] = rgbU8ToLab(...r.rgb);
    const c = Math.hypot(a, b);
    return c >= floor && c < (bins[i + 1] ?? Infinity);
  }).length })),
  hueBins: Array.from({ length: 6 }, (_, i) => ({ floorDegrees: i * 60, count: refs.filter((r) => {
    const [, a, b] = rgbU8ToLab(...r.rgb);
    const hue = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
    return Math.hypot(a, b) >= 10 && Math.floor(hue / 60) === i;
  }).length })),
};
const compareDigital = [['blue-navy','black-true'], ['green-olive','brown-wood'], ['cream-beige','cream-soft'], ['red-classic','red-classic']].map(([a, b]) => ({
  a, b, comparison: compareColors(measurementFromResult(byName(a!)), measurementFromResult(byName(b!)), 'unknown'),
}));
const rampMobile = downsampleArea(image('brightness-ramp'), 160);
const rampPython = { ...py.rampDownsample, data: Buffer.from(py.rampDownsample.data, 'base64') };
const resamplingProbe = {
  differingBytes: rampMobile.data.reduce((n, v, i) => n + Number(v !== rampPython.data[i]), 0),
  totalBytes: rampMobile.data.length,
  largestChannelDifference: rampMobile.data.reduce((d, v, i) => Math.max(d, Math.abs(v - rampPython.data[i]!)), 0),
  mobileEngineWithMobileResampler: analyzeImage(rampMobile, palette, full).measured_hex,
  mobileEngineWithPythonResampler: analyzeImage(rampPython, palette, full).measured_hex,
};
const results = {
  dataset: manifest.version, manifestSha256: digest(read('expected-results.json')),
  fixturesSha256: digest(readdirSync(join(here, 'fixtures')).sort().map((file) => digest(readFileSync(join(here, 'fixtures', file))) + ' ' + file).join('\n')),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  environment: { os: process.platform, release: release(), arch: machine(), node: process.version, ...py.versions },
  sourceHashes: Object.fromEntries([
    'mobile/app/live.tsx', 'mobile/app/scanner.tsx', 'mobile/app/inspect.tsx', 'mobile/app/compare.tsx', 'mobile/app/result.tsx',
    'mobile/services/colorEngine.ts', 'mobile/services/liveFrame.ts', 'mobile/services/liveRegions.ts', 'mobile/services/liveScan.ts',
    'mobile/services/roi.ts', 'mobile/services/compareColors.ts', 'mobile/services/scan.ts', 'mobile/services/liveAiCore.ts',
    'mobile/services/liveAi.ts', 'mobile/services/useLiveAi.ts', 'mobile/services/explainText.ts', 'mobile/services/aiSource.ts',
    'backend/color_engine.py', 'backend/ai_engine.py', 'backend/main.py',
    'mobile/modules/berwarna-native/android/src/main/java/expo/modules/berwarnanative/BerwarnaNativeModule.kt',
  ].map((file) => [file, digest(readFileSync(join(root, file)))])),
  generatedAt: new Date().toISOString(), paletteAudit,
  aggregate: { mobile: aggregate('mobile'), backend: aggregate('backend'), liveSingle: aggregate('liveSingle'),
    liveShown: Object.fromEntries(['live', 'uncertain', 'poor'].map((key) => [key, solidRows.filter((s) => s.liveSingle.shown === key).length])),
    liveDelivered: { family: solidRows.filter((s) => s.liveSingle.shown !== 'poor' && s.liveSingle.familyPass).length,
      name: solidRows.filter((s) => s.liveSingle.shown !== 'poor' && s.liveSingle.namePass).length },
    maxMobileLabOracleError: Math.max(...solidRows.flatMap((s) => s.rawLab.map((v, i) => Math.abs(v - s.expectedLab[i]!)))),
    maxBackendLabOracleError: Math.max(...solidRows.flatMap((s) => s.backend.lab.map((v, i) => Math.abs(v - s.expectedLab[i]!)))),
    parity: Object.fromEntries(parityFields.map((f) => [f, parity.filter((p) => !p.different.includes(f)).length])),
    parityN: parity.length },
  solidRows, probes: probeResults, parity, resamplingProbe, sharma, compareDigital, yuvVectors, affine, liveRoi, spatial, stability, validatorProbes,
};
writeFileSync(outFile, JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify({ dataset: results.dataset, aggregate: results.aggregate,
  sharmaPass: sharma.filter((s) => s.mobilePass).length, sharmaCount: sharma.length,
  spatial: spatial.map(({ source, live: l, snapshot: s }) => ({ source, live: l.matched, snapshot: s.matched, missed: l.missed, extra: l.extra })),
}, null, 2));
