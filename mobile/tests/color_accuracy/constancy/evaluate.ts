/**
 * Phase 3I.3 comparative evaluation on the constancy dataset `3i3-v1` (synthetic, diagnostic; see generate.py).
 * A = Phase 3I.2 engine result (nearest reference of the observed color), B = A + deterministic identity estimate
 * (services/colorIdentity.ts). C (Qwen) is evaluated by qwen.ts on the cases B leaves ambiguous.
 * Usage: node evaluate.ts [--split dev|held-out|all] [out.json]
 * Coverage and accuracy are reported together; an abstention is never silently dropped.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeImage, buildPalette, type ReferenceColor } from '../../../services/colorEngine.ts';
import { IDENTITY, recognizeSurface } from '../../../services/colorIdentity.ts';
import { decodePng } from './png.ts';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const splitArg = args.includes('--split') ? args[args.indexOf('--split') + 1]! : 'all';
const outPath = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--split');
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const manifest: Json = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const palette = buildPalette((JSON.parse(readFileSync(resolve(here, '../../../constants/colors.json'), 'utf8')) as { colors: ReferenceColor[] }).colors);
const FAMILY_OF = new Map(palette.colors.map((c) => [c.name_id.toLowerCase(), c.family]));

export interface Verdict { family: string | null; name: string | null; abstain: boolean; status: string }
const VARIATION = ['exposure_055', 'exposure_075', 'exposure_100', 'exposure_115', 'fold', 'shadow_edge'];

function verdictA(c: any): Verdict {
  return c.quality.level === 'poor' ? { family: null, name: null, abstain: true, status: 'poor' } : { family: c.family, name: c.color_name, abstain: false, status: c.quality.level };
}
function verdictB(rec: any, c: any): Verdict {
  const e = rec.surfaceEstimate;
  if (e.status === 'unavailable') return { family: null, name: null, abstain: true, status: 'unavailable' };
  if (e.status === 'supported') return { family: e.colorFamily, name: e.specificName, abstain: false, status: 'supported' };
  return e.colorFamily ? { family: e.colorFamily, name: null, abstain: false, status: 'family-only' } : { family: null, name: null, abstain: true, status: 'ambiguous' };
}

const rows: Json[] = [];
for (const s of manifest.scenes) {
  if (splitArg !== 'all' && s.split !== splitArg) continue;
  const image = decodePng(readFileSync(join(here, 'scenes', `${s.id}.png`)));
  const color = analyzeImage(image, palette, s.roi);
  const rec = recognizeSurface(image, palette, s.roi, color);
  rows.push({ ...s, observed: { hex: color.measured_hex, name: color.color_name, family: color.family, quality: color.quality.level },
    A: verdictA(color), B: verdictB(rec, color), estimate: rec.surfaceEstimate, candidates: rec.candidates.map((x) => `${x.specificName}(${x.reason})`) });
}

const ok = (v: Verdict, truth: Json) => ({
  family: v.family === null ? null : v.family === truth.family,
  name: v.name === null ? null : truth.acceptableNames.some((n: string) => n.toLowerCase() === v.name!.toLowerCase()),
});
const pct = (n: number, d: number) => (d ? Number((n / d).toFixed(3)) : null);

function score(path: 'A' | 'B') {
  const surf = rows.filter((r) => r.kind === 'surface');
  let familyConclusive = 0, familyRight = 0, nameConclusive = 0, nameRight = 0, wrongConfident = 0, abstain = 0;
  for (const r of surf) {
    const v: Verdict = r[path];
    const t = manifest.surfaces[r.surface];
    const m = ok(v, t);
    if (v.abstain) abstain++;
    if (m.family !== null) { familyConclusive++; if (m.family) familyRight++; else wrongConfident++; }
    if (m.name !== null) { nameConclusive++; if (m.name) nameRight++; }
  }
  // cross-condition consistency per surface (exposure x4, fold, shadow-edge)
  const perSurface = Object.keys(manifest.surfaces).filter((id) => splitArg === 'all' || manifest.surfaces[id].split === splitArg).map((id) => {
    const vs = VARIATION.map((v) => rows.find((r) => r.surface === id && r.variant === v)?.[path] as Verdict).filter(Boolean);
    const concl = vs.filter((v) => !v.abstain);
    const modal = (key: (v: Verdict) => string | null) => {
      const counts = new Map<string, number>();
      concl.forEach((v) => { const k = key(v); if (k) counts.set(k, (counts.get(k) ?? 0) + 1); });
      const total = [...counts.values()].reduce((a, b) => a + b, 0);
      return total ? Math.max(...counts.values()) / total : null;
    };
    return { id, family: modal((v) => v.family), name: modal((v) => v.name), conclusive: concl.length, of: vs.length };
  });
  const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Number((v.reduce((a, b) => a + b, 0) / v.length).toFixed(3)) : null; };
  // discrimination: genuinely different pairs at the same exposure must keep different identities
  const pairs = (splitArg === 'all' ? [...manifest.pairs.dev, ...manifest.pairs['held-out']] : manifest.pairs[splitArg]) as string[][];
  let pairN = 0, merged = 0, pairAbstain = 0;
  for (const [a, b] of pairs) for (const variant of ['exposure_075', 'exposure_100']) {
    const va: Verdict = rows.find((r) => r.surface === a && r.variant === variant)![path];
    const vb: Verdict = rows.find((r) => r.surface === b && r.variant === variant)![path];
    pairN++;
    if (va.abstain || vb.abstain) { pairAbstain++; continue; }
    const same = va.name && vb.name ? va.name === vb.name : va.family === vb.family;
    if (same) merged++;
  }
  const patterns = rows.filter((r) => r.kind === 'pattern');
  const patternConfident = patterns.filter((r) => !(r[path] as Verdict).abstain).length;
  return {
    scenes: surf.length,
    family: { coverage: pct(familyConclusive, surf.length), accuracyAmongConclusive: pct(familyRight, familyConclusive), accuracyAllAbstainWrong: pct(familyRight, surf.length), right: familyRight, conclusive: familyConclusive },
    name: { coverage: pct(nameConclusive, surf.length), accuracyAmongConclusive: pct(nameRight, nameConclusive), accuracyAllAbstainWrong: pct(nameRight, surf.length), right: nameRight, conclusive: nameConclusive },
    abstained: abstain, wrongFamilyStated: wrongConfident,
    consistency: { family: avg(perSurface.map((s) => s.family)), name: avg(perSurface.map((s) => s.name)) },
    discrimination: { pairs: pairN, falseMerges: merged, abstained: pairAbstain },
    patterns: { n: patterns.length, confidentSingleColor: patternConfident },
    perSurface,
  };
}

const summary = { dataset: manifest.version, split: splitArg, thresholds: IDENTITY, A: score('A'), B: score('B') };
const hash = createHash('sha256').update(readFileSync(join(here, 'manifest.json'))).digest('hex');
console.log(JSON.stringify({ ...summary, A: { ...summary.A, perSurface: undefined }, B: { ...summary.B, perSurface: undefined } }, null, 1));
if (outPath) writeFileSync(outPath, JSON.stringify({ ...summary, manifestSha256: hash, rows }, null, 2) + '\n');
export { rows };
