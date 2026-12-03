/**
 * Phase 3I.2 controlled sampling experiment: which representative-color method is the smallest change that
 * stops inventing absent colors? Synthetic ROI pixel sets with known truth (seeded noise, never random).
 * Usage: node mobile/tests/color_accuracy/sampling-experiment.ts [out.json]
 * Candidates: A = baseline (median seed + 70th-percentile inliers, as in Phase 3I.1),
 *             B = baseline with the inlier distance capped at R,
 *             C = densest real pixel as seed + mean-shift, inliers within R (R = 10, 15, 20).
 */
import { writeFileSync } from 'node:fs';

import { deltaE2000, rgbU8ToLab } from '../../services/colorEngine.ts';

type RGB = [number, number, number];
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

// Seeded PRNG (mulberry32) + Box-Muller, so every run reproduces.
function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, gauss: () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next()) };
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
const percentile = (values: number[], q: number) => {
  const s = [...values].sort((a, b) => a - b);
  const index = (q / 100) * (s.length - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  return s[lo]! + (s[hi]! - s[lo]!) * (index - lo);
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
const meanRgb = (rgb: RGB[], idx: number[]): RGB =>
  [0, 1, 2].map((c) => clamp(idx.reduce((s, i) => s + rgb[i]![c]!, 0) / idx.length)) as RGB;

interface Outcome { rgb: RGB; share: number; spread: number }

function methodA(rgb: RGB[], lab: number[][]): Outcome {
  const med = [0, 1, 2].map((c) => median(lab.map((l) => l[c]!)));
  const d = lab.map((l) => dist(l, med));
  const t = percentile(d, 70);
  const idx = d.map((v, i) => (v <= t ? i : -1)).filter((i) => i >= 0);
  return { rgb: meanRgb(rgb, idx), share: 1, spread: median(d) };
}

function methodB(rgb: RGB[], lab: number[][], R: number): Outcome {
  const med = [0, 1, 2].map((c) => median(lab.map((l) => l[c]!)));
  const d = lab.map((l) => dist(l, med));
  const t = Math.min(percentile(d, 70), R);
  let idx = d.map((v, i) => (v <= t ? i : -1)).filter((i) => i >= 0);
  let spread = median(d);
  if (!idx.length) {
    // no pixel near the median (it fell between two clusters): re-center on the real pixel closest to it
    const seed = lab[d.indexOf(Math.min(...d))]!;
    idx = lab.map((l, i) => (dist(l, seed) <= R ? i : -1)).filter((i) => i >= 0);
    spread = median(lab.map((l) => dist(l, seed)));
  }
  return { rgb: meanRgb(rgb, idx), share: idx.length / lab.length, spread };
}

function methodC(rgb: RGB[], lab: number[][], R: number): Outcome {
  const m = lab.length;
  const step = Math.max(1, Math.floor(m / 64));
  let best = 0;
  let bestCount = -1;
  for (let k = 0; k < m; k += step) {
    let count = 0;
    for (let i = 0; i < m; i++) if (dist(lab[i]!, lab[k]!) <= R) count++;
    if (count > bestCount) [best, bestCount] = [k, count];
  }
  let center = lab[best]!;
  for (let it = 0; it < 2; it++) {
    const near = lab.filter((l) => dist(l, center) <= R);
    center = [0, 1, 2].map((c) => near.reduce((s, l) => s + l[c]!, 0) / near.length);
  }
  const idx = lab.map((l, i) => (dist(l, center) <= R ? i : -1)).filter((i) => i >= 0);
  return { rgb: meanRgb(rgb, idx), share: idx.length / m, spread: median(lab.map((l) => dist(l, center))) };
}

const methods: Record<string, (rgb: RGB[], lab: number[][]) => Outcome> = {
  'A baseline': methodA,
  'B cap10': (r, l) => methodB(r, l, 10),
  'B cap15': (r, l) => methodB(r, l, 15),
  'B cap20': (r, l) => methodB(r, l, 20),
  'C R10': (r, l) => methodC(r, l, 10),
  'C R15': (r, l) => methodC(r, l, 15),
  'C R20': (r, l) => methodC(r, l, 20),
};

// ---- scenarios -------------------------------------------------------------------------------------
interface Scenario { id: string; group: string; pixels: RGB[]; truth: RGB[]; majority: RGB | null }
const N = 1600; // 40 x 40, order mixed deterministically by the generator
const scenarios: Scenario[] = [];
const noisy = (c: RGB, r: ReturnType<typeof rng>, sigma: number): RGB => c.map((v) => clamp(v + r.gauss() * sigma)) as RGB;

const flatColors: Record<string, RGB> = { red: [197, 31, 48], navy: [25, 40, 72], olive: [110, 117, 40], orange: [249, 140, 40], gray: [128, 128, 128], white: [240, 240, 236], black: [18, 18, 18], teal: [30, 140, 150] };
for (const sigma of [0, 3, 6]) {
  for (const [name, c] of Object.entries(flatColors)) {
    const r = rng(1000 + sigma);
    scenarios.push({ id: `${name}-noise${sigma}`, group: `uniform noise σ=${sigma}`, pixels: Array.from({ length: N }, () => noisy(c, r, sigma)), truth: [c], majority: c });
  }
}
const A: RGB = [185, 54, 48];
const B: RGB = [35, 79, 197];
const G: RGB = [45, 145, 77];
function mix(parts: [RGB, number][], seed: number, sigma = 2): RGB[] {
  const r = rng(seed);
  const out: RGB[] = [];
  for (const [c, share] of parts) for (let i = 0; i < Math.round(N * share); i++) out.push(noisy(c, r, sigma));
  // deterministic Fisher-Yates so spatial order is not block-sorted
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(r.next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
for (const [share, label] of [[0.95, '95/5 small contamination'], [0.85, '85/15 background contamination'], [0.7, '70/30'], [0.625, '62.5/37.5 (red/blue/red)']] as const) {
  scenarios.push({ id: `mix-${label}`, group: 'mixed with a majority', pixels: mix([[A, share], [B, 1 - share]], 7), truth: [A, B], majority: A });
}
scenarios.push({ id: 'mix-50/50', group: 'no majority', pixels: mix([[A, 0.5], [B, 0.5]], 8), truth: [A, B], majority: null });
scenarios.push({ id: 'mix-thirds', group: 'no majority', pixels: mix([[A, 1 / 3], [B, 1 / 3], [G, 1 / 3]], 9), truth: [A, B, G], majority: null });
// shading on one surface: lightness ramp of +-delta around the base color (still ONE surface)
for (const span of [10, 20, 30]) {
  const r = rng(40 + span);
  const pixels = Array.from({ length: N }, (_, i) => {
    const f = 1 + ((i % 40) / 39 - 0.5) * (span / 50);
    return noisy(A.map((v) => clamp(v * f)) as RGB, r, 2);
  });
  scenarios.push({ id: `shading-${span}`, group: 'shading on one surface', pixels, truth: [A], majority: A });
}
// specular highlight and hard shadow on a surface (minority pixels)
scenarios.push({ id: 'highlight-10pct', group: 'highlight / shadow', pixels: mix([[A, 0.9], [[255, 255, 255], 0.1]], 11), truth: [A], majority: A });
scenarios.push({ id: 'shadow-15pct', group: 'highlight / shadow', pixels: mix([[A, 0.85], [[70, 15, 14], 0.15]], 12), truth: [A], majority: A });
scenarios.push({ id: 'shadow-40pct', group: 'highlight / shadow', pixels: mix([[A, 0.6], [[70, 15, 14], 0.4]], 13), truth: [A], majority: A });

// ---- run -------------------------------------------------------------------------------------------
const de = (a: RGB, b: RGB) => deltaE2000(rgbU8ToLab(...a), rgbU8ToLab(...b));
const rows = scenarios.map((s) => {
  const lab = s.pixels.map((p) => rgbU8ToLab(...p));
  const out: Record<string, { hex: string; errMajority: number | null; nearestTruth: number; absent: boolean; share: number; spread: number }> = {};
  for (const [name, fn] of Object.entries(methods)) {
    const o = fn(s.pixels, lab);
    const nearestTruth = Math.min(...s.truth.map((t) => de(o.rgb, t)));
    out[name] = {
      hex: `#${o.rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`,
      errMajority: s.majority ? Number(de(o.rgb, s.majority).toFixed(2)) : null,
      nearestTruth: Number(nearestTruth.toFixed(2)),
      absent: nearestTruth > 6, // result matches none of the colors that are really in the ROI
      share: Number(o.share.toFixed(3)),
      spread: Number(o.spread.toFixed(2)),
    };
  }
  return { id: s.id, group: s.group, majority: s.majority, methods: out };
});

const summary = Object.keys(methods).map((name) => {
  const withMajority = rows.filter((r) => r.majority);
  const errs = withMajority.map((r) => r.methods[name]!.errMajority!);
  const noise = rows.filter((r) => r.group.startsWith('uniform')).map((r) => r.methods[name]!.errMajority!);
  return {
    method: name,
    absentColorCases: rows.filter((r) => r.methods[name]!.absent).length,
    meanErrMajority: Number((errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(2)),
    maxErrMajority: Number(Math.max(...errs).toFixed(2)),
    maxErrUniformNoise: Number(Math.max(...noise).toFixed(2)),
    wrongMajority: withMajority.filter((r) => r.methods[name]!.errMajority! > 6).map((r) => r.id),
  };
});
console.table(summary.map((s) => ({ ...s, wrongMajority: s.wrongMajority.join(', ') })));
console.log('\nshare of ROI inside the chosen cluster (B cap15) — drives the mixed-colour warning:');
console.table(rows.filter((r) => !r.group.startsWith('uniform')).map((r) => ({ id: r.id, hexA: r.methods['A baseline']!.hex, hexB: r.methods['B cap15']!.hex, shareB15: r.methods['B cap15']!.share, spreadB15: r.methods['B cap15']!.spread, shareB10: r.methods['B cap10']!.share })));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ N, summary, rows }, null, 2) + '\n');
