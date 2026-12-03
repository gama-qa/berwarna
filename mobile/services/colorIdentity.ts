/**
 * Phase 3I.3 color identity: an ESTIMATE of the surface's color, kept strictly apart from the observed measurement.
 *
 * Observed RGB/HEX/Lab (services/colorEngine.ts, unchanged) describe the pixels under today's light. A fold or a shadow
 * scales the light on a surface (a multiplication in linear RGB), which keeps the rg-chromaticity of the pixels and only
 * changes their brightness. That is the only physical assumption used here, and it is checked against the target area itself:
 *  - the target holds pixels of ONE chromaticity with a clear brightness spread -> the bright part is the lit surface (supported);
 *  - no such evidence -> palette colors with the same chromaticity but brighter are only listed as candidates, and the result
 *    says so (uncertain) when they would change the color family;
 *  - neutral, very dark, clipped or mixed areas are never "corrected".
 * No gray-world, no white balance, no brightness boost. Pure (type-only imports), unit-tested in Node.
 */
import { deltaE2000, rgbU8ToLab, cropImage, downsampleArea, roiToCropBox, type Palette, type RgbImage } from './colorEngine.ts';
import type { ColorResult, RegionOfInterest } from '../types/index.ts';

export const IDENTITY = {
  maxSide: 96, // analysis resolution of the target area
  pixelTau: 0.03, // rg-chromaticity distance that still counts as "the same surface"
  minSameShare: 0.6, // share of target pixels of that chromaticity before a single surface is assumed
  minSpread: 1.4, // q90/q10 luminance ratio that counts as visible light variation
  litQuantile: 0.75, // the lit reference is the mean of pixels above this luminance quantile
  candidateTau: 0.03, // chromaticity distance of a palette color explaining the observation as shaded
  minShade: 0.4, // observed / palette luminance: how dark a shadow may be assumed
  maxShade: 1.0,
  minLightness: 15,
  tightRadius: 10, // Lab distance that counts as "the same color" when there is no brightness pattern to explain the spread
  minTightShare: 0.6,
  maxCandidates: 3,
} as const;

export interface IdentityCandidate {
  id: string; // palette reference id (unchanged)
  family: string;
  specificName: string;
  displayName: string;
  hex: string; // the REFERENCE color's HEX, never presented as measured
  reason: 'terukur' | 'bayangan';
}

export interface SurfaceEstimate {
  status: 'supported' | 'uncertain' | 'unavailable';
  method: 'local_estimation' | 'hybrid_context';
  /** Set when the family is supported even though the specific name is not. */
  colorFamily: string | null;
  specificName: string | null;
  displayName: string;
  /** Only set when a lit part of the target was actually measured. Otherwise the estimate is categorical. */
  estimatedRgb?: [number, number, number];
  estimatedHex?: string;
  evidence: string[];
}

export interface ColorRecognition {
  observed: Pick<ColorResult, 'measured_rgb' | 'measured_hex' | 'measured_lab' | 'color_id' | 'color_name' | 'quality'>;
  surfaceEstimate: SurfaceEstimate;
  candidates: IdentityCandidate[];
  warnings: string[];
}

// Plain-language names for palette entries whose own name is jargon; the original name stays as the alias.
const FRIENDLY: Record<string, string> = {
  khaki: 'Beige kekuningan',
  hijau_olive: 'Hijau kecokelatan',
  hijau_army: 'Hijau tua kecokelatan',
  hijau_sage: 'Hijau muda keabuan',
  biru_navy: 'Biru tua',
  biru_denim: 'Biru keabuan tua',
  cokelat_camel: 'Cokelat keemasan',
  cokelat_karamel: 'Cokelat kemerahan',
  terakota: 'Oranye bata',
  merah_burgundi: 'Merah anggur tua',
  ungu_lilac: 'Ungu muda kemerahan',
  ungu_lavender: 'Ungu muda kebiruan',
  hijau_mint: 'Hijau muda kebiruan',
  merah_muda_dusty: 'Merah muda keabuan',
};

export function displayNameOf(id: string, name: string): string {
  const friendly = FRIENDLY[id];
  return friendly ? `${friendly} (${name.replace(/^\S+\s/, '').toLowerCase() || name.toLowerCase()})` : name;
}

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const chroma = (r: number, g: number, b: number): [number, number] => {
  const t = r + g + b;
  return t > 0 ? [r / t, g / t] : [1 / 3, 1 / 3];
};
const toU8 = (v: number) => Math.round(Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) * 255);
const hexOf = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))]!;

function nearestReference(rgb: [number, number, number], palette: Palette) {
  const lab = rgbU8ToLab(...rgb);
  let best = 0;
  let bestDelta = Infinity;
  palette.colors.forEach((_, i) => {
    const d = deltaE2000(lab, palette.lab.subarray(i * 3, i * 3 + 3));
    if (d < bestDelta) [best, bestDelta] = [i, d];
  });
  return palette.colors[best]!;
}

function candidateOf(ref: Palette['colors'][number], reason: IdentityCandidate['reason']): IdentityCandidate {
  return { id: ref.id, family: ref.family, specificName: ref.name_id, displayName: displayNameOf(ref.id, ref.name_id), hex: ref.hex, reason };
}


/** Share of the target's pixels within IDENTITY.tightRadius (Lab) of the observed color. */
function tightShare(crop: RgbImage, lab: [number, number, number]): number {
  const n = crop.width * crop.height;
  let tight = 0;
  for (let i = 0; i < n; i++) {
    const p = rgbU8ToLab(crop.data[i * 3]!, crop.data[i * 3 + 1]!, crop.data[i * 3 + 2]!);
    if (Math.hypot(p[0] - lab[0], p[1] - lab[1], p[2] - lab[2]) <= IDENTITY.tightRadius) tight++;
  }
  return tight / n;
}

export function recognizeSurface(image: RgbImage, palette: Palette, roi: RegionOfInterest, observed: ColorResult): ColorRecognition {
  const obs: ColorRecognition['observed'] = {
    measured_rgb: observed.measured_rgb, measured_hex: observed.measured_hex, measured_lab: observed.measured_lab,
    color_id: observed.color_id, color_name: observed.color_name, quality: observed.quality,
  };
  const own = candidateOf(palette.colors.find((c) => c.id === observed.color_id)!, 'terukur');
  const result = (estimate: SurfaceEstimate, candidates: IdentityCandidate[], warnings: string[] = []): ColorRecognition => ({
    observed: obs, surfaceEstimate: estimate, candidates, warnings,
  });
  const base = { method: 'local_estimation' as const };
  const blend = result({ ...base, status: 'unavailable', colorFamily: null, specificName: null, displayName: 'Warna terukur', evidence: ['Area bidik berisi beberapa warna yang mirip: satu warna benda tidak dapat dinilai.'] }, [own]);

  if (observed.quality.level === 'poor') {
    return result({ ...base, status: 'unavailable', colorFamily: null, specificName: null, displayName: 'Warna terukur', evidence: ['Area bidik tidak memiliki satu warna yang dominan.'] }, [own]);
  }
  if (observed.quality.warnings.some((w) => w.code.startsWith('mixed_colors'))) {
    return result({ ...base, status: 'unavailable', colorFamily: null, specificName: null, displayName: 'Warna terukur', evidence: ['Area bidik berisi beberapa warna: satu warna benda tidak dapat dinilai.'] }, [own]);
  }

  // --- evidence inside the target area -------------------------------------------------------------------
  const crop = downsampleArea(cropImage(image, roiToCropBox(image.width, image.height, roi)), IDENTITY.maxSide);
  const n = crop.width * crop.height;
  const o = observed.measured_rgb.map(lin) as [number, number, number];
  const c0 = chroma(...o);
  const same: { y: number; rgb: [number, number, number] }[] = [];
  for (let i = 0; i < n; i++) {
    const r = lin(crop.data[i * 3]!), g = lin(crop.data[i * 3 + 1]!), bb = lin(crop.data[i * 3 + 2]!);
    if (crop.data[i * 3]! >= 253 && crop.data[i * 3 + 1]! >= 253 && crop.data[i * 3 + 2]! >= 253) continue; // clipped: no information
    const [cr, cg] = chroma(r, g, bb);
    if (Math.hypot(cr - c0[0], cg - c0[1]) <= IDENTITY.pixelTau && lum(r, g, bb) > 0.002) same.push({ y: lum(r, g, bb), rgb: [r, g, bb] });
  }
  const sameShare = same.length / n;
  if (observed.measured_lab[0] < IDENTITY.minLightness) {
    // very dark: brightness cannot be told from a different dark color, so nothing is corrected (but a blend is still refused)
    return tightShare(crop, observed.measured_lab) < IDENTITY.minTightShare ? blend : result({ ...base, status: 'supported', colorFamily: own.family, specificName: own.specificName, displayName: own.displayName,
      evidence: ['Warna sangat gelap: tidak ada koreksi cahaya yang dilakukan.'] }, [own]);
  }
  if (sameShare >= IDENTITY.minSameShare && same.length >= 30) {
    const ys = same.map((p) => p.y).sort((x, y) => x - y);
    const spread = quantile(ys, 0.9) / Math.max(quantile(ys, 0.1), 1e-6);
    if (spread >= IDENTITY.minSpread) {
      const cut = quantile(ys, IDENTITY.litQuantile);
      const lit = same.filter((p) => p.y >= cut);
      const mean = [0, 1, 2].map((k) => lit.reduce((s, p) => s + p.rgb[k]!, 0) / lit.length);
      const rgb = mean.map(toU8) as [number, number, number];
      const ref = nearestReference(rgb, palette);
      const estimate: SurfaceEstimate = {
        ...base, status: 'supported', colorFamily: ref.family, specificName: ref.name_id, displayName: displayNameOf(ref.id, ref.name_id),
        estimatedRgb: rgb, estimatedHex: hexOf(rgb),
        evidence: ['Area bidik memuat bagian terang dan gelap dengan rona yang sama (lipatan atau bayangan); warna benda dinilai dari bagian yang terang.'],
      };
      return result(estimate, ref.id === own.id ? [own] : [candidateOf(ref, 'bayangan'), own], ref.id === own.id ? [] : ['Bagian yang terpilih lebih gelap daripada bagian terang benda.']);
    }
  }

  if (tightShare(crop, observed.measured_lab) < IDENTITY.minTightShare) return blend;

  // --- no evidence of light variation: brighter palette colors of the same chromaticity are only hypotheses ----
  const yObs = lum(...o);
  const shaded = palette.colors
    .filter((ref) => ref.id !== own.id)
    .map((ref) => {
      const p = ref.rgb.map(lin) as [number, number, number];
      const cp = chroma(...p);
      return { ref, d: Math.hypot(cp[0] - c0[0], cp[1] - c0[1]), s: yObs / lum(...p) };
    })
    .filter((x) => x.d <= IDENTITY.candidateTau && x.s >= IDENTITY.minShade && x.s <= IDENTITY.maxShade)
    .sort((x, y) => x.d - y.d)
    .slice(0, IDENTITY.maxCandidates - 1);
  const candidates = [own, ...shaded.map((x) => candidateOf(x.ref, 'bayangan'))];
  const families = new Set(candidates.map((c) => c.family));
  if (shaded.length === 0) {
    return result({ ...base, status: 'supported', colorFamily: own.family, specificName: own.specificName, displayName: own.displayName,
      evidence: ['Tidak ada tanda bayangan atau perbedaan cahaya pada area bidik.'] }, candidates);
  }
  if (families.size === 1) {
    return result({ ...base, status: 'uncertain', colorFamily: own.family, specificName: null, displayName: `${own.family.charAt(0).toUpperCase()}${own.family.slice(1)}`,
      evidence: ['Kelompok warna cukup pasti, tetapi nama yang tepat bergantung pada terang-gelapnya cahaya.'] }, candidates,
      ['Nama spesifik belum pasti: bagian ini bisa jadi lebih gelap daripada warna benda sebenarnya.']);
  }
  return result({ ...base, status: 'uncertain', colorFamily: null, specificName: null, displayName: 'Warna belum dapat dipastikan',
    evidence: ['Warna terukur bisa berasal dari benda yang lebih terang yang sedang terkena bayangan, atau memang benda yang gelap.'] }, candidates,
    ['Arahkan kotak bidik ke bagian benda yang lebih terang, atau pindai ulang dengan cahaya yang lebih merata.']);
}

export interface EstimateCopy {
  /** 'estimate' = a supported surface estimate that adds information; 'ambiguous' = the identity cannot be settled. */
  kind: 'estimate' | 'ambiguous';
  title: string;
  name: string;
  /** Plain-language reasons; never fabricated numbers. */
  notes: string[];
  /** Observed values, always labelled as measured. */
  measured: string;
  /** Only when a lit part of the target was measured; labelled as an estimate, never as measured. */
  estimatedHex: string | null;
  candidates: string[];
}

/** What Focus Scan shows next to "Warna terukur". Null = nothing to add (the measurement stands alone). */
export function describeEstimate(rec: ColorRecognition | undefined): EstimateCopy | null {
  if (!rec) return null;
  const e = rec.surfaceEstimate;
  const o = rec.observed;
  const measured = `HEX terukur: ${o.measured_hex} · RGB terukur: ${o.measured_rgb.join(', ')}`;
  if (e.status === 'supported' && (e.estimatedHex || e.specificName !== o.color_name)) {
    return { kind: 'estimate', title: 'Perkiraan warna benda', name: e.displayName, notes: [...e.evidence, ...rec.warnings], measured, estimatedHex: e.estimatedHex ?? null, candidates: [] };
  }
  // same family, only the specific name is open: the measured name already says it, so no extra card
  if (e.status === 'uncertain' && e.colorFamily === null) {
    return { kind: 'ambiguous', title: e.displayName === 'Warna belum dapat dipastikan' ? 'Warna belum dapat dipastikan.' : `Perkiraan: ${e.displayName}`, name: e.displayName, notes: [...rec.warnings], measured, estimatedHex: null,
      candidates: rec.candidates.map((c) => c.displayName) };
  }
  return null;
}
