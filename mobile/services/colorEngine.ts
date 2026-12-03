/**
 * On-device Color Engine: a line-by-line port of backend/color_engine.py.
 *
 * Pipeline: sRGB pixels -> ROI crop -> area downsample -> CIELAB -> robust representative color
 * -> CIEDE2000 nearest reference color -> quality assessment.
 *
 * This module is the source of truth for the measured color. The AI never changes it.
 * It is dependency-free on purpose (type-only imports) so the exact same file runs in the app and
 * in the Node parity tests against the Python implementation (mobile/tests/colorEngine.test.ts).
 */
import type {
  ColorMatch,
  ColorResult,
  ImageQuality,
  QualityLevel,
  QualityWarning,
  RegionOfInterest,
} from '../types/index.ts';

export interface ReferenceColor {
  id: string;
  name_id: string;
  name_en: string;
  hex: string;
  rgb: [number, number, number];
  family: string;
}

/** Packed 8-bit RGB pixels, row-major. */
export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface Palette {
  colors: ReferenceColor[];
  lab: Float64Array; // 3 values per color
}

// Same constants as the Python engine.
export const ROI_ANALYSIS_MAX_SIDE = 160;
export const SCENE_ANALYSIS_MAX_SIDE = 256;
export const SCENE_TOO_DARK_L = 15.0;
export const SCENE_DIM_L = 28.0;
/** A pixel counts as blown out only when ALL channels are >= 253/255 (saturated red 255,0,0 is a valid color, not glare). */
const CLIP_CHANNEL_U8 = 253;
export const OVEREXPOSED_POOR_FRACTION = 0.6;
export const OVEREXPOSED_UNCERTAIN_FRACTION = 0.25;
export const SPREAD_UNCERTAIN = 18.0;
export const SPREAD_POOR = 30.0;
export const MIN_ROI_SIDE_PX = 16;
export const FAR_FROM_REFERENCE_DE = 20.0;
const INLIER_PERCENTILE = 70.0;
/** Phase 3I.2: inliers never extend further than this (Lab distance) from the dominant color, so a second color cannot be averaged in. */
export const CLUSTER_RADIUS = 15.0;
/** Share of the ROI close to the measured color: below these the ROI has no clear dominant color. */
export const SUPPORT_UNCERTAIN = 0.75;
export const SUPPORT_POOR = 0.6;
/** Noisy but single-colored ROIs spread wider than CLUSTER_RADIUS; support is measured within this many spreads. */
export const SUPPORT_SPREAD_FACTOR = 2.5;

export const DEFAULT_ROI: RegionOfInterest = { x: 0.35, y: 0.35, width: 0.3, height: 0.3 };

export const WARNING_MESSAGES: Record<string, string> = {
  too_dark:
    'Area ini sangat gelap. Kalau bendanya memang hitam, hasilnya benar; kalau karena kurang cahaya, coba pindai ulang di tempat yang lebih terang.',
  dim: 'Area ini cukup gelap, jadi warnanya bisa tampak lebih gelap dari aslinya. Coba di tempat yang lebih terang untuk memastikan.',
  overexposed_heavy:
    'Area target sangat terang. Bisa jadi bendanya memang putih, bisa juga pantulan cahaya. Hindari pantulan lampu, lalu pindai ulang bila ragu.',
  overexposed: 'Sebagian area target memantulkan cahaya, jadi hasil warna mungkin kurang tepat.',
  mixed_colors_heavy:
    'Area target berisi banyak warna berbeda. Arahkan kotak bidik ke satu bagian warna saja, lalu pindai ulang.',
  mixed_colors: 'Area target berisi beberapa warna. Hasil ini mewakili warna yang paling dominan.',
  small_region: 'Area target terlalu kecil. Dekatkan kamera ke objek.',
  no_close_reference: 'Warna ini berada di antara beberapa warna referensi, jadi namanya hanya perkiraan.',
};

// ---------------------------------------------------------------------------------------------
// Numeric helpers matching NumPy / OpenCV behavior
// ---------------------------------------------------------------------------------------------

/** Round half to even (Python's round(), NumPy's np.round, OpenCV's cvRound). */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

function round2(value: number): number {
  return roundHalfEven(value * 100) / 100;
}

/** np.median on a copy. */
function median(values: Float64Array): number {
  const sorted = Float64Array.from(values).sort();
  const n = sorted.length;
  const mid = n >> 1;
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** np.percentile with the default "linear" method. */
function percentile(values: Float64Array, q: number): number {
  const sorted = Float64Array.from(values).sort();
  const index = (q / 100) * (sorted.length - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  const a = sorted[lo]!;
  const b = sorted[hi]!;
  return a + (b - a) * (index - lo);
}

// ---------------------------------------------------------------------------------------------
// sRGB -> CIELAB (skimage.color.rgb2lab, D65 / 2 degree observer)
// ---------------------------------------------------------------------------------------------

const LINEAR_U8 = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR_U8[i] = c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92;
}

const WHITE_X = 0.95047;
const WHITE_Y = 1.0;
const WHITE_Z = 1.08883;

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

function linearToLab(r: number, g: number, b: number, out: Float64Array, offset: number): void {
  const x = (0.412453 * r + 0.35758 * g + 0.180423 * b) / WHITE_X;
  const y = (0.212671 * r + 0.71516 * g + 0.072169 * b) / WHITE_Y;
  const z = (0.019334 * r + 0.119193 * g + 0.950227 * b) / WHITE_Z;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  out[offset] = 116 * fy - 16;
  out[offset + 1] = 500 * (fx - fy);
  out[offset + 2] = 200 * (fy - fz);
}

/** Lab for 8-bit sRGB values. */
export function rgbU8ToLab(r: number, g: number, b: number): [number, number, number] {
  const out = new Float64Array(3);
  linearToLab(LINEAR_U8[r]!, LINEAR_U8[g]!, LINEAR_U8[b]!, out, 0);
  return [out[0]!, out[1]!, out[2]!];
}

function pixelsToLab(data: Uint8Array): Float64Array {
  const n = data.length / 3;
  const lab = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    linearToLab(LINEAR_U8[data[i * 3]!]!, LINEAR_U8[data[i * 3 + 1]!]!, LINEAR_U8[data[i * 3 + 2]!]!, lab, i * 3);
  }
  return lab;
}

// ---------------------------------------------------------------------------------------------
// CIEDE2000 (skimage.color.deltaE_ciede2000, kL = kC = kH = 1)
// ---------------------------------------------------------------------------------------------

const DEG = Math.PI / 180;

function cart2polar2pi(x: number, y: number): [number, number] {
  const r = Math.hypot(x, y);
  let t = Math.atan2(y, x);
  if (t < 0) t += 2 * Math.PI;
  return [r, t];
}

export function deltaE2000(lab1: ArrayLike<number>, lab2: ArrayLike<number>): number {
  const L1 = lab1[0]!;
  const a1 = lab1[1]!;
  const b1 = lab1[2]!;
  const L2 = lab2[0]!;
  const a2 = lab2[1]!;
  const b2 = lab2[2]!;

  let cbar = 0.5 * (Math.hypot(a1, b1) + Math.hypot(a2, b2));
  let c7 = Math.pow(cbar, 7);
  const G = 0.5 * (1 - Math.sqrt(c7 / (c7 + Math.pow(25, 7))));
  const scale = 1 + G;
  const [C1, h1] = cart2polar2pi(a1 * scale, b1);
  const [C2, h2] = cart2polar2pi(a2 * scale, b2);

  const Lbar = 0.5 * (L1 + L2);
  const tmp = (Lbar - 50) ** 2;
  const SL = 1 + (0.015 * tmp) / Math.sqrt(20 + tmp);
  const Lterm = (L2 - L1) / SL;

  cbar = 0.5 * (C1 + C2);
  const SC = 1 + 0.045 * cbar;
  const Cterm = (C2 - C1) / SC;

  const hDiff = h2 - h1;
  const hSum = h1 + h2;
  const CC = C1 * C2;

  let dH = hDiff;
  if (hDiff > Math.PI) dH -= 2 * Math.PI;
  if (hDiff < -Math.PI) dH += 2 * Math.PI;
  if (CC === 0) dH = 0;
  const dHterm = 2 * Math.sqrt(CC) * Math.sin(dH / 2);

  let Hbar = hSum;
  if (CC !== 0 && Math.abs(hDiff) > Math.PI) {
    if (hSum < 2 * Math.PI) Hbar += 2 * Math.PI;
    else Hbar -= 2 * Math.PI;
  }
  if (CC === 0) Hbar *= 2;
  Hbar *= 0.5;

  const T =
    1 -
    0.17 * Math.cos(Hbar - 30 * DEG) +
    0.24 * Math.cos(2 * Hbar) +
    0.32 * Math.cos(3 * Hbar + 6 * DEG) -
    0.2 * Math.cos(4 * Hbar - 63 * DEG);
  const SH = 1 + 0.015 * cbar * T;
  const Hterm = dHterm / SH;

  c7 = Math.pow(cbar, 7);
  const Rc = 2 * Math.sqrt(c7 / (c7 + Math.pow(25, 7)));
  const dtheta = 30 * DEG * Math.exp(-(((Hbar / DEG - 275) / 25) ** 2));
  const Rterm = -Math.sin(2 * dtheta) * Rc * Cterm * Hterm;

  const dE2 = Lterm ** 2 + Cterm ** 2 + Hterm ** 2 + Rterm;
  return Math.sqrt(Math.max(dE2, 0));
}

// ---------------------------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------------------------

export function buildPalette(colors: ReferenceColor[]): Palette {
  if (colors.length === 0) throw new Error('Color reference palette is empty');
  const lab = new Float64Array(colors.length * 3);
  colors.forEach((color, i) => {
    const [L, a, b] = rgbU8ToLab(color.rgb[0], color.rgb[1], color.rgb[2]);
    lab[i * 3] = L;
    lab[i * 3 + 1] = a;
    lab[i * 3 + 2] = b;
  });
  return { colors, lab };
}

// ---------------------------------------------------------------------------------------------
// Geometry: ROI crop and cv2.INTER_AREA downsampling
// ---------------------------------------------------------------------------------------------

export interface CropBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Same rounding and clamping as crop_roi() in Python. */
export function roiToCropBox(width: number, height: number, roi: RegionOfInterest): CropBox {
  const left = Math.min(width - 1, Math.max(0, roundHalfEven(roi.x * width)));
  const top = Math.min(height - 1, Math.max(0, roundHalfEven(roi.y * height)));
  const right = Math.max(left + 1, Math.min(width, roundHalfEven((roi.x + roi.width) * width)));
  const bottom = Math.max(top + 1, Math.min(height, roundHalfEven((roi.y + roi.height) * height)));
  return { left, top, right, bottom };
}

export function cropImage(image: RgbImage, box: CropBox): RgbImage {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const start = ((box.top + y) * image.width + box.left) * 3;
    data.set(image.data.subarray(start, start + width * 3), y * width * 3);
  }
  return { width, height, data };
}

type AreaTab = { src: number; dst: number; weight: number }[];

/** OpenCV computeResizeAreaTab(): fractional source coverage per destination pixel. */
function areaTab(srcSize: number, dstSize: number, scale: number): AreaTab {
  const tab: AreaTab = [];
  for (let dx = 0; dx < dstSize; dx++) {
    const fsx1 = dx * scale;
    const fsx2 = fsx1 + scale;
    const cellWidth = Math.min(scale, srcSize - fsx1);
    let sx1 = Math.ceil(fsx1);
    let sx2 = Math.floor(fsx2);
    sx2 = Math.min(sx2, srcSize - 1);
    sx1 = Math.min(sx1, sx2);
    if (sx1 - fsx1 > 1e-3) tab.push({ src: sx1 - 1, dst: dx, weight: (sx1 - fsx1) / cellWidth });
    for (let sx = sx1; sx < sx2; sx++) tab.push({ src: sx, dst: dx, weight: 1 / cellWidth });
    if (fsx2 - sx2 > 1e-3) {
      tab.push({ src: sx2, dst: dx, weight: Math.min(Math.min(fsx2 - sx2, 1), cellWidth) / cellWidth });
    }
  }
  return tab;
}

/**
 * Area-averaged downsample to `maxSide` (cv2.resize(..., INTER_AREA) on uint8 data, as in
 * _downsample_to_float). Images already within the limit are returned unchanged.
 */
export function downsampleArea(image: RgbImage, maxSide: number): RgbImage {
  const { width, height } = image;
  const factor = Math.max(width, height) / maxSide;
  if (factor <= 1) return image;
  const dstW = Math.max(1, roundHalfEven(width / factor));
  const dstH = Math.max(1, roundHalfEven(height / factor));
  const scaleX = width / dstW;
  const scaleY = height / dstH;
  const out = new Uint8Array(dstW * dstH * 3);

  const intX = Math.round(scaleX);
  const intY = Math.round(scaleY);
  if (Math.abs(scaleX - intX) < Number.EPSILON && Math.abs(scaleY - intY) < Number.EPSILON) {
    // Integer scale: plain block average (OpenCV's fast area path).
    const area = intX * intY;
    for (let dy = 0; dy < dstH; dy++) {
      for (let dx = 0; dx < dstW; dx++) {
        let r = 0;
        let g = 0;
        let b = 0;
        for (let sy = dy * intY; sy < (dy + 1) * intY; sy++) {
          let p = (sy * width + dx * intX) * 3;
          for (let k = 0; k < intX; k++) {
            r += image.data[p]!;
            g += image.data[p + 1]!;
            b += image.data[p + 2]!;
            p += 3;
          }
        }
        const o = (dy * dstW + dx) * 3;
        out[o] = roundHalfEven(r / area);
        out[o + 1] = roundHalfEven(g / area);
        out[o + 2] = roundHalfEven(b / area);
      }
    }
    return { width: dstW, height: dstH, data: out };
  }

  // Generic path: separable fractional weights.
  const xtab = areaTab(width, dstW, scaleX);
  const ytab = areaTab(height, dstH, scaleY);
  const row = new Float64Array(dstW * 3);
  const acc = new Float64Array(dstW * dstH * 3);
  let currentSrcY = -1;
  for (const yEntry of ytab) {
    if (yEntry.src !== currentSrcY) {
      currentSrcY = yEntry.src;
      row.fill(0);
      const base = currentSrcY * width * 3;
      for (const xEntry of xtab) {
        const s = base + xEntry.src * 3;
        const d = xEntry.dst * 3;
        row[d] = row[d]! + image.data[s]! * xEntry.weight;
        row[d + 1] = row[d + 1]! + image.data[s + 1]! * xEntry.weight;
        row[d + 2] = row[d + 2]! + image.data[s + 2]! * xEntry.weight;
      }
    }
    const o = yEntry.dst * dstW * 3;
    for (let i = 0; i < dstW * 3; i++) acc[o + i] = acc[o + i]! + row[i]! * yEntry.weight;
  }
  for (let i = 0; i < acc.length; i++) out[i] = Math.min(255, Math.max(0, roundHalfEven(acc[i]!)));
  return { width: dstW, height: dstH, data: out };
}

// ---------------------------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------------------------

const RANK: Record<QualityLevel, number> = { good: 0, uncertain: 1, poor: 2 };

export function assessQuality(input: {
  sceneLightness: number;
  /** Mean lightness of the target area; defaults to the scene's. */
  roiLightness?: number;
  overexposedFraction: number;
  colorSpread: number;
  /** Share of the target area close to the measured color (1 = one clear color); defaults to 1. */
  support?: number;
  roiPx: [number, number];
  nearestDelta: number;
}): { warnings: QualityWarning[]; level: QualityLevel } {
  const codes: [string, QualityLevel][] = [];
  // Darkness is only a warning when BOTH the target and the scene are dark: a dark object in a lit scene is just
  // a dark object, and a lit target in a dark scene is measured fine. Dark pixels alone cannot prove bad light,
  // so this is never 'poor' (a black object must still be named).
  const lit = Math.max(input.sceneLightness, input.roiLightness ?? input.sceneLightness);
  if (lit < SCENE_TOO_DARK_L) codes.push(['too_dark', 'uncertain']);
  else if (lit < SCENE_DIM_L) codes.push(['dim', 'uncertain']);

  // All-channel clipping cannot tell a white object from glare, so heavy clipping is uncertain, not unusable.
  if (input.overexposedFraction > OVEREXPOSED_POOR_FRACTION) codes.push(['overexposed_heavy', 'uncertain']);
  else if (input.overexposedFraction > OVEREXPOSED_UNCERTAIN_FRACTION) codes.push(['overexposed', 'uncertain']);

  const support = input.support ?? 1;
  if (input.colorSpread > SPREAD_POOR || support < SUPPORT_POOR) codes.push(['mixed_colors_heavy', 'poor']);
  else if (input.colorSpread > SPREAD_UNCERTAIN || support < SUPPORT_UNCERTAIN) codes.push(['mixed_colors', 'uncertain']);

  if (Math.min(...input.roiPx) < MIN_ROI_SIDE_PX) codes.push(['small_region', 'uncertain']);
  if (input.nearestDelta > FAR_FROM_REFERENCE_DE) codes.push(['no_close_reference', 'uncertain']);

  let level: QualityLevel = 'good';
  for (const [, codeLevel] of codes) if (RANK[codeLevel] > RANK[level]) level = codeLevel;
  return { warnings: codes.map(([code]) => ({ code, message: WARNING_MESSAGES[code]! })), level };
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

export function analyzeImage(image: RgbImage, palette: Palette, roiInput?: RegionOfInterest | null): ColorResult {
  const roi = roiInput ?? DEFAULT_ROI;
  const box = roiToCropBox(image.width, image.height, roi);
  const roiPx: [number, number] = [box.right - box.left, box.bottom - box.top];

  const roiImage = downsampleArea(cropImage(image, box), ROI_ANALYSIS_MAX_SIDE);
  const roiLab = pixelsToLab(roiImage.data);
  const n = roiImage.width * roiImage.height;

  const scene = downsampleArea(image, SCENE_ANALYSIS_MAX_SIDE);
  const sceneLab = pixelsToLab(scene.data);
  let lightnessSum = 0;
  const sceneN = scene.width * scene.height;
  for (let i = 0; i < sceneN; i++) lightnessSum += sceneLab[i * 3]!;
  const sceneLightness = lightnessSum / sceneN;

  const clipped = new Uint8Array(n);
  let clippedCount = 0;
  let darkCount = 0;
  let roiLightSum = 0;
  for (let i = 0; i < n; i++) {
    const p = i * 3;
    const min = Math.min(roiImage.data[p]!, roiImage.data[p + 1]!, roiImage.data[p + 2]!);
    if (min >= CLIP_CHANNEL_U8) {
      clipped[i] = 1;
      clippedCount++;
    }
    if (roiLab[p]! < SCENE_TOO_DARK_L) darkCount++;
    roiLightSum += roiLab[p]!;
  }
  const roiLightness = roiLightSum / n;
  const overexposedFraction = clippedCount / n;
  const darkFraction = darkCount / n;

  // Exclude clipped highlights when enough real pixels remain.
  const useUnclipped = (n - clippedCount) / n >= 0.3;
  const sampleIdx: number[] = [];
  for (let i = 0; i < n; i++) if (!useUnclipped || !clipped[i]) sampleIdx.push(i);
  const m = sampleIdx.length;

  // Robust representative: keep the pixels closest to the median color, then average them.
  const channel = new Float64Array(m);
  const medianLab: number[] = [];
  for (let c = 0; c < 3; c++) {
    for (let k = 0; k < m; k++) channel[k] = roiLab[sampleIdx[k]! * 3 + c]!;
    medianLab.push(median(channel));
  }
  const distancesTo = (center: ArrayLike<number>) => {
    const d = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      const p = sampleIdx[k]! * 3;
      d[k] = Math.hypot(roiLab[p]! - center[0]!, roiLab[p + 1]! - center[1]!, roiLab[p + 2]! - center[2]!);
    }
    return d;
  };
  let distances = distancesTo(medianLab);
  let colorSpread = median(distances);
  let threshold = Math.min(percentile(distances, INLIER_PERCENTILE), CLUSTER_RADIUS);
  if (!distances.some((d) => d <= threshold)) {
    // The median fell between two colors: re-center on the real pixel closest to it, never on an invented mix.
    let nearestK = 0;
    for (let k = 1; k < m; k++) if (distances[k]! < distances[nearestK]!) nearestK = k;
    const p = sampleIdx[nearestK]! * 3;
    distances = distancesTo([roiLab[p]!, roiLab[p + 1]!, roiLab[p + 2]!]);
    colorSpread = median(distances);
    threshold = CLUSTER_RADIUS;
  }
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let inliers = 0;
  for (let k = 0; k < m; k++) {
    if (distances[k]! <= threshold) {
      const p = sampleIdx[k]! * 3;
      sumR += roiImage.data[p]! / 255;
      sumG += roiImage.data[p + 1]! / 255;
      sumB += roiImage.data[p + 2]! / 255;
      inliers++;
    }
  }
  const measuredRgb = [sumR, sumG, sumB].map((v) =>
    Math.min(255, Math.max(0, roundHalfEven((v / inliers) * 255))),
  ) as [number, number, number];
  const measuredLab = rgbU8ToLab(measuredRgb[0], measuredRgb[1], measuredRgb[2]);
  const nearMeasured = distancesTo(measuredLab);
  const supportRadius = Math.max(CLUSTER_RADIUS, SUPPORT_SPREAD_FACTOR * colorSpread);
  let supported = 0;
  for (let k = 0; k < m; k++) if (nearMeasured[k]! <= supportRadius) supported++;
  const support = supported / m;

  // CIEDE2000 nearest reference colors.
  const deltas = palette.colors.map((_, i) => deltaE2000(measuredLab, palette.lab.subarray(i * 3, i * 3 + 3)));
  const order = deltas.map((_, i) => i).sort((a, b) => deltas[a]! - deltas[b]! || a - b);
  const nearestIndex = order[0]!;
  const nearest = palette.colors[nearestIndex]!;
  const nearestDelta = deltas[nearestIndex]!;

  const alternatives: ColorMatch[] = order.slice(1, 4).map((index) => {
    const ref = palette.colors[index]!;
    return {
      id: ref.id,
      name_id: ref.name_id,
      name_en: ref.name_en,
      hex: ref.hex,
      family: ref.family,
      delta_e: round2(deltas[index]!),
    };
  });

  const { warnings, level } = assessQuality({
    sceneLightness,
    roiLightness,
    overexposedFraction,
    colorSpread,
    support,
    roiPx,
    nearestDelta,
  });

  const quality: ImageQuality = {
    level,
    mean_lightness: round2(sceneLightness),
    dark_fraction: roundHalfEven(darkFraction * 1000) / 1000,
    overexposed_fraction: roundHalfEven(overexposedFraction * 1000) / 1000,
    color_spread: round2(colorSpread),
    warnings,
  };

  return {
    color_name: nearest.name_id,
    color_name_en: nearest.name_en,
    color_id: nearest.id,
    family: nearest.family,
    measured_hex: toHex(measuredRgb),
    measured_rgb: measuredRgb,
    measured_lab: [round2(measuredLab[0]), round2(measuredLab[1]), round2(measuredLab[2])],
    reference_hex: nearest.hex,
    delta_e: round2(nearestDelta),
    alternatives,
    quality,
    region_of_interest: roi,
    image_size: [image.width, image.height],
  };
}

/** Fast base64 -> bytes (Hermes has no Buffer). */
export function base64ToBytes(base64: string): Uint8Array {
  const lookup = new Uint8Array(128);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet.charCodeAt(i)] = i;
  let length = base64.length;
  while (length > 0 && base64[length - 1] === '=') length--;
  const out = new Uint8Array(Math.floor((length * 3) / 4));
  let o = 0;
  let i = 0;
  for (; i + 4 <= length; i += 4) {
    const n =
      (lookup[base64.charCodeAt(i)]! << 18) |
      (lookup[base64.charCodeAt(i + 1)]! << 12) |
      (lookup[base64.charCodeAt(i + 2)]! << 6) |
      lookup[base64.charCodeAt(i + 3)]!;
    out[o++] = (n >> 16) & 0xff;
    out[o++] = (n >> 8) & 0xff;
    out[o++] = n & 0xff;
  }
  const rest = length - i;
  if (rest === 2) {
    const n = (lookup[base64.charCodeAt(i)]! << 18) | (lookup[base64.charCodeAt(i + 1)]! << 12);
    out[o++] = (n >> 16) & 0xff;
  } else if (rest === 3) {
    const n =
      (lookup[base64.charCodeAt(i)]! << 18) |
      (lookup[base64.charCodeAt(i + 1)]! << 12) |
      (lookup[base64.charCodeAt(i + 2)]! << 6);
    out[o++] = (n >> 16) & 0xff;
    out[o++] = (n >> 8) & 0xff;
  }
  return out;
}
