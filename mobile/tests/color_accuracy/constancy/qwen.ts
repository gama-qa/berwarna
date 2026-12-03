/**
 * Phase 3I.3 pipeline C: the local result B plus Qwen's semantic assessment, on the scenes where B is ambiguous.
 * Needs the local backend (BERWARNA_BENCH_URL, default http://127.0.0.1:8000) with a ready model. Real inference, synthetic images.
 * Usage: node qwen.ts --split dev|held-out out.json
 * Per case: helped / worsened / unchanged / correctly abstained / invalid, against the hand-written surface labels.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeImage, buildPalette, type ReferenceColor } from '../../../services/colorEngine.ts';
import { recognizeSurface } from '../../../services/colorIdentity.ts';
import { applyAssessment, buildSemanticMessage, buildSemanticRequest, semanticSchema, SEMANTIC_SYSTEM_PROMPT, validateAssessment } from '../../../services/colorSemantic.ts';
import { decodePng } from './png.ts';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const split = args[args.indexOf('--split') + 1]!;
const outPath = args[args.length - 1]!; // last argument
const endpoint = new URL(process.env.BERWARNA_BENCH_URL ?? 'http://127.0.0.1:8000');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)) throw new Error('Use the local backend.');
const manifest: Json = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const palette = buildPalette((JSON.parse(readFileSync(resolve(here, '../../../constants/colors.json'), 'utf8')) as { colors: ReferenceColor[] }).colors);
const ollama = new URL(process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434');
const health = await fetch(new URL('/health?check_ai=true', endpoint), { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
if (!health.ai?.ready) throw new Error('backend has no ready model');

const truthOk = (surface: string, v: { family: string | null; name: string | null }) => {
  const t = manifest.surfaces[surface];
  return { family: v.family === null ? null : v.family === t.family, name: v.name === null ? null : t.acceptableNames.some((n: string) => n.toLowerCase() === v.name!.toLowerCase()) };
};
const limit = Number(args[args.indexOf('--limit') + 1] ?? 1e9) || 1e9;
const out: Json[] = [];
const todo: { s: Json; rec: ReturnType<typeof recognizeSurface>; file: string }[] = [];
for (const s of manifest.scenes) {
  if (s.split !== split || s.kind !== 'surface') continue;
  const file = join(here, 'scenes', `${s.id}.png`);
  const image = decodePng(readFileSync(file));
  const color = analyzeImage(image, palette, s.roi);
  const rec = recognizeSurface(image, palette, s.roi, color);
  if (rec.surfaceEstimate.status !== 'uncertain' || rec.candidates.length < 2) continue; // B is conclusive or unavailable: Qwen is not asked
  todo.push({ s, rec, file });
}
// cross-family doubts first (where a pick matters most), then family-only; evenly spread, capped by --limit (each call takes ~1 min on this PC)
todo.sort((a, b) => Number(a.rec.surfaceEstimate.colorFamily !== null) - Number(b.rec.surfaceEstimate.colorFamily !== null));
for (const { s, rec, file } of todo.slice(0, limit)) {
  const req = buildSemanticRequest(rec, `req-${s.id}`, `scene-${s.id}`);
  const t0 = performance.now();
  let raw = '', http = 0, error: string | null = null;
  try {
    // Same payload as backend/ai_engine.AIEngine.complete (token cap = the backend's 1000), sent straight to Ollama so the raw
    // reply is kept. This Ollama build of qwen3-vl:2b reasons silently first; when the budget runs out the content is empty (= invalid).
    const res = await fetch(new URL('/api/chat', ollama), {
      method: 'POST',
      signal: AbortSignal.timeout(180000),
      body: JSON.stringify({
        model: health.ai.model, stream: false, think: false, keep_alive: '15m', format: semanticSchema(req),
        options: { temperature: 0.2, num_predict: 1000 },
        messages: [{ role: 'system', content: SEMANTIC_SYSTEM_PROMPT }, { role: 'user', content: buildSemanticMessage(rec, req), images: [readFileSync(file).toString('base64')] }],
      }),
    });
    http = res.status;
    const body: Json = await res.json();
    raw = typeof body?.message?.content === 'string' ? body.message.content : JSON.stringify(body).slice(0, 300);
  } catch (e) { error = String(e); }
  const ms = Math.round(performance.now() - t0);
  const checked = error ? ({ ok: false, reason: 'invalid_json' } as const) : validateAssessment(raw, req, { requestId: req.requestId, sceneId: req.sceneId });
  const assessment = checked.ok ? checked.value : null;
  // selection ENABLED here on purpose: the benchmark measures what it WOULD do; the shipped default stays off.
  const hybrid = applyAssessment(rec, assessment, true);
  const e = hybrid.recognition.surfaceEstimate;
  const before = truthOk(s.surface, { family: rec.surfaceEstimate.colorFamily, name: rec.surfaceEstimate.specificName });
  const after = truthOk(s.surface, { family: e.colorFamily, name: e.specificName });
  const pickedOk = assessment?.selectedCandidateId ? rec.candidates.some((c) => c.id === assessment.selectedCandidateId && manifest.surfaces[s.surface].acceptableNames.some((n: string) => n.toLowerCase() === c.specificName.toLowerCase())) : null;
  const truthInCandidates = rec.candidates.some((c) => manifest.surfaces[s.surface].acceptableNames.some((n: string) => n.toLowerCase() === c.specificName.toLowerCase()));
  let verdict: string;
  if (!checked.ok) verdict = 'invalid';
  else if (hybrid.effect !== 'selected') verdict = !truthInCandidates && assessment && !assessment.selectedCandidateId ? 'correctly_abstained' : 'unchanged';
  else verdict = pickedOk ? 'helped' : 'worsened';
  out.push({ id: s.id, surface: s.surface, variant: s.variant, bStatus: rec.surfaceEstimate.status, candidates: rec.candidates.map((c) => c.id), truthInCandidates, raw, rejected: checked.ok ? null : checked.reason, assessment, effect: hybrid.effect, before, after, pickedOk, verdict, ms, http, error });
  console.log(s.id.padEnd(34), verdict.padEnd(18), assessment?.selectedCandidateId ?? '-', `${ms}ms`, checked.ok ? '' : `${checked.reason} http=${http} ${error ?? ''} raw=${raw.slice(0, 160).replace(/\s+/g, ' ')}`);
}
const counts = out.reduce<Record<string, number>>((m, r) => ((m[r.verdict] = (m[r.verdict] ?? 0) + 1), m), {});
const latencies = out.map((r) => r.ms).sort((a, b) => a - b);
writeFileSync(outPath, JSON.stringify({ dataset: manifest.version, split, model: health.ai.model, endpoint: endpoint.origin, asked: out.length, counts, latencyMs: { median: latencies[latencies.length >> 1] ?? null, max: latencies.at(-1) ?? null }, results: out }, null, 2) + '\n');
console.log(JSON.stringify({ split, model: health.ai.model, asked: out.length, counts }));
