/**
 * Live Scan logic that is not camera-specific: label stabilization, live warning texts, adaptive
 * throttle and the lifecycle rules. Pure (type-only imports besides the Color Engine messages) so it
 * is unit-tested in Node (tests/liveScan.test.ts). Frame sampling lives in services/liveFrame.ts.
 */
import type { ColorResult } from '../types/index.ts';
import { deltaE2000, rgbU8ToLab, roundHalfEven, WARNING_MESSAGES } from './colorEngine.ts';

export type LiveState = 'live' | 'uncertain' | 'poor' | 'unavailable';

export interface LiveLabel {
  state: LiveState;
  /** Set for 'live' and 'uncertain'. Never set for 'poor' (a misleading name is worse than none). */
  result: ColorResult | null;
  warning: string | null;
}

export const UNAVAILABLE: LiveLabel = { state: 'unavailable', result: null, warning: null };

/** Consecutive identical readings needed to show the first label / to replace the shown one. */
export const ACQUIRE_AFTER = 2;
export const SWITCH_AFTER = 3;
/** No reading for this long -> the label is cleared instead of kept. */
export const STALE_MS = 1200;
const RGB_WINDOW = 5;
/** Readings of the shown name that must agree among the last VOTE_WINDOW, otherwise the name is flagged as unstable. */
const VOTE_WINDOW = 6;
const VOTE_MIN_AGREE = 4;
export const UNSTABLE_WARNING = 'Warna terbaca berubah-ubah di antara dua nama. Tahan kamera lebih lama pada satu bagian.';
/** After Live <-> Focus switch the incoming screen waits this long so the outgoing camera session is released first. */
export const CAMERA_HANDOVER_MS = 450;

// Live wording: the engine's texts say "pindai ulang", which does not fit a camera that is already scanning.
const LIVE_MESSAGES: Record<string, string> = {
  too_dark: 'Area bidik sangat gelap. Kalau bendanya bukan hitam, coba cari cahaya yang lebih terang.',
  overexposed_heavy: 'Area bidik sangat terang: bisa benda putih, bisa pantulan cahaya. Geser kamera sedikit.',
  mixed_colors_heavy: 'Area bidik berisi banyak warna. Arahkan kotak ke satu bagian warna saja.',
};

/** The most important warning of a measurement, in live wording. */
export function liveWarning(result: ColorResult): string | null {
  const first = result.quality.warnings[0];
  return first ? (LIVE_MESSAGES[first.code] ?? WARNING_MESSAGES[first.code] ?? first.message) : null;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};
const hex = (rgb: number[]) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const round2 = (v: number) => roundHalfEven(v * 100) / 100;

/** The shown record: median swatch with Lab and distance recomputed from it, so RGB, HEX, Lab and delta E agree. */
function coherentRecord(latest: ColorResult, rgb: [number, number, number]): ColorResult {
  const lab = rgbU8ToLab(rgb[0], rgb[1], rgb[2]);
  const ref = [1, 3, 5].map((i) => parseInt(latest.reference_hex.slice(i, i + 2), 16)) as [number, number, number];
  return {
    ...latest,
    measured_rgb: rgb,
    measured_hex: hex(rgb),
    measured_lab: [round2(lab[0]), round2(lab[1]), round2(lab[2])],
    delta_e: round2(deltaE2000(lab, rgbU8ToLab(ref[0], ref[1], ref[2]))),
  };
}

/**
 * Hysteresis + short history, kept simple:
 *  - a label appears after ACQUIRE_AFTER consecutive readings of the same palette color and is only
 *    replaced after SWITCH_AFTER consecutive readings of another one (a single outlier never flips it);
 *  - the swatch/HEX shown is the per-channel median of the last readings of the shown color;
 *  - a 'poor' reading (no dominant color in the target) clears everything;
 *  - names that alternate without a 3-in-a-row run are flagged uncertain instead of keeping the first name silently;
 *  - `tick` clears a label whose readings stopped arriving.
 */
export function createStabilizer() {
  let held: string | null = null;
  let run: { id: string; count: number } | null = null;
  let recent: ColorResult[] = [];
  let votes: string[] = [];
  let lastAt = 0;

  const clear = (): LiveLabel => {
    held = null;
    run = null;
    recent = [];
    votes = [];
    lastAt = 0;
    return UNAVAILABLE;
  };

  return {
    clear,
    push(reading: ColorResult, now: number): LiveLabel {
      lastAt = now;
      if (reading.quality.level === 'poor') {
        const warning = liveWarning(reading);
        clear();
        lastAt = now;
        return { state: 'poor', result: null, warning };
      }
      run = run && run.id === reading.color_id ? { id: run.id, count: run.count + 1 } : { id: reading.color_id, count: 1 };
      if ((held === null && run.count >= ACQUIRE_AFTER) || (held !== null && run.id !== held && run.count >= SWITCH_AFTER)) {
        held = run.id;
        recent = [];
        votes = [];
      }
      if (held === null) return UNAVAILABLE;
      votes = [...votes, reading.color_id].slice(-VOTE_WINDOW);
      if (reading.color_id === held) recent = [...recent, reading].slice(-RGB_WINDOW);
      const latest = recent[recent.length - 1]!;
      const rgb = [0, 1, 2].map((c) => median(recent.map((r) => r.measured_rgb[c]!))) as [number, number, number];
      // Alternating readings never make a 3-in-a-row run, so the first name would be held forever: flag it instead.
      const unstable = votes.length >= VOTE_WINDOW && votes.filter((v) => v === held).length < VOTE_MIN_AGREE;
      return {
        state: unstable || latest.quality.level === 'uncertain' ? 'uncertain' : 'live',
        result: coherentRecord(latest, rgb),
        warning: unstable ? UNSTABLE_WARNING : liveWarning(latest),
      };
    },
    /** Returns UNAVAILABLE when the shown label has gone stale, otherwise null (nothing to change). */
    tick(now: number): LiveLabel | null {
      return lastAt !== 0 && now - lastAt > STALE_MS ? clear() : null;
    },
  };
}

/** Adaptive throttle: ~8 updates/s while processing is cheap, slower (never faster) when it is not. */
export function nextIntervalMs(processingMs: number): number {
  return Math.min(500, Math.max(125, Math.round(processingMs * 4)));
}

/** Region analysis (grid + segmentation) is heavier than the reticle patch: ~3 updates/s, slower when processing is slow. */
export function nextGridIntervalMs(processingMs: number): number {
  return Math.min(1000, Math.max(300, Math.round(processingMs * 4)));
}

/** Test builds print measured rates to logcat (tag ReactNativeJS) every few seconds. Set false for a release build. */
export const LIVE_PERF_LOG = true;

/** Rates and mean durations per kind of work over a window, reported through `report`. */
export function createPerfMeter(report: (line: string) => void, windowMs = 5000) {
  let start = 0;
  let kinds: Record<string, { n: number; ms: number }> = {};
  return {
    record(kind: string, ms: number, now: number, count = 1) {
      if (!start) start = now;
      const k = (kinds[kind] ??= { n: 0, ms: 0 });
      k.n += count;
      k.ms += ms;
      if (now - start >= windowMs) {
        const secs = (now - start) / 1000;
        report(Object.entries(kinds).map(([name, v]) => `${name} ${(v.n / secs).toFixed(1)}/s ${(v.ms / v.n).toFixed(1)}ms`).join(' | '));
        start = now;
        kinds = {};
      }
    },
  };
}

/** Camera runs only while the screen is focused, the app is in the foreground and permission is granted. */
export function cameraShouldRun(s: { focused: boolean; appActive: boolean; permitted: boolean; hasDevice: boolean }): boolean {
  return s.focused && s.appActive && s.permitted && s.hasDevice;
}

/** Frames are analyzed only while the camera runs and the user has not paused. */
export function analysisShouldRun(cameraRuns: boolean, paused: boolean): boolean {
  return cameraRuns && !paused;
}
