/** Run real local Qwen with the production prompts and validators, using synthetic images only. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RUNTIME } from '../../constants/model.ts';
import { buildPalette, type ReferenceColor } from '../../services/colorEngine.ts';
import { buildUserPrompt, mentionsMeasuredColor, outputSchemaFor, parseModelOutput, SYSTEM_PROMPT } from '../../services/explainText.ts';
import { buildLiveAiContext, buildSceneMessage, configureColorVocabulary, fallbackInsight, INSIGHT_TASK, insightSchema, LIVE_SYSTEM_PROMPT, measureScene, validateInsight, type ScannerMode } from '../../services/liveAiCore.ts';
import { buildMemory, resolveProfileRecord } from '../../services/personalMemory.ts';
import type { ColorDifficultyPair } from '../../types/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const endpoint = new URL(process.env.BERWARNA_BENCH_URL ?? 'http://127.0.0.1:8000');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname)) throw new Error('Use the local audit backend.');
const output = process.argv[2] ?? '/tmp/berwarna-grounding.json';
const config = JSON.parse(readFileSync(join(root, 'mobile/constants/colors.json'), 'utf8')) as { colors: ReferenceColor[] };
const palette = buildPalette(config.colors);
configureColorVocabulary(config.colors);
const roi = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
const cases: { id: string; fixture: string; mode: ScannerMode; attach?: string | null; notes?: boolean; dna?: boolean; focus?: boolean }[] = [
  { id: 'plain-red', fixture: 'red-classic', mode: 'single' },
  { id: 'unknown-profile-navy', fixture: 'blue-navy', mode: 'single' },
  { id: 'three-regions', fixture: 'three-regions', mode: 'multi' },
  { id: 'poor-black', fixture: 'black-true', mode: 'single' },
  { id: 'olive-reported-khaki', fixture: 'green-olive', mode: 'single', dna: true },
  { id: 'personalization-off', fixture: 'green-olive', mode: 'single', dna: true, notes: false },
  { id: 'text-only', fixture: 'cream-beige', mode: 'single', attach: null, notes: false },
  { id: 'conflicting-blue-snapshot', fixture: 'red-classic', mode: 'single', attach: 'blue-royal', notes: false },
  { id: 'focus-normal', fixture: 'orange-dark', mode: 'single', focus: true },
  { id: 'focus-conflict', fixture: 'green-forest', mode: 'single', attach: 'pink-baby', focus: true },
];

const health = await fetch(new URL('/health?check_ai=true', endpoint), { signal: AbortSignal.timeout(15000) }).then((r) => r.json());
if (!health.ai?.ready) throw new Error('Local backend has no ready model.');
const decoded = JSON.parse(execFileSync(process.env.PYTHON ?? join(root, 'backend/.venv/bin/python'),
  [join(here, 'fixtures.py')], {
    input: JSON.stringify([...new Set(cases.map((c) => c.fixture))].map((source) => ({ id: source, source, roi }))),
    encoding: 'utf8', maxBuffer: 16_000_000,
  }));
function entry(id: string) {
  const ref = palette.colors.find((c) => c.id === id);
  if (!ref) throw new Error(`Missing palette reference ${id}`);
  return { colorId: ref.id, name: ref.name_id, hex: ref.hex };
}
const pair: ColorDifficultyPair = {
  id: 'fixture-pair', colorA: entry('hijau_olive'), colorB: entry('khaki'),
  status: 'difficult', source: 'manual', createdAt: 1, updatedAt: 1,
};
const results: unknown[] = [];
for (const c of cases) {
  const frame = decoded.engine.find((row: { id: string }) => row.id === c.fixture);
  const image = { width: frame.width, height: frame.height, data: Buffer.from(frame.data, 'base64') };
  const regions = measureScene(image, c.mode, palette, roi);
  const attach = c.attach === undefined ? c.fixture : c.attach;
  const memory = buildMemory(resolveProfileRecord(c.dna ? 'deutan' : 'unknown', null),
    { version: 1, pairs: c.dna ? [pair] : [], preferences: { includePersonalNotes: c.notes ?? true }, updatedAt: 1 });
  const context = buildLiveAiContext({ requestId: c.id, capturedAt: 1000, now: 1000, mode: c.mode, hasImage: !!attach, regions, memory });
  const focusColor = regions[0]!.result;
  const text = c.focus ? buildUserPrompt(focusColor, 'unknown') : buildSceneMessage(context, INSIGHT_TASK);
  const form = new FormData();
  form.set('system', c.focus ? SYSTEM_PROMPT : LIVE_SYSTEM_PROMPT);
  form.set('text', text);
  form.set('schema', JSON.stringify(c.focus ? outputSchemaFor(focusColor, 'unknown') : insightSchema(context)));
  form.set('max_tokens', String(c.focus ? RUNTIME.maxAnswerTokens : RUNTIME.liveInsightTokens));
  if (attach) form.set('image', new Blob([readFileSync(join(here, 'fixtures', attach + '.png'))], { type: 'image/png' }), attach + '.png');
  const t0 = performance.now();
  try {
    const res = await fetch(new URL('/v1/ai/complete', endpoint), { method: 'POST', body: form, signal: AbortSignal.timeout(c.focus ? RUNTIME.inferenceTimeoutMs : RUNTIME.liveTimeoutMs), redirect: 'error' });
    const elapsedMs = Math.round(performance.now() - t0);
    const raw = await res.json();
    let accepted: unknown = null;
    if (res.ok && typeof raw.content === 'string') {
      if (c.focus) {
        try {
          const parsed = parseModelOutput(raw.content);
          if (mentionsMeasuredColor(parsed, focusColor)) accepted = parsed;
        } catch {
          // Invalid JSON is recorded via the raw backend body.
        }
      } else accepted = validateInsight(raw.content, context);
    }
    results.push({ ...c, attach, text, regions: context.regions, elapsedMs, http: res.status, raw, accepted,
      usedFallback: !accepted, liveFallback: !c.focus && !accepted ? fallbackInsight(context) : null });
    console.log(c.id, res.status, elapsedMs, accepted ? 'accepted' : 'fallback');
  } catch (error) {
    results.push({ ...c, attach, text, regions: context.regions, elapsedMs: Math.round(performance.now() - t0), error: String(error) });
    console.log(c.id, String(error));
  }
  writeFileSync(output, JSON.stringify({ health, endpoint: endpoint.origin, results }, null, 2) + '\n');
}
