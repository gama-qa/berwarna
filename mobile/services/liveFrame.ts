/**
 * Live Scan pixel extraction: a small RGB patch from a YUV_420_888 camera frame.
 *
 * Runs inside the Vision Camera frame worklet (the camera's own native thread), so the frame
 * buffers never reach the React Native JS thread: only the ~1.7 KB patch is handed over, and the
 * existing Color Engine (services/colorEngine.ts, parity-tested) measures it there.
 * Functions are 'worklet'-tagged; the tag is an inert string in Node, where tests/liveScan.test.ts runs them.
 *
 * Conversion assumptions (no calibration is possible from the frame alone):
 *  - Android YUV_420_888 camera output is BT.601 YCbCr (JFIF). Vision Camera does not expose the matrix,
 *    so BT.601 is assumed; BT.709 sources would shift some hues slightly.
 *  - Range: 'limited' (studio swing 16-235 / 16-240) when the frame reports it (Android 13+ DataSpace via
 *    Frame.pixelFormat "...-video"); otherwise full range, which is what camera HALs normally deliver.
 *  - The result is treated as sRGB, like the JPEG path. Auto exposure / white balance of the live
 *    stream differ per frame, so live values are labelled "perkiraan"; the capture pipeline is authoritative.
 *  - Strides: every plane is read with its own row stride; chroma pixel stride (1 planar, 2 semi-planar)
 *    comes from bytesPerRow / width of the plane (Vision Camera defines width = rowStride / pixelStride).
 *  - Orientation: callers pass a rectangle in raw buffer pixels (mapped from the on-screen reticle through
 *    CameraX's sensor-to-buffer matrix, which includes rotation, crop and mirroring). A rectangle is rotated
 *    into another rectangle, and the Color Engine does not care about pixel order, so no rotation is applied here.
 */

/** Patch side in pixels. >= MIN_ROI_SIDE_PX (16) so the engine does not flag "small_region". */
export const LIVE_PATCH = 24;

export interface FrameRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface YuvFrame {
  y: Uint8Array;
  u: Uint8Array;
  v: Uint8Array;
  yRow: number;
  uRow: number;
  vRow: number;
  yPx: number;
  uPx: number;
  vPx: number;
  /** Luma dimensions of the (unrotated) buffer. */
  width: number;
  height: number;
  limitedRange: boolean;
}

/** 'yuv-420-8-bit-video' = limited range; 'yuv-420-8-bit-full' and unknown formats are read as full range. */
export function isLimitedRange(pixelFormat: string): boolean {
  'worklet';
  return pixelFormat.endsWith('-video');
}

export function yuvToRgb(y: number, u: number, v: number, limitedRange: boolean, out: number[], o: number): void {
  'worklet';
  let yy = y;
  let cb = u - 128;
  let cr = v - 128;
  if (limitedRange) {
    yy = (y - 16) * (255 / 219);
    cb *= 255 / 224;
    cr *= 255 / 224;
  }
  const r = yy + 1.402 * cr;
  const g = yy - 0.344136 * cb - 0.714136 * cr;
  const b = yy + 1.772 * cb;
  out[o] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
  out[o + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
  out[o + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
}

/**
 * Bounding box of the reticle corners after mapping to buffer pixels, clamped to the buffer.
 * Null when the reticle is (almost) outside the frame, so no misleading color is produced.
 */
export function frameRectFromPoints(
  points: { x: number; y: number }[],
  width: number,
  height: number,
): FrameRect | null {
  'worklet';
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (!(p.x >= -width && p.x <= 2 * width && p.y >= -height && p.y <= 2 * height)) return null; // NaN / absurd
    if (p.x < left) left = p.x;
    if (p.x > right) right = p.x;
    if (p.y < top) top = p.y;
    if (p.y > bottom) bottom = p.y;
  }
  left = Math.max(0, left);
  top = Math.max(0, top);
  right = Math.min(width, right);
  bottom = Math.min(height, bottom);
  return right - left >= 4 && bottom - top >= 4 ? { left, top, right, bottom } : null;
}

/** `size`x`size` RGB samples (flat, row-major) evenly spread over `rect`. Chroma is 4:2:0 subsampled. */
export function sampleYuvPatch(f: YuvFrame, rect: FrameRect, size: number): number[] {
  'worklet';
  const out = new Array<number>(size * size * 3);
  const stepX = (rect.right - rect.left) / size;
  const stepY = (rect.bottom - rect.top) / size;
  let o = 0;
  for (let j = 0; j < size; j++) {
    let py = Math.floor(rect.top + (j + 0.5) * stepY);
    py = py < 0 ? 0 : py > f.height - 1 ? f.height - 1 : py;
    for (let i = 0; i < size; i++) {
      let px = Math.floor(rect.left + (i + 0.5) * stepX);
      px = px < 0 ? 0 : px > f.width - 1 ? f.width - 1 : px;
      const cx = px >> 1;
      const cy = py >> 1;
      // `?? 128` / `?? 0` only matter for a truncated last row; they keep a bad read from becoming NaN.
      const yy = f.y[py * f.yRow + px * f.yPx] ?? 0;
      const uu = f.u[cy * f.uRow + cx * f.uPx] ?? 128;
      const vv = f.v[cy * f.vRow + cx * f.vPx] ?? 128;
      yuvToRgb(yy, uu, vv, f.limitedRange, out, o);
      o += 3;
    }
  }
  return out;
}
