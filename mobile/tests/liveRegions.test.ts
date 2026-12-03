/** Unit tests for Live Scan color regions: grid sampling, segmentation, per-region measurement, tracking. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { analyzeImage, buildPalette, type ReferenceColor } from '../services/colorEngine.ts';
import { sampleYuvGrid, type YuvFrame } from '../services/liveFrame.ts';
import {
  createRegionTracker,
  GRID_COLS,
  gridRows,
  iou,
  MAX_REGIONS,
  measureRegion,
  REGION_STALE_MS,
  segmentGrid,
  type Region,
} from '../services/liveRegions.ts';
import type { ColorResult } from '../types/index.ts';

const colorsJson = JSON.parse(readFileSync(new URL('../constants/colors.json', import.meta.url), 'utf8')) as { colors: ReferenceColor[] };
const palette = buildPalette(colorsJson.colors);
type Rgb = [number, number, number];
const FULL = { x: 0, y: 0, width: 1, height: 1 };
const COLS = GRID_COLS;
const ROWS = 40;

const RED: Rgb = [200, 30, 40];
const BLUE: Rgb = [30, 60, 200];
const GREEN: Rgb = [40, 160, 70];
const YELLOW: Rgb = [235, 205, 40];
const GREY: Rgb = [150, 150, 150];

type Block = { c0: number; r0: number; c1: number; r1: number; rgb: Rgb | ((c: number, r: number) => Rgb) };
function grid(bg: Rgb, blocks: Block[] = [], noise = 0): number[] {
  let seed = 12345;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2 * noise;
  const out: number[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const block = blocks.find((b) => c >= b.c0 && c <= b.c1 && r >= b.r0 && r <= b.r1);
      const rgb = block ? (typeof block.rgb === 'function' ? block.rgb(c, r) : block.rgb) : bg;
      out.push(...rgb.map((v) => Math.max(0, Math.min(255, Math.round(v + rand())))));
    }
  }
  return out;
}
const solid = (rgb: Rgb) =>
  analyzeImage({ width: 24, height: 24, data: Uint8Array.from(Array.from({ length: 24 * 24 * 3 }, (_, i) => rgb[i % 3]!)) }, palette, FULL);

// ---- segmentation ----

test('two blocks on a background -> three regions, largest first, with correct view-normalized bounds', () => {
  const g = grid(GREY, [
    { c0: 2, r0: 3, c1: 11, r1: 14, rgb: RED },
    { c0: 18, r0: 20, c1: 29, r1: 33, rgb: BLUE },
  ]);
  const regions = segmentGrid(g, COLS, ROWS);
  assert.equal(regions.length, 3);
  const sizes = regions.map((r) => r.cells.length);
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  const red = regions.find((r) => r.cells.length === 120)!;
  assert.deepEqual(red.bounds, { x: 2 / COLS, y: 3 / ROWS, width: 10 / COLS, height: 12 / ROWS });
  // label anchor: a cell of the region itself, next to its center of mass (7, 9)
  assert.ok(Math.abs(red.centroid.x - 7 / COLS) <= 0.5 / COLS + 1e-9 && Math.abs(red.centroid.y - 9 / ROWS) <= 0.5 / ROWS + 1e-9);
  const blue = regions.find((r) => r.cells.length === 168)!;
  assert.deepEqual(blue.bounds, { x: 18 / COLS, y: 20 / ROWS, width: 12 / COLS, height: 14 / ROWS });
});

test('each region is measured from its own pixels: the background never leaks in (not an average)', () => {
  const g = grid(BLUE, [{ c0: 8, r0: 10, c1: 19, r1: 25, rgb: RED }]);
  const regions = segmentGrid(g, COLS, ROWS);
  const red = regions.find((r) => r.cells.length === 12 * 16)!;
  const measuredRed = measureRegion(g, red, palette);
  assert.equal(measuredRed.measured_hex, '#C81E28');
  assert.equal(measuredRed.color_id, solid(RED).color_id);
  assert.equal(measureRegion(g, regions.find((r) => r !== red)!, palette).color_id, solid(BLUE).color_id);
});

test('shading on one surface does not split it, a different color does', () => {
  const shaded = (c: number): Rgb => RED.map((v) => Math.round(v * (0.78 + 0.22 * ((c - 4) / 14)))) as Rgb;
  const g = grid(GREY, [{ c0: 4, r0: 6, c1: 18, r1: 30, rgb: (c) => shaded(c) }]);
  const regions = segmentGrid(g, COLS, ROWS);
  assert.equal(regions.length, 2);
  assert.ok(regions.some((r) => r.cells.length === 15 * 25), 'shaded block stays one region');
  const split = segmentGrid(
    grid(GREY, [
      { c0: 4, r0: 6, c1: 11, r1: 30, rgb: RED },
      { c0: 12, r0: 6, c1: 19, r1: 30, rgb: GREEN },
    ]),
    COLS,
    ROWS,
  );
  assert.equal(split.length, 3, 'touching red and green stay separate');
});

test('sensor-like noise does not fragment a uniform region', () => {
  const regions = segmentGrid(grid(GREY, [{ c0: 6, r0: 8, c1: 20, r1: 26, rgb: GREEN }], 3), COLS, ROWS);
  assert.equal(regions.length, 2);
  assert.ok(regions[0]!.share > 0.4);
});

test('specks and tiny objects below the minimum area are ignored', () => {
  const regions = segmentGrid(
    grid(GREY, [
      { c0: 5, r0: 5, c1: 6, r1: 6, rgb: RED },
      { c0: 20, r0: 20, c1: 22, r1: 22, rgb: BLUE },
    ]),
    COLS,
    ROWS,
  );
  assert.equal(regions.length, 1);
});

test('never more than MAX_REGIONS, the largest ones win', () => {
  const g = grid(GREY, [
    { c0: 0, r0: 0, c1: 9, r1: 9, rgb: RED },
    { c0: 12, r0: 0, c1: 25, r1: 9, rgb: BLUE },
    { c0: 0, r0: 12, c1: 9, r1: 21, rgb: GREEN },
    { c0: 12, r0: 12, c1: 21, r1: 21, rgb: YELLOW },
  ]);
  const regions = segmentGrid(g, COLS, ROWS);
  assert.equal(regions.length, MAX_REGIONS);
  assert.ok(regions[0]!.share >= regions[1]!.share && regions[1]!.share >= regions[2]!.share);
});

test('a dark region is still named but flagged uncertain, never hidden as poor (Phase 3I.2)', () => {
  const g = grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: [10, 12, 10] }]);
  const dark = segmentGrid(g, COLS, ROWS).find((r) => r.cells.length === 17 * 21)!;
  const result = measureRegion(g, dark, palette);
  assert.equal(result.quality.level, 'uncertain');
  assert.equal(result.quality.warnings[0]?.code, 'too_dark');
});

test('region measurement equals the Color Engine on the same packed pixels (no second implementation)', () => {
  const g = grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: [90, 120, 60] }]);
  const region = segmentGrid(g, COLS, ROWS).find((r) => r.cells.length === 17 * 21)!;
  const viaRegion = measureRegion(g, region, palette);
  assert.deepEqual(viaRegion.measured_rgb, [90, 120, 60]);
  // 17*21 = 357 cells -> 19 x 19 patch
  const direct = analyzeImage(
    { width: 19, height: 19, data: Uint8Array.from(Array.from({ length: 19 * 19 * 3 }, (_, i) => [90, 120, 60][i % 3]!)) },
    palette,
    FULL,
  );
  assert.deepEqual(viaRegion, direct);
});

test('gridRows follows the view aspect ratio', () => {
  assert.equal(gridRows(32, 1.3), 42);
  assert.equal(gridRows(32, 0.1), 8);
});

// ---- tracking ----

const measured = (g: number[], region: Region): { region: Region; color: ColorResult } => ({ region, color: measureRegion(g, region, palette) });
const items = (g: number[]) => segmentGrid(g, COLS, ROWS).map((r) => measured(g, r));

test('iou', () => {
  const a = { x: 0, y: 0, width: 0.5, height: 0.5 };
  assert.equal(iou(a, a), 1);
  assert.equal(iou(a, { x: 0.6, y: 0.6, width: 0.2, height: 0.2 }), 0);
  assert.ok(Math.abs(iou(a, { x: 0.25, y: 0, width: 0.5, height: 0.5 }) - 1 / 3) < 1e-9);
});

test('tracker: a region keeps its id while it moves a little; its label appears after consecutive readings', () => {
  const t = createRegionTracker();
  const at = (shift: number) => grid(GREY, [{ c0: 6 + shift, r0: 8, c1: 18 + shift, r1: 24, rgb: RED }]);
  const first = t.update(items(at(0)), 0);
  const redTrack = first.find((r) => r.share < 0.5)!;
  assert.equal(redTrack.label.state, 'unavailable');
  let last = redTrack;
  for (let i = 1; i <= 3; i++) last = t.update(items(at(i)), i * 300).find((r) => r.share < 0.5)!;
  assert.equal(last.trackingId, redTrack.trackingId);
  assert.equal(last.label.state, 'live');
  assert.equal(last.label.result?.color_id, solid(RED).color_id);
});

test('tracker: a new object gets a new id, existing ids are untouched, ids are not reused', () => {
  const t = createRegionTracker();
  const a = grid(GREY, [{ c0: 2, r0: 2, c1: 12, r1: 14, rgb: RED }]);
  const b = grid(GREY, [
    { c0: 2, r0: 2, c1: 12, r1: 14, rgb: RED },
    { c0: 18, r0: 22, c1: 29, r1: 36, rgb: BLUE },
  ]);
  const ids1 = t.update(items(a), 0).map((r) => r.trackingId);
  const ids2 = t.update(items(b), 300).map((r) => r.trackingId);
  assert.equal(ids2.length, 3);
  for (const id of ids1) assert.ok(ids2.includes(id));
  assert.equal(new Set(ids2).size, 3);
  // everything leaves, red comes back later: a fresh track, never the old id
  const redId = t.update(items(a), 600).find((r) => r.share < 0.5)!.trackingId;
  t.update([], 600 + REGION_STALE_MS + 100);
  const back = t.update(items(a), 3000).find((r) => r.share < 0.5)!.trackingId;
  assert.notEqual(back, redId);
});

test('tracker: a region that disappears is dropped after the stale timeout, not shown forever', () => {
  const t = createRegionTracker();
  t.update(items(grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: GREEN }])), 0);
  assert.equal(t.update([], 400).length, 2, 'one missed update is tolerated');
  assert.equal(t.update([], REGION_STALE_MS + 1).length, 0);
});

test('tracker: tick expires labels when no updates arrive (camera stalled)', () => {
  const t = createRegionTracker();
  t.update(items(grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: GREEN }])), 0);
  assert.equal(t.tick(REGION_STALE_MS - 1), null);
  assert.deepEqual(t.tick(REGION_STALE_MS + 1), []);
  assert.deepEqual(t.snapshot(), []);
});

test('tracker: two overlapping detections never share one track (duplicates)', () => {
  const t = createRegionTracker();
  const box = { x: 0.1, y: 0.1, width: 0.4, height: 0.4 };
  const region = (b = box): Region => ({ cells: [0], bounds: b, centroid: { x: 0.3, y: 0.3 }, share: 0.1 });
  const color = solid(RED);
  const out = t.update(
    [
      { region: region(), color },
      { region: region({ ...box, x: 0.12 }), color },
    ],
    0,
  );
  assert.equal(out.length, 2);
  assert.notEqual(out[0]!.trackingId, out[1]!.trackingId);
});

test('tracker: when a region changes color the label switches only after consistent readings', () => {
  const t = createRegionTracker();
  const asRed = grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: RED }]);
  const asBlue = grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: BLUE }]);
  let now = 0;
  for (let i = 0; i < 3; i++) t.update(items(asRed), (now += 300));
  const labelOf = () => t.snapshot().find((r) => r.share < 0.5)!.label.result?.color_id;
  assert.equal(labelOf(), solid(RED).color_id);
  t.update(items(asBlue), (now += 300));
  assert.equal(labelOf(), solid(RED).color_id, 'one reading is not enough');
  for (let i = 0; i < 3; i++) t.update(items(asBlue), (now += 300));
  assert.equal(labelOf(), solid(BLUE).color_id);
});

test('tracker: compact snapshot for later phases (ids, bounds, measured color, quality, timestamp)', () => {
  const t = createRegionTracker();
  const g = grid(GREY, [{ c0: 4, r0: 4, c1: 20, r1: 24, rgb: GREEN }]);
  for (let i = 0; i < 3; i++) t.update(items(g), i * 300);
  const s = t.snapshot().find((r) => r.share < 0.5)!;
  assert.match(s.trackingId, /^r\d+$/);
  assert.ok(s.bounds.width > 0 && s.bounds.width <= 1);
  assert.equal(s.frameTimestamp, 600);
  assert.ok(s.label.result && s.label.result.quality.level);
});

// ---- grid sampling from a YUV frame (view orientation through the CameraX affine map) ----

function yuvFrame(width: number, height: number, at: (x: number, y: number) => Rgb): YuvFrame {
  const y = new Uint8Array(width * height);
  const u = new Uint8Array((width / 2) * (height / 2) * 2); // semi-planar: pixel stride 2
  const v = new Uint8Array((width / 2) * (height / 2) * 2);
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [r, g, b] = at(px, py);
      y[py * width + px] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      if (py % 2 === 0 && px % 2 === 0) {
        u[(py >> 1) * width + (px >> 1) * 2] = Math.round(-0.168736 * r - 0.331264 * g + 0.5 * b + 128);
        v[(py >> 1) * width + (px >> 1) * 2] = Math.round(0.5 * r - 0.418688 * g - 0.081312 * b + 128);
      }
    }
  }
  return { y, u, v, yRow: width, uRow: width, vRow: width, yPx: 1, uPx: 2, vPx: 2, width, height, limitedRange: false };
}
const near = (a: ArrayLike<number>, i: number, rgb: Rgb) => rgb.every((v, c) => Math.abs(a[i * 3 + c]! - v) <= 4);
const quadrants = (x: number, y: number): Rgb => (x < 32 ? (y < 24 ? RED : GREEN) : y < 24 ? BLUE : YELLOW);

test('grid sampling: upright mapping puts left/top of the buffer at left/top of the grid', () => {
  const f = yuvFrame(64, 48, quadrants);
  const g = sampleYuvGrid(f, { x: 0, y: 0 }, { x: 64, y: 0 }, { x: 0, y: 48 }, 8, 6);
  assert.ok(near(g, 0, RED) && near(g, 7, BLUE) && near(g, 5 * 8, GREEN) && near(g, 5 * 8 + 7, YELLOW));
});

test('grid sampling: a rotated buffer (sensor rotated 90 degrees) still yields a view-oriented grid', () => {
  // The view shows the buffer rotated: view top-left = buffer top-right, view +x = buffer +y, view +y = buffer -x.
  const f = yuvFrame(64, 48, quadrants);
  const g = sampleYuvGrid(f, { x: 64, y: 0 }, { x: 64, y: 48 }, { x: 0, y: 0 }, 6, 8);
  // view top-left = buffer top-right (BLUE); view top-right = buffer bottom-right (YELLOW);
  // view bottom-left = buffer top-left (RED); view bottom-right = buffer bottom-left (GREEN)
  assert.ok(near(g, 0, BLUE) && near(g, 5, YELLOW) && near(g, 7 * 6, RED) && near(g, 7 * 6 + 5, GREEN));
});

test('grid sampling never reads outside the buffer', () => {
  const f = yuvFrame(32, 24, () => GREY);
  const g = sampleYuvGrid(f, { x: -10, y: -10 }, { x: 50, y: -10 }, { x: -10, y: 40 }, 8, 6);
  assert.ok(g.every((n) => Number.isFinite(n) && n >= 0 && n <= 255));
});

test('the label anchor lies inside the region even when it wraps around another object (the monitor/desk case)', () => {
  // a C-shaped red region around a blue block: its center of mass is on the blue block
  const g = grid(GREY, [
    { c0: 9, r0: 4, c1: 24, r1: 24, rgb: BLUE }, // first match wins in grid(): the block painted on top goes first
    { c0: 4, r0: 4, c1: 24, r1: 30, rgb: RED },
  ]);
  const regions = segmentGrid(g, COLS, ROWS);
  const red = regions.find((r) => r.cells.length === 21 * 27 - 16 * 21)!;
  const cell = (x: number, y: number) => Math.floor(y * ROWS) * COLS + Math.floor(x * COLS);
  assert.ok(red.cells.includes(cell(red.centroid.x, red.centroid.y)), 'anchor is one of the region cells');
});

test('lit and shaded parts of one warm surface stay one region (the desk under a lamp)', () => {
  const surface = (c: number, r: number): Rgb => {
    const light = 0.62 + 0.38 * Math.min(1, Math.max(0, (c + r - 10) / 40)); // soft gradient 0.62 .. 1.0
    return [Math.round(224 * light), Math.round(172 * light), Math.round(132 * light)];
  };
  const regions = segmentGrid(grid(GREY, [{ c0: 0, r0: 10, c1: 31, r1: 39, rgb: surface }]), COLS, ROWS);
  // the grey background above (320 cells) and exactly one warm region of 30 rows x 32 columns
  assert.deepEqual(regions.map((r) => r.cells.length).sort((a, b) => b - a), [960, 320]);
});
