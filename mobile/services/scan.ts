/**
 * Scan pipeline, fully on the phone:
 *   photo -> native decode (EXIF orientation, sRGB) -> TypeScript Color Engine -> result (instant)
 *   then, independently, the on-device AI explanation (or a labelled template when AI isn't ready).
 */
import colorsJson from '@/constants/colors.json';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { analyzeImage, base64ToBytes, buildPalette, type ReferenceColor } from '@/services/colorEngine';
import { measurementFromResult } from '@/services/compareColors';
import { recognizeSurface } from '@/services/colorIdentity';
import { explainWithModel, fallbackResponse } from '@/services/localAi';
import { noAiReason, resolveAiSource, runCompletion } from '@/services/aiSource';
import type { CapturedPhoto, ColorResult, ColorSubject, ExplainResponse, ProfileType, ScanResponse } from '@/types';

/** Safety limit for decoding; photos from the scanner are already at most 1280 px. */
const MAX_DECODE_PIXELS = 4_000_000;

export const palette = buildPalette((colorsJson as unknown as { colors: ReferenceColor[] }).colors);

export class ScanError extends Error {}

/**
 * `estimate`: also derive the surface-color estimate from the same decoded pixels (Focus Scan camera photos). The measured color
 * is never changed by it. Gallery images keep exact pixel inspection: no estimate is made for them.
 */
export async function measureColor(photo: CapturedPhoto, profile: ProfileType, estimate = false): Promise<ScanResponse> {
  let decoded;
  try {
    decoded = await BerwarnaNative.decodeImageRgb(photo.uri, MAX_DECODE_PIXELS);
  } catch {
    throw new ScanError('Foto tidak dapat dibaca. Coba ambil foto lagi.');
  }
  const image = { width: decoded.width, height: decoded.height, data: base64ToBytes(decoded.data) };
  const color = analyzeImage(image, palette, photo.roi);
  const scan: ScanResponse = { scan_id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, profile_type: profile, color };
  if (estimate && photo.source !== 'gallery') {
    try {
      scan.recognition = recognizeSurface(image, palette, photo.roi, color);
    } catch {
      // the estimate is optional: the measurement alone is always a valid result
    }
  }
  return scan;
}

/** Color Engine only (no AI): used to fill a Color Compare slot from the camera or the gallery. */
export async function measureSubject(photo: CapturedPhoto, profile: ProfileType): Promise<ColorSubject> {
  const scan = await measureColor(photo, profile);
  return {
    measurement: measurementFromResult(scan.color),
    imageUri: photo.uri,
    roi: photo.roi,
    source: photo.source ?? 'camera',
    originalScanId: scan.scan_id,
    scannedAt: Date.now(),
  };
}

/** Never throws. Returns the AI explanation (laptop or phone), or a clearly labelled template with the reason. */
export async function explainColor(
  photo: CapturedPhoto,
  color: ColorResult,
  profile: ProfileType,
  difficultWith: string[] = [],
): Promise<ExplainResponse> {
  if ((await resolveAiSource(true)) === 'none') return fallbackResponse(color, profile, noAiReason(), Date.now());
  return explainWithModel(runCompletion, photo.uri, color, profile, difficultWith);
}
