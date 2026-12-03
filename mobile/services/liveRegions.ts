/**
 * Live Scan color regions: up to MAX_REGIONS large, visually uniform areas of the camera view, each measured by the
 * existing Color Engine and tracked from one update to the next.
 *
 * What this is NOT: object detection. There is no detector, no object category and no native tracking ID; a region
 * is a connected group of grid cells with similar color (an actual pixel mask), and the box is the extent of that
 * group. Two touching objects of similar color become one region; one multi-colored object becomes several.
 *
 * Pure (type-only imports besides the Color Engine) so it is unit-tested in Node (tests/liveRegions.test.ts).
 * Coordinates: every box is NORMALIZED to the preview view (0..1, origin top-left), independent of screen size.
 * Thresholds below are unvalidated starting values chosen for the 32-column grid; tune with phone data.
 */
import { analyzeImage, rgbU8ToLab, type Palette } from './colorEngine.ts';
import { createStabilizer, type LiveLabel, UNAVAILABLE } from './liveScan.ts';
import type { ColorResult } from '../types/index.ts';

export const GRID_COLS = 32;
export const MAX_REGIONS = 3;
/** A region must cover at least this share of the view (and 8 cells), so noise and small clutter are ignored. */
export const MIN_REGION_FRACTION = 0.025;
/** Neighbouring cells join when their Lab distance is within this; lightness counts half, so shading does not split a surface. */
const NEIGHBOUR_DISTANCE = 8;
/** ...and only if the two groups' mean colors are also within this, which stops slow gradients from chaining everything together. */
const MEAN_DISTANCE = 15;
const LIGHTNESS_WEIGHT = 0.4;
/** Tracking: a region continues a track when their boxes overlap at least this much (IoU). */
export const IOU_MATCH = 0.25;
/** A track that was not seen for this long is removed (about two missed updates), so no stale label stays on screen. */
export const REGION_STALE_MS = 800;
const FULL_ROI = { x: 0, y: 0, width: 1, height: 1 };

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Region {
  /** indexes into the grid (row * cols + col) */
  cells: number[];
  bounds: Bounds;
  /**
   * Where the label is drawn: the center of the region's own cell nearest to its center of mass, normalized like
   * `bounds`. Always inside the region (a plain center of mass can fall on another object when the region wraps around it).
   */
  centroid: { x: number; y: number };
  /** share of the grid, 0..1 */
  share: number;
}

export const gridRows = (cols: number, viewHeightOverWidth: number) => Math.max(8, Math.round(cols * viewHeightOverWidth));

const distance = (lab: Float64Array, i: number, j: number) =>
  Math.hypot(LIGHTNESS_WEIGHT * (lab[i * 3]! - lab[j * 3]!), lab[i * 3 + 1]! - lab[j * 3 + 1]!, lab[i * 3 + 2]! - lab[j * 3 + 2]!);

/** Groups the grid into connected, similar-colored regions and returns the largest significant ones. */
export function segmentGrid(rgb: ArrayLike<number>, cols: number, rows: number): Region[] {
  const n = cols * rows;
  const lab = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const l = rgbU8ToLab(rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!);
    lab[i * 3] = l[0];
    lab[i * 3 + 1] = l[1];
    lab[i * 3 + 2] = l[2];
  }
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const count = new Int32Array(n).fill(1);
  const sum = Float64Array.from(lab); // running Lab sums per root
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const tryMerge = (i: number, j: number) => {
    if (distance(lab, i, j) > NEIGHBOUR_DISTANCE) return;
    const a = find(i);
    const b = find(j);
    if (a === b) return;
    const mean = (r: number, c: number) => sum[r * 3 + c]! / count[r]!;
    const dist = Math.hypot(
      LIGHTNESS_WEIGHT * (mean(a, 0) - mean(b, 0)),
      mean(a, 1) - mean(b, 1),
      mean(a, 2) - mean(b, 2),
    );
    if (dist > MEAN_DISTANCE) return;
    parent[b] = a;
    count[a] = count[a]! + count[b]!;
    for (let c = 0; c < 3; c++) sum[a * 3 + c] = sum[a * 3 + c]! + sum[b * 3 + c]!;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c > 0) tryMerge(i, i - 1);
      if (r > 0) tryMerge(i, i - cols);
    }
  }

  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(i);
    else groups.set(root, [i]);
  }
  const minCells = Math.max(8, Math.ceil(MIN_REGION_FRACTION * n));
  return [...groups.values()]
    .filter((cells) => cells.length >= minCells)
    .sort((a, b) => b.length - a.length || a[0]! - b[0]!)
    .slice(0, MAX_REGIONS)
    .map((cells) => {
      let c0 = cols;
      let c1 = 0;
      let r0 = rows;
      let r1 = 0;
      let sx = 0;
      let sy = 0;
      for (const i of cells) {
        const c = i % cols;
        const r = (i - c) / cols;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
        if (r < r0) r0 = r;
        if (r > r1) r1 = r;
        sx += c + 0.5;
        sy += r + 0.5;
      }
      const mx = sx / cells.length;
      const my = sy / cells.length;
      let best = cells[0]!;
      let bestD = Infinity;
      for (const i of cells) {
        const c = i % cols;
        const d = (c + 0.5 - mx) ** 2 + ((i - c) / cols + 0.5 - my) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      const bc = best % cols;
      return {
        cells,
        bounds: { x: c0 / cols, y: r0 / rows, width: (c1 - c0 + 1) / cols, height: (r1 - r0 + 1) / rows },
        centroid: { x: (bc + 0.5) / cols, y: ((best - bc) / cols + 0.5) / rows },
        share: cells.length / n,
      };
    });
}

/**
 * Measures a region with the unchanged Color Engine, from the region's own cells only (the mask), so the
 * surroundings never leak into the color. The cells are spread evenly over a square patch of at least 16 px,
 * which the engine needs to avoid its "small region" warning; this keeps the color distribution intact.
 */
export function measureRegion(rgb: ArrayLike<number>, region: Region, palette: Palette): ColorResult {
  const n = region.cells.length;
  const side = Math.max(16, Math.ceil(Math.sqrt(n)));
  const data = new Uint8Array(side * side * 3);
  for (let k = 0; k < side * side; k++) {
    const cell = region.cells[Math.floor((k * n) / (side * side))]!;
    data[k * 3] = rgb[cell * 3]!;
    data[k * 3 + 1] = rgb[cell * 3 + 1]!;
    data[k * 3 + 2] = rgb[cell * 3 + 2]!;
  }
  return analyzeImage({ width: side, height: side, data }, palette, FULL_ROI);
}

export function iou(a: Bounds, b: Bounds): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.width * a.height + b.width * b.height - inter);
}

/** What the screen draws, and what a later subphase can read: compact, current, one coordinate system. */
export interface LiveRegion {
  /** Only meaningful within the current scanner session. */
  trackingId: string;
  bounds: Bounds;
  centroid: { x: number; y: number };
  share: number;
  /** Stabilized color label of this region (state 'unavailable' until it has been seen consistently). */
  label: LiveLabel;
  /** Time of the frame this region was last measured from (ms, wall clock). */
  frameTimestamp: number;
}

interface Track extends LiveRegion {
  stabilizer: ReturnType<typeof createStabilizer>;
  lastColorId: string | null;
}

/**
 * Keeps region identity between updates (greedy IoU matching, preferring the same color on ties) and runs one
 * label stabilizer per track. Tracks that are not matched survive REGION_STALE_MS and are then dropped.
 */
export function createRegionTracker() {
  let tracks: Track[] = [];
  let seq = 0;

  const snapshot = (): LiveRegion[] =>
    tracks
      .map(({ trackingId, bounds, centroid, share, label, frameTimestamp }) => ({ trackingId, bounds, centroid, share, label, frameTimestamp }))
      .sort((a, b) => b.share - a.share)
      .slice(0, MAX_REGIONS);

  const expire = (now: number) => {
    const before = tracks.length;
    tracks = tracks.filter((t) => now - t.frameTimestamp <= REGION_STALE_MS);
    return tracks.length !== before;
  };

  return {
    update(items: { region: Region; color: ColorResult }[], now: number): LiveRegion[] {
      expire(now); // before matching: a track that already timed out must not be revived by a late update
      const pairs: { i: number; t: number; score: number }[] = [];
      items.forEach((item, i) =>
        tracks.forEach((track, t) => {
          const overlap = iou(item.region.bounds, track.bounds);
          if (overlap >= IOU_MATCH) pairs.push({ i, t, score: overlap + (item.color.color_id === track.lastColorId ? 0.05 : 0) });
        }),
      );
      pairs.sort((a, b) => b.score - a.score);
      const itemTrack = new Map<number, number>();
      const usedTracks = new Set<number>();
      for (const { i, t } of pairs) {
        if (itemTrack.has(i) || usedTracks.has(t)) continue;
        itemTrack.set(i, t);
        usedTracks.add(t);
      }
      items.forEach((item, i) => {
        let track = tracks[itemTrack.get(i) ?? -1];
        if (!track) {
          track = { trackingId: `r${++seq}`, stabilizer: createStabilizer(), lastColorId: null, label: UNAVAILABLE, bounds: item.region.bounds, centroid: item.region.centroid, share: item.region.share, frameTimestamp: now };
          tracks.push(track);
        }
        track.bounds = item.region.bounds;
        track.centroid = item.region.centroid;
        track.share = item.region.share;
        track.frameTimestamp = now;
        track.lastColorId = item.color.color_id;
        track.label = track.stabilizer.push(item.color, now);
      });
      return snapshot();
    },
    /** Returns the new list when something expired, otherwise null. Call while no updates arrive. */
    tick(now: number): LiveRegion[] | null {
      return expire(now) ? snapshot() : null;
    },
    snapshot,
    clear() {
      tracks = [];
    },
  };
}
