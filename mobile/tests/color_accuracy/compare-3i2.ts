/**
 * Phase 3I.2 before/after comparison of two runs of the UNCHANGED Phase 3I.1 benchmark (baseline.ts).
 * Usage: node mobile/tests/color_accuracy/compare-3i2.ts before.json after.json [comparison.json]
 * It only reads the two result files; it never recomputes or edits the dataset or expected values.
 */
import { readFileSync, writeFileSync } from 'node:fs';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const [beforePath, afterPath, outPath] = process.argv.slice(2);
if (!beforePath || !afterPath) throw new Error('usage: compare-3i2.ts before.json after.json [out.json]');
const before: Json = JSON.parse(readFileSync(beforePath, 'utf8'));
const after: Json = JSON.parse(readFileSync(afterPath, 'utf8'));
const round = (v: number) => Number(v.toFixed(4));
const metric = (name: string, b: number | null, a: number | null, n: number | string, note = '') => ({
  metric: name, before: b, after: a,
  difference: b == null || a == null ? null : round(a - b),
  relative: b == null || a == null || b === 0 ? null : round((a - b) / b),
  samples: n, note,
});

const rows: ReturnType<typeof metric>[] = [];
for (const mode of ['mobile', 'backend', 'liveSingle'] as const) {
  const b = before.aggregate[mode];
  const a = after.aggregate[mode];
  const n = b.samples;
  rows.push(metric(`${mode}: exact RGB (of ${n})`, b.exactRgb, a.exactRgb, n));
  rows.push(metric(`${mode}: mean abs RGB channel error`, b.rgbChannelError.mean, a.rgbChannelError.mean, b.rgbChannelError.n));
  rows.push(metric(`${mode}: max abs RGB channel error`, b.rgbChannelError.max, a.rgbChannelError.max, b.rgbChannelError.n));
  rows.push(metric(`${mode}: CIEDE2000 mean`, b.deltaE00.mean, a.deltaE00.mean, n));
  rows.push(metric(`${mode}: CIEDE2000 median`, b.deltaE00.median, a.deltaE00.median, n));
  rows.push(metric(`${mode}: CIEDE2000 p95`, b.deltaE00.p95, a.deltaE00.p95, n));
  rows.push(metric(`${mode}: family correct (of ${b.family.n})`, b.family.correct, a.family.correct, b.family.n, 'before quality filtering'));
  rows.push(metric(`${mode}: accepted name (of ${b.names.n})`, b.names.correct, a.names.correct, b.names.n, 'before quality filtering'));
  rows.push(metric(`${mode}: quality good`, b.quality.good, a.quality.good, n));
  rows.push(metric(`${mode}: quality uncertain`, b.quality.uncertain, a.quality.uncertain, n));
  rows.push(metric(`${mode}: quality poor (hidden in Live)`, b.quality.poor, a.quality.poor, n, 'every solid is a valid flat color'));
  rows.push(metric(`${mode}: processing median ms (host)`, b.latencyMs.median, a.latencyMs.median, n, 'function call only, not device FPS'));
  rows.push(metric(`${mode}: processing p95 ms (host)`, b.latencyMs.p95, a.latencyMs.p95, n));
}
rows.push(metric('Live Single: families delivered (not suppressed)', before.aggregate.liveDelivered.family, after.aggregate.liveDelivered.family, 67));
rows.push(metric('Live Single: names delivered (not suppressed)', before.aggregate.liveDelivered.name, after.aggregate.liveDelivered.name, 83));
for (const f of Object.keys(before.aggregate.parity)) {
  rows.push(metric(`mobile vs backend identical: ${f} (of ${before.aggregate.parityN})`, before.aggregate.parity[f], after.aggregate.parity[f], before.aggregate.parityN,
    f === 'label' ? 'one exact 50/50 tie (neutral-shadow): both engines poor/uncertain, representative arbitrary' : ''));
}

// probes: expected-hex agreement (only probes that define an expected color) and quality changes
const probeRows = before.probes.map((p: Json, i: number) => {
  const q = after.probes[i];
  const exp = p.expectedHex ?? null;
  return {
    id: p.id, expectedHex: exp, expectedQuality: p.expectedQuality ?? null,
    before: { hex: p.mobile.hex, quality: p.mobile.quality, warnings: p.mobile.warnings, spread: p.mobile.spread },
    after: { hex: q.mobile.hex, quality: q.mobile.quality, warnings: q.mobile.warnings, spread: q.mobile.spread },
    backendAfter: { hex: q.backend.hex, quality: q.backend.quality },
    hexPassBefore: exp ? p.mobile.hex === exp : null, hexPassAfter: exp ? q.mobile.hex === exp : null,
    qualityPassBefore: p.expectedQuality ? p.mobile.quality === p.expectedQuality : null,
    qualityPassAfter: p.expectedQuality ? q.mobile.quality === p.expectedQuality : null,
    changed: p.mobile.hex !== q.mobile.hex || p.mobile.quality !== q.mobile.quality,
  };
});
const withHex = probeRows.filter((r: Json) => r.expectedHex);
rows.push(metric(`probes with an expected color: matched (of ${withHex.length})`, withHex.filter((r: Json) => r.hexPassBefore).length, withHex.filter((r: Json) => r.hexPassAfter).length, withHex.length));
const withQ = probeRows.filter((r: Json) => r.expectedQuality);
rows.push(metric(`probes with an expected quality: matched (of ${withQ.length})`, withQ.filter((r: Json) => r.qualityPassBefore).length, withQ.filter((r: Json) => r.qualityPassAfter).length, withQ.length));

// ROI / spatial
const sum = (s: Json[], pick: (x: Json) => number) => s.reduce((t, x) => t + pick(x), 0);
for (const path of ['live', 'snapshot'] as const) {
  rows.push(metric(`spatial ${path}: targets found (of 18)`, sum(before.spatial, (s) => s[path].matched), sum(after.spatial, (s) => s[path].matched), 18));
  rows.push(metric(`spatial ${path}: extra candidates`, sum(before.spatial, (s) => s[path].extra), sum(after.spatial, (s) => s[path].extra), 8));
}
rows.push(metric('ROI geometry controls passed (cover/contain/reticle/affine)',
  [...before.probes.filter((p: Json) => p.cropPass !== null), ...before.liveRoi, ...before.affine].filter((x: Json) => x.cropPass ?? x.pass).length,
  [...after.probes.filter((p: Json) => p.cropPass !== null), ...after.liveRoi, ...after.affine].filter((x: Json) => x.cropPass ?? x.pass).length,
  before.probes.filter((p: Json) => p.cropPass !== null).length + before.liveRoi.length + before.affine.length, 'unchanged by design (no geometry code changed)'));

// stability
const maxDiff = (seq: Json) => Math.max(...seq.rows.map((r: Json) => r.rgbLabDifference ?? 0));
rows.push(metric('stability: same-name jitter, swatch RGB vs Lab mismatch max (ΔE00)', round(maxDiff(before.stability.sameLabelJitter)), round(maxDiff(after.stability.sameLabelJitter)), 7));
rows.push(metric('stability: static scene label changes', before.stability.static.changes, after.stability.static.changes, 12));
rows.push(metric('stability: abrupt switch label changes', before.stability.abrupt.changes, after.stability.abrupt.changes, 7));
const firstNew = (s: Json) => s.abrupt.rows.findIndex((r: Json, i: number) => i >= 3 && r.output === r.input) * before.stability.interval - 3 * before.stability.interval;
rows.push(metric('stability: ms from first new reading to new label (125 ms cadence)', firstNew(before.stability), firstNew(after.stability), 1, 'responsiveness must not get worse'));
rows.push(metric('stability: alternating colors, last state is uncertain (1 = yes)', Number(before.stability.alternating.rows.at(-1).state === 'uncertain'), Number(after.stability.alternating.rows.at(-1).state === 'uncertain'), 10));
rows.push(metric('stability: expired region track revived (1 = stale color reused)', Number(before.stability.regions.resurrected.some((r: Json) => r.label?.result?.color_id === before.stability.regions.acquired[0]?.label?.result?.color_id && r.trackingId === before.stability.regions.acquired[0]?.trackingId)),
  Number(after.stability.regions.resurrected.some((r: Json) => r.trackingId === after.stability.regions.acquired[0]?.trackingId)), 1));

const comparison = {
  beforeCommit: before.commit, afterCommit: after.commit, dataset: before.dataset,
  environment: { before: before.environment, after: after.environment },
  note: 'Both runs use the unchanged Phase 3I.1 runner and manifest on the same machine; expected values were not edited.',
  metrics: rows, probes: probeRows,
};
if (outPath) writeFileSync(outPath, JSON.stringify(comparison, null, 2) + '\n');
console.table(rows.map((r) => ({ metric: r.metric, before: r.before, after: r.after, diff: r.difference })));
console.table(probeRows.filter((r: Json) => r.changed).map((r: Json) => ({ id: r.id, expected: r.expectedHex ?? '-', before: `${r.before.hex} ${r.before.quality}`, after: `${r.after.hex} ${r.after.quality}`, backend: `${r.backendAfter.hex} ${r.backendAfter.quality}` })));
