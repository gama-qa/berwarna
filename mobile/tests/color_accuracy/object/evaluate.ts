/**
 * Phase 3I.4 comparison on the object scene set `4-v1` (synthetic drawings, hand-labelled; see generate.py):
 *   P = existing precise scan (Focus Scan default box, Color Engine nearest reference),
 *   Q = Qwen object-only (no measurements; evaluation arm, not shipped),
 *   H = hybrid Pindai Objek (Qwen + measured regions + the deterministic reconcile rule).
 * Real inference through the project API (POST /v1/ai/complete, BERWARNA_BENCH_URL, default http://127.0.0.1:8000).
 * Usage: node evaluate.ts --split dev|held-out out.json
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RUNTIME } from '../../../constants/model.ts';
import { analyzeImage, buildPalette, type ReferenceColor } from '../../../services/colorEngine.ts';
import { measureScene } from '../../../services/liveAiCore.ts';
import { buildObjectMessage, colorFamilyOfLabel, familyShares, GUIDE, guideCoverage, objectSchema, OBJECT_SYSTEM_PROMPT, reconcile, validateObjectResult, type MeasuredRegion } from '../../../services/objectColor.ts';
import { decodePng } from '../constancy/png.ts';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const split = args[args.indexOf('--split') + 1]!;
const outPath = args[args.length - 1]!;
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const endpoint = new URL(process.env.BERWARNA_BENCH_URL ?? 'http://127.0.0.1:8000');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)) throw new Error('Use the local backend.');
const manifest: Json = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const palette = buildPalette((JSON.parse(readFileSync(resolve(here, '../../../constants/colors.json'), 'utf8')) as { colors: ReferenceColor[] }).colors);
const health = await fetch(new URL('/health?check_ai=true', endpoint), { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
if (!health.ai?.ready) throw new Error('backend has no ready model');

async function ask(file: string, text: string) {
  const form = new FormData();
  form.set('system', OBJECT_SYSTEM_PROMPT);
  form.set('text', text);
  form.set('schema', JSON.stringify(objectSchema()));
  form.set('max_tokens', '500');
  form.set('image', new Blob([readFileSync(file)], { type: 'image/png' }), 'scene.png');
  const t0 = performance.now();
  try {
    const res = await fetch(new URL('/v1/ai/complete', endpoint), { method: 'POST', body: form, signal: AbortSignal.timeout(RUNTIME.liveTimeoutMs) });
    const body: Json = await res.json();
    return { raw: typeof body.content === 'string' ? body.content : JSON.stringify(body), ms: Math.round(performance.now() - t0), http: res.status };
  } catch (e) {
    return { raw: '', ms: Math.round(performance.now() - t0), http: 0, error: String(e) };
  }
}

const rows: Json[] = [];
for (const s of manifest.scenes) {
  if (s.split !== split || (only && s.id !== only)) continue;
  const file = join(here, 'scenes', `${s.id}.png`);
  const image = decodePng(readFileSync(file));
  const t = s.truth;
  const precise = analyzeImage(image, palette, { x: 0.35, y: 0.35, width: 0.3, height: 0.3 });
  const scene = measureScene(image, 'multi', palette, { x: GUIDE.x, y: GUIDE.y, width: GUIDE.width, height: GUIDE.height });
  const regions: MeasuredRegion[] = scene.map((r) => ({
    id: r.regionId, name: r.result.color_name, family: r.result.family, hex: r.result.measured_hex, rgb: r.result.measured_rgb, quality: r.result.quality.level,
    bounds: r.bounds ?? { x: (r.anchor?.x ?? 0.5) - 0.25, y: (r.anchor?.y ?? 0.5) - 0.25, width: 0.5, height: 0.5 },
    guideCover: r.mask ? guideCoverage(r.mask.cells, r.mask.cols, r.mask.rows) : 0,
  }));
  const q = await ask(file, buildObjectMessage(null));
  const h = await ask(file, buildObjectMessage(regions));
  const vq = validateObjectResult(q.raw);
  const vh = validateObjectResult(h.raw);
  const shares = familyShares(image, palette);
  const rec = vh.ok ? reconcile(vh.value, regions, shares) : null;
  const recQ = vq.ok ? reconcile(vq.value, regions, shares) : null; // Q arm stays unreconciled; this only counts what the pixel check would have dropped
  const fam = (label: string | undefined) => (label ? colorFamilyOfLabel(label) : null);
  const ok = (family: string | null) => !!family && t.primary.includes(family);
  const arm = (v: Json, value: Json | null, ms: number) => ({
    valid: v.ok, rejected: v.ok ? null : v.reason, ms,
    primary: value?.primary?.label ?? null, primaryFamily: value?.primary?.family ?? null, status: value?.status ?? null, needsRescan: value?.needsRescan ?? null,
    secondary: value?.secondary?.map((x: Json) => x.label) ?? [], object: value?.estimatedObjectName ?? null, explanation: value?.explanation ?? null,
    primaryCorrect: t.ambiguous ? null : ok(value?.primary?.family ?? null),
    abstained: !v.ok ? null : value.status !== 'supported' || value.needsRescan,
    backgroundConfusion: !!value?.primary && value.primary.family === fam(t.background) && !t.primary.includes(value.primary.family),
    spuriousSecondary: (value?.secondary ?? []).filter((x: Json) => ![...t.primary, ...t.secondary, ...(t.extra ?? []), fam(t.background)].includes(x.family)).length,
    secondaryRecall: t.secondary.length ? t.secondary.filter((f: string) => value?.secondary?.some((x: Json) => x.family === f) || value?.primary?.family === f).length / t.secondary.length : null,
  });
  rows.push({
    id: s.id, truth: t,
    P: { primary: precise.color_name, primaryFamily: precise.family, quality: precise.quality.level, warnings: precise.quality.warnings.map((w) => w.code),
      primaryCorrect: t.ambiguous ? false : ok(precise.family), backgroundConfusion: precise.family === fam(t.background) && !t.primary.includes(precise.family) },
    Q: { ...arm(vq, vq.ok ? vq.value : null, q.ms), raw: q.raw },
    H: { ...arm(vh, rec ? rec.value : null, h.ms), raw: h.raw, conflict: rec?.conflict ?? null, notes: rec?.notes ?? [], droppedSecondary: rec?.droppedSecondary ?? [], qWouldDrop: recQ?.droppedSecondary ?? [], measured: regions.map((r) => `${r.id}:${r.name}:${r.quality}:cover${r.guideCover.toFixed(2)}`) },
  });
  const r = rows.at(-1)!;
  console.log(s.id.padEnd(26), 'P', String(r.P.primary).padEnd(18), 'Q', String(r.Q.primary ?? r.Q.rejected).padEnd(16), 'H', String(r.H.primary ?? r.H.rejected).padEnd(16), r.H.status ?? '-', `${r.Q.ms}/${r.H.ms}ms`);
  writeFileSync(outPath, JSON.stringify({ dataset: manifest.version, split, model: health.ai.model, endpoint: endpoint.origin, rows }, null, 2) + '\n');
}
const n = (f: (r: Json) => boolean) => rows.filter(f).length;
const real = rows.filter((r) => !r.truth.ambiguous);
const sum = (path: 'P' | 'Q' | 'H') => ({
  scenes: rows.length,
  primaryCorrect: `${real.filter((r) => r[path].primaryCorrect).length}/${real.length}`,
  backgroundConfusion: n((r) => r[path].backgroundConfusion),
  invalid: path === 'P' ? 0 : n((r) => !r[path].valid),
  spuriousSecondary: path === 'P' ? null : rows.reduce((n, r) => n + (r[path].spuriousSecondary ?? 0), 0),
  abstained: path === 'P' ? 0 : n((r) => r[path].abstained === true),
  ambiguousSceneAbstained: path === 'P' ? 0 : n((r) => r.truth.ambiguous && r[path].abstained === true),
  latencyMsMedian: path === 'P' ? null : rows.map((r) => r[path].ms).sort((a, b) => a - b)[rows.length >> 1],
});
console.log(JSON.stringify({ split, model: health.ai.model, P: sum('P'), Q: sum('Q'), H: sum('H') }, null, 1));
