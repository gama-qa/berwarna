/**
 * Pindai Objek glue (Phase 3I.4): one captured photo -> measured color regions (Color Engine, on the phone) -> one Qwen request
 * (laptop first, see aiSource.ts) -> validated, reconciled answer. One request per capture; nothing runs continuously.
 * The pure rules live in services/objectColor.ts.
 */
import colorsJson from '@/constants/colors.json';
import { RUNTIME } from '@/constants/model';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { base64ToBytes, buildPalette, type ReferenceColor } from '@/services/colorEngine';
import { measureScene } from '@/services/liveAiCore';
import { resolveAiSource, runCompletion } from '@/services/aiSource';
import { OBJECT_SYSTEM_PROMPT, buildObjectMessage, familyShares, guideCoverage, objectSchema, reconcile, validateObjectResult, type MeasuredRegion, type ObjectColorResult } from '@/services/objectColor';
import type { CapturedPhoto } from '@/types';

const palette = buildPalette((colorsJson as unknown as { colors: ReferenceColor[] }).colors);

export type ObjectOutcome =
  | { kind: 'done'; result: ObjectColorResult; notes: string[]; conflict: boolean; regions: MeasuredRegion[]; via: 'laptop' | 'local' | undefined; model: string | null; latencyMs: number }
  | { kind: 'unavailable'; regions: MeasuredRegion[] }
  | { kind: 'failed'; message: string; regions: MeasuredRegion[] }
  | { kind: 'stale' };

/** Supporting measurements of the SAME photo. Never the object's color by themselves (see objectColor.reconcile). */
export async function measureRegions(photo: CapturedPhoto): Promise<{ regions: MeasuredRegion[]; shares: Record<string, number> | undefined }> {
  try {
    const decoded = await BerwarnaNative.decodeImageRgb(photo.uri, 4_000_000);
    const image = { width: decoded.width, height: decoded.height, data: base64ToBytes(decoded.data) };
    // the framing guide as it was drawn on the preview, mapped to this photo at capture time (not an assumed constant)
    const guide = photo.roi;
    const regions = measureScene(image, 'multi', palette, guide).map((r) => ({
      id: r.regionId,
      name: r.result.color_name,
      family: r.result.family,
      hex: r.result.measured_hex,
      rgb: r.result.measured_rgb,
      quality: r.result.quality.level,
      bounds: r.bounds ?? { x: (r.anchor?.x ?? 0.5) - 0.25, y: (r.anchor?.y ?? 0.5) - 0.25, width: 0.5, height: 0.5 },
      guideCover: r.mask ? guideCoverage(r.mask.cells, r.mask.cols, r.mask.rows, guide) : 0,
    }));
    return { regions, shares: familyShares(image, palette, 32, guide) };
  } catch {
    return { regions: [], shares: undefined }; // the AI answer can still be shown without measurements
  }
}

/** `isCurrent` is false once the user recaptured or left: the answer is then dropped (never shown for another photo). */
export async function analyzeObject(photo: CapturedPhoto, isCurrent: () => boolean): Promise<ObjectOutcome> {
  const { regions, shares } = await measureRegions(photo);
  if (!isCurrent()) return { kind: 'stale' };
  if ((await resolveAiSource(true)) === 'none') return isCurrent() ? { kind: 'unavailable', regions } : { kind: 'stale' };
  if (!isCurrent()) return { kind: 'stale' };
  try {
    const out = await runCompletion({
      system: OBJECT_SYSTEM_PROMPT,
      text: buildObjectMessage(regions),
      imageUri: photo.uri,
      schema: objectSchema(),
      maxTokens: RUNTIME.objectTokens,
      timeoutMs: RUNTIME.liveTimeoutMs,
    });
    if (!isCurrent()) return { kind: 'stale' };
    const checked = validateObjectResult(out.content);
    if (!checked.ok) return { kind: 'failed', message: 'Jawaban AI tidak dapat dipakai. Coba pindai lagi.', regions };
    const rec = reconcile(checked.value, regions, shares);
    return { kind: 'done', result: rec.value, notes: rec.notes, conflict: rec.conflict, regions, via: out.via, model: out.model ?? null, latencyMs: out.latencyMs };
  } catch {
    return isCurrent() ? { kind: 'failed', message: 'Analisis AI gagal atau melebihi batas waktu.', regions } : { kind: 'stale' };
  }
}
