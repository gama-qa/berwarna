/**
 * Scan pipeline, fully on the phone:
 *   photo -> native decode (EXIF orientation, sRGB) -> TypeScript Color Engine -> result (instant)
 *   then, independently, the on-device AI explanation (or a labelled template when AI isn't ready).
 */
import colorsJson from '@/constants/colors.json';
import { BerwarnaNative } from '@/modules/berwarna-native';
import { analyzeImage, base64ToBytes, buildPalette, type ReferenceColor } from '@/services/colorEngine';
import { measurementFromResult } from '@/services/compareColors';
import { explainWithModel, fallbackResponse } from '@/services/localAi';
import { getModelPaths, getModelState, type ModelStatus } from '@/services/modelManager';
import type { CapturedPhoto, ColorResult, ColorSubject, ExplainResponse, ProfileType, ScanResponse } from '@/types';

/** Safety limit for decoding; photos from the scanner are already at most 1280 px. */
const MAX_DECODE_PIXELS = 4_000_000;

export const palette = buildPalette((colorsJson as unknown as { colors: ReferenceColor[] }).colors);

export class ScanError extends Error {}

export async function measureColor(photo: CapturedPhoto, profile: ProfileType): Promise<ScanResponse> {
  let decoded;
  try {
    decoded = await BerwarnaNative.decodeImageRgb(photo.uri, MAX_DECODE_PIXELS);
  } catch {
    throw new ScanError('Foto tidak dapat dibaca. Coba ambil foto lagi.');
  }
  const color = analyzeImage(
    { width: decoded.width, height: decoded.height, data: base64ToBytes(decoded.data) },
    palette,
    photo.roi,
  );
  return { scan_id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, profile_type: profile, color };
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

const NOT_READY_REASON: Record<Exclude<ModelStatus, 'ready'>, string> = {
  not_installed: 'AI di perangkat belum dipasang',
  downloading: 'AI di perangkat sedang diunduh',
  paused: 'pemasangan AI di perangkat belum selesai',
  verifying: 'AI di perangkat sedang diperiksa',
  initializing: 'AI di perangkat sedang disiapkan',
  error: 'AI di perangkat belum siap',
};

/** Never throws. Returns the AI explanation, or a clearly labelled template with the reason. */
export async function explainColor(
  photo: CapturedPhoto,
  color: ColorResult,
  profile: ProfileType,
  difficultWith: string[] = [],
): Promise<ExplainResponse> {
  const { status } = getModelState();
  if (status !== 'ready') return fallbackResponse(color, profile, NOT_READY_REASON[status], Date.now());
  return explainWithModel(getModelPaths(), photo.uri, color, profile, difficultWith);
}
